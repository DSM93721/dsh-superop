#!/usr/bin/env node
// Offline CLI for the same engine the tool uses: verify install, run self-test, do one-off calls.
import { dispatch, run, selftest, HELP } from '../engine/api.mjs';
const argv = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--batch') flags.batch = argv[++i];
  else if (a === '--selftest') flags.selftest = true;
  else if (a === '--help' || a === '-h') flags.help = true;
  else pos.push(a);
}
let out, code = 0;
try {
  if (flags.help) out = HELP;
  else if (flags.selftest) { out = await selftest(); code = out.fail ? 1 : 0; }
  else if (flags.batch) { const { readFileSync } = await import('node:fs'); out = await dispatch({ jobs: JSON.parse(readFileSync(flags.batch, 'utf8').replace(/^\uFEFF/, '')) }); code = out.failed ? 1 : 0; }
  else { const raw = (pos[1] || '').trim(); const args = raw ? JSON.parse(raw.startsWith('{') ? raw : '{' + raw + '}') : {}; out = { op: pos[0], ok: true, v: await run(pos[0], args) }; }
} catch (e) { out = { ok: false, err: e.message }; code = 2; }
process.stdout.write((typeof out === 'string' ? out : JSON.stringify(out)) + '\n');
process.exit(code);
