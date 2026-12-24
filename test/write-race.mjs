#!/usr/bin/env node
// 并发写路径证据（可重跑）：多个子进程同时对同一文件 sum:write、同一 namespace mem:put；
// 再验证过期 expectedSha256 直接报 STATE_CONFLICT。所有状态在系统临时目录，不碰真实 ~/.dsh/sop。
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const IS_CHILD = process.argv[2] === 'child-sum' || process.argv[2] === 'child-mem';
const WRITERS = 12;
// 子进程必须沿用父进程注入的 SOP_*（同一个临时根目录），不能各自再建临时目录，
// 否则锁和 store 落在不同位置，等于没有并发。只有父进程准备环境。
const TMP = IS_CHILD ? null : mkdtempSync(join(tmpdir(), 'sop-write-race-'));
const HOME = IS_CHILD ? null : join(TMP, 'home');
const MEM = IS_CHILD ? null : join(HOME, 'mem.json');
const LAB = IS_CHILD ? null : join(TMP, 'lab.md');
const ENV = IS_CHILD ? null : { ...process.env, SOP_HOME: HOME, SOP_MEM: MEM, SOP_LOCK_DIR: join(HOME, 'locks'), SOP_NS: '' };
if (!IS_CHILD) {
  Object.assign(process.env, { SOP_HOME: HOME, SOP_MEM: MEM, SOP_LOCK_DIR: join(HOME, 'locks') });
  delete process.env.SOP_NS;
}
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const LAB_TEXT = ['# TMP 账本', '', '## 目标', '并发写路径证据。', '', '## 循环', '| n | H | 判据 | 预算 | 结果 | 证据 | 下一步 |', '|---|---|---|---|---|---|---|', '| 1 | H1 甲 | 数值 ≥2 | 1 pwsh | SUPPORTED | 3/1 | H2 |', '', '## 经验', '- 既有经验保留。', '', '## 纪律', '结构：状态→假设→判据。', ''].join('\n');

function runChild(mode, payload, resultFile) {
  return new Promise((resolve) => {
    // stdio 全部 ignore、结果写文件：某些受限宿主不允许被捕获的管道 stdio（Node 报 spawn EPERM）
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), mode, JSON.stringify(payload), resultFile], { env: ENV, stdio: 'ignore' });
    let spawnError = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, 60000);
    child.on('close', (code) => {
      clearTimeout(timer);
      let out = '', parsed = null;
      try { out = readFileSync(resultFile, 'utf8'); parsed = JSON.parse(out); } catch {}
      resolve({ code, out, err: spawnError, json: parsed });
    });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: '', err: String(e), json: null }); });
  });
}

async function childMain() {
  const mode = process.argv[2];
  const payload = JSON.parse(process.argv[3]);
  const resultFile = process.argv[4];
  const { run } = await import('../engine/api.mjs');
  let result;
  try {
    if (mode === 'child-sum') {
      const r = run('sum:write', payload);
      result = { ok: true, added: r.added, skippedDup: r.skippedDup, sha256Before: r.sha256Before, sha256After: r.sha256After };
    } else {
      const r = run('mem:op', payload);
      result = { ok: true, namespace: r.namespace, rev: r.rev, sha256: r.sha256 };
    }
  } catch (e) {
    result = { ok: false, err: String(e.message || e) };
    process.exitCode = 1;
  }
  writeFileSync(resultFile, JSON.stringify(result), 'utf8');
}

async function main() {
  mkdirSync(HOME, { recursive: true });
  writeFileSync(LAB, LAB_TEXT, 'utf8');
  const tag = randomBytes(6).toString('hex');
  const lines = Array.from({ length: WRITERS }, (_, i) => '- 并发经验 writer-' + i + ' ' + randomBytes(16).toString('hex') + ' ' + tag);
  const keys = Array.from({ length: WRITERS }, (_, i) => 'race-key-' + i + '-' + randomBytes(4).toString('hex'));

  // 同时起 sum 与 mem 两组子进程；组间独立文件，互不阻塞
  const sumJobs = lines.map((line, i) => runChild('child-sum', { file: LAB, section: '## 经验', lines: [line] }, join(TMP, 'sum-result-' + i + '.json')));
  const memJobs = keys.map((k, i) => runChild('child-mem', { op: 'put', namespace: 'race-ns', k, v: 'value-' + i + '-' + randomBytes(8).toString('hex') }, join(TMP, 'mem-result-' + i + '.json')));
  const sumResults = await Promise.all(sumJobs);
  const memResults = await Promise.all(memJobs);

  const finalText = readFileSync(LAB, 'utf8');
  const finalLines = finalText.split(/\r?\n/);
  const counts = lines.map((l) => finalLines.filter((x) => x === l).length);
  const present = counts.filter((c) => c >= 1).length;
  const duplicated = counts.filter((c) => c > 1).length;
  const lost = counts.filter((c) => c === 0).length;
  const sumFailures = sumResults.filter((r) => r.code !== 0 || !r.json || !r.json.ok).map((r) => r.json || { code: r.code, err: r.err.slice(0, 200) });
  const retained = finalText.includes('- 既有经验保留。');

  const { run } = await import('../engine/api.mjs');
  const list = run('mem:op', { op: 'list', namespace: 'race-ns', top: 100 });
  const missingKeys = keys.filter((k) => !list.keys.includes(k));
  const memCountOk = list.count === WRITERS;
  const memFailures = memResults.filter((r) => r.code !== 0 || !r.json || !r.json.ok).map((r) => r.json || { code: r.code, err: r.err.slice(0, 200) });
  const memPass = memCountOk && missingKeys.length === 0 && memFailures.length === 0 && list.rev === WRITERS;

  // 直接丢更新检测：当前哈希匹配 → 成功；用过期的 before 哈希 → STATE_CONFLICT 且文件不变
  const hBefore = sha(readFileSync(LAB, 'utf8'));
  let guard = null, stale = null;
  try { guard = run('sum:write', { file: LAB, section: '## 经验', lines: ['- guard 行 ' + randomBytes(8).toString('hex')], expectedSha256: hBefore }); }
  catch (e) { guard = { err: e.message }; }
  const hAfterGuard = sha(readFileSync(LAB, 'utf8'));
  const fileBeforeStale = readFileSync(LAB, 'utf8');
  try { run('sum:write', { file: LAB, section: '## 经验', lines: ['- stale 行 ' + randomBytes(8).toString('hex')], expectedSha256: hBefore }); }
  catch (e) { stale = e.message; }
  const fileAfterStale = readFileSync(LAB, 'utf8');
  const stalePass = !!stale && /STATE_CONFLICT/.test(stale) && stale.includes(hBefore) && stale.includes(hAfterGuard) && fileAfterStale === fileBeforeStale;
  const guardPass = !!guard && !guard.err && guard.sha256Before === hBefore && guard.sha256After === hAfterGuard;

  const pass = present === WRITERS && duplicated === 0 && lost === 0 && sumFailures.length === 0 && retained && memPass && stalePass && guardPass;
  const report = {
    writers: WRITERS,
    expected: WRITERS,
    present,
    duplicated,
    lost,
    pass,
    sumFailures,
    priorContentRetained: retained,
    mem: { writers: WRITERS, namespace: 'race-ns', expectedKeys: WRITERS, count: list.count, rev: list.rev, presentKeys: WRITERS - missingKeys.length, missingKeys, failures: memFailures, pass: memPass },
    expectedSha256: { guardPass, staleThrowsSTATE_CONFLICT: stalePass, error: stale ? stale.slice(0, 400) : null, unchangedAfterConflict: fileAfterStale === fileBeforeStale },
    tmp: TMP,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  process.exitCode = pass ? 0 : 1;
}

if (IS_CHILD) await childMain();
else await main();
