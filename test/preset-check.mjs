// 预设组合体检：解析 cordis.patch.yml，逐行校验挂载形状与 `!!js` 表达式，不启动宿主、不调用模型。
// 内置预设的子行只在「会话选择该模式」时才校验 config（见 0.2.1 的 tool-fs-search 事故），
// 这个脚本把同一批校验提前到改文件之后：行 id 齐不齐、必填键在不在、包名能不能解析、表达式会不会抛。
//
// 需要能读 app.asar 的运行时（普通 node 读不了；DSH 的包都在归档里）：
//   powershell: $env:ELECTRON_RUN_AS_NODE='1'; Start-Process -FilePath "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe" `
//               -ArgumentList '"<绝对路径>\test\preset-check.mjs"' -NoNewWindow -Wait `
//               -RedirectStandardOutput out.txt -RedirectStandardError err.txt
//   bash      : ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" test/preset-check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const patchPath = path.join(pkgDir, 'cordis.patch.yml');
const rows = [];
const T = (k, ok, d = '') => rows.push([k, ok === 'skip' ? 'SKIP' : ok ? 'PASS' : 'FAIL', String(d).slice(0, 160)]);

// --- 1. 找到 DSH 安装锚点并加载 yaml ------------------------------------------------
const exeAnchor = path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh');
const anchor = (() => {
  const argvIdx = process.argv.indexOf('--anchor');
  const c = [argvIdx > -1 ? process.argv[argvIdx + 1] : '', process.env.DSH_INSTALL_DIR || '', exeAnchor];
  for (const a of c) { try { if (a && fs.existsSync(path.join(a, 'package.json'))) return path.resolve(a); } catch { } }
  return '';
})();
T('anchor', !!anchor, anchor || 'DSH 安装目录找不到（设 DSH_INSTALL_DIR 或传 --anchor）');
if (!anchor) { report(); }
const req = createRequire(path.join(anchor, 'package.json'));
const yv = req('js-yaml/package.json').version;
const yaml = req('js-yaml');
T('js-yaml', !!yaml && typeof yaml.load === 'function', yv);
const nmDir = path.resolve(anchor, '..', '..');

// 与 cordis-plugin-loader 的 !!js 同一套解析：显式 tag → { __jsExpr }，取值时再 eval。
const JsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (d) => ({ __jsExpr: d }) });
// 实测：`new yaml.Schema({ inherit, explicit })` 会丢掉隐式类型（`true` 变成字符串 "true"），
// schema 校验于是成片假失败。必须用 `.extend()`，并在下面断言布尔/数字真的解析成了布尔/数字。
const SCHEMA = yaml.DEFAULT_SCHEMA.extend({ explicit: [JsType] });
// 断言解析器没骗人：布尔/数字仍解析成原类型（用 .extend 之前这里全是字符串）。
const yprobe = yaml.load('flag: true\nnum: 7\n', { schema: SCHEMA });
T('yaml-types-real', yprobe.flag === true && yprobe.num === 7, JSON.stringify(yprobe));
const loadPatch = (file) => yaml.load(fs.readFileSync(file, 'utf8'), { schema: SCHEMA });

// --- 2. 补丁结构 -------------------------------------------------------------------
let patch;
try { patch = loadPatch(patchPath); T('yaml-parse', Array.isArray(patch)); } catch (e) { T('yaml-parse', false, e.message); }
if (!Array.isArray(patch)) report();
const inserted = patch[0] && patch[0].insert ? patch[0].insert : [];
const byId = Object.fromEntries(inserted.map((r) => [r.id, r]));
T('rows-inserted', inserted.length === 7 && !!byId['tool-superop'] && !!byId['tool-rel-0'] && !!byId['tool-control'] && !!byId['tool-blackboard'] && !!byId['tool-algedonic'] && !!byId['tool-outcome-typing'] && !!byId['preset-soploop'], inserted.map((r) => r.id).join(','));
T('falsify-removed', !byId['preset-falsify'] && !inserted.some((r) => r?.config?.id === 'falsify'), inserted.map((r) => r.id).join(','));
// sop 是 Host 行，预设靠继承看到它；漏了这行 = 所有预设都没有 sop。
T('sop-host-row-first', inserted[0] && inserted[0].id === 'tool-superop' && /^\.\/lib\/index\.js$/.test(String(inserted[0].name)), inserted[0] && inserted[0].name);
T('rel-host-row-present', byId['tool-rel-0'] && /^\.\/lib\/rel\/index\.js$/.test(String(byId['tool-rel-0'].name)), byId['tool-rel-0'] && byId['tool-rel-0'].name);
T('control-host-row-present-default-off', byId['tool-control'] && /^\.\/lib\/control\/index\.js$/.test(String(byId['tool-control'].name)) && byId['tool-control'].config?.enabled === false, byId['tool-control'] && byId['tool-control'].name);
T('blackboard-host-row-present-default-off', byId['tool-blackboard'] && /^\.\/lib\/blackboard\/index\.js$/.test(String(byId['tool-blackboard'].name)) && byId['tool-blackboard'].config?.enabled === false, byId['tool-blackboard'] && byId['tool-blackboard'].name);

const presets = ['preset-soploop'].map((id) => ({ id, cfg: (byId[id] || {}).config })).filter((p) => p.cfg);
T('presets-declared', presets.length === 1 && presets[0].id === 'preset-soploop', presets.map((p) => p.id).join(','));

// 展平：group 行的子行也算进来（前缀 group/id）。
const flatten = (list, prefix = '') => (list || []).flatMap((r) => (r.group ? flatten(r.config, prefix + r.id + '/') : [[prefix + r.id, r]]));
const soploopFlat = flatten(byId['preset-soploop']?.config?.plugins);
const personaText = (soploopFlat.find(([id]) => id.split('/').pop() === 'persona')?.[1]?.config?.prefix) || '';
const methodTerms = ['自由联想', '大目标', '小目标', '成本最低', '反馈最快', '跨子项目', '并行', '插件代码', '## 经验'];
T('soploop/difficult-problem-methodology', methodTerms.every((term) => personaText.includes(term)), `terms=${methodTerms.join(',')}`);
const nonSerialPhrase = '这里的“先做”不等于串行做完一个子项目才开下一个';
T('soploop/parallel-portfolio-not-serial', personaText.includes(nonSerialPhrase), nonSerialPhrase);
const evidenceTerms = ['组件修复通过≠总体目标或效果门槛通过', '机器审计', '子会话日志', '反例测试', 'fresh验证者'];
T('soploop/evidence-scope-discipline', evidenceTerms.every((term) => personaText.includes(term)), `terms=${evidenceTerms.join(',')}`);
const componentFixPhrase = '组件修复通过≠总体目标或效果门槛通过';
T('soploop/component-fix-not-goal-success', personaText.includes(componentFixPhrase), componentFixPhrase);
const userFacingTerms = ['对外表达', '先直接说“是什么、得到了什么、现在能做什么”', '肯定句', '只有技术或事实必要', '不用空泛保守代替答案'];
T('soploop/user-facing-affirmative-style', userFacingTerms.every((term) => personaText.includes(term)), `terms=${userFacingTerms.join(',')}`);
const affirmativePhrase = '确定就说确定，不确定就明确说“不确定”并给关键理由，不用空泛保守代替答案';
T('soploop/affirmative-not-vague-hedging', personaText.includes(affirmativePhrase), affirmativePhrase);
const finalHandoffTerms = ['最终交接（P48/P49实测回写）', '一句明确建议或判断', '证据边界和下一步', '不要让“不保证/不排除/不能确认/请你决定”吞掉结论', '不能替代下级在最终消息里明确表态'];
T('soploop/final-handoff-commitment', finalHandoffTerms.every((term) => personaText.includes(term)), `terms=${finalHandoffTerms.join(',')}`);
const insufficientEvidenceCommitment = '若证据确实不足，用肯定句明确说“现在不能决定，缺X，需向Y补取”，这也是承诺';
T('soploop/insufficient-evidence-still-commitment', personaText.includes(insufficientEvidenceCommitment), insufficientEvidenceCommitment);
const webSearchRuleTerms = ['SOP `web:*` 的 Bing 结果常偏国内', 'GitHub 可先试国内可达路线或缓存/CDN镜像', '内置的 `web_search`/fetch（DeepSeek 自带）', '不要反复打同一个失败域名', '区分来源原文与自己的推断'];
T('soploop/web-source-routing', webSearchRuleTerms.every((term) => personaText.includes(term)), webSearchRuleTerms.join(','));
const externalFirstTerms = ['外部先行', '超过 5 分钟', '已有最强基线', '会改变哪个决定', 'TSB-AD/TSB-UAD/TimeEval', '角色分化', '信息价值', '决策级'];
T('soploop/external-first-research-discipline', externalFirstTerms.every((term) => personaText.includes(term)), externalFirstTerms.join(','));

// --- 3. 包名可解析 -----------------------------------------------------------------
const resolveName = (name) => {
  if (name === 'cordis:group' || name === 'cordis:include' || name.startsWith('cordis:')) return 'skip';
  if (name.startsWith('./') || name.startsWith('../')) return fs.existsSync(path.resolve(pkgDir, name)) ? 'ok' : 'missing-file';
  try { req.resolve(name + '/package.json'); return 'ok'; } catch { }
  try { req.resolve(name); return 'ok'; } catch { }
  const pkg = name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0];
  try {
    const dir = path.dirname(req.resolve(pkg + '/package.json'));
    const sub = name.slice(pkg.length + 1);
    if (!sub) return 'ok';
    for (const c of [sub + '.js', sub + '.mjs', path.join(sub, 'index.js'), sub]) {
      if (fs.existsSync(path.join(dir, c))) return 'ok';
    }
    return 'unresolved-subpath';
  } catch { }
  return 'unresolved';
};

// --- 4. 必填 config（0.3.0-rc.4 起这几个没有默认值）---------------------------------
const REQUIRED = {
  'tool-fs-search': ['sampleOverCapGlobResults'],
  'tool-todo': ['allowParallelInProgress'],
  'plan-mode': ['section'],
  'tool-subagent': ['provider'],
};

// --- 5. `!!js` 求值：照搬 loader 的 `new Function('ctx','expr','with(ctx){eval(expr)}')` ---
const evaluate = new Function('ctx', 'expr', `
  with (ctx) {
    return eval(expr)
  }
`);
const mkCtx = (withProfile) => {
  const pc = withProfile ? { installAnchor: path.join(anchor, 'package.json'), dir: path.resolve(anchor, '..', '..', '..', '..', '..') } : null;
  const base = { baseUrl: 'file:///' + patchPath.replace(/\\/g, '/'), platform: process.platform };
  const obj = { ...base, get: (n) => (n === 'profileContext' ? pc : base[n]) };
  return new Proxy(obj, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' && k !== 'ctx' ? undefined : t[k]) });
};
const walkExpr = (value, at, out) => {
  if (value && typeof value === 'object' && typeof value.__jsExpr === 'string') out.push([at, value.__jsExpr]);
  else if (Array.isArray(value)) value.forEach((v, i) => walkExpr(v, `${at}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walkExpr(v, `${at}.${k}`, out);
  return out;
};

// --- 6. 与内置 cordis（创造）预设逐行对齐 ------------------------------------------
const shippedCordis = path.join(nmDir, '@deepseek-ai', 'dsh-web-app', 'presets', 'cordis.patch.yml');
let cordisIds = [], cordisFlat = [];
try {
  const sp = loadPatch(shippedCordis);
  const decl = (sp[0] && sp[0].insert ? sp[0].insert : []).find((r) => r.config && r.config.id === 'cordis');
  cordisFlat = flatten(decl.config.plugins);
  cordisIds = cordisFlat.map(([id]) => id.split('/').pop());
  T('shipped-cordis-read', cordisIds.length > 0, `${cordisIds.length} rows`);
} catch (e) { T('shipped-cordis-read', false, e.message); }

for (const preset of presets) {
  const flat = flatten(preset.cfg.plugins);
  const names = flat.map(([id, r]) => [id, r.name]);
  const bad = names.filter(([, n]) => resolveName(n) !== 'ok').map(([id, n]) => `${id}=${resolveName(n)}`);
  T(`${preset.id}/names`, bad.length === 0, bad.join(' '));
  const miss = [];
  for (const [id, r] of flat) {
    const leaf = id.split('/').pop();
    for (const k of REQUIRED[leaf] || []) if (!r.config || !(k in r.config)) miss.push(`${id}.${k}`);
    if (!r.config && REQUIRED[leaf]) miss.push(`${id}=<no config>`);
  }
  T(`${preset.id}/required-config`, miss.length === 0, miss.join(' '));
  if (preset.id === 'preset-soploop') {
    // 0.2.9 live failure: soploop's spawn tool had no maxDepth, so the Host default (1) blocked
    // a depth-1 coordinator from spawning depth-2 roles. Keep this pinned to the runtime value.
    const sub = flat.find(([id]) => id === 'tool-subagent' || id.endsWith('/tool-subagent'));
    const md = sub && sub[1].config && sub[1].config.maxDepth;
    T('soploop/subagent-maxdepth-2', md === 2, sub ? `maxDepth=${JSON.stringify(md)}` : 'missing tool-subagent row');
  }
  const exprs = walkExpr(preset.cfg.plugins, preset.id, []);
  let threw = [];
  for (const [at, expr] of exprs) for (const wp of [true, false]) {
    try { evaluate(mkCtx(wp), expr); } catch (e) { threw.push(`${at}[profile=${wp}] ${e.message}`); }
  }
  T(`${preset.id}/js-expr`, threw.length === 0, `${exprs.length} exprs :: ` + threw.slice(0, 2).join(' | '));
  if (preset.id === 'preset-soploop') {
    const persona = flat.find(([id]) => id === 'persona' || id.endsWith('/persona'));
    const prefix = persona && persona[1] && persona[1].config && persona[1].config.prefix || '';
    T('soploop/long-context-verifier-rule', prefix.includes('长上下文结论复核') && prefix.includes('全新 `subagent`') && prefix.includes('未独立复核'), 'requires a fresh subagent, original-source checks, and an explicit unverified fallback');
  }
  if (preset.id === 'preset-soploop') {
    const have = new Set(flat.map(([id]) => id.split('/').pop()));
    const absent = cordisIds.filter((c) => !have.has(c));
    T('creator-parity', absent.length === 0, 'cordis 有而 soploop 无: ' + absent.join(','));
    // 结构对齐：同名行的 name / isolate / group / disabled 表达式 / config 键集合要一致。
    // persona 的 prefix 有意不同（这里是证伪循环，不是「帮用户改 Harness」），只比键名。
    const mine = new Map(flat);
    const drift = [];
    // maxDepth on the spawn `tool-subagent` row is an intentional difference: SOP Loop raises it
    // to 2 so a depth-1 coordinator can spawn roles; the shipped cordis preset keeps the Host default.
    const shape = (r) => JSON.stringify([r.name, r.group === true, r.isolate || null, r.disabled && r.disabled.__jsExpr ? 'js:' + r.disabled.__jsExpr : (r.disabled ?? null), r.config && !Array.isArray(r.config) ? Object.keys(r.config).filter((k) => k !== 'maxDepth').sort() : null]);
    for (const [id, cr] of cordisFlat) {
      const mr = mine.get(id);
      if (!mr) { drift.push(`${id}=<缺失>`); continue; }
      if (shape(cr) !== shape(mr)) drift.push(`${id}: ${shape(cr)} vs ${shape(mr)}`);
    }
    T('creator-shape-parity', drift.length === 0, drift.slice(0, 3).join(' ; '));
    const sf = flat.find(([id]) => id === 'skill-filesystem' || id.endsWith('/skill-filesystem'));
    if (!sf) { T('dsh-doc-skill', false, 'soploop 未挂 skill-filesystem'); continue; }
    let dirs = [];
    try { dirs = (evaluate(mkCtx(true), sf[1].config.customSkillDirs.__jsExpr) || []); } catch (e) { T('dsh-doc-skill', false, e.message); }
    const ok = dirs.length >= 1 && dirs.length <= 2
      && dirs.some((d) => fs.existsSync(path.join(d, 'dsh-doc', 'SKILL.md')))
      && dirs.some((d) => fs.existsSync(path.join(d, 'c03a-review', 'SKILL.md')));
    T('dsh-doc-skill', ok, dirs[0] || 'profileContext 分支没解析出 skills 目录');
    // 没有 profileContext 时也要么给出真实存在的目录（DSH_INSTALL_DIR / baseUrl 分支），要么给出 []；
    // 绝不能给出一个不存在的路径——skill-filesystem 会照原样去扫。
    const alt = evaluate(mkCtx(false), sf[1].config.customSkillDirs.__jsExpr);
    T('skill-fallback-safe', Array.isArray(alt) && (alt.length === 0 || alt.every((d) => fs.existsSync(d))), JSON.stringify(alt));
    // 三个锚点全落空（无 profileContext、无 DSH_INSTALL_DIR、baseUrl 解析不到）→ 必须是 []。
    const savedEnv = process.env.DSH_INSTALL_DIR; delete process.env.DSH_INSTALL_DIR;
    const none = evaluate(mkCtx(false), sf[1].config.customSkillDirs.__jsExpr);
    if (savedEnv) process.env.DSH_INSTALL_DIR = savedEnv;
    T('skill-degrade-empty', Array.isArray(none) && none.every((d) => fs.existsSync(d)), JSON.stringify(none));
    const bash = flat.filter(([id]) => id === 'tool-bash' || id === 'tool-pwsh');
    const live = bash.filter(([, r]) => !evaluate(mkCtx(true), r.disabled.__jsExpr)).map(([id]) => id);
    T('shell-single', live.length === 1, live.join(','));
  }
}

// --- 7. 用插件包自己的 Config schema 校验每一行（0.2.1 事故的正面拦截）---------------
// 能导入且暴露 schema 的行才验；导入不了或没 schema 记 SKIP，不记 FAIL。
const { pathToFileURL } = await import('node:url');
const allRows = presets.flatMap((p) => flatten(p.cfg.plugins).map(([id, r]) => [`${p.id}/${id}`, r]));
const byName = new Map();
for (const [at, r] of allRows) {
  const key = r.name + '|' + JSON.stringify(r.config === undefined ? null : (r.group ? null : r.config || {}));
  if (!byName.has(key)) byName.set(key, [at, r]);
}
// loader 在挂载前会把 `!!js` 换成求值结果，这里同做一步，否则 skill-filesystem 的 config 还是 {__jsExpr}。
const interp = (value) => {
  if (value && typeof value === 'object' && typeof value.__jsExpr === 'string') return evaluate(mkCtx(true), value.__jsExpr);
  if (Array.isArray(value)) return value.map(interp);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interp(v)]));
  return value;
};
let schemaChecked = 0, schemaSkipped = 0;
for (const [, [at, r]] of byName) {
  if (!r.name || r.name.startsWith('./') || r.name.startsWith('cordis:')) continue;
  const leaf = at.split('/').pop();
  let mod = null;
  try { mod = await import(pathToFileURL(req.resolve(r.name)).href); }
  catch (e) { schemaSkipped++; continue; }
  const S = (mod && mod.Config) || (mod && mod.default && mod.default.Config) || null;
  // schemastery 的 Config 本身可调用（S(payload) 抛错即不合规）；zod 形状退到 parse/validate。
  const cast = S && (typeof S === 'function' ? (v) => S(v) : typeof S.parse === 'function' ? (v) => S.parse(v)
    : typeof S.validate === 'function' ? (v) => S.validate(v) : null);
  if (!cast) { schemaSkipped++; continue; }
  schemaChecked++;
  if (leaf === 'tool-todo') {
    // 反向对照：缺必填必须被拒，否则上面那一排 PASS 没有意义。
    let rejected = false;
    try { cast({}); } catch { rejected = true; }
    T('schema-negative-control', rejected, 'S({}) 应因缺 allowParallelInProgress 抛错');
  }
  try {
    cast(interp(r.config === undefined ? {} : r.config));
    T(`config:${leaf}`, true, at.split('/')[0]);
  } catch (e) { T(`config:${leaf}`, false, String(e && e.message || e).replace(/\s+/g, ' ').slice(0, 150)); }
}
T('schema-coverage', schemaChecked > 8, `checked=${schemaChecked} skipped=${schemaSkipped}`);

report();

function report() {
  console.log(rows.map(([k, v, d]) => `${v} ${k}${d ? ' | ' + d : ''}`).join('\n'));
  const fails = rows.filter((x) => x[1] === 'FAIL').length;
  console.log(`summary pass=${rows.length - fails}/${rows.length}`);
  process.exit(fails ? 1 : 0);
}
