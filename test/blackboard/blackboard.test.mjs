import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  claimTask, compareAndSwapNote, initBoard, readCosts, readNote, recordCost,
  summarize, taskStates,
} from '../../lib/blackboard/blackboard.mjs';

const WORKER = new URL('./worker.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const fresh = () => mkdtempSync(join(tmpdir(), 'c06a-'));

function runWorker(args, startAt) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER, ...args], {
      env: { ...process.env, BB_START_AT: String(startAt || 0) }, windowsHide: true,
    });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`worker ${args.join(' ')} exit ${code}: ${stderr}`));
      try { resolve(JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).at(-1))); }
      catch (e) { reject(new Error(`bad worker JSON: ${stdout} / ${stderr}`)); }
    });
  });
}

test('unit: claim is exclusive; note CAS detects stale revision; costs append', async () => {
  const dir = fresh();
  try {
    initBoard(dir, ['T1', 'T2']);
    const a = await claimTask(dir, 'T1', 'a');
    const b = await claimTask(dir, 'T1', 'b');
    assert.equal(a.ok, true);
    assert.equal(b.ok, false);
    assert.equal(b.reason, 'already-claimed');
    assert.equal(b.current.agent, 'a');
    assert.deepEqual(taskStates(dir).map((t) => t.status), ['claimed', 'open']);

    assert.equal(readNote(dir, 'K').revision, 0);
    const u1 = await compareAndSwapNote(dir, 'K', 0, 1, 'a');
    assert.equal(u1.ok, true);
    assert.equal(u1.note.revision, 1);
    const stale = await compareAndSwapNote(dir, 'K', 0, 99, 'b');
    assert.equal(stale.ok, false);
    assert.equal(stale.reason, 'conflict');
    assert.equal(stale.current.value, 1);
    assert.equal(readNote(dir, 'K').value, 1);
    const u2 = await compareAndSwapNote(dir, 'K', 1, 2, 'b');
    assert.equal(u2.ok, true);
    assert.equal(u2.note.revision, 2);

    await recordCost(dir, { agent: 'a', taskId: 'T1', tokens: 10, ms: 5 });
    await recordCost(dir, { agent: 'a', taskId: 'T1', tokens: 7, ms: 2 });
    assert.equal(readCosts(dir).length, 2);
    assert.equal(summarize(dir).totalTokens, 17);
    assert.equal(summarize(dir).notes, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('atomic single-task claim: 8 processes race, exactly one wins', async () => {
  const dir = fresh();
  try {
    initBoard(dir, ['RACE']);
    const start = Date.now() + 500;
    const runs = await Promise.all(Array.from({ length: 8 }, (_, i) => runWorker(['claim-one', dir, 'agent-' + i, 'RACE'], start)));
    assert.equal(runs.filter((r) => r.ok).length, 1);
    assert.equal(runs.filter((r) => r.reason === 'already-claimed').length, 7);
    const s = summarize(dir);
    assert.equal(s.claimed, 1);
    assert.equal(s.costEntries, 1);
    assert.equal(s.totalTokens, 100);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('multi-task claims from 8 processes: all 12 tasks claimed exactly once', async () => {
  const dir = fresh();
  try {
    initBoard(dir, Array.from({ length: 12 }, (_, i) => 'T' + String(i + 1).padStart(2, '0')));
    const start = Date.now() + 500;
    const runs = await Promise.all(Array.from({ length: 8 }, (_, i) => runWorker(['claim-many', dir, 'worker-' + i], start)));
    const all = runs.flatMap((r) => r.claimed);
    assert.equal(all.length, 12);
    assert.equal(new Set(all).size, 12);
    const s = summarize(dir);
    assert.equal(s.claimed, 12);
    assert.equal(s.open, 0);
    assert.equal(s.costEntries, 12);
    assert.equal(s.totalTokens, 1200);
    assert.equal(s.duplicateClaimIds, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CAS concurrency: 6 processes x 20 increments leave no lost updates', async () => {
  const dir = fresh();
  try {
    initBoard(dir, ['T1']);
    const start = Date.now() + 500;
    const runs = await Promise.all(Array.from({ length: 6 }, (_, i) => runWorker(['cas', dir, 'cas-' + i, 'counter', '20'], start)));
    assert.equal(runs.reduce((n, r) => n + r.ok, 0), 120);
    const note = readNote(dir, 'counter');
    assert.equal(note.value, 120);
    assert.equal(note.revision, 120);
    assert.ok(runs.reduce((n, r) => n + r.conflicts, 0) >= 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cost ledger concurrency: 6 processes x 30 writes preserve every entry', async () => {
  const dir = fresh();
  try {
    initBoard(dir, ['T1']);
    const start = Date.now() + 500;
    const runs = await Promise.all(Array.from({ length: 6 }, (_, i) => runWorker(['cost', dir, 'cost-' + i, '30'], start)));
    assert.equal(runs.length, 6);
    const s = summarize(dir);
    assert.equal(s.costEntries, 180);
    assert.equal(s.totalTokens, 360);
    assert.equal(s.totalMs, 180);
    assert.equal(new Set(readCosts(dir).map((c) => c.agent)).size, 6);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

