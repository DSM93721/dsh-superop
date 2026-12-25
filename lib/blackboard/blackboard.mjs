// C06a minimal external coordination medium: atomic task claims, versioned
// notes with compare-and-swap, and an append-only cost ledger.
import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const keyFile = (k) => sha(k).slice(0, 32);

function atomicWrite(path, text) {
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, path);
}

// Windows can transiently reject rename-over-existing while a lock-free reader
// (or AV) holds the old file open. The writer already holds the note lock, so
// retry this filesystem-level transient without weakening CAS semantics.
async function atomicWriteRetry(path, text) {
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmp, text, 'utf8');
  let lastErr = null;
  for (let i = 0; i < 50; i++) {
    try { renameSync(tmp, path); return; }
    catch (err) {
      lastErr = err;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) break;
      await sleep(3 + Math.floor(Math.random() * 10));
    }
  }
  try { unlinkSync(tmp); } catch { /* ignore cleanup */ }
  throw lastErr;
}

async function withLock(dir, name, fn, timeoutMs = 10000) {
  const lock = join(dir, 'locks', name + '.lock');
  const t0 = Date.now();
  let fd = null;
  while (fd === null) {
    try {
      fd = openSync(lock, 'wx');
      writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      closeSync(fd);
    } catch (err) {
      // On Windows a concurrent creator/deleter can surface EPERM/EACCES/EBUSY
      // instead of EEXIST for this tiny lock file; all are contention to retry.
      if (!['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      if (Date.now() - t0 > timeoutMs) throw new Error(`lock timeout: ${name}`);
      await sleep(2 + Math.floor(Math.random() * 8));
    }
  }
  try { return await fn(); }
  finally { try { unlinkSync(lock); } catch { /* already gone */ } }
}

export function initBoard(dir, tasks) {
  if (existsSync(join(dir, 'meta.json'))) throw new Error('board already exists');
  mkdirSync(join(dir, 'claims'), { recursive: true });
  mkdirSync(join(dir, 'done'), { recursive: true });
  mkdirSync(join(dir, 'notes'), { recursive: true });
  mkdirSync(join(dir, 'locks'), { recursive: true });
  const norm = tasks.map((t) => (typeof t === 'string' ? { id: t } : { ...t }));
  if (norm.some((t) => typeof t.id !== 'string' || !t.id)) throw new Error('task id required');
  const meta = { schema: 'c06a.blackboard/v1', createdAt: Date.now(), tasks: norm };
  atomicWrite(join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  return meta;
}

export function readMeta(dir) {
  return JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
}

export async function claimTask(dir, taskId, agent) {
  const meta = readMeta(dir);
  if (!meta.tasks.some((t) => t.id === taskId)) return { ok: false, reason: 'unknown-task' };
  if (existsSync(join(dir, 'done', keyFile(taskId) + '.done'))) return { ok: false, reason: 'already-completed' };
  const file = join(dir, 'claims', keyFile(taskId) + '.claim');
  const claim = { taskId, agent: String(agent), claimedAt: Date.now(), pid: process.pid };
  try {
    writeFileSync(file, JSON.stringify(claim) + '\n', { encoding: 'utf8', flag: 'wx' });
    return { ok: true, claim };
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    let current = null;
    try { current = JSON.parse(readFileSync(file, 'utf8')); } catch { /* keep null */ }
    return { ok: false, reason: 'already-claimed', current };
  }
}

export function taskStates(dir) {
  const meta = readMeta(dir);
  const claims = new Map();
  const done = new Map();
  for (const name of readdirSync(join(dir, 'claims')).filter((x) => x.endsWith('.claim'))) {
    try {
      const c = JSON.parse(readFileSync(join(dir, 'claims', name), 'utf8'));
      claims.set(c.taskId, c);
    } catch { /* ignore malformed claim; taskStates reports claimed only for parseable claims */ }
  }
  const doneDir = join(dir, 'done');
  if (existsSync(doneDir)) {
    for (const name of readdirSync(doneDir).filter((x) => x.endsWith('.done'))) {
      try {
        const c = JSON.parse(readFileSync(join(doneDir, name), 'utf8'));
        done.set(c.taskId, c);
      } catch { /* ignore malformed completion */ }
    }
  }
  return meta.tasks.map((t) => ({
    ...t,
    status: done.has(t.id) ? 'completed' : claims.has(t.id) ? 'claimed' : 'open',
    claim: claims.get(t.id) || null,
    completion: done.get(t.id) || null,
  }));
}

export async function completeTask(dir, taskId, agent) {
  const meta = readMeta(dir);
  if (!meta.tasks.some((t) => t.id === taskId)) return { ok: false, reason: 'unknown-task' };
  const claimFile = join(dir, 'claims', keyFile(taskId) + '.claim');
  if (!existsSync(claimFile)) return { ok: false, reason: 'not-claimed' };
  let claim = null;
  try { claim = JSON.parse(readFileSync(claimFile, 'utf8')); } catch { return { ok: false, reason: 'claim-unreadable' }; }
  if (String(claim.agent) !== String(agent)) return { ok: false, reason: 'not-owner', current: claim };
  const doneDir = join(dir, 'done');
  mkdirSync(doneDir, { recursive: true });
  const file = join(doneDir, keyFile(taskId) + '.done');
  const completion = { taskId, agent: String(agent), completedAt: Date.now(), pid: process.pid };
  try {
    writeFileSync(file, JSON.stringify(completion) + '\n', { encoding: 'utf8', flag: 'wx' });
    return { ok: true, completion };
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    return { ok: false, reason: 'already-completed' };
  }
}

export function readNote(dir, key) {
  const file = join(dir, 'notes', keyFile(key) + '.json');
  if (!existsSync(file)) return { key, value: null, revision: 0, updatedBy: null, updatedAt: null };
  return JSON.parse(readFileSync(file, 'utf8'));
}

export async function compareAndSwapNote(dir, key, expectedRevision, newValue, agent) {
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error('expectedRevision must be non-negative integer');
  return withLock(dir, 'note-' + keyFile(key), async () => {
    const cur = readNote(dir, key);
    if (cur.revision !== expectedRevision) return { ok: false, reason: 'conflict', current: cur };
    const next = { key, value: newValue, revision: cur.revision + 1, updatedBy: String(agent), updatedAt: Date.now() };
    await atomicWriteRetry(join(dir, 'notes', keyFile(key) + '.json'), JSON.stringify(next, null, 2) + '\n');
    return { ok: true, note: next };
  });
}

export async function recordCost(dir, { agent, taskId = null, tokens, ms }) {
  const t = Number(tokens); const m = Number(ms);
  if (!Number.isFinite(t) || t < 0 || !Number.isFinite(m) || m < 0) throw new Error('tokens/ms must be non-negative finite numbers');
  const entry = { ts: Date.now(), agent: String(agent), taskId: taskId === null ? null : String(taskId), tokens: t, ms: m };
  return withLock(dir, 'costs', async () => {
    appendFileSync(join(dir, 'costs.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
    return entry;
  });
}

export function readCosts(dir) {
  const file = join(dir, 'costs.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

export function summarize(dir) {
  const states = taskStates(dir);
  const costs = readCosts(dir);
  const noteFiles = readdirSync(join(dir, 'notes')).filter((x) => x.endsWith('.json'));
  const notes = noteFiles.map((n) => JSON.parse(readFileSync(join(dir, 'notes', n), 'utf8')));
  return {
    tasks: states.length,
    claimed: states.filter((s) => s.status === 'claimed').length,
    completed: states.filter((s) => s.status === 'completed').length,
    open: states.filter((s) => s.status === 'open').length,
    duplicateClaimIds: states.length - new Set(states.map((s) => s.id)).size,
    costEntries: costs.length,
    totalTokens: costs.reduce((n, c) => n + Number(c.tokens), 0),
    totalMs: costs.reduce((n, c) => n + Number(c.ms), 0),
    notes: notes.length,
    noteRevisions: notes.reduce((o, n) => { o[n.key] = n.revision; return o; }, {}),
  };
}
