# Experimental algedonic advisory row (`tool-algedonic`, 0.7.0+)

This Host row is **default off** and **advisory only**. It turns trusted runtime events into a small,
structured exception digest for the responsible agent (nearest live parent, falling back to root), with
bounded delivery and explicit acknowledgement. It never automatically stops, restarts, or reassigns work.
It is not a production safety boundary.

## Enable

```yaml
- id: tool-algedonic
  name: './lib/algedonic/index.js'
  config:
    enabled: true
    k: 1
    logFile: ./algedonic-log.jsonl       # optional; default cwd/algedonic-log.jsonl
    stateFile: ./algedonic-state.json    # optional; default cwd/algedonic-state.json
    rules:
      repeatThreshold: 3
      repeatWindow: 6
      ignoreRepeatTools: ['wait_agent', 'alarm_ack', 'board_list', 'rel_status', 'list_agents']
      errorThreshold: 3
      stepTokenThreshold: 20000
```

When `enabled` is not exactly `true`, the row registers no tools/listeners and creates no files. `k` is
the maximum number of exception IDs delivered in one target `agent/pre-step`; it must be a positive
integer. Defaults are in `lib/algedonic/rules.js`.

## Rules (pure deterministic core)

Observations come from `session/event` (`tool/call`, `tool/result`, `assistant/message` usage), not from
model self-report. `AlgedonicMonitor` in `lib/algedonic/rules.js` is a pure state machine:

- `REPEATED_TOOL_CALL`: the same tool + canonical arguments appears `repeatThreshold` times in the last
  `repeatWindow` calls of that session. Polling tools in `ignoreRepeatTools` are ignored. It emits when
  the count equals the threshold, so a long identical run does not flood.
- `TOOL_ERROR_STREAK`: consecutive explicit **fatal** `tool/result` failures reach `errorThreshold`;
  a success resets the streak. Known business rejections (`already-claimed`, `already-completed`,
  `not-owner`, `unknown-task`) are `fatal=false` and do not count. Results without a structured `ok`
  are unknown and do not count as fatal.
- `STEP_TOKEN_SPIKE`: one committed assistant step has `totalTokens >= stepTokenThreshold`.

Each emitted exception has `type`, `sessionId`, `priority`, `at`, and rule evidence.

## Routing, digest, ACK

- A live child exception goes to its nearest live `parentSession`; if that parent is unavailable it falls
  back to the tree root. Root exceptions target root. This is not a multi-level delivery guarantee for
  inactive ancestors.
- Exceptions queue per target and are delivered at the target's next `agent/pre-step` as at most `k`
  compact plain-text lines in an `[ALGEDONIC DIGEST — advisory only, no automatic action]` message.
- Each exception gets an `ALG:...` id. The model can call `algedonic_ack` with exact `id`,
  `decision` in `ACK|ESCALATE|IGNORE`, and `reason`; unknown ids return `ok:false`. ACKs are advisory
  records, not enforcement.
- `algedonic-log.jsonl` records `exception`, `digest`, and `ack` rows. `algedonic-state.json` persists
  pending/seen/acked state for local single-writer restart recovery (pending queue survives
  normal restart). It is not a multi-process transaction, has no lease/crash recovery, and is not an OS
  boundary.

## Evidence and limits (from the research mirror)

- Phase 0 replay over 5 existing log directories (35 sessions, 221 tool calls, 117 usage steps) found
  48 explicit `ok:false` results were all `claim_task already-claimed`; naive error-streak rules fired
  on two normal v4 worker sessions, while fatal classification produced zero triggers. A strict token
  threshold of 15000 fired on five steps of one normal long-context root; the 20000 default produced
  no triggers in that corpus. The repeat rule produced no triggers (no real positive repeated-mutating
  example in that corpus). These are operational triggers, not labelled precision/recall.
- Unit tests: `test/algedonic/rules.test.mjs` (7) + `test/algedonic/row.test.mjs` (5). They cover
  default-off zero registration, benign vs fatal failures, K bounds, nearest-parent/root routing,
  ACK/unknown id, and pending state across a fresh instance.
- An original single-root headless smoke was REFUTED because the test patch did not mount `tool-superop`;
  it is preserved. A new Phase 1B smoke patch explicitly mounted `tool-superop` and passed 10/10 checks:
  two identical `sop math:eval` calls → one `REPEATED_TOOL_CALL` (`ALG:REPEATED_TOOL_CALL:e7cba827`) →
  one digest at the next pre-step → `algedonic_ack` ACK with `ok:true` → final `ALGE_ACKED` (exit 0,
  28.318s). This verifies only that mechanism in that one run; it does not verify child→parent real E2E,
  fatal/token real E2E, K>1, model quality, token savings, or production safety.

Research status boundary: CALG-01/03 are small deterministic mechanism pilots, not Cybersyn/OGAS
historical restoration or LLM efficacy. The algedonic row is an experimental translation, default off.
