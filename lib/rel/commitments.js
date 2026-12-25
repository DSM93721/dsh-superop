// Soft REL-0 ledger and deterministic checkers. This is a prototype, not an OS sandbox.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, readFileSync as read } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

const RESERVED_SCOPE = new Set(['rel_bind', 'rel_verify', 'rel_status', 'rel_metrics']);
const KINDS = new Set(['file_exists', 'file_contains', 'metric_min']);
const MAX_COMMITMENTS = 50;
const TRANSIENT_FS = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY']);
const sleepSync = (ms) => {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* non-shared runtime */ }
};
const withFsRetry = (fn) => {
  let last;
  for (let attempt = 0; attempt < 6; attempt++) {
    try { return fn(); } catch (err) {
      last = err;
      if (!TRANSIENT_FS.has(err?.code)) throw err;
      sleepSync(10 * (attempt + 1));
    }
  }
  throw last;
};
const describe = (c) => c.kind === 'metric_min'
  ? `${c.kind} ${c.metric}>=${c.min}`
  : `${c.kind} ${c.path}`;

export function resolveArtifact(workspaceRoot, relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) throw new Error('REL_PATH_REQUIRED');
  if (isAbsolute(relPath)) throw new Error('REL_PATH_MUST_BE_RELATIVE');
  const root = resolve(workspaceRoot);
  const target = resolve(root, relPath);
  const rel = relative(root, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('REL_PATH_ESCAPES_WORKSPACE');
  return target;
}

/** Run one deterministic checker against the workspace/metrics. No network, no shell, no LLM. */
export function checkCondition(workspaceRoot, commitment, context = {}) {
  if (commitment.kind === 'metric_min') {
    const value = context?.metrics?.rel?.[commitment.metric];
    const ok = Number.isFinite(value) && value >= commitment.min;
    return {
      ok,
      detail: ok
        ? `${commitment.metric}=${value} >= ${commitment.min}`
        : `${commitment.metric}=${Number.isFinite(value) ? value : 'unavailable'} < ${commitment.min}`,
    };
  }
  let target;
  try {
    target = resolveArtifact(workspaceRoot, commitment.path);
  } catch (err) {
    return { ok: false, detail: String(err.message || err) };
  }
  let st;
  try {
    st = statSync(target);
  } catch {
    return { ok: false, detail: 'missing file: ' + commitment.path };
  }
  if (!st.isFile()) return { ok: false, detail: 'not a regular file: ' + commitment.path };
  if (st.size <= 0) return { ok: false, detail: 'empty file: ' + commitment.path };
  if (commitment.kind === 'file_exists') return { ok: true, detail: `file exists (${st.size} bytes)` };
  if (commitment.kind === 'file_contains') {
    let text;
    try { text = read(target, 'utf8'); } catch (err) { return { ok: false, detail: 'unreadable file: ' + String(err.message || err) }; }
    const found = text.includes(commitment.text);
    return found
      ? { ok: true, detail: `contains required literal (${Array.from(commitment.text).length} chars)` }
      : { ok: false, detail: 'required literal not found in ' + commitment.path };
  }
  return { ok: false, detail: 'unknown checker kind: ' + commitment.kind };
}

function normalizeScope(rawScope) {
  const scope = rawScope === undefined ? ['present', 'rel_submit'] : rawScope;
  if (!Array.isArray(scope) || scope.length === 0) throw new Error('REL_SCOPE_MUST_BE_NONEMPTY_ARRAY');
  const out = [];
  for (const raw of scope) {
    if (typeof raw !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(raw)) throw new Error('REL_BAD_SCOPE_TOOL');
    if (RESERVED_SCOPE.has(raw)) throw new Error('REL_SCOPE_CANNOT_GATE_CONTROL_TOOL: ' + raw);
    if (!out.includes(raw)) out.push(raw);
  }
  return out;
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('REL_COMMITMENT_MUST_BE_OBJECT');
  if (!KINDS.has(raw.kind)) throw new Error('REL_UNKNOWN_CHECKER_KIND: ' + String(raw.kind));
  const common = {
    kind: raw.kind,
    scope: normalizeScope(raw.scope),
    ...(typeof raw.label === 'string' && raw.label ? { label: raw.label.slice(0, 160) } : {}),
  };
  if (raw.kind === 'metric_min') {
    if (typeof raw.metric !== 'string' || !/^[A-Za-z0-9_]{1,64}$/.test(raw.metric)) throw new Error('REL_FIELDS_REQUIRED: metric name for metric_min');
    const min = Number(raw.min);
    if (!Number.isFinite(min) || min < 0) throw new Error('REL_FIELDS_REQUIRED: non-negative numeric min for metric_min');
    return { ...common, metric: raw.metric, min };
  }
  if (typeof raw.path !== 'string' || !raw.path.trim()) throw new Error('REL_PATH_REQUIRED');
  if (raw.kind === 'file_contains' && (typeof raw.text !== 'string' || raw.text.length === 0)) {
    throw new Error('REL_FIELDS_REQUIRED: text for file_contains');
  }
  return {
    ...common,
    path: raw.path.trim(),
    ...(raw.kind === 'file_contains' ? { text: raw.text } : {}),
  };
}

export class SessionLedger {
  constructor({ id, workspaceRoot, filePath = null, requireAtLeastOne = true, now = () => Date.now(), getMetrics = null }) {
    this.id = String(id);
    this.workspaceRoot = resolve(workspaceRoot);
    this.filePath = filePath;
    this.requireAtLeastOne = requireAtLeastOne !== false;
    this.now = now;
    this.getMetrics = typeof getMetrics === 'function' ? getMetrics : null;
    this.commitments = [];
    this.evidence = [];
    this.nextSeq = 1;
    this.submitted = false;
    this.submittedAt = null;
    this.steerCount = 0;
    this.guardDenials = 0;
    this.verifyAttempts = 0;
    this.submitAttempts = 0;
    this.loadedFromDisk = false;
    if (filePath && existsSync(filePath)) this.load();
  }

  load() {
    const data = JSON.parse(readFileSync(this.filePath, 'utf8'));
    if (!data || typeof data !== 'object' || data.id !== this.id) throw new Error('REL_LEDGER_ID_MISMATCH');
    this.commitments = Array.isArray(data.commitments) ? data.commitments : [];
    this.evidence = Array.isArray(data.evidence) ? data.evidence : [];
    this.nextSeq = Number.isInteger(data.nextSeq) && data.nextSeq > 0 ? data.nextSeq : this.commitments.length + 1;
    this.submitted = data.submitted === true;
    this.submittedAt = data.submittedAt || null;
    this.steerCount = Number.isInteger(data.steerCount) ? data.steerCount : 0;
    this.guardDenials = Number.isInteger(data.guardDenials) ? data.guardDenials : 0;
    this.verifyAttempts = Number.isInteger(data.verifyAttempts) ? data.verifyAttempts : 0;
    this.submitAttempts = Number.isInteger(data.submitAttempts) ? data.submitAttempts : 0;
    this.loadedFromDisk = true;
  }

  _json() {
    return {
      schema: 'rel.ledger/v1', id: this.id, workspaceRoot: this.workspaceRoot,
      commitments: this.commitments, evidence: this.evidence, nextSeq: this.nextSeq,
      submitted: this.submitted, submittedAt: this.submittedAt, steerCount: this.steerCount,
      guardDenials: this.guardDenials, verifyAttempts: this.verifyAttempts, submitAttempts: this.submitAttempts,
      updatedAt: new Date(this.now()).toISOString(),
    };
  }

  save() {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    // Unique temp names avoid two writers/restarts sharing one scratch file.
    // The retry only covers transient Windows sharing violations; it is NOT a
    // cross-process transaction or a merged multi-writer ledger.
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      withFsRetry(() => writeFileSync(tmp, JSON.stringify(this._json(), null, 2)));
      withFsRetry(() => renameSync(tmp, this.filePath));
    } catch (err) {
      try { unlinkSync(tmp); } catch { /* best-effort cleanup */ }
      throw err;
    }
  }

  bind(items) {
    if (this.submitted) throw new Error('REL_ALREADY_SUBMITTED');
    if (!Array.isArray(items) || items.length === 0) throw new Error('REL_ITEMS_REQUIRED');
    if (this.commitments.length + items.length > MAX_COMMITMENTS) throw new Error('REL_TOO_MANY_COMMITMENTS');
    const now = this.now();
    const created = [];
    for (const raw of items) {
      const spec = normalizeItem(raw);
      // Validate path containment at bind time, before a gate can be registered.
      if (spec.kind !== 'metric_min') resolveArtifact(this.workspaceRoot, spec.path);
      const c = {
        id: 'c' + this.nextSeq++,
        ...spec,
        status: 'open',
        createdAt: new Date(now).toISOString(),
        lastVerifiedAt: null,
        lastDetail: null,
      };
      this.commitments.push(c);
      created.push(c);
    }
    this.save();
    return {
      ok: true,
      code: 'REL_BOUND',
      bound: created.map((c) => ({
        id: c.id, kind: c.kind, scope: c.scope, status: c.status,
        ...(c.kind === 'metric_min' ? { metric: c.metric, min: c.min } : { path: c.path }),
      })),
      openIds: this.commitments.filter((c) => c.status !== 'verified').map((c) => c.id),
      text: `REL bound ${created.length} commitment(s): ${created.map((c) => `${c.id} ${describe(c)}`).join('; ')}. ` +
        'Before a scoped tool is allowed, satisfy the obligation then call rel_verify; finish with rel_submit.',
    };
  }

  verify(ids) {
    this.verifyAttempts += 1;
    const wanted = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
    const selected = this.commitments.filter((c) => !wanted || wanted.has(c.id));
    const now = this.now();
    const results = [];
    if (selected.length === 0) {
      this.save();
      return { ok: false, code: 'REL_NO_MATCHING_COMMITMENTS', results: [], openIds: this.openIds(), verifiedIds: [], text: 'REL verify failed: no matching commitments.' };
    }
    for (const c of selected) {
      const check = checkCondition(this.workspaceRoot, c, { metrics: this.getMetrics ? this.getMetrics() : null });
      c.status = check.ok ? 'verified' : 'open';
      c.lastDetail = check.detail;
      if (check.ok) c.lastVerifiedAt = new Date(now).toISOString();
      results.push({ id: c.id, ok: check.ok, status: c.status, detail: check.detail });
    }
    const ok = results.every((r) => r.ok);
    const evidence = { at: new Date(now).toISOString(), action: 'verify', ids: selected.map((c) => c.id), ok, results };
    this.evidence.push(evidence);
    if (this.evidence.length > 300) this.evidence = this.evidence.slice(-300);
    this.save();
    return {
      ok,
      code: ok ? 'REL_VERIFIED' : 'REL_VERIFY_FAILED',
      results,
      openIds: this.openIds(),
      verifiedIds: this.commitments.filter((c) => c.status === 'verified').map((c) => c.id),
      text: (ok ? 'REL verify passed: ' : 'REL verify failed: ') + results.map((r) => `${r.id}=${r.ok ? 'ok' : 'FAIL'} (${r.detail})`).join('; '),
    };
  }

  openIds() {
    return this.commitments.filter((c) => c.status !== 'verified').map((c) => c.id);
  }

  /** Synchronous guard: deny unresolved/stale commitments for this tool. No side effects. */
  guard(toolName) {
    const scoped = this.commitments.filter((c) => c.scope.includes(toolName));
    for (const c of scoped) {
      if (c.status !== 'verified') {
        return {
          code: 'REL_VERIFY_REQUIRED',
          reason: `REL_VERIFY_REQUIRED: ${c.id} (${describe(c)}) is not verified; call rel_verify ${c.id} after satisfying it`,
        };
      }
      const check = checkCondition(this.workspaceRoot, c, { metrics: this.getMetrics ? this.getMetrics() : null });
      if (!check.ok) {
        return {
          code: 'REL_VERIFY_STALE',
          reason: `REL_VERIFY_STALE: ${c.id} was verified but now fails (${check.detail}); call rel_verify ${c.id} again`,
        };
      }
    }
    return null;
  }

  submit() {
    this.submitAttempts += 1;
    if (this.requireAtLeastOne && this.commitments.length === 0) {
      this.save();
      return { ok: false, code: 'REL_NO_COMMITMENTS', text: 'REL submit blocked: bind at least one checkable commitment with rel_bind first.', failures: [] };
    }
    const failures = [];
    const now = this.now();
    for (const c of this.commitments) {
      if (c.status !== 'verified') {
        failures.push({ id: c.id, detail: 'not verified' });
        continue;
      }
      const check = checkCondition(this.workspaceRoot, c, { metrics: this.getMetrics ? this.getMetrics() : null });
      if (!check.ok) {
        c.status = 'open';
        c.lastDetail = check.detail;
        failures.push({ id: c.id, detail: check.detail });
      }
    }
    if (failures.length) {
      this.save();
      return {
        ok: false, code: 'REL_SUBMIT_BLOCKED', failures,
        text: 'REL submit blocked: ' + failures.map((f) => `${f.id} (${f.detail})`).join('; ') + '. Fix and rel_verify again.',
      };
    }
    this.submitted = true;
    this.submittedAt = new Date(now).toISOString();
    this.evidence.push({ at: this.submittedAt, action: 'submit', ok: true, ids: this.commitments.map((c) => c.id) });
    this.save();
    return {
      ok: true, code: 'REL_SUBMITTED', submittedAt: this.submittedAt,
      commitments: this.commitments.map((c) => ({ id: c.id, status: c.status, ...(c.kind === 'metric_min' ? { metric: c.metric, min: c.min } : { path: c.path }) })),
      text: `REL submit accepted. ${this.commitments.length} commitment(s) verified; submission recorded.`,
    };
  }

  snapshot() {
    return {
      schema: 'rel.ledger/v1', id: this.id, workspaceRoot: this.workspaceRoot,
      submitted: this.submitted, submittedAt: this.submittedAt,
      steerCount: this.steerCount, guardDenials: this.guardDenials,
      verifyAttempts: this.verifyAttempts, submitAttempts: this.submitAttempts,
      openIds: this.openIds(),
      commitments: this.commitments.map((c) => {
        const out = {
          id: c.id, kind: c.kind, scope: c.scope, status: c.status,
          createdAt: c.createdAt, lastVerifiedAt: c.lastVerifiedAt, lastDetail: c.lastDetail,
        };
        if (c.kind === 'metric_min') { out.metric = c.metric; out.min = c.min; }
        else out.path = c.path;
        if (c.kind === 'file_contains') out.text = c.text;
        if (c.label) out.label = c.label;
        return out;
      }),
      evidenceCount: this.evidence.length,
      loadedFromDisk: this.loadedFromDisk,
    };
  }
}
