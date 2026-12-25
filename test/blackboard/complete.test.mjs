import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claimTask, completeTask, initBoard, taskStates } from '../../lib/blackboard/blackboard.mjs';
import * as blackboard from '../../lib/blackboard/index.js';

test('blackboard completion is owner-only and recorded once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'blackboard-complete-'));
  try {
    initBoard(dir, ['T1']);
    assert.equal((await claimTask(dir, 'T1', 'a')).ok, true);
    assert.equal((await completeTask(dir, 'T1', 'b')).reason, 'not-owner');
    assert.equal((await completeTask(dir, 'T1', 'a')).ok, true);
    assert.equal((await completeTask(dir, 'T1', 'a')).reason, 'already-completed');
    assert.equal((await claimTask(dir, 'T1', 'b')).reason, 'already-completed');
    assert.equal(taskStates(dir)[0].status, 'completed');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('tool-blackboard is inert by default and registers claim/notes/complete when enabled', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'blackboard-row-'));
  const tools = new Map();
  const ctx = { tools: { register(def) { tools.set(def.name, def); } } };
  const exec = (id) => ({ agent: { session: { id } } });
  try {
    await blackboard.apply(ctx, {});
    assert.equal(tools.size, 0);
    await blackboard.apply(ctx, { enabled: true, dir, tasks: ['T1', 'T2'] });
    assert.deepEqual([...tools.keys()].sort(), ['board_list', 'board_note_read', 'board_note_write', 'claim_task', 'complete_task']);
    const claimed = await tools.get('claim_task').execute({ taskId: 'T1' }, exec('worker-a'));
    assert.equal(claimed.ok, true);
    assert.equal((await tools.get('complete_task').execute({ taskId: 'T1' }, exec('worker-b'))).reason, 'not-owner');
    assert.equal((await tools.get('complete_task').execute({ taskId: 'T1' }, exec('worker-a'))).ok, true);
    const r0 = await tools.get('board_note_read').execute({ key: 'plan' });
    assert.equal(r0.revision, 0);
    const w1 = await tools.get('board_note_write').execute({ key: 'plan', expectedRevision: 0, value: 'first' }, exec('worker-a'));
    assert.equal(w1.ok, true);
    assert.equal((await tools.get('board_note_write').execute({ key: 'plan', expectedRevision: 0, value: 'stale' }, exec('worker-b'))).reason, 'conflict');
    assert.equal((await tools.get('board_list').execute({})).tasks[0].status, 'completed');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
