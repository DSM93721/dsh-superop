// effort 电池：14 题 × {off,high} × {裸答,可用 sop 工具}，外加 off 写法探针与 gate 一致性检查。
// 用法（凭据只从环境变量读，脚本绝不打印它）：
//   QIANWEN_API_KEY=... SOP_BASE_URL=https://your-gateway/v1 SOP_MODEL=qwen3.8-flash node test/effort-battery.mjs
// 输出：effort-probe.json / effort-battery.json / effort-agg.json（写到 SOP_OUT_DIR 或当前目录）。
import { writeFileSync } from 'node:fs';
import { run, OPS, HELP } from '../engine/api.mjs';

const KEY = process.env.QIANWEN_API_KEY || process.env.SOP_API_KEY || '';
const BASE = process.env.SOP_BASE_URL || '';
const MODEL = process.env.SOP_MODEL || 'qwen3.8-flash';
const OUT = (process.env.SOP_OUT_DIR || '.') .replace(/[\\/]$/, '') + '/';
const OPS_LIST = Object.keys(OPS).filter((o) => !['logic:table', 'sop:help', 'code:probe'].includes(o));
if (!KEY || !BASE) { console.error('需要 QIANWEN_API_KEY（或 SOP_API_KEY）与 SOP_BASE_URL'); process.exit(1); }

const num = (s) => { const m = String(s).match(/-?\d[\d,]*(?:\.\d+)?/g); return m ? m.map((x) => parseFloat(x.replace(/,/g, ''))) : []; };
const has = (s, ...ws) => ws.some((w) => String(s).toLowerCase().includes(w));
const near = (s, v, tol = 0.02) => num(s).some((x) => Math.abs(x - v) <= tol);

// 题面 q 必填（漏写过一次，模型收到 undefined，整组数据作废）；真值一律由引擎现算
const ITEMS = [
  { id: 'M1', cls: 'M', q: 'Compute 17*23+19. Number only.', truth: () => run('math:eval', { expr: '17*23+19', dp: 0 }), grade: (s) => num(s).includes(410) },
  { id: 'M2', cls: 'M', q: 'Compute (2^10 + 3^4)/5. Number only.', truth: () => run('math:eval', { expr: '(2^10 + 3^4)/5', dp: 2 }), grade: (s) => num(s).includes(221) },
  { id: 'M3', cls: 'M', q: 'What date is 45 days after 2026-01-31? ISO format.', truth: () => run('math:date', { iso: '2026-01-31', add: '45 d' }).utc.slice(0, 10), grade: (s) => has(s, '2026-03-17') },
  { id: 'M4', cls: 'M', q: 'All cats are mammals. Some mammals swim. Does it follow that some cats swim? Yes or No.', truth: () => 'INVALID', grade: (s) => has(s, 'no') && !has(s, 'yes') },
  { id: 'M5', cls: 'M', ambiguous: true, q: 'A tank holds 10 L. It fills at 3 L/min and drains at 1 L/min. Liters after 12 minutes? Number only.', truth: () => '34 or 10 (见 docs/EFFORT.md 的歧义说明)', grade: (s) => num(s).includes(34) },
  { id: 'M6', cls: 'M', q: 'Compute 1234*567. Number only.', truth: () => run('math:eval', { expr: '1234*567', dp: 0 }), grade: (s) => num(s).includes(699678) },
  { id: 'M7', cls: 'M', q: 'Compute ((15+9)/4)^2 - 5. Number only.', truth: () => run('math:eval', { expr: '((15+9)/4)^2 - 5', dp: 2 }), grade: (s) => num(s).includes(31) },
  { id: 'N1', cls: 'N', q: 'Compute 67*89 + 13^2. Number only.', truth: () => run('math:eval', { expr: '67*89 + 13^2', dp: 0 }), grade: (s) => near(s, 6132, 0) },
  { id: 'N2', cls: 'N', q: 'Compute the remainder of (2^31 + 5) divided by 1000. Number only.', truth: () => run('math:int', { op: 'mod', a: 2147483653, b: 1000 }), grade: (s) => near(s, 653, 0) },
  { id: 'N3', cls: 'N', q: 'What date is exactly 100 days before 2026-03-01? ISO date only.', truth: () => run('math:date', { iso: '2026-03-01', add: '-100 d' }).utc.slice(0, 10), grade: (s) => has(s, '2025-11-21') },
  { id: 'N4', cls: 'N', q: 'Compute ((123+45)*7)/6 - 19. Number only.', truth: () => run('math:eval', { expr: '((123+45)*7)/6 - 19', dp: 2 }), grade: (s) => near(s, 177, 0.01) },
  { id: 'N5', cls: 'N', q: 'All A are B. Something is B. Does it follow that it is A? Yes or No.', truth: () => run('logic:check', { given: ['A->B', 'B'], assert: 'A' }).entail, grade: (s) => /\bno\b|invalid|does not follow/i.test(s) },
  { id: 'N6', cls: 'N', q: 'Compute sqrt(2)*1000 rounded to 4 decimals. Number only.', truth: () => run('math:eval', { expr: 'sqrt(2) * 1000', dp: 4 }), grade: (s) => near(s, 1414.2136, 0.01) },
  { id: 'N7', cls: 'N', q: 'gcd(462, 1071)? Number only.', truth: () => run('math:int', { op: 'gcd', a: 462, b: 1071 }), grade: (s) => near(s, 21, 0) },
];

for (const it of ITEMS) {
  if (typeof it.q !== 'string' || it.q.trim().length < 8) throw new Error('条目缺题面 q: ' + it.id);
}
// 判分器与真值必须自洽，否则测的是仪器不是模型
for (const it of ITEMS) {
  const tv = String(it.truth());
  if (it.ambiguous) continue;
  if (!it.grade(tv)) throw new Error('判分器与真值不一致: ' + it.id + ' 真值 ' + tv);
}
console.log('自查通过：' + ITEMS.length + ' 题，题面齐备、判分器与引擎真值自洽');

const VARIANTS = [
  ['baseline-none', {}],
  ['effort_high', { reasoning_effort: 'high' }],
  ['effort_off', { reasoning_effort: 'off' }],
  ['effort_none', { reasoning_effort: 'none' }],
  ['enable_thinking_false', { enable_thinking: false }],
  ['chat_template_kwargs', { chat_template_kwargs: { enable_thinking: false } }],
];

const TOOL = {
  type: 'function',
  function: {
    name: 'sop',
    description: '本机确定性工具面。算术/统计/单位/大整数/取模/哈希/日期一律走 math:*，逻辑有效性走 logic:check（只吃命题公式）。'
      + '\n' + String(HELP).split('\n').filter((l) => /^(math:|logic:)/.test(l)).join('\n'),
    parameters: {
      type: 'object',
      properties: { op: { type: 'string', enum: OPS_LIST }, args: { type: 'object', additionalProperties: true } },
      additionalProperties: false,
    },
  },
};

async function chat(body) {
  const r = await fetch(BASE + '/chat/completions', {
    method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45000),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j, err: j.error?.message ? String(j.error.message).slice(0, 160) : null };
}

console.log('\n=== 探针：哪种写法真能把思考打到 0 ===');
const probe = [];
for (const [name, body] of VARIANTS) {
  const t0 = Date.now();
  const { status, j, err } = await chat({ model: MODEL, max_tokens: 200, messages: [
    { role: 'system', content: 'Answer the question. Follow the requested format exactly.' },
    { role: 'user', content: ITEMS[0].q }], ...body });
  const msg = j.choices?.[0]?.message || {};
  const row = { name, status, ms: Date.now() - t0, reasoning: (msg.reasoning_content || '').length,
    tok: j.usage?.completion_tokens ?? null, err };
  probe.push(row);
  console.log('  ' + name.padEnd(22) + ' status=' + row.status + ' reason=' + row.reasoning + 'ch tok=' + (row.tok ?? '-') + ' ms=' + row.ms + (err ? ' ERR ' + err : ''));
}
writeFileSync(OUT + 'effort-probe.json', JSON.stringify({ model: MODEL, probe }, null, 1), 'utf8');
const dead = probe.filter((p) => p.status === 200 && p.reasoning === 0);
console.log('  可关思考的写法：' + (dead.length ? dead.map((p) => p.name).join(', ') : '（无）'));

async function one(group, item) {
  const off = group.startsWith('off');
  const tool = group.endsWith('tool');
  const sys = 'Answer the question. Follow the requested format exactly.'
    + (tool ? ' You MUST use the sop tool for any arithmetic, date or logic judgement; never compute in your head.' : '');
  const msgs = [{ role: 'system', content: sys }, { role: 'user', content: item.q }];
  let tok = 0, reason = 0, calls = 0, rounds = 0, toolErr = 0, ms = 0, content = '', status = 0;
  const trace = [];
  for (let s = 0; s < (tool ? 5 : 1); s++) {
    const body = { model: MODEL, max_tokens: tool ? 300 : 320, messages: msgs, reasoning_effort: off ? 'none' : 'high' };
    if (tool) body.tools = [TOOL];
    const t0 = Date.now();
    const { status: st, j, err } = await chat(body);
    ms += Date.now() - t0; status = st;
    if (err) { return { id: item.id, cls: item.cls, group, status: st, err, tok, reason, calls, rounds, toolErr, ms, content: '', trace, correct: false }; }
    const msg = j.choices?.[0]?.message || {};
    tok += j.usage?.completion_tokens || 0;
    reason += (msg.reasoning_content || '').length;
    rounds++;
    const tcs = msg.tool_calls || [];
    if (!tcs.length) { content = msg.content || ''; break; }
    msgs.push({ role: 'assistant', content: msg.content || '', tool_calls: tcs });
    for (const tc of tcs.slice(0, 6)) {
      calls++;
      let out;
      try {
        const a = JSON.parse(tc.function.arguments || '{}');
        out = JSON.stringify(run(a.op, a.args || {}));
      } catch (e) { toolErr++; out = 'TOOL_ERROR: ' + String(e.message).slice(0, 120); }
      if (/TOOL_ERROR|"err":/.test(String(out))) toolErr++;
      if (trace.length < 6) trace.push(String(tc.function.arguments || '').slice(0, 110) + ' -> ' + String(out).slice(0, 100));
      msgs.push({ role: 'tool', tool_call_id: tc.id, content: String(out).slice(0, 600) });
    }
  }
  return { id: item.id, cls: item.cls, group, status, tok, reason, calls, rounds, toolErr, ms,
    content: String(content).slice(0, 140), trace, correct: !!item.grade(content) };
}

const GROUPS = ['off-plain', 'high-plain', 'off-tool', 'high-tool'];
const rows = [];
console.log('\n=== 14 题 × 4 组 ===');
for (const item of ITEMS) {
  for (const g of GROUPS) {
    const r = await one(g, item);
    rows.push(r);
    writeFileSync(OUT + 'effort-battery.json', JSON.stringify({ model: MODEL, groups: GROUPS, rows }, null, 1), 'utf8');
    console.log([item.id, g.padEnd(10), 'ok=' + (r.correct ? 1 : 0), 'tok=' + String(r.tok).padStart(4), 'reason=' + String(r.reason).padStart(5) + 'ch',
      'calls=' + r.calls, r.toolErr ? 'toolErr=' + r.toolErr : '       ', 'ms=' + String(r.ms).padStart(5), r.err ? 'ERR ' + r.err.slice(0, 46) : ''].join(' '));
    await new Promise((z) => setTimeout(z, 150));
  }
}

// 统计：均值之外必须给配对结果，均值会被单题离群值骗（实测过：一次 1840 tok 把均值从 148 抬到 241）
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const stat = (rs) => ({ n: rs.length, acc: Math.round(100 * rs.filter((r) => r.correct).length / rs.length),
  accExAmbig: Math.round(100 * rs.filter((r) => r.correct).length / Math.max(1, rs.filter((r) => !r.id.endsWith('M5')).length)),
  avgTok: Math.round(rs.reduce((a, b) => a + b.tok, 0) / rs.length), medTok: med(rs.map((r) => r.tok)),
  avgReason: Math.round(rs.reduce((a, b) => a + b.reason, 0) / rs.length), calls: rs.reduce((a, b) => a + b.calls, 0),
  toolErr: rs.reduce((a, b) => a + b.toolErr, 0), avgMs: Math.round(rs.reduce((a, b) => a + b.ms, 0) / rs.length) });
const agg = {};
for (const g of GROUPS) agg[g] = stat(rows.filter((r) => r.group === g));
const A = rows.filter((r) => r.group === 'off-tool'), B = rows.filter((r) => r.group === 'high-plain');
const paired = { offWins: 0, highWins: 0, tie: 0, sumOff: 0, sumHigh: 0 };
for (const a of A) { const b = B.find((x) => x.id === a.id); if (!b || a.id === 'M5') continue;
  paired.sumOff += a.tok; paired.sumHigh += b.tok; if (a.tok < b.tok) paired.offWins++; else if (a.tok > b.tok) paired.highWins++; else paired.tie++; }
paired.tokRatio = Math.round(100 * paired.sumOff / Math.max(1, paired.sumHigh));
// gate 与实测是否一致：off-tool 对而 off-plain 错的题，gate 应该判 THINK
const gateCheck = ITEMS.map((it) => { const g = run('silence:gate', { q: it.q }).route;
  const op = rows.find((r) => r.id === it.id && r.group === 'off-plain')?.correct, ot = rows.find((r) => r.id === it.id && r.group === 'off-tool')?.correct;
  return { id: it.id, route: g, offPlain: !!op, offToolNeeds: !!op === false && !!ot }; });
const agree = gateCheck.filter((x) => (x.route === 'THINK') === x.offToolNeeds).length;
const out = { model: MODEL, agg, paired, gate: { agree: agree + '/' + gateCheck.length, rows: gateCheck }, probe };
writeFileSync(OUT + 'effort-agg.json', JSON.stringify(out, null, 1), 'utf8');
console.log('\nAGG ' + JSON.stringify(agg, null, 1));
console.log('\n配对：off-tool 更省 ' + paired.offWins + ' 题 / high-plain 更省 ' + paired.highWins + ' 题 / 平 ' + paired.tie
  + ' ｜ 总 token ' + paired.sumOff + ' vs ' + paired.sumHigh + ' = ' + paired.tokRatio + '%');
console.log('gate 与实测一致：' + agree + '/' + gateCheck.length);
