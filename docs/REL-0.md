# REL self-governance (prototype)

Soft REL-0 self-binding gates and a deterministic numeric self-mirror for DeepSeek Harness 0.3.0-rc.5.

## Tools

- `rel_bind`: declare task-specific commitments. Checkers are fixed: `file_exists`, `file_contains` on a workspace-relative file, or `metric_min` over REL counters (for example `metricsCalls >= 1`). Scope lists the tools blocked until the check passes; default `present` + `rel_submit`.
- `rel_verify`: run checkers and record evidence; failures become typed tool errors with corrective context.
- `rel_status`: read the current sidecar ledger.
- `rel_submit`: final check of every commitment; accepts only current, verified evidence.
- `rel_metrics`: numeric snapshot for this session — token usage, latencies, character counts, workload, tools/workflow, answer-surface signals, REL events, and measurable silence proxies.

## Measurement boundary

Token counts come from provider-reported `assistant/message.usage`. First-visible and reasoning-lead latencies come from DSH's timed stream records. The silence fields are observable proxies only. They are **not** hidden activations, private chain-of-thought, or subjective experience. Difficulty is reported as a measurable workload/correlate vector, not a validated difficulty score.

## Soft boundary

This is a research prototype, not an OS sandbox. The plugin assumes it is installed in an isolated CLI profile and that a malicious model is out of scope. A model with full access to the ledger files or plugin source could tamper with them. Gate denials are enforced while the in-memory ledger is intact; direct final free text is not intercepted. A `turn-stopping` listener may steer once more after already-published text, with a cap.

## Configuration

The bundle patch supplies `{}`. Environment variables for an isolated run: `REL_WORKSPACE_ROOT`, `REL_STATE_DIR`, `REL_METRICS_DIR`, `REL_ALLOW_EMPTY_SUBMIT=1`, `REL_ALWAYS_SUBMIT=1`, `REL_MAX_STEER`, `REL_REQUIRE_METRICS=1` (optional close gate: steer once when no `rel_metrics` call was recorded), `REL_MAX_METRICS_STEER`, `REL_FIXED_COMMITMENTS=<json file or array>` (externally fixed commitments auto-bound on session creation), `REL_FIXED_ONLY=1` (disable `rel_bind`; the fixed checklist is the only source), `REL_SILENCE_MS`, `REL_GUIDANCE=0`.

Default workspace root is the Host process cwd. Default state is under the OS temp directory. The ledger is a sidecar keyed by session id; it can be reloaded by the same session id, but it is not part of the session log.

## Research status (2026-12-25)

See [RESEARCH-STATUS.md](RESEARCH-STATUS.md). In short: mechanism-level behaviour is tested; task efficacy and strong self-control are not established. The external non-writable profile/OS boundary is still missing. A storageDomain probe showed that default `single` layout loses concurrent cross-process updates, while the shipped plugin still uses its JSON sidecar ledger and does not automatically inherit it into forked children. BudgetReply pilots found fixed external enforcement useful in a ceiling-limited task but self-selected binding tied the fixed gate; none of these are confirmatory results. Separately, a research-side opt-in C04b tree-budget monitor hardened its grandchild attribution, boundary and restart behavior (18/18 unit tests plus one pre-registered two-child E2E); it is not shipped in this bundle and is single-writer, not a multi-process transaction.
