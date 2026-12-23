// 按 dsh-tools/src/json-schema.ts 的受限子集校验本插件的 parameters / output.schema
const TYPES = ['string', 'number', 'integer', 'boolean', 'null', 'object', 'array'];
const STRUCT = { properties: ['object'], required: ['object'], additionalProperties: ['object'], items: ['array'], enum: ['string', 'number', 'integer', 'boolean', 'null'], const: ['string', 'number', 'integer', 'boolean', 'null'], oneOf: TYPES };
const ANNOT = ['description', 'title', 'default', 'examples'];
function walk(node, path, out) {
  if (node === true || node === false) return;
  if (node === null || typeof node !== 'object' || Array.isArray(node)) { out.push(path + ' 必须是 schema 对象'); return; }
  for (const k of Object.keys(node)) {
    if (k === 'type') continue;
    if (ANNOT.includes(k)) { if (k === 'description' && typeof node[k] !== 'string') out.push(path + '.description 必须是字符串'); continue; }
    if (!Object.hasOwn(STRUCT, k) && k !== 'oneOf') { out.push(path + '.' + k + ' 不在受支持关键字内'); continue; }
    if (Object.hasOwn(node, 'type') && !STRUCT[k].includes(node.type)) out.push(path + '.' + k + ' 不允许出现在 type=' + node.type + ' 上');
  }
  const t = node.type;
  if (t !== undefined && !TYPES.includes(t)) out.push(path + '.type 非法: ' + JSON.stringify(t));
  if (Object.hasOwn(node, 'additionalProperties') && typeof node.additionalProperties !== 'boolean') out.push(path + '.additionalProperties 必须是布尔');
  if (Object.hasOwn(node, 'enum')) {
    const e = node.enum;
    if (!Array.isArray(e) || e.length === 0) out.push(path + '.enum 必须是非空数组');
    else if (t && !e.every((x) => typeof x === (t === 'string' ? 'string' : t === 'number' ? 'number' : t === 'integer' ? 'number' : t === 'boolean' ? 'boolean' : 'object'))) out.push(path + '.enum 元素类型与 ' + t + ' 不符');
  }
  if (Object.hasOwn(node, 'required') && (!Array.isArray(node.required) || node.required.some((x) => typeof x !== 'string'))) out.push(path + '.required 必须是字符串数组');
  if (Object.hasOwn(node, 'properties')) {
    if (node.properties === null || typeof node.properties !== 'object' || Array.isArray(node.properties)) out.push(path + '.properties 必须是对象');
    else for (const [k, v] of Object.entries(node.properties)) walk(v, path + '.properties.' + k, out);
  }
  if (Object.hasOwn(node, 'items')) walk(node.items, path + '.items', out);
  if (Object.hasOwn(node, 'oneOf')) {
    if (!Array.isArray(node.oneOf) || node.oneOf.length < 2) out.push(path + '.oneOf 至少两项');
    else node.oneOf.forEach((v, i) => walk(v, path + '.oneOf[' + i + ']', out));
  }
}
export function checkSchema(name, schema) { const out = []; walk(schema, name, out); return out; }
if (process.argv[1] && process.argv[1].endsWith('schema-check.mjs')) {
  const { apply } = await import('../lib/index.js');
  let cap = null;
  apply({ tools: { register: (t) => { cap = t; return () => {}; } }, effect: (f) => f() }, {});
  const v = [...checkSchema('parameters', cap.parameters), ...checkSchema('output.schema', cap.output.schema)];
  console.log(JSON.stringify({ tool: cap.name, violations: v.length, detail: v.slice(0, 10), keys: Object.keys(cap.parameters.properties.args) }));
  process.exit(v.length ? 1 : 0);
}
