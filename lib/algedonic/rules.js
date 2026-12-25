// Pure deterministic algedonic rule core for Phase-0 replay and later plugin
// mounting. No I/O, no model calls, no routing: callers feed observations and
// receive at most one exception when a configured rule crosses its threshold.

export const DEFAULT_RULES = Object.freeze({
  repeatThreshold: 3,
  repeatWindow: 6,
  ignoreRepeatTools: Object.freeze(['wait_agent', 'alarm_ack', 'board_list', 'rel_status', 'list_agents']),
  errorThreshold: 3,
  stepTokenThreshold: 20000,
});

export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export class AlgedonicMonitor {
  constructor(config = {}) {
    this.cfg = { ...DEFAULT_RULES, ...config };
    if (config.ignoreRepeatTools) this.cfg.ignoreRepeatTools = [...config.ignoreRepeatTools];
    this.ignore = new Set(this.cfg.ignoreRepeatTools);
    this.calls = new Map();
    this.sessions = new Map();
    this.tick = 0;
  }

  state(sessionId) {
    let s = this.sessions.get(sessionId);
    if (!s) {
      s = { recent: [], consecutiveErrors: 0 };
      this.sessions.set(sessionId, s);
    }
    return s;
  }

  emit(type, sessionId, priority, evidence) {
    this.tick++;
    return { type, sessionId, priority, at: this.tick, evidence };
  }

  observe(obs) {
    if (!obs || !obs.sessionId || !obs.kind) return [];
    const sid = String(obs.sessionId);
    const state = this.state(sid);
    if (obs.kind === 'tool_call') {
      const tool = String(obs.tool || 'unknown');
      const callId = obs.callId == null ? null : String(obs.callId);
      const args = obs.args ?? null;
      this.calls.set(callId, { sessionId: sid, tool, args });
      if (this.ignore.has(tool)) return [];
      const key = tool + '|' + canonicalJson(args);
      state.recent.push({ key, tool, callId });
      if (state.recent.length > this.cfg.repeatWindow) state.recent.splice(0, state.recent.length - this.cfg.repeatWindow);
      const same = state.recent.filter((x) => x.key === key);
      if (same.length === this.cfg.repeatThreshold) {
        return [this.emit('REPEATED_TOOL_CALL', sid, 'medium', {
          tool, argsKey: key, count: same.length, window: this.cfg.repeatWindow,
          callIds: same.map((x) => x.callId), threshold: this.cfg.repeatThreshold,
        })];
      }
      return [];
    }
    if (obs.kind === 'tool_result') {
      const call = this.calls.get(String(obs.callId)) || { tool: obs.tool || 'unknown' };
      if (obs.ok === true) {
        state.consecutiveErrors = 0;
      } else if (obs.ok === false && obs.fatal !== false) {
        state.consecutiveErrors++;
        if (state.consecutiveErrors === this.cfg.errorThreshold) {
          return [this.emit('TOOL_ERROR_STREAK', sid, 'high', {
            tool: call.tool, callId: obs.callId ?? null, consecutiveErrors: state.consecutiveErrors,
            threshold: this.cfg.errorThreshold, fatal: obs.fatal !== false,
          })];
        }
      }
      return [];
    }
    if (obs.kind === 'usage') {
      const tokens = Number(obs.tokens);
      if (Number.isFinite(tokens) && tokens >= this.cfg.stepTokenThreshold) {
        return [this.emit('STEP_TOKEN_SPIKE', sid, 'medium', {
          step: obs.step ?? null, tokens, threshold: this.cfg.stepTokenThreshold,
        })];
      }
      return [];
    }
    return [];
  }
}
