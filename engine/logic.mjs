// logic: 命题逻辑真值检查器 — 用于外置校验推理步骤是否有效，而非依赖模型自评
const RE_ID = /[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*/y;
const OPS = [
  ['<->', 'iff'], ['<=>', 'iff'], ['<@', 'iff'], ['⇔', 'iff'], ['≡', 'iff'],
  ['->', 'imp'], ['=>', 'imp'], ['⇒', 'imp'], ['→', 'imp'], ['>', 'imp'], ['@', 'imp'],
  ['||', 'or'], ['|', 'or'], ['∨', 'or'],
  ['&&', 'and'], ['&', 'and'], ['∧', 'and'], ['*', 'and'],
  ['!', 'not'], ['~', 'not'], ['¬', 'not'],
  ['(', 'lp'], [')', 'rp'],
];
function tokenize(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    RE_ID.lastIndex = i;
    const m = RE_ID.exec(s);
    if (m && m.index === i) { out.push({ k: 'id', v: m[0] }); i += m[0].length; continue; }
    const hit = OPS.find(([x]) => s.startsWith(x, i));
    if (!hit) throw new Error('bad char in formula: ' + JSON.stringify(s.slice(i, i + 8)));
    out.push({ k: hit[1], v: c }); i += hit[0].length;
  }
  return out;
}
export function parse(s) {
  const ts = tokenize(String(s)); let p = 0;
  const at = () => ts[p];
  const eat = (k) => { if (!ts[p] || ts[p].k !== k) throw new Error('expected ' + k + ' at ' + p + ' in: ' + s); return ts[p++]; };
  function iff() { let l = imp(); while (at() && at().k === 'iff') { p++; l = { t: 'iff', a: l, b: imp() }; } return l; }
  function imp() { let l = orx(); if (at() && at().k === 'imp') { p++; const r = imp(); return { t: 'imp', a: l, b: r }; } return l; }
  function orx() { let l = andx(); while (at() && at().k === 'or') { p++; l = { t: 'or', a: l, b: andx() }; } return l; }
  function andx() { let l = notx(); while (at() && at().k === 'and') { p++; l = { t: 'and', a: l, b: notx() }; } return l; }
  function notx() { if (at() && at().k === 'not') { p++; return { t: 'not', a: notx() }; } return atom(); }
  function atom() {
    const t = at();
    if (!t) throw new Error('unexpected end in: ' + s);
    if (t.k === 'lp') { p++; const v = iff(); eat('rp'); return v; }
    if (t.k === 'id') { p++; return t.v === 'true' ? { t: 'const', v: true } : t.v === 'false' ? { t: 'const', v: false } : { t: 'var', v: t.v }; }
    throw new Error('unexpected ' + t.k + ' in: ' + s);
  }
  const ast = iff();
  if (p !== ts.length) throw new Error('trailing tokens at ' + p + ' in: ' + s);
  return ast;
}
export function atoms(ast, acc = new Set()) {
  if (!ast || typeof ast !== 'object') return acc;
  if (ast.t === 'var') acc.add(ast.v);
  else if (ast.t === 'not') atoms(ast.a, acc);
  else if (ast.t === 'const') { /* noop */ }
  else { atoms(ast.a, acc); atoms(ast.b, acc); }
  return acc;
}
export function evalAST(ast, env) {
  switch (ast.t) {
    case 'var': { const v = env.get(ast.v); if (v === undefined) throw new Error('unbound atom: ' + ast.v); return v; }
    case 'const': return ast.v;
    case 'not': return !evalAST(ast.a, env);
    case 'and': return evalAST(ast.a, env) && evalAST(ast.b, env);
    case 'or': return evalAST(ast.a, env) || evalAST(ast.b, env);
    case 'imp': return !evalAST(ast.a, env) || evalAST(ast.b, env);
    case 'iff': return evalAST(ast.a, env) === evalAST(ast.b, env);
    default: throw new Error('bad node: ' + ast.t);
  }
}
const show = (env) => [...env.entries()].map(([k, v]) => k + '=' + (v ? 'T' : 'F')).join(' ');
// 前提/结论的身份比较一律走 AST 规范串，故连接词写法（-> / → / =>）与空白不影响匹配
const canon = (ast) => JSON.stringify(ast);
const fmtPremises = (given) => given.map((g, i) => i + '=' + JSON.stringify(String(g))).join(' ');
function entailed(premAst, goalAst, atomsList, limit = 22) {
  const n = atomsList.length;
  if (n > 16) throw new Error('atom explosion: ' + n + ' atoms (>16)');
  let sat = 0, cex = null;
  for (let m = 0n; m < (1n << BigInt(n)); m++) {
    const env = new Map();
    for (let i = 0; i < n; i++) env.set(atomsList[i], ((m >> BigInt(i)) & 1n) === 1n);
    let all = true;
    for (const f of premAst) if (!evalAST(f, env)) { all = false; break; }
    if (!all) continue;
    sat++;
    if (!evalAST(goalAst, env) && !cex) cex = show(env);
  }
  return { sat, cex, rows: Number(1n << BigInt(n)) };
}
export function check({ given = [], assert: goal, steps = null, maxAtoms = 16 } = {}) {
  if (!Array.isArray(given)) throw new Error('given must be array of formulas');
  const P = given.map((g, i) => { try { return parse(g); } catch (e) { throw new Error('given[' + i + ']: ' + e.message); } });
  const as = new Set(); P.forEach((f) => atoms(f, as));
  if (goal !== undefined && goal !== null) atoms(parse(goal), as);
  (steps || []).forEach((s) => atoms(parse(s.to), as));
  const list = [...as];
  if (list.length > maxAtoms) throw new Error('atom explosion: ' + list.length + ' atoms (>' + maxAtoms + ')');
  const res = { atoms: list.length, premises: P.length, verdicts: [] };
  const pre = entailed(P, { t: 'const', v: true }, list);
  res.consistent = pre.sat > 0;
  if (!res.consistent) res.verdicts.push('PREMISES-CONTRADICTION: 前提集不可满足，任何结论都"有效"，推理无意义');
  if (goal !== undefined && goal !== null) {
    const G = parse(goal);
    const r = entailed(P, G, list);
    res.entail = r.sat === 0 ? 'VACUOUS(前提集不可满足)' : r.cex ? 'INVALID' : 'VALID';
    if (r.cex) res.counterexample = r.cex;
    const conj = P.reduce((acc, f) => (acc === undefined ? f : { t: 'and', a: acc, b: f }), undefined);
    if (conj) { const rv = entailed([G], conj, list); res.converse = rv.sat === 0 ? 'N/A(goal-unsat)' : rv.cex ? 'INVALID' : 'VALID'; if (rv.cex) res.converseCounterexample = rv.cex; }
    res.verdicts.push('ENTAIL=' + res.entail);
  }
  for (let i = 0; i < P.length; i++) {
    const rest = P.filter((_, j) => j !== i);
    if (!rest.length) continue;
    const r = entailed(rest, P[i], list);
    if (r.sat > 0 && !r.cex) res.verdicts.push('REDUNDANT: given[' + i + '] 由其余前提推出，可删');
  }
  if (steps) {
    // steps[].from 的四种写法都接受（旧版只认 0 基数组下标，模型两次直觉写法都被拒）：
    //  ① 下标：JSON 整数或纯数字串。整串都落在 0..len-1 → 按 0 基；否则若都落在 1..len → 按 1 基还原并记 note。
    //  ② "given[i]" 标签。
    //  ③ 前提原文：先 parse 再比 AST，故 "p->q" / "p→q" / "p=>q" 视为同一条。
    //  ④ 前一步的 `to` 原文：支持链式审计；若被引用的那步本身 unsound，记 note。
    const keyIndex = new Map();
    P.forEach((f, i) => { const c = canon(f); if (!keyIndex.has(c)) keyIndex.set(c, i); });
    const FORMS = '；steps[].from 接受：0 基下标（数字或数字串）、"given[i]"、前提原文、或前一步的 to 原文。当前前提：' + fmtPremises(given);
    const solved = new Map();
    const unsoundSoFar = new Set();
    const stepList = Array.isArray(steps) ? steps : [steps];
    res.steps = [];
    stepList.forEach((s, i) => {
      const toks = Array.isArray(s && s.from) ? s.from : (s && s.from !== undefined && s.from !== null ? [s.from] : []);
      const notes = [];
      const premIdx = [];
      const stepIdx = [];
      const assum = [];
      const digits = [];
      toks.forEach((t) => {
        const isInt = typeof t === 'number' && Number.isInteger(t);
        const str = isInt ? '' : String(t === null || t === undefined ? '' : t).trim();
        if (isInt || /^\d+$/.test(str)) { digits.push(isInt ? t : Number(str)); return; }
        const lab = /^given\[(\d+)\]$/i.exec(str);
        if (lab) {
          const j = Number(lab[1]);
          if (j >= P.length) throw new Error('step[' + i + '].from 引用越界: ' + str + '（given 共 ' + P.length + ' 条）' + FORMS);
          premIdx.push(j); return;
        }
        let ast;
        try { ast = parse(str); } catch (e) { throw new Error('step[' + i + '].from 无法解析: ' + JSON.stringify(str) + FORMS); }
        const c = canon(ast);
        if (keyIndex.has(c)) { premIdx.push(keyIndex.get(c)); return; }
        if (solved.has(c)) { stepIdx.push(solved.get(c)); assum.push(ast); return; }
        throw new Error('step[' + i + '].from 既不是前提也不是前一步结论: ' + JSON.stringify(str) + FORMS);
      });
      if (digits.length) {
        const len = P.length;
        const ok0 = digits.every((v) => v >= 0 && v < len);
        const ok1 = digits.every((v) => v >= 1 && v <= len);
        if (!ok0 && !ok1) throw new Error('step[' + i + '].from 的下标无法判定基: ' + JSON.stringify(digits) + '（given 共 ' + len + ' 条）' + FORMS);
        const base = ok0 ? 0 : 1;
        if (base === 1) notes.push('数字下标按 1 基序号解析（' + JSON.stringify(digits) + ' → given[' + digits.map((v) => v - 1).join(',') + ']）');
        digits.forEach((v) => { premIdx.push(v - base); assum.push(P[v - base]); });
      }
      premIdx.forEach((j) => assum.push(P[j]));
      stepIdx.forEach((j) => { if (unsoundSoFar.has(j)) notes.push('引用了第 ' + j + ' 步的结论，而那步 unsound'); });
      const to = parse(s.to);
      const r = entailed(assum, to, list);
      const ok = r.sat > 0 && !r.cex;
      if (!ok) unsoundSoFar.add(i);
      solved.set(canon(to), i);
      // 注意：宿主对工具输出做「无损 JSON」校验，键存在而值为 undefined 会被判失败 → 一律条件赋值
      const row = { i, ok, from: toks, used: { premises: premIdx, steps: stepIdx } };
      if (r.cex) row.cex = r.cex;
      if (notes.length) row.note = notes.join('；');
      res.steps.push(row);
    });
    res.unsound = res.steps.filter((s) => !s.ok).map((s) => s.i);
  }
  return res;
}
export function truthTable({ given = [], assert: goal } = {}) {
  const P = given.map(parse);
  const as = new Set(); P.forEach((f) => atoms(f, as));
  if (goal) atoms(parse(goal), as);
  const list = [...as];
  if (list.length > 8) throw new Error('truthTable needs <=8 atoms');
  const rows = [];
  for (let m = 0n; m < (1n << BigInt(list.length)); m++) {
    const env = new Map();
    for (let i = 0; i < list.length; i++) env.set(list[i], ((m >> BigInt(i)) & 1n) === 1n);
    rows.push({ v: list.map((a) => (env.get(a) ? 1 : 0)), p: P.every((f) => evalAST(f, env)), g: goal ? evalAST(parse(goal), env) : null });
  }
  return { vars: list, rows: rows.map((r) => r.v.join('') + (r.p ? ' P' : ' .') + (r.g === null ? '' : r.g ? ' G' : ' .')) };
}
