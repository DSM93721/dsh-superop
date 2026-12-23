// 效率与效用实测：每 op 延迟/输出字符、批量 vs 单调用、插件内 vs 冷启 CLI
import { dispatch, HELP, OPS } from '../engine/api.mjs';
import { execFileSync } from 'node:child_process';
const opList = Object.keys(OPS).filter((o) => !['sop:selftest', 'sop:help', 'code:probe'].includes(o));
const ARGS = {
  'math:eval': { expr: '2^80+sqrt(3)*17', dp: 20 },
  'math:stats': { xs: Array.from({ length: 50 }, (_, i) => i + 1) },
  'math:unit': { qty: 123.456, from: 'km', to: 'mi' },
  'math:int': { op: 'comb', a: 1000, b: 500 },
  'math:hash': { data: 'x'.repeat(1000) },
  'math:date': { iso: '2026-01-01T00:00:00Z', add: '365 d', tz: 'Asia/Shanghai' },
  'logic:check': { given: ['A->B', 'B->C', 'C->D', 'A'], assert: 'D' },
  'logic:table': { given: ['A->B'], assert: '!B->!A' },
  'cite:check': { claims: ['sop 工具描述长度 1059 字', '完全编造的数字 987654321 号'], source: { path: 'LAB.md' } },
  'mem:op': { op: 'slice', path: 'LAB.md', re: '^- ', max: 6, width: 90 },
  'code:check': { lang: 'js', code: 'const a=1;\nconsole.log(a);', run: true },
  'code:xlate': { code: 'const n = 5;\nconsole.log(n);', from: 'js', to: 'python' },
};
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const rows = [];
for (const op of opList) {
  const ms = [], ch = [];
  for (let i = 0; i < 5; i++) { const t = performance.now(); const r = dispatch({ op, args: ARGS[op] }); ms.push(performance.now() - t); ch.push(r.results[0].v ? JSON.stringify(r.results[0].v).length : 0); }
  rows.push({ op, ok: dispatch({ op, args: ARGS[op] }).ok, ms: +med(ms).toFixed(2), outChars: med(ch) });
}
const N = 8;
let t = performance.now(); for (let i = 0; i < N; i++) dispatch({ op: 'math:eval', args: ARGS['math:eval'] });
const inproc = (performance.now() - t) / N;
t = performance.now(); dispatch({ jobs: Array.from({ length: N }, () => ({ op: 'math:eval', args: ARGS['math:eval'] })) });
const batched = (performance.now() - t) / N;
const t2 = performance.now();
execFileSync(process.execPath, ['superop/sop.mjs', '--batch', 'superop/jobs.json'], { encoding: 'utf8' });
const cliPerJob = (performance.now() - t2) / 8;
console.log(JSON.stringify({ rows, perCall: { inprocMs: +inproc.toFixed(2), batchedMsPerJob: +batched.toFixed(2), cliColdStartMsPerJob: +cliPerJob.toFixed(0) }, schemaCost: { descChars: HELP.length, paramsChars: JSON.stringify({ enum: opList }).length, ops: opList.length } }, null, 1));
