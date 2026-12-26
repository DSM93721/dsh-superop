# Outcome typing: typed envelopes for payload-level tool failures

Since **0.8.0**, `@dsm93721/dsh-superop` includes the behavior that previously lived in the separate
`@local/dsh-outcome-typing` bundle. The merged row is `tool-outcome-typing`
(`./lib/outcome-typing/index.js`); it is enabled by default and keeps the original row id.

## What it does

A root `tools/post-execute` listener inspects the structured value of an otherwise successful tool
dispatch. When it recognizes a payload-level failure, it returns a DSH error decision with the original
model-visible content unchanged, so DSH materializes the same typed envelope used for thrown tool errors:

| tool | payload signal | `outcome_kind` |
|---|---|---|
| `web_fetch` | `statusCode >= 400` (429 is separate) | `rate-limit` / `remote-error-body` |
| `pwsh` / `bash` / `shell` | foreground `exitCode != 0` or `timedOut` | `local-tool-error` / `timeout` |
| `sop` | any returned batch entry with `ok === false` | `policy-denied` / `timeout` / `rate-limit` / `remote-error-body` / `local-tool-error` |

For a classified result the decision is:

```json
{
  "kind": "block",
  "feedback": "original model-visible content, byte-for-byte unchanged",
  "info": {
    "name": "ToolOutcomeError",
    "code": "OUTCOME_<KIND>",
    "outcome_kind": "<kind>",
    "outcome_kinds": ["<all unique kinds in a batch>"],
    "reason": "<short structured reason>"
  }
}
```

Applicable results also add `status_code` or `exit_code`. A mixed `sop` batch gets one stable head kind
(priority: `rate-limit`, `policy-denied`, `timeout`, `remote-error-body`, `local-tool-error`) while
retaining every unique kind in `outcome_kinds`. Already-error results are left alone; grep
`No matches found` is a successful zero-hit search and is not classified.

## Scope and limits

- This only labels outcomes. It does **not** retry, sleep, back off, change tool arguments, or alter the
  original content the model sees.
- Whether the extra typed metadata changes model recovery behaviour is a separate empirical question;
  the merge does not claim a new behavioural or cost improvement.
- The classifier is rooted in the Host `tool-outcome-typing` row. It applies to tool calls in that
  root/profile, not as an OS-level monitor for arbitrary processes. If another plugin also listens on
  `tools/post-execute`, waterfall order is composition-defined; do not mount both the legacy standalone
  bundle and this row, because that installs the same listener twice.

## Where it came from

- Original standalone package: `@local/dsh-outcome-typing` 0.1.0
  (`research-review/harness-outcome-typing`).
- Merged implementation: [../lib/outcome-typing/index.js](../lib/outcome-typing/index.js).
- Regression tests: [../test/outcome-typing.test.mjs](../test/outcome-typing.test.mjs) (classification,
  envelope fields, unchanged content, pass-through and listener wiring).
- The standalone bundle is retired/disabled in this profile; `dsh-superop`'s row is the only active
  installation.
- Live merge evidence (fresh subagent `ea1bb56e-95f7-4529-a2d6-2671bf555df5`, one `pwsh exit 7`):
  [../test/evidence/outcome-typing-live-0.8.0.json](../test/evidence/outcome-typing-live-0.8.0.json).
  The raw `tool/result` was `isError=true` with `ToolOutcomeError` / `OUTCOME_LOCAL_TOOL_ERROR` and
  `exit_code=7`; the model-visible text stayed `(no output)\n[exit code: 7]` as designed.

## Verify

```powershell
node test/outcome-typing.test.mjs
node test/contract.mjs
node test/schema-check.mjs
```

Then recompose the profile and check a fresh session's `tool/result` for a payload-level failure: the
envelope should show `isError=true`, `error.name="ToolOutcomeError"`, `error.code="OUTCOME_..."`, and the
original content text unchanged. This is separate from unit tests, which do not boot DSH.
