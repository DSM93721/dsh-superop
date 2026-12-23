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
  (steps || []).forEach((s) => (s.from || []).forEach((i) => { if (P[i] === undefined) throw new Error('step references unknown premise id: ' + i); }));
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
    res.steps = steps.map((s, i) => {
      const from = (s.from || []).map((j) => P[j]);
      const to = parse(s.to);
      const r = entailed(from, to, list);
      return { i, ok: r.sat > 0 && !r.cex, from: s.from || [], cex: r.cex || undefined };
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
