// cite: 抗幻觉校验 —— 声明 vs 证据（本地文本/文件），确定性可重放
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const STOP = new Set('的 了 是 在 和 与 及 而 也 都 就 被 把 我 你 他 它 这 那 个 一 中 为 以 于 之 但 并 若 因 所 有 不 到 从 上 下 对 做 能 会 要 可 已 还 很 最 其 些 该 者 通过 进行 使用 可以 认为 需要'.split(/\s+/));
export function tokens(s) {
  const out = new Set();
  const str = String(s);
  for (const m of str.match(/[A-Za-z][A-Za-z0-9_.+-]{2,}/g) || []) out.add(m.toLowerCase());
  for (const m of str.match(/\d+(?:\.\d+)?/g) || []) out.add('#' + m);
  const han = str.replace(/[^\u4e00-\u9fff]/g, ' ').split(/\s+/);
  for (const seg of han) for (let i = 0; i + 2 <= seg.length; i++) { const bg = seg.slice(i, i + 2); if (!STOP.has(bg)) out.add(bg); }
  for (const seg of han) for (const ch of seg) if (!STOP.has(ch)) out.add('1:' + ch);
  return out;
}
export function numbers(s) {
  return (String(s).match(/-?\d[\d,]*(?:\.\d+)?(?:[eE][+-]?\d+)?/g) || []).map((x) => x.replace(/,/g, '')).filter((x) => !/^\d{1,2}$|^\d{4}$/.test(x) || x.includes('.'));
}
const allNums = (s) => (String(s).match(/-?\d[\d,]*(?:\.\d+)?(?:[eE][+-]?\d+)?/g) || []).map((x) => Number(x.replace(/,/g, ''))).filter(Number.isFinite);
const SUPER = { max: /最大|最多|最高|最长|至多|峰值|top/i, min: /最小|最少|最低|最短|至少/i };
function loadSource(src) {
  if (!src) throw new Error('cite: need source {path|text}');
  let text, name;
  if (typeof src === 'string') { text = src; name = 'inline'; }
  else if (src.text != null) { text = src.text; name = src.name || 'inline'; }
  else if (src.path) { if (!existsSync(src.path)) throw new Error('cite: source not found: ' + src.path); text = readFileSync(src.path, 'utf8'); name = src.path; }
  else throw new Error('cite: source needs path or text');
  text = text.replace(/^\uFEFF/, '');
  return { name, text, lines: text.split(/\r?\n/) };
}
export function check({ claims, source, min = 0.55, weak = 0.3, maxEvidence = 2 }) {
  if (!Array.isArray(claims) || !claims.length) throw new Error('cite: claims must be non-empty array');
  const S = loadSource(source);
  const lineTok = S.lines.map((l) => ({ t: tokens(l), nums: new Set(numbers(l)) }));
  const out = [];
  for (let ci = 0; ci < claims.length; ci++) {
    const c = claims[ci];
    const ct = typeof c === 'string' ? c : c?.text;
    if (!ct) throw new Error('cite: claim[' + ci + '] needs text');
    const id = typeof c === 'string' ? String(ci) : c.id ?? String(ci);
    const need = [...tokens(ct)];
    const nums = numbers(ct);
    let best = null, hit = 0;
    for (let i = 0; i < lineTok.length; i++) {
      let h = 0;
      for (const tk of need) if (lineTok[i].t.has(tk)) h++;
      const cov = need.length ? h / need.length : 0;
      if (!best || cov > best.cov) best = { line: i + 1, cov, text: S.lines[i] };
      if (cov >= 0.5) hit++;
    }
    const numMiss = nums.filter((n) => !lineTok.some((L) => L.nums.has(n)));
    const cNums = allNums(ct);
    let superlative = null;
    if (cNums.length) {
      const srcAll = allNums(S.text);
      if (srcAll.length) {
        const mx = Math.max(...srcAll), mn = Math.min(...srcAll);
        if (SUPER.max.test(ct)) { const want = Math.max(...cNums); superlative = want !== mx ? { kind: 'max', claim: want, source: mx } : { kind: 'max', claim: want, source: mx, match: true }; }
        else if (SUPER.min.test(ct)) { const want = Math.min(...cNums); superlative = want !== mn ? { kind: 'min', claim: want, source: mn } : { kind: 'min', claim: want, source: mn, match: true }; }
      }
    }
    const score = Math.round((0.65 * (best?.cov || 0) + 0.35 * (nums.length ? (nums.length - numMiss.length) / nums.length : 1)) * 1000) / 1000;
    const verdict = superlative && !superlative.match ? 'CONTRADICTED:superlative-' + superlative.kind
      : superlative && superlative.match ? 'SUPPORTED'
      : numMiss.length ? 'UNSUPPORTED:number-absent' : score >= min ? 'SUPPORTED' : score >= weak ? 'WEAK' : 'UNSUPPORTED:low-coverage';
    out.push({
      id, verdict, score: superlative && superlative.match ? Math.max(score, 0.9) : score,
      line: best?.line || null,
      snippet: best ? best.text.trim().slice(0, 140) : null,
      missingNums: numMiss.slice(0, 6),
      ...(superlative ? { superlative, basis: 'numeric-relation' } : {}),
      coverage: Math.round((best?.cov || 0) * 100) / 100,
      hits: hit,
    });
  }
  const n = out.length, sup = out.filter((r) => r.verdict === 'SUPPORTED').length;
  return {
    source: S.name, srcHash: createHash('sha1').update(S.text).digest('hex').slice(0, 12), srcChars: S.text.length,
    summary: { claims: n, supported: sup, weak: out.filter((r) => r.verdict === 'WEAK').length, unsupported: n - sup - out.filter((r) => r.verdict === 'WEAK').length },
    claims: out,
  };
}
// ---- mem: 稳定外部记忆（键值 + 检索 + 文件切片寻址） ----
// 记忆文件默认写在用户数据目录，避免只读安装目录（pnpm store）崩溃，也避免把用户数据留在仓库里
import { homedir } from 'node:os';
const DATA = process.env.SOP_HOME || join(homedir(), '.dsh', 'sop');
const STORE = process.env.SOP_MEM || join(DATA, 'mem.json');
function read() { try { return JSON.parse(readFileSync(STORE, 'utf8')); } catch { return { rev: 0, items: [] }; } }
function ensureStore() { const dir = join(STORE, '..'); if (!existsSync(dir)) mkdirSync(dir, { recursive: true }); }
function write(d) { ensureStore(); writeFileSync(STORE, JSON.stringify(d), 'utf8'); }
export function mem(op, a = {}) {
  const d = read();
  if (op === 'put') {
    if (!a.k) throw new Error('mem:put needs key');
    d.rev++;
    const at = d.items.findIndex((x) => x.k === a.k);
    const rec = { k: a.k, v: a.v, tags: a.tags || [], src: a.src || null, rev: d.rev, at: new Date().toISOString().slice(0, 19) };
    if (at >= 0) d.items[at] = rec; else d.items.push(rec);
    write(d);
    return { ok: true, rev: d.rev, k: a.k, size: d.items.length };
  }
  if (op === 'get') {
    const r = d.items.filter((x) => x.k === a.k);
    if (!r.length) throw new Error('mem:get miss: ' + a.k);
    return { hits: r.length, item: r[r.length - 1] };
  }
  if (op === 'search') {
    const q = tokens(a.q || '');
    const scored = d.items.map((x) => { const t = tokens(x.k + ' ' + JSON.stringify(x.v) + ' ' + (x.tags || []).join(' ')); let h = 0; for (const tk of q) if (t.has(tk)) h++; return { k: x.k, score: q.size ? h / q.size : 0, rev: x.rev, v: typeof x.v === 'string' ? x.v.slice(0, 160) : JSON.stringify(x.v).slice(0, 160) }; });
    return { hits: scored.filter((s) => s.score > 0).sort((p, q2) => q2.score - p.score || q2.rev - p.rev).slice(0, a.top || 5) };
  }
  if (op === 'list') return { rev: d.rev, count: d.items.length, keys: d.items.map((x) => x.k).slice(0, a.top || 60) };
  if (op === 'slice') {
    if (!a.path) throw new Error('mem:slice needs path');
    const { lines } = loadSource({ path: a.path });
    let idx = lines.map((l, i) => i + 1);
    if (a.re) { const rx = new RegExp(a.re); idx = idx.filter((n) => rx.test(lines[n - 1])); if (!idx.length) throw new Error('mem:slice no match: ' + a.re); }
    const picked = idx.slice(0, a.max || 12);
    const body = picked.map((n) => n + ': ' + lines[n - 1].slice(0, a.width || 200));
    const text = body.join('\n');
    return { path: a.path, matched: idx.length, shown: picked.length, hash: createHash('sha1').update(text).digest('hex').slice(0, 12), chars: text.length, lines: body };
  }
  throw new Error('mem: unknown op ' + op);
}
