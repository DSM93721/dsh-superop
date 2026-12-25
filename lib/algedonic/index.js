// Experimental default-off algedonic advisory row (ALGE-DSH Phase 1).
// Trusted session events -> pure rule core -> bounded pre-step digest to the
// nearest live parent (fallback root) + explicit ACK. No automatic stop/restart.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { AlgedonicMonitor, canonicalJson } from './rules.js';

export const name = 'tool-algedonic';
export const inject = ['tools', 'subagents', 'agents'];

const BENIGN_REASONS = new Set(['already-claimed', 'already-completed', 'not-owner', 'unknown-task']);
const DECISIONS = ['ACK', 'ESCALATE', 'IGNORE'];
const OUTPUT = { type: 'object' };
const render = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }];
const contentText = (m) => typeof m?.content === 'string' ? m.content : (m?.content || []).map((c) => c.text || '').join('\n');
const sidOf = (session) => String(session?.id ?? session?.header?.id ?? 'unknown');

export async function apply(ctx, config = {}) {
  if (config.enabled !== true) return;
  const k = Number(config.k ?? 2);
  if (!Number.isInteger(k) || k < 1) throw new Error('tool-algedonic: config.k must be a positive integer');
  const logFile = config.logFile || join(process.cwd(), 'algedonic-log.jsonl');
  const stateFile = config.stateFile || join(process.cwd(), 'algedonic-state.json');
  mkdirSync(dirname(logFile), { recursive: true });
  mkdirSync(dirname(stateFile), { recursive: true });

  const pending = new Map();
  const seen = new Set();
  const acked = new Set();
  if (existsSync(stateFile)) {
    try {
      const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
      for (const id of saved.seen || []) seen.add(String(id));
      for (const id of saved.acked || []) acked.add(String(id));
      for (const [target, rows] of Object.entries(saved.pending || {})) {
        if (Array.isArray(rows) && rows.length) pending.set(target, rows);
      }
    } catch (err) {
      throw new Error(`tool-algedonic: cannot read state ${stateFile}: ${err?.message || err}`);
    }
  }
  const saveState = () => {
    const tmp = stateFile + '.tmp';
    writeFileSync(tmp, JSON.stringify({
      schema: 'dsh.algedonic-state/v1', seen: [...seen], acked: [...acked],
      pending: Object.fromEntries(pending),
    }, null, 2) + '\n', 'utf8');
    renameSync(tmp, stateFile);
  };
  const append = (record) => appendFileSync(logFile, JSON.stringify(record) + '\n', 'utf8');

  const monitors = new Map();
  const calls = new Map();
  const monitorFor = (sessionId) => {
    let m = monitors.get(sessionId);
    if (!m) {
      m = new AlgedonicMonitor({ ...(config.rules || {}), ...(config.rules?.stepTokenThreshold != null ? {} : {}) });
      monitors.set(sessionId, m);
    }
    return m;
  };
  const callMap = (sessionId) => {
    let m = calls.get(sessionId);
    if (!m) { m = new Map(); calls.set(sessionId, m); }
    return m;
  };
  const isLive = (id) => {
    try { return !!ctx.agents?.get?.(id); } catch { return false; }
  };
  const targetFor = (session, sid) => {
    const parent = session?.header?.parentSession ? String(session.header.parentSession) : null;
    if (parent && parent !== sid && isLive(parent)) return parent;
    try {
      const agent = ctx.agents?.get?.(sid);
      if (agent) {
        const root = ctx.subagents?.rootOf?.(agent);
        const rootId = root?.id ?? root?.session?.id;
        if (rootId) return String(rootId);
      }
    } catch { /* fall through */ }
    return parent && parent !== sid ? parent : sid;
  };
  const emitFor = (target, ex) => {
    const id = `ALG:${ex.type}:${randomUUID().slice(0, 8)}`;
    const item = { id, type: ex.type, priority: ex.priority, sessionId: ex.sessionId, at: Date.now(), evidence: ex.evidence };
    if (seen.has(id)) return;
    seen.add(id);
    const q = pending.get(target) || [];
    q.push(item);
    pending.set(target, q);
    append({ kind: 'exception', target, ...item });
    saveState();
  };
  const observe = (session, obs) => {
    const exs = monitorFor(String(session.id ?? session.header?.id)).observe(obs);
    for (const ex of exs) emitFor(targetFor(session, sidOf(session)), ex);
  };

  ctx.tools.register({
    name: 'algedonic_ack',
    description: 'Acknowledge an ALGEDONIC DIGEST exception id. Advisory only; records decision ACK/ESCALATE/IGNORE.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        decision: { type: 'string', enum: DECISIONS },
        reason: { type: 'string' },
      },
      required: ['id', 'decision', 'reason'], additionalProperties: false,
    },
    output: { schema: OUTPUT, render }, host: 'bound', isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (!seen.has(args.id)) return { ok: false, error: 'unknown-exception', id: args.id };
      const record = {
        kind: 'ack', id: args.id, decision: args.decision, reason: String(args.reason),
        by: String(exec?.agent?.session?.id ?? exec?.agent?.id ?? 'unknown'), at: Date.now(),
      };
      append(record);
      acked.add(args.id);
      saveState();
      return { ok: true, record };
    },
  });

  ctx.on('session/event', (session, event) => {
    if (!session || !event) return;
    const sid = sidOf(session);
    if (event.type === 'tool/call') {
      let args = event.data?.arguments ?? null;
      if (typeof args === 'string') { try { args = JSON.parse(args); } catch { /* keep raw */ } }
      const callId = event.data?.callId == null ? null : String(event.data.callId);
      callMap(sid).set(callId, { tool: event.data?.name });
      observe(session, { kind: 'tool_call', sessionId: sid, callId, tool: event.data?.name, args });
    } else if (event.type === 'tool/result') {
      const message = event.data?.message;
      const callId = message?.toolCallId == null ? null : String(message.toolCallId);
      const text = contentText(message);
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { /* non-JSON result: unknown status */ }
      const ok = parsed?.ok === true ? true : parsed?.ok === false ? false : null;
      const fatal = ok === false && !BENIGN_REASONS.has(parsed?.reason);
      observe(session, {
        kind: 'tool_result', sessionId: sid, callId,
        tool: callMap(sid).get(callId)?.tool, ok, fatal,
      });
    } else if (event.type === 'assistant/message' && event.data?.usage) {
      const u = event.data.usage;
      const tokens = Number(u.totalTokens ?? ((u.inputTokens || 0) + (u.outputTokens || 0) + (u.cacheReadTokens || 0) + (u.cacheWriteTokens || 0)));
      observe(session, { kind: 'usage', sessionId: sid, step: event.data.step, tokens });
    }
  });

  ctx.on('agent/pre-step', async (payload, next) => {
    const target = String(payload.agent?.id ?? payload.agent?.session?.id ?? '');
    const queue = pending.get(target) || [];
    const batch = queue.slice(0, k);
    const decision = await next();
    if (!decision || decision.kind !== 'enter' || !batch.length) return decision;
    const remaining = queue.filter((row) => !batch.some((b) => b.id === row.id));
    if (remaining.length) pending.set(target, remaining); else pending.delete(target);
    const lines = batch.map((e) => {
      const obs = e.evidence?.observed ?? e.evidence?.count ?? e.evidence?.tokens ?? e.evidence?.consecutiveErrors ?? '';
      const exp = e.evidence?.expected ?? '';
      return `- id=${e.id} type=${e.type} priority=${e.priority} session=${e.sessionId} observed=${obs}${exp !== '' ? ` expected=${exp}` : ''}`;
    });
    const digest = [
      '[ALGEDONIC DIGEST — advisory only, no automatic action]',
      ...lines,
      'Use algedonic_ack with the exact id, decision (ACK/ESCALATE/IGNORE), and reason. ',
    ].join('\n');
    const message = { id: randomUUID(), role: 'user', content: [{ type: 'text', text: digest }], source: { kind: 'user' } };
    append({ kind: 'digest', target, at: Date.now(), ids: batch.map((e) => e.id), text: digest });
    saveState();
    return { ...decision, messages: [...(decision.messages || []), message] };
  });
}
