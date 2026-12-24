// Guard-check: with a tiny budget, the opt-in delegation guard must deny a subagent call
// for a live session that already has child spend, and must not touch unrelated tools.
// Run: SOP_ALLOW_SESSIONS=1 DSH_SESSION_ID=<session id with child spend> node test/guard-check.mjs
import { apply } from '../lib/index.js';

if (!process.env.SOP_ALLOW_SESSIONS || !process.env.DSH_SESSION_ID) {
  console.log('guard-check: skipped (need SOP_ALLOW_SESSIONS=1 and DSH_SESSION_ID with child spend)');
  process.exit(0);
}

let captured = null;
const ctx = {
  tools: { register: () => () => {}, guard: (fn) => { captured = fn; return () => {}; } },
  effect: () => {},
};
apply(ctx, { budgetGuard: { tokens: 1, recent: 40 } });
if (!captured) { console.error('guard-check: guard not registered'); process.exit(1); }
const deny = captured({ name: 'subagent', agent: { id: process.env.DSH_SESSION_ID } });
const other = captured({ name: 'sop', agent: { id: process.env.DSH_SESSION_ID } });
if (typeof deny !== 'string' || !deny.includes('sop budget gate')) { console.error('guard-check: expected denial, got', deny); process.exit(1); }
if (other !== undefined) { console.error('guard-check: unrelated tool touched', other); process.exit(1); }
console.log('guard-check: ok — subagent denied at budget; other tools untouched');
