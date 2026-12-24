// sum: 总结与经验写入 —— 读账本、抽候选规律、去重、按节写入并自检
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import { withLock } from './lock.mjs';
const rdRaw = (f) => { if (!f) throw new Error('sum needs file'); if (!existsSync(f)) throw new Error('sum: 文件不存在: ' + f); return readFileSync(f, 'utf8'); };
const rd = (f) => rdRaw(f).replace(/^\uFEFF/, '');
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const bigrams = (s) => { const a = []; const h = String(s).replace(/[\s|]/g, ''); for (let i = 0; i + 1 < h.length; i++) a.push(h.slice(i, i + 2)); return new Set(a); };
export function sim(a, b) { const A = bigrams(a), B = bigrams(b); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / Math.max(1, Math.min(A.size, B.size)); }
function section(text, title) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim() === title || l.trim().startsWith(title + ' '));
  if (i < 0) return null;
  let j = i + 1;
  while (j < lines.length && !/^##\s/.test(lines[j])) j++;
  return { start: i, end: j, lines: lines.slice(i + 1, j - 1 >= i ? j : i + 1) };
}
export function round({ file }) {
  const t = rd(file);
  const s = section(t, '## 循环');
  if (!s) throw new Error('sum:round 缺 ## 循环 小节');
  const rows = s.lines.filter((l) => /^\|\s*\d+[a-z]?\s*\|/.test(l.trim())).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  if (!rows.length) throw new Error('sum:round 循环表无数据行');
  const parsed = rows.map((c) => ({ n: c[0], H: c[1], crit: c[2], budget: c[3], result: c[4], evidence: c[5], next: c[6] }));
  const last = parsed[parsed.length - 1];
  const counts = parsed.reduce((a, r) => { const k = (r.result || '').split(/[（(｜| ]/)[0] || '?'; a[k] = (a[k] || 0) + 1; return a; }, {});
  let pending = 0;
  for (let i = parsed.length - 1; i >= 0; i--) { if (/待测|INCONCLUSIVE/.test(parsed[i].result || '')) pending++; else break; }
  const nextN = (parseInt(last.n, 10) || 0) + 1;
  const openEvidence = parsed.filter((r) => !r.evidence || r.evidence === '—').length;
  const noCrit = parsed.filter((r) => !r.crit || r.crit === '—').length;
  return {
    rows: parsed.length, last: { n: last.n, result: last.result, next: last.next }, counts,
    streakUndecided: pending, missingEvidence: openEvidence, missingCriterion: noCrit,
    status: 'H' + last.n + ' ' + (last.result || '未判定') + (pending >= 3 ? ' → 连续未判定，须换观测手段' : ' → H' + nextN),
    check: { 判据齐备: noCrit === 0, 证据齐备: openEvidence === 0, 未判定堆积: pending < 3 },
  };
}
export function lesson({ text, file, threshold = 0.55, min = 0.35, max = 12 }) {
  if (!text) throw new Error('sum:lesson needs text');
  const existing = file ? ((section(rd(file), '## 经验')?.lines) || []).filter((l) => l.startsWith('- ')) : [];
  const cand = String(text).split(/\r?\n/).map((l) => l.replace(/^[-*\s\d.、]+/, '').trim()).filter((l) => l.length >= 8);
  const out = [];
  for (const c of cand) {
    const hasNum = /\d/.test(c), hasArrow = /[→<>=≤]/.test(c), hasPath = /[\w.\-]+[:.]\w|:\d+|\.m?js|\.md/.test(c);
    const hasCode = /`[^`]+`|[A-Z][A-Z_]{3,}|[a-z]+[A-Z]\w+|[a-z]+\.(m?js|ps1|md|json|py)/.test(c);
    const hasStruct = /[：；→]/.test(c);
    const score = (hasNum || hasCode ? 0.4 : 0) + (hasArrow ? 0.2 : 0) + (hasPath ? 0.15 : 0) + (hasStruct ? 0.25 : 0) + (c.length <= 60 ? 0.1 : -0.1);
    let best = 0, bestLine = null;
    for (const e of existing) { const v = sim(c, e.replace(/^- /, '')); if (v > best) { best = v; bestLine = e; } }
    const dup = best >= threshold;
    out.push({ line: c.slice(0, 140), score: Math.round(score * 100) / 100, dup, simTo: dup ? bestLine.slice(0, 60) : null, similarity: Math.round(best * 100) / 100, keep: !dup && score >= min });
  }
  const keep = out.filter((x) => x.keep);
  return { candidates: cand.length, keep: keep.length, droppedDup: out.filter((x) => x.dup).length, droppedWeak: out.filter((x) => !x.dup && !x.keep).length, existingLessons: existing.length, items: out.slice(0, max) };
}
// 读-改-写在锁内完成；expectedSha256 是乐观并发前置条件；写后读回核对，外部覆盖抛 LOST_UPDATE。
export function write({ file, section: title = '## 经验', lines = [], threshold = 0.7, dry = false, expectedSha256 }) {
  if (!Array.isArray(lines) || !lines.length) throw new Error('sum:write needs lines[]');
  const run = (raw) => {
    const text = raw.replace(/^\uFEFF/, '');
    const s = section(text, title);
    if (!s) throw new Error('sum:write 找不到小节 ' + title + '（现有：' + (text.match(/^##\s.*/gm) || []).join(' / ') + '）');
    const table = s.lines.some((l) => l.trim().startsWith('| '));
    const secLines = s.lines;
    const have = secLines.filter((l) => (table ? l.trim().startsWith('|') : l.startsWith('- '))).map((l) => l.replace(/^[-|\s]+/, '').replace(/\|/g, ' '));
    const add = [], skip = [], replace = new Map();
    for (const rawLine of lines) {
      const l = String(rawLine).replace(table ? /^\s*\|?\s*/ : /^[-*\s]+/, '').trim();
      if (!l) continue;
      if (table) {
        const num = /^\|?\s*(\d+[a-z]?)\s*\|/.exec(l);
        if (num) {
          const idx = secLines.findIndex((x) => new RegExp('^\\|\\s*' + num[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\|').test(x));
          if (idx >= 0) { replace.set(s.start + 1 + idx, l.startsWith('|') ? l : '| ' + l); continue; }
        }
      }
      let best = 0, hit = null;
      for (const h of [...have, ...add]) { const v = sim(l, h); if (v > best) { best = v; hit = h; } }
      if (best >= threshold) skip.push({ line: l.slice(0, 80), sim: Math.round(best * 100) / 100, like: hit.slice(0, 60) });
      else add.push(l);
    }
    const out = text.split(/\r?\n/);
    for (const [lineIdx, row] of replace) out[lineIdx] = row;
    let insertAt;
    if (table) {
      insertAt = s.end;
      for (let i = s.end - 1; i > s.start; i--) { if (/^\|\s*\d+[a-z]?\s*\|/.test(out[i] || '')) { insertAt = i + 1; break; } }
    }
    else { insertAt = s.end; while (insertAt - 1 > s.start && out[insertAt - 1].trim() === '') insertAt--; }
    const decorated = add.map((x) => (table ? (x.startsWith('|') ? x : '| ' + x) : '- ' + x));
    const next = [...out.slice(0, insertAt), ...decorated, ...out.slice(insertAt)];
    const nextText = next.join('\n');
    return { s, table, add, skip, replace, out, insertAt, nextText };
  };
  const result = (p, extra) => {
    const recheck = extra.dry ? p.nextText : (extra.recheck !== undefined ? extra.recheck : rd(file));
    const s2 = section(recheck, title);
    return {
      section: title, style: p.table ? 'table' : 'bullet', startLine: p.s.start + 1, endLine: p.s.end, insertAtLine: p.insertAt + 1,
      added: p.add.length, replaced: p.replace.size, skippedDup: p.skip.length, dry: !!extra.dry,
      sectionLinesAfter: (s2?.lines || []).filter((l) => (p.table ? l.trim().startsWith('|') : l.startsWith('- '))).length,
      written: p.add.map((x) => x.slice(0, 80)), skips: p.skip,
      verify: { 本节仍在原位: !!s2 && s2.start === p.s.start, 未串节: (recheck.match(/^- /gm) || []).length === (p.nextText.match(/^- /gm) || []).length },
      sha256Before: extra.shaBefore, sha256After: extra.shaAfter,
    };
  };
  // dry=true：只算不算写，不加锁、不核对 expectedSha256（不会触发冲突或锁风险）
  if (dry) {
    const raw = rdRaw(file);
    const p = run(raw);
    return result(p, { dry: true, shaBefore: sha256(raw), shaAfter: sha256(p.nextText) });
  }
  const lockTarget = 'sum:write:' + resolvePath(String(file));
  return withLock(lockTarget, () => {
    const raw = rdRaw(file);
    const shaBefore = sha256(raw);
    if (expectedSha256 !== undefined && expectedSha256 !== null && String(expectedSha256).toLowerCase() !== shaBefore) {
      throw new Error('STATE_CONFLICT: sum:write expectedSha256 mismatch for ' + file + ': expected ' + expectedSha256 + ', actual ' + shaBefore + ' (file changed since read; reload and retry)');
    }
    const p = run(raw);
    const willWrite = p.add.length > 0 || p.replace.size > 0;
    if (willWrite) writeFileSync(file, p.nextText, 'utf8');
    // 写后读回：若当前全文已经不是我们写入的（或被外部换掉），直接报丢更新，不静默成功
    const afterRaw = rdRaw(file);
    const shaAfter = sha256(afterRaw);
    const expected = willWrite ? sha256(p.nextText) : shaBefore;
    if (shaAfter !== expected) {
      throw new Error('LOST_UPDATE: sum:write read-back mismatch for ' + file + ': expected ' + expected + ', actual ' + shaAfter + ' (another writer bypassed the lock)');
    }
    return result(p, { dry: false, shaBefore, shaAfter, recheck: afterRaw.replace(/^\uFEFF/, '') });
  });
}
