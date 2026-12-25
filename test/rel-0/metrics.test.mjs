import test from 'node:test';
import assert from 'node:assert/strict';
import { MetricsRegistry, analyzeStream, answerLogicSignals, cpLen } from '../../lib/rel/metrics.js';

test('stream analyzer: packed reasoning/text/tool timings and chars', () => {
  const records = [
    { type: 'reasoning-chunks', time0: 1000, index: 0, dt: [100, 100], texts: ['思', '考', '中'] },
    { type: 'chunk', time: 1250, chunk: { type: 'usage', usage: {} } },
    { type: 'text-chunks', time0: 1400, index: 0, dt: [50], texts: ['答', '案'] },
    { type: 'tool-call-chunks', time0: 1600, index: 1, dt: [], id: 't1', name: 'rel_bind', args: ['{}'] },
  ];
  const a = analyzeStream(records);
  assert.equal(a.firstAny, 1000);
  assert.equal(a.lastAny, 1600);
  assert.equal(a.firstReasoning, 1000);
  assert.equal(a.firstText, 1400);
  assert.equal(a.maxGapMs, 150);
  assert.equal(a.textChars, 2);
  assert.equal(a.reasoningChars, 3);
  assert.equal(a.toolCallArgChars, 2);
  assert.equal(a.toolCallChunkCount, 1);
});

test('registry: usage, timing, workload, answer surface, silent reasoning-only step', () => {
  let clock = 5000;
  const m = new MetricsRegistry({ now: () => clock, silenceThresholdMs: 120 });
  const events = [
    ['turn/start', { turn: 1 }, 900],
    ['step/start', { turn: 1, step: 1 }, 1000],
    ['user/message', { role: 'user', content: [{ type: 'text', text: 'do it' }] }, 1010],
    ['assistant/message', {
      turn: 1, step: 1,
      message: { content: [{ type: 'text', text: '答案' }] },
      stream: [
        { type: 'reasoning-chunks', time0: 1100, index: 0, dt: [100, 100], texts: ['思', '考', '中'] },
        { type: 'chunk', time: 1350, chunk: { type: 'usage', usage: {} } },
        { type: 'text-chunks', time0: 1500, index: 0, dt: [50], texts: ['答', '案'] },
      ],
      usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: 5, reasoningTokens: 30, totalTokens: 175 },
    }, 1700],
    ['tool/call', { turn: 1, step: 1, callId: 'call-1', name: 'rel_bind', arguments: '{"items":[]}' }, 1710],
    ['tool/result', { turn: 1, step: 1, callId: 'call-1', message: { role: 'tool', isError: false, content: [{ type: 'text', text: 'bound' }] } }, 1760],
    ['step/end', { turn: 1, step: 1 }, 1800],
    ['step/start', { turn: 1, step: 2 }, 1900],
    ['assistant/message', {
      turn: 1, step: 2,
      message: { content: [{ type: 'reasoning', text: '想想' }] },
      stream: [{ type: 'reasoning-chunks', time0: 2000, index: 0, dt: [], texts: ['想想'] }],
      usage: { inputTokens: 120, outputTokens: 10, reasoningTokens: 10 },
    }, 2200],
    ['step/end', { turn: 1, step: 2 }, 2210],
    ['turn/end', { turn: 1 }, 2300],
  ];
  for (const [type, data, time] of events) m.observe('s1', { type, data, time });
  const s = m.snapshot('s1');
  assert.equal(s.tokens.inputTokens, 220);
  assert.equal(s.tokens.outputTokens, 60);
  assert.equal(s.tokens.cacheReadTokens, 20);
  assert.equal(s.tokens.cacheWriteTokens, 5);
  assert.equal(s.tokens.reasoningTokens, 40);
  assert.equal(s.tokens.billedInputTokens, 245);
  assert.equal(s.tokens.computedTotalTokens, 305);
  assert.equal(s.tokens.usageReportedCalls, 2);
  assert.equal(s.tokens.unmeteredCalls, 0);
  assert.equal(s.chars.inputChars, 5);
  assert.equal(s.chars.visibleAnswerChars, 2);
  assert.equal(s.chars.reasoningChars, 5);
  assert.equal(s.chars.toolArgumentChars, 12);
  assert.equal(s.chars.toolResultChars, 5);
  assert.equal(s.chars.finalAnswerChars, 2);
  assert.equal(s.workload.turns, 1);
  assert.equal(s.workload.steps, 2);
  assert.equal(s.workload.modelCalls, 2);
  assert.equal(s.workload.toolCalls, 1);
  assert.equal(s.timing.firstTokenLatencyMs.count, 2);
  assert.equal(s.timing.firstTokenLatencyMs.mean, 100);
  assert.equal(s.timing.firstVisibleLatencyMs.mean, 500);
  assert.equal(s.timing.hiddenReasoningLeadMs.mean, 400);
  assert.equal(s.timing.modelStreams.meanMs, 225);
  assert.equal(s.silence.silentSteps, 1);
  assert.equal(s.silence.reasoningOnlySteps, 1);
  assert.equal(s.silence.longSilenceCount, 1);
  assert.ok(s.silence.unmeasured.includes('hidden_activations'));
  assert.equal(s.answerLogicSignals.finalAnswerChars, 2);
  assert.equal(s.rel.guardDenials, 0);
});

test('sop silence gate route counting and tool failure classification', () => {
  const m = new MetricsRegistry();
  m.observe('s2', { type: 'tool/call', time: 1, data: { callId: 'a', name: 'sop', arguments: '{"op":"silence:gate","args":{"q":"x"}}' } });
  m.observe('s2', { type: 'tool/result', time: 2, data: { callId: 'a', message: { isError: false, content: [{ type: 'text', text: '{"ok":true,"v":{"route":"DIRECT"}}' }] } } });
  m.observe('s2', { type: 'tool/call', time: 3, data: { callId: 'b', name: 'write', arguments: '{"path":"x"}' } });
  m.observe('s2', { type: 'tool/result', time: 4, data: { callId: 'b', message: { isError: true, content: [{ type: 'text', text: 'Error: denied' }] }, error: { name: 'RELGate', code: 'REL_VERIFY_REQUIRED', reason: 'denied' } } });
  const s = m.snapshot('s2');
  assert.equal(s.silence.silenceGateCalls, 1);
  assert.deepEqual(s.silence.silenceGateRoutes, { DIRECT: 1 });
  assert.equal(s.workflow.toolCallsByName.sop, 1);
  assert.equal(s.workflow.toolCallsByName.write, 1);
  assert.equal(s.workload.toolFailures, 1);
  assert.equal(s.workflow.toolCallsByName.write, 1);
  assert.equal(s.rel.verifyFailures, 0);
});

test('answer surface signals are counts, not truth verdicts', () => {
  const a = answerLogicSignals('因为 X，所以 Y。\n\n- 步骤一：可能为 12 tokens\n- 步骤二：https://example.test');
  assert.equal(a.paragraphs, 2);
  assert.equal(a.bulletLines, 2);
  assert.equal(a.connectiveCount >= 2, true);
  assert.equal(a.hedgeCount, 1);
  assert.equal(a.linkCount, 1);
  assert.equal(a.numericClaimCount >= 1, true);
  assert.equal(cpLen('答案'), 2);
});
