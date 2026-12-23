// lang: 中英互换的成本与摩擦 —— 真实 tokenizer 优先（本机 tiktoken），估计器兜底并公开其误差
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const isHan = (c) => /[㐀-鿿豈-﫿]/.test(c);
const isLatin = (c) => /[A-Za-z]/.test(c);
const FULLW = '，。；：？！（）【】《》“”‘’…—、';
export const ENC = { c100: 'cl100k_base', o200: 'o200k_harmony' };
export function counts(text) {
  let han = 0, latin = 0, digit = 0, fw = 0, other = 0;
  for (const c of text) { if (isHan(c)) han++; else if (isLatin(c)) latin++; else if (/[0-9]/.test(c)) digit++; else if (FULLW.includes(c)) fw++; else other++; }
  const words = text.match(/[A-Za-z][A-Za-z0-9_.'’-]*/g) || [];
  return {
    chars: [...text].length, han, latin, digit, fullwidthPunct: fw, other,
    wEn: words.length, latExcess: words.reduce((a, w) => a + Math.max(0, w.length - 4), 0),
    wNum: (text.match(/\d[\d.,_]*/g) || []).length,
    ascPunct: (text.match(/[,.;:!?\-()[\]{}<>"'`/#@%&*+=|\\^~_]/g) || []).length,
    sents: (text.match(/[。！？…]|(?<![0-9])\.(?!\d)|[!?;]/g) || []).length,
    cjkFrac: Math.round(1000 * (han + fw) / Math.max(1, [...text].length)) / 1000,
  };
}
// 估计器：由 superop/fit4.mjs 标定；短中文已知偏大误差（见 lang:calib 的 holdoutMAE）
const COEF = { c100: [0.998, 4.556, 1.174, -0.017, 0.808, 0.766], o200: [0.623, 4.344, 1.148, -0.017, 0.888, 0.738] };
export function estTokens(text, enc = 'c100') {
  const f = counts(text), k = COEF[enc] || COEF.c100;
  const v = [f.han, f.fullwidthPunct, f.wEn, f.latExcess, f.digit, f.ascPunct];
  return Math.max(1, Math.round(v.reduce((s, x, i) => s + x * k[i], 0)));
}
let pyState = null;
function pyCount(texts, enc) {
  if (pyState === false) return null;
  const PY = 'import json,sys,tiktoken;e=tiktoken.get_encoding(sys.argv[1]);o=json.load(open(sys.argv[2],encoding="utf-8"));sys.stdout.write(json.dumps([len(e.encode(t)) for t in o]))';
  try {
    const tmp = join(tmpdir(), 'sop-langin.json');
    writeFileSync(tmp, JSON.stringify(texts), 'utf8');
    const r = spawnSync('python', ['-c', PY, ENC[enc] || ENC.c100, tmp], { encoding: 'utf8', timeout: 8000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    if (r.status !== 0) { pyState = false; return null; }
    pyState = true;
    return JSON.parse(r.stdout.trim());
  } catch { pyState = false; return null; }
}
export function tokens(text, enc = 'c100') {
  const real = pyCount([text], enc);
  return real ? { tokens: real[0], source: 'tiktoken:' + (ENC[enc] || enc) } : { tokens: estTokens(text, enc), source: 'estimator' };
}
// 同义对实测（superop/verify47.mjs，6 对，cl100 均值 0.673 / o200 均值 0.922）
// 注意：每字符中文贵 ~7.6×，但同一命题英文只省 33%（cl100）或 8%（o200）——早期 0.216 是 stdin 乱码假象
const EN_OVER_ZH = 0.673, EN_OVER_ZH_O200 = 0.922;
export function cost({ text, enc = 'c100', real = true } = {}) {
  if (typeof text !== 'string' || !text) throw new Error('lang:cost needs text');
  const f = counts(text);
  const t = real ? tokens(text, enc) : { tokens: estTokens(text, enc), source: 'estimator' };
  const hanShare = Math.round(100 * (f.han * (enc === 'o200' ? 0.623 : 0.998)) / Math.max(1, t.tokens));
  const rate = enc === 'o200' ? EN_OVER_ZH_O200 : EN_OVER_ZH;
  const hanTok = Math.round(f.han * (enc === 'o200' ? 0.82 : 1.18));
  const ifAllEn = Math.max(1, Math.round(t.tokens - hanTok + hanTok * rate));
  return {
    enc, source: t.source, tokens: t.tokens, chars: f.chars, han: f.han, fullwidthPunct: f.fullwidthPunct, wEn: f.wEn, wNum: f.wNum, sents: f.sents, cjkFrac: f.cjkFrac,
    tokensPerChar: Math.round(10000 * t.tokens / Math.max(1, f.chars)) / 10000,
    tokensPerEnWord: f.wEn ? Math.round(100 * t.tokens / f.wEn) / 100 : null,
    hanCostSharePct: hanShare,
    ifNarrativeInEn: ifAllEn, savePct: Math.round(100 * (t.tokens - ifAllEn) / Math.max(1, t.tokens)),
    advice: f.han === 0 ? '已是英文/代码：无需处理'
      : hanShare >= 50 ? '汉字贡献 ' + hanShare + '% token；同义实测 en/zh≈' + rate + '，叙述段换英文约省 ' + Math.max(0, Math.round(100 * (t.tokens - ifAllEn) / t.tokens)) + '%（o200 仅省 ' + Math.round(100 * (1 - EN_OVER_ZH_O200)) + '%，别为省 token 牺牲可读性）'
        : '汉字占 ' + hanShare + '%；先修风格违规，换语言收益有限',
  };
}
export const RULES = [
  { id: 'HALF_PUNCT_ZH', why: '中文语境用半角标点：分词与断句不稳', scan: (t) => pos(t, /(?<=[\u4e00-\u9fff])\s*[,;:?!](?=\s|[\u4e00-\u9fff]|$)|(?<=[\u4e00-\u9fff])\.(?=\s|[\u4e00-\u9fff]|$)/g), fix: (s) => s.replace(/(?<=[\u4e00-\u9fff])\s*,(?=[\s\u4e00-\u9fff]|$)/g, '，').replace(/(?<=[\u4e00-\u9fff])\s*;(?=[\s\u4e00-\u9fff]|$)/g, '；').replace(/(?<=[\u4e00-\u9fff])\s*:(?=[\s\u4e00-\u9fff]|$)/g, '：').replace(/(?<=[\u4e00-\u9fff])\.(?=[\s\u4e00-\u9fff]|$)/g, '。') },
  { id: 'FULL_PUNCT_EN', why: '纯英文行里混全角标点：非 ASCII，多付 token 且工具解析易错', scan: (t) => pos(t, /[A-Za-z]\s*[，。；：？！]/g).filter((h) => !isHan(t.split('\n')[h.line - 1] || '')), fix: (s) => s.split('\n').map((l) => isHan(l) ? l : l.replace(/([A-Za-z])\s*，/g, '$1,').replace(/([A-Za-z])\s*。/g, '$1.').replace(/([A-Za-z])\s*：/g, '$1:').replace(/([A-Za-z])\s*；/g, '$1;').replace(/([A-Za-z])\s*？/g, '$1?').replace(/([A-Za-z])\s*！/g, '$1!')).join('\n') },
  { id: 'GAP_CJK_LATIN', why: '汉字与拉丁/数字粘连：词形抽取困难', scan: (t) => pos(t, /[\u4e00-\u9fff][A-Za-z0-9]|[A-Za-z0-9][\u4e00-\u9fff]/g), fix: (s) => s.replace(/([\u4e00-\u9fff])(?=[A-Za-z0-9])/g, '$1 ').replace(/([A-Za-z0-9])(?=[\u4e00-\u9fff])/g, '$1 ') },
  { id: 'SPACE_IN_HAN', why: '汉字之间多余空格：破坏词法', scan: (t) => pos(t, /[\u4e00-\u9fff] +[\u4e00-\u9fff]/g), fix: (s) => s.replace(/([\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g, '$1') },
  { id: 'DUP_PUNCT', why: '连续重复标点：噪声', scan: (t) => pos(t, /[，。、；：]{2,}/g), fix: (s) => s.replace(/，{2,}/g, '，').replace(/。{2,}/g, '。').replace(/、{2,}/g, '、').replace(/；{2,}/g, '；') },
  { id: 'ASCII_ELLIPSIS', why: '中文语境用 ... 代替省略号', scan: (t) => pos(t, /(?<=[\u4e00-\u9fff])\.{3}/g), fix: (s) => s.replace(/(?<=[\u4e00-\u9fff])\.{3}/g, '…') },
  { id: 'GLOSS_DUP', why: '中文词后括注英文同义词：双份成本，术语应单名', scan: (t) => pos(t, /[\u4e00-\u9fff]{2,}\s*[(（][A-Za-z][A-Za-z0-9_ -]{2,}[)）]/g), fix: null },
  { id: 'CALQUE', why: '英式直译痕迹：句长膨胀、汉语不自然', scan: (t) => pos(t, /进行[\u4e00-\u9fff]{1,6}的|对于[\u4e00-\u9fff]{1,12}来说|被[\u4e00-\u9fff]{1,10}所/g), fix: null },
  { id: 'UNIT_SPACE', why: '同一文档内单位空格不一致（22.9 ms 与 22.9ms 并存）：解析与对齐不稳', scan: (t) => { const sp = (t.match(/\d\s+(?:ms|ns|KB|MB|GB|s)(?![A-Za-z])/g) || []).length, ns = (t.match(/\d(?:ms|ns|KB|MB|GB)(?![A-Za-z])/g) || []).length; return sp && ns ? [{ line: 1, col: 1, sample: '带空格 ' + sp + ' 处 / 紧贴 ' + ns + ' 处' }] : []; }, fix: null },
  { id: 'SPACE_AROUND_FULLW', why: '全角标点自带宽度，两侧再加空格＝双倍间隙＋额外 token', scan: (t) => pos(t, /[\u4e00-\u9fff，。；：？！、）】》”] +[\u4e00-\u9fff，。；：？！、（】《“]|[，。；：？！、）】》”] +(?=[\u4e00-\u9fff])/g), fix: (s) => s.replace(/([\u4e00-\u9fff，。；：？！、）】》”]) +(?=[\u4e00-\u9fff，。；：？！、（】《“])/g, '$1').replace(/([，。；：？！、）】》”]) +(?=[\u4e00-\u9fff])/g, '$1') },
  { id: 'LONG_HAN_SENT', why: '单句 >60 汉字：判定要点被稀释', scan: (t) => t.split(/[。！？\n]/).map((x, i) => ({ line: i + 1, sample: x.slice(0, 40), han: (x.match(/[\u4e00-\u9fff]/g) || []).length })).filter((x) => x.han > 60), fix: null },
];
function pos(t, re) {
  const out = [];
  t.split('\n').forEach((l, li) => { re.lastIndex = 0; let m, n = 0; while ((m = re.exec(l)) && n < 30) { out.push({ line: li + 1, col: m.index + 1, sample: m[0].slice(0, 40) }); n++; } });
  return out;
}
export function check({ text } = {}) {
  if (typeof text !== 'string' || !text) throw new Error('lang:check needs text');
  const hits = [];
  for (const r of RULES) for (const h of r.scan(text)) hits.push({ rule: r.id, why: r.why, fixable: !!r.fix, ...h });
  const byRule = {};
  for (const h of hits) byRule[h.rule] = (byRule[h.rule] || 0) + 1;
  return { chars: [...text].length, violations: hits.length, fixable: hits.filter((h) => h.fixable).length, needsRewrite: hits.filter((h) => !h.fixable).length, byRule, hits: hits.slice(0, 40) };
}
const numSeq = (t) => (String(t).match(/\d[\d.,]*/g) || []).map((x) => x.replace(/[.,]+$/, '')).join('|');
const hanSeq = (t) => (String(t).match(/[\u3400-\u9fff]/g) || []).join('');
const wordSeq = (t) => (String(t).match(/[A-Za-z][A-Za-z0-9_.+-]*/g) || []).map((x) => x.toLowerCase()).join('|');
export function fix({ text, target, dry = true } = {}) {
  if (typeof text !== 'string' || !text) throw new Error('lang:fix needs text');
  let out = text;
  const applied = [];
  for (const r of RULES) {
    if (!r.fix) continue;
    const before = out;
    out = r.fix(out);
    if (out !== before) applied.push({ rule: r.id, hits: r.scan(before).length });
  }
  const inv = { numbersSame: numSeq(text) === numSeq(out), hanSame: hanSeq(text) === hanSeq(out), wordsSame: wordSeq(text) === wordSeq(out) };
  const broke = Object.entries(inv).filter(([, v]) => !v).map(([k]) => k);
  if (broke.length) return { reverted: true, broke, applied: [], tokensBefore: tokens(text).tokens, tokensAfter: tokens(text).tokens, text };
  const tb = tokens(text).tokens, ta = tokens(out).tokens;
  let written = false;
  const file = target || process.env.SOP_LANG_TARGET || null;
  if (!dry && file && out !== text) { if (!existsSync(file)) throw new Error('lang:fix target 不存在: ' + file); writeFileSync(file, out, 'utf8'); written = true; }
  const manual = RULES.filter((r) => !r.fix).flatMap((r) => r.scan(out).length ? [r.id] : []);
  return { reverted: false, applied, charsBefore: [...text].length, charsAfter: [...out].length, tokensBefore: tb, tokensAfter: ta, tokensDelta: ta - tb, invariants: inv, needsRewrite: manual, dry, written, text: out };
}
export function pair({ zh, en, enc = 'c100' } = {}) {
  if (!zh || !en) throw new Error('lang:pair needs zh and en');
  const a = counts(zh), b = counts(en), ta = tokens(zh, enc), tb = tokens(en, enc);
  const na = zh.match(/\d[\d.,]*/g) || [], nb = new Set(en.match(/\d[\d.,]*/g) || []);
  const missing = na.filter((x) => !nb.has(x));
  const wa = new Set((zh.match(/[A-Za-z][A-Za-z0-9_+.-]{2,}/g) || []).map((x) => x.toLowerCase()));
  const wb = new Set((en.match(/[A-Za-z][A-Za-z0-9_+.-]{2,}/g) || []).map((x) => x.toLowerCase()));
  const lostTerms = [...wa].filter((x) => !wb.has(x));
  return {
    enc, tokens: { zh: ta.tokens, en: tb.tokens }, sources: { zh: ta.source, en: tb.source },
    chars: { zh: a.chars, en: b.chars }, ratioEnOverZh: Math.round(1000 * tb.tokens / ta.tokens) / 1000,
    tokensPerChar: { zh: Math.round(10000 * ta.tokens / a.chars) / 10000, en: Math.round(10000 * tb.tokens / b.chars) / 10000 },
    tokensPerSentence: { zh: Math.round(100 * ta.tokens / Math.max(1, a.sents)) / 100, en: Math.round(100 * tb.tokens / Math.max(1, b.sents)) / 100 },
    verdict: ta.tokens > tb.tokens ? 'EN_CHEAPER' : tb.tokens > ta.tokens ? 'ZH_CHEAPER' : 'EQUAL',
    savingsPct: Math.round(100 * Math.abs(ta.tokens - tb.tokens) / Math.max(ta.tokens, tb.tokens)),
    fidelity: { numbersMissingInEn: missing.slice(0, 8), termsLost: lostTerms.slice(0, 8), grade: missing.length ? 'LOSSY:数字未对齐' : lostTerms.length > 2 ? 'CHECK:术语映射缺失' : 'OK' },
  };
}
export function calib({ samples } = {}) {
    const list = samples || (() => {
      const here = dirname(fileURLToPath(import.meta.url));
      const fx = [join(here, '..', 'test', 'fixtures', 'tokset.json'), join(here, '..', '..', 'test', 'fixtures', 'tokset.json')].find(existsSync);
      if (!fx) throw new Error('lang:calib 缺标定样本（test/fixtures/tokset.json）；改传 samples:[{k,t}]');
      return JSON.parse(readFileSync(fx, 'utf8')).map((x) => ({ k: x.k, t: x.t }));
    })();
  const per = [];
  for (const s of list) {
    if (!s.t) continue;
    const r = tokens(s.t, 'c100');
    if (!String(r.source).startsWith('tiktoken')) throw new Error('lang:calib 需要本机 tiktoken，当前不可用');
    const e = estTokens(s.t, 'c100');
    per.push({ k: s.k, real: r.tokens, est: e, errPct: Math.round(1000 * Math.abs(e - r.tokens) / r.tokens) / 10 });
  }
  const mae = Math.round(100 * per.reduce((a, b) => a + b.errPct, 0) / Math.max(1, per.length)) / 100;
  const long = per.filter((x) => x.real > 200);
  return { samples: per.length, maePct: mae, maeLongText: Math.round(100 * long.reduce((a, b) => a + b.errPct, 0) / Math.max(1, long.length)) / 100, longN: long.length, worst: per.reduce((a, b) => (b.errPct > a.errPct ? b : a), per[0]), verdict: mae <= 20 ? 'CALIBRATED' : 'OFF', per };
}
