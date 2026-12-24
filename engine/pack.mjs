// pack.mjs — agent:pack: slice a markdown task file into role-scoped prompts by `## <id>` sections.
// Use case (D3 team research): give each fresh/no-tool workflow role ONLY its assigned task text
// instead of a shared file path it could read past. Deterministic: no model, no filesystem beyond input.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');

export function pack(a = {}) {
  if (!a || (typeof a.text !== 'string' && typeof a.file !== 'string')) throw new Error('agent:pack needs text or file');
  const raw = typeof a.text === 'string' ? a.text : readFileSync(String(a.file), 'utf8');
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const preambleLines = [];
  const sections = new Map();
  const order = [];
  let curId = null, curLines = null;
  for (const line of lines) {
    const m = /^##\s+(\S+)/.exec(line);
    if (m) { curId = m[1]; curLines = [line]; sections.set(curId, curLines); order.push(curId); }
    else if (curId === null) preambleLines.push(line);
    else curLines.push(line);
  }
  if (!order.length) throw new Error('agent:pack: no "## <id>" sections found');
  let roles = a.roles;
  if (Array.isArray(roles)) roles = Object.fromEntries(roles.map((r) => [r.name || r.role, r.ids || r.tasks || []]));
  if (!roles || typeof roles !== 'object') throw new Error('agent:pack: roles must map role→ids[] or be [{name,ids}]');
  const allIds = new Set(order);
  const missing = [], dup = [];
  const out = { sections: order.length, ids: order };
  const preamble = preambleLines.join('\n').trim();
  out.roles = {};
  const used = new Set();
  for (const [role, ids] of Object.entries(roles)) {
    if (!Array.isArray(ids)) throw new Error('agent:pack: roles.' + role + ' must be an array of ids');
    const miss = ids.filter((id) => !allIds.has(id));
    if (miss.length) { missing.push(...miss.map((id) => `${role}:${id}`)); continue; }
    for (const id of ids) { if (used.has(id)) dup.push(id); used.add(id); }
    const body = ids.map((id) => sections.get(id).join('\n').trim()).join('\n\n');
    const prompt = preamble ? preamble + '\n\n' + body : body;
    out.roles[role] = { ids, chars: prompt.length, sha256: sha(prompt), prompt: a.omitPrompts ? undefined : prompt };
  }
  if (missing.length) throw new Error('agent:pack: unknown section ids: ' + missing.join(', ') + '; available: ' + order.join(', '));
  out.duplicateIds = [...new Set(dup)];
  out.unassigned = order.filter((id) => !used.has(id));
  return out;
}
