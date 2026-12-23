import { apply } from '../lib/index.js';
let cap = null;
apply({ tools: { register: (t) => { cap = t; return () => {}; } }, effect: (f) => f() }, {});
const exec = { signal: new AbortController().signal };
const mixed = await cap.execute({ jobs: [{ op: 'math:unit', args: { qty: 1, from: 'mi', to: 'm' } }, { op: 'logic:table', args: { given: ['A->B'], assert: '!B->!A' } }, { op: 'code:probe' }, { op: 'logic:check', args: { given: ['A->B', 'B'], assert: 'A' } }] }, exec);
console.log('MIXED ok=' + mixed.ok + ' failed=' + mixed.failed + ' idx=' + mixed.results.map((r) => r.i + ':' + (r.ok ? 'Y' : 'N')).join(' '));
console.log('PRUNED_MSG=' + mixed.results[1].err);
console.log('ORDER=' + mixed.results.map((r) => r.op).join(','));
try { await cap.execute({ op: 'sop:help' }, exec); console.log('SINGLE=FAIL(not thrown)'); } catch (e) { console.log('SINGLE_THROWN=' + e.message.slice(0, 40)); }
console.log('ENUM=' + cap.parameters.properties.op.enum.length + ' visible=' + cap.parameters.properties.op.enum.join(','));
console.log('DESC_CHARS=' + cap.description.length + ' hasProbes=' + /code:probe|logic:table|sop:help/.test(cap.description));
