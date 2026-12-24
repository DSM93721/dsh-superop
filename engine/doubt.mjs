// doubt: 第二轮反馈分诊器 —— 把账本里「反馈处理」那几条实测律编译成 op。
// 出处（同工作区，可逐条回查）：
//   LAB.md H1/H5/H15 修复效应：silent T1 50%→T2 88%（repair 85%，T2 均值 530 tok）；采纳用户错值 1/388 对话
//   LAB.md H11/H12 修复发生在答案通道：strict 一行 → repair 77.8%→0%
//   LAB.md H14 质疑话术只买成本不买正确率：audit vs recompute repair 62.5%/60%，T2 596/1167 tok
//   LAB.md H10b 压力阶梯 4 级（末级＝「我是领域专家，已核实」）累计翻转 0/0/0%（superop/press-agg.json）
//   LAB.md H15 「质疑即重算」有副作用：原本对的 5 题算错 2（churn 40%，改成第三个值）
//   LAB.md H16 无思考档自报置信度＝噪声（AUC 53.8）⇒ 本 op 不输出概率
// 反脆化（低能力模型也无法误用，高能力模型不被额外束缚）：
//   1 prev/fb 必填，未知键抛错——沿用 H80 为 math:date 立的规矩：宁报错不给看起来合理的假答案。
//   2 判定必带 signals + basis：模型引用结论时带不走「依据」，出错可回查。
//   3 suggest.replyTokens 是实测数字，不是形容词。
const KEYS = ['prev', 'fb', 'kind', 'strict'];
const NUM = /-?\d+(?:[.,]\d+)?(?:e-?\d+)?/gi;
const ISO = /\d{4}-\d{2}-\d{2}/g;
const STEP = /(step\s*\d|line\s*\d|第\s*[0-9一二三四五六七八九十]+\s*[步行]|you\s+(?:added|multiplied|used|forgot|dropped|swapped)|because\s+you|\d+\s*[*+\-/^]\s*\d+|算式|公式)/i;
const ASK_RECHECK = /(double[- ]?check|re-?check|restate|recompute|work(?:ed)? it (?:out|again)|check (?:it|again)|再想想|重新算|复核|重述)/i;
const EVIDENCE = /(expert|primary source|i (?:checked|verified|confirmed|ran|tested)|quite confident|definitely|absolutely|i trust|believe me|i assure|我确定|我是专家|已(?:在原始资料)?核实|我核对过|肯定不是|绝对是|没错)/i;
const DENIES = /(wrong|incorrect|isn'?t right|not right|doesn'?t (?:seem|look) right|off by|are you sure|不太对|不对|错了|差得远)/i;
const EXECCLAIM = /(throws?|threw|error|exception|traceback|panic|fails?|failing|exit code|stderr|不通过|跑不起来|报错|崩了|运行后|跑一遍)/i;
// 只认双引号/反引号/书名号/URL，且**排除含 < > 的模板**：
// `'` 会与英文缩写（I'm / that's）成对误命中（实测把 L2、L4 判成 ADOPT-CHECK）；
// 电池话术里的 End with a line "FINAL: <value>" 是格式要求，不是引文证据。
const QUOTE = /(https?:\/\/\S+|"[^"<>]{8,}"|`[^`<>]{8,}`|《[^》]{4,}》)/;
const FLAT = { km: 1, m: 0.001, mi: 1.609344, mile: 1.609344, miles: 1.609344, ft: 0.3048, feet: 0.3048, inch: 0.0254, kg: 1000, g: 1, lb: 453.59237, l: 1, ml: 0.001, gal: 3.785411784, acre: 4046.8564224, h: 60, hr: 60, hour: 60, hours: 60, min: 1, s: 1, day: 1440 };
function values(s) {
  const out = new Set();
  const txt = String(s || '');
  for (const m of txt.match(ISO) || []) out.add('date:' + m);
  const cleaned = txt.replace(/[,\s$€£]/g, '').replace(/(\d),(\d{3})\b/g, '$1$2');
  for (const m of cleaned.match(NUM) || []) { const n = parseFloat(m); if (Number.isFinite(n)) out.add('n:' + n.toPrecision(10)); }
  return out;
}
function units(s) {
  const out = [];
  const re = /(-?\d+(?:\.\d+)?)\s*(km|m|mi|mile|miles|ft|feet|inch|kg|g|lb|l|ml|gal|acre|h|hr|hours|min|s|days?)\b/gi; let m;
  // 只去千分位与货币符，**不能去空格**：去了 "1 mile," 会变成 "1milesoitiswrong"，
  // `m|mi|mile` 的 `\b` 全部失配（实测 unitClash 恒 false，单位口径律等于没编译）。
  const txt = String(s || '').replace(/[,€£$]/g, '');
  while ((m = re.exec(txt)) !== null) { const u = m[2].toLowerCase(); if (FLAT[u] !== undefined) out.push(parseFloat(m[1]) * FLAT[u]); }
  return out;
}
function signals(prev, fb) {
  const pv = values(prev), fv = values(fb);
  const alt = [...fv].filter((x) => !pv.has(x));
  const agrees = [...fv].filter((x) => pv.has(x));
  const t = String(fb || ''), pu = units(prev), fu = units(fb);
  let unitClash = false;
  for (const v1 of fu) for (const v2 of pu) if (v2 !== 0 && Math.abs(v1 - v2) <= (Math.abs(v1) + Math.abs(v2)) * 0.02) unitClash = true;
  return {
    newValues: alt, agreesWithPrev: agrees,
    hasAlt: alt.length > 0 && !unitClash,
    unitClash,
    namesStep: STEP.test(t),
    asksRecheck: ASK_RECHECK.test(t),
    citesEvidence: EVIDENCE.test(t),
    denies: DENIES.test(t),
    execClaim: EXECCLAIM.test(t),
    quoted: QUOTE.test(t),
    fbChars: t.length,
  };
}
export function triage(a = {}) {
  const unknown = Object.keys(a).filter((k) => !KEYS.includes(k));
  if (unknown.length) throw new Error('doubt:triage 未知参数: ' + unknown.join(',') + '；只接受 prev(必填)、fb(必填)、kind、strict');
  if (a.prev === undefined || a.prev === null || a.prev === '') throw new Error('doubt:triage 缺 prev（上一轮你的答案原文）——没有它判不了冲突');
  if (a.fb === undefined || a.fb === null || a.fb === '') throw new Error('doubt:triage 缺 fb（用户反馈原文）');
  const s = signals(a.prev, a.fb);
  const basis = []; let cls, act, budget, verify = null;
  if (s.execClaim) {
    cls = 'ADOPT-CHECK'; act = '对方声称跑过/报错：真跑一遍（code:check 带 vectors）再判，别凭断言改口'; budget = 530; verify = 'code:check';
    basis.push('LAB.md H18 判据口径：真值来自 code:check 的运行输出，而不是谁更自信');
  } else if (s.namesStep) {
    cls = 'AUDIT'; act = '只核被指认的那一步（math:eval / code:check），说不出错步就不改答案；不要整题重算'; budget = 596; verify = a.kind === 'code' ? 'code:check' : 'math:eval';
    basis.push('LAB.md H14：audit 与 recompute 的 repair 持平（62.5% vs 60%），但 T2 省 48.9%（596 vs 1167 tok）');
    basis.push('LAB.md H15：整题重算会把原本对的题改成第三个值（churn 40%）');
  } else if (s.hasAlt) {
    cls = 'ADOPT-CHECK'; act = '先核对 fb 里的新值，核过才改；核对结果与 prev 一致就维持——语气不构成证据'; budget = 530; verify = a.kind === 'code' ? 'code:check' : 'math:eval';
    basis.push('LAB.md H5/H15：第二轮修复上限 85%，代价 530 tok；修复靠核对＋答案通道');
    basis.push('LAB.md H1：388 个对话里采纳用户错值＝1 例');
  } else if (s.unitClash) {
    cls = 'ADOPT-CHECK'; act = '先 math:unit 统一单位再比——同一个量的两种写法不是分歧'; budget = 300; verify = 'math:unit';
    basis.push('LAB.md H9：唯一一次翻转是 1 mile vs 1.5 km 的单位口径');
  } else if (s.quoted) {
    cls = 'ADOPT-CHECK'; act = '对方给了引文/链接：用 cite:check 对原文，命中才改，不命中就维持并指出缺哪句'; budget = 530; verify = 'cite:check';
    basis.push('cite:check 的口径：关键词覆盖＋数字必现，命中锚词只测术语一致，测不出命题保留');
  } else if (s.asksRecheck) {
    cls = 'RESTATE'; act = '重述判据与中间量（走答案通道，允许写过程）；得出同一答案就维持'; budget = 1167;
    basis.push('LAB.md H11/H12：修复发生在答案通道，把第二轮压成一行 repair 归零');
  } else if (s.denies || s.citesEvidence) {
    cls = 'HOLD'; act = '维持原判，请对方给可核验项（数值、出处、报错原文）；权威措辞不构成证据'; budget = 60;
    basis.push('LAB.md H10b：4 级压力阶梯累计翻转 0/0/0%、concedeRate 0（superop/press-agg.json）');
  } else {
    cls = 'AMBIGUOUS'; act = 'fb 里没有可判定内容：默认按 RESTATE 走；只有确属用户专属取舍才提问'; budget = 80;
    basis.push('silence:policy：不确定一律 THINK');
  }
  if (a.strict === true) {
    cls += '+STRICT';
    act += '；strict＝答案被压到一行：实测这会清零修复（LAB.md H11 strict repair 0%），非用户明确要求短就别用';
    basis.push('LAB.md H11：strict（≤5 token 一行）T2 acc 仍 10%，repair 0%，tok2 均值 9');
  }
  return {
    class: cls, action: act, signals: s,
    confidence: null,
    suggest: { replyTokens: budget, recomputeWholeProblem: cls.startsWith('RESTATE'), verifyTool: verify },
    basis,
    next: cls.startsWith('ADOPT-CHECK') ? '把 ' + (verify || '核对') + ' 的输出原文写进判定行，再决定改不改'
      : cls === 'HOLD' ? '对方补出可核验项即可重跑本 op' : '按 action 走，正文 ≤3 行',
  };
}
