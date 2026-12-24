// 发布前隐私扫描：对每个待发布文件跑自家 priv:scan，再叠加"形状"禁项。
// 重要：这里只写**形状**，绝不写具体主机名/用户名/令牌值——否则扫描器自己就成了泄漏源（发生过）。
// 你私有环境的字符串请放环境变量，别提交进仓库：SOP_SCAN_EXTRA="your-host,your-user,C:\\Users\\you"
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../engine/api.mjs';

const root = process.argv[2] || '.';

// 发布集：手写清单，避免 git add . 把本机运行态带出去
const INCLUDE = ['README.md', 'README.zh.md', 'CHANGELOG.md', 'package.json', 'cordis.patch.yml', 'icon.svg',
  '.gitignore', '.gitattributes', 'LICENSE', 'lib/index.js', 'bin/sop.mjs',
  'engine/api.mjs', 'engine/logic.mjs', 'engine/mathx.mjs', 'engine/cite.mjs', 'engine/lock.mjs', 'engine/code.mjs', 'engine/lang.mjs',
  'engine/priv.mjs', 'engine/silence.mjs', 'engine/sum.mjs', 'engine/telemetry.mjs', 'engine/web.mjs',
  'locale/en.json', 'locale/zh.json',
  'docs/PRIVACY.md', 'docs/NOISE.md', 'docs/EFFORT.md', 'docs/EFFORT.zh.md',
  'test/contract.mjs', 'test/schema-check.mjs', 'test/prune-check.mjs', 'test/bench.mjs',
  'test/session-check.cjs', 'test/effort-battery.mjs', 'test/privacy-scan.mjs', 'test/write-race.mjs', 'test/write-path.test.mjs',
  'test/fixtures/sample-lab.md', 'test/fixtures/tokset.json'];

// 明确不发布的东西（本机运行态与私有测试件），命中即报
const NEVER = ['engine/mem.json', 'test/headless-model.patch.yml'];

const SHAPES = [
  [/^.*\bghp_[A-Za-z0-9]{16,}\b.*$/, 'GitHub PAT (ghp_)'],
  [/^.*\bgithub_pat_[A-Za-z0-9_]{16,}\b.*$/, 'GitHub fine-grained token'],
  [/^.*\bgh[ousnp]_[A-Za-z0-9]{16,}\b.*$/, 'GitHub 其它令牌'],
  [/^.*\bsk-[A-Za-z0-9]{20,}\b.*$/, 'sk- 形态令牌（合成样本可加 // allowlist 注释后忽略）'],
  [/^.*\bBearer\s+[A-Za-z0-9_\-\.]{20,}\b.*$/, 'Authorization 头里的凭据'],
  [/^.*eyJ[A-Za-z0-9_\-]{16,}\.eyJ.*$/, 'JWT'],
  [/^.*-----BEGIN [A-Z ]*PRIVATE KEY-----.*$/, '私钥'],
  [/^(?!.*C:Users).*/i, '占位：不应命中'], // 见下 USER_PATH
];

// 本机路径形状：允许 <you>/<demo> 这类占位，真实用户名要报
const USER_PATH = /[\\/](?:Users|Home|home)[\\/](?!(?:<[^>]+>|demo|you|user|name)\b)[A-Za-z0-9._-]{3,}/g;

const extra = (process.env.SOP_SCAN_EXTRA || '').split(',').map((s) => s.trim()).filter(Boolean);
if (extra.length) console.log('额外私有串：' + extra.length + ' 项（来自 SOP_SCAN_EXTRA，不落盘）');

let files = 0, flagged = 0;
for (const rel of INCLUDE) {
  const p = join(root, rel);
  if (!existsSync(p)) { console.log('- 缺失 ' + rel); continue; }
  const txt = readFileSync(p, 'utf8');
  files++;
  const problems = [];
  if (NEVER.includes(rel)) problems.push('该文件被标记为永不发布');
  for (const [re, why] of SHAPES) { const m = re.exec(txt); if (m && !why.startsWith('占位')) problems.push(why + ' «' + m[0].trim().slice(0, 28) + '»'); }
  for (const m of txt.matchAll(USER_PATH)) {
    const line = txt.slice(0, m.index).split('\n').length;
    problems.push('疑似真实本机路径 L' + line + ' «' + m[0].slice(0, 30) + '»');
  }
  for (const s of extra) { if (txt.includes(s)) problems.push('命中你的私有串：' + s.slice(0, 12) + '…'); }
  let scan = null;
  try { scan = run('priv:scan', { text: txt }); } catch (e) { scan = { err: String(e.message).slice(0, 50) }; }
  if (scan && scan.blocked) problems.push('priv:scan blocked=true（合成样本可接受，真实凭据不行）');
  if (problems.length) {
    flagged++;
    console.log('⚠ ' + rel);
    problems.forEach((x) => console.log('    · ' + x));
    if (scan && scan.hits) scan.hits.slice(0, 5).forEach((h) => console.log('      priv:scan: ' + (h.id || h.kind || '?')));
  } else {
    console.log('✓ ' + rel + '  (' + txt.length + 'B)');
  }
}
console.log('\n扫描 ' + files + ' 个文件，需人工确认 ' + flagged + ' 个');
process.exit(flagged ? 3 : 0);
