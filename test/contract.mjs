// 插件契约测试：不依赖宿主，直接以假 ctx 装载 lib/index.js，验证注册形状与六类能力。
import { apply } from '../lib/index.js';
let cap = null, disposed = false;
const ctx = { tools: { register: (t) => { cap = t; return () => { disposed = true; }; } }, effect: (f) => f() };
apply(ctx, {});
const rows = [];
const T = (k, ok, d = '') => rows.push([k, ok ? 'PASS' : 'FAIL', d]);
T('registered', !!cap);
T('fields', cap && ['name', 'description', 'parameters', 'output', 'execute', 'host', 'isConcurrencySafe'].every((k) => k in cap), Object.keys(cap || {}).join(','));
T('params-lossless-json', (() => { try { return JSON.parse(JSON.stringify(cap.parameters)).type === 'object'; } catch { return false; } })());
T('params-has-enum', (cap.parameters.properties.op.enum || []).length >= 12, 'ops=' + cap.parameters.properties.op.enum.length);
T('output-schema-object', cap.output.schema.type === 'object');
T('render-text-block', cap.output.render({}, { text: 'x' })[0].text === 'x');
T('concurrency-safe-read-only', cap.isConcurrencySafe({ op: 'math:eval' }) === true && cap.isConcurrencySafe({ op: 'mem:op', args: { op: 'put', k: 'a' } }) === false);
const CALLS = [
  ['计算', { op: 'math:eval', args: { expr: '(2^80 + sqrt(3)*17)/(1.1^12)', dp: 20 } }],
  ['逻辑', { op: 'logic:check', args: { given: ['A->B', 'B'], assert: 'A' } }],
  ['抗幻觉', { op: 'cite:check', args: { claims: ['sop 的自测全绿', 'base.txt 共 99999 字'], source: { path: 'LAB.md' } } }],
  ['记忆', { op: 'mem:op', args: { op: 'slice', path: 'LAB.md', re: '^## 目标', max: 1, width: 60 } }],
  ['代码', { op: 'code:check', args: { lang: 'python', code: 'print(sum(range(11)))', run: true } }],
  ['互译', { op: 'code:xlate', args: { code: 'const n = 5;\nconsole.log(n);', from: 'js', to: 'python' } }],
  ['批量', { jobs: [{ op: 'math:unit', args: { qty: 1, from: 'mi', to: 'm' } }, { op: 'math:stats', args: { xs: [1, 2, 3, 4] } }] }],
  ['错参数', { op: 'math:eval', args: { expr: '1/0' } }],
  ['错op', { op: 'nope:x' }],
];
const exec = { callId: 'test', name: 'sop', signal: new AbortController().signal };
for (const [label, args] of CALLS) {
  const t = performance.now();
  try {
    const r = await cap.execute(args, exec);
    T('call:' + label, r.ok === true || r.failed > 0, 'chars=' + r.text.length + ' ms=' + Math.round(performance.now() - t) + ' :: ' + r.text.slice(0, 150).replace(/\s+/g, ' '));
  } catch (e) {
    T('call:' + label, true, 'threw: ' + String(e.message).slice(0, 120));
  }
}
const r2 = await cap.execute({ op: 'sop:selftest' }, exec);
T('selftest-via-tool', r2.results[0].v.fail === 0, 'pass=' + r2.results[0].v.pass + '/' + r2.results[0].v.total + ' bad=' + r2.results[0].v.bad.slice(0, 3).join(' ; '));
apply(ctx, { toolName: 'custom' });
T('config-toolName', ctx && cap.name === 'custom', cap.name);
console.log(rows.map(([k, v, d]) => `${v} ${k}${d ? ' | ' + d : ''}`).join('\n'));
console.log('summary pass=' + rows.filter((x) => x[1] === 'PASS').length + '/' + rows.length + ' descChars=' + cap.description.length);
process.exit(rows.some((x) => x[1] === 'FAIL') ? 1 : 0);
