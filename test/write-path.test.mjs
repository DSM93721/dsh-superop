// 写路径离线自测：命名空间隔离、ifRev/sha256 乐观并发、sum:write 哈希核对、锁超时/陈旧回收、dry 不落盘。
// 全部数据在系统临时目录下，不触碰真实 ~/.dsh/sop 或仓库 LAB.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, utimesSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const TMP = mkdtempSync(join(tmpdir(), 'sop-write-path-'));
const HOME = join(TMP, 'home');
const MEM = join(HOME, 'mem.json');
const LAB = join(TMP, 'lab.md');
process.env.SOP_HOME = HOME;
process.env.SOP_MEM = MEM;
delete process.env.SOP_NS;
delete process.env.SOP_LOCK_WAIT_MS;
delete process.env.SOP_LOCK_STALE_MS;
delete process.env.SOP_LOCK_DIR;

const { mem } = await import('../engine/cite.mjs');
const { run } = await import('../engine/api.mjs');
const { withLock, lockPath, lockDir } = await import('../engine/lock.mjs');
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const LAB_TEXT = ['# TMP 账本', '', '## 目标', '判据示例。', '', '## 循环', '| n | H | 判据 | 预算 | 结果 | 证据 | 下一步 |', '|---|---|---|---|---|---|---|', '| 1 | H1 甲 | 数值 ≥2 | 1 pwsh | SUPPORTED | 3/1 | H2 |', '', '## 经验', '- 旧经验保留。', '', '## 纪律', '结构：状态→假设→判据。', ''].join('\n');
const freshLab = () => { writeFileSync(LAB, LAB_TEXT, 'utf8'); return sha(readFileSync(LAB, 'utf8')); };

test('legacy mem.json remains the default store (backward compatible)', () => {
  mkdirSync(HOME, { recursive: true });
  writeFileSync(MEM, JSON.stringify({ rev: 2, items: [{ k: 'old', v: 'legacy-value', tags: [], rev: 1 }] }), 'utf8');
  const got = mem('get', { k: 'old' });
  assert.equal(got.namespace, 'default');
  assert.equal(got.item.v, 'legacy-value');
  const put = mem('put', { k: 'legacy2', v: 'x' });
  assert.equal(put.namespace, 'default');
  assert.equal(put.rev, 3);
  assert.equal(put.sha256, sha(readFileSync(MEM, 'utf8')));
  assert.equal(JSON.parse(readFileSync(MEM, 'utf8')).items.length, 2);
});

test('namespaces are isolated (items/rev) and store uses safe filenames', () => {
  const a = mem('put', { namespace: 'alpha', k: 'same', v: 'alpha-unique-value' });
  const b = mem('put', { namespace: 'beta', k: 'same', v: 'beta-unique-value' });
  assert.equal(a.namespace, 'alpha'); assert.equal(b.namespace, 'beta');
  assert.equal(a.rev, 1); assert.equal(b.rev, 1);
  assert.equal(mem('get', { namespace: 'alpha', k: 'same' }).item.v, 'alpha-unique-value');
  assert.equal(mem('get', { namespace: 'beta', k: 'same' }).item.v, 'beta-unique-value');
  assert.equal(mem('list', { namespace: 'alpha' }).count, 1);
  assert.equal(mem('search', { namespace: 'alpha', q: 'alpha-unique-value' }).hits.some((h) => h.k === 'same'), true);
  assert.equal(mem('search', { namespace: 'beta', q: 'alpha-unique-value' }).hits.some((h) => h.k === 'same'), false);
  assert.notEqual(a.sha256, b.sha256);
  // 恶意/怪字符命名空间也必须只是 mem-ns 目录里的一个安全文件
  const weird = mem('put', { namespace: '../../evil ns', k: 'k', v: 'v' });
  assert.equal(weird.namespace, '../../evil ns');
  assert.equal(mem('get', { namespace: '../../evil ns', k: 'k' }).item.v, 'v');
  const nsDir = join(HOME, 'mem-ns');
  const files = readdirSync(nsDir);
  assert.ok(files.length >= 3);
  assert.ok(files.every((f) => /^[A-Za-z0-9._-]+\.json$/.test(f) && !f.includes('..')));
  assert.equal(existsSync(join(TMP, 'evil ns')), false);
});

test('SOP_NS env selects default namespace, explicit args.namespace overrides env', () => {
  process.env.SOP_NS = 'env-ns';
  try {
    const p = mem('put', { k: 'ek', v: 'env' });
    assert.equal(p.namespace, 'env-ns');
    assert.equal(p.rev, 1);
    assert.equal(mem('get', { k: 'ek' }).namespace, 'env-ns');
    const over = mem('put', { namespace: 'arg-ns', k: 'ok', v: 'arg' });
    assert.equal(over.namespace, 'arg-ns');
    assert.equal(mem('get', { namespace: 'arg-ns', k: 'ok' }).item.v, 'arg');
    assert.equal(mem('list', {}).keys.includes('ok'), false);
    // 旧默认 mem.json 不受命名空间写入影响
    assert.equal(JSON.parse(readFileSync(MEM, 'utf8')).items.some((x) => x.k === 'ek' || x.k === 'ok'), false);
  } finally { delete process.env.SOP_NS; }
});

test('mem:put ifRev enforces optimistic concurrency with STATE_CONFLICT actual/expected', () => {
  const first = mem('put', { namespace: 'ifrev', k: 'a', v: 1 });
  const second = mem('put', { namespace: 'ifrev', k: 'b', v: 2, ifRev: first.rev });
  assert.equal(second.rev, first.rev + 1);
  const before = readFileSync(join(HOME, 'mem-ns', readdirSync(join(HOME, 'mem-ns')).find((f) => f.startsWith('ifrev-'))), 'utf8');
  let err;
  try { mem('put', { namespace: 'ifrev', k: 'c', v: 3, ifRev: first.rev }); } catch (e) { err = e; }
  assert.ok(err, 'stale ifRev must throw');
  assert.match(err.message, /STATE_CONFLICT/);
  assert.match(err.message, new RegExp('expected rev ' + first.rev));
  assert.match(err.message, new RegExp('actual rev ' + second.rev));
  assert.equal(readFileSync(join(HOME, 'mem-ns', readdirSync(join(HOME, 'mem-ns')).find((f) => f.startsWith('ifrev-'))), 'utf8'), before, 'conflict must not modify store');
});

test('sum:write returns sha256Before/After, accepts matching expectedSha256, rejects stale with STATE_CONFLICT', () => {
  const h0 = freshLab();
  const r1 = run('sum:write', { file: LAB, section: '## 经验', lines: ['- 第一条新经验 abc123'], expectedSha256: h0 });
  assert.equal(r1.added, 1);
  assert.equal(r1.sha256Before, h0);
  assert.equal(r1.sha256After, sha(readFileSync(LAB, 'utf8')));
  const h1 = r1.sha256After;
  // 匹配当前哈希则成功
  const r2 = run('sum:write', { file: LAB, section: '## 经验', lines: ['- 第二条新经验 def456'], expectedSha256: h1 });
  assert.equal(r2.added, 1);
  assert.equal(r2.sha256Before, h1);
  assert.equal(r2.sha256After, sha(readFileSync(LAB, 'utf8')));
  // 过期哈希 = 直接丢更新检测：抛 STATE_CONFLICT，文件不动
  const before = readFileSync(LAB, 'utf8');
  let err;
  try { run('sum:write', { file: LAB, section: '## 经验', lines: ['- 不应写进去 xyz789'], expectedSha256: h1 }); } catch (e) { err = e; }
  assert.ok(err, 'stale expectedSha256 must throw');
  assert.match(err.message, /STATE_CONFLICT/);
  assert.match(err.message, new RegExp('expected ' + h1));
  assert.match(err.message, new RegExp('actual ' + r2.sha256After));
  assert.equal(readFileSync(LAB, 'utf8'), before);
});

test('dry=true with stale expectedSha256 neither throws nor writes nor creates a lock', () => {
  const h0 = freshLab();
  const lockFilesBefore = existsSync(lockDir()) ? readdirSync(lockDir()).length : 0;
  const r = run('sum:write', { file: LAB, section: '## 经验', lines: ['- dry 行 qwe987'], dry: true, expectedSha256: '0'.repeat(64) });
  assert.equal(r.dry, true);
  assert.equal(r.added, 1);
  assert.equal(readFileSync(LAB, 'utf8').includes('qwe987'), false);
  assert.equal(r.sha256Before, h0);
  assert.equal(r.sha256Before, h0);
  assert.equal(r.sha256After, sha(readFileSync(LAB, 'utf8').replace('- 旧经验保留。\n', '- 旧经验保留。\n- dry 行 qwe987\n')));
  const lockFilesAfter = existsSync(lockDir()) ? readdirSync(lockDir()).length : 0;
  assert.equal(lockFilesAfter, lockFilesBefore, 'dry run must not create lock files');
});

test('locks live in the lock namespace, time out bounded, and stale locks are reclaimed', () => {
  freshLab();
  const sumLock = lockPath('sum:write:' + resolve(LAB));
  assert.equal(dirname(sumLock), lockDir());
  assert.ok(lockDir().startsWith(HOME));
  run('sum:write', { file: LAB, section: '## 经验', lines: ['- 锁路径检查 line111'] });
  assert.equal(existsSync(sumLock), false, 'lock released after write');
  assert.equal(existsSync(join(TMP, 'lab.md.lock')), false);
  // 超时：同进程重入抢锁有界失败
  const nested = withLock('nested-test', () => {
    let e;
    const t0 = Date.now();
    try { withLock('nested-test', () => 'never', { waitMs: 80, staleMs: 60000 }); } catch (x) { e = x; }
    return { e, ms: Date.now() - t0 };
  });
  assert.ok(nested.e && nested.e.code === 'LOCK_TIMEOUT', 'nested acquisition must time out');
  assert.match(nested.e.message, /LOCK_TIMEOUT/);
  assert.ok(nested.ms >= 60 && nested.ms < 5000, 'timeout should be bounded, got ' + nested.ms + 'ms');
  assert.equal(withLock('nested-test', () => 'after', { waitMs: 500 }), 'after');
  // 陈旧锁：手工造一个超龄锁文件，withLock 应回收并成功
  mkdirSync(lockDir(), { recursive: true });
  const lp = lockPath('stale-test');
  writeFileSync(lp, JSON.stringify({ token: 'dead-process', pid: 999999 }), 'utf8');
  const old = new Date(Date.now() - 60000);
  utimesSync(lp, old, old);
  const t0 = Date.now();
  assert.equal(withLock('stale-test', () => 'reclaimed', { waitMs: 2000, staleMs: 1000 }), 'reclaimed');
  assert.ok(Date.now() - t0 < 2000, 'stale lock must be reclaimed quickly');
  assert.equal(existsSync(lp), false);
});

test('state shape stays backward compatible', () => {
  const r = run('sum:write', { file: LAB, section: '## 经验', lines: ['- 兼容字段检查 compat555'] });
  for (const k of ['section', 'style', 'startLine', 'endLine', 'insertAtLine', 'added', 'replaced', 'skippedDup', 'dry', 'sectionLinesAfter', 'written', 'skips', 'verify', 'sha256Before', 'sha256After']) assert.ok(k in r, 'missing ' + k);
  const lst = run('mem:op', { op: 'list', namespace: 'alpha' });
  for (const k of ['namespace', 'rev', 'count', 'keys']) assert.ok(k in lst, 'missing ' + k);
});

test('DSH plugin injects exec.agent.id into mem:op (single and jobs) and respects explicit namespace', async () => {
  const plugin = await import('../lib/index.js');
  let def = null;
  plugin.apply({ tools: { register: (d) => { def = d; return () => {}; } } });
  const execA = { agent: { id: 'session-A' } };
  const one = await def.execute({ op: 'mem:op', args: { op: 'put', k: 'tool-key', v: 'from-A' } }, execA);
  assert.equal(one.results[0].ok, true);
  assert.equal(one.results[0].v.namespace, 'session-A');
  // jobs 批量内同样注入；显式 namespace 不被覆盖
  const batch = await def.execute({ jobs: [
    { op: 'mem:op', args: { op: 'put', k: 'tool-key2', v: 'from-A2' } },
    { op: 'mem:op', args: { op: 'put', namespace: 'explicit-ns', k: 'tool-key3', v: 'explicit' } },
  ] }, execA);
  assert.equal(batch.failed, 0);
  assert.equal(batch.results[0].v.namespace, 'session-A');
  assert.equal(batch.results[1].v.namespace, 'explicit-ns');
  // 另一个会话看不到 session-A 的条目
  const other = await def.execute({ op: 'mem:op', args: { op: 'list' } }, { agent: { id: 'session-B' } });
  assert.equal(other.results[0].v.namespace, 'session-B');
  assert.equal(other.results[0].v.count, 0);
  // 没有 agent（非会话调用）时保持旧默认 mem.json
  const legacy = await def.execute({ op: 'mem:op', args: { op: 'list' } }, {});
  assert.equal(legacy.results[0].v.namespace, 'default');
  assert.ok(legacy.results[0].v.count >= 2, 'legacy mem.json items must remain visible without exec.agent');
});

test.after(() => { try { rmSync(TMP, { recursive: true, force: true }); } catch {} });
