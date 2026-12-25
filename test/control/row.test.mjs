import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as control from '../../lib/control/index.js';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'control-row-'));
  const tools = new Map();
  const handlers = new Map();
  const ctx = {
    tools: { register(def) { tools.set(def.name, def); } },
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
    agents: { get: () => null },
    subagents: { rootOf: () => ({ id: 'root-1', session: { id: 'root-1' } }) },
  };
  return { dir, tools, handlers, ctx };
}

test('control row is inert when enabled is not true', async () => {
  const { dir, tools, handlers, ctx } = fixture();
  try {
    await control.apply(ctx, {});
    assert.equal(tools.size, 0);
    assert.equal(handlers.size, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('control row mounts the tree monitor when explicitly enabled and restores env', async () => {
  const { dir, tools, handlers, ctx } = fixture();
  const saved = process.env.C04B_TREE_MONITOR;
  const alarmLog = join(dir, 'alarm.jsonl');
  try {
    await control.apply(ctx, { enabled: true, cap: 10, taskId: 'row-unit', alarmLog });
    assert.ok(handlers.get('session/event')?.length);
    assert.ok(handlers.get('agent/pre-step')?.length);
    assert.ok(tools.has('alarm_emit') && tools.has('alarm_ack'));
    assert.equal(process.env.C04B_TREE_MONITOR, saved);
    // Root crosses cap on its first committed usage; next pre-step injects.
    for (const fn of handlers.get('session/event')) {
      await fn({ id: 'root-1', header: {} }, { type: 'assistant/message', seq: 1, data: { step: 1, turn: 1, usage: { totalTokens: 12 } } });
    }
    let decision = { kind: 'enter', messages: [] };
    for (const fn of handlers.get('agent/pre-step')) {
      decision = await fn({ agent: { id: 'root-1', session: { id: 'root-1', header: {} } }, step: 2, turn: 1 }, async () => decision);
    }
    assert.equal(decision.messages.length, 1);
    assert.match(decision.messages[0].content[0].text, /^C04A ALARM id=BUDGET_BREACH:row-unit:1:/);
    assert.equal(existsSync(alarmLog), true);
    assert.equal(readFileSync(alarmLog, 'utf8').includes('"kind":"alarm"'), true);
  } finally {
    if (saved === undefined) delete process.env.C04B_TREE_MONITOR; else process.env.C04B_TREE_MONITOR = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('control row settledOnly=true defers while a child is active, emits after child turn/end, and restores env', async () => {
  const { dir, tools, handlers, ctx } = fixture();
  const saved = process.env.C04B_TREE_SETTLED_ONLY;
  const alarmLog = join(dir, 'settled-alarm.jsonl');
  const treeLog = alarmLog + '.tree.jsonl';
  try {
    await control.apply(ctx, { enabled: true, cap: 10, taskId: 'row-settled', alarmLog, settledOnly: true });
    assert.equal(process.env.C04B_TREE_SETTLED_ONLY, saved);
    assert.ok(tools.has('alarm_emit') && tools.has('alarm_ack'));
    for (const fn of handlers.get('session/event')) {
      await fn({ id: 'root-1', header: {} }, { type: 'assistant/message', seq: 1, data: { step: 1, turn: 1, usage: { totalTokens: 5 } } });
      await fn({ id: 'child-a', header: { origin: 'subagent', parentSession: 'root-1' } }, { type: 'assistant/message', seq: 2, data: { step: 1, turn: 1, usage: { totalTokens: 6 } } });
    }
    let decision = { kind: 'enter', messages: [] };
    for (const fn of handlers.get('agent/pre-step')) {
      decision = await fn({ agent: { id: 'root-1', session: { id: 'root-1', header: {} } }, step: 2, turn: 1 }, async () => decision);
    }
    assert.equal(decision.messages.length, 0);
    assert.equal(readFileSync(treeLog, 'utf8').includes('"kind":"tree.defer"'), true);
    for (const fn of handlers.get('session/event')) {
      await fn({ id: 'child-a', header: { origin: 'subagent', parentSession: 'root-1' } }, { type: 'turn/end', seq: 3, data: { turn: 1 } });
    }
    decision = { kind: 'enter', messages: [] };
    for (const fn of handlers.get('agent/pre-step')) {
      decision = await fn({ agent: { id: 'root-1', session: { id: 'root-1', header: {} } }, step: 3, turn: 1 }, async () => decision);
    }
    assert.equal(decision.messages.length, 1);
    assert.match(decision.messages[0].content[0].text, /^C04A ALARM id=BUDGET_BREACH:row-settled:2:/);
    assert.equal(readFileSync(alarmLog, 'utf8').includes('"settledOnly":true'), true);
  } finally {
    if (saved === undefined) delete process.env.C04B_TREE_SETTLED_ONLY; else process.env.C04B_TREE_SETTLED_ONLY = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('control row rejects a non-boolean settledOnly value', async () => {
  const { dir, ctx } = fixture();
  try {
    await assert.rejects(() => control.apply(ctx, { enabled: true, cap: 10, settledOnly: 'yes' }), /settledOnly must be boolean/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
