import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as algedonic from '../../lib/algedonic/index.js';

const ROOT = { id: 'root-1', header: { origin: 'root' } };
const CHILD = { id: 'child-a', header: { origin: 'subagent', parentSession: 'root-1' } };
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'algedonic-row-'));
  const tools = new Map(), handlers = new Map();
  const live = new Set(['root-1', 'child-a']);
  const ctx = {
    tools: { register(t) { tools.set(t.name, t); } },
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
    agents: { get: (id) => live.has(id) ? { id, session: { id } } : null },
    subagents: { rootOf: () => ({ id: 'root-1', session: { id: 'root-1' } }) },
  };
  return { dir, tools, handlers, ctx };
}
async function configure(extra = {}) {
  const f = fixture();
  const logFile = join(f.dir, 'algedonic-log.jsonl');
  const stateFile = join(f.dir, 'algedonic-state.json');
  const rules = { repeatThreshold: 2, repeatWindow: 4, ignoreRepeatTools: [], errorThreshold: 2, stepTokenThreshold: 100, ...(extra.rules || {}) };
  await algedonic.apply(f.ctx, { enabled: true, k: 1, logFile, stateFile, ...extra, rules });
  return { ...f, logFile, stateFile };
}
const call = (f, session, callId, tool, args = {}) => {
  for (const fn of f.handlers.get('session/event')) fn(session, { type: 'tool/call', data: { callId, name: tool, arguments: JSON.stringify(args), step: 1 } });
};
const result = (f, session, callId, parsed) => {
  for (const fn of f.handlers.get('session/event')) fn(session, {
    type: 'tool/result', data: { message: { toolCallId: callId, content: [{ type: 'text', text: JSON.stringify(parsed) }] } },
  });
};
const usage = (f, session, tokens, step = 1) => {
  for (const fn of f.handlers.get('session/event')) fn(session, { type: 'assistant/message', data: { step, usage: { totalTokens: tokens } } });
};
async function pre(f, id, step) {
  let decision = { kind: 'enter', messages: [] };
  const header = id === 'root-1' ? { origin: 'root' } : { origin: 'subagent', parentSession: 'root-1' };
  for (const fn of f.handlers.get('agent/pre-step')) {
    decision = await fn({ agent: { id, session: { id, header } }, step, turn: 1 }, async () => decision);
  }
  return decision;
}

test('default-off algedonic row registers zero tools/listeners and writes no files', async () => {
  const f = fixture();
  try {
    await algedonic.apply(f.ctx, {});
    assert.equal(f.tools.size, 0);
    assert.equal(f.handlers.size, 0);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('disabled row is inert even when given log/state paths', async () => {
  const f = fixture();
  try {
    await algedonic.apply(f.ctx, { enabled: false, logFile: join(f.dir, 'log.jsonl'), stateFile: join(f.dir, 'state.json') });
    assert.equal(f.tools.size, 0);
    assert.equal(f.handlers.size, 0);
    assert.equal(existsSync(join(f.dir, 'log.jsonl')), false);
    assert.equal(existsSync(join(f.dir, 'state.json')), false);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('child repetition routes to nearest live parent root, pre-step digest is bounded to K, ACK is recorded', async () => {
  const f = await configure();
  try {
    assert.ok(f.tools.has('algedonic_ack'));
    call(f, CHILD, 'c1', 'pwsh', { command: 'same' });
    call(f, CHILD, 'c2', 'pwsh', { command: 'same' });
    assert.equal((await pre(f, 'child-a', 2)).messages.length, 0);
    const first = await pre(f, 'root-1', 2);
    assert.equal(first.messages.length, 1);
    const text = first.messages[0].content[0].text;
    assert.match(text, /ALGEDONIC DIGEST/);
    assert.match(text, /REPEATED_TOOL_CALL/);
    const id = /id=(ALG:[^\s]+)/.exec(text)?.[1];
    assert.ok(id);
    const ack = await f.tools.get('algedonic_ack').execute({ id, decision: 'ACK', reason: 'checked' }, { agent: { session: { id: 'root-1' } } });
    assert.equal(ack.ok, true);
    const log = readFileSync(f.logFile, 'utf8');
    assert.match(log, /"kind":"ack"/);
    assert.match(log, /"decision":"ACK"/);
    const unknown = await f.tools.get('algedonic_ack').execute({ id: 'ALG:nope', decision: 'ACK', reason: 'x' }, { agent: { session: { id: 'root-1' } } });
    assert.equal(unknown.ok, false);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('benign claim_task already-claimed failures do not trigger; fatal failures do and reach parent digest', async () => {
  const f = await configure();
  try {
    for (const id of ['a1', 'a2']) {
      call(f, CHILD, id, 'claim_task', { taskId: id });
      result(f, CHILD, id, { ok: false, reason: 'already-claimed' });
    }
    assert.equal((await pre(f, 'root-1', 2)).messages.length, 0);
    for (const id of ['e1', 'e2']) {
      call(f, CHILD, id, 'pwsh', { command: 'fail-' + id });
      result(f, CHILD, id, { ok: false, reason: 'timeout' });
    }
    const digest = await pre(f, 'root-1', 3);
    assert.equal(digest.messages.length, 1);
    assert.match(digest.messages[0].content[0].text, /TOOL_ERROR_STREAK/);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('pending exceptions persist across a fresh plugin instance and K limits each pre-step digest', async () => {
  const f = await configure();
  try {
    call(f, ROOT, 'p1', 'pwsh', { command: 'same' });
    call(f, ROOT, 'p2', 'pwsh', { command: 'same' });
    for (const id of ['x1', 'x2']) {
      call(f, ROOT, id, 'pwsh', { command: 'fail' });
      result(f, ROOT, id, { ok: false, reason: 'timeout' });
    }
    usage(f, ROOT, 150);
    assert.equal((await pre(f, 'root-1', 1)).messages.length, 1);
    assert.equal((await pre(f, 'root-1', 2)).messages.length, 1);
    const saved = JSON.parse(readFileSync(f.stateFile, 'utf8'));
    assert.ok(saved.pending['root-1'].length >= 1);
    const fresh = fixture();
    try {
      await algedonic.apply(fresh.ctx, {
        enabled: true, k: 1, logFile: f.logFile, stateFile: f.stateFile,
        rules: { repeatThreshold: 2, repeatWindow: 4, ignoreRepeatTools: [], errorThreshold: 2, stepTokenThreshold: 100 },
      });
      const decision = await pre(fresh, 'root-1', 3);
      assert.equal(decision.messages.length, 1);
      assert.match(decision.messages[0].content[0].text, /ALGEDONIC DIGEST/);
    } finally { rmSync(fresh.dir, { recursive: true, force: true }); }
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
