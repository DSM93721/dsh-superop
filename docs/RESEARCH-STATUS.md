# REL research status (2026-12-25)

This file records what the research currently supports for the experimental REL-0 tools in this bundle. It is a status note, not a guarantee.

## Supported (mechanism-level)

- Soft runtime gates, typed verify/deny feedback, `rel_submit`, optional close-gate steering, and numeric self-mirroring work in isolated headless sessions.
- The turn-closing gate cannot retract free text already published; close-gate steering is capped.
- `ctx.storageDomain` probes showed durable read-back after process restart, acknowledged-write crash survival, `already-open` on duplicate open, reopen after close, and forked child sessions not inheriting the parent's session-keyed record. See the research mirror's `r5a/storage-probe` results.
- Since 0.3.3, `SessionLedger.save()` uses a unique temporary filename and retries only transient Windows fs-sharing errors (`EPERM`/`EACCES`/`EBUSY`), cleaning up on failure. This addresses observed C06a/C06b transient replace failures; it is not a cross-process transaction, does not merge concurrent in-memory ledgers, and does not change REL efficacy.
- Since 0.4.0, the default-off `tool-control` row can mount the hardened C04b tree-budget monitor inside the Host (root+subagent committed usage, strict `treeCumulative > cap`, one `BUDGET_BREACH` at the next root pre-step, sidecar restart idempotence). In the bundle it is covered by the copied hardened monitor tests (18/18) plus 2 row smoke tests. This is an opt-in experimental control surface, not a new default tool and not an efficacy/H4 claim.
- Since 0.5.0, the default-off `tool-blackboard` row exposes local-file claim/notes/complete tools when enabled; the read-only `c03a-review` skill is mounted in SOP Loop as a manual/independent-rater template. The skill is not auto-scored and the blackboard has no quality/thinking efficacy claim.
- Research-side C04b tree-budget monitor hardening (not shipped in this bundle) passed M1–M3 pure unit tests 18/18 and one pre-registered two-child E2E: cap 40000, root 25201 + children 8196 + 8287 = 41684, one alarm/injection/ack with the same id, final `TREE_HARDENED_ACKED`, sidecar emitted=true. Grandchild attribution, ordering, strict `>` boundary, and restart idempotency are covered by local unit tests. Its JSON state is a **single-writer** sidecar (temp+rename), not a multi-process transaction or crash-instant exactly-once guarantee. See https://github.com/DSM93721/rel-self-governance/blob/main/c04b-tree/C04B-TREE-HARDENING-RESULTS.md .

## Not established

- No task-efficacy confirmation for REL. Earlier CounterRun-24 and PolicyShift prompt-only arms scored 3/3; two H2 pilots had F and S both 3/3. Small BudgetReply pilots had P 1/3, feedback-only R 2/3, a fixed external gate 3/3, and a self-bound reserve S 3/3 — no evidence that S beats F.
- No strong “self-control” claim. The external non-writable profile/OS boundary (G3) has not been built in the current environment; a model with equivalent OS access can still tamper with the soft ledger or plugin.
- `storageDomain` is not yet the shipped ledger backend. Tests showed its default `single` layout lost one of two concurrent cross-process writes; `per-record` preserved different keys in a follow-up. No same-key transaction proof exists.
- The JSON sidecar's retry/unique-temp fix is single-write robustness only; two processes still load/save independently and the last writer can overwrite the other. Do not treat it as a concurrent ledger or use it for multi-writer proof.
- The `tool-control` monitor is also a single-writer local state surface; it is not an OS/security boundary, not exactly-once across crash windows, and not a production alert service. Other research monitors (source conflict, deliverable missing, blackboard) are not silently included in this row.
- `tool-blackboard` is a local file board: claims use exclusive files and notes use CAS, but there is no lease expiry, crash recovery, access control or secure multi-tenant separation. `c03a-review` κ=1.00 was only on its calibration set (10 constructed drafts); do not treat it as validated automatic scoring or as a general thinking improvement.
- The forked child session does not automatically inherit a parent ledger keyed by session id; any recursive governance must explicitly pass the parent commitments and provide full-tree attribution. The shipped `rel_metrics` still has subagent/workflow counts only; the hardened tree-budget monitor is separate research code, not a shipped REL-0 tool.

Full ledger, preregistrations, counterexamples, and the costed backlog:
https://github.com/DSM93721/rel-self-governance
