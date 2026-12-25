import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { apply } from '../../lib/control/c04b-alarm.js';

const TREE_ENV = [
  'C04B_TREE_MONITOR', 'C04B_BUDGET_CAP', 'C04B_TASK_ID', 'C04B_TREE_LOG',
  'C04B_INJECT_LOG', 'C04B_TREE_STATE_FILE', 'ALARM_EMIT_LOG', 'C04B_TREE_SETTLED_ONLY',
];
const envSnapshot = () => Object.fromEntries(TREE_ENV.map((key) => [key, process.env[key]]));
const restoreEnv = (saved) => {
  for (const key of TREE_ENV) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
};
const readJsonl = (path) => existsSync(path)
  ? readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line))
  : [];

function harness({ cap, taskId = 'tree-unit', rootMap = {} }) {
  const dir = mkdtempSync(join(tmpdir(), 'c04b-tree-unit-'));
  const paths = {
    alarm: join(dir, 'alarm-log.jsonl'),
    tree: join(dir, 'tree-monitor.jsonl'),
    inject: join(dir, 'inject.jsonl'),
    state: join(dir, 'tree-state.json'),
  };
  process.env.C04B_TREE_MONITOR = '1';
  process.env.C04B_BUDGET_CAP = String(cap);
  process.env.C04B_TASK_ID = taskId;
  process.env.C04B_TREE_LOG = paths.tree;
  process.env.C04B_INJECT_LOG = paths.inject;
  process.env.C04B_TREE_STATE_FILE = paths.state;
  process.env.ALARM_EMIT_LOG = paths.alarm;

  const sessions = {
    root: { id: 'root-1', header: { origin: 'root' } },
    childA: { id: 'child-a', header: { origin: 'subagent', parentSession: 'root-1' } },
    childB: { id: 'child-b', header: { origin: 'subagent', parentSession: 'root-1' } },
    grand: { id: 'grand-1', header: { origin: 'subagent', parentSession: 'child-a' } },
    grandNoParent: { id: 'grand-1', header: { origin: 'subagent' } },
  };
  const msg = (step, totalTokens, seq) => ({
    type: 'assistant/message', seq, data: { turn: 1, step, usage: { totalTokens } },
  });
  const start = (step, seq) => ({ type: 'step/start', seq, data: { turn: 1, step } });

  async function instance() {
    const handlers = new Map();
    const ctx = {
      tools: { register() {} },
      on(name, fn) {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
      },
      agents: { get: (id) => ({ id, session: { id } }) },
      subagents: {
        rootOf(agent) {
          const root = rootMap[agent.id];
          if (!root || root === 'THROW') throw new Error(`rootOf unavailable for ${agent.id}`);
          return { id: root, session: { id: root } };
        },
        async sendMessage() { throw new Error('tree monitor must use pre-step injection'); },
      },
    };
    await apply(ctx);
    assert.equal(handlers.get('session/event').length, 1);
    assert.equal(handlers.get('agent/pre-step').length, 1);
    return { se: handlers.get('session/event')[0], pre: handlers.get('agent/pre-step')[0] };
  }

  async function pre(inst, sid, step, decision = { kind: 'enter', messages: [] }) {
    const origin = sid === 'root-1' ? 'root' : 'subagent';
    const parent = sid === 'grand-1' ? 'child-a' : 'root-1';
    const header = origin === 'root' ? { origin } : { origin, parentSession: parent };
    return inst.pre(
      { agent: { id: sid, session: { id: sid, header } }, turn: 1, step },
      async () => decision,
    );
  }

  const jsonl = (name) => readJsonl(paths[name]);
  const state = () => JSON.parse(readFileSync(paths.state, 'utf8'));
  return { dir, paths, sessions, msg, start, instance, pre, jsonl, state };
}

test('M1 rootOf failure: grandchild usage is attributed to root via parentSession chain exactly once', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 160, rootMap: { 'child-a': 'root-1', 'grand-1': 'THROW' } });
  try {
    const inst = await h.instance();
    inst.se(h.sessions.root, h.start(1, 1));
    inst.se(h.sessions.root, h.msg(1, 100, 2));
    inst.se(h.sessions.childA, h.msg(1, 50, 3));
    inst.se(h.sessions.grand, h.msg(1, 30, 4));
    const measures = h.jsonl('tree').filter((row) => row.kind === 'tree.measure');
    assert.deepEqual(
      measures.map((row) => [row.sessionId, row.rootId, row.delta, row.treeCumulative]),
      [
        ['root-1', 'root-1', 100, 100],
        ['child-a', 'root-1', 50, 150],
        ['grand-1', 'root-1', 30, 180],
      ],
    );
    const decision = await h.pre(inst, 'root-1', 2);
    assert.equal(decision.messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 180);
    assert.equal(alarms[0].limit, 160);
    const detail = alarms[0].evidence[0].detail;
    assert.equal(detail.treeCumulative, 180);
    assert.deepEqual(
      Object.fromEntries(detail.contributors.map((row) => [row.sessionId, row.usage])),
      { 'root-1': 100, 'child-a': 50, 'grand-1': 30 },
    );
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M1 rootOf success: a grandchild without parentSession still resolves to the API root', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 1000, rootMap: { 'grand-1': 'root-1' } });
  try {
    const inst = await h.instance();
    inst.se(h.sessions.root, h.start(1, 1));
    inst.se(h.sessions.root, h.msg(1, 100, 2));
    inst.se(h.sessions.grandNoParent, h.msg(1, 30, 3));
    const measures = h.jsonl('tree').filter((row) => row.kind === 'tree.measure');
    assert.deepEqual(measures.map((row) => row.rootId), ['root-1', 'root-1']);
    assert.equal(measures.at(-1).treeCumulative, 130);
    const decision = await h.pre(inst, 'root-1', 2);
    assert.equal(decision.messages.length, 0);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M2 ordering: child usage before and after root is each counted once and the first crossing is preserved', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 100, rootMap: { 'child-a': 'THROW' } });
  try {
    const inst = await h.instance();
    inst.se(h.sessions.childA, h.msg(1, 60, 1)); // before any root event; rootOf is unavailable
    inst.se(h.sessions.root, h.start(1, 2));
    inst.se(h.sessions.root, h.msg(1, 50, 3));
    inst.se(h.sessions.childA, h.msg(1, 40, 4));
    const measures = h.jsonl('tree').filter((row) => row.kind === 'tree.measure');
    assert.deepEqual(measures.map((row) => row.treeCumulative), [60, 110, 150]);
    assert.ok(measures.every((row) => row.rootId === 'root-1'));
    const decision = await h.pre(inst, 'root-1', 2);
    assert.equal(decision.messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 150);
    const detail = alarms[0].evidence[0].detail;
    assert.deepEqual(detail.firstCross, {
      step: 1, time: detail.firstCross.time, seq: 3, bySessionId: 'root-1', measured: 110,
    });
    assert.deepEqual(
      Object.fromEntries(detail.contributors.map((row) => [row.sessionId, row.usage])),
      { 'child-a': 100, 'root-1': 50 },
    );
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M2 concurrent children: successive crossings emit one alarm with the first crossing and never re-emit', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 200, rootMap: { 'child-a': 'root-1', 'child-b': 'root-1' } });
  try {
    const inst = await h.instance();
    inst.se(h.sessions.root, h.start(1, 1));
    inst.se(h.sessions.root, h.msg(1, 120, 2));
    inst.se(h.sessions.childA, h.msg(1, 90, 3));
    inst.se(h.sessions.childB, h.msg(1, 80, 4));
    const measures = h.jsonl('tree').filter((row) => row.kind === 'tree.measure');
    assert.deepEqual(measures.map((row) => row.treeCumulative), [120, 210, 290]);
    assert.deepEqual(measures.map((row) => row.crossed), [false, true, true]);
    const first = await h.pre(inst, 'root-1', 2);
    assert.equal(first.messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 290);
    assert.equal(alarms[0].evidence[0].detail.firstCross.measured, 210);
    assert.equal(alarms[0].evidence[0].detail.firstCross.bySessionId, 'child-a');
    assert.equal((await h.pre(inst, 'root-1', 3)).messages.length, 0);
    inst.se(h.sessions.childA, h.msg(1, 100, 5)); // still over cap after emit
    assert.equal((await h.pre(inst, 'root-1', 4)).messages.length, 0);
    assert.equal(h.jsonl('alarm').filter((row) => row.kind === 'alarm').length, 1);
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.emit').length, 1);
    assert.equal(h.jsonl('inject').filter((row) => row.kind === 'injection').length, 1);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M2 threshold: treeCumulative equal to cap is not a crossing; the next token triggers', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 150, rootMap: { 'child-a': 'root-1', 'child-b': 'root-1' } });
  try {
    const inst = await h.instance();
    inst.se(h.sessions.root, h.start(1, 1));
    inst.se(h.sessions.root, h.msg(1, 100, 2));
    inst.se(h.sessions.childA, h.msg(1, 50, 3));
    const atCap = await h.pre(inst, 'root-1', 2);
    assert.equal(atCap.messages.length, 0);
    assert.equal(h.jsonl('alarm').filter((row) => row.kind === 'alarm').length, 0);
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.measure').at(-1).crossed, false);
    inst.se(h.sessions.childB, h.msg(1, 1, 4));
    const over = await h.pre(inst, 'root-1', 3);
    assert.equal(over.messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 151);
    assert.equal(alarms[0].predicate, 'tree_cumulative_totalTokens > cap');
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M3 restart before emit: persisted usage and firstCross let a fresh instance emit exactly once', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 150, rootMap: { 'child-a': 'root-1' } });
  try {
    const first = await h.instance();
    first.se(h.sessions.root, h.start(1, 1));
    first.se(h.sessions.root, h.msg(1, 100, 2));
    first.se(h.sessions.childA, h.msg(1, 50, 3));
    first.se(h.sessions.childA, h.msg(1, 10, 4));
    assert.equal(h.jsonl('alarm').length, 0);
    let persisted = h.state().roots['root-1'];
    assert.equal(persisted.treeCumulative, 160);
    assert.equal(persisted.firstCross.measured, 160);
    assert.equal(persisted.emitted, false);
    assert.deepEqual(persisted.sessions, { 'root-1': 100, 'child-a': 60 });

    const second = await h.instance();
    const decision = await h.pre(second, 'root-1', 2);
    assert.equal(decision.messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 160);
    persisted = h.state().roots['root-1'];
    assert.equal(persisted.emitted, true);
    assert.equal(persisted.alarmId, alarms[0].id);
    assert.equal(persisted.pendingInjection, null);
    assert.equal(h.jsonl('inject').length, 1);
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.emit').length, 1);

    const third = await h.instance();
    assert.equal((await h.pre(third, 'root-1', 3)).messages.length, 0);
    third.se(h.sessions.childA, h.msg(1, 20, 5));
    assert.equal((await h.pre(third, 'root-1', 4)).messages.length, 0);
    assert.equal(h.jsonl('alarm').filter((row) => row.kind === 'alarm').length, 1);
    assert.equal(h.jsonl('inject').length, 1);
    persisted = h.state().roots['root-1'];
    assert.equal(persisted.treeCumulative, 180);
    assert.deepEqual(persisted.sessions, { 'root-1': 100, 'child-a': 80 });
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M3 restart after emit: a fresh instance neither re-emits nor double-counts later usage', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 100, rootMap: { 'child-a': 'root-1' } });
  try {
    const first = await h.instance();
    first.se(h.sessions.root, h.start(1, 1));
    first.se(h.sessions.root, h.msg(1, 120, 2));
    assert.equal((await h.pre(first, 'root-1', 2)).messages.length, 1);
    assert.equal(h.state().roots['root-1'].emitted, true);
    assert.equal(h.state().roots['root-1'].pendingInjection, null);

    const second = await h.instance();
    assert.equal((await h.pre(second, 'root-1', 3)).messages.length, 0);
    second.se(h.sessions.childA, h.msg(1, 50, 3));
    assert.equal((await h.pre(second, 'root-1', 4)).messages.length, 0);
    const measures = h.jsonl('tree').filter((row) => row.kind === 'tree.measure');
    assert.deepEqual(measures.map((row) => row.treeCumulative), [120, 170]);
    assert.equal(h.jsonl('alarm').filter((row) => row.kind === 'alarm').length, 1);
    assert.equal(h.jsonl('inject').length, 1);
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.emit').length, 1);
    const persisted = h.state().roots['root-1'];
    assert.equal(persisted.treeCumulative, 170);
    assert.equal(persisted.emitted, true);
    assert.equal(persisted.pendingInjection, null);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M3 parent links persist: a grandchild event after restart without rootOf still resolves to root', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 1000 });
  try {
    const first = await h.instance();
    first.se(h.sessions.root, h.start(1, 1));
    first.se(h.sessions.root, h.msg(1, 100, 2));
    first.se(h.sessions.childA, h.msg(1, 50, 3));
    first.se(h.sessions.grand, h.msg(1, 30, 4));
    assert.equal(h.state().roots['root-1'].treeCumulative, 180);

    const second = await h.instance();
    second.se(h.sessions.grand, h.msg(1, 20, 5));
    const measures = h.jsonl('tree').filter((row) => row.kind === 'tree.measure');
    assert.equal(measures.at(-1).sessionId, 'grand-1');
    assert.equal(measures.at(-1).rootId, 'root-1');
    assert.equal(measures.at(-1).treeCumulative, 200);
    assert.deepEqual(h.state().roots['root-1'].sessions, {
      'root-1': 100, 'child-a': 50, 'grand-1': 50,
    });
    assert.equal((await h.pre(second, 'root-1', 2)).messages.length, 0);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('M3 pending delivery: an alarm emitted before a non-enter decision is injected once by a fresh instance', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 100, rootMap: { 'child-a': 'root-1' } });
  try {
    const first = await h.instance();
    first.se(h.sessions.root, h.start(1, 1));
    first.se(h.sessions.root, h.msg(1, 120, 2));
    const skipped = await h.pre(first, 'root-1', 2, { kind: 'cancel', messages: [] });
    assert.equal(skipped.kind, 'cancel');
    assert.equal(h.jsonl('alarm').filter((row) => row.kind === 'alarm').length, 1);
    assert.equal(h.jsonl('inject').length, 0);
    const pending = h.state().roots['root-1'].pendingInjection;
    assert.equal(pending.alarmId, h.state().roots['root-1'].alarmId);

    const second = await h.instance();
    const decision = await h.pre(second, 'root-1', 3);
    assert.equal(decision.messages.length, 1);
    assert.match(decision.messages[0].content[0].text, new RegExp(pending.alarmId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(h.jsonl('alarm').filter((row) => row.kind === 'alarm').length, 1);
    assert.equal(h.jsonl('inject').length, 1);
    assert.equal(h.state().roots['root-1'].pendingInjection, null);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('settled-only: defer while contributing children are active, then emit once after both turn/end', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 200, taskId: 'tree-settled-unit', rootMap: { 'child-a': 'root-1', 'child-b': 'root-1' } });
  process.env.C04B_TREE_SETTLED_ONLY = '1';
  try {
    const inst = await h.instance();
    inst.se(h.sessions.root, h.start(1, 1));
    inst.se(h.sessions.root, h.msg(1, 120, 2));
    inst.se(h.sessions.childA, h.msg(1, 90, 3));
    inst.se(h.sessions.childB, h.msg(1, 80, 4));
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.measure').at(-1).treeCumulative, 290);
    assert.equal((await h.pre(inst, 'root-1', 2)).messages.length, 0);
    let defers = h.jsonl('tree').filter((row) => row.kind === 'tree.defer');
    assert.equal(defers.length, 1);
    assert.deepEqual(defers[0].unsettledChildren, ['child-a', 'child-b']);
    assert.equal(defers[0].measured, 290);
    assert.equal(h.jsonl('alarm').length, 0);
    assert.equal(h.jsonl('inject').length, 0);
    assert.equal(h.state().roots['root-1'].emitted, false);

    inst.se(h.sessions.childA, { type: 'turn/end', seq: 5, data: { turn: 1 } });
    assert.equal((await h.pre(inst, 'root-1', 3)).messages.length, 0);
    defers = h.jsonl('tree').filter((row) => row.kind === 'tree.defer');
    assert.equal(defers.length, 2);
    assert.deepEqual(defers[1].unsettledChildren, ['child-b']);
    assert.deepEqual(defers[1].endedChildren, ['child-a']);
    assert.equal(h.jsonl('alarm').length, 0);

    inst.se(h.sessions.childB, { type: 'turn/end', seq: 6, data: { turn: 1 } });
    const decision = await h.pre(inst, 'root-1', 4);
    assert.equal(decision.messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    const detail = alarms[0].evidence[0].detail;
    assert.equal(alarms[0].measured, 290);
    assert.equal(alarms[0].triggerStep, 3);
    assert.equal(detail.settledOnly, true);
    assert.deepEqual(detail.endedChildren, ['child-a', 'child-b']);
    assert.deepEqual(detail.firstCross, {
      step: 1, time: detail.firstCross.time, seq: 3, bySessionId: 'child-a', measured: 210,
    });
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.emit').length, 1);
    assert.equal(h.jsonl('inject').length, 1);
    const persisted = h.state().roots['root-1'];
    assert.equal(persisted.emitted, true);
    assert.equal(persisted.ended['child-a'], true);
    assert.equal(persisted.ended['child-b'], true);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('settled-only: ended child state persists across restart and still defers for the other child', async () => {
  const saved = envSnapshot();
  const h = harness({ cap: 200, taskId: 'tree-settled-restart', rootMap: { 'child-a': 'root-1', 'child-b': 'root-1' } });
  process.env.C04B_TREE_SETTLED_ONLY = '1';
  try {
    const first = await h.instance();
    first.se(h.sessions.root, h.msg(1, 120, 1));
    first.se(h.sessions.childA, h.msg(1, 90, 2));
    first.se(h.sessions.childB, h.msg(1, 80, 3));
    first.se(h.sessions.childA, { type: 'turn/end', seq: 4, data: { turn: 1 } });
    assert.equal((await h.pre(first, 'root-1', 2)).messages.length, 0);
    let persisted = h.state().roots['root-1'];
    assert.equal(persisted.ended['child-a'], true);
    assert.equal(persisted.ended['child-b'], undefined);
    assert.equal(persisted.emitted, false);

    const second = await h.instance();
    assert.equal((await h.pre(second, 'root-1', 3)).messages.length, 0);
    assert.equal(h.jsonl('alarm').length, 0);
    second.se(h.sessions.childB, { type: 'turn/end', seq: 5, data: { turn: 1 } });
    assert.equal((await h.pre(second, 'root-1', 4)).messages.length, 1);
    const alarms = h.jsonl('alarm').filter((row) => row.kind === 'alarm');
    assert.equal(alarms.length, 1);
    assert.equal(alarms[0].measured, 290);
    assert.equal(alarms[0].triggerStep, 3);
    assert.deepEqual(alarms[0].evidence[0].detail.endedChildren, ['child-a', 'child-b']);
    persisted = h.state().roots['root-1'];
    assert.equal(persisted.emitted, true);
    assert.equal(h.jsonl('inject').length, 1);
    assert.equal(h.jsonl('tree').filter((row) => row.kind === 'tree.defer').length, 2);
  } finally {
    restoreEnv(saved);
    rmSync(h.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});
