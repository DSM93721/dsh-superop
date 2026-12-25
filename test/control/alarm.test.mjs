import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { apply, alarmId, evidenceHash8 } from '../../lib/control/c04b-alarm.js';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'c04b-alarm-'));
  process.env.ALARM_EMIT_LOG = join(dir, 'alarm-log.jsonl');
  const tools = new Map();
  const sent = [];
  const ctx = {
    tools: { register(def) { tools.set(def.name, def); } },
    subagents: {
      rootOf(agent) { return { id: 'lead-session', session: { id: 'lead-session' } }; },
      async sendMessage(sender, targetId, content, options) {
        sent.push({ sender: sender.session.id, targetId, text: content[0].text, hasSignal: options.signal instanceof AbortSignal });
        return 'msg-1';
      },
    },
  };
  return { dir, tools, sent, ctx };
}

const args = {
  type: 'BUDGET_BREACH', taskId: 'probe-task', triggerStep: 2, predicate: 'measured > cap',
  measured: 120, limit: 100, evidence: [{ kind: 'probe', ref: 'unit' }],
};

test('emit writes one JSONL alarm, dedups the same id, and steers root lead', async () => {
  const { dir, tools, sent, ctx } = fixture();
  await apply(ctx);
  const emit = tools.get('alarm_emit');
  const exec = { agent: { session: { id: 'child-session' } } };
  const r1 = await emit.execute(args, exec);
  const r2 = await emit.execute(args, exec);
  assert.equal(r1.ok, true);
  assert.equal(r1.delivered, true);
  assert.equal(r2.duplicate, true);
  assert.equal(r2.delivered, false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].targetId, 'lead-session');
  assert.equal(sent[0].hasSignal, true);
  assert.match(sent[0].text, /^C04A ALARM id=BUDGET_BREACH:probe-task:2:/);
  const lines = readFileSync(process.env.ALARM_EMIT_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].kind, 'alarm');
  assert.equal(lines[0].recipient, 'lead');
  assert.equal(lines[0].sender, 'child-session');
  assert.equal(lines[0].id, r1.id);
  assert.match(r1.id, /^BUDGET_BREACH:probe-task:2:[0-9a-f]{8}$/);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

test('ack requires an emitted id and appends an ack record', async () => {
  const { dir, tools, ctx } = fixture();
  await apply(ctx);
  const emit = tools.get('alarm_emit');
  const ack = tools.get('alarm_ack');
  const r = await emit.execute(args, { agent: { session: { id: 'child' } } });
  assert.equal((await ack.execute({ id: 'unknown', step: 3, decision: 'STOP', reason: 'x' })).ok, false);
  const a = await ack.execute({ id: r.id, step: 3, decision: 'ACCEPT', reason: 'probe' });
  assert.equal(a.ok, true);
  const lines = readFileSync(process.env.ALARM_EMIT_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(lines.length, 2);
  assert.equal(lines[1].kind, 'ack');
  assert.equal(lines[1].id, r.id);
  assert.equal(lines[1].ackBy, 'lead');
  assert.equal(lines[1].decision, 'ACCEPT');
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

test('id is stable across evidence object key order', () => {
  const a = alarmId({ ...args, evidence: [{ kind: 'k', ref: 'r' }] });
  const b = alarmId({ ...args, evidence: [{ ref: 'r', kind: 'k' }] });
  assert.equal(a, b);
  assert.equal(evidenceHash8([{ kind: 'k', ref: 'r' }]), evidenceHash8([{ ref: 'r', kind: 'k' }]));
});

test('monitor emits exactly once when cumulative runtime usage exceeds cap', async () => {
  const { dir, tools, sent, ctx } = fixture();
  process.env.C04B_MONITOR = '1';
  process.env.C04B_BUDGET_CAP = '1000';
  process.env.C04B_TASK_ID = 'budget-probe';
  process.env.C04B_MONITOR_LOG = join(dir, 'monitor.jsonl');
  const handlers = [];
  ctx.on = (name, fn) => { if (name === 'session/event') handlers.push(fn); };
  ctx.agents = { get: (id) => ({ id, session: { id } }) };
  try {
    await apply(ctx);
    assert.equal(handlers.length, 1);
    const session = { id: 'root-1', header: {} };
    const ev = (seq, step, total) => ({ type: 'assistant/message', seq, data: { turn: 1, step, usage: { totalTokens: total } } });
    await handlers[0](session, ev(1, 1, 600));
    assert.equal(sent.length, 0);
    await handlers[0](session, ev(2, 2, 500));
    await handlers[0](session, ev(3, 3, 500)); // already over cap; must not emit again
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /^C04A ALARM id=BUDGET_BREACH:budget-probe:2:/);
    const alarms = readFileSync(process.env.ALARM_EMIT_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].kind, 'alarm');
    assert.equal(alarms[0].measured, 1100);
    assert.equal(alarms[0].limit, 1000);
    assert.equal(alarms[0].sender, 'monitor:root-1');
    const ms = readFileSync(process.env.C04B_MONITOR_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(ms.length, 3);
    assert.deepEqual(ms.map((x) => x.cumulative), [600, 1100, 1600]);
    assert.deepEqual(ms.map((x) => x.emitted), [false, true, false]);
    assert.equal(ms[1].delivered, true);
  } finally {
    for (const k of ['C04B_MONITOR', 'C04B_BUDGET_CAP', 'C04B_TASK_ID', 'C04B_MONITOR_LOG']) delete process.env[k];
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('monitor decoy: cumulative usage at or below cap never emits', async () => {
  const { dir, sent, ctx } = fixture();
  process.env.C04B_MONITOR = '1';
  process.env.C04B_BUDGET_CAP = '1000';
  process.env.C04B_MONITOR_LOG = join(dir, 'monitor.jsonl');
  const handlers = [];
  ctx.on = (name, fn) => { if (name === 'session/event') handlers.push(fn); };
  ctx.agents = { get: (id) => ({ id, session: { id } }) };
  try {
    await apply(ctx);
    const session = { id: 'root-1', header: {} };
    const ev = (seq, step, total) => ({ type: 'assistant/message', seq, data: { turn: 1, step, usage: { totalTokens: total } } });
    await handlers[0](session, ev(1, 1, 500));
    await handlers[0](session, ev(2, 2, 500)); // exactly cap, not exceeded
    assert.equal(sent.length, 0);
    assert.equal(existsSync(process.env.ALARM_EMIT_LOG), false);
    const ms = readFileSync(process.env.C04B_MONITOR_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.deepEqual(ms.map((x) => x.emitted), [false, false]);
  } finally {
    for (const k of ['C04B_MONITOR', 'C04B_BUDGET_CAP', 'C04B_TASK_ID', 'C04B_MONITOR_LOG']) delete process.env[k];
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('root monitor queues the alarm and injects it at the next agent/pre-step', async () => {
  const { dir, sent, ctx } = fixture();
  process.env.C04B_MONITOR = '1';
  process.env.C04B_BUDGET_CAP = '500';
  process.env.C04B_TASK_ID = 'budget-root';
  process.env.C04B_MONITOR_LOG = join(dir, 'monitor.jsonl');
  process.env.C04B_INJECT_LOG = join(dir, 'inject.jsonl');
  const handlers = new Map();
  ctx.on = (name, fn) => {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(fn);
  };
  ctx.agents = { get: (id) => ({ id, session: { id } }) };
  ctx.subagents.rootOf = (a) => ({ id: a.id, session: { id: a.id } });
  try {
    await apply(ctx);
    assert.equal(handlers.get('session/event').length, 1);
    assert.equal(handlers.get('agent/pre-step').length, 1);
    const session = { id: 'root-1', header: {} };
    const ev = { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, usage: { totalTokens: 700 } } };
    await handlers.get('session/event')[0](session, ev);
    assert.equal(sent.length, 0); // root self-send is replaced by pre-step injection
    const pre = handlers.get('agent/pre-step')[0];
    const decision = await pre(
      { agent: { id: 'root-1' }, messages: [], turn: 1, step: 2 },
      async () => ({ kind: 'enter', messages: [] }),
    );
    assert.equal(decision.kind, 'enter');
    assert.equal(decision.messages.length, 1);
    assert.equal(decision.messages[0].role, 'user');
    assert.match(decision.messages[0].content[0].text, /^C04A ALARM id=BUDGET_BREACH:budget-root:1:/);
    const inj = readFileSync(process.env.C04B_INJECT_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(inj.length, 1);
    assert.equal(inj[0].step, 2);
    assert.equal(inj[0].alarmIds.length, 1);
    const next = await pre(
      { agent: { id: 'root-1' }, messages: [], turn: 1, step: 3 },
      async () => ({ kind: 'enter', messages: [] }),
    );
    assert.equal(next.messages.length, 0); // queue consumed once
  } finally {
    for (const k of ['C04B_MONITOR', 'C04B_BUDGET_CAP', 'C04B_TASK_ID', 'C04B_MONITOR_LOG', 'C04B_INJECT_LOG']) delete process.env[k];
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('alarm_ack accepts an alarm appended by another monitor after plugin apply', async () => {
  const { dir, tools, ctx } = fixture();
  try {
    await apply(ctx);
    appendFileSync(process.env.ALARM_EMIT_LOG, JSON.stringify({
      v: 'c04a/1', kind: 'alarm', id: 'SOURCE_CONTRADICTION:t2:1:abcd1234',
      type: 'SOURCE_CONTRADICTION', taskId: 't2', triggerStep: 1, recipient: 'lead',
    }) + '\n');
    const ack = tools.get('alarm_ack');
    const r = await ack.execute({ id: 'SOURCE_CONTRADICTION:t2:1:abcd1234', step: 2, decision: 'STOP', reason: 'x' });
    assert.equal(r.ok, true);
    assert.equal(r.record.kind, 'ack');
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
});

test('tree monitor aggregates child usage and emits at root pre-step', async () => {
  const { dir, tools, sent, ctx } = fixture();
  process.env.C04B_TREE_MONITOR = '1';
  process.env.C04B_BUDGET_CAP = '200';
  process.env.C04B_TASK_ID = 'tree-unit';
  process.env.C04B_TREE_LOG = join(dir, 'tree.jsonl');
  process.env.C04B_INJECT_LOG = join(dir, 'inject.jsonl');
  const handlers = new Map();
  ctx.on = (name, fn) => { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); };
  ctx.agents = { get: (id) => ({ id, session: { id } }) };
  ctx.subagents.rootOf = () => ({ id: 'root-1', session: { id: 'root-1' } });
  try {
    await apply(ctx);
    const se = handlers.get('session/event')[0];
    const pre = handlers.get('agent/pre-step')[0];
    const root = { id: 'root-1', header: {} };
    const child = { id: 'child-1', header: { origin: 'subagent', parentSession: 'root-1' } };
    se(root, { type: 'step/start', seq: 1, data: { turn: 1, step: 1 } });
    se(root, { type: 'assistant/message', seq: 2, data: { turn: 1, step: 1, usage: { totalTokens: 120 } } });
    se(child, { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, usage: { totalTokens: 100 } } });
    const d2 = await pre({ agent: { id: 'root-1', session: { id: 'root-1' } }, turn: 1, step: 2 }, async () => ({ kind: 'enter', messages: [] }));
    assert.equal(d2.messages.length, 1);
    assert.match(d2.messages[0].content[0].text, /^C04A ALARM id=BUDGET_BREACH:tree-unit:1:/);
    const alarms = readFileSync(process.env.ALARM_EMIT_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 220);
    assert.equal(alarms[0].limit, 200);
    assert.equal(alarms[0].triggerStep, 1);
    assert.equal(alarms[0].evidence[0].detail.contributors.length, 2);
    const treeLines = readFileSync(process.env.C04B_TREE_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(treeLines.filter((x) => x.kind === 'tree.measure').length, 2);
    assert.equal(treeLines.filter((x) => x.kind === 'tree.emit').length, 1);
    const d3 = await pre({ agent: { id: 'root-1', session: { id: 'root-1' } }, turn: 1, step: 3 }, async () => ({ kind: 'enter', messages: [] }));
    assert.equal(d3.messages.length, 0);
    assert.equal(sent.length, 0); // tree uses pre-step injection, not sendMessage
  } finally {
    for (const k of ['C04B_TREE_MONITOR', 'C04B_BUDGET_CAP', 'C04B_TASK_ID', 'C04B_TREE_LOG', 'C04B_INJECT_LOG']) delete process.env[k];
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('alarm_emit dedups an id already persisted before a fresh plugin instance', async () => {
  const { dir, tools, sent, ctx } = fixture();
  try {
    await apply(ctx);
    const emit1 = tools.get('alarm_emit');
    const r1 = await emit1.execute(args, { agent: { session: { id: 'child-a' } } });
    assert.equal(r1.duplicate, false);
    assert.equal(sent.length, 1);
    // New process/plugin instance on the same log: seen must be rebuilt from JSONL.
    const tools2 = new Map();
    const sent2 = [];
    const ctx2 = {
      tools: { register(def) { tools2.set(def.name, def); } },
      subagents: {
        rootOf() { return { id: 'lead-session', session: { id: 'lead-session' } }; },
        async sendMessage() { sent2.push(1); return 'msg-2'; },
      },
    };
    await apply(ctx2);
    const emit2 = tools2.get('alarm_emit');
    const r2 = await emit2.execute(args, { agent: { session: { id: 'child-b' } } });
    assert.equal(r2.duplicate, true);
    assert.equal(r2.delivered, false);
    assert.equal(sent2.length, 0);
    const lines = readFileSync(process.env.ALARM_EMIT_LOG, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    assert.equal(lines.filter((x) => x.kind === 'alarm').length, 1);
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); }
});

