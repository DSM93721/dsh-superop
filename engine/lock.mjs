// lock: 跨进程互斥 —— 独占创建（open 'wx'）锁文件，短暂重试，超时或陈旧锁回收。
// 锁文件只落在独立 locks 目录：绝不写进用户文档旁边。
import { openSync, closeSync, readFileSync, writeFileSync, unlinkSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';

// 数据根目录与 cite.mjs 的 mem 存储保持一致：SOP_HOME 优先；只设 SOP_MEM 时取它的目录
export function dataDir() {
  if (process.env.SOP_HOME) return process.env.SOP_HOME;
  if (process.env.SOP_MEM) return dirname(process.env.SOP_MEM);
  return join(homedir(), '.dsh', 'sop');
}
export function lockDir() { return process.env.SOP_LOCK_DIR || join(dataDir(), 'locks'); }
export function lockPath(target) {
  const key = createHash('sha256').update(String(target)).digest('hex').slice(0, 40);
  return join(lockDir(), key + '.lock');
}
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const envInt = (v, d) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };

// 仅同步函数；sum:write / mem:put 都是快速读改写，不支撑异步回调。
export function withLock(target, fn, opts = {}) {
  const waitMs = opts.waitMs ?? envInt(process.env.SOP_LOCK_WAIT_MS, 15000);
  const staleMs = opts.staleMs ?? envInt(process.env.SOP_LOCK_STALE_MS, 30000);
  const dir = lockDir();
  mkdirSync(dir, { recursive: true });
  const path = lockPath(target);
  const token = process.pid + ':' + Date.now() + ':' + randomBytes(8).toString('hex');
  const started = Date.now();
  let fd = null;
  let lastStale = null;
  for (;;) {
    try {
      fd = openSync(path, 'wx');
      try {
        writeFileSync(fd, JSON.stringify({ token, pid: process.pid, target: String(target), at: new Date().toISOString() }), 'utf8');
      } catch (we) {
        try { closeSync(fd); } catch {}
        try { unlinkSync(path); } catch {}
        throw we;
      }
      break;
    } catch (e) {
      if (e && e.code !== 'EEXIST') throw e;
      // 陈旧锁回收：两次观测 mtime 一致且超龄才删，降低误删新锁的概率
      try {
        const st = statSync(path);
        const age = Date.now() - st.mtimeMs;
        if (age > staleMs) {
          if (lastStale && lastStale.mtimeMs === st.mtimeMs) {
            try { unlinkSync(path); } catch {}
            lastStale = null;
            continue;
          }
          lastStale = { mtimeMs: st.mtimeMs };
        }
      } catch { /* 锁刚被释放：下一轮直接抢 */ }
      if (Date.now() - started >= waitMs) {
        const err = new Error('LOCK_TIMEOUT: could not acquire lock ' + path + ' within ' + waitMs + 'ms (another process holds it; staleMs=' + staleMs + ')');
        err.code = 'LOCK_TIMEOUT';
        throw err;
      }
      sleep(8 + Math.floor(Math.random() * 20));
    }
  }
  try {
    return fn();
  } finally {
    try { closeSync(fd); } catch {}
    try {
      const cur = readFileSync(path, 'utf8');
      if (cur.includes(token)) unlinkSync(path);
    } catch {}
  }
}
