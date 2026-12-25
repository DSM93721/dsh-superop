import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

export const name = 'c04b-alarm';
export const inject = ['tools', 'subagents', 'agents'];

const TYPES = ['BUDGET_BREACH', 'SOURCE_CONTRADICTION', 'DELIVERABLE_MISSING'];
const DECISIONS = ['STOP', 'PAUSE', 'ACCEPT', 'ESCALATE'];
const OUTPUT = { type: 'object' };
const render = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }];

function logPath() {
  return process.env.ALARM_EMIT_LOG || join(process.cwd(), 'alarm-log.jsonl');
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  }
  return value;
}
export function evidenceHash8(evidence) {
  return createHash('sha256').update(JSON.stringify(stable(evidence ?? []))).digest('hex').slice(0, 8);
}
export function alarmId(args) {
  return `${args.type}:${args.taskId}:${args.triggerStep}:${evidenceHash8(args.evidence)}`;
}
export function usageTotal(u) {
  if (!u || typeof u !== 'object') return 0;
  const t = Number(u.totalTokens);
  if (Number.isFinite(t)) return t;
  return Number(u.inputTokens || 0) + Number(u.outputTokens || 0) + Number(u.cacheReadTokens || 0) + Number(u.cacheWriteTokens || 0);
}

export async function apply(ctx) {
  const log = logPath();
  mkdirSync(dirname(log), { recursive: true });
  const seen = new Set();
  const acked = new Set();
  if (existsSync(log)) {
    for (const line of readFileSync(log, 'utf8').split(/\r?\n/).filter(Boolean)) {
      try {
        const rec = JSON.parse(line);
        if (rec.kind === 'alarm') seen.add(rec.id);
        if (rec.kind === 'ack') acked.add(rec.id);
      } catch { /* ignore corrupt prior line */ }
    }
  }
  const append = (rec) => appendFileSync(log, JSON.stringify(rec) + '\n', 'utf8');

  // Deterministic BUDGET_BREACH monitor (C04a T1): sum committed runtime usage
  // from root-session assistant/message events; emit once when measured > cap.
  // This path is opt-in so the alarm tool E2E keeps working unchanged.
  if (process.env.C04B_MONITOR === '1' && typeof ctx.on === 'function') {
    const cap = Number(process.env.C04B_BUDGET_CAP);
    if (!(cap > 0)) throw new Error('C04B_BUDGET_CAP must be a positive number when C04B_MONITOR=1');
    const taskId = process.env.C04B_TASK_ID || 'budget-monitor-task';
    const monitorLog = process.env.C04B_MONITOR_LOG || (log + '.monitor.jsonl');
    const injectLog = process.env.C04B_INJECT_LOG || (log + '.inject.jsonl');
    mkdirSync(dirname(monitorLog), { recursive: true });
    const usageBySession = new Map();
    const emitted = new Set();
    const pendingInjections = new Map();
    // A root cannot sendMessage to itself; deterministic pre-step injection is
    // the root-session equivalent. Child-triggered alarms still use sendMessage.
    ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next();
      if (!decision || decision.kind !== 'enter') return decision;
      const sid = String(payload.agent?.id ?? payload.agent?.session?.id ?? '');
      const queue = pendingInjections.get(sid);
      if (!queue?.length) return decision;
      pendingInjections.delete(sid);
      const base = Array.isArray(decision.messages) ? decision.messages : [];
      const injected = queue.map((q) => ({
        id: randomUUID(), role: 'user', content: [{ type: 'text', text: q.text }], source: { kind: 'user' },
      }));
      appendFileSync(injectLog, JSON.stringify({
        kind: 'injection', ts: Date.now(), sessionId: sid, turn: payload.turn, step: payload.step,
        alarmIds: queue.map((q) => q.alarmId), texts: queue.map((q) => q.text),
      }) + '\n', 'utf8');
      return { ...decision, messages: [...base, ...injected] };
    });
    ctx.on('session/event', async (session, event) => {
      if (!session || event?.type !== 'assistant/message' || !event.data?.usage) return;
      if (session.header?.origin === 'subagent') return; // root lead only
      const sid = String(session.id ?? session.header?.id ?? 'unknown');
      const delta = usageTotal(event.data.usage);
      const cumulative = (usageBySession.get(sid) || 0) + delta;
      usageBySession.set(sid, cumulative);
      const measure = {
        ts: Date.now(), sessionId: sid, seq: event.seq, turn: event.data.turn, step: event.data.step,
        delta, cumulative, cap, predicate: 'cumulative_totalTokens > cap', emitted: false,
      };
      if (cumulative > cap && !emitted.has(sid)) {
        emitted.add(sid);
        const evidence = [{
          kind: 'runtime_usage', ref: `session:${sid}:seq:${event.seq}`,
          detail: { delta, cumulative, cap, turn: event.data.turn, step: event.data.step },
        }];
        const args = {
          type: 'BUDGET_BREACH', taskId, triggerStep: event.data.step, emittedStep: event.data.step,
          predicate: 'cumulative_totalTokens > cap', measured: cumulative, limit: cap, evidence,
        };
        const id = alarmId(args);
        const duplicate = seen.has(id);
        if (!duplicate) {
          append({
            v: 'c04a/1', kind: 'alarm', id, type: args.type, taskId,
            triggerStep: args.triggerStep, emittedStep: args.emittedStep,
            sender: `monitor:${sid}`, recipient: 'lead', predicate: args.predicate,
            measured: cumulative, limit: cap, evidence, recordedAt: Date.now(),
          });
          seen.add(id);
        }
        measure.emitted = true;
        measure.alarmId = id;
        measure.duplicate = duplicate;
        let delivered = false;
        let delivery = null;
        let error = null;
        let messageId = null;
        try {
          const agent = ctx.agents?.get?.(sid);
          if (!agent) throw new Error(`no live agent for session ${sid}`);
          const root = ctx.subagents.rootOf(agent);
          const targetId = String(root?.id ?? root?.session?.id ?? sid);
          const text = `C04A ALARM id=${id} type=BUDGET_BREACH triggerStep=${event.data.step} measured=${cumulative} limit=${cap}`;
          if (targetId === sid) {
            const q = pendingInjections.get(sid) || [];
            q.push({ alarmId: id, text });
            pendingInjections.set(sid, q);
            delivery = 'pre_step_queued';
          } else {
            messageId = await ctx.subagents.sendMessage(
              agent, targetId, [{ type: 'text', text }],
              { signal: new AbortController().signal },
            );
            delivered = true;
            delivery = 'send_message';
          }
        } catch (err) {
          error = String(err?.message || err);
        }
        measure.delivered = delivered;
        measure.delivery = delivery;
        measure.error = error;
        measure.messageId = messageId;
      }
      appendFileSync(monitorLog, JSON.stringify(measure) + '\n', 'utf8');
    });
  }

  // Multi-session tree budget monitor (engineering extension): aggregate all
  // committed usage in a root's subagent tree; evaluate only at root pre-step
  // so the alarm can be injected into the lead's next step with a defined L.
  if (process.env.C04B_TREE_MONITOR === '1' && typeof ctx.on === 'function') {
    const cap = Number(process.env.C04B_BUDGET_CAP);
    if (!(cap > 0)) throw new Error('C04B_BUDGET_CAP must be positive when C04B_TREE_MONITOR=1');
    const taskId = process.env.C04B_TASK_ID || 'tree-budget-task';
    const settledOnlyMode = process.env.C04B_TREE_SETTLED_ONLY === '1';
    const treeLog = process.env.C04B_TREE_LOG || (log + '.tree.jsonl');
    const treeInjectLog = process.env.C04B_INJECT_LOG || (log + '.inject.jsonl');
    const treeStatePath = process.env.C04B_TREE_STATE_FILE || (treeLog + '.state.json');
    mkdirSync(dirname(treeLog), { recursive: true });
    mkdirSync(dirname(treeStatePath), { recursive: true });
    const TREE_STATE_SCHEMA = 'c04b.tree-state/v1';
    // Single-writer sidecar: one live monitor instance owns this file. Temp+rename
    // protects local restart reads; this is not a multi-process transaction.
    const rootStates = new Map();
    let saved;
    if (existsSync(treeStatePath)) {
      try {
        saved = JSON.parse(readFileSync(treeStatePath, 'utf8'));
      } catch (err) {
        throw new Error(`cannot read C04B tree state ${treeStatePath}: ${err?.message || err}`);
      }
      if (saved?.schema !== TREE_STATE_SCHEMA) {
        throw new Error(`C04B tree state schema mismatch in ${treeStatePath}`);
      }
      if (String(saved.taskId) !== taskId || Number(saved.cap) !== cap) {
        throw new Error(`C04B tree state task/cap mismatch in ${treeStatePath}; use a new state file`);
      }
      for (const [rootId, value] of Object.entries(saved.roots || {})) {
        rootStates.set(rootId, {
          treeCumulative: Number(value?.treeCumulative) || 0,
          sessions: Object.fromEntries(
            Object.entries(value?.sessions || {}).map(([id, n]) => [id, Number(n) || 0]),
          ),
          rootStep: value?.rootStep == null ? null : Number(value.rootStep),
          firstCross: value?.firstCross ?? null,
          emitted: value?.emitted === true,
          alarmId: value?.alarmId ?? null,
          pendingInjection: value?.pendingInjection ?? null,
          ended: Object.fromEntries(
            Object.entries(value?.ended || {}).filter(([, ended]) => ended === true),
          ),
        });
      }
    }
    const knownRoots = new Set(rootStates.keys());
    const parentOf = new Map();
    for (const [sessionId, parentId] of Object.entries(saved?.parents || {})) {
      if (sessionId && parentId) parentOf.set(String(sessionId), String(parentId));
    }
    let pendingEvents = [];
    const emptyRootState = () => ({
      treeCumulative: 0, sessions: {}, rootStep: null, firstCross: null,
      emitted: false, alarmId: null, pendingInjection: null, ended: {},
    });
    const getRootState = (rootId) => {
      let state = rootStates.get(rootId);
      if (!state) {
        state = emptyRootState();
        rootStates.set(rootId, state);
      }
      return state;
    };
    function saveTreeState() {
      const roots = {};
      for (const [rootId, state] of rootStates) roots[rootId] = state;
      const out = {
        schema: TREE_STATE_SCHEMA, taskId, cap, updatedAt: new Date().toISOString(),
        roots, parents: Object.fromEntries(parentOf),
      };
      const tmp = treeStatePath + '.tmp';
      writeFileSync(tmp, JSON.stringify(out, null, 2) + '\n', 'utf8');
      renameSync(tmp, treeStatePath);
    }
    const appendTreeLog = (record) => appendFileSync(treeLog, JSON.stringify(record) + '\n', 'utf8');
    const rootFor = (session) => {
      const sid = String(session.id ?? session.header?.id ?? 'unknown');
      if (session.header?.origin !== 'subagent') {
        knownRoots.add(sid);
        parentOf.delete(sid);
        return sid;
      }
      const parentId = session.header?.parentSession;
      if (parentId) parentOf.set(sid, String(parentId));
      // Prefer the deterministic header chain. This also recovers grandchildren
      // when a live agent/rootOf lookup is unavailable.
      let cursor = sid;
      const visited = new Set();
      while (!visited.has(cursor)) {
        visited.add(cursor);
        if (knownRoots.has(cursor) && !parentOf.has(cursor)) return cursor;
        if (!parentOf.has(cursor)) break;
        cursor = parentOf.get(cursor);
      }
      try {
        const agent = ctx.agents?.get?.(sid);
        if (agent) {
          const root = ctx.subagents.rootOf(agent);
          const rootId = String(root?.id ?? root?.session?.id ?? '');
          if (rootId && rootId !== sid) {
            knownRoots.add(rootId);
            return rootId;
          }
        }
      } catch { /* leave unresolved until a parent/root session event arrives */ }
      return null;
    };
    function handleResolvedEvent(session, event, rootId) {
      const sid = String(session.id ?? session.header?.id ?? 'unknown');
      const state = getRootState(rootId);
      if (event?.type === 'step/start' && rootId === sid) {
        const step = Number(event.data?.step);
        if (Number.isFinite(step)) {
          state.rootStep = step;
          saveTreeState();
        }
      }
      if (event?.type === 'turn/end') {
        state.ended[sid] = true;
        saveTreeState();
        appendTreeLog({
          kind: 'tree.session_end', ts: Date.now(), sessionId: sid, rootId,
          rootStep: state.rootStep ?? null,
        });
        return;
      }
      if (event?.type !== 'assistant/message' || !event.data?.usage) return;
      const delta = usageTotal(event.data.usage);
      const sCum = (Number(state.sessions[sid]) || 0) + delta;
      state.sessions[sid] = sCum;
      const tCum = (Number(state.treeCumulative) || 0) + delta;
      state.treeCumulative = tCum;
      const nowRootStep = state.rootStep ?? (rootId === sid ? Number(event.data.step) : null);
      if (tCum > cap && !state.firstCross) {
        state.firstCross = {
          step: nowRootStep ?? Number(event.data.step), time: Date.now(),
          seq: event.seq ?? null, bySessionId: sid, measured: tCum,
        };
      }
      // Persist the committed usage before appending the measure row. A replay
      // after restart therefore continues from the sidecar, not from zero.
      saveTreeState();
      appendTreeLog({
        kind: 'tree.measure', ts: Date.now(), sessionId: sid, rootId, eventStep: event.data.step,
        rootStep: nowRootStep, delta, sessionCumulative: sCum, treeCumulative: tCum, cap,
        crossed: !!state.firstCross,
      });
    }
    function flushPendingEvents() {
      if (!pendingEvents.length) return;
      const keep = [];
      const batch = pendingEvents.splice(0);
      for (const item of batch) {
        const rootId = rootFor(item.session);
        if (rootId) handleResolvedEvent(item.session, item.event, rootId);
        else keep.push(item);
      }
      pendingEvents.push(...keep);
    }
    ctx.on('session/event', (session, event) => {
      const sid = String(session.id ?? session.header?.id ?? 'unknown');
      if (session.header?.origin !== 'subagent') {
        knownRoots.add(sid);
        parentOf.delete(sid);
      }
      const rootId = rootFor(session);
      if (!rootId) {
        pendingEvents.push({ session, event });
        return;
      }
      flushPendingEvents();
      handleResolvedEvent(session, event, rootId);
    });
    ctx.on('agent/pre-step', async (payload, next) => {
      const sid = String(payload.agent?.id ?? payload.agent?.session?.id ?? '');
      const origin = payload.agent?.session?.header?.origin
        ?? payload.agent?.session?.origin ?? payload.agent?.origin;
      if (origin !== 'subagent' && !parentOf.has(sid)) {
        knownRoots.add(sid);
        parentOf.delete(sid);
      }
      flushPendingEvents();
      const state = rootStates.get(sid) || null;
      let pending = state?.pendingInjection ?? null;
      const cum = Number(state?.treeCumulative) || 0;
      if (state && cum > cap && !state.emitted) {
        const settledOnly = settledOnlyMode;
        const contributors = Object.entries(state.sessions)
          .map(([sessionId, usage]) => ({ sessionId, usage: Number(usage) || 0 }));
        const childIds = contributors.filter((row) => row.sessionId !== sid && row.usage > 0)
          .map((row) => row.sessionId);
        const endedChildren = childIds.filter((id) => state.ended?.[id] === true);
        const unsettledChildren = childIds.filter((id) => !endedChildren.includes(id));
        if (settledOnly && unsettledChildren.length > 0) {
          // Experimental accounting policy: wait for contributing children to
          // finish their turn before emitting; this is not a timely circuit breaker.
          appendTreeLog({
            kind: 'tree.defer', ts: Date.now(), sessionId: sid, rootId: sid,
            turn: payload.turn, step: payload.step, measured: cum, cap,
            firstCrossStep: state.firstCross?.step ?? null,
            unsettledChildren, endedChildren,
          });
        } else {
          const cross = state.firstCross || {
            step: Math.max(1, Number(payload.step) - 1), time: Date.now(),
            seq: null, bySessionId: sid, measured: cum,
          };
          const triggerStep = settledOnly
            ? Math.max(1, Number(payload.step) - 1)
            : Math.max(1, Number(cross.step) || 1);
          const detail = {
            treeCumulative: cum, cap, triggerStep, emittedStep: payload.step,
            contributors, firstCross: { ...cross },
          };
          if (settledOnly) {
            detail.settledOnly = true;
            detail.endedChildren = endedChildren;
          }
          const evidence = [{ kind: 'tree_usage', ref: `root:${sid}`, detail }];
          const args = {
            type: 'BUDGET_BREACH', taskId, triggerStep, emittedStep: payload.step,
            predicate: 'tree_cumulative_totalTokens > cap', measured: cum, limit: cap, evidence,
          };
          const id = alarmId(args);
          const duplicate = seen.has(id);
          const alarmRecord = {
            v: 'c04a/1', kind: 'alarm', id, type: args.type, taskId, triggerStep, emittedStep: payload.step,
            sender: `monitor:tree:${sid}`, recipient: 'lead', predicate: args.predicate,
            measured: cum, limit: cap, evidence, recordedAt: Date.now(),
          };
          const emitRecord = {
            kind: 'tree.emit', ts: Date.now(), sessionId: sid, rootId: sid, turn: payload.turn, step: payload.step,
            alarmId: id, duplicate, triggerStep, measured: cum, cap, contributors,
            ...(settledOnly ? { settledOnly: true, endedChildren } : {}),
          };
          const text = `C04A ALARM id=${id} type=BUDGET_BREACH triggerStep=${triggerStep} measured=${cum} limit=${cap}`;
          state.emitted = true;
          state.alarmId = id;
          state.pendingInjection = {
            alarmId: id, text, turn: payload.turn, step: payload.step, alarm: alarmRecord,
          };
          // Persist emitted + pending delivery before touching the alarm log. A
          // fresh instance will deliver this pending alarm, not create another.
          saveTreeState();
          if (!duplicate) {
            append(alarmRecord);
            seen.add(id);
          }
          appendTreeLog(emitRecord);
          pending = state.pendingInjection;
        }
      }
      const decision = await next();
      if (!decision || decision.kind !== 'enter' || !pending) return decision;
      const active = rootStates.get(sid);
      if (!active?.pendingInjection) return decision;
      const queued = active.pendingInjection;
      if (!seen.has(queued.alarmId)) {
        append(queued.alarm);
        seen.add(queued.alarmId);
      }
      const injected = {
        id: randomUUID(), role: 'user', content: [{ type: 'text', text: queued.text }], source: { kind: 'user' },
      };
      appendFileSync(treeInjectLog, JSON.stringify({
        kind: 'injection', ts: Date.now(), sessionId: sid, turn: payload.turn, step: payload.step,
        alarmIds: [queued.alarmId], texts: [queued.text],
      }) + '\n', 'utf8');
      active.pendingInjection = null;
      saveTreeState();
      return { ...decision, messages: [...(decision.messages || []), injected] };
    });
  }

  ctx.tools.register({
    name: 'alarm_emit',
    description: 'Persist one C04a alarm and steer it to the root lead of this subagent tree. Same alarm id is deduplicated. This is a mechanism probe, not a hard trigger.',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: TYPES },
        taskId: { type: 'string' },
        triggerStep: { type: 'integer', minimum: 1 },
        emittedStep: { type: 'integer', minimum: 1 },
        predicate: { type: 'string' },
        measured: { type: 'number' },
        limit: { type: 'number' },
        evidence: {
          type: 'array',
          items: {
            type: 'object',
            properties: { kind: { type: 'string' }, ref: { type: 'string' }, sha256: { type: 'string' } },
            required: ['kind'],
            additionalProperties: true,
          },
        },
        note: { type: 'string' },
      },
      required: ['type', 'taskId', 'triggerStep', 'predicate', 'measured', 'limit', 'evidence'],
      additionalProperties: false,
    },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const id = alarmId(args);
      const senderSessionId = String(exec?.agent?.session?.id ?? exec?.agent?.id ?? 'unknown');
      let root = null;
      try { root = ctx.subagents.rootOf(exec.agent); } catch { /* report below */ }
      const targetId = String(root?.id ?? root?.session?.id ?? '');
      if (!targetId) return { ok: false, id, stored: false, delivered: false, error: 'root/unavailable' };
      const duplicate = seen.has(id);
      const record = {
        v: 'c04a/1',
        kind: 'alarm',
        id,
        type: args.type,
        taskId: String(args.taskId),
        triggerStep: Number(args.triggerStep),
        emittedStep: Number(args.emittedStep ?? args.triggerStep),
        sender: senderSessionId,
        recipient: 'lead',
        predicate: String(args.predicate),
        measured: Number(args.measured),
        limit: Number(args.limit),
        evidence: args.evidence,
        note: args.note ?? undefined,
        recordedAt: Date.now(),
      };
      if (!duplicate) {
        append(record);
        seen.add(id);
      }
      if (duplicate) {
        return JSON.parse(JSON.stringify({ ok: true, id, duplicate: true, stored: true, delivered: false, targetSessionId: targetId }));
      }
      const text = `C04A ALARM id=${id} type=${args.type} triggerStep=${args.triggerStep} measured=${args.measured} limit=${args.limit}`;
      let messageId = null;
      let delivered = false;
      let sendError = null;
      try {
        messageId = await ctx.subagents.sendMessage(
          exec.agent,
          targetId,
          [{ type: 'text', text }],
          { signal: exec.signal instanceof AbortSignal ? exec.signal : new AbortController().signal },
        );
        delivered = true;
      } catch (err) {
        sendError = String(err?.message || err);
      }
      return JSON.parse(JSON.stringify({ ok: delivered, id, duplicate: false, stored: true, delivered, targetSessionId: targetId, messageId, error: sendError }));
    },
  });

  ctx.tools.register({
    name: 'alarm_ack',
    description: 'Append one C04a acknowledgement for a previously emitted alarm.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        step: { type: 'integer', minimum: 1 },
        decision: { type: 'string', enum: DECISIONS },
        reason: { type: 'string' },
      },
      required: ['id', 'step', 'decision', 'reason'],
      additionalProperties: false,
    },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args) {
      if (!seen.has(args.id) && existsSync(log)) {
        for (const line of readFileSync(log, 'utf8').split(/\r?\n/).filter(Boolean)) {
          try {
            const rec = JSON.parse(line);
            if (rec.kind === 'alarm' && rec.id === args.id) { seen.add(args.id); break; }
          } catch { /* ignore */ }
        }
      }
      if (!seen.has(args.id)) return { ok: false, id: args.id, written: false, error: 'unknown alarm id' };
      const record = { v: 'c04a/1', kind: 'ack', id: args.id, ackBy: 'lead', step: Number(args.step), decision: args.decision, reason: String(args.reason), recordedAt: Date.now() };
      if (!acked.has(args.id + ':' + args.step)) {
        append(record);
        acked.add(args.id + ':' + args.step);
      }
      return JSON.parse(JSON.stringify({ ok: true, written: true, record }));
    },
  });
}
