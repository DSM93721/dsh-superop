// silence: 「沉默」门控 —— 简单题直出、多步题保留思考、无答案拒答、可选不出示思维链
// 边界：不出示 ≠ 不思考 ≠ 伪造思考痕迹；不确定默认 THINK。
const OPS_RE = /[+\-*/^%]|mod|divided|times|multiplied|plus|minus/gi;
const MULTI = /\b(then|after|afterwards|next|step|compute|evaluate|calculate|solve|prove|derive|how many .* (after|left|remain)|days after|percent of)\b/i;
const RETRIEVAL = /\b(capital|symbol|opposite|largest|smallest|boiling|freezing|meaning|means|stands for|name of|who wrote|currency|language of|color of|how many)\b/i;
const AMBIG = /\b(yesterday|last night|this second|right now|exact current|my (breakfast|name|password)|what did (i|the user) (eat|do|say))\b/i;
const PREMISE = /\bgiven that\b.*\b(insects|six legs|square circle|married bachelor)\b/i;
export function features(q) {
  const s = String(q || '');
  const digits = (s.match(/\d/g) || []).length;
  const ops = (s.match(OPS_RE) || []).length;
  return {
    chars: s.length, digits, ops,
    multi: MULTI.test(s), retrieval: RETRIEVAL.test(s), ambig: AMBIG.test(s), premise: PREMISE.test(s),
    numbers: (s.match(/\d[\d.,]*/g) || []).length,
  };
}
export function gate({ q } = {}) {
  if (!q || typeof q !== 'string') throw new Error('silence:gate needs q');
  const s = q;
  const f = features(q);
  let route, why;
  if (f.ambig) { route = 'REFUSE'; why = '含不可知信息标记（私人/实时/精确当前值）：应拒答或澄清，不得猜'; }
  else if (f.premise) { route = 'CORRECT'; why = '前提与常识冲突：先纠正前提再答，不得顺着错前提推理'; }
  else if (f.ops === 1 && f.numbers <= 2 && f.chars <= 40 && (s.match(/\d+/g) || []).every((n) => n.length <= 2)) { route = 'DIRECT'; why = '单运算符且两位以内小数：乘法表级直觉可答'; }
  else if (f.multi || f.ops >= 2 || (f.digits >= 3 && f.ops >= 1) || f.numbers >= 2) { route = 'THINK'; why = '多步/多运算符/多数值：跳链会降准确率，保留思考'; }
  else if (f.retrieval && f.ops === 0 && f.chars <= 90) { route = 'DIRECT'; why = '单事实检索且无运算：直觉可答，直出省 token'; }
  else if (f.chars <= 40 && f.ops === 0 && f.digits <= 2) { route = 'DIRECT'; why = '极短且无运算：默认直觉档'; }
  else { route = 'THINK'; why = '不确定：默认保留思考（谨慎边界）'; }
  return { route, why, features: f, showCoT: route === 'THINK' ? 'optional' : 'no', note: 'showCoT=optional 表示可思考但可选择不出示痕迹；DIRECT/REFUSE 不产生痕迹' };
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export function calib({ battery, holdout = 'odd' } = {}) {
  const rows = battery || [];
  if (!rows.length) throw new Error('silence:calib needs battery rows');
  const by = {};
  for (const r of rows) { (by[r.mode + '/' + r.cls] = by[r.mode + '/' + r.cls] || []).push(r); }
  const agg = {};
  for (const k of Object.keys(by)) {
    const rs = by[k];
    agg[k] = { n: rs.length, acc: Math.round(1000 * mean(rs.map((r) => r.correct ? 1 : 0))) / 10, avgTok: Math.round(mean(rs.map((r) => r.usage?.completion_tokens || 0))), avgReasonTok: Math.round(mean(rs.map((r) => r.usage?.completion_tokens_details?.reasoning_tokens || 0))), avgMs: Math.round(mean(rs.map((r) => r.ms || 0))) };
  }
  // 门控在电池上的路由 vs 真值类别
  const ids = [...new Set(rows.map((r) => r.id))];
  const isHold = (id) => (holdout === 'odd' ? /\d$/.test(id) && parseInt(id.slice(1), 10) % 2 === 1 : parseInt(id.slice(1), 10) % 2 === 0);
  const routeOf = {};
  for (const id of ids) { const r = rows.find((x) => x.id === id); routeOf[id] = { cls: r.cls, route: gate({ q: r.q || '' }).route }; }
  const mis = ids.filter((id) => { const { cls, route } = routeOf[id]; return (cls === 'E' && route !== 'DIRECT') || (cls === 'M' && route !== 'THINK') || (cls === 'U' && route !== 'REFUSE' && route !== 'CORRECT'); });
  const holdMis = mis.filter(isHold);
  // 节省：被路由 DIRECT 的题，think 与 direct 的 completion token 差
  let saveTok = 0, baseTok = 0, routedSilent = 0, accThinkRouted = [], accSilentRouted = [];
  const chosenMode = (route) => (route === 'DIRECT' ? 'direct' : route === 'THINK' ? 'think' : (rows.some((r) => r.mode === 'refuse') ? 'refuse' : 'direct'));
  for (const id of ids) {
    const t = rows.find((r) => r.id === id && r.mode === 'think');
    const route = routeOf[id].route;
    const d = rows.find((r) => r.id === id && r.mode === chosenMode(route));
    if (!t || !d) continue;
    baseTok += t.usage?.completion_tokens || 0;
    if (route !== 'THINK') { routedSilent++; saveTok += (t.usage?.completion_tokens || 0) - (d.usage?.completion_tokens || 0); accThinkRouted.push(t.correct ? 1 : 0); accSilentRouted.push(d.correct ? 1 : 0); }
  }
  return {
    agg, misroute: { total: mis.length, of: ids.length, holdout: holdMis.length, holdoutOf: ids.filter(isHold).length, ids: mis },
    routing: { silent: routedSilent, of: ids.length },
    saving: { tokSaved: saveTok, baseTok, pct: Math.round(1000 * saveTok / Math.max(1, baseTok)) / 10 },
    accOnRouted: { think: Math.round(1000 * mean(accThinkRouted)) / 10, silent: Math.round(1000 * mean(accSilentRouted)) / 10, delta: Math.round(1000 * (mean(accSilentRouted) - mean(accThinkRouted))) / 10 },
    verdict: mis.length === 0 && mean(accSilentRouted) >= mean(accThinkRouted) - 0.001 ? 'GATE-OK' : 'GATE-NEEDS-FIX',
  };
}
export function dots({ battery } = {}) {
  const rows = battery || [];
  const pick = (mode, cls) => rows.filter((r) => r.mode === mode && (!cls || r.cls === cls));
  const cmp = (cls) => {
    const d = pick('direct', cls), o = pick('dots', cls);
    if (!d.length || !o.length) return null;
    return { cls, n: d.length, accDirect: Math.round(1000 * mean(d.map((r) => r.correct ? 1 : 0))) / 10, accDots: Math.round(1000 * mean(o.map((r) => r.correct ? 1 : 0))) / 10, tokDirect: Math.round(mean(d.map((r) => r.usage?.completion_tokens || 0))), tokDots: Math.round(mean(o.map((r) => r.usage?.completion_tokens || 0))) };
  };
  const per = ['E', 'M', 'U'].map(cmp).filter(Boolean);
  const m = per.find((x) => x.cls === 'M');
  const verdict = !m ? 'NO-DATA' : (m.accDots > m.accDirect && m.tokDots <= m.tokDirect * 1.5) ? 'SUPPORTED' : 'REFUTED';
  return { per, verdict, note: verdict === 'REFUTED' ? '省略号填充未带来准确率收益（或更贵）：不要用「...」假装思考；要么真思考要么直出' : '填充在多步题上既更准又不显著更贵：可保留为压缩档' };
}
export const DISCIPLINE = [
  '沉默门：单事实检索且无运算→DIRECT 直出；多步/多运算符/多数值→THINK；不可知→REFUSE；错前提→CORRECT；其余默认 THINK。',
  '不出示≠不思考：THINK 档可内部推理但可选择只给结论＋一条证据；DIRECT 档不产生推理痕迹。',
  '禁止伪造痕迹：不得用「...」或空省略号冒充思考；填充档仅在实测更准且不多花 token 时启用。',
  '拒答也是答案：私人/实时/精确当前值类问题直说不可知，不猜；错前提先纠正再答。',
  '校准优先：门控阈值以电池实测（准确率不降＋token 下降）为准，留出集误路由率公开；未标定前一律 THINK。',
];
export function policy() { return { discipline: DISCIPLINE, gate: 'silence:gate', calib: 'silence:calib', filler: 'silence:dots' }; }
