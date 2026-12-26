// Turn tool-payload failures into the same envelope already used by thrown tools.
// Merged from @local/dsh-outcome-typing; mounted on the root profile via tool-outcome-typing.

export const name = 'outcome-typing'
export const inject = ['tools']

export const ERROR_NAME = 'ToolOutcomeError'
export const codeOf = (kind) => 'OUTCOME_' + String(kind).toUpperCase().replace(/[^A-Z0-9]+/g, '_')

const textOf = (blocks) => (Array.isArray(blocks) ? blocks : [])
  .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
  .map((b) => b.text)
  .join('\n')

/** Classify one failed `sop` batch entry from its structured error text. */
export function sopErrorKind(err) {
  const s = String(err ?? '')
  if (/priv:DENY/i.test(s)) return 'policy-denied'
  if (/Timeout|timed out|ETIMEDOUT/i.test(s)) return 'timeout'
  if (/rate.?limit|too many requests|\b429\b/i.test(s)) return 'rate-limit'
  if (/^net:|HTTP\s*[45]\d\d/i.test(s)) return 'remote-error-body'
  return 'local-tool-error'
}

function pickKind(kinds) {
  if (kinds.length <= 1) return kinds[0]
  // A batch may mix failures (for example one denied host and one timeout).
  // Preserve the complete set, while assigning the envelope one stable head.
  const order = ['rate-limit', 'policy-denied', 'timeout', 'remote-error-body', 'local-tool-error']
  return order.find((k) => kinds.includes(k)) || kinds[0]
}

function failureFromSop(value) {
  let entries = Array.isArray(value?.results) ? value.results : null
  if (!entries && typeof value?.text === 'string') {
    try {
      const decoded = JSON.parse(value.text)
      entries = Array.isArray(decoded) ? decoded : [decoded]
    } catch {}
  }
  if (!entries) return null
  const failed = entries.filter((entry) => entry && entry.ok === false)
  if (!failed.length) return null
  const kinds = [...new Set(failed.map((entry) => sopErrorKind(entry.err)))]
  return {
    kind: pickKind(kinds),
    kinds,
    reason: failed.map((entry) => String(entry.err ?? 'ok:false')).join('; ').slice(0, 500),
  }
}

/**
 * Return an `outcome_kind` for known payload-level failures, or null when the
 * canonical result is already an error or is a genuine success / zero result.
 * Deliberately does not classify grep "No matches found": that is a successful
 * search with zero hits, not an error.
 */
export function classifyPayloadFailure(toolName, value) {
  if (!value || typeof value !== 'object') return null

  if (toolName === 'web_fetch') {
    const status = value.statusCode
    if (Number.isInteger(status) && status >= 400) {
      return {
        kind: status === 429 ? 'rate-limit' : 'remote-error-body',
        kinds: [status === 429 ? 'rate-limit' : 'remote-error-body'],
        reason: 'HTTP ' + status,
        statusCode: status,
      }
    }
    return null
  }

  if (toolName === 'pwsh' || toolName === 'bash' || toolName === 'shell') {
    if (value.kind === 'foreground') {
      if (Number.isInteger(value.exitCode) && value.exitCode !== 0) {
        return {
          kind: 'local-tool-error',
          kinds: ['local-tool-error'],
          reason: 'exit code ' + value.exitCode,
          exitCode: value.exitCode,
        }
      }
      if (value.timedOut === true) {
        return { kind: 'timeout', kinds: ['timeout'], reason: 'command timed out' }
      }
    }
    return null
  }

  if (toolName === 'sop') return failureFromSop(value)
  return null
}

/**
 * Pure post-execute policy. Keeping this exported makes the classification
 * testable without booting the host, while `apply` below installs the same
 * function on the live waterfall.
 */
export function outcomeDecision(exec, result) {
  if (!result || result.isError) return null
  const failure = classifyPayloadFailure(exec?.name, result.value)
  if (!failure) return null
  return {
    kind: 'block',
    // Preserve the original model-visible content. Only the envelope changes.
    feedback: result.content,
    info: {
      name: ERROR_NAME,
      code: codeOf(failure.kind),
      outcome_kind: failure.kind,
      outcome_kinds: failure.kinds,
      reason: failure.reason,
      ...failure.statusCode !== undefined ? { status_code: failure.statusCode } : {},
      ...failure.exitCode !== undefined ? { exit_code: failure.exitCode } : {},
    },
  }
}

export function apply(ctx) {
  ctx.on('tools/post-execute', async (exec, result, next) => {
    return outcomeDecision(exec, result) ?? next()
  })
}
