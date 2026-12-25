// REL-0 numerical self-mirror: measurements derived only from observable DSH events.
// It never reads model weights or private chain-of-thought. "Silence" fields are proxies.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const METRICS_SCHEMA = 'rel.metrics/v1';

export const cpLen = (value) => Array.from(String(value ?? '')).length;
const bytes = (value) => Buffer.byteLength(String(value ?? ''), 'utf8');
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const ratio = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0 ? Number((a / b).toFixed(6)) : null);
const mean = (bucket) => (bucket && bucket.count > 0 ? Number((bucket.sum / bucket.count).toFixed(3)) : null);
const addDuration = (bucket, ms) => {
  if (!Number.isFinite(ms) || ms < 0) return;
  bucket.sum += ms;
  bucket.count += 1;
  bucket.max = Math.max(bucket.max, ms);
};
const addMeasure = (bucket, value) => {
  if (!Number.isFinite(value)) return;
  bucket.sum += value;
  bucket.count += 1;
  bucket.min = bucket.count === 1 ? value : Math.min(bucket.min, value);
  bucket.max = bucket.count === 1 ? value : Math.max(bucket.max, value);
};
const durationOut = (b) => ({
  sumMs: Number(b.sum.toFixed(3)),
  meanMs: mean(b),
  maxMs: Number((b.max || 0).toFixed(3)),
  count: b.count,
});
const measureOut = (b) => ({
  sum: Number(b.sum.toFixed(3)),
  mean: mean(b),
  min: b.count ? Number(b.min.toFixed(3)) : null,
  max: b.count ? Number(b.max.toFixed(3)) : null,
  count: b.count,
});
const newBucket = () => ({ sum: 0, count: 0, max: 0 });
const newMeasure = () => ({ sum: 0, count: 0, min: Infinity, max: -Infinity });

/** Extract model-facing text/reasoning recursively from message content blocks. */
export function collectText(value, kinds = ['text', 'reasoning']) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((v) => collectText(v, kinds)).join('');
  if (!value || typeof value !== 'object') return '';
  if (typeof value.text === 'string' && (value.type === 'text' || value.type === 'reasoning')) {
    return kinds.includes(value.type) ? value.text : '';
  }
  if (value.type === 'tool-result' || value.type === 'tool_result') return collectText(value.content, kinds);
  if (Object.hasOwn(value, 'content')) return collectText(value.content, kinds);
  return '';
}

export function analyzeStream(records) {
  let firstAny = null;
  let lastAny = null;
  let firstText = null;
  let firstReasoning = null;
  let prev = null;
  let maxGapMs = 0;
  let textChars = 0;
  let reasoningChars = 0;
  let toolCallArgChars = 0;
  let textDeltaCount = 0;
  let reasoningDeltaCount = 0;
  let toolCallChunkCount = 0;

  const see = (time, kind) => {
    if (!Number.isFinite(time)) return;
    if (firstAny === null || time < firstAny) firstAny = time;
    if (lastAny === null || time > lastAny) lastAny = time;
    if (prev !== null) {
      const gap = time - prev;
      if (gap >= 0) maxGapMs = Math.max(maxGapMs, gap);
    }
    prev = time;
    if (kind === 'text' && firstText === null) firstText = time;
    if (kind === 'reasoning' && firstReasoning === null) firstReasoning = time;
  };

  for (const rec of Array.isArray(records) ? records : []) {
    if (!rec || typeof rec !== 'object') continue;
    if (rec.type === 'text-chunks' || rec.type === 'reasoning-chunks') {
      let time = num(rec.time0);
      const texts = Array.isArray(rec.texts) ? rec.texts : [];
      const dt = Array.isArray(rec.dt) ? rec.dt : [];
      for (let i = 0; i < texts.length; i++) {
        const kind = rec.type === 'text-chunks' ? 'text' : 'reasoning';
        see(time, kind);
        if (kind === 'text') {
          textChars += cpLen(texts[i]);
          textDeltaCount += 1;
        } else {
          reasoningChars += cpLen(texts[i]);
          reasoningDeltaCount += 1;
        }
        if (i < dt.length) time += num(dt[i]);
      }
    } else if (rec.type === 'tool-call-chunks') {
      let time = num(rec.time0);
      const args = Array.isArray(rec.args) ? rec.args : [];
      const dt = Array.isArray(rec.dt) ? rec.dt : [];
      for (let i = 0; i < args.length; i++) {
        see(time, 'tool-call');
        toolCallArgChars += cpLen(args[i]);
        toolCallChunkCount += 1;
        if (i < dt.length) time += num(dt[i]);
      }
    } else if (rec.type === 'chunk') {
      const chunkType = rec.chunk?.type;
      see(num(rec.time), chunkType === 'text-delta' ? 'text' : chunkType === 'reasoning-delta' ? 'reasoning' : 'other');
    }
  }
  return {
    firstAny, lastAny, firstText, firstReasoning, maxGapMs,
    textChars, reasoningChars, toolCallArgChars,
    textDeltaCount, reasoningDeltaCount, toolCallChunkCount,
  };
}

export function answerLogicSignals(text) {
  const s = String(text ?? '');
  const lines = s.split(/\r?\n/);
  const nonEmpty = lines.filter((l) => l.trim());
  const sentenceParts = s.split(/[。！？!?]+|(?<=\.)\s+/).map((x) => x.trim()).filter(Boolean);
  const countMatches = (re) => (s.match(re) || []).length;
  return {
    finalAnswerChars: cpLen(s),
    finalAnswerBytes: bytes(s),
    paragraphs: s.trim() ? s.trim().split(/\n\s*\n/).length : 0,
    nonEmptyLines: nonEmpty.length,
    sentences: sentenceParts.length,
    bulletLines: lines.filter((l) => /^\s*[-*•]\s+/.test(l)).length,
    numberedLines: lines.filter((l) => /^\s*\d+[.)、]\s+/.test(l)).length,
    headings: lines.filter((l) => /^\s*#{1,6}\s+/.test(l)).length,
    connectiveCount: countMatches(/因为|所以|因此|如果|那么|但是|然而|并且|或者|除非|意味着|because|therefore|if\b|then\b|but\b|however|unless|implies/gi),
    hedgeCount: countMatches(/可能|大概|也许|或许|似乎|待验证|不确定|probably|maybe|might|possibly|uncertain/gi),
    numericClaimCount: countMatches(/\b\d+(?:\.\d+)?\s*(?:%|pp|倍|x|ms|s|秒|分钟|小时|tokens?|字符)?/gi),
    linkCount: countMatches(/https?:\/\/[^\s)>\]]+/g),
    codeBlockCount: Math.floor(countMatches(/```/g) / 2),
    questionCount: countMatches(/[?？]/g),
  };
}

const emptyRelCounters = () => ({
  bindCalls: 0, verifyCalls: 0, verifyPasses: 0, verifyFailures: 0,
  guardDenials: 0, steerCount: 0, steerCapHits: 0,
  metricsSteerCount: 0, metricsSteerCapHits: 0,
  submitCalls: 0, submitBlocked: 0, submitSuccesses: 0, metricsCalls: 0,
  lastGuardTool: null, lastGuardReason: null,
});

const newState = (id) => ({
  id, firstAt: null, lastAt: null, observedEvents: 0,
  turns: 0, completedTurns: 0, steps: 0, modelCalls: 0, attempts: 0,
  usageReportedCalls: 0,
  usageFieldCalls: { inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 },
  tokens: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, totalTokens: 0 },
  chars: { inputChars: 0, visibleAnswerChars: 0, reasoningChars: 0, toolArgumentChars: 0, toolResultChars: 0, finalAnswerChars: 0 },
  finalAnswerText: '',
  turnDurations: newBucket(), stepDurations: newBucket(), toolDurations: newBucket(), streamDurations: newBucket(),
  turnStart: new Map(), stepStart: new Map(),
  latency: {
    firstToken: newMeasure(), firstVisible: newMeasure(), hiddenReasoningLead: newMeasure(),
    streamSpan: newMeasure(), maxStreamGapMs: 0,
  },
  silence: { silentSteps: 0, reasoningOnlySteps: 0, toolOnlySilentSteps: 0, emptyAssistantSteps: 0, longSilenceCount: 0 },
  tools: {
    calls: 0, results: 0, failures: 0, byName: {}, failuresByCode: {}, sopOps: {},
    silenceGateCalls: 0, silenceGateRoutes: {},
    pending: new Map(), sequence: [],
  },
  rel: emptyRelCounters(),
});

export class MetricsRegistry {
  constructor({ now = () => Date.now(), silenceThresholdMs = 1500 } = {}) {
    this.sessions = new Map();
    this.now = now;
    this.silenceThresholdMs = silenceThresholdMs;
    this.global = {
      subagentStarts: 0, subagentEnds: 0, workflowStarts: 0, workflowEnds: 0,
      workflowAgentStarts: 0, workflowAgentEnds: 0, agentsCreated: 0, agentsDisposed: 0,
    };
  }

  _ensure(sessionId) {
    const id = String(sessionId || 'unknown');
    if (!this.sessions.has(id)) this.sessions.set(id, newState(id));
    return this.sessions.get(id);
  }

  bumpGlobal(key, delta = 1) {
    this.global[key] = (this.global[key] || 0) + delta;
  }

  recordRel(sessionId, key, meta = {}) {
    const st = this._ensure(sessionId);
    st.rel[key] = num(st.rel[key]) + 1;
    if (key === 'guardDenials') {
      st.rel.lastGuardTool = meta.tool ? String(meta.tool) : null;
      st.rel.lastGuardReason = meta.reason ? String(meta.reason).slice(0, 500) : null;
    }
  }

  observe(sessionId, event) {
    if (!sessionId || !event || typeof event !== 'object') return;
    const st = this._ensure(sessionId);
    const t = Number.isFinite(event.time) ? event.time : this.now();
    if (st.firstAt === null) st.firstAt = t;
    st.lastAt = t;
    st.observedEvents += 1;
    const type = String(event.type || '');
    const d = event.data && typeof event.data === 'object' ? event.data : {};

    if (type === 'turn/start') {
      st.turns += 1;
      st.turnStart.set(num(d.turn), t);
    } else if (type === 'turn/end') {
      st.completedTurns += 1;
      const started = st.turnStart.get(num(d.turn));
      if (started !== undefined) addDuration(st.turnDurations, t - started);
      st.turnStart.delete(num(d.turn));
    } else if (type === 'step/start') {
      st.steps += 1;
      st.stepStart.set(`${num(d.turn)}:${num(d.step)}`, t);
    } else if (type === 'step/end') {
      const key = `${num(d.turn)}:${num(d.step)}`;
      const started = st.stepStart.get(key);
      if (started !== undefined) addDuration(st.stepDurations, t - started);
      st.stepStart.delete(key);
    } else if (type === 'user/message') {
      st.chars.inputChars += cpLen(collectText(d));
    } else if (type === 'assistant/message') {
      st.modelCalls += 1;
      if (d.usage && typeof d.usage === 'object') {
        st.usageReportedCalls += 1;
        for (const k of Object.keys(st.tokens)) {
          if (d.usage[k] !== undefined && Number.isFinite(Number(d.usage[k]))) {
            st.usageFieldCalls[k] += 1;
            st.tokens[k] += Number(d.usage[k]);
          }
        }
      }
      const stream = analyzeStream(d.stream);
      st.chars.visibleAnswerChars += stream.textChars;
      st.chars.reasoningChars += stream.reasoningChars;
      const stepStarted = st.stepStart.get(`${num(d.turn)}:${num(d.step)}`);
      if (stream.firstAny !== null) {
        if (stepStarted !== undefined) addMeasure(st.latency.firstToken, stream.firstAny - stepStarted);
        if (stream.firstText !== null && stepStarted !== undefined) addMeasure(st.latency.firstVisible, stream.firstText - stepStarted);
        if (stream.firstText !== null && stream.firstReasoning !== null) {
          addMeasure(st.latency.hiddenReasoningLead, stream.firstText - stream.firstReasoning);
        }
        if (stream.lastAny !== null && stream.lastAny >= stream.firstAny) {
          addMeasure(st.latency.streamSpan, stream.lastAny - stream.firstAny);
          addDuration(st.streamDurations, stream.lastAny - stream.firstAny);
        }
        st.latency.maxStreamGapMs = Math.max(st.latency.maxStreamGapMs, stream.maxGapMs);
        if (stream.maxGapMs > this.silenceThresholdMs) st.silence.longSilenceCount += 1;
      }
      if (stream.textChars === 0) {
        st.silence.silentSteps += 1;
        if (stream.reasoningChars > 0) st.silence.reasoningOnlySteps += 1;
        if (stream.toolCallChunkCount > 0) st.silence.toolOnlySilentSteps += 1;
        if (stream.reasoningChars === 0 && stream.toolCallChunkCount === 0) st.silence.emptyAssistantSteps += 1;
      }
      const finalText = collectText(d.message?.content, ['text']);
      if (finalText) {
        st.finalAnswerText = finalText;
        st.chars.finalAnswerChars = cpLen(finalText);
      }
      if (d.interrupted === true) st.interrupted = (st.interrupted || 0) + 1;
    } else if (type === 'assistant/attempt') {
      st.attempts += 1;
    } else if (type === 'tool/call') {
      const name = String(d.name || 'unknown');
      const args = typeof d.arguments === 'string' ? d.arguments : JSON.stringify(d.arguments ?? '');
      st.tools.calls += 1;
      st.tools.byName[name] = (st.tools.byName[name] || 0) + 1;
      st.chars.toolArgumentChars += cpLen(args);
      if (st.tools.sequence.length < 200) st.tools.sequence.push(name);
      let ops = [];
      try {
        const parsed = JSON.parse(args);
        if (typeof parsed?.op === 'string') ops.push(parsed.op);
        if (Array.isArray(parsed?.jobs)) for (const j of parsed.jobs) if (typeof j?.op === 'string') ops.push(j.op);
      } catch { /* non-JSON arguments are still counted by name/chars */ }
      for (const op of ops) {
        st.tools.sopOps[op] = (st.tools.sopOps[op] || 0) + 1;
        if (op === 'silence:gate') st.tools.silenceGateCalls += 1;
      }
      st.tools.pending.set(String(d.callId ?? ''), { time: t, name, ops });
    } else if (type === 'tool/result') {
      st.tools.results += 1;
      const callId = String(d.callId ?? d.message?.toolCallId ?? '');
      const pending = st.tools.pending.get(callId);
      if (pending) {
        addDuration(st.toolDurations, t - pending.time);
        st.tools.pending.delete(callId);
      }
      const failed = d.message?.isError === true;
      if (failed) {
        st.tools.failures += 1;
        const code = String(d.error?.code || 'UNCLASSIFIED');
        st.tools.failuresByCode[code] = (st.tools.failuresByCode[code] || 0) + 1;
      }
      const resultText = collectText(d.message?.content, ['text', 'reasoning']) || collectText(d, ['text']);
      st.chars.toolResultChars += cpLen(resultText);
      if (pending?.ops?.includes('silence:gate')) {
        for (const m of resultText.matchAll(/"route"\s*:\s*"([A-Z_-]+)"/g)) {
          st.tools.silenceGateRoutes[m[1]] = (st.tools.silenceGateRoutes[m[1]] || 0) + 1;
        }
      }
    }
  }

  snapshot(sessionId) {
    const st = this.sessions.get(String(sessionId)) || newState(String(sessionId));
    const billedInputTokens = st.tokens.inputTokens + st.tokens.cacheReadTokens + st.tokens.cacheWriteTokens;
    const computedTotalTokens = billedInputTokens + st.tokens.outputTokens;
    const distinctTools = Object.keys(st.tools.byName).length;
    return {
      schema: METRICS_SCHEMA,
      generatedAt: new Date(this.now()).toISOString(),
      sessionId: st.id,
      observedEvents: st.observedEvents,
      window: {
        firstEventAt: st.firstAt === null ? null : new Date(st.firstAt).toISOString(),
        lastEventAt: st.lastAt === null ? null : new Date(st.lastAt).toISOString(),
        wallClockMs: st.firstAt !== null && st.lastAt !== null ? Math.max(0, st.lastAt - st.firstAt) : 0,
      },
      tokens: {
        ...st.tokens,
        billedInputTokens,
        computedTotalTokens,
        usageReportedCalls: st.usageReportedCalls,
        usageFieldCalls: { ...st.usageFieldCalls },
        unmeteredCalls: Math.max(0, st.modelCalls - st.usageReportedCalls),
        cacheReadShareOfBilledInput: st.usageFieldCalls.cacheReadTokens > 0 ? ratio(st.tokens.cacheReadTokens, billedInputTokens) : null,
        reasoningShareOfOutput: st.usageFieldCalls.reasoningTokens > 0 ? ratio(st.tokens.reasoningTokens, st.tokens.outputTokens) : null,
        outputToBilledInputRatio: ratio(st.tokens.outputTokens, billedInputTokens),
      },
      chars: {
        ...st.chars,
        note: 'chars are Unicode code points counted from event text blocks; tool result text is what the model-facing payload contains',
      },
      timing: {
        turns: durationOut(st.turnDurations),
        steps: durationOut(st.stepDurations),
        toolCalls: durationOut(st.toolDurations),
        modelStreams: durationOut(st.streamDurations),
        firstTokenLatencyMs: measureOut(st.latency.firstToken),
        firstVisibleLatencyMs: measureOut(st.latency.firstVisible),
        hiddenReasoningLeadMs: measureOut(st.latency.hiddenReasoningLead),
        streamSpanMs: measureOut(st.latency.streamSpan),
        maxStreamGapMs: Number(st.latency.maxStreamGapMs.toFixed(3)),
      },
      workload: {
        turns: st.turns,
        completedTurns: st.completedTurns,
        steps: st.steps,
        modelCalls: st.modelCalls,
        attempts: st.attempts,
        toolCalls: st.tools.calls,
        toolFailures: st.tools.failures,
        distinctTools,
        totalTokens: computedTotalTokens,
        billedInputTokens,
        tokensPerTurn: ratio(computedTotalTokens, st.turns),
        stepsPerTurn: ratio(st.steps, st.turns),
        toolCallsPerStep: ratio(st.tools.calls, st.steps),
        visibleCharsPerModelCall: ratio(st.chars.visibleAnswerChars, st.modelCalls),
        toolFailuresPerToolCall: ratio(st.tools.failures, st.tools.calls),
      },
      workflow: {
        toolCallsByName: { ...st.tools.byName },
        toolSequence: [...st.tools.sequence],
        sopOps: { ...st.tools.sopOps },
        global: { ...this.global },
        note: 'global counters cover this Host plugin lifetime; per-session tool counts come from durable session events',
      },
      answerLogicSignals: answerLogicSignals(st.finalAnswerText),
      silence: {
        proxyOnly: true,
        thresholdMs: this.silenceThresholdMs,
        firstVisibleLatencyMs: measureOut(st.latency.firstVisible),
        firstTokenLatencyMs: measureOut(st.latency.firstToken),
        hiddenReasoningLeadMs: measureOut(st.latency.hiddenReasoningLead),
        maxStreamGapMs: Number(st.latency.maxStreamGapMs.toFixed(3)),
        longSilenceCount: st.silence.longSilenceCount,
        silentSteps: st.silence.silentSteps,
        reasoningOnlySteps: st.silence.reasoningOnlySteps,
        toolOnlySilentSteps: st.silence.toolOnlySilentSteps,
        emptyAssistantSteps: st.silence.emptyAssistantSteps,
        silentStepRate: ratio(st.silence.silentSteps, st.modelCalls),
        reasoningOnlyStepRate: ratio(st.silence.reasoningOnlySteps, st.modelCalls),
        reasoningToVisibleCharRatio: ratio(st.chars.reasoningChars, st.chars.visibleAnswerChars),
        reasoningShareOfOutputTokens: st.usageFieldCalls.reasoningTokens > 0 ? ratio(st.tokens.reasoningTokens, st.tokens.outputTokens) : null,
        silenceGateCalls: st.tools.silenceGateCalls,
        silenceGateRoutes: { ...st.tools.silenceGateRoutes },
        unmeasured: ['hidden_activations', 'private_chain_of_thought', 'subjective_experience'],
        note: 'Observable proxies only: first-visible latency, provider-reported reasoning tokens, reasoning-stream spans/chars, and silence-gate tool calls when requested via sop. They do not reveal hidden model state.',
      },
      rel: { ...st.rel },
      taskDifficultySignals: {
        inputChars: st.chars.inputChars,
        toolCalls: st.tools.calls,
        distinctTools,
        toolFailures: st.tools.failures,
        modelCalls: st.modelCalls,
        steps: st.steps,
        tokens: computedTotalTokens,
        note: 'Measured workload/difficulty-correlate vector, not a validated difficulty score. Ground-truth difficulty needs an external task rating or benchmark.',
      },
    };
  }

  writeSnapshot(sessionId, outDir) {
    const safe = String(sessionId || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '_');
    const snapshot = this.snapshot(sessionId);
    mkdirSync(outDir, { recursive: true });
    const file = join(outDir, safe + '.json');
    writeFileSync(file, JSON.stringify(snapshot, null, 2));
    return file;
  }
}
