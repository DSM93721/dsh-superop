import assert from 'node:assert/strict'
import { apply, classifyPayloadFailure, codeOf, outcomeDecision, sopErrorKind } from '../lib/outcome-typing/index.js'

const content = [{ type: 'text', text: 'original output, unchanged' }]

assert.equal(classifyPayloadFailure('web_fetch', { statusCode: 200, body: {}, truncated: false }), null)
assert.deepEqual(classifyPayloadFailure('web_fetch', { statusCode: 429 }), {
  kind: 'rate-limit', kinds: ['rate-limit'], reason: 'HTTP 429', statusCode: 429,
})
assert.equal(classifyPayloadFailure('web_fetch', { statusCode: 400 }).kind, 'remote-error-body')
assert.equal(classifyPayloadFailure('pwsh', { kind: 'foreground', exitCode: 1, timedOut: false }).kind, 'local-tool-error')
assert.equal(classifyPayloadFailure('pwsh', { kind: 'foreground', exitCode: 0, timedOut: false }), null)
assert.equal(classifyPayloadFailure('pwsh', { kind: 'foreground', exitCode: null, timedOut: true }).kind, 'timeout')
assert.equal(classifyPayloadFailure('pwsh', { kind: 'background', jobId: 'j' }), null)
assert.equal(sopErrorKind('priv:DENY 非 https：http:'), 'policy-denied')
assert.equal(sopErrorKind('net:TimeoutError host=example.org ms=9000'), 'timeout')
assert.equal(sopErrorKind('net:HTTP 503 upstream'), 'remote-error-body')
assert.equal(sopErrorKind('cite: source not found: LAB.md'), 'local-tool-error')
assert.equal(classifyPayloadFailure('sop', { failed: 0, ok: true, text: '{"ok":true}' }), null)
assert.equal(classifyPayloadFailure('sop', { failed: 1, text: '{"i":0,"op":"cite:check","ok":false,"err":"cite: needs text"}' }).kind, 'local-tool-error')
assert.equal(classifyPayloadFailure('sop', {
  failed: 1,
  results: [{ i: 0, op: 'web:fetch', ok: false, err: 'net:TimeoutError host=x ms=9000' }],
}).kind, 'timeout')
assert.equal(classifyPayloadFailure('sop', {
  failed: 2,
  results: [
    { ok: false, err: 'priv:DENY 非 https：http:' },
    { ok: false, err: 'net:TimeoutError host=x' },
  ],
}).kind, 'policy-denied')
assert.equal(classifyPayloadFailure('grep', { text: 'No matches found' }), null)

const original = { isError: false, value: { statusCode: 400 }, content }
const decision = outcomeDecision({ name: 'web_fetch' }, original)
assert.equal(decision.kind, 'block')
assert.equal(decision.feedback, content)
assert.equal(decision.info.name, 'ToolOutcomeError')
assert.equal(decision.info.code, 'OUTCOME_REMOTE_ERROR_BODY')
assert.equal(decision.info.outcome_kind, 'remote-error-body')
assert.equal(original.isError, false)
assert.equal(outcomeDecision({ name: 'web_fetch' }, { isError: true, error: { message: 'x' }, content }), null)
assert.equal(codeOf('local-tool-error'), 'OUTCOME_LOCAL_TOOL_ERROR')

// Wiring check: the merged row installs exactly one root post-execute waterfall listener.
let handler = null
let eventName = null
apply({ on(event, fn) { eventName = event; handler = fn; return () => {} } })
assert.equal(eventName, 'tools/post-execute')
assert.equal(typeof handler, 'function')
const blocked = await handler({ name: 'pwsh' }, { isError: false, value: { kind: 'foreground', exitCode: 7, timedOut: false }, content }, async () => ({ kind: 'accept' }))
assert.equal(blocked.kind, 'block')
assert.equal(blocked.info.code, 'OUTCOME_LOCAL_TOOL_ERROR')
assert.equal(blocked.info.exit_code, 7)
const passedThrough = await handler({ name: 'pwsh' }, { isError: false, value: { kind: 'foreground', exitCode: 0, timedOut: false }, content }, async () => ({ kind: 'accept' }))
assert.deepEqual(passedThrough, { kind: 'accept' })

console.log('outcome-typing (merged): assertions passed')
