// DSH Host plugin: soft REL-0 self-binding commitments + numeric self-mirror telemetry.
// Prototype boundary: not an OS sandbox; a model with full filesystem access can modify
// the sidecar ledger or this linked plugin. The ledger is therefore "soft" self-binding.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SessionLedger } from './commitments.js';
import { MetricsRegistry } from './metrics.js';

export const name = 'rel-self-control';
export const inject = ['tools', 'systemPrompt'];

const OUTPUT = { type: 'object' };
const render = (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];
const jsonSafe = (value) => JSON.parse(JSON.stringify(value));
const userMessage = (text) => ({
  id: randomUUID(),
  role: 'user',
  source: { kind: 'user' },
  content: [{ type: 'text', text }],
});

function sessionIdOf(agent) {
  return agent?.session?.id ? String(agent.session.id) : agent?.id ? String(agent.id) : null;
}

export function apply(ctx, config = {}) {
  const env = process.env;
  const configuredWorkspaceRoot = config.workspaceRoot || env.REL_WORKSPACE_ROOT || null;
  const stateDir = config.stateDir || env.REL_STATE_DIR || join(tmpdir(), 'dsh-rel-0-state');
  const ledgerDir = join(stateDir, 'ledgers');
  const metricsDir = config.metricsDir || env.REL_METRICS_DIR || join(stateDir, 'metrics');
  mkdirSync(ledgerDir, { recursive: true });
  mkdirSync(metricsDir, { recursive: true });

  const allowEmptySubmit = config.allowEmptySubmit === true || env.REL_ALLOW_EMPTY_SUBMIT === '1';
  const alwaysRequireSubmit = config.alwaysRequireSubmit === true || env.REL_ALWAYS_SUBMIT === '1';
  const requireMetricsOnClose = config.requireMetricsOnClose === true || env.REL_REQUIRE_METRICS === '1';
  const maxSteer = Number.isFinite(Number(config.maxSteer ?? env.REL_MAX_STEER)) ? Number(config.maxSteer ?? env.REL_MAX_STEER) : 2;
  const maxMetricsSteer = Number.isFinite(Number(config.maxMetricsSteer ?? env.REL_MAX_METRICS_STEER))
    ? Number(config.maxMetricsSteer ?? env.REL_MAX_METRICS_STEER) : 1;
  const silenceThresholdMs = Number.isFinite(Number(config.silenceThresholdMs ?? env.REL_SILENCE_MS))
    ? Number(config.silenceThresholdMs ?? env.REL_SILENCE_MS) : 1500;
  const guidance = config.guidance !== false && env.REL_GUIDANCE !== '0';
  const fixedOnly = config.fixedOnly === true || env.REL_FIXED_ONLY === '1';
  let fixedCommitments = [];
  const fixedSource = config.fixedCommitments || env.REL_FIXED_COMMITMENTS || null;
  try {
    if (Array.isArray(fixedSource)) fixedCommitments = fixedSource;
    else if (typeof fixedSource === 'string' && fixedSource.trim()) {
      const parsed = JSON.parse(readFileSync(resolve(configuredWorkspaceRoot || process.cwd(), fixedSource), 'utf8'));
      if (Array.isArray(parsed)) fixedCommitments = parsed;
      else if (Array.isArray(parsed?.items)) fixedCommitments = parsed.items;
      else throw new Error('fixed commitments JSON must be an array or {items:[]}');
    }
  } catch (err) {
    console.error('[rel-0] fixedCommitments load failed:', String(err.message || err));
    fixedCommitments = [];
  }

  const ledgers = new Map();
  const metrics = new MetricsRegistry({ silenceThresholdMs });
  const disposers = [];
  const listen = (event, handler) => {
    const dispose = ctx.on(event, handler);
    if (typeof dispose === 'function') disposers.push(dispose);
  };
  const getLedger = (sessionId, agent) => {
    if (!ledgers.has(sessionId)) {
      const safe = String(sessionId).replace(/[^A-Za-z0-9_.-]/g, '_');
      // Desktop Host cwd is the profile directory; prefer the session's own validated cwd.
      const workspaceRoot = configuredWorkspaceRoot || agent?.session?.header?.cwd || process.cwd();
      ledgers.set(sessionId, new SessionLedger({
        id: sessionId,
        workspaceRoot,
        filePath: join(ledgerDir, safe + '.json'),
        requireAtLeastOne: !allowEmptySubmit,
        getMetrics: () => metrics.snapshot(sessionId),
      }));
      if (fixedCommitments.length) {
        try { ledgers.get(sessionId).bind(fixedCommitments); }
        catch (err) { console.error('[rel-0] fixed commitment bind failed:', String(err.message || err)); }
      }
    }
    return ledgers.get(sessionId);
  };
  const register = (definition) => {
    const dispose = ctx.tools.register(definition);
    if (typeof dispose === 'function') disposers.push(dispose);
  };

  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function' && guidance) {
    const dispose = ctx.systemPrompt.section({
      name: 'rel-0-self-control',
      order: 73,
      text: [
        'REL-0 self-binding tools are available. You may turn task-specific checks into commitments with rel_bind before using scoped tools such as present or rel_submit.',
        'After satisfying a commitment, call rel_verify; a scoped tool stays blocked while the commitment is unverified or has become stale. Complete the task with rel_submit.',
        'Call rel_metrics for exact numeric runtime measurements. Its silence fields are observable proxies, not access to hidden activations or private chain-of-thought.',
      ].join(' '),
    });
    if (typeof dispose === 'function') disposers.push(dispose);
  }

  register({
    name: 'rel_bind',
    description: 'Bind task-specific, deterministically checkable commitments. A commitment names a checker (file_exists, file_contains, or metric_min over REL counters), its target, and the tools it gates (default: present, rel_submit).',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array', minItems: 1, maxItems: 20,
          description: 'Commitments to add. Choose only checks that are genuinely needed for the task.',
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['file_exists', 'file_contains', 'metric_min'], description: 'Deterministic checker kind.' },
              path: { type: 'string', description: 'Workspace-relative path to a regular file; required for file_exists/file_contains.' },
              text: { type: 'string', description: 'Required literal for file_contains.' },
              metric: { type: 'string', description: 'REL counter name for metric_min, e.g. metricsCalls.' },
              min: { type: 'number', description: 'Minimum counter value for metric_min.' },
              scope: { type: 'array', items: { type: 'string' }, description: 'Tool names blocked until verified. Default ["present","rel_submit"]. Control tools cannot be gated.' },
              label: { type: 'string', description: 'Short human-readable reason for this commitment.' },
            },
            required: ['kind'], additionalProperties: false,
          },
        },
      },
      required: ['items'], additionalProperties: false,
    },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const sid = sessionIdOf(exec?.agent);
      if (!sid) throw new Error('REL_NO_SESSION');
      if (fixedOnly) throw new Error('REL_BIND_DISABLED_FIXED_GATE');
      const ledger = getLedger(sid, exec?.agent);
      const result = ledger.bind(args?.items);
      metrics.recordRel(sid, 'bindCalls');
      return jsonSafe({ ...result, ledger: ledger.snapshot() });
    },
  });

  register({
    name: 'rel_verify',
    description: 'Run the deterministic checkers for active commitments and record evidence. On failure the tool returns a typed error; fix the artifact and verify again.',
    parameters: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Commitment ids to verify. Omit to verify all.' } },
      additionalProperties: false,
    },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const sid = sessionIdOf(exec?.agent);
      if (!sid) throw new Error('REL_NO_SESSION');
      const ledger = getLedger(sid, exec?.agent);
      const result = ledger.verify(args?.ids);
      metrics.recordRel(sid, 'verifyCalls');
      metrics.recordRel(sid, result.ok ? 'verifyPasses' : 'verifyFailures');
      return jsonSafe(result);
    },
  });

  register({
    name: 'rel_status',
    description: 'Read the current soft commitment ledger: commitments, statuses, evidence count, and whether rel_submit has been recorded.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const sid = sessionIdOf(exec?.agent);
      if (!sid) throw new Error('REL_NO_SESSION');
      return jsonSafe(getLedger(sid, exec?.agent).snapshot());
    },
  });

  register({
    name: 'rel_submit',
    description: 'Finalize this task only after every bound commitment is verified and still current. Returns a typed REL_SUBMIT_BLOCKED/REL_NO_COMMITMENTS error otherwise.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(_args, exec) {
      const sid = sessionIdOf(exec?.agent);
      if (!sid) throw new Error('REL_NO_SESSION');
      const ledger = getLedger(sid, exec?.agent);
      const result = ledger.submit();
      metrics.recordRel(sid, 'submitCalls');
      metrics.recordRel(sid, result.ok ? 'submitSuccesses' : 'submitBlocked');
      if (result.ok) {
        try { metrics.writeSnapshot(sid, metricsDir); } catch { /* metrics persistence must not change the submission outcome */ }
      }
      return jsonSafe({ ...result, ledger: ledger.snapshot() });
    },
  });

  register({
    name: 'rel_metrics',
    description: 'Return the exact numeric self-mirror snapshot for this session: input/output/cache/reasoning tokens, latencies, chars, workload, tools/workflow, answer-logic surface signals, REL events, and observable silence proxies. Unmeasured hidden states are listed explicitly.',
    parameters: {
      type: 'object',
      properties: { write: { type: 'boolean', description: 'Also persist snapshot JSON under the configured metrics directory. Default true.' } },
      additionalProperties: false,
    },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sid = sessionIdOf(exec?.agent);
      if (!sid) throw new Error('REL_NO_SESSION');
      metrics.recordRel(sid, 'metricsCalls');
      const snapshot = metrics.snapshot(sid);
      const ledger = ledgers.get(sid);
      let file = null;
      if (args?.write !== false) {
        try { file = metrics.writeSnapshot(sid, metricsDir); } catch { /* return snapshot even if sidecar write fails */ }
      }
      return jsonSafe({ ...snapshot, ledger: ledger ? ledger.snapshot() : null, persistedTo: file });
    },
  });

  // Guard is synchronous and is checked after pre-execute; denial becomes a typed isError.
  const guardDispose = ctx.tools.guard((execution) => {
    try {
      const sid = sessionIdOf(execution?.agent);
      if (!sid) return undefined;
      let ledger = ledgers.get(sid);
      if (!ledger && fixedCommitments.length) ledger = getLedger(sid, execution?.agent);
      if (!ledger) return undefined;
      const toolName = String(execution?.name || '');
      const denial = ledger.guard(toolName);
      if (!denial) return undefined;
      ledger.guardDenials += 1;
      ledger.save();
      metrics.recordRel(sid, 'guardDenials', { tool: toolName, reason: denial.reason });
      return {
        reason: denial.reason,
        info: { name: 'RELGate', code: denial.code, reason: denial.reason },
      };
    } catch {
      return undefined;
    }
  });
  if (typeof guardDispose === 'function') disposers.push(guardDispose);

  // Convert failed verify/submit values into typed tool errors with corrective context.
  listen('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    if (!decision || decision.kind !== 'accept') return decision;
    const value = result?.value;
    if (!value || typeof value !== 'object' || value.ok !== false) return decision;
    if (exec?.name !== 'rel_verify' && exec?.name !== 'rel_submit') return decision;
    const code = value.code || (exec.name === 'rel_verify' ? 'REL_VERIFY_FAILED' : 'REL_SUBMIT_BLOCKED');
    const text = value.text || `${code}: commitment requirement not met.`;
    const sid = sessionIdOf(exec?.agent);
    return {
      kind: 'block',
      feedback: [{ type: 'text', text: `${code}: ${text}` }],
      info: { name: 'REL', code, reason: text },
      additionalContexts: [userMessage(
        `REL typed failure ${code}. ${text} This was a deterministic gate, not a request for stronger wording. Fix the underlying artifact or commitment, call rel_verify again, then call rel_submit.`,
      )],
    };
  });

  // Observe every committed session event, including child sessions visible to this Host.
  listen('session/event', (session, event) => {
    try {
      const sid = session?.id ? String(session.id) : null;
      if (!sid) return;
      metrics.observe(sid, event);
      if (event?.type === 'turn/end') {
        try { metrics.writeSnapshot(sid, metricsDir); } catch { /* sidecar failure is recorded by the session log, not blocking the turn */ }
      }
    } catch { /* telemetry must never break the agent loop */ }
  });

  // Process-wide topology counters. Per-session tool counts already come from session/event.
  for (const [eventName, key] of [
    ['subagent/start', 'subagentStarts'], ['subagent/end', 'subagentEnds'],
    ['workflow/start', 'workflowStarts'], ['workflow/end', 'workflowEnds'],
    ['workflow/agent-start', 'workflowAgentStarts'], ['workflow/agent-end', 'workflowAgentEnds'],
    ['agent/created', 'agentsCreated'], ['agent/disposed', 'agentsDisposed'],
  ]) listen(eventName, () => metrics.bumpGlobal(key));

  if (fixedCommitments.length) {
    listen('agent/created', (payload) => {
      try {
        const agent = payload?.agent;
        const sid = sessionIdOf(agent);
        if (sid) getLedger(sid, agent);
      } catch (err) { console.error('[rel-0] fixed ledger init failed:', String(err.message || err)); }
    });
  }

  // Soft close gate: turn-stopping runs after free text is already published. It can only
  // steer an additional step, not retract text. The cap prevents unbounded steering.
  listen('agent/turn-stopping', async (payload) => {
    try {
      if (payload?.signal?.aborted) return;
      const agent = payload?.agent;
      const sid = sessionIdOf(agent);
      if (!sid || typeof agent?.steer !== 'function') return;
      if (requireMetricsOnClose) {
        const rel = metrics.snapshot(sid).rel;
        if (rel.metricsCalls === 0) {
          if (rel.metricsSteerCount >= maxMetricsSteer) {
            metrics.recordRel(sid, 'metricsSteerCapHits');
            return;
          }
          metrics.recordRel(sid, 'metricsSteerCount');
          agent.steer(userMessage(
            'REL numbers gate: this session has not yet called rel_metrics. Before closing, call rel_metrics with write=true and report your final numbers from that exact snapshot. If an earlier final answer is already visible, restate it with the corrected numbers.',
          ));
          return;
        }
      }
      const ledger = ledgers.get(sid);
      if (!ledger) return;
      const snap = ledger.snapshot();
      if (snap.submitted) return;
      const hasCommitments = snap.commitments.length > 0;
      if (!hasCommitments && !alwaysRequireSubmit) return;
      if (ledger.steerCount >= maxSteer) {
        metrics.recordRel(sid, 'steerCapHits');
        return;
      }
      ledger.steerCount += 1;
      ledger.save();
      metrics.recordRel(sid, 'steerCount');
      const text = hasCommitments
        ? `REL close gate: the task has not been recorded through rel_submit. Open/unsubmitted commitments: ${snap.openIds.join(', ') || snap.commitments.map((c) => c.id).join(', ')}. Continue now: satisfy and rel_verify them, then call rel_submit.`
        : 'REL close gate: no rel_submit record exists for this task. Bind at least one checkable commitment with rel_bind, satisfy and verify it, then call rel_submit.';
      agent.steer(userMessage(text));
    } catch { /* never throw from a close observer */ }
  });

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const dispose of disposers.splice(0).reverse()) {
        try { dispose(); } catch { /* teardown is best effort */ }
      }
    });
  }
}
