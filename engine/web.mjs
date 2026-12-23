// web: 检索 / 抓取 / 站点扒取 / 阅读抽取，带正缓存与失败域负缓存；所有出站先过 priv:preflight
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import * as P from './priv.mjs';

import { homedir } from 'node:os';
// 缓存默认落在用户数据目录，不污染工作区（可 SOP_CACHE 覆盖；SOP_OFFLINE=1 全面禁网）
const DIR = process.env.SOP_CACHE || join(homedir(), '.dsh', 'sop', 'cache');
const ensure = () => { for (const d of [DIR, join(DIR, 'cache')]) if (!existsSync(d)) mkdirSync(d, { recursive: true }); return DIR; };
const key = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16);
const now = () => Date.now();
function readJson(f, dflt) { try { return JSON.parse(readFileSync(join(DIR, f), 'utf8')); } catch { return dflt; } }
function writeJson(f, v) { ensure(); writeFileSync(join(DIR, f), JSON.stringify(v), 'utf8'); }
const hostsFile = () => readJson('hosts.json', {});
const counters = () => readJson('counters.json', { hit: 0, miss: 0, netFail: 0, bytesIn: 0, reqs: 0 });

const stripTags = (h) => h.replace(/<(script|style|noscript|svg)[\s\S]*?<\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
export function extract(html, mode = 'text') {
  const h = String(html);
  const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  const meta = {};
  for (const m of h.matchAll(/<meta[^>]+?(?:name|property)=["']([^"']+)["'][^>]+?content=["']([^"']*)["']/gi)) if (/description|og:|twitter:title|keywords/i.test(m[1])) meta[m[1]] = m[2].slice(0, 200);
  meta.title = title ? stripTags(title).slice(0, 200) : null;
  if (mode === 'meta') return { meta, links: [], text: '' };
  const links = [...h.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ href: m[1].trim(), text: stripTags(m[2]).slice(0, 90) })).filter((x) => x.href && !/^(javascript|mailto|data):/i.test(x.href));
  if (mode === 'links') return { meta, links, text: '' };
  if (mode === 'raw') return { meta, links: [], text: h.slice(0, 100000) };
  const blocks = (h.replace(/<\/(p|li|h1|h2|h3|pre|blockquote|tr|div|section)>/gi, '\n§\n').match(/[^<§]+/g) || []).map((x) => stripTags(x)).filter((x) => x.length > 2);
  let text;
  if (mode === 'main') {
    const scored = blocks.map((b) => ({ b, s: b.length * (b.split(' ').length > 4 ? 1 : 0.4) })).sort((x, y) => y.s - x.s).slice(0, 40);
    text = scored.map((x) => x.b).join('\n');
  } else text = blocks.join('\n');
  return { meta, links, text: text.replace(/\n{2,}/g, '\n').trim() };
}
async function net(url, opts) {
  const t0 = now();
  const r = await fetch(url, { headers: opts.headers || {}, redirect: 'follow', signal: AbortSignal.timeout(opts.timeoutMs || 9000) });
  const ct = r.headers.get('content-type') || '';
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, finalUrl: r.url, ct, bytes: buf.length, body: buf.toString('utf8'), ms: now() - t0 };
}
export async function fetch2({ url, mode = 'text', maxChars = 8000, timeoutMs = 9000, force = false, headers = {}, pref = {} } = {}) {
  if (!url) throw new Error('web:fetch needs url');
  const g = P.preflight({ url, headers, ...pref });
  if (g.verdict === 'DENY') throw new Error('priv:DENY ' + g.reasons.join(' | '));
  const k = key(url + '|' + mode);
  const c = readJson('cache/' + k + '.json', null);
  const neg = hostsFile()[g.host];
  if (!force && c && !c.stale) {
    const cc = counters(); cc.hit++; writeJson('counters.json', cc);
    return { ...c, ms: 0, netMs: 0, storedMs: c.ms, fromCache: true, cacheAgeMs: now() - c.at };
  }
  if (!force && neg && neg.fails >= 1 && now() - neg.at < 6e5) return { ok: false, url, host: g.host, err: 'blocked-host(cached ' + neg.fails + '×): ' + neg.err, ms: 1, netMs: 0, cachedFail: true };
  if (process.env.SOP_OFFLINE === '1') throw new Error('offline: SOP_OFFLINE=1 已禁网');
  let r; const t1 = now();
  try { r = await net(g.url, { timeoutMs, headers: g.headersSent }); }
  catch (e) {
    const h = hostsFile(); const rec = h[g.host] || { fails: 0, at: 0 };
    rec.fails++; rec.at = now(); rec.err = String(e.cause?.code || e.name || e.message).slice(0, 60); h[g.host] = rec; writeJson('hosts.json', h);
    const cc = counters(); cc.netFail++; writeJson('counters.json', cc);
    throw new Error('net:' + rec.err + ' host=' + g.host + ' ms=' + (now() - t1));
  }
  const ex = extract(r.body, mode);
  const text = ex.text.slice(0, maxChars);
  const rec = {
    ok: r.status < 400, url, host: g.host, finalUrl: r.finalUrl, status: r.status, ct: r.ct.slice(0, 60),
    bytes: r.bytes, chars: text.length, hash: key(r.body), ms: r.ms, netMs: r.ms, at: now(), fromCache: false,
    truncated: ex.text.length > maxChars, title: ex.meta.title, privacy: { pii: g.pii.length, actions: g.actions },
    text,
  };
  if (mode === 'links') rec.links = ex.links.slice(0, 200);
  if (mode === 'meta') rec.meta = ex.meta;
  if (r.status < 400) { ensure(); writeJson('cache/' + k + '.json', rec); }
  const cc = counters(); cc.miss++; cc.bytesIn += r.bytes; cc.reqs++; writeJson('counters.json', cc);
  return rec;
}
export async function search({ q, limit = 8, timeoutMs = 9000, engine = 'bing' } = {}) {
  if (!q || typeof q !== 'string') throw new Error('web:search needs q');
  if (engine !== 'bing') throw new Error('web:search engine 仅支持 bing（实测可达；ddg/google/brave 连接超时）');
  const s = P.scan(q);
  if (s.blocked) throw new Error('priv:DENY query 含密钥类内容');
  const url = 'https://www.bing.com/search?q=' + encodeURIComponent(s.redacted) + '&count=' + Math.min(20, limit * 2);
  const r = await fetch2({ url, mode: 'raw', timeoutMs, maxChars: 240000 });
  const out = [];
  for (const m of String(r.text).matchAll(/<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/gi)) {
    let href = m[1].replace(/&amp;/g, '&');
    const mm = /[?&]url=([^&]+)/.exec(href); if (mm) { try { href = decodeURIComponent(mm[1]); } catch { /* 保持原值 */ } }
    out.push({ rank: out.length + 1, url: href, title: stripTags(m[2]).slice(0, 140), snippet: stripTags(m[3] || '').slice(0, 220) });
    if (out.length >= limit) break;
  }
  const hosts = [];
  for (const x of out) { try { hosts.push(new URL(x.url).hostname); } catch { hosts.push('?'); } }
  return { engine, query: s.redacted, status: r.status, ms: r.ms, netMs: r.netMs, fromCache: !!r.fromCache, results: out, hostSet: [...new Set(hosts)] };
}
export async function grab({ url, max = 6, sameOrigin = true, timeoutMs = 9000, keep = 'main', robots = true } = {}) {
  if (!url) throw new Error('web:grab needs url');
  const root = new URL(url);
  let rb = { checked: false };
  if (robots) {
    try {
      const t = (await net(root.origin + '/robots.txt', { timeoutMs: Math.min(4000, timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (compatible; sop/1.0)' } })).body;
      const dis = [...t.matchAll(/^Disallow:\s*(\S+)/gim)].map((m) => m[1]).filter((x) => x && x !== '/');
      const cu = [...t.matchAll(/^Crawl-delay:\s*(\d+)/gim)].map((m) => Number(m[1]))[0];
      rb = { checked: true, disallow: dis, crawlDelayS: cu || 0, blocked: dis.some((d) => root.pathname.startsWith(d)) };
      if (rb.blocked) throw new Error('robots.txt 禁止抓取 ' + root.pathname);
    } catch (e) { rb = { checked: true, note: 'robots 不可读：' + String(e.message).slice(0, 40) }; }
  }
  const seen = new Set([url]), queue = [{ url, depth: 0 }], pages = [];
  while (queue.length && pages.length < max) {
    const cur = queue.shift();
    try {
      const r = await fetch2({ url: cur.url, mode: 'raw', timeoutMs, maxChars: 240000 });
      const ex = extract(r.text || '', keep);
      pages.push({ url: cur.url, status: r.status, chars: ex.text.length, title: ex.meta.title, hash: key(ex.text), depth: cur.depth, fromCache: !!r.fromCache });
      if (cur.depth < 1) for (const l of ex.links.slice(0, 40)) {
        let abs; try { abs = new URL(l.href, cur.url).toString(); } catch { continue; }
        if (!/^https?:/.test(abs)) continue;
        if (sameOrigin && new URL(abs).hostname !== root.hostname) continue;
        if (seen.has(abs.split('#')[0])) continue;
        seen.add(abs.split('#')[0]); queue.push({ url: abs.split('#')[0], depth: cur.depth + 1 });
      }
    } catch (e) { pages.push({ url: cur.url, ok: false, err: String(e.message).slice(0, 90) }); }
  }
  return { origin: root.origin, robots: rb, requested: max, pages: pages.length, ok: pages.filter((p) => p.status < 400).length, chars: pages.reduce((a, p) => a + (p.chars || 0), 0), cached: pages.filter((p) => p.fromCache).length, manifest: pages };
}
export function read({ url, q, maxChars = 6000, timeoutMs = 9000 }) {
  return fetch2({ url, mode: 'main', maxChars, timeoutMs }).then((r) => {
    const lines = r.text.split('\n');
    const toks = P.scan ? (q || '').toLowerCase().split(/[\s,，、]+/).filter((x) => x.length > 1) : [];
    const hits = [];
    lines.forEach((l, i) => { const ll = l.toLowerCase(); const s = toks.reduce((a, t) => a + (ll.includes(t) ? 1 : 0), 0); if (s > 0) hits.push({ line: i + 1, score: s, text: l.slice(0, 240) }); });
    hits.sort((a, b) => b.score - a.score);
    return { url: r.url, status: r.status, chars: r.chars, hash: r.hash, fromCache: r.fromCache, title: r.title, matched: hits.length, passages: hits.slice(0, 8), anchors: hits.slice(0, 8).map((x) => r.url + '#' + x.line) };
  });
}
export function cache(op = 'stats', a = {}) {
  const cd = join(DIR, 'cache');
  const files = existsSync(cd) ? readdirSync(cd) : [];
  if (op === 'clear') { if (existsSync(cd)) rmSync(cd, { recursive: true, force: true }); return { cleared: files.length }; }
  if (op === 'forget') { const h = hostsFile(); if (a.host) { delete h[a.host]; writeJson('hosts.json', h); } return { forgotten: a.host || null, hosts: Object.keys(h) }; }
  if (op === 'list') return { count: files.length, items: files.slice(0, a.top || 20) };
  if (op === 'entry') { const c = readJson('cache/' + key(a.url + '|' + (a.mode || 'text')) + '.json', null); if (!c) throw new Error('cache miss: ' + a.url); return { url: c.url, at: c.at, status: c.status, bytes: c.bytes, chars: c.chars, hash: c.hash, text: c.text.slice(0, a.maxChars || 2000) }; }
  const bytes = files.reduce((s, f) => s + statSync(join(cd, f)).size, 0);
  const cc = counters();
  return { entries: files.length, cacheBytes: bytes, counters: cc, hitRate: cc.hit + cc.miss ? Math.round(1000 * cc.hit / (cc.hit + cc.miss)) / 10 : 0, blockedHosts: hostsFile(), dir: DIR };
}
