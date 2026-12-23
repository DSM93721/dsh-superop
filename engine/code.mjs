// code: 本机工具链探测 + 代码稳定性检测 + 语言互译（子集机械翻译 + 等价验证）
import { spawnSync, spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const LANGS = {
  js: { ext: '.mjs', bin: 'node', syntax: (f) => ['--check', f], runner: (f) => ['node', [f]] },
  python: { ext: '.py', bin: 'python', syntax: (f) => ['-m', 'py_compile', f], runner: (f) => ['python', [f]] },
  go: { ext: '.go', bin: 'gofmt', syntax: (f) => ['-e', f], runner: null, note: '仅解析/格式检查：go run 需 module 上下文' },
  rust: { ext: '.rs', bin: 'rustc', build: (f, d) => ['--edition', '2021', '-A', 'dead_code', '-o', join(d, 'prog.exe'), f], runner: (f, d) => [join(d, 'prog.exe'), []] },
  c: { ext: '.c', bin: 'gcc', build: (f, d) => ['-O0', '-w', '-o', join(d, 'prog.exe'), f], runner: (f, d) => [join(d, 'prog.exe'), []] },
  java: { ext: '.java', bin: 'javac', cls: true, build: (f, d) => ['-d', d, f], runner: (f, d, c) => ['java', ['-cp', d, c]] },
};
function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: false, windowsHide: true, timeout: opts.timeoutMs || 20000, cwd: opts.cwd, input: opts.input });
  return { code: r.status, signal: r.signal, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), errName: r.error ? r.error.code || r.error.message : null };
}
const shAsync = (cmd, args, ms) => new Promise((res) => {
  let p; try { p = spawn(cmd, args, { shell: false, windowsHide: true }); } catch (e) { return res({ code: null, out: '', err: String(e.message), errName: e.code }); }
  let o = '', e = '', done = false;
  const fin = (r) => { if (!done) { done = true; clearTimeout(t); res(r); } };
  const t = setTimeout(() => { try { p.kill(); } catch { /* 已退出 */ } fin({ code: null, out: o, err: e, errName: 'TIMEOUT' }); }, ms);
  p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { e += d; });
  p.on('error', (er) => fin({ code: null, out: o, err: String(er.message), errName: er.code }));
  p.on('close', (c) => fin({ code: c, out: o, err: e, errName: null }));
});
let probeMemo = null;
export async function probe(force = false) {
  if (probeMemo && !force) return probeMemo;
  const ent = Object.entries(LANGS);
  const rs = await Promise.all(ent.map(([, v]) => shAsync(v.bin, ['--version'], 9000)));
  const out = {};
  rs.forEach((r, i) => {
    const [k, v] = ent[i];
    out[k] = { bin: v.bin, ok: !r.errName && r.code === 0, runnable: typeof v.runner === 'function', version: ((r.out || r.err || '').split('\n')[0] || r.errName || '').trim().slice(0, 60) };
  });
  probeMemo = out;
  return out;
}
const RULES = [
  { id: 'EVAL', re: /\beval\s*\(|child_process|subprocess|os\.system|exec\s*\(/, why: '动态执行/子进程，须白名单与超时' },
  { id: 'SWALLOW', re: /except\s*:|catch\s*\(\s*\)\s*\{?\s*\}|pass\s*$/m, why: '吞掉异常，故障不可见' },
  { id: 'ABSOLUTE', re: /[A-Za-z]:\\\\|[Cc]:\\Users|\/home\/[a-z]+/, why: '硬编码绝对路径，跨机不可运行' },
  { id: 'NONDET', re: /Math\.random|random\.random|Date\.now|time\.time|new Date\(\)/, why: '未播种随机/时钟，结果不可重放' },
  { id: 'FEQUAL', re: /==\s*0\.30000000000000004|===\s*0\.1\s*\+\s*0\.2|float.*==/, why: '浮点相等比较，应用容差' },
  { id: 'NONEQ', re: /==\s*None|null ==|undefined ==/, why: '相等性误用，应用 is/=== 判空' },
  { id: 'NOWAIT', re: /spawn\s*\(|Popen\s*\(|subprocess\.(?!.*timeout)/, why: '子进程无超时，可能挂死整轮实验' },
  { id: 'TODO', re: /\bTODO\b|\bFIXME\b|占位|待补/, why: '占位实现，功能未落地' },
];
function risks(code) {
  const lines = code.split(/\r?\n/), hits = [];
  lines.forEach((l, i) => { for (const r of RULES) if (r.re.test(l)) hits.push({ rule: r.id, line: i + 1, why: r.why, text: l.trim().slice(0, 90) }); });
  return hits;
}
export function check({ file, code, lang = 'js', run = false, stdin = '', timeoutMs = 20000, vectors = null }) {
  const L = LANGS[lang];
  if (!L) throw new Error('code:check unknown lang: ' + lang + ' (want ' + Object.keys(LANGS).join('|') + ')');
  const dir = mkdtempSync(join(tmpdir(), 'sop-'));
  let path = file, cls = 'Prog';
  if (code != null) {
    if (L.cls) { const m = /\bclass\s+([A-Za-z_]\w*)/.exec(String(code)); if (m) cls = m[1]; }
    path = join(dir, cls + L.ext); writeFileSync(path, code, 'utf8');
  } else if (path) path = resolve(path);
  else throw new Error('code:check needs file or code');
  const canRun = typeof L.runner === 'function';
  const needCheck = !(run || vectors) || L.build || !canRun;
  const cmd = L.build ? [L.bin, L.build(path, dir)] : [L.bin, L.syntax(path)];
  const sx = needCheck ? sh(cmd[0], cmd[1], { timeoutMs, cwd: dir }) : { code: 0, out: '', err: '', errName: null };
  const res = {
    lang, file: path.replace(/\\/g, '/'),
    syntax: needCheck ? { ok: !sx.errName && sx.code === 0, exit: sx.code, err: (sx.err || sx.out).split('\n').slice(0, 6).join(' | ').slice(0, 400) } : { ok: true, skipped: 'run 已隐含语法检查' },
    risks: risks(code != null ? code : ''),
  };
  if (L.note) res.note = L.note;
  const rv = canRun ? L.runner(path, dir, cls) : null;
  if (res.syntax.ok && run && rv) {
    const r = sh(rv[0], rv[1], { timeoutMs, cwd: dir, input: stdin });
    res.run = { exit: r.code, out: r.out.slice(0, 600), err: r.err.slice(0, 300) };
  }
  if (res.syntax.ok && vectors && rv) {
    res.vectors = vectors.map((v, i) => {
      const r = sh(rv[0], rv[1], { timeoutMs: v.timeoutMs || timeoutMs, cwd: dir, input: v.stdin ?? '' });
      const got = String(r.out || '').trim(), exp = String(v.expectStdout ?? '').trim();
      return { i, pass: (v.expectExit == null || v.expectExit === r.code) && (exp === '' || got === exp || (v.contains !== false && got.includes(exp))), got: got.slice(0, 160), exit: r.code };
    });
    res.vectorPass = res.vectors.filter((x) => x.pass).length + '/' + res.vectors.length;
  }
  return res;
}
// 机械翻译：只覆盖声明式子集，逐行给置信度；配合 vectors 做等价验证
const MAP = [
  { from: 'js', to: 'python', rules: [
    [/^\s*console\.log\((.*)\)\s*;?\s*$/, 'print($1)'],
    [/^\s*(?:const|let|var)\s+(\w+)\s*=\s*(.+?);?\s*$/, '$1 = $2'],
    [/\btrue\b/g, 'True'], [/\bfalse\b/g, 'False'], [/\bnull\b/g, 'None'], [/\bundefined\b/g, 'None'],
    [/([A-Za-z_][\w.]*)\.length/g, 'len($1)'], [/\bMath\.(PI|E|sqrt|abs|floor|ceil|round)\(/g, 'math.$1('],
  ] },
  { from: 'python', to: 'js', rules: [
    [/^\s*print\((.*)\)\s*$/, 'console.log($1)'],
    [/^\s*(\w+)\s*=\s*(.+?)\s*$/, 'let $1 = $2;'],
    [/\bTrue\b/g, 'true'], [/\bFalse\b/g, 'false'], [/\bNone\b/g, 'null'],
    [/\blen\((\w+)\)/g, '$1.length'],
  ] },
];
const RESIDUE = {
  'js->python': { arrow: /=>/, console: /console\./, decl: /\b(const|let|var)\b/, semicolon: /;\s*$/, strict: /===|!==|\?\?|\?\./, template: /`/, method: /\.(map|filter|reduce|forEach|push|pop|includes|indexOf|slice|split|join|trim|toUpperCase|toLowerCase|length)\b/, bool: /\b(true|false|null|undefined)\b/ },
  'python->js': { print: /\bprint\(/, def: /\bdef\b/, elif: /\belif\b/, pyconst: /\b(True|False|None)\b/, block: /:\s*$/, imp: /^\s*(import|from)\s/, fmt: /f["']/ },
};
export function xlate({ code, from = 'js', to = 'python', file }) {
  const src = code != null ? code : file;
  if (!src) throw new Error('code:xlate needs code or file');
  const pack = MAP.find((m) => m.from === from && m.to === to);
  if (!pack) throw new Error('code:xlate unsupported pair: ' + from + '->' + to + ' (have js->python, python->js)');
  const res = RESIDUE[from + '->' + to];
  const out = [];
  String(src).split(/\r?\n/).forEach((l, i) => {
    const ind = (l.match(/^\s*/) || [''])[0];
    const pieces = to === 'python' ? l.split(';').map((x) => ind + x.trim()).filter((x) => x.trim() !== '') : [l];
    for (const piece of pieces) {
      let t = piece;
      for (const [re, rep] of pack.rules) t = t.replace(re, rep);
      if (to === 'python') t = t.replace(/;+$/, '');
      const bare = t.trim();
      const kinds = /^(#|\/\/)/.test(bare) || bare === '' ? [] : Object.entries(res).filter(([, re]) => re.test(bare)).map(([k]) => k);
      out.push({ n: i + 1, text: t, confident: kinds.length === 0, residue: kinds });
    }
  });
  const unsure = out.filter((x) => !x.confident && x.text.trim()).map((x) => x.n);
  return {
    pair: from + '->' + to, lines: out.length, confident: out.filter((x) => x.confident).length,
    residue: [...new Set(out.flatMap((x) => x.residue))],
    unsureLines: unsure.slice(0, 20), code: out.map((x) => x.text).join('\n'),
    note: '置信判据＝译文无源语言残留。' + (unsure.length ? '需人工确认原行 ' + [...new Set(unsure)].slice(0, 8).join(',') + '（残留 ' + [...new Set(out.flatMap((x) => x.residue))].join('/') + '）' : '本例译文无残留'),
  };
}
export function parity({ code, from = 'js', to = 'python', vectors = [], timeoutMs = 20000 }) {
  if (!code) throw new Error('code:parity needs code');
  const t = xlate({ code, from, to });
  const a = check({ code, lang: from, vectors, timeoutMs });
  const b = check({ code: t.code, lang: to, vectors, timeoutMs });
  const rows = vectors.map((_, i) => {
    const x = a.vectors[i], y = b.vectors[i];
    return { i, from: x.got, to: y.got, fromExit: x.exit, toExit: y.exit, match: x.pass && y.pass && String(x.got) === String(y.got) };
  });
  const ok = rows.length > 0 && rows.every((r) => r.match);
  return { pair: from + '<->' + to, vectors: rows.length, match: ok ? 'EQUAL' : rows.length ? 'DIFF' : 'NO-VECTORS', rows, note: ok ? '同输入同输出，翻译在该用例集上与源等价' : '用例行缺失或输出不等价，翻译不可信', srcPass: a.vectorPass, tgtPass: b.vectorPass };
}
