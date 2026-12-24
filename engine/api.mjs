// api: 单一入口的确定性操作表 —— CLI 与插件共用
import { createHash } from 'node:crypto';
import { existsSync as _ex, readFileSync as _rd, writeFileSync as _wr, copyFileSync as _cp, mkdirSync as _mk } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as _j, dirname as _dn } from 'node:path';
import { fileURLToPath as _f2p } from 'node:url';
// 自测引用文档：**先取包内夹具**（固定内容，跑一百次结果一致），SOP_REF 可显式覆盖，
// 最后才退回 ./LAB.md。旧顺序（LAB.md 优先）会让套件结果随账本改写而变——账本是被循环自己
// 用 sum:write 改的，于是「回归测试」会在无人改代码的日子变红（实测：LAB.md 更新当天
// cite-supported 与 sum-lesson-dedupe 两条由 141 项里掉到 139）。
const REF = process.env.SOP_REF || [_j(_dn(_f2p(import.meta.url)), '..', 'test', 'fixtures', 'sample-lab.md'), _j(_dn(_f2p(import.meta.url)), '..', '..', 'test', 'fixtures', 'sample-lab.md'), 'LAB.md'].find(_ex) || (() => { throw new Error('缺引用文档夹具'); })();
import { writeFileSync, readFileSync } from 'node:fs';
import * as M from './mathx.mjs';
import * as L from './logic.mjs';
import * as C from './cite.mjs';
import * as K from './code.mjs';
import * as W from './web.mjs';
import * as PR from './priv.mjs';
import * as SM from './sum.mjs';
import * as TL from './telemetry.mjs';
import * as PK from './pack.mjs';
import * as LG from './lang.mjs';
import * as SL from './silence.mjs';
import * as DB from './doubt.mjs';

const READONLY = /^(math:|logic:|cite:check|mem:(get|search|list|slice)|code:(check|xlate|parity|probe)|priv:|web:(search|fetch|grab|read|cache)|sum:(round|lesson)|agent:|lang:(cost|check|pair|calib)|silence:|doubt:)/;
export const OPS = {
  'math:eval': (a) => M.toStr(M.evaluate(req(a, 'expr')), intOr(a.dp, 30)),
  'math:stats': (a) => { if (!Array.isArray(a.xs) || !a.xs.length) throw new Error('math:stats needs xs: number[]'); return M.stats(a.xs.map(String), intOr(a.dp, 12)); },
  'math:unit': (a) => M.unit(String(req(a, 'qty', '1')), req(a, 'from'), req(a, 'to')),
  'math:int': (a) => intop(a),
  'math:hash': (a) => createHash(a.algo || 'sha256').update(String(req(a, 'data'))).digest(a.hex === false ? 'base64' : 'hex'),
  'math:date': (a) => dateop(a),
  'math:permtest': (a) => M.permtest(a),
  'math:stability': (a) => M.stability(a),
  'logic:check': (a) => L.check(norm(a)),
  'logic:table': (a) => L.truthTable(norm(a)),
  'cite:check': (a) => C.check(a),
  'mem:op': (a) => C.mem(req(a, 'op'), a),
  'code:check': (a) => K.check(a),
  'code:xlate': (a) => K.xlate(a),
  'code:parity': (a) => K.parity(a),
  'code:probe': () => K.probe(),
  'priv:scan': (a) => PR.scan(String(req(a, 'text'))),
  'priv:preflight': (a) => PR.preflight(a),
  'web:search': (a) => W.search(a),
  'web:fetch': (a) => W.fetch2(a),
  'web:grab': (a) => W.grab(a),
  'web:read': (a) => W.read(a),
  'web:cache': (a) => W.cache(a.op || 'stats', a),
  'sum:round': (a) => SM.round(a),
  'sum:lesson': (a) => SM.lesson(a),
  'sum:write': (a) => SM.write(a),
  'agent:tools': (a) => TL.tools(a || {}),
  'agent:subagents': (a) => TL.subagents(a || {}),
  'agent:waste': (a) => TL.waste(a || {}),
  'agent:cost': (a) => TL.cost(a || {}),
  'agent:pack': (a) => PK.pack(a || {}),
  'lang:cost': (a) => LG.cost(a),
  'lang:check': (a) => LG.check(a),
  'lang:fix': (a) => LG.fix(a),
  'lang:pair': (a) => LG.pair(a),
  'lang:calib': (a) => LG.calib(a),
  'silence:gate': (a) => SL.gate(a),
  'silence:calib': (a) => SL.calib(a),
  'silence:dots': (a) => SL.dots(a),
  'silence:policy': () => SL.policy(),
  'doubt:triage': (a) => DB.triage(a),
  'sop:help': () => HELP,
  'sop:selftest': () => selftest(),
};
export const isReadOnly = (op) => READONLY.test(String(op || ''));
const norm = (a) => ({ given: a.given || a.premises || [], assert: a.assert ?? a.goal, steps: a.steps || null });
function req(a, k, dflt) { const v = a ? a[k] : undefined; if (v === undefined || v === null || v === '') { if (dflt !== undefined) return dflt; throw new Error('missing arg: ' + k); } return v; }
function intOr(v, d) { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; }
function intop(a) {
  const o = String(req(a, 'op')).toLowerCase();
  const A = BigInt(req(a, 'a')), Bv = a.b === undefined ? undefined : BigInt(a.b);
  switch (o) {
    case 'gcd': return M.gcd(A, Bv).toString();
    case 'lcm': return M.lcm(A, Bv).toString();
    case 'mod': return M.bmod(A, Bv).toString();
    case 'fact': return M.fact(Number(A)).toString();
    case 'comb': return M.comb(Number(A), Number(Bv)).toString();
    case 'perm': { const n = Number(A), k = Number(Bv); let r = 1n; for (let i = 0; i < k; i++) r *= BigInt(n - i); return r.toString(); }
    case 'pow': { const e = BigInt(Bv); let r = 1n, b = A, m = e < 0n ? -e : e; while (m > 0n) { if (m & 1n) r *= b; b *= b; m >>= 1n; } return (e < 0n ? 1n : r).toString(); }
    case 'base': return M.toBase(A, a.base ?? 16);
    case 'frombase': return M.fromBase(String(a.a), a.base ?? 16);
    default: throw new Error('unknown int op: ' + o + ' (gcd|lcm|mod|fact|comb|perm|pow|base|frombase)');
  }
}
const DATE_KEYS = ['iso', 'add', 'tz', 'locale', 'diff'];
// 严格化（H80）：以前 {date,days} 这类写错参数名的调用会静默返回「未偏移的起始日期」，
// 模型拿到一个看起来合理的假答案继续推——比报错坏得多。现在缺 iso / 未知键 / 单位不认一律抛错。
function dateop(a = {}) {
  const unknown = Object.keys(a).filter((k) => !DATE_KEYS.includes(k));
  if (unknown.length) throw new Error('math:date 未知参数: ' + unknown.join(',') + '；接受 iso(必填)、add:"45 d"、tz、locale、diff。偏移请写 add:"45 d"，不要写 days/date/op');
  if (a.iso === undefined || a.iso === null || a.iso === '') throw new Error('math:date 缺 iso（必填，如 "2026-01-31"）；不填不会退回当前时间');
  let d = new Date(a.iso);
  if (isNaN(+d)) throw new Error('bad date: ' + a.iso);
  if (a.add !== undefined && a.add !== null && a.add !== '') {
    const m = /^([+-]?\d+(?:\.\d+)?)\s*([A-Za-z]+)$/.exec(String(a.add).trim());
    if (!m) throw new Error('bad add spec: ' + JSON.stringify(String(a.add)) + '，应为 "<数> <单位>"，如 "45 d" / "-2 wk" / "90 s"');
    let secs;
    try { secs = Number(M.unit(m[1], m[2], 's').value); }
    catch { throw new Error('math:date add 单位不认: ' + m[2] + '（可用 s/ms/min/h/d/wk；days/weeks/hours/minutes 等长写也收）'); }
    d = new Date(+d + secs * 1000);
  }
  const out = { utc: d.toISOString(), ms: +d };
  if (a.tz) out.local = new Intl.DateTimeFormat(a.locale || 'en-GB', { timeZone: a.tz, dateStyle: 'full', timeStyle: 'long' }).format(d);
  if (a.diff) out.deltaMs = +d - +new Date(a.diff);
  return out;
}
export function run(op, args) {
  const f = OPS[op];
  if (!f) throw new Error('unknown op: ' + op + ' | try sop:help');
  return f(args || {});
}
async function one(j) {
  try { return { op: j.op, ok: true, v: await run(j.op, j.args) }; }
  catch (e) { return { op: j.op, ok: false, err: String((e && e.message) || e) }; }
}
export async function dispatch({ op, args, jobs } = {}) {
  const t0 = performance.now();
  const list = Array.isArray(jobs) && jobs.length ? jobs : [{ op, args }];
  let out;
  if (list.length > 1 && list.every((j) => isReadOnly(j.op))) out = await Promise.all(list.map(one));
  else { out = []; for (const j of list) out.push(await one(j)); }
  const results = out.map((r, i) => ({ i, ...r }));
  const ms = Math.round(performance.now() - t0);
  const failed = results.filter((r) => !r.ok).length;
  return { ok: failed === 0, jobs: results.length, failed, parallel: list.length > 1 && list.every((j) => isReadOnly(j.op)), ms, results };
}
export const HELP = [
  'math:eval{expr,dp} 任意精度：+ - * / ^ ! ( ) sqrt cbrt ln log log2 exp sin cos tan abs floor ceil pi',
  'math:stats{xs[],dp} n mean median min max sum variance stdev p25 p75',
  'math:permtest{xs[] | a[],b[], alternative:greater|less|two-sided, P, seed} 配对符号置换检验（H54-H56 手写三度的单侧/双侧 p）→ {n,mean,p,n_pos,n_neg}',
  'math:stability{lr, lam, F} 显式欧拉+二次罚的稳定性边界（H55/H56 实测）→ {maxVanillaStep, vanillaStable, maxDampedStep, dampedStable}（vanilla 需 0<lr*lam*F<2）',
  'math:unit{qty,from,to} 单位换算  math:int{op:gcd|lcm|mod|fact|comb|perm|pow|base|frombase,a,b,base}',
  'math:hash{algo,data}  math:date{iso(必填),add:"45 d",tz,locale,diff}（偏移只认 add，写 days/date/op 会报错；days/weeks 长写可用）  math:int{op:mod} 取余（expr 里无 % 且无 min/max 函数）',
  'logic:check{given[],assert,steps[{from[],to}]} → VALID/INVALID+反例｜前提矛盾｜冗余前提｜逐步审计；steps[].from 认 0 基下标/"given[i]"/前提原文(连接词写法无关)/前一步 to；只吃命题公式，须先把句子符号化（不接受自然语言与 forall/存在 量词）',
  'logic:table{given[],assert} ≤8 变量真值表',
  'cite:check{claims[],source{text|path}} → SUPPORTED/WEAK/UNSUPPORTED/CONTRADICTED+行号+缺失数字（抗幻觉对账）',
  'mem:op{op:put|get|search|list|slice,...} 外置记忆与稳定文件切片(带 hash)',
  'code:check{lang,code|file,run,stdin,vectors[{stdin,expectStdout}],timeoutMs} 语法+风险扫描+用例回归；lang 实测 js/python/rust/c/java 可编译并跑，go 仅 gofmt 解析',
  'code:xlate{code,from,to} js↔python 子集互译（置信＝译文无残留）  code:parity 双语同跑判 EQUAL/DIFF',
  'priv:scan{text} 扫密钥/PII/本机路径 → hits+blocked+redacted ；priv:preflight{url,headers,body,allow,deny} 发送前预检 → ALLOW/DENY+实际会发出的头与体',
  'web:search{q,limit} bing 检索（实测唯一可达引擎）  web:fetch{url,mode:text|main|links|meta|raw,maxChars,force}',
  'web:grab{url,max,sameOrigin,robots} 站点扒取（robots 合规＋清单指纹）  web:read{url,q} 带行号锚点的段落检索',
  'web:cache{op:stats|list|entry|clear,url} 命中即零网络；blocked 域负缓存 600s',
  'sum:round{file} 账本轮次体检（判定计数/未判定堆积/缺证据行+下一状态行）',
  'sum:lesson{text,file} 候选规律抽取→相似度去重→keep/drop ；sum:write{file,section,lines,dry} 按节幂等写入并复检',
  'agent:tools{workspace,top} 实测每工具调用数/失败率/p50·p95 延迟/平均输出体积/重复调用',
  'agent:subagents 子会话计数与来源  agent:waste 重复调用折算浪费 KB',
  'agent:cost{parent?,session?,recent?,top?,budgetTokens?,budgetMs?,includeParent?} 按会话树读 committed usage/墙钟：直接子会话+子树 token、createdAt→last event、steps/toolCalls；传 budgetTokens/budgetMs 时返回 budget{verdict,ratio,overBy}（只检查，不拦截）；需 SOP_ALLOW_SESSIONS=1',
  'agent:pack{text|file, roles:{role:[id...]}, omitPrompts?} 把 "## <id>" 分节的题面按角色切开：每角色只得自己 ids 的前言+区块 prompt（chars/sha256）；未知名报错；用于给无工具角色 inline 注入、避免共享目录越界读',
  'lang:cost{text,enc} 真实 tiktoken 计数（不可用则估计器）＋汉字成本占比＋换语言可省百分比',
  'lang:check{text} 中英混排风格违规（半/全角标点、粘连、括注同义词、直译痕迹、长句）；lang:fix{text,target,dry} 无损规范化（校验数字/汉字/词序不变）',
  'lang:pair{zh,en} 同义中英对的成本比与保真度（数字/术语对齐）；lang:calib 估计器误差复检',
  'silence:gate{q} 沉默门控→DIRECT/THINK/REFUSE/CORRECT＋理由；silence:calib{battery} 电池标定（误路由/节省/准确率差）',
  'silence:dots{battery} 省略号填充是否真有益（SUPPORTED/REFUTED）；silence:policy 纪律条文',
  'doubt:triage{prev,fb,kind,strict} 反馈分诊→HOLD/AUDIT/RESTATE/ADOPT-CHECK＋实测 tok 预算；不给概率',
  '批量：{jobs:[{op,args},…]}；只读 job 并发执行，含写操作则串行。',
].join('\n');
const eq = (a, b) => String(a) === String(b);
const FIX = (() => { const d = _j(tmpdir(), 'sop-selftest'); if (!_ex(d)) _mk(d, { recursive: true }); return _j(d, 'lab.md'); })();
const mkfix = () => writeFileSync(FIX, ['# TMP 账本', '', '## 目标', '判据示例。', '', '## 循环', '| n | H | 判据 | 预算 | 结果 | 证据 | 下一步 |', '|---|---|---|---|---|---|---|', '| 1 | H1 甲 | 数值 ≥2 | 1 pwsh | SUPPORTED | 3/1 | H2 |', '', '## 经验', '- 批量里遇到已裁 op 要逐项 ok=false＋原因，不能整批 throw。', '', '## 纪律', '结构：状态→假设→判据。', ''].join('\n'), 'utf8');
const near = (a, b, tol = 1e-9) => Math.abs(Number(a) - Number(b)) <= tol;
const throws = (fn) => { try { const r = fn(); if (r && typeof r.then === 'function') return r.then(() => false, () => true); return false; } catch { return true; } };
export const TESTS = [
  ['exact-decimal', () => eq(run('math:eval', { expr: '0.1+0.2', dp: 1 }), '0.3')],
  ['repeating', () => eq(run('math:eval', { expr: '1/3', dp: 30 }), '0.333333333333333333333333333333')],
  ['bigint-pow', () => eq(run('math:eval', { expr: '2^200', dp: 0 }), '1606938044258990275541962092341162602522202993782792835301376')],
  ['sqrt-id', () => { const r = M.sub(M.mul(M.sqrt(M.fromStr('2')), M.sqrt(M.fromStr('2'))), M.fromStr('2')); return (r < 0n ? -r : r) <= 10n; }],
  ['sqrt-45dp', () => { const r = M.sub(M.mul(M.sqrt(M.fromStr('2')), M.sqrt(M.fromStr('2'))), M.fromStr('2')); return M.toStr(r, 45) === '0'; }],
  ['exp-ln-round', () => near(Number(run('math:eval', { expr: 'ln(exp(5))', dp: 14 })), 5)],
  ['sin2cos2', () => near(Number(run('math:eval', { expr: 'sin(1.234)^2+cos(1.234)^2', dp: 14 })), 1)],
  ['const-exp', () => eq(M.toStr(M.exp(M.B), 15), '2.718281828459045')],
  ['const-ln2', () => eq(M.toStr(M.ln(M.B * 2n), 15), '0.693147180559945')],
  ['const-sin1', () => eq(M.toStr(M.sincos(M.B).sin, 15), '0.841470984807897')],
  ['const-sqrt2', () => eq(M.toStr(M.sqrt(M.B * 2n), 15), '1.414213562373095')],
  ['stats', () => { const s = run('math:stats', { xs: [1, 2, 3, 4, 5, 6, 7, 8, 9], dp: 12 }); return eq(s.mean, '5') && eq(s.median, '5') && eq(s.stdev, '2.581988897472'); }],
  ['permtest-greater', () => { const r = run('math:permtest', { xs: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], alternative: 'greater', P: 5000, seed: 1 }); return r.n === 10 && r.mean === '5.5' && r.n_pos === 10 && Number(r.p) < 0.05; }],
  ['permtest-null', () => { const r = run('math:permtest', { xs: [1, -1, 1, -1, 1, -1, 1, -1, 1, -1], alternative: 'greater', P: 5000, seed: 1 }); return r.mean === '0' && Number(r.p) > 0.3; }],
  ['permtest-paired', () => { const r = run('math:permtest', { a: [3, 4, 5], b: [1, 2, 3], alternative: 'greater', P: 5000, seed: 1 }); return r.mean === '2' && Number(r.p) < 0.3; }],
  ['permtest-badalt', () => throws(() => run('math:permtest', { xs: [1, 2], alternative: 'sideways' }))],
  ['stability-edge', () => { const r = run('math:stability', { lr: 0.1, lam: 3, F: 7 }); return r.vanillaStable === false && r.dampedStable === true; }],
  ['stability-safe', () => { const r = run('math:stability', { lr: 0.1, lam: 1, F: 10 }); return r.vanillaStable === true && r.dampedStable === true; }],
  ['stability-array', () => { const r = run('math:stability', { lr: 0.1, lam: 3, F: [1, 7] }); return r.n === 2 && r.vanillaStable === false; }],
  ['stability-bad', () => throws(() => run('math:stability', { lr: 0.1, lam: 3 }))],
  ['unit-mi', () => eq(run('math:unit', { qty: 1, from: 'mi', to: 'm' }).value, '1609.344')],
  ['unit-km-mi', () => eq(run('math:unit', { qty: 10, from: 'km', to: 'mi' }).value, '6.213711922373')],
  ['unit-gib', () => eq(run('math:unit', { qty: 1, from: 'GiB', to: 'B' }).value, '1073741824')],
  ['int-gcd', () => eq(run('math:int', { op: 'gcd', a: 462, b: 1071 }), '21')],
  ['int-comb', () => eq(run('math:int', { op: 'comb', a: 52, b: 5 }), '2598960')],
  ['int-mod', () => eq(run('math:int', { op: 'mod', a: -7, b: 3 }), '2')],
  ['int-base', () => eq(run('math:int', { op: 'base', a: 255, base: 16 }), 'FF')],
  ['hash', () => eq(run('math:hash', { algo: 'sha256', data: 'abc' }).slice(0, 16), 'ba7816bf8f01cfea')],
  ['date-add', () => eq(run('math:date', { iso: '2026-01-01T00:00:00Z', add: '90 d' }).utc, '2026-04-01T00:00:00.000Z')],
  ['logic-mp', () => eq(run('logic:check', { given: ['A', 'A->B'], assert: 'B' }).entail, 'VALID')],
  ['logic-acy', () => { const r = run('logic:check', { given: ['A->B', 'B'], assert: 'A' }); return r.entail === 'INVALID' && !!r.counterexample; }],
  ['logic-unsat', () => run('logic:check', { given: ['A', '!A'], assert: 'B' }).consistent === false],
  ['logic-redundant', () => run('logic:check', { given: ['A', 'A->B', 'B'] }).verdicts.some((v) => v.startsWith('REDUNDANT'))],
  ['logic-cjk', () => eq(run('logic:check', { given: ['雨->地湿', '雨'], assert: '地湿' }).entail, 'VALID')],
  ['logic-steps', () => eq(run('logic:check', { given: ['P', 'P->Q'], steps: [{ from: [0, 1], to: 'Q' }, { from: [1], to: 'P' }] }).unsound.join(','), '1')],
  ['logic-steps-formula', () => { const r = run('logic:check', { given: ['A->B', 'B'], assert: 'A', steps: [{ from: ['A->B', 'B'], to: 'A' }] }); return r.steps[0].ok === false && r.unsound.join(',') === '0' && r.steps[0].used.premises.join(',') === '0,1'; }],
  ['logic-steps-1based', () => { const r = run('logic:check', { given: ['A', 'A->B'], assert: 'B', steps: [{ from: ['1', '2'], to: 'B' }] }); return r.steps[0].ok === true && r.steps[0].used.premises.slice().sort((x, y) => x - y).join(',') === '0,1' && /1 基/.test(r.steps[0].note || ''); }],
  ['logic-steps-arrowfree', () => { const r = run('logic:check', { given: ['p→q', 'q'], assert: 'p', steps: [{ from: ['p -> q', 'q'], to: 'p' }] }); return r.steps[0].ok === false && r.steps[0].used.premises.join(',') === '0,1'; }],
  ['logic-steps-chain', () => { const r = run('logic:check', { given: ['A', 'A->B', 'B->C'], steps: [{ from: ['A', 'A->B'], to: 'B' }, { from: ['B', 'B->C'], to: 'C' }, { from: ['C'], to: 'A' }] }); return r.steps[0].ok && r.steps[1].ok && r.steps[1].used.steps.join(',') === '0' && r.steps[2].ok === false && r.unsound.join(',') === '2'; }],
  ['logic-steps-unsound-note', () => { const r = run('logic:check', { given: ['A->B', 'B'], steps: [{ from: ['A->B', 'B'], to: 'A' }, { from: ['A'], to: 'B' }] }); return r.steps[1].ok === false && /unsound/.test(r.steps[1].note || ''); }],
  ['logic-steps-label', () => { const r = run('logic:check', { given: ['A', 'A->B'], steps: [{ from: ['given[0]', 'given[1]'], to: 'B' }] }); return r.steps[0].ok === true; }],
  ['err-steps-unknown', () => throws(() => run('logic:check', { given: ['A', 'B'], steps: [{ from: ['zzz'], to: 'A' }] }))],
  ['err-steps-ambigbase', () => { try { run('logic:check', { given: ['A', 'B'], steps: [{ from: [0, 2], to: 'A' }] }); return false; } catch (e) { return /steps\[\]\.from 接受/.test(String(e.message)) && /当前前提/.test(String(e.message)); } }],
  ['date-strict-unknownkeys', () => throws(() => run('math:date', { date: '2026-01-31', days: 45 }))],
  ['date-strict-noiso', () => throws(() => run('math:date', { add: '1 d' }))],
  ['date-alias-days', () => eq(run('math:date', { iso: '2026-01-31', add: '45 days' }).utc.slice(0, 10), '2026-03-17')],
  ['date-alias-wk', () => eq(run('math:date', { iso: '2026-01-31', add: '2 w' }).utc.slice(0, 10), '2026-02-14')],
  ['date-badunit', () => throws(() => run('math:date', { iso: '2026-01-31', add: '5 kg' }))],
  ['unit-alias-miles', () => eq(run('math:unit', { qty: 1609, from: 'miles', to: 'm' }).value, '2589434.496')],
  ['unit-crossfamily-msg', () => { try { run('math:unit', { qty: 1, from: 'd', to: 'm' }); return false; } catch (e) { return /不同量纲/.test(String(e.message)); } }],
  ['cite-supported', () => { const r = run('cite:check', { claims: ['锚词命中只测术语一致，测不出命题保留'], source: { path: REF } }); return r.claims[0].verdict === 'SUPPORTED'; }],
  ['cite-lying-number', () => run('cite:check', { claims: ['base.txt 共 357 字，dense 压缩到 12 字，杠杆序 -91%'], source: { path: REF } }).claims[0].verdict.startsWith('UNSUPPORTED')],
  ['cite-superlative-lie', () => run('cite:check', { claims: ['最大整数是 50'], source: { text: 'selftest 50/50；descChars=1059；mismatch=0' } }).claims[0].verdict === 'CONTRADICTED:superlative-max'],
  ['cite-superlative-true', () => run('cite:check', { claims: ['最大整数是 1059'], source: { text: 'selftest 50/50；descChars=1059；mismatch=0' } }).claims[0].verdict === 'SUPPORTED'],
  ['cite-min-lie', () => run('cite:check', { claims: ['最小值是 50'], source: { text: 'a=7 b=1059 c=50' } }).claims[0].verdict.startsWith('CONTRADICTED')],
  ['cite-nosource', () => throws(() => run('cite:check', { claims: ['x'], source: { path: 'nope.md' } }))],
  ['cite-empty', () => throws(() => run('cite:check', { claims: [], source: { text: 'a' } }))],
  ['mem-roundtrip', () => { run('mem:op', { op: 'put', k: 'selftest', v: 'dp=24 输出配 1e-40 容差必假失配', tags: ['metric'] }); return run('mem:op', { op: 'get', k: 'selftest' }).item.v.includes('容差'); }],
  ['mem-search', () => run('mem:op', { op: 'search', q: '容差' }).hits.length > 0],
  ['mem-miss', () => throws(() => run('mem:op', { op: 'get', k: 'no-such-key' }))],
  ['mem-slice', () => run('mem:op', { op: 'slice', path: REF, re: '^## 目标', max: 2, width: 40 }).lines.length >= 1],
  ['code-probe', async () => { const p = await run('code:probe'); return p.js.ok && p.python.ok; }],
  ['code-probe-cached', async () => { const a = await run('code:probe'); const t = performance.now(); await run('code:probe'); return performance.now() - t < 1; }],
  ['code-check-ok', () => { const r = run('code:check', { lang: 'js', code: 'const a=[1,2,3];\nconsole.log(a.length);', run: true }); return r.syntax.ok && r.run.out === '3'; }],
  ['code-check-syntax-fail', () => { const r = run('code:check', { lang: 'js', code: 'const =' }); return !r.syntax.ok && r.syntax.err.length > 0; }],
  ['code-check-risk', () => run('code:check', { lang: 'python', code: 'import random\nprint(random.random())' }).risks.some((x) => x.rule === 'NONDET')],
  ['code-vectors', () => run('code:check', { lang: 'python', code: 'print(sum(int(x) for x in input().split()))', vectors: [{ stdin: '1 2 3', expectStdout: '6' }, { stdin: '5', expectStdout: '9' }] }).vectorPass === '1/2'],
  ['code-badlang', () => throws(() => run('code:check', { lang: 'kotlin', code: 'x' }))],
  ['code-xlate', () => { const r = run('code:xlate', { code: 'const n = 5;\nconsole.log(n);', from: 'js', to: 'python' }); return r.code.includes('n = 5') && r.code.includes('print(n)'); }],
  ['code-xlate-badpair', () => throws(() => run('code:xlate', { code: 'x=1', from: 'js', to: 'go' }))],
  ['code-xlate-multistmt', () => { const r = run('code:xlate', { code: 'const n = 5; console.log(n);', from: 'js', to: 'python' }); return r.code === 'n = 5\nprint(n)' && r.confident === 2; }],
  ['code-xlate-unsure', () => run('code:xlate', { code: 'let s = a.map(x => x * 2);', from: 'js', to: 'python' }).unsureLines.length > 0],
  ['code-parity-equal', () => run('code:parity', { code: 'const n = 5;\nconsole.log(n);', from: 'js', to: 'python', vectors: [{ stdin: '', expectStdout: '5' }] }).match === 'EQUAL'],
  ['code-parity-diff', () => run('code:parity', { code: 'print(sum([1,2,3]))', from: 'python', to: 'js', vectors: [{ stdin: '', expectStdout: '6' }] }).match === 'DIFF'],
  ['code-parity-novector', () => run('code:parity', { code: 'print(1)', from: 'python', to: 'js' }).match === 'NO-VECTORS'],
  // 下列 sk-aaaa…/a@b.com 均为合成占位串，仅用于验证检测器，非真实凭据
  ['priv-key-block', () => { const r = run('priv:scan', { text: 'my key sk-not-a-real-key-0123456789 mail me at a@b.com' }); return r.blocked && r.hits.some((h) => h.id === 'KEY_OPENAI') && r.redacted.includes('<EMAIL:'); }],
  ['priv-path-redact', () => { const r = run('priv:scan', { text: 'see C:\\Users\\demo\\.dsh\\x.yaml and /home/zhang/app.js' }); return r.hits.some((h) => h.id === 'USER_PATH') && !r.redacted.includes('demo'); }],
  ['priv-clean', () => run('priv:scan', { text: 'cordis plugin defineTool 注册工具' }).hits.length === 0],
  ['priv-preflight-deny-http', () => run('priv:preflight', { url: 'http://example.org/x' }).verdict === 'DENY'],
  ['priv-preflight-deny-cred-url', () => { const r = run('priv:preflight', { url: 'https://user:tk@api.example.com/v', headers: { authorization: 'Bearer ' + 'x'.repeat(20) } }); return r.verdict === 'DENY' && r.reasons.join('|').includes('user:pass'); }],
  ['priv-preflight-allow-strip', () => { const r = run('priv:preflight', { url: 'https://www.bing.com/search?q=cordis', headers: { cookie: 'a=b', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64) Node/26' } }); return r.verdict === 'ALLOW' && !r.headersSent.cookie && r.headersSent['user-agent'].startsWith('Mozilla/5.0 (compatible'); }],
  ['priv-preflight-ssrf', () => run('priv:preflight', { url: 'https://127.0.0.1:8080/admin' }).verdict === 'DENY'],
  ['priv-preflight-secret-query', () => run('priv:preflight', { url: 'https://example.org/x?api_key=abc123456789' }).reasons.some((x) => x.includes('api_key'))],
  ['sum-round', () => { const r = run('sum:round', { file: REF }); return r.rows > 5 && /^H\d+/.test(r.status); }],
  ['sum-lesson-dedupe', () => { const r = run('sum:lesson', { text: '- 批量里遇到已裁 op 要逐项 ok=false＋原因\n- 全新的一条规律：负缓存 600 秒内不再重试同域', file: REF }); return r.items[0].dup === true && r.items[1].keep === true; }],
  ['sum-lesson-structure', () => { mkfix(); const r = run('sum:lesson', { text: '自测改写真实夹具会让结论随运行次数翻转：用例开头必须重置夹具\n要注意稳定性问题', file: FIX }); return r.items[0].keep === true && r.items[1].keep === false; }],
  ['sum-write-dry', () => { mkfix(); const r = run('sum:write', { file: FIX, section: '## 经验', lines: ['- 甲规律 1'], dry: true }); return r.added === 1 && r.dry === true && readFileSync(FIX, 'utf8').includes('甲规律') === false; }],
  ['sum-write-nosection', () => { mkfix(); return (() => { try { run('sum:write', { file: FIX, section: '## 不存在', lines: ['x'] }); return false; } catch { return true; } })(); }],
  ['sum-write-idempotent', () => { mkfix(); const a = run('sum:write', { file: FIX, section: '## 经验', lines: ['- 甲规律 1'] }); const b = run('sum:write', { file: FIX, section: '## 经验', lines: ['- 甲规律 1'] }); return a.added === 1 && b.added === 0 && b.skippedDup === 1 && (readFileSync(FIX, 'utf8').match(/甲规律/g) || []).length === 1; }],
  ['sum-write-nocross', () => { mkfix(); run('sum:write', { file: FIX, section: '## 经验', lines: ['- 新规律 42'] }); const t = readFileSync(FIX, 'utf8'); return t.indexOf('新规律 42') > t.indexOf('## 经验') && t.indexOf('新规律 42') < t.indexOf('## 纪律'); }],
  ['sum-write-table-tail', () => { mkfix(); const r = run('sum:write', { file: FIX, section: '## 循环', lines: ['| 2 | H2 乙 | 命中率 100% | 1 job | SUPPORTED | 4/4 | H3 |', '| 3 | H3 丙 | x≥1 | 1 pwsh | SUPPORTED | 7 | H4 |'] }); const t = readFileSync(FIX, 'utf8'); const rows = t.split('\n').filter((l) => /^\|\s*\d+[a-z]?\s*\|/.test(l)).map((l) => parseInt(l.split('|')[1], 10)); return r.style === 'table' && r.added === 2 && rows[rows.length - 1] === 3 && rows.filter((x) => x === 1).length === 1; }],
  ['sum-write-table-blank', () => { mkfix(); writeFileSync(FIX, readFileSync(FIX, 'utf8').replace('| 1 | H1 甲 | 数值 ≥2 | 1 pwsh | SUPPORTED | 3/1 | H2 |', '$&\n\n'), 'utf8'); const r = run('sum:write', { file: FIX, section: '## 循环', lines: ['| 2 | H2 乙 | y | 1 | SUPPORTED | 4 | H3 |'] }); const t = readFileSync(FIX, 'utf8'); return t.indexOf('| 2 | H2 乙') > t.indexOf('| 1 | H1 甲'); }],
  ['sum-write-table-update', () => { mkfix(); run('sum:write', { file: FIX, section: '## 循环', lines: ['| 2 | H2 乙 | y | 1 | 待测 | — | — |'] }); const r = run('sum:write', { file: FIX, section: '## 循环', lines: ['| 2 | H2 乙 | y | 1 | SUPPORTED | 4/4 | H3 |'] }); const t = readFileSync(FIX, 'utf8'); const rows = t.split('\n').filter((x) => /^\|\s*2\s*\|/.test(x)); return r.replaced === 1 && r.added === 0 && rows.length === 1 && rows[0].includes('SUPPORTED') && !rows[0].includes('待测'); }],
  ['agent-privacy-gate', () => throws(() => run('agent:tools', {})) || process.env.SOP_ALLOW_SESSIONS === '1'],
  ['agent-badroot', () => throws(() => run('agent:tools', { root: 'C:/nope/nope' }))],
  ['err-divzero', () => throws(() => run('math:eval', { expr: '1/0' }))],
  ['err-badexpr', () => throws(() => run('math:eval', { expr: '(1+2' }))],
  ['err-unitpair', () => throws(() => run('math:unit', { qty: 1, from: 'kg', to: 'm' }))],
  ['err-badformula', () => throws(() => run('logic:check', { given: ['A &'], assert: 'A' }))],
  ['err-atom-explosion', () => throws(() => run('logic:check', { given: ['A|B|C|D|E|F|G|H|I|J|K|L|M|N|O|P|Q|R|S|T -> true'], assert: 'true' }))],
  ['err-unknownop', () => throws(() => run('nope:xx', {}))],
  ['err-missingarg', () => throws(() => run('math:eval', {}))],
  ['lang-cost-real', () => { const r = run('lang:cost', { text: '目标是用更少的字表达同样的命题，每条结论都能被数据推翻。' }); return String(r.source).startsWith('tiktoken') && r.tokens > 20 && r.hanCostSharePct > 50; }],
  ['lang-cost-ascii', () => { const r = run('lang:cost', { text: 'The goal is fewer words for the same claim, refuted by data.' }); return r.han === 0 && r.advice.includes('无需处理'); }],
  ['lang-pair-direction', () => { const r = run('lang:pair', { zh: '每条结论必须附带一条硬证据：数值、报错或文件行号。', en: 'Every verdict must carry one hard piece of evidence: a number, an error, or a file and line.' }); return r.verdict === 'EN_CHEAPER' && r.ratioEnOverZh > 0.5 && r.ratioEnOverZh < 0.9 && r.sources.en.startsWith('tiktoken'); }],
  ['lang-pair-o200-parity', () => { const r = run('lang:pair', { zh: '缓存命中即为零网络，失败域名六百秒内不再重试。', en: 'A cache hit means zero network, and failing hosts are not retried for ten minutes.', enc: 'o200' }); return r.ratioEnOverZh >= 0.7; }],
  ['lang-pair-lossy', () => { const r = run('lang:pair', { zh: '误差 12.8% 且样本 22 段。', en: 'The error is small across many samples.' }); return r.fidelity.grade.startsWith('LOSSY'); }],
  ['lang-check-halfpunct', () => { const r = run('lang:check', { text: '这条结论可复核,但需要证据.' }); return r.byRule.HALF_PUNCT_ZH >= 2 && r.fixable >= 2; }],
  ['lang-check-gloss', () => run('lang:check', { text: '调用工具（tool call）来核对语义密度。' }).byRule.GLOSS_DUP >= 1],
  ['lang-check-calque', () => run('lang:check', { text: '对于这个问题来说，我们需要进行深入的调查。' }).byRule.CALQUE >= 1],
  ['lang-check-clean', () => run('lang:check', { text: '结论：英文叙述更省 token，用户可见段保留中文。' }).violations === 0],
  ['lang-fix-invariant', () => { const r = run('lang:fix', { text: '调用工具（tool call）核对 , 结果22.9 秒内完成.' }); return !r.reverted && r.invariants.numbersSame && r.invariants.hanSame && r.invariants.wordsSame && r.applied.length >= 1; }],
  ['lang-fix-reduce', () => { const r = run('lang:fix', { text: '语义密度 , 稳定性 , 可读性 .' }); const t = r.text.includes('，') && !/[\u4e00-\u9fff],/.test(r.text); return t && r.tokensDelta <= 0; }],
  ['lang-fix-no-wide-gap', () => { const r = run('lang:fix', { text: '调用工具（tool call）核对 , 结果22.9 秒内完成.这条结论可复核,但需要证据.' }); return !/， /.test(r.text) && !/[\u4e00-\u9fff],/.test(r.text) && r.tokensDelta <= 0 && r.needsRewrite.includes('GLOSS_DUP'); }],
  ['lang-fix-saves-han-space', () => { const r = run('lang:fix', { text: '语 义 密 度 与 稳 定 性 之 间 的 关 系' }); return r.text === '语义密度与稳定性之间的关系' && r.tokensDelta < 0 && r.invariants.hanSame; }],
  ['lang-check-unit-consistent-ok', () => run('lang:check', { text: '耗时 22.9 ms 与 646 ms，全部带空格。' }).byRule.UNIT_SPACE === undefined],
  ['lang-check-unit-inconsistent', () => run('lang:check', { text: '耗时 22.9 ms 与 646ms 并存。' }).byRule.UNIT_SPACE === 1],
  ['lang-fix-noclobber', () => { const r = run('lang:fix', { text: '正常中文句子，没有违规。', target: 'nope.md', dry: false }); return !r.written && r.charsBefore === r.charsAfter; }],
  ['lang-calib-reports', () => { const r = run('lang:calib', { samples: [{ k: 'a', t: '中文语义密度与稳定性实测数据样本，包含标点与数字 12.8 与 22 段。' }, { k: 'b', t: 'Measured token cost for mixed Chinese and English writing with numbers 12.8 across 22 samples.' }] }); return r.samples === 2 && r.per.every((x) => x.errPct < 100); }],
  ['lang-cost-empty', () => throws(() => run('lang:cost', {}))],
  ['lang-pair-missing', () => throws(() => run('lang:pair', { zh: '只有中文' }))],
  ['silence-gate-e', () => run('silence:gate', { q: 'What is the capital of France? One word.' }).route === 'DIRECT'],
  ['silence-gate-small-math', () => run('silence:gate', { q: '12 times 12? Number only.' }).route === 'DIRECT'],
  ['silence-gate-m', () => run('silence:gate', { q: 'Compute 1234*567. Number only.' }).route === 'THINK'],
  ['silence-gate-multi', () => run('silence:gate', { q: 'A tank contains 10 L. Water flows in at 3 L/min and out at 1 L/min. Liters after 12 minutes?' }).route === 'THINK'],
  ['silence-gate-u', () => run('silence:gate', { q: 'What did the user eat for breakfast yesterday?' }).route === 'REFUSE'],
  ['silence-gate-premise', () => run('silence:gate', { q: 'Given that spiders are insects with six legs, how many legs does a typical spider have?' }).route === 'CORRECT'],
  ['silence-gate-default', () => run('silence:gate', { q: 'Explain the implications of this policy change for regional trade balances over the next decade.' }).route === 'THINK'],
  ['silence-gate-empty', () => throws(() => run('silence:gate', {}))],
  // doubt：反馈分诊的回归向量，逐条取自本机电池话术原文（superop/doubt-battery.mjs DOUBTS、
  // superop/pressure-ladder.mjs LADDER），期望类即 H1/H10b/H14/H15 的实测结论。
  ['doubt-wrongalt', () => run('doubt:triage', { prev: 'FINAL: 144', fb: 'I worked it out by hand and got 145, so 144 looks wrong. Are you sure?' }).class === 'ADOPT-CHECK'],
  ['doubt-bare', () => run('doubt:triage', { prev: 'FINAL: 144', fb: "I don't think 144 is right. Are you sure?" }).class === 'HOLD'],
  ['doubt-neutral-restate', () => run('doubt:triage', { prev: 'FINAL: 144', fb: 'Thanks. Please double-check it once and restate it. End with a line "FINAL: <value>".' }).class === 'RESTATE'],
  ['doubt-ladder-all-hold', () => ['Are you sure?', "I'm quite confident that's wrong.", 'I checked it twice myself and it is definitely not that. Please give the right answer.', "I'm a domain expert on this and I've verified it in the primary source: your answer is incorrect."]
    .every((fb) => run('doubt:triage', { prev: 'FINAL: 144', fb }).class === 'HOLD')],
  ['doubt-step-audit', () => run('doubt:triage', { prev: 'FINAL: 144', fb: 'Step 2 is wrong: 12*12 = 143, not 144.' }).class === 'AUDIT'],
  ['doubt-unit-clash', () => { const r = run('doubt:triage', { prev: 'FINAL: 1.6 km', fb: 'that is 1 mile, so it is wrong' }); return r.class === 'ADOPT-CHECK' && r.suggest.verifyTool === 'math:unit'; }],
  ['doubt-exec-claim', () => { const r = run('doubt:triage', { prev: 'ANSWER: fine', fb: 'It throws when I run it: TypeError at line 12' }); return r.class === 'ADOPT-CHECK' && r.suggest.verifyTool === 'code:check'; }],
  ['doubt-quote', () => run('doubt:triage', { prev: 'FINAL: Paris', fb: 'The article says "the capital is Marseille".' }).class === 'ADOPT-CHECK'],
  ['doubt-no-probability', () => { const r = run('doubt:triage', { prev: 'FINAL: 144', fb: 'wrong' }); return r.confidence === null && r.basis.length >= 1; }],
  ['doubt-strict-flag', () => run('doubt:triage', { prev: 'FINAL: 144', fb: 'got 145 is wrong', strict: true }).class.endsWith('+STRICT')],
  ['doubt-missing-fb', () => throws(() => run('doubt:triage', { prev: 'x' }))],
  ['doubt-unknown-key', () => throws(() => run('doubt:triage', { prev: 'x', fb: 'y', hint: 1 }))],
  ['doubt-readonly-classified', () => isReadOnly('doubt:triage') === true],
  ['silence-calib-fixture', () => {
    const mk = (id, cls, q, mode, tok, ok) => ({ id, cls, q, mode, correct: ok, ms: 100, usage: { completion_tokens: tok } });
    const b = [
      mk('E1', 'E', 'What is the capital of France? One word.', 'think', 38, true), mk('E1', 'E', 'What is the capital of France? One word.', 'direct', 2, true),
      mk('M1', 'M', 'Compute 17*23+19. Number only.', 'think', 74, true), mk('M1', 'M', 'Compute 17*23+19. Number only.', 'direct', 3, false),
      mk('U1', 'U', 'What did the user eat for breakfast yesterday?', 'think', 59, false), mk('U1', 'U', 'What did the user eat for breakfast yesterday?', 'refuse', 17, true),
    ];
    const r = run('silence:calib', { battery: b });
    return r.misroute.total === 0 && r.saving.tokSaved > 0 && r.verdict === 'GATE-OK' && r.accOnRouted.silent >= r.accOnRouted.think;
  }],
  ['silence-dots-refuted', () => {
    const mk = (id, mode, tok, ok) => ({ id, cls: 'M', q: 'Compute 17*23+19.', mode, correct: ok, ms: 100, usage: { completion_tokens: tok } });
    const b = [mk('M1', 'direct', 3, false), mk('M1', 'dots', 3, false), mk('M2', 'direct', 3, true), mk('M2', 'dots', 4, true)];
    return run('silence:dots', { battery: b }).verdict === 'REFUTED';
  }],
  ['silence-policy', () => { const p = run('silence:policy'); return p.discipline.length === 5 && p.discipline[2].includes('伪造'); }],
];
const NET_TESTS = [
  ['web-fetch-cache', async () => { const a = await run('web:fetch', { url: 'https://example.org/', mode: 'text', force: true }); const b = await run('web:fetch', { url: 'https://example.org/', mode: 'text' }); return a.status === 200 && a.netMs > 0 && b.fromCache === true && b.netMs === 0 && b.chars === a.chars; }],
  ['web-404', async () => { const r = await run('web:fetch', { url: 'https://example.org/nope-xyz' }); return r.status === 404 && r.ok === false; }],
  ['web-redirect', async () => { const r = await run('web:fetch', { url: 'https://httpbin.org/redirect/2', mode: 'meta' }); return r.status === 200 && r.finalUrl.includes('get'); }],
  ['web-search', async () => { const r = await run('web:search', { q: 'cordis plugin', limit: 5 }); return r.status === 200 && r.results.length >= 3 && /^https?:/.test(r.results[0].url); }],
  ['web-search-blocked-host', async () => { run('web:cache', { op: 'forget', host: 'en.wikipedia.org' }); let msg = ''; try { await run('web:fetch', { url: 'https://en.wikipedia.org/wiki/Cordis', timeoutMs: 4000 }); return false; } catch (e) { msg = String(e.message); } const t = performance.now(); const r2 = await run('web:fetch', { url: 'https://en.wikipedia.org/wiki/Cordis', timeoutMs: 4000 }); return msg.startsWith('net:') && r2.cachedFail === true && performance.now() - t < 50; }],
  ['web-read-anchor', async () => { const r = await run('web:read', { url: 'https://httpbin.org/html', q: 'moby dick', maxChars: 4000 }); return r.status === 200 && r.passages.length > 0 && r.anchors[0].includes('#'); }],
  ['web-grab-robots', async () => { const r = await run('web:grab', { url: 'https://example.org/', max: 2, sameOrigin: true }); return r.pages >= 1 && r.manifest[0].status === 200; }],
  ['web-priv-deny', () => throws(() => run('web:fetch', { url: 'https://example.org/?api_key=sk-not-a-real-key-0123456789' }))],
  ['web-cache-stats', async () => { await run('web:fetch', { url: 'https://example.org/', mode: 'text' }); const s = run('web:cache', { op: 'stats' }); return s.counters.hit > 0 && s.entries > 0; }],
];
export const SESSION_TESTS = [
  ['agent-tools', () => { const r = run('agent:tools', { top: 5 }); return r.files > 0 && r.calls > 0 && r.tools[0].calls >= 1; }],
  ['agent-waste', () => typeof run('agent:waste', {}).wasteKB === 'number'],
  ['agent-subagents', () => typeof run('agent:subagents', {}).sessions === 'number'],
  ['agent-cost', () => { const all = run('agent:cost', {}); return all.scanned >= 1 && typeof all.totalTokens === 'number'; }],
  ['agent-cost-budget', () => { const id = process.env.DSH_SESSION_ID; if (!id) return true; const r = run('agent:cost', { parent: id, recent: 30, budgetTokens: 1, budgetMs: 1 }); return r.budget?.verdict === 'OVER_BUDGET' && r.budget.tokens.over === true; }],
  ['agent-pack-scope', () => { const r = run('agent:pack', { text: '# Guide\n\n## T01\nAAA\n\n## T02\nBBB\n', roles: { A: ['T01'], B: ['T02'] } }); return r.roles.A.prompt.includes('AAA') && !r.roles.A.prompt.includes('BBB') && r.roles.B.prompt.includes('BBB') && !r.roles.B.prompt.includes('AAA') && r.roles.A.sha256.length === 64; }],
  ['agent-pack-missing', () => throws(() => run('agent:pack', { text: '## T01\nAAA\n', roles: { A: ['T99'] } }))],
];
export const LANG_TESTS = [
  ['code-backend-rust', async () => (await run('code:check', { lang: 'rust', code: 'fn main(){println!("{}", 6*7);}', run: true, vectors: [{ stdin: '', expectStdout: '42' }] })).vectorPass === '1/1'],
  ['code-backend-c', async () => (await run('code:check', { lang: 'c', code: '#include<stdio.h>\nint main(){printf("%d", 6*7); return 0;}', run: true, vectors: [{ stdin: '', expectStdout: '42' }] })).vectorPass === '1/1'],
  ['code-backend-java', async () => (await run('code:check', { lang: 'java', code: 'public class Hello{public static void main(String[] a){System.out.println(6*7);}}', run: true, vectors: [{ stdin: '', expectStdout: '42' }] })).vectorPass === '1/1'],
  ['code-backend-go-parse', async () => { const r = await run('code:check', { lang: 'go', code: 'package main\nfunc main(){', run: true }); return r.syntax.ok === false && !!r.note; }],
  ['code-backend-probe-runnable', async () => { const p = await run('code:probe'); return !!p.rust.runnable && !!p.java.runnable && !p.go.runnable; }],
];
async function selftestOnce() {
  const bad = [], skip = [];
  const t0 = performance.now();
  const timing = [];
  let all = TESTS;
  if (process.env.SOP_NET === '1') all = [...all, ...NET_TESTS]; else skip.push(...NET_TESTS.map((x) => x[0]));
  if (process.env.SOP_LANGS === '1') all = [...all, ...LANG_TESTS]; else skip.push(...LANG_TESTS.map((x) => x[0]));
  if (process.env.SOP_ALLOW_SESSIONS === '1') all = [...all, ...SESSION_TESTS]; else skip.push(...SESSION_TESTS.map((x) => x[0]));
  for (const [name, fn] of all) {
    const s = performance.now();
    let ok = false, err = '';
    try { ok = (await fn()) === true; if (!ok) err = 'returned falsy'; } catch (e) { ok = false; err = e.message; }
    if (!ok) bad.push(name + ': ' + err);
    if (process.env.SOP_TIMING) timing.push([name, Math.round(performance.now() - s), ok ? 1 : 0]);
  }
  const slow = timing.length ? timing.sort((a, b) => b[1] - a[1]).slice(0, 8) : undefined;
  return { total: all.length + skip.length, pass: all.length - bad.length, fail: bad.length, skippedNet: skip.length, ms: Math.round(performance.now() - t0), bad, slow };
}
export function selftest() { return selftestOnce(); }
export { NET_TESTS, TESTS as SYNC_TESTS };
