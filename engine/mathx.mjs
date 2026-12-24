// mathx: 定点高精度算术（BigInt，缩放 10^G）+ 表达式解析 + 统计 + 单位换算
export const G = 60n;
export const B = 10n ** G; // 表示 1.0
function divr(a, b) { if (b < 0n) { a = -a; b = -b; } const q = a / b, r = a % b; return r * 2n >= b ? q + 1n : q; }
function floordiv(a, b) { const q = a / b, r = a % b; return r !== 0n && (r < 0n) !== (b < 0n) ? q - 1n : q; }
const ddiv = (a, b) => divr(a * B, b);
const absb = (a) => (a < 0n ? -a : a);

export function fromStr(s) {
  s = String(s).trim();
  const m = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) throw new Error('bad number: ' + s);
  const sign = m[1] === '-' ? -1n : 1n;
  const ip = m[2] || '', fp = m[3] ?? m[4] ?? '';
  const dec = fp.length - (m[5] ? parseInt(m[5], 10) : 0);
  const v = BigInt((ip + fp) || '0');
  return sign * (dec >= 0 ? divr(v * B, 10n ** BigInt(dec)) : v * B * 10n ** BigInt(-dec));
}
export function toStr(x, dp = 30) {
  dp = Math.max(0, Math.min(60, Math.trunc(Number(dp) || 0)));
  const neg = x < 0n; if (neg) x = -x;
  x = dp < Number(G) ? divr(x, 10n ** BigInt(Number(G) - dp)) : x * 10n ** BigInt(dp - Number(G));
  if (dp === 0) { const s = x.toString(); return (neg && s !== '0' ? '-' : '') + s; }
  const s = x.toString().padStart(dp + 1, '0');
  const ip = s.slice(0, s.length - dp), fp = s.slice(s.length - dp).replace(/0+$/, '');
  return (neg && (ip !== '0' || fp !== '')) ? '-' + ip + (fp ? '.' + fp : '') : ip + (fp ? '.' + fp : '');
}
export const add = (a, b) => a + b, sub = (a, b) => a - b;
export const mul = (a, b) => divr(a * b, B);
export const div = (a, b) => { if (b === 0n) throw new Error('divide by zero'); return ddiv(a, b); };
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const floorv = (x) => floordiv(x, B) * B;
export const ceilv = (x) => -floordiv(-x, B) * B;
export const modv = (a, b) => { if (b === 0n) throw new Error('mod by zero'); return a - b * floordiv(a, b); };
export function ipow(x, n) {
  n = Number(n);
  if (!Number.isInteger(n)) throw new Error('ipow needs integer exponent');
  if (n < 0) return div(B, ipow(x, -n));
  let r = B, b = x;
  while (n > 0) { if (n & 1) r = mul(r, b); b = mul(b, b); n >>= 1; }
  return r;
}
export function isqrt(n) { if (n < 0n) throw new Error('sqrt of negative'); if (n < 2n) return n; let x = n, y = (x + 1n) >> 1n; while (y < x) { x = y; y = (x + n / x) >> 1n; } return x; }
export const sqrt = (x) => isqrt(x * B);
export function cbrt(x) { const neg = x < 0n; if (neg) x = -x; let g = x || B; for (let i = 0; i < 100; i++) { const t = divr(x * B, g * g); g = divr(2n * g + t, 3n); } return neg ? -g : g; }
function atanh(z) { const z2 = mul(z, z); let term = z, sum = z; for (let k = 1; k < 400; k++) { term = mul(term, z2); const t = divr(term, BigInt(2 * k + 1)); if (t === 0n) break; sum += t; } return sum; }
export function ln(x) {
  if (x <= 0n) throw new Error('ln domain: x>0');
  const HI = mul(B, fromStr('1.06')), LO = mul(B, fromStr('0.94'));
  let m = x, k = 0;
  while ((m > HI || m < LO) && k < 80) { m = sqrt(m); k++; }
  return mul(2n * atanh(ddiv(m - B, m + B)), (1n << BigInt(k)) * B);
}
export function exp(x) {
  const LIM = fromStr('0.5'); let m = x, k = 0;
  while (absb(m) > LIM && k < 80) { m = ddiv(m, fromStr('2')); k++; }
  let term = B, sum = B;
  for (let i = 1; i < 400; i++) { term = ddiv(mul(term, m), fromStr(String(i))); if (term === 0n) break; sum += term; }
  for (let i = 0; i < k; i++) sum = mul(sum, sum);
  return sum;
}
function atanInv(n) { const z = ddiv(B, fromStr(String(n))); const z2 = mul(z, z); let term = z, sum = z; for (let k = 1; k < 500; k++) { term = mul(term, z2); const t = divr(term, BigInt(2 * k + 1)); if (t === 0n) break; sum += (k & 1) ? -t : t; } return sum; }
let PI = null;
export function pi() { if (!PI) PI = 4n * (4n * atanInv(5) - atanInv(239)); return PI; }
function sinSeries(r) { const r2 = mul(r, r); let term = r, sum = r; for (let k = 1; k < 300; k++) { term = ddiv(mul(term, r2), fromStr(String((2 * k) * (2 * k + 1)))); if (term === 0n) break; sum += (k & 1) ? -term : term; } return sum; }
export function sincos(x) {
  const P = pi(), HP = div(P, fromStr('2')), T = mul(P, fromStr('2'));
  let r = x - floordiv(x, T) * T;
  let over = false;
  if (r > P) { r = r - T; }
  if (r < 0n) { r = -r; over = true; }
  let s, c;
  if (r <= HP) { s = sinSeries(r); c = sinSeries(HP - r); }
  else { s = sinSeries(P - r); c = -sinSeries(r - HP); }
  return { sin: over ? -s : s, cos: c };
}
export function pow(x, y) {
  const yi = toStr(y, 0);
  if (/^-?\d+$/.test(yi) && Math.abs(Number(yi)) < 1e7) return ipow(x, Number(yi));
  if (x <= 0n) throw new Error('pow domain: base>0 for non-integer exponent');
  return exp(mul(y, ln(x)));
}
export function gcd(a, b) { a = absb(BigInt(a)); b = absb(BigInt(b)); while (b) { [a, b] = [b, a % b]; } return a; }
export function lcm(a, b) { a = BigInt(a); b = BigInt(b); return a === 0n || b === 0n ? 0n : (a < 0n ? -a : a) / gcd(a, b) * (b < 0n ? -b : b); }
export function fact(n) { n = Number(n); if (!Number.isInteger(n) || n < 0 || n > 200000) throw new Error('fact needs int in [0,2e5]'); let r = 1n; for (let i = 2n; i <= BigInt(n); i++) r *= i; return r; }
export function comb(n, k) { n = Number(n); k = Number(k); if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || n < 0 || k > n) throw new Error('comb needs 0<=k<=n'); let r = 1n; for (let i = 0; i < k; i++) r = r * BigInt(n - i) / BigInt(i + 1); return r; }
export function bmod(a, b) { a = BigInt(a); b = BigInt(b); if (b === 0n) throw new Error('mod by zero'); const r = a % b; return r < 0n && b > 0n ? r + b : r; }
export function toBase(n, base) { n = BigInt(n); base = Number(base); if (!Number.isInteger(base) || base < 2 || base > 36) throw new Error('base needs int 2..36'); return n.toString(base).toUpperCase(); }
export function fromBase(s, base) { return BigInt(parseInt(String(s), Number(base))).toString(); }
const FN = {
  sqrt, cbrt, ln, exp, abs: (a) => absb(a),
  log: (a) => div(ln(a), ln(fromStr('10'))), log2: (a) => div(ln(a), ln(B * 2n)),
  sin: (a) => sincos(a).sin, cos: (a) => sincos(a).cos, tan: (a) => div(sincos(a).sin, sincos(a).cos),
  floor: floorv, ceil: ceilv,
};
function tokenize(src) {
  const t = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9._]/.test(src[j])) j++;
      if (j < src.length && /[eE]/.test(src[j]) && /[0-9+\-]/.test(src[j + 1] || '')) { j++; if (/[+\-]/.test(src[j])) j++; while (j < src.length && /[0-9]/.test(src[j])) j++; }
      t.push({ k: 'num', v: fromStr(src.slice(i, j).replace(/_/g, '')) }); i = j; continue;
    }
    if (/[a-zA-Zπ]/.test(c)) { let j = i; while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++; t.push({ k: 'id', v: src.slice(i, j) }); i = j; continue; }
    if ('+-*/%^(),!'.includes(c)) { t.push({ k: c }); i++; continue; }
    throw new Error('bad char: ' + c);
  }
  return t;
}
export function evaluate(src) {
  const ts = tokenize(String(src)); let p = 0;
  const at = () => ts[p];
  const eat = (k) => { if (!ts[p] || ts[p].k !== k) throw new Error('expected ' + k + ' at token ' + p); return ts[p++]; };
  function primary() {
    const t = at();
    if (!t) throw new Error('unexpected end of expression');
    if (t.k === 'num') { p++; return t.v; }
    if (t.k === '(') { p++; const v = expr(); eat(')'); return v; }
    if (t.k === 'id') {
      p++;
      if (t.v === 'pi') return pi();
      const f = FN[t.v]; if (!f) throw new Error('unknown fn: ' + t.v);
      eat('('); const a = expr(); eat(')'); return f(a);
    }
    if (t.k === '-') { p++; return -primary(); }
    if (t.k === '+') { p++; return primary(); }
    throw new Error('unexpected token: ' + (t.v ?? t.k));
  }
  function postfix() {
    let v = primary();
    while (at() && at().k === '!') { p++; v = fromStr(String(fact(Number(toStr(v, 0))))); }
    if (at() && at().k === '^') { p++; return pow(v, postfix()); }
    return v;
  }
  function term() { let v = postfix(); while (at() && (at().k === '*' || at().k === '/')) { const k = ts[p++].k; v = k === '*' ? mul(v, postfix()) : div(v, postfix()); } return v; }
  function expr() { let v = term(); while (at() && (at().k === '+' || at().k === '-')) { const k = ts[p++].k; v = k === '+' ? add(v, term()) : sub(v, term()); } return v; }
  const out = expr();
  if (p !== ts.length) throw new Error('trailing tokens at ' + p);
  return out;
}
export function stats(xs, dp = 12) {
  const d = xs.map(fromStr);
  if (!d.length) throw new Error('empty series');
  const n = d.length, N = fromStr(String(n));
  const mean = div(d.reduce(add, 0n), N);
  const sorted = [...d].sort(cmp);
  const med = n % 2 ? sorted[(n - 1) / 2] : div(add(sorted[n / 2 - 1], sorted[n / 2]), fromStr('2'));
  const varc = div(d.reduce((a, x) => add(a, mul(sub(x, mean), sub(x, mean))), 0n), N);
  const q = (f) => {
    const pos = mul(fromStr(String(f)), fromStr(String(n - 1)));
    const lo = Number(toStr(floorv(pos), 0)), fr = sub(pos, fromStr(String(lo)));
    const hi = Math.min(lo + 1, n - 1);
    return add(sorted[lo], div(mul(fr, sub(sorted[hi], sorted[lo])), B));
  };
  return { n, mean: toStr(mean, dp), median: toStr(med, dp), min: toStr(sorted[0], dp), max: toStr(sorted[n - 1], dp), sum: toStr(d.reduce(add, 0n), dp), variance: toStr(varc, dp), stdev: toStr(sqrt(varc), dp), p25: toStr(q('0.25'), dp), p75: toStr(q('0.75'), dp) };
}
const UNITS = {
  length: { m: B, km: B * 1000n, cm: divr(B, 100n), mm: divr(B, 1000n), um: divr(B, 10n ** 6n), in: fromStr('0.0254'), ft: fromStr('0.3048'), yd: fromStr('0.9144'), mi: fromStr('1609.344'), nmi: fromStr('1852') },
  mass: { kg: B, g: divr(B, 1000n), mg: divr(B, 10n ** 6n), t: B * 1000n, lb: fromStr('0.45359237'), oz: fromStr('0.028349523125'), st: fromStr('6.35029318') },
  time: { s: B, ms: divr(B, 1000n), us: divr(B, 10n ** 6n), ns: divr(B, 10n ** 9n), min: B * 60n, h: B * 3600n, d: B * 86400n, wk: B * 604800n },
  data: { B: B, KB: B * 1000n, MB: B * 10n ** 6n, GB: B * 10n ** 9n, TB: B * 10n ** 12n, KiB: B * 1024n, MiB: B * 1024n * 1024n, GiB: B * 1024n ** 3n, bit: divr(B, 8n) },
  area: { m2: B, ha: B * 10000n, km2: B * 10n ** 6n, ft2: fromStr('0.09290304'), acre: fromStr('4046.8564224') },
  speed: { 'm/s': B, 'km/h': div(fromStr('1000'), fromStr('3600')), 'mph': div(fromStr('1609.344'), fromStr('3600')), kn: fromStr('1.852') },
  volume: { 'm3': B, L: fromStr('0.001'), 'mL': fromStr('1e-6'), gal: fromStr('3.785411784'), 'ft3': fromStr('0.028316846592') },
  angle: { rad: B, deg: div(pi(), fromStr('180')), turn: mul(pi(), fromStr('2')) },
};
// 单位别名：模型常写自然语言形式（"45 days"、"2 w"、"miles"）。此前一律 unsupported，
// 电池实测 46 次工具调用里 30 次方言错（65%），这是「off+工具」省不下 token 的主因。
// 只在原名不是合法单位时才走别名表，所以现有写法的行为不变。
const UNIT_ALIAS = {
  day: 'd', days: 'd', dy: 'd', week: 'wk', weeks: 'wk', w: 'wk',
  hour: 'h', hours: 'h', hrs: 'h', hr: 'h', minute: 'min', minutes: 'min', mins: 'min',
  sec: 's', secs: 's', second: 's', seconds: 's', msec: 'ms', msecs: 'ms', millisecond: 'ms', milliseconds: 'ms',
  usec: 'us', µs: 'us', nsec: 'ns', nanosecond: 'ns', nanoseconds: 'ns',
  meter: 'm', meters: 'm', metre: 'm', metres: 'm', mile: 'mi', miles: 'mi', inch: 'in', inches: 'in',
  foot: 'ft', feet: 'ft', fts: 'ft', yard: 'yd', yards: 'yd', nmi: 'nmi', knot: 'kn', knots: 'kn',
  gram: 'g', grams: 'g', kgs: 'kg', kilogram: 'kg', kilograms: 'kg', ton: 't', tons: 't', tonne: 't', tonnes: 't',
  lbs: 'lb', pound: 'lb', pounds: 'lb', ounces: 'oz', ozs: 'oz', degree: 'deg', degrees: 'deg', radians: 'rad',
  bits: 'bit', bytes: 'B', kb: 'KB', mb: 'MB', gb: 'GB', tb: 'TB',
};
export function unit(qty, from, to) {
  const known = (u) => Object.values(UNITS).some((t) => t[u] !== undefined);
  const nf = known(from) ? from : (UNIT_ALIAS[String(from).toLowerCase()] || from);
  const nt = known(to) ? to : (UNIT_ALIAS[String(to).toLowerCase()] || to);
  const hit = Object.entries(UNITS).find(([, t]) => t[nf] !== undefined && t[nt] !== undefined);
  if (!hit) throw new Error('unit pair unsupported: ' + from + '->' + to + '（不同量纲不能换算；时间可用 s/ms/min/h/d/wk，长度可用 m/km/cm/mm/in/ft/yd/mi/nmi）');
  const t = hit[1];
  const v = typeof qty === 'string' ? fromStr(qty) : qty;
  return { family: hit[0], from, to, value: toStr(div(mul(v, t[nf]), t[nt]), 12) };
}

// —— 配对符号置换检验（H54/H55/H56 三度在 numpy 里手写，现收进 math:permtest）——
// 单样本 sign-flip permutation test：统计量 mean(d)，H0 mean(d)=0，符号置换下分布关于 0 对称。
// d 来自 xs（已算好的配对差）或 a,b（d=a[i]-b[i]）；alternative: greater/less/two-sided。
// p 为 Monte Carlo 估计（P 次随机符号翻转）；p=0 表示 P 次翻转无一次达到观察统计量（即 p<1/P）。
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function permtest(a = {}) {
  let d;
  if (a.xs !== undefined) {
    if (!Array.isArray(a.xs) || !a.xs.length) throw new Error('math:permtest needs xs: number[] 或 a[],b[]');
    d = a.xs.map((x) => fromStr(x));
  } else {
    if (!Array.isArray(a.a) || !Array.isArray(a.b) || a.a.length !== a.b.length || !a.a.length) throw new Error('math:permtest needs a,b 同长非空数组（或 xs=配对差）');
    d = a.a.map((x, i) => sub(fromStr(x), fromStr(a.b[i])));
  }
  const n = d.length;
  const alt = String(a.alternative || 'greater');
  if (alt !== 'greater' && alt !== 'less' && alt !== 'two-sided') throw new Error('math:permtest alternative: greater|less|two-sided');
  const P = Math.max(1, Math.min(1000000, Math.trunc(Number(a.P ?? a.permutations ?? 20000) || 20000)));
  const seed = Number(a.seed ?? 0) >>> 0;
  const total = d.reduce(add, 0n);
  const mean = div(total, fromStr(String(n)));
  const rnd = mulberry32(seed);
  let cnt = 0;
  for (let k = 0; k < P; k++) {
    let s = 0n;
    for (let i = 0; i < n; i++) s = rnd() < 0.5 ? sub(s, d[i]) : add(s, d[i]);
    const hit = alt === 'greater' ? (cmp(s, total) >= 0) : alt === 'less' ? (cmp(s, total) <= 0) : (absb(s) >= absb(total));
    if (hit) cnt++;
  }
  return {
    n,
    mean: toStr(mean, 12),
    p: toStr(div(fromStr(String(cnt)), fromStr(String(P))), 12),
    alternative: alt, P, seed,
    n_pos: d.filter((x) => cmp(x, 0n) > 0).length,
    n_neg: d.filter((x) => cmp(x, 0n) < 0).length,
  };
}

// —— 显式欧拉 + 二次罚的稳定性边界（H55/H56/H63 实测教训）——
// vanilla EWC 梯度 λF(θ−θ_A)：θ←θ−lr·λF(θ−θ_A)，|1−lrλF|<1 ⇒ 0<lrλF<2 才稳定；
// 阻尼 λF/(1+λF) <1，每维步长 < lr，不会因 λ 增大而发散。
export function stability(a = {}) {
  const lr = Number(a.lr), lam = Number(a.lam);
  if (!Number.isFinite(lr) || lr <= 0) throw new Error('math:stability needs lr>0');
  if (!Number.isFinite(lam) || lam < 0) throw new Error('math:stability needs lam>=0');
  const arr = Array.isArray(a.F) ? a.F.map(Number) : (a.F !== undefined ? [Number(a.F)] : null);
  if (!arr || !arr.length || arr.some((x) => !Number.isFinite(x) || x < 0)) throw new Error('math:stability needs F: number|number[] >= 0');
  const van = arr.map((f) => lr * lam * f);
  const dam = arr.map((f) => lr * lam * f / (1 + lam * f));
  const r6 = (x) => Number(x.toFixed(6));
  const mv = Math.max(...van), md = Math.max(...dam);
  return {
    n: arr.length,
    maxVanillaStep: r6(mv),
    vanillaStable: mv < 2,
    maxDampedStep: r6(md),
    dampedStable: md < 2,
    rule: 'vanilla 稳定需 0<lr*lam*F<2（硬边界）；damped λF/(1+λF) 的系数<1，步长<lr',
  };
}
