// telemetry: 从会话存储实测工具/子智能体调用 —— 次数、失败率、延迟分位、体积、重复浪费
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { redactOut } from './priv.mjs';

const ROOT = process.env.SOP_SESSIONS || (process.env.DSH_HOME ? join(process.env.DSH_HOME, 'sessions') : join(homedir(), '.dsh', 'sessions'));
/** 隐私门：读会话日志必须显式许可（env 开关，或调用方自己指定 root） */
const allowSessions = (root) => process.env.SOP_ALLOW_SESSIONS === '1' || !!process.env.SOP_SESSIONS || !!(root && root !== ROOT);
function* sessions(root, recent = 0) {
  if (!existsSync(root)) throw new Error('telemetry: 会话目录不存在: ' + root);
  let list = [];
  for (const ws of readdirSync(root)) {
    const wd = join(root, ws);
    if (!statSync(wd).isDirectory()) continue;
    for (const s of readdirSync(wd)) {
      const f = join(wd, s, 'session.v4.jsonl.zstd');
      if (existsSync(f)) list.push({ workspace: ws, id: s, file: f, m: statSync(f).mtimeMs });
    }
  }
  if (recent) list = list.sort((x, y) => y.m - x.m).slice(0, recent);
  yield* list;
}
const textMemo = new Map();
function load(f) {
  let st; try { st = statSync(f); } catch { return ''; }
  const k = f + '@' + st.size + '@' + st.mtimeMs;
  if (!textMemo.has(k)) { try { textMemo.set(k, zstdDecompressSync(readFileSync(f)).toString('utf8')); } catch { textMemo.set(k, ''); } }
  return textMemo.get(k);
}
const q = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const aggMemo = new Map();
function aggregate({ root = ROOT, workspace, session, since, sampleChars = 120, recent = 12 } = {}) {
  const k = [root, workspace || '', session || '', since || 0, recent].join('|');
  if (aggMemo.has(k)) return aggMemo.get(k);
  const calls = new Map(), per = new Map();
  let files = 0, events = 0;
  for (const s of sessions(root, recent)) {
    if (session && s.id !== session && s.id !== 'session-' + session) continue;
    if (workspace && !s.workspace.includes(workspace)) continue;
    const text = load(s.file); if (!text) continue; files++;
    const t0 = s.id ? 0 : 0;
    for (const line of text.split('\n')) {
      if (!line) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      events++;
      if (since && (o.time || 0) < since) continue;
      if (o.type === 'tool/call') {
        const d = o.data || {};
        calls.set(d.callId, { name: d.name, time: o.time, args: String(d.arguments || ''), sid: s.id, ws: s.workspace, turn: d.turn, step: d.step });
      } else if (o.type === 'tool/result') {
        const d = o.data || {}; const cid = d.message?.toolCallId || d.callId;
        const c = calls.get(cid); if (!c) continue;
        const txt = (d.message?.content || []).map((b) => b.text || '').join('');
        const rec = per.get(c.name) || { name: c.name, n: 0, fail: 0, ms: [], argsChars: [], outChars: [], outBytes: 0, maxOut: 0, slowest: 0, dup: new Map(), errSamples: [] };
        const dur = (o.time || 0) - (c.time || 0);
        rec.n++; rec.ms.push(dur); rec.argsChars.push(c.args.length); rec.outChars.push(txt.length); rec.outBytes += txt.length;
        if (txt.length > rec.maxOut) { rec.maxOut = txt.length; rec.maxCall = cid; }
        if (dur > rec.slowest) rec.slowest = dur;
        if (d.message?.isError) { rec.fail++; if (rec.errSamples.length < 2) rec.errSamples.push(redactOut(txt, sampleChars).text); }
        const hk = createHash('sha1').update(c.name + '|' + c.args).digest('hex').slice(0, 10);
        rec.dup.set(hk, (rec.dup.get(hk) || 0) + 1);
        per.set(c.name, rec);
      }
    }
  }
  const rows = [...per.values()].map((r) => {
    const dups = [...r.dup.values()].filter((v) => v > 1);
    return {
      name: r.name, calls: r.n, fail: r.fail, failRate: Math.round(1000 * r.fail / r.n) / 10,
      p50ms: q(r.ms, 0.5), p95ms: q(r.ms, 0.95), maxms: Math.max(...r.ms),
      avgArgs: Math.round(r.argsChars.reduce((a, b) => a + b, 0) / r.n), avgOut: Math.round(r.outChars.reduce((a, b) => a + b, 0) / r.n),
      outKB: Math.round(r.outBytes / 1024), redundant: dups.reduce((a, b) => a + b - 1, 0),
      err: r.errSamples.map((x) => x.slice(0, sampleChars)),
    };
  }).sort((a, b) => b.calls - a.calls);
  const res = { root, files, events, calls: rows.reduce((a, r) => a + r.calls, 0), all: rows, toolKinds: rows.length, totalOutKB: Math.round(rows.reduce((a, r) => a + r.outKB, 0)), redundantCalls: rows.reduce((a, r) => a + r.redundant, 0) };
  aggMemo.set(k, res);
  return res;
}
export function tools({ top = 12, ...a } = {}) {
  if (!allowSessions(a.root)) throw new Error('privacy: 读会话日志需显式许可 — 设 SOP_ALLOW_SESSIONS=1 或传 root 目录');
  const r = aggregate(a);
  return { root: r.root, files: r.files, events: r.events, calls: r.calls, tools: r.all.slice(0, top), toolKinds: r.toolKinds, totalOutKB: r.totalOutKB, redundantCalls: r.redundantCalls };
}
export function subagents({ root = ROOT, workspace, recent = 24 } = {}) {
  if (!allowSessions(root)) throw new Error('privacy: 读会话日志需显式许可 — 设 SOP_ALLOW_SESSIONS=1 或传 root 目录');
  const out = [];
  for (const s of sessions(root, recent)) {
    if (workspace && !s.workspace.includes(workspace)) continue;
    const text = load(s.file); if (!text) continue;
    let head = null, desc = null, calls = 0, first = 0, last = 0;
    for (const line of text.split('\n')) {
      if (!line) continue; let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type === 'session') head = o;
      if (o.type === 'subagent/descriptor') desc = o.data;
      if (o.type === 'tool/call') { calls++; first = first || o.time; last = o.time; }
    }
    if (!head) continue;
    out.push({
      id: head.id.slice(0, 8), workspace: s.workspace.slice(0, 40), parent: head.parentSession ? String(head.parentSession).slice(-8) : null,
      isSub: !!head.parentSession || !!desc, calls, spanMs: last - first,
      label: desc?.name || desc?.label || desc?.agent || null,
    });
  }
  const subs = out.filter((x) => x.isSub);
  return { sessions: out.length, subagentSessions: subs.length, withCalls: out.filter((x) => x.calls > 0).length, sample: out.slice(0, 12), subLabelCounts: subs.reduce((a, s) => { a[s.label || '?'] = (a[s.label || '?'] || 0) + 1; return a; }, {}) };
}
export function waste({ root = ROOT, workspace } = {}) {
  const t = tools({ root, workspace, top: 1000 });
  const rows = t.tools.filter((r) => r.redundant > 0).sort((a, b) => b.redundant * b.avgOut - a.redundant * a.avgOut);
  return { redundantCalls: t.redundantCalls, wasteKB: Math.round(rows.reduce((a, r) => a + r.redundant * r.avgOut, 0) / 1024), byTool: rows.map((r) => ({ name: r.name, redundant: r.redundant, avgOut: r.avgOut, wastedKB: Math.round(r.redundant * r.avgOut / 1024) })).slice(0, 10) };
}

// agent:cost — 按会话树读已提交 usage 与墙钟（只读、需显式许可）。
// 目的：把此前反复手写、容易漏算前置脚本/root 开销的 cost 脚本，收成一个确定性 op。
const canonId = (x) => String(x || '').replace(/^session-/, '');
export function cost(a = {}) {
  const root = a.root || ROOT;
  if (!allowSessions(a.root)) throw new Error('privacy: 读会话日志需显式许可 — 设 SOP_ALLOW_SESSIONS=1 或传 root 目录');
  const recent = Number.isFinite(Number(a.recent)) ? Number(a.recent) : 80;
  const sinceMs = a.since ? (Number.isFinite(Number(a.since)) ? Number(a.since) : Date.parse(a.since)) : null;
  const rows = [];
  for (const s of sessions(root, recent)) {
    if (a.workspace && !s.workspace.includes(a.workspace)) continue;
    const text = load(s.file); if (!text) continue;
    let head = null, desc = null, first = 0, last = 0, endReason = null;
    const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0 };
    const steps = new Set(), calls = new Set();
    for (const line of text.split('\n')) {
      if (!line) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.type === 'session') { head = o; continue; }
      if (o.type === 'subagent/descriptor') desc = o.data || desc;
      if (o.time) { if (!first || o.time < first) first = o.time; if (o.time > last) last = o.time; }
      if (sinceMs && o.time && o.time < sinceMs) { if (o.type === 'turn/end') endReason = o.data?.reason?.kind ?? endReason; continue; }
      if (o.type === 'assistant/message') {
        const u = o.data?.usage;
        if (u) for (const k of Object.keys(usage)) usage[k] += Number(u[k] ?? 0);
        const d = o.data || {};
        if (typeof d.turn === 'number' && typeof d.step === 'number') steps.add(d.turn + ':' + d.step);
      } else if (o.type === 'step/start') {
        const d = o.data || {};
        if (typeof d.turn === 'number' && typeof d.step === 'number') steps.add(d.turn + ':' + d.step);
      } else if (o.type === 'tool/call') calls.add(o.data?.callId);
      else if (o.type === 'turn/end') endReason = o.data?.reason?.kind ?? endReason;
    }
    if (!head) continue;
    rows.push({
      id: head.id, canon: canonId(head.id), parent: head.parentSession ? canonId(head.parentSession) : null,
      label: desc?.label || desc?.name || null, createdAt: head.createdAt ?? first ?? null,
      endedAt: last || null, wallMs: head.createdAt && last ? last - head.createdAt : null,
      totalTokens: usage.totalTokens, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens, cacheWriteTokens: usage.cacheWriteTokens,
      steps: steps.size, toolCalls: calls.size, endReason, depth: head.delegationDepth ?? null,
    });
  }
  const byCanon = new Map(rows.map((r) => [r.canon, r]));
  const childMap = new Map();
  for (const r of rows) if (r.parent) { if (!childMap.has(r.parent)) childMap.set(r.parent, []); childMap.get(r.parent).push(r); }
  const memo = new Map();
  const subtree = (canon) => {
    if (memo.has(canon)) return memo.get(canon);
    const own = byCanon.get(canon)?.totalTokens ?? 0;
    let total = own, n = byCanon.has(canon) ? 1 : 0;
    for (const c of childMap.get(canon) || []) { const sub = subtree(c.canon); total += sub.tokens; n += sub.count; }
    const res = { tokens: total, count: n }; memo.set(canon, res); return res;
  };
  const targetCanon = canonId(a.parent || a.session || null);
  if (!targetCanon) {
    return { root, scanned: rows.length, recent, totalTokens: rows.reduce((x, r) => x + r.totalTokens, 0), sessions: rows.length, note: 'no parent/session given: totals over scanned sessions only; pass parent=<session id> for a tree' };
  }
  const target = byCanon.get(targetCanon) || null;
  const direct = (childMap.get(targetCanon) || []).slice().sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  const withSub = direct.map((c) => ({ ...c, subtreeTotalTokens: subtree(c.canon).tokens, subtreeSessions: subtree(c.canon).count }));
  const childrenSubtree = withSub.reduce((x, c) => x + c.subtreeTotalTokens, 0);
  const childrenOwn = withSub.reduce((x, c) => x + c.totalTokens, 0);
  const top = Number.isFinite(Number(a.top)) ? Number(a.top) : 50;
  const starts = withSub.map((c) => c.createdAt).filter(Boolean);
  const ends = withSub.map((c) => c.endedAt).filter(Boolean);
  const childrenStartAt = starts.length ? Math.min(...starts) : null;
  const childrenEndAt = ends.length ? Math.max(...ends) : null;
  const childrenSpanMs = childrenStartAt && childrenEndAt ? childrenEndAt - childrenStartAt : null;
  const includeParent = !!a.includeParent;
  const spentTokens = childrenSubtree + (includeParent && target ? target.totalTokens : 0);
  let budget = null;
  if (a.budgetTokens != null || a.budgetMs != null) {
    budget = {};
    let over = false;
    const bt = Number(a.budgetTokens), bm = Number(a.budgetMs);
    if (a.budgetTokens != null && Number.isFinite(bt)) {
      over = over || spentTokens > bt;
      budget.tokens = { limit: bt, spent: spentTokens, ratio: bt > 0 ? +(spentTokens / bt).toFixed(4) : null, over: spentTokens > bt, overBy: Math.max(0, spentTokens - bt) };
    }
    if (a.budgetMs != null && Number.isFinite(bm)) {
      const msOver = childrenSpanMs != null && childrenSpanMs > bm;
      over = over || msOver;
      budget.ms = { limitMs: bm, spentMs: childrenSpanMs, ratio: childrenSpanMs != null && bm > 0 ? +(childrenSpanMs / bm).toFixed(4) : null, over: msOver, overByMs: childrenSpanMs != null ? Math.max(0, childrenSpanMs - bm) : null };
    }
    budget.includeParent = includeParent;
    budget.verdict = over ? 'OVER_BUDGET' : 'WITHIN_BUDGET';
    budget.note = 'measurement/check only; callers must still stop spawning themselves';
  }
  return {
    root, scanned: rows.length, recent, parent: targetCanon, parentFound: !!target,
    parentLabel: target?.label ?? null, parentTotalTokens: target?.totalTokens ?? null, parentWallMs: target?.wallMs ?? null,
    directChildren: withSub.length, childrenOwnTokens: childrenOwn, childrenSubtreeTokens: childrenSubtree,
    targetIncludingDescendants: subtree(targetCanon).tokens,
    childrenStartAt, childrenEndAt, childrenSpanMs,
    childrenTruncated: Math.max(0, withSub.length - top),
    ...(budget ? { budget } : {}),
    children: withSub.slice(0, top),
  };
}
