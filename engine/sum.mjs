// sum: 总结与经验写入 —— 读账本、抽候选规律、去重、按节写入并自检
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const rd = (f) => { if (!f) throw new Error('sum needs file'); if (!existsSync(f)) throw new Error('sum: 文件不存在: ' + f); return readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); };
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
export function write({ file, section: title = '## 经验', lines = [], threshold = 0.7, dry = false }) {
  const text = rd(file);
  if (!Array.isArray(lines) || !lines.length) throw new Error('sum:write needs lines[]');
  const s = section(text, title);
  if (!s) throw new Error('sum:write 找不到小节 ' + title + '（现有：' + (text.match(/^##\s.*/gm) || []).join(' / ') + '）');
  const table = s.lines.some((l) => l.trim().startsWith('| '));
  const secLines = s.lines;
  const have = secLines.filter((l) => (table ? l.trim().startsWith('|') : l.startsWith('- '))).map((l) => l.replace(/^[-|\s]+/, '').replace(/\|/g, ' '));
  const add = [], skip = [], replace = new Map();
  for (const raw of lines) {
    const l = String(raw).replace(table ? /^\s*\|?\s*/ : /^[-*\s]+/, '').trim();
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
  if (!dry && (add.length || replace.size)) writeFileSync(file, next.join('\n'), 'utf8');
  const recheck = dry ? next.join('\n') : rd(file);
  const s2 = section(recheck, title);
  return {
    section: title, style: table ? 'table' : 'bullet', startLine: s.start + 1, endLine: s.end, insertAtLine: insertAt + 1, added: add.length, replaced: replace.size, skippedDup: skip.length, dry,
    sectionLinesAfter: (s2?.lines || []).filter((l) => (table ? l.trim().startsWith('|') : l.startsWith('- '))).length,
    written: add.map((x) => x.slice(0, 80)), skips: skip,
    verify: { 本节仍在原位: !!s2 && s2.start === s.start, 未串节: (recheck.match(/^- /gm) || []).length === (next.join('\n').match(/^- /gm) || []).length },
  };
}
