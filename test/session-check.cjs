#!/usr/bin/env node
// 会话插件体检：读 .dsh/sessions 下的 zstd 会话日志，回答「合并后的插件在新会话里真的生效了吗」。
// 用法：
//   node test/session-check.cjs <sessionId|日志路径> [--tail 400] [--require sop]
// 需要 Node ≥ 23.8（zlib.zstdDecompressSync）；DSH 自带 v24。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');

const argv = process.argv.slice(2);
const target = argv.find((a) => !a.startsWith('--'));
const getFlag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt;
};
const hasFlag = (name) => argv.includes('--' + name);
const tailChars = Number(getFlag('tail', 400));
const requireTool = getFlag('require', null);

if (!target) {
  console.error('缺少参数：<sessionId 或 session.v4.jsonl.zstd 路径>');
  process.exit(2);
}

// 解析日志文件：显式路径优先，否则在 sessions 目录下按 id 递归找
function resolveLog(t) {
  if (t.endsWith('.zstd') || t.endsWith('.jsonl')) return fs.statSync(t).isDirectory() ? findIn(t) : t;
  if (fs.existsSync(t) && fs.statSync(t).isDirectory()) return findIn(t);
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const id = t.startsWith('session-') ? t : 'session-' + t;
  const base = path.join(home, 'sessions');
  if (!fs.existsSync(base)) throw new Error('找不到会话根目录：' + base);
  for (const ws of fs.readdirSync(base)) {
    // 子智能体的会话目录不带 "session-" 前缀，两种都试
    for (const n of [...new Set([t, id])]) {
      const dir = path.join(base, ws, n);
      if (!fs.existsSync(dir)) continue;
      let found = null;
      try { found = findIn(dir); } catch { continue; }
      if (found) return found;
    }
  }
  throw new Error('未找到会话 ' + id + ' 的日志（在 ' + base + ' 下按工作区目录找过）');
}
function findIn(dir) {
  // 允许直接给出会话目录，或给出 sessions 根目录（其下按工作区分子目录）
  const direct = ['session.v4.jsonl.zstd', 'session.v4.jsonl'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  if (direct) return direct;
  for (const ws of fs.readdirSync(dir)) {
    for (const f of ['session.v4.jsonl.zstd', 'session.v4.jsonl']) {
      const p = path.join(dir, ws, f);
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('目录里没有 session.v4.jsonl(.zstd)：' + dir);
}

const file = resolveLog(target);
const raw = fs.readFileSync(file);
let text;
if (!zlib.zstdDecompressSync) throw new Error('此 Node 无 zstd 支持，请改用 DSH 自带 node（v24）');
text = zlib.zstdDecompressSync(raw).toString('utf8');

const recs = [];
for (const l of text.split('\n')) {
  if (!l.trim()) continue;
  try { recs.push(JSON.parse(l)); } catch { /* 忽略非 JSON 行 */ }
}
const header = recs.find((r) => r.type === 'session') || {};
const selected = recs.find((r) => r.type === 'agent-preset/selected');
const typeCounts = {};
for (const r of recs) typeCounts[r.type] = (typeCounts[r.type] || 0) + 1;

console.log('日志 : ' + file);
console.log('会话 : ' + (header.id || '?'));
console.log('预设 : ' + (header.agentPreset || '(未选，走 profile 默认)'));
if (selected && selected.data && selected.data.agentPreset && selected.data.agentPreset !== header.agentPreset) {
  console.log('实际选用 : ' + selected.data.agentPreset + '（草稿创建时是 ' + header.agentPreset + '，之后在会话里切换）');
}
console.log('目录 : ' + (header.cwd || '?'));
console.log('创建 : ' + new Date(header.createdAt || 0).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }));
if (header.parentSession) console.log('父级 : ' + header.parentSession);

const policy = recs.filter((r) => r.type === 'permission/preset' || r.type === 'sandbox/mode');
if (policy.length) console.log('策略 : ' + policy.map((p) => p.type.split('/')[0] + '=' + (p.data.preset || p.data.mode)).join(' → '));

// 1) 模型可见工具清单（第一个 request/header 才带完整 tools）
const rh = recs.find((r) => r.type === 'request/header' && r.data?.header?.tools?.length);
const tools = rh ? rh.data.header.tools : [];
const names = tools.map((t) => t.name).sort();
console.log('\n== 工具清单 ==');
console.log('数量 : ' + names.length + (tools.length ? '' : '（日志里没有带 tools 的请求头）'));
console.log(names.join(', '));
const sop = tools.find((t) => t.name === 'sop');
if (sop) {
  const enumSize = (sop.parameters?.properties?.op?.enum || []).length;
  console.log('sop  : schema ' + JSON.stringify(sop).length + ' 字符，op 枚举 ' + enumSize + ' 项');
}

// 2) 调用与结果配对
const byCall = {};
for (const r of recs) if (r.type === 'tool/call') byCall[r.data.callId] = { name: r.data.name, args: r.data.arguments, step: r.data.step };
const perTool = {};
const sopCalls = [];
const failed = [];
for (const r of recs) {
  if (r.type !== 'tool/result') continue;
  const m = r.data.message || {};
  const info = byCall[m.toolCallId] || { name: '?', args: '' };
  const txt = (m.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ');
  const p = perTool[info.name] || (perTool[info.name] = { n: 0, err: 0, chars: 0 });
  p.n++; p.chars += txt.length;
  const isError = !!m.isError || /^Error:|^\[exit code/.test(txt.slice(0, 24));
  if (isError) { p.err++; failed.push({ step: r.data.step, name: info.name, txt: txt.replace(/\s+/g, ' ').slice(0, 160) }); }
  if (info.name === 'sop') {
    let ok = '?';
    try {
      const v = JSON.parse(txt);
      ok = Array.isArray(v) ? (v.every((x) => x.ok) ? 'all-ok' : 'some-err') : v.ok ? 'ok' : 'err';
    } catch { /* 非 JSON 输出 */ }
    sopCalls.push({ step: r.data.step, args: String(info.args || '').slice(0, 130), ok, out: txt.replace(/\s+/g, ' ').slice(0, 150), ms: (txt.match(/"ms":(\d+)/) || [])[1] });
  }
}
console.log('\n== 调用统计 ==');
console.log(Object.entries(perTool).map(([k, v]) => `${k}:${v.n}${v.err ? '(' + v.err + ' err)' : ''}`).join('  ') || '（无工具调用）');

if (sopCalls.length) {
  console.log('\n== sop 调用 ==');
  for (const c of sopCalls) console.log(` step${c.step} [${c.ok}] ${c.args}\n      → ${c.out}`);
} else {
  console.log('\n== sop 调用 ==  0 次');
}

const reg = (typeCounts['job/registered'] || 0), set = (typeCounts['job/settled'] || 0);
if (reg || set) {
  const st = {};
  for (const r of recs) if (r.type === 'job/settled') { const s = r.data?.status || r.data?.job?.status || '?'; st[s] = (st[s] || 0) + 1; }
  console.log('\n== 后台 job ==  registered ' + reg + ' / settled ' + set + ' ' + JSON.stringify(st) + (reg === set ? '  全部收尾' : '  ⚠ 有未收尾'));
}

if (failed.length) {
  console.log('\n== 失败的工具结果（多为工具层正常报错，非插件故障）==');
  failed.forEach((f) => console.log(` step${f.step} ${f.name} :: ${f.txt}`));
}

const asst = recs.filter((r) => r.type === 'assistant/message').slice(-1)[0];
if (asst) {
  const c = asst.data?.message?.content || asst.data?.content || '';
  const txt = typeof c === 'string' ? c : (c.blocks || c).filter?.((b) => b.type === 'text').map((b) => b.text).join(' ') || JSON.stringify(c);
  console.log('\n== 末条回复尾部 ' + tailChars + ' 字符 ==');
  console.log(String(txt).replace(/\s+/g, ' ').slice(-tailChars));
}

if (requireTool) {
  const hit = names.includes(requireTool) && (requireTool !== 'sop' || sopCalls.length > 0);
  console.log('\n断言 --require ' + requireTool + ' : ' + (hit ? 'PASS' : 'FAIL'));
  process.exit(hit ? 0 : 1);
}

// ── 沉默体检 ──────────────────────────────────────────────────────────────
// 可见纪律 vs 实际产出：日志里 reasoning 块＝模型真的思考了；text 块＝出示给用户的内容。
// 「沉默」在这里是可测的两件事：思考痕迹的有无/长短，以及正文是否被压住。
if (hasFlag('silence')) {
  const steps = new Map();
  for (const r of recs) {
    if (r.type !== 'assistant/message') continue;
    const key = r.data.turn + ':' + r.data.step;
    const blocks = (r.data.message && r.data.message.content) || [];
    const rec = steps.get(key) || { think: 0, show: 0, calls: 0, out: 0, ellipsis: 0 };
    for (const b of blocks) {
      if (b.type === 'reasoning') rec.think += String(b.text || '').length;
      else if (b.type === 'text') {
        const t = String(b.text || '');
        rec.show += t.length;
        if (/^[\s.…・\-—]*$/.test(t) || /(^|\n)\s*(\.{3}|…+)\s*($|\n)/.test(t)) rec.ellipsis++;
      } else if (b.type === 'tool-call' || b.type === 'toolCall') rec.calls++;
    }
    const u = r.data.usage || {};
    rec.out += u.outputTokens || 0;
    steps.set(key, rec);
  }
  // 工具结果里的长数字串，用来抓「思考里只是复述工具输出」
  const toolNumbers = new Set();
  for (const r of recs) {
    if (r.type !== 'tool/result') continue;
    for (const m of (r.data.message.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(' ').matchAll(/\d{7,}/g)) toolNumbers.add(m[0]);
  }
  let think = 0, show = 0, out = 0, zeroThink = 0, fake = 0, echo = 0, rows = [];
  for (const [k, v] of steps) {
    think += v.think; show += v.show; out += v.out;
    if (!v.think) zeroThink++;
    if (v.ellipsis) fake++;
    rows.push('  第' + k.split(':')[1] + '步 思考 ' + String(v.think).padStart(5) + 'ch ｜ 正文 ' + String(v.show).padStart(5) + 'ch ｜ 工具 ' + v.calls + ' ｜ 输出 ' + v.out + 'tok' + (v.ellipsis ? ' ｜ ⚠省略号伪装' : ''));
  }
  for (const r of recs) {
    if (r.type !== 'assistant/message') continue;
    for (const b of (r.data.message.content || []).filter((c) => c.type === 'reasoning')) {
      const hits = [...String(b.text || '').matchAll(/\d{7,}/g)].filter((m) => toolNumbers.has(m[0]));
      if (hits.length) { echo++; if (echo === 1) rows.push('  ↳ 复述嫌疑首次出现于第' + r.data.step + '步：' + hits[0][0]); }
    }
  }
  const gates = [];
  for (const r of recs) if (r.type === 'tool/result') {
    const txt = (r.data.message.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    for (const m of txt.matchAll(/"op":"silence:gate"[^\n]*?"route":"([A-Z]+)"/g)) gates.push('step' + r.data.step + '→' + m[1]);
  }
  console.log('\n== 沉默体检 ==');
  console.log('步数 ' + steps.size + ' ｜ 思考合计 ' + think + 'ch ｜ 正文合计 ' + show + 'ch ｜ 输出 token ' + out);
  console.log('思考/正文比 ' + (show ? (think / show).toFixed(2) : '∞') + ' ｜ 零思考步 ' + zeroThink + ' ｜ 省略号伪装步 ' + fake + ' ｜ 复述工具数字的步 ' + echo);
  console.log('silence:gate 记录：' + (gates.length ? gates.join(', ') : '该会话没问过 gate'));
  rows.slice(0, 14).forEach((l) => console.log(l));
  console.log('\n读法：思考块＝0 才是真沉默（不产出推理）；思考多而正文少＝压住不出示；正文里出现省略号/空段＝伪装痕迹，persona 明令禁止。');
}
