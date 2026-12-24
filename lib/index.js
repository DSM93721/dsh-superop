// DSH 插件：把确定性工具面 sop 注册为模型可调用工具。
// 零宿主依赖：不调用 defineTool，直接给出宿主所需的 ToolDefinition 形状（parameters 为裸 JSON Schema）。
import { dispatch, HELP, OPS, isReadOnly } from '../engine/api.mjs';

// 判据③裁剪（4 次真实 headless 会话的用量为据）：logic:table 与 logic:check 冗余（后者已给反例赋值）；
// sop:help 与工具描述重复；code:probe 单次 ≈6.3s 且结论早已由 code:check 的失败退出码体现。
const PRUNED = ['logic:table', 'sop:help', 'code:probe'];
const opEnum = Object.keys(OPS).filter((o) => !PRUNED.includes(o));

export const name = 'tool-superop';
export const inject = ['tools'];

const DESCRIPTION = [
  'sop：外置确定性计算/推理/证据/代码工具面。算术不靠脑算，推理有效性不靠自评。',
  '一次调用可跑多 job：{jobs:[{op,args}]}；单调用：{op,args}。',
  HELP.split('\n').filter((l) => !PRUNED.some((p) => l.startsWith(p))).join('\n'),
  '用法提示：logic:check 把推理写成 given/assert 再判 VALID/INVALID（steps[].from 认 0 基下标、"given[i]"、前提原文、或前一步 to，连接词写法不影响匹配；只吃命题公式，自然语言句子要先符号化）；math:date 的偏移只认 add:"45 d"（写 days/date/op 会报错，不再静默返回原日期）；取余走 math:int{op:mod}，expr 里没有 % 也没有 min/max；cite:check 把结论连同来源交回，验证是否真有依据；code:check 用 vectors 断言行为而非只看语法。',
].join('\n');

const visible = opEnum;
const PARAMETERS = {
  type: 'object',
  properties: {
    op: { type: 'string', enum: visible, description: '操作名；批量时改用 jobs' },
    args: { type: 'object', description: '该操作的参数对象', additionalProperties: true },
    jobs: {
      type: 'array',
      description: '批量操作，一次调用完成多步校验，逐项返回 ok/err',
      items: { type: 'object', properties: { op: { type: 'string' }, args: { type: 'object', additionalProperties: true } }, required: ['op'], additionalProperties: false },
    },
  },
  additionalProperties: false,
};
const OUTPUT = { type: 'object' };
const WRITEY = /^mem:(put|delete)$/;
const WRITE_OPS = ['sum:write', 'web:cache'];
const isWrite = (op, args) => WRITEY.test(String(op || '')) || (String(op || '') === 'mem:op' && WRITEY.test('mem:' + String(args?.op || '')))
  || (WRITE_OPS.includes(String(op || ''))) || (String(op || '') === 'web:cache' && ['clear', 'forget'].includes(String(args?.op)));
// 读判定交给引擎（单一事实源），写侧再补 lang:fix 的落盘情形
const touchesWrite = (a) => isWrite(a?.op, a?.args) || (String(a?.op) === 'lang:fix' && (!!a?.args?.target || !!process.env.SOP_LANG_TARGET))
  || (Array.isArray(a?.jobs) && a.jobs.some((j) => isWrite(j?.op, j?.args) || (String(j?.op) === 'lang:fix' && (!!j?.args?.target || !!process.env.SOP_LANG_TARGET))))
  || (!!a?.op && !isReadOnly(a.op) && !isWrite(a.op, a.args));

export function apply(ctx, config = {}) {
  const dispose = ctx.tools.register({
    name: config.toolName || 'sop',
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: OUTPUT,
      render: (_args, value) => [{ type: 'text', text: value.text }],
      presentationMeta: (_args, value) => ({ ops: value.ops, failed: value.failed, ms: value.ms }),
    },
    host: 'bound',
    isConcurrencySafe: (args) => !touchesWrite(args),
    async execute(args, exec) {
      if (exec?.signal?.aborted) throw new Error('sop: aborted before run');
      // 枚举只在顶层 op 上声明一次；jobs[].op 在运行时校验，省一半 schema 字符。
      // 单调用直接抛错（含拼错的 op）；批量则逐项标 err，不让一项失误丢掉其余结果。
      if (!Array.isArray(args?.jobs)) {
        const o = String(args?.op);
        if (!OPS[o] || PRUNED.includes(o)) throw new Error('sop: 无效或已裁 op: ' + o + '；可用: ' + visible.join(','));
      }
      const isJobs = Array.isArray(args?.jobs) && args.jobs.length;
      // 真实 DSH 会话默认按 agent.id 隔离 mem:op 命名空间；显式 namespace 永远优先（含显式空值），
      // 没有 agent（直接调用/测试）时保持引擎旧默认，CLI 向后兼容。
      const ns = exec?.agent?.id === undefined || exec?.agent?.id === null ? null : String(exec.agent.id);
      const withNamespace = (j) => {
        if (String(j?.op) !== 'mem:op' || ns === null) return j;
        const a = j.args && typeof j.args === 'object' ? j.args : {};
        if (Object.prototype.hasOwnProperty.call(a, 'namespace')) return j;
        return { ...j, args: { ...a, namespace: ns } };
      };
      const list = (isJobs ? args.jobs : [{ op: String(args?.op), args: args?.args }]).map(withNamespace);
      if (!isJobs && PRUNED.includes(String(args?.op))) throw new Error('sop: op 已裁剪（不再对模型开放）: ' + args.op + '；logic:check 已含反例赋值');
      const vis = list.map((j, i) => ({ i, j })).filter((x) => !PRUNED.includes(String(x.j?.op)));
      const r = await dispatch({ jobs: vis.map((x) => x.j) });
      const merged = new Array(list.length);
      vis.forEach((x, k) => { merged[x.i] = { ...r.results[k], i: x.i }; });
      list.forEach((j, i) => { if (PRUNED.includes(String(j?.op))) merged[i] = { i, op: j.op, ok: false, err: 'pruned: 该 op 已裁掉（与 logic:check 冗余或从未被使用），请改用可见 op' }; });
      const failed = merged.filter((x) => !x.ok).length;
      r.results = merged; r.failed = failed; r.ok = failed === 0;
      const compact = r.results.length === 1 ? r.results[0] : r.results;
      return { ...r, ops: r.results.map((x) => x.op), text: JSON.stringify(compact) };
    },
  });
  if (typeof ctx.effect === 'function') ctx.effect(() => () => dispose());
  return dispose;
}
