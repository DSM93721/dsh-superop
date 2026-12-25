import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AlgedonicMonitor, DEFAULT_RULES, canonicalJson } from '../../lib/algedonic/rules.js';

const call = (mon, sessionId, callId, tool, args = {}) => mon.observe({ kind: 'tool_call', sessionId, callId, tool, args });
const result = (mon, sessionId, callId, ok) => mon.observe({ kind: 'tool_result', sessionId, callId, ok });

test('canonicalJson is key-order independent for repeated-call matching', () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), canonicalJson({ a: 1, b: 2 }));
  assert.equal(canonicalJson({ a: [1, { y: 2, x: 1 }] }), '{"a":[1,{"x":1,"y":2}]}');
});

test('repeated identical mutating tool calls emit at threshold, but polling tools are ignored', () => {
  const m = new AlgedonicMonitor({ repeatThreshold: 3, repeatWindow: 6 });
  assert.deepEqual(call(m, 's1', 'c1', 'pwsh', { command: 'x', cwd: '.' }), []);
  assert.deepEqual(call(m, 's1', 'c2', 'pwsh', { cwd: '.', command: 'x' }), []);
  const out = call(m, 's1', 'c3', 'pwsh', { command: 'x', cwd: '.' });
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'REPEATED_TOOL_CALL');
  assert.equal(out[0].evidence.count, 3);
  assert.deepEqual(out[0].evidence.callIds, ['c1', 'c2', 'c3']);
  for (let i = 0; i < 5; i++) assert.deepEqual(call(m, 's1', 'w' + i, 'wait_agent', { timeout_ms: 30 }), []);
});

test('repeated calls with different arguments or too far apart do not emit', () => {
  const m = new AlgedonicMonitor({ repeatThreshold: 3, repeatWindow: 4, ignoreRepeatTools: [] });
  for (let i = 0; i < 3; i++) assert.deepEqual(call(m, 's', 'a' + i, 'tool', { x: i }), []);
  const m2 = new AlgedonicMonitor({ repeatThreshold: 3, repeatWindow: 3, ignoreRepeatTools: [] });
  call(m2, 's', '1', 'tool', { x: 1 }); call(m2, 's', '2', 'tool', { x: 1 });
  call(m2, 's', '3', 'other', {}); call(m2, 's', '4', 'other', {});
  assert.deepEqual(call(m2, 's', '5', 'tool', { x: 1 }), []);
});

test('consecutive explicit tool failures emit exactly when error threshold is crossed; success resets', () => {
  const m = new AlgedonicMonitor({ errorThreshold: 3 });
  call(m, 's', 'c1', 'pwsh'); call(m, 's', 'c2', 'pwsh'); call(m, 's', 'c3', 'pwsh');
  assert.deepEqual(result(m, 's', 'c1', false), []);
  assert.deepEqual(result(m, 's', 'c2', false), []);
  const out = result(m, 's', 'c3', false);
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'TOOL_ERROR_STREAK');
  assert.equal(out[0].evidence.consecutiveErrors, 3);
  call(m, 's', 'c4', 'pwsh');
  assert.deepEqual(result(m, 's', 'c4', true), []);
  call(m, 's', 'c5', 'pwsh'); assert.deepEqual(result(m, 's', 'c5', false), []);
});

test('known-benign domain rejection (fatal=false) does not extend the fatal error streak', () => {
  const m = new AlgedonicMonitor({ errorThreshold: 2, ignoreRepeatTools: [] });
  call(m, 's', 'c1', 'claim_task'); assert.deepEqual(m.observe({ kind: 'tool_result', sessionId: 's', callId: 'c1', ok: false, fatal: false }), []);
  call(m, 's', 'c2', 'claim_task'); assert.deepEqual(m.observe({ kind: 'tool_result', sessionId: 's', callId: 'c2', ok: false, fatal: false }), []);
  call(m, 's', 'c3', 'pwsh'); assert.deepEqual(m.observe({ kind: 'tool_result', sessionId: 's', callId: 'c3', ok: false, fatal: true }), []);
  call(m, 's', 'c4', 'pwsh');
  const out = m.observe({ kind: 'tool_result', sessionId: 's', callId: 'c4', ok: false, fatal: true });
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'TOOL_ERROR_STREAK');
  assert.equal(out[0].evidence.fatal, true);
});

test('usage spike rule emits at or above threshold and ignores non-finite below-threshold values', () => {
  const m = new AlgedonicMonitor({ stepTokenThreshold: 100 });
  assert.deepEqual(m.observe({ kind: 'usage', sessionId: 's', step: 1, tokens: 99 }), []);
  assert.equal(m.observe({ kind: 'usage', sessionId: 's', step: 2, tokens: 100 })[0].type, 'STEP_TOKEN_SPIKE');
  assert.equal(m.observe({ kind: 'usage', sessionId: 's', step: 3, tokens: 101 })[0].type, 'STEP_TOKEN_SPIKE');
  assert.deepEqual(m.observe({ kind: 'usage', sessionId: 's', step: 4, tokens: 'nope' }), []);
});

test('sessions have independent repeat/error counters and default thresholds are frozen', () => {
  const m = new AlgedonicMonitor();
  assert.equal(DEFAULT_RULES.repeatThreshold, 3);
  assert.equal(DEFAULT_RULES.errorThreshold, 3);
  assert.equal(DEFAULT_RULES.stepTokenThreshold, 20000);
  assert.deepEqual(call(m, 'a', 'a1', 'pwsh'), []);
  assert.deepEqual(call(m, 'a', 'a2', 'pwsh'), []);
  assert.equal(call(m, 'a', 'a3', 'pwsh').length, 1);
  const c = new AlgedonicMonitor({ repeatThreshold: 2, ignoreRepeatTools: [] });
  call(c, 'a', '1', 'x'); assert.equal(call(c, 'a', '2', 'x').length, 1);
  call(c, 'b', '1', 'x'); assert.equal(call(c, 'b', '2', 'x').length, 1);
});
