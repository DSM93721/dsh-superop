#!/usr/bin/env node
import { setTimeout as sleep } from 'node:timers/promises';
import {
  claimTask, compareAndSwapNote, readMeta, readNote, recordCost,
} from '../../lib/blackboard/blackboard.mjs';

const [mode, dir, agent, arg1, arg2] = process.argv.slice(2);
const startAt = Number(process.env.BB_START_AT || 0);
if (startAt > Date.now()) await sleep(startAt - Date.now());
const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');

if (mode === 'claim-one') {
  const taskId = arg1;
  const r = await claimTask(dir, taskId, agent);
  if (r.ok) await recordCost(dir, { agent, taskId, tokens: 100, ms: 1 });
  out({ agent, taskId, ok: r.ok, reason: r.reason || null });
} else if (mode === 'claim-many') {
  const meta = readMeta(dir);
  const claimed = [];
  let attempts = 0;
  for (let round = 0; round < 3 && claimed.length < meta.tasks.length; round++) {
    for (const t of meta.tasks) {
      if (claimed.includes(t.id)) continue;
      attempts++;
      const r = await claimTask(dir, t.id, agent);
      if (r.ok) {
        claimed.push(t.id);
        await recordCost(dir, { agent, taskId: t.id, tokens: 100, ms: 1 });
      }
    }
  }
  out({ agent, claimed, attempts });
} else if (mode === 'cas') {
  const key = arg1;
  const n = Number(arg2);
  let ok = 0, conflicts = 0;
  for (let i = 0; i < n; i++) {
    while (true) {
      const cur = readNote(dir, key);
      const next = (typeof cur.value === 'number' ? cur.value : 0) + 1;
      const r = await compareAndSwapNote(dir, key, cur.revision, next, agent);
      if (r.ok) { ok++; break; }
      conflicts++;
      if (conflicts > 20000) throw new Error('too many CAS conflicts');
    }
  }
  out({ agent, key, ok, conflicts });
} else if (mode === 'cost') {
  const count = Number(arg1);
  for (let i = 0; i < count; i++) await recordCost(dir, { agent, taskId: 'cost-test', tokens: 2, ms: 1 });
  out({ agent, count });
} else {
  throw new Error(`unknown mode: ${mode}`);
}

