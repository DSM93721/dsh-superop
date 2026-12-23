// priv: 出站请求隐私守门 —— 发送前扫描/脱敏/否决，并把「会发出去什么」摊开给模型看
export const PATTERNS = [
  { id: 'KEY_OPENAI', re: /\bsk-[A-Za-z0-9_\-]{16,}\b/g, act: 'block', why: 'API 密钥' },
  { id: 'KEY_GH', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, act: 'block', why: 'GitHub token' },
  { id: 'KEY_AWS', re: /\bAKIA[0-9A-Z]{16}\b/g, act: 'block', why: 'AWS AK' },
  { id: 'KEY_JWT', re: /\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b/g, act: 'block', why: 'JWT' },
  { id: 'KEY_BEARER', re: /\bBearer\s+[A-Za-z0-9._\-]{16,}/gi, act: 'block', why: 'Bearer 头' },
  { id: 'CRED_FILE', re: /\.credentials\.ya?ml|credentials\.json|\.netrc\b/g, act: 'block', why: '凭据文件名（指向本机秘密）' },
  { id: 'EMAIL', re: /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, act: 'redact', why: '邮箱' },
  { id: 'PHONE_CN', re: /(?:\+86[- ]?)?1[3-9]\d{9}/g, act: 'redact', why: '手机号' },
  { id: 'ID_CN', re: /\b\d{17}[\dXx]\b/g, act: 'redact', why: '身份证号' },
  { id: 'USER_PATH', re: /[A-Za-z]:(?:\\\\|\\)Users(?:\\\\|\\)([A-Za-z0-9._\-]+)/g, act: 'redact', why: '本机用户名路径' },
  { id: 'HOME_PATH', re: /\/(?:home|Users)\/[A-Za-z0-9._\-]+\//g, act: 'redact', why: '家目录路径' },
];
const BLOCK_HEADERS = ['authorization', 'cookie', 'proxy-authorization', 'x-api-key', 'api-key', 'set-cookie'];
const SECRET_Q = /^(key|token|secret|password|passwd|api[-_]?key|access[-_]?token|sig|signature|auth)$/i;

export function scan(text, extra = []) {
  if (typeof text !== 'string') throw new Error('priv:scan needs string');
  const hits = [];
  let out = text;
  for (const p of [...PATTERNS, ...(extra || []).map((e) => ({ ...e, re: new RegExp(e.re, 'g'), act: e.act || 'redact' }))]) {
    const m = text.match(p.re);
    if (m && m.length) {
      hits.push({ id: p.id, count: m.length, act: p.act, why: p.why, sample: m[0].slice(0, 24) + (m[0].length > 24 ? '…' : '') });
      if (p.act === 'redact') out = out.replace(p.re, (x) => '<' + p.id + ':' + x.length + '>');
    }
  }
  return { hits, blocked: hits.some((h) => h.act === 'block'), redacted: out, redactedChars: text.length - out.length };
}
function ipRisk(host) {
  if (/^127\.|^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.|^169\.254\.|^localhost$|::1$/i.test(host)) return '私环地址（SSRF 风险）';
  return null;
}
export function preflight({ url, headers = {}, body = '', method = 'GET', allow = [], deny = [], allowPrivate = false, maxBodyChars = 4000 } = {}) {
  if (!url || typeof url !== 'string') throw new Error('priv:preflight needs url');
  let u;
  try { u = new URL(url); } catch (e) { throw new Error('priv:preflight bad url: ' + url); }
  const reasons = [], actions = [];
  if (u.protocol !== 'https:') reasons.push('非 https：' + u.protocol);
  if (u.username || u.password) reasons.push('URL 内含 user:pass 凭据');
  const host = u.hostname;
  if (allow.length && !allow.some((a) => host === a || host.endsWith('.' + a))) reasons.push('host 不在白名单');
  if (deny.some((a) => host === a || host.endsWith('.' + a))) reasons.push('host 命中黑名单');
  const priv = ipRisk(host);
  if (priv && !allowPrivate) reasons.push(priv);
  const h = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const lk = k.toLowerCase();
    if (BLOCK_HEADERS.includes(lk)) { actions.push('剥离敏感头 ' + lk); continue; }
    if (lk === 'user-agent') { actions.push('UA 归一（去掉机型/版本指纹）'); h['user-agent'] = 'Mozilla/5.0 (compatible; sop/1.0)'; continue; }
    const s = scan(String(v));
    if (s.blocked) { reasons.push('头 ' + lk + ' 含密钥'); continue; }
    if (s.hits.length) { actions.push('脱敏头 ' + lk); h[lk] = s.redacted; continue; }
    h[lk] = v;
  }
  if (!h['user-agent']) h['user-agent'] = 'Mozilla/5.0 (compatible; sop/1.0)';
  const qs = [...u.searchParams.keys()].filter((k) => SECRET_Q.test(k));
  if (qs.length) { reasons.push('query 含疑似秘密参数：' + qs.join(',')); }
  const bs = scan(String(body || ''));
  if (bs.blocked) reasons.push('body 含密钥类内容');
  let sendBody = bs.redacted;
  let truncated = false;
  if (sendBody.length > maxBodyChars) { sendBody = sendBody.slice(0, maxBodyChars); truncated = true; }
  return {
    verdict: reasons.length ? 'DENY' : 'ALLOW', reasons, actions,
    url: u.toString(), host, method: String(method).toUpperCase(),
    headersSent: h, queryKeys: [...u.searchParams.keys()],
    pii: bs.hits, bodyChars: { original: String(body || '').length, sending: sendBody.length, truncated },
  };
}
export function redactOut(text, max = 4000) {
  const s = scan(String(text || '').slice(0, max * 2));
  return { text: s.redacted.slice(0, max), pii: s.hits };
}
