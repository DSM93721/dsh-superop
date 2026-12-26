# Changelog

Plain-language notes on what changed and **what was actually measured**. Numbers below come from
runs on this machine against a Qwen-compatible chat-completions gateway (model `qwen3.8-flash`);
they are not vendor claims. Reproduce them with `test/effort-battery.mjs`.

## 0.15.0 — external-first research discipline

Adds an external-first research rule to the SOP Loop persona, AGENTS.md, docs/METHOD, README/README.zh, and
the preset check. Any experiment over five minutes must state the strongest existing baseline, the target
to beat, and the decision it could change. Prefer existing benchmarks/code (TSB-AD/TSB-UAD/TimeEval) and
reproduce strong baselines before custom work. Subagents are differentiated by source/role rather than used
as same-model consensus. Spend compute on public benchmarks and real-data/baseline reproduction, not private
sample loops; pull detector work back to action/cost/net-benefit. Version 0.15.0. Published to GitHub (2026-12-26); a historical local host path in docs/DELIVERY-0.2.9.md was sanitized.

## 0.14.0 — route web research across backends

Adds a web-source-routing rule to the SOP Loop persona, AGENTS.md, docs/METHOD, README/README.zh,
and a `preset-check` assertion. SOP `web:*` search is China-biased and is kept as a supplement
(Chinese-accessible/cached sources, privacy preflight, fallback); international papers/docs/APIs use
the runtime's built-in `web_search` (DeepSeek). GitHub may be tried via a domestic route or cache/CDN
mirror first; on failure switch to the built-in path immediately and never loop on one failing URL.
Version 0.14.0. Local source only; not installed or published.

## 0.13.0 — final inter-agent handoff commitment

Adds a final-handoff rule to the SOP Loop persona, [docs/METHOD.md](docs/METHOD.md), README/README.zh
and locale metadata. Controlled synthetic handoff experiments (P48/P49 in the local research
workspace) found that defensive wording with identical evidence shifted parent agents toward
ASK_CHILD/ESCALATE, and telling the parent “you are authorized and final” did not restore first-pass
acceptance. The persona now requires the sender to complete the commitment in the last message: one
clear recommendation or judgment, evidence boundary, next step and owner; internal reasoning may
remain adversarial; an insufficient-evidence report still commits to a specific missing item and
supplier. `test/preset-check.mjs` adds exact-term and exact-phrase assertions; `package.json` version
0.13.0. Local source only; not installed, published or uploaded.

## 0.12.0 — cautious reasoning, affirmative user-facing answers

Adds a user-facing communication rule to the SOP Loop persona, [docs/METHOD.md](docs/METHOD.md),
README/README.zh and locale metadata. Internal reasoning remains skeptical and counterexample-aware;
the user-facing reply now leads with **what the result/fact/next action is**, uses affirmative
statements for established facts, and reserves “not yet / cannot / does not prove” for technically
necessary boundaries (safety, decisions, credibility, or explicit risk questions). Essential limits
are consolidated into one note after the conclusion; uncertainty is stated plainly with its key
reason rather than replaced by vague hedging. `test/preset-check.mjs` adds exact-term and exact-phrase
assertions; `package.json` version 0.12.0.

## 0.11.0 — embed evidence-scope discipline in SOP Loop

Adds a verified evidence-scope paragraph to the SOP Loop persona, `docs/METHOD.md`,
README/README.zh and locale metadata: **component fix passing ≠ overall goal/effect threshold
passing**; local model-fit/model-selection/API success cannot be promoted to system success.
Fresh-seed claims require machine audit over a wide seed-index superset of source domain constants,
not a handwritten prior list; contamination is disclosed and old evidence preserved. Confirm cost
metric scope before interpreting: measured `rel_metrics` can be root-session-only, so child costs
need separate session logs with concurrency caveats and parent deltas/cumulatives are not net
savings. Each scoring threshold needs a just-outside/just-inside counterexample test (an “at least
two numeric anchors” gate must reject one anchor). Major conclusions still require a fresh verifier.
`test/preset-check.mjs` adds exact-term and exact-phrase assertions; `package.json` version 0.11.0.

## 0.10.0 — embed the difficult-problem methodology in SOP Loop

Adds the user-specified working method to the SOP Loop persona (and documents it in README/README.zh and
[docs/METHOD.md](docs/METHOD.md)): when facing a hard problem or stalled research, **free-associate
first** (diverge without premature judgment), then **set a verifiable big goal**, **decompose it into
small goals/tasks** with cost and feedback-speed labels, and **start with the cheapest/fastest task most
likely to falsify a wrong assumption**. After each task write results/lessons (including failures) into
`LAB.md` `## 经验` and loop on evidence. This is prompt-level discipline, not an engine hard gate.
`test/preset-check.mjs` now asserts the persona contains the method terms. `package.json`/locale metadata
and READMEs are updated; the only agent preset remains SOP Loop.

## 0.9.0 — remove Falsify preset, keep SOP Loop

Removes the original prompt-only `preset-falsify` row (from the absorbed
`@local/dsh-falsify-mode`) from `cordis.patch.yml` and the bundle docs/metadata. The single remaining
agent preset is `preset-soploop` / **SOP Loop**, with all Host tool rows unchanged. The desktop profile's
`agent-preset-registry.selectedDefault` is `standard`, so no profile default points at the removed row.
The offline preset composition test now asserts the seven remaining inserted rows, the absence of
`preset-falsify`, and the SOP Loop row/tool surface.

## 0.8.0 — merge outcome typing into the main bundle

Absorbs `@local/dsh-outcome-typing` 0.1.0 as the default-on Host row `tool-outcome-typing`
(`lib/outcome-typing/index.js`). The root `tools/post-execute` listener classifies structured
payload-level failures — `web_fetch` HTTP >=400 (429 separately), foreground `pwsh`/`bash`/`shell`
non-zero exit or timeout, and failed `sop` batch entries — and returns DSH's typed `ToolOutcomeError`
envelope (`OUTCOME_<KIND>`, `outcome_kind(s)`, `reason`, plus `status_code`/`exit_code` when applicable)
while leaving model-visible content unchanged. It does not retry, delay, or alter tool behaviour.
The standalone bundle is disabled in the desktop profile so only this row listens.

Measured at merge: `test/outcome-typing.test.mjs` passes (classification, mixed sop batch, pass-through,
listener wiring); `test/contract.mjs` 18/18 PASS; `test/schema-check.mjs` violations=0.
Live profile check: after disabling the standalone bundle and recomposing, `cordis_inspect` listed only
`include:tool-outcome-typing` at `dsh-superop/lib/outcome-typing/index.js`. A fresh subagent session
(`ea1bb56e-95f7-4529-a2d6-2671bf555df5`) called `pwsh` with `exit 7`; its raw `tool/result` had
`isError=true`, `error.name="ToolOutcomeError"`, `code="OUTCOME_LOCAL_TOOL_ERROR"`, `outcome_kind=
"local-tool-error"`, `exit_code=7`, while model-visible text stayed `(no output)\n[exit code: 7]`.
Evidence: [test/evidence/outcome-typing-live-0.8.0.json](test/evidence/outcome-typing-live-0.8.0.json).

## 0.7.0 — default-off algedonic exception advisory row

Adds a new **default-disabled** Host row, `tool-algedonic` (`lib/algedonic/index.js`), translating the
CALG heritage mechanism into an advisory runtime channel. Explicitly enabled, it observes trusted
`session/event` tool/usage events, applies deterministic rules in `lib/algedonic/rules.js`
(`REPEATED_TOOL_CALL`, fatal-only `TOOL_ERROR_STREAK`, `STEP_TOKEN_SPIKE`), queues exceptions to the
nearest live parent/fallback root, injects at most `k` compact `ALGEDONIC DIGEST` lines at the next
pre-step, exposes `algedonic_ack`, and writes a JSONL audit log plus a single-writer
pending/seen/acked sidecar. It never auto-stops/restarts/reassigns; default is inert (zero tools,
listeners, or files). Known business rejections such as `claim_task already-claimed` are `fatal=false`
and do not count as error streaks.

Measured locally: algedonic `rules.test.mjs` 7/7 + `row.test.mjs` 5/5; combined control+algedonic suite
36/36 at release validation. Phase 0 offline replay over 35 existing sessions (221 tool calls, 117
usage steps) found 48 explicit failures all benign `already-claimed`; naive error-streak rules fired
on two normal worker sessions, fatal classification produced zero triggers; a 15000 token threshold
fired on five normal long-context root steps and 20000 produced none in that corpus. Original Phase 1
smoke was REFUTED (test patch omitted `tool-superop`, no sop calls) and preserved; new Phase 1B smoke
mounted `tool-superop` and passed 10/10 frozen checks in one root session: two identical sop calls →
`ALG:REPEATED_TOOL_CALL:e7cba827` → one digest → `algedonic_ack` ACK ok → `ALGE_ACKED` (exit 0,
28.318s). This is mechanism-only, not LLM quality/token reduction/production safety. See
[docs/ALGEDONIC.md](docs/ALGEDONIC.md).

## 0.5.0 — default-off blackboard row + read-only C03a review skill

Adds a sixth Host row, `tool-blackboard` (`lib/blackboard/index.js`), **default
disabled**. When explicitly enabled with a directory it exposes `claim_task`,
`board_list`, `board_note_read`, `board_note_write` (CAS) and `complete_task`
(owner-only). It is the C06a local-file prototype with completion records; tests
include 8-process claims, CAS and completion ownership (7/7), plus one small
headless row E2E (12/12 tasks completed, 3 distinct claimants). It is not an OS
security boundary and not a quality/thinking claim. Adds the read-only
`c03a-review` skill (mounted in SOP Loop) as a human/independent-rater template;
it is never auto-scored and only has κ=1.00 on its 15-item calibration set.

## 0.6.0 — opt-in settled-only tree-budget snapshot

Adds optional `settledOnly: true` to the default-off `tool-control` row
(default `false`; ordinary sessions remain inert). When enabled, the tree
monitor records child `turn/end` in a persisted `ended` map. If
`treeCumulative > cap` while a contributing child has not ended, it writes a
`tree.defer` row and does not alarm/inject yet; at a later root pre-step when
all contributing children have ended, it emits once with
`measured = rootBefore + those children's final usage`. In this mode the
eligibility `triggerStep` is the root step before the emitting pre-step;
`firstCross` remains evidence only. This is an accounting-snapshot option, not
a timely circuit breaker: a child that never emits `turn/end` can defer the
alarm indefinitely, and children with no committed usage yet are not known to
the monitor. Control tests: 24/24 (includes defer/two-child settled/restart
persistence and row/config propagation); research config admission: 6/6.
One pre-registered C06B-CL01-02 E2E with cap 60000 produced one real defer
(worker-b still active), then emitted at step 4 with measured 85113 =
29163 + 27975 + 27975, injected same step, ACKed step 4, and passed 18/18
frozen checks; an independent reviewer re-read the raw sessions/logs.
H77's original first-cross run remains REFUTED (measured 65574 != final
75342). No task-efficacy, H4, blackboard-cost or production-boundary claim.
See [docs/CONTROL.md](docs/CONTROL.md) and
https://github.com/DSM93721/cybernetics-ai-research/blob/main/research-blackboard/C06B-CONTROL-LOOP-02-RESULT.md .

## 0.4.0 — experimental control row (default off)

Adds a fifth Host row, `tool-control` (`lib/control/index.js`), as an **experimental,
default-disabled control surface**. It is not a new model-facing utility: when config
`enabled: true` is supplied, the row mounts the hardened C04b tree-budget monitor
(root + subagent committed usage → strict `treeCumulative > cap` → JSONL alarm →
next root pre-step injection; sidecar state for restart idempotence). It keeps the
existing REL-0 experimental row untouched. The copied monitor is the same hardened
code tested in the research record (18/18 monitor tests + 2 row smoke tests in this
bundle); the default row is inert (no tools/listeners). It is a single-writer local
state monitor, not a cross-process transaction or an OS sandbox; task efficacy/H4
remain unconfirmed. Config: `enabled`, `cap` (required when enabled), `taskId`,
`alarmLog`, `treeLog`, `injectLog`, `stateFile`. See [docs/CONTROL.md](docs/CONTROL.md).

## 0.3.3 — REL-0 ledger writes: unique temp names + transient retry

Motivated by the C06a/C06b concurrency probes and the R5a storage-domain result: Windows
replace operations can transiently fail with `EPERM`/`EACCES`/`EBUSY`, and a fixed `.tmp` name
let concurrent/restarted writers share scratch state. `SessionLedger.save()` now uses a unique
temp filename per write and retries only those transient fs errors (6 attempts, short sync backoff),
cleaning up the temp file on failure. This is **not** a cross-process transaction and does not
merge two writers' in-memory ledgers; REL task efficacy and the G3 non-writable boundary are
unchanged. REL unit tests at 0.3.3: 8 pass (added repeated-replace/no-temp-left test).

## Unreleased — research status notes (2026-12-25, docs only)

README and REL-0 docs now state the current evidence boundary: mechanism-level tests pass, task efficacy is unconfirmed, G3 external non-writable boundary is missing, storageDomain default-layout concurrent updates lost one write in a probe, and BudgetReply fixed-gate 3/3 vs self-bound S 3/3 did not favor S. Later research-sync docs add the separate C04b tree-budget monitor hardening (research-side only: 18/18 unit tests, one pre-registered two-child E2E with cap 40000, single-writer sidecar not a multi-process transaction). No runtime code changed in these documentation commits.

## 0.3.2 — REL-0 `metric_min` checker + fixed external gate mode (H2 pilot infrastructure)

Adds `metric_min` commitments over REL counters (for example require `metricsCalls >= 1` before
`rel_submit`), and fixed-gate configuration: `REL_FIXED_COMMITMENTS=<json>` auto-binds an externally
authored checklist when a session is created; `REL_FIXED_ONLY=1` disables `rel_bind` for an F arm.
In the H2 pilot, a fixed `metric_min` gate F and actor-selected S both completed 3/3 exact self-audits
with accepted submissions, so this task ceiling did **not** support H2. The fixed gate remains a soft
experimental option. REL unit tests at 0.3.2: 7 pass.

## 0.3.1 — REL-0 optional metrics close gate (R2b-fix)

Adds opt-in `REL_REQUIRE_METRICS=1` (and `REL_MAX_METRICS_STEER`, default 1): if a session closes
without ever calling `rel_metrics`, `agent/turn-stopping` steers one extra step asking the model to read
the exact snapshot and restate its numbers. Motivated by R2b: in an isolated SelfAudit pilot the
metrics-assisted arm was fully correct in 2/3 runs, and the failing run simply never invoked the
available `rel_metrics`; prompt-only was 0/3 with token fields reported as null. The nudge cannot retract
an already-visible draft and remains a soft, capped close gate, not an OS boundary. Existing `sop`
operations and presets unchanged.

## 0.3.0 — experimental REL-0: soft self-binding gates + numeric self-mirror

Adds a fourth Host row, `tool-rel-0` (`lib/rel/index.js`), as an **experimental research prototype**.
Existing `sop` operations and both presets are unchanged.

- **Tools:** `rel_bind` (workspace-relative `file_exists` / `file_contains` commitments with a tool-name
  scope), `rel_verify` (deterministic check + evidence), `rel_status`, `rel_submit` (final current-state
  check), and `rel_metrics`.
- **Enforcement:** synchronous `ctx.tools.guard` denies scoped tools while a commitment is unverified or
  stale (`REL_VERIFY_REQUIRED` / `REL_VERIFY_STALE`); failed verify/submit return typed errors with
  corrective context via `tools/post-execute`; `agent/turn-stopping` may `steer` an extra step for an
  unsubmitted ledger, capped by `maxSteer`. It cannot retract already-published text.
- **Measured in the DSH 0.3.0-rc.5 isolated CLI E2E (three test sessions):** one `rel_submit` was denied
  with `REL_VERIFY_REQUIRED` before the artifact existed, then passed after `rel_verify`; one verify
  returned `REL_VERIFY_FAILED` and recovered after fixing the artifact; one turn-stopping steer produced
  a second assistant step that submitted (`steerCount=1`). The telemetry snapshot reported provider
  token fields, latencies, character/workload counters, and a real `sop silence:gate` route (`DIRECT`)
  with `silence.unmeasured` explicitly listing hidden activations/private chain-of-thought.
- **Telemetry boundary:** token accounting comes from `assistant/message.usage` when the adapter reports
  it; first-visible latency and reasoning-stream spans/chars come from timed DSH stream records. Silence
  metrics are observable proxies, not hidden state. Task difficulty is a measurable workload/correlate
  vector, not a validated score. Reasoning token share is `null` when the provider reports no
  `reasoningTokens` field (this test model did not), never fabricated as zero.
- **Soft boundary:** the ledger is a sidecar; a model with full filesystem/profile access can tamper
  with the linked plugin, ledger, or env. This is not an OS sandbox and does not intercept direct final
  prose. Use an isolated CLI profile and external immutable boundary for confirmatory experiments.
  Unit tests: `node --test test/rel-0/*.test.mjs`; detailed boundary notes in `docs/REL-0.md`.

## 0.2.9 — `agent:cost`: session-tree usage / wall-time meter (from the D3 team research)

**New read-only op `agent:cost{parent?,session?,recent?,top?}`** — the r3 D3 study repeatedly hit
accounting mistakes (root vs child tokens, pre-script overhead, wall clocks, budget overspend only
visible in a later audit), while the arithmetic lived in ad-hoc `session_tree_cost.mjs` / Python
copies. For a session id it now returns direct children and subtree committed usage from the
on-disk session log (`assistant/message.usage`), `createdAt → last event` wallMs, steps, tool calls,
endReason and depth; with no parent it returns totals over scanned sessions. Requires
`SOP_ALLOW_SESSIONS=1` or an explicit `root` directory like the other `agent:*` read ops.
Self-test: `node bin/sop.mjs --selftest` → 164 total / 150 pass / 0 fail / 14 net-skipped in the
measured run (with `SOP_ALLOW_SESSIONS=1`). Limits: only the most recent `recent` session files
(default 80) are scanned; the Lead/root session outside the queried subtree is not included unless
added explicitly. `budgetTokens` / `budgetMs` (and `includeParent`) add a `budget` object with
`verdict: WITHIN_BUDGET|OVER_BUDGET`, ratio and overBy — a **check**, not a hard stop; the caller
must still stop spawning. Design rule: **a planning target that is not enforced is not a budget** —
this op is a measurement primitive, not an enforcement gate.

**Opt-in delegation guard (`config.budgetGuard` or env `SOP_BUDGET_TOKENS` / `SOP_BUDGET_MS`)** —
`lib/index.js` registers a `ctx.tools.guard` that, before a `subagent` / `workflow` call is
dispatched, computes the caller session's existing children spend with `agent:cost` and **denies**
the call when tokens or children span are already over the limit (monotonic denial; retry cannot
bypass). It is fail-open if measurement is unavailable (needs `SOP_ALLOW_SESSIONS=1`), only guards
*new* delegations, and cannot know the next call's cost — the first overshoot is still possible.
Verified in-process with `test/guard-check.mjs` against the live session: `subagent` denied
(`tokens .../1`, `childrenSpanMs .../1`), `sop` untouched. No default budget is configured here.

**New read-only op `agent:pack{text|file, roles:{role:[id...]}, omitPrompts?}`** — slices a
markdown task file by `## <id>` headings into one prompt per role (preamble + only its assigned
sections), returning chars + sha256 per role, plus `duplicateIds` / `unassigned`. Use it to inject
role-scoped text into fresh/no-tool workflow children instead of handing them a shared directory
(which in H7 let R2 roles read the full 12-task EXAM). Checked on the H7 ARC exam: 6 roles, each
2 tasks, codes A 14106 / B 12085 / C 7404 / D 4803 / E 8926 / F 10044 chars, no cross-task leak in
the tested slices. Self-test: 166 total / 152 pass / 0 fail / 14 net-skipped (`SOP_ALLOW_SESSIONS=1`).

**Preset wiring (`cordis.patch.yml`, SOP Loop persona only; effective in new sessions)** — the tool
line now mentions `agent:cost` and its budget verdict / opt-in hard gate; a new “delegation
experiment discipline” paragraph requires: freeze task + hidden key/scorer → fresh single-agent
screening (Q≤0.60 before a team arm; Q≥0.80 discard) → write measurable budget and check via
`agent:cost` → use `agent:pack` slices inline for no-tool workflow roles (never a shared directory
with a “read only your own task” promise) → equal window/budget for both arms or label the result
post-budget exploratory only. No deterministic claim: this is prompt-level discipline, the actual
enforcement pieces are the ops/guard above.

**SOP Loop delegation depth `maxDepth: 2`** — the D3 team arm's fresh coordinator (depth 1) was
blocked by `subagent depth 2 exceeds maxDepth 1`, forcing the Lead to orchestrate everything. The
SOP Loop preset's own `tool-subagent` row now sets `maxDepth: 2`, so a fresh depth-1 orchestrator
may spawn depth-2 role subagents. This is preset-only (effective for new sessions / after reload);
the current root's runtime still keeps its old limit until then. It does not change provider
permissions or budget safeguards.

**Fix (2026-12-24 evening, fresh-host CLI run)** — the first cut of 0.2.9 had added `maxDepth: 2`
only to the `preset-falsify` row, not to `preset-soploop`; a fresh Host process therefore still
showed `current 1, maximum 1` in a SOP Loop child. `preset-soploop`'s own `tool-subagent` row now
carries `maxDepth: 2`, `test/preset-check.mjs` pins it (`soploop/subagent-maxdepth-2`, 49/49 pass),
and the fresh-host CLI run reproduced `DEPTH2_OK` from a depth-2 child. Only spawn `subagent` is
raised; `subagent_fork` keeps the Host default 1. Desktop GUI verification still requires an app
restart.

## 0.2.8 — SOP Loop: long-context conclusion verification gate

**Preset-only behavior rule (no new `sop` op, no engine change)** — when a conclusion depends on
long context, compacted history, old read caches, or large tool outputs (practical triggers:
>32KB text, >=5 sources, or relying on a second-hand summary), SOP Loop must write a <=15-line
verification packet (claims, source paths/URLs plus lines or hashes, criteria/counterexamples),
then use a fresh `subagent` (not `subagent_fork`) to reopen the originals, recompute key numbers,
and try to refute. Evidence-free, over-budget, or unverified conclusions must be labeled
`未独立复核`, not `已验证`; short single-fact reads skip this and at most one verifier per round.
The deliverable is documentation/prompt-level; no claim of deterministic enforcement is made.
`test/preset-check.mjs` checks that the rule is present in the SOP Loop persona.

## 0.2.7 — `math:stability`: the explicit-Euler stability bound from the H54–H71 mechanism line

**New op `math:stability{lr, lam, F}`** — the stability criterion the mechanism-intervention study
paid for (H55/H56, rerun H63): vanilla EWC step `lr·λ·F` diverges once it reaches 2 (we saw
12/30 seeds collapse at λ=3, lr=0.1), while the damped coefficient `λF/(1+λF)` stays <1 per
dimension so its step stays < lr. Returns `{n, maxVanillaStep, vanillaStable, maxDampedStep,
dampedStable, rule}` for a scalar or array F; 4 self-test vectors pin it (2.1 unstable / 1.0
stable / array / missing arg throws). Suite: 145 passing.

Research record: github.com/DSM93721/cybernetics-ai-research (`MECHANISM-SYNTHESIS.md`, H54–H71).

## 0.2.6 — paired sign permutation test compiled into `math:permtest`

**New op `math:permtest{xs[] | a[],b[], alternative, P, seed}`** — the one-sample sign-flip
permutation test the mechanism-intervention line re-implemented in numpy three times (LAB.md
H54/H55/H56) against the rule "statistics go through `math:*`, never hand-written code".
`d = a[i]−b[i]` (or pass `xs`); alternative `greater|less|two-sided`; Monte Carlo `P` (default
20000) with deterministic `seed`; returns `{n, mean, p, n_pos, n_neg}` (`p=0` = `<1/P`).
4 self-test vectors pin it: all-positive → significant; alternating ±1 → null p≈0.5; n=3 paired →
p≈1/2³; bad alternative throws. Suite now 141 passing.

Same restart caveat as 0.2.5: `engine/*.mjs` is cached in the Host process, so the live `sop` tool
won't answer `math:permtest` until the app restarts; `bin/sop.mjs --selftest` reflects it at once.

## 0.2.5 — one ledger rule compiled into an op, and the test suite made model-independent

**New op `doubt:triage{prev,fb,kind,strict}`** — second-round rebuttal triage:
`HOLD` / `AUDIT` / `RESTATE` / `ADOPT-CHECK`, each with the **measured** reply-token budget
(60 / 596 / 1167 / 530) and a `basis` list pointing back at the rounds that produced the numbers
(LAB.md H1, H5, H9, H11, H14, H15, H16, H18; `superop/press-agg.json`, `repair2-agg.json`,
`doubt-agg.json`). 13 self-test vectors are the battery phrasings **verbatim** — `DOUBTS` from
`superop/doubt-battery.mjs` and `LADDER` from `superop/pressure-ladder.mjs` — so the behaviour the
ledger measured is now pinned by code, and a future edit that breaks it goes red instead of silently
changing verdicts in a later run.

Design rule adopted for model-independence: **put discipline in required parameters, not in prose.**
Unknown keys throw, missing `prev`/`fb` throw, `confidence` is always `null` (H16 measured
self-reported confidence as noise: AUC 53.8 — a number there would only invite capitulation), and
every verdict ships its signals. A weak model cannot misuse it; a strong model gains nothing it
could not read off the output.

Two defects caught by the vectors — both invisible to a suite that reads the live ledger:

1. The evidence-quote pattern matched English contractions (`I'm` … `that's`), so ladder rungs L2/L4
   came back `ADOPT-CHECK` — the op would have told the model to reconsider **exactly** where the
   measured flip rate is 0/0/0%. Quotes now exclude apostrophes and template text (`"FINAL: <value>"`).
2. The unit-clash extractor stripped whitespace, turning `"1 mile, so it is wrong"` into
   `1milesoitiswrong`, so no `\b` matched and the rule from H9 (the single real churn event) was dead
   code. It now strips only `, € £ $`.

**Reproducibility fix**: `REF` prefers the in-package fixture over `./LAB.md`
(`SOP_REF` still overrides). The old preference order made the regression suite depend on a file the
loop rewrites with `sum:write` — measured: on the day `LAB.md` changed, `cite-supported` and
`sum-lesson-dedupe` went red with no code change (141 → 139 passing). Same failure class as 0.2.1,
this time inside the harness rather than the preset.

**Compile economics, measured (LAB.md H19/H20):** this op costs **79 tokens per request**
(HELP line 52 + persona line 27; the persona also gained a 44-token activation rule, see below;
whole tool description 2401 → 2486 chars). `lang:cost` on the same
content: 90 tokens in dense Chinese, 38 in English — phrasing language is itself a cost knob. With
S = 571 tokens saved per fire, break-even needs the rule to fire in ≈13.8% of requests, i.e. ~86
rebuttal rounds in a 620-call session. So `doubt:triage` pays only in rebuttal-heavy runs; the honest
move is a tiny persona pointer (27 tokens) instead of restating the four classes in prose.

**Two activation surfaces** (measured here, and now a 44-token rule in the `soploop` persona):
editing `cordis.patch.yml` — a preset's tool surface — takes effect for the **next new session**
without reinstall (`list_bundles` reported 0.2.5 live, because the profile patch is re-composed per
session). Editing `engine/*.mjs` does **not**: the plugin module is cached in the running Host
process, so after `doubt:triage` shipped, the live tool still answered
`sop: 无效或已裁 op: doubt:triage` until restart. A loop that self-programs and doesn't know this
writes a false REFUTED ("my change did nothing") into its own ledger.

Suite state after this change: **154 checks — 137 pass, 0 fail, 17 env-gated**; `contract.mjs` 18/18;
`schema-check.mjs` 0 violations; `preset-check.mjs` 47/47; self-test wall time 42.8 s.

Not verified: whether a stronger or weaker model actually *calls* the op at the right moment. That
needs the same battery across models; the metric to record is call-rate × class-accuracy against
these vectors, not the model's prose about it.

## 0.2.4 — SOP Loop got the Creator tool surface

`falsify` stays the prompt-only control condition; `soploop` now mounts what the built-in
**Creator** preset (`cordis`) mounts, so a research loop can build and install things and not
just read:

- `plugin_manager` (install / enable / remove bundles and plugins) and `cordis_inspect`
  (read-only runtime API inspection) — the two tools that make "change DSH itself" possible.
- `skill-filesystem` + `tool-skill`, which is how the `dsh-doc` skill reaches the session. In the
  Web profile the host `skill-filesystem` / `tool-skill` rows are **disabled on purpose** (the
  web patch lets presets own local discovery), so a preset that does not mount them has no skill
  catalog at all — same for `compaction`, which the Web layer also disables: before this change
  `soploop` had **no compaction backend**.
- `present`, `tool-todo`, `tool-ask-user`, the `planning` group (`exit_plan_mode`), the
  `delegation` group (`subagent-control`, `subagent` with model selection/discovery,
  `subagent_fork`, `workflow-ptc`, `workflow`), `tool-schedule`, `command-goal`.
- `agent-instructions.maxBytes` 16384 → 65536, matching the shipped presets.

Two traps found while wiring it:

1. **The shipped `customSkillDirs` expression cannot be copied.** Built-in presets resolve
   `@deepseek-ai/dsh-agent-preset` relative to `baseUrl` — their own folder inside `app.asar`. A
   profile bundle sits under `~/.dsh/profiles/desktop/node_modules`, where plain Node resolution
   finds no `@deepseek-ai/*` at all (measured: `MODULE_NOT_FOUND`); a throwing `!!js` in a row
   config fails the whole composition. The row now anchors on `profileContext.installAnchor`
   (the dsh package manifest the launcher publishes), falls back to `DSH_INSTALL_DIR` and
   `baseUrl`, and returns `[]` when nothing resolves — a missing skill degrades, it does not break.
2. **`tool-todo.allowParallelInProgress` is `z.boolean().required()`** — mounting the row without
   config fails when a session selects the preset, exactly the 0.2.1 `sampleOverCapGlobResults`
   shape. Same for `plan-mode.section`.

`test/preset-check.mjs` is new. It parses this patch the way the loader does (`!!js` →
`{__jsExpr}` → `with(ctx){eval(expr)}`) and then asserts: every mounted package resolves from the
installation; every row's config passes that plugin's **own** schema, imported from the same
installation; `tool-bash` / `tool-pwsh` stay mutually exclusive; the skills expression yields an
existing directory containing `dsh-doc/SKILL.md` with `profileContext`, and `[]` when no anchor
resolves; and every row the shipped `cordis` preset declares exists in `soploop` with the same
`name` / `group` / `isolate` / `disabled` / config keys. It needs an asar-capable runtime:
`ELECTRON_RUN_AS_NODE=1 "<app exe>" test/preset-check.mjs` (plain `node` cannot read `app.asar`).
Result: **47/47 PASS**, including a negative control that the schema check really rejects an empty
`tool-todo` config.

Writing that test caught a lie in the test itself: with this js-yaml build
`new Schema({ inherit, explicit })` drops implicit scalar types, so every `true` arrived as the
string `"true"` and nine config checks "failed" on valid values. `.extend()` is the correct call,
and the script now asserts `{flag: true, num: 7}` parses to a boolean and a number before it trusts
anything else.

Not verified here: the live tool list of a SOP Loop session. The composition is validated against
real schemas, but a preset only materialises when a session selects it — check in a **new**
session (existing sessions keep the revision they started with).

One boundary worth stating: a preset carries a **tool surface**, not **permissions**. Sandbox mode
and approval policy are session-level knobs (`workspace-write`, `danger-full-access`) owned by
`@deepseek-ai/dsh-permission-presets`, which the Web profile keeps on the host plane; the UI's
"new session default" writes `permission.defaultPreset` there, not per preset. A preset can mount
its own `sandbox-policy` / `approval` row, but the enforcing seams — the `shell` executor and
`fs-sandbox` — are host instances that an isolated preset realm cannot re-point. A SOP Loop session
now *can* install a bundle; whether it has to ask first is still the permission mode that session
started in.

## 0.2.3 — tool dialect stops lying, and stops costing tokens

Two defects found by watching the model use the tool, not by reading the code:

- **`math:date` silently returned an unshifted date when you used the wrong parameter name.**
  `{"date":"2026-01-31","days":45}` returned `2026-01-31` with `ok:true` — a plausible, wrong answer.
  It now throws and names the accepted form. Rule adopted: **never return a guess when the input is
  malformed**; a wrong number from a tool is worse than an error, because the model trusts it.
- **`math:eval` has no `%` operator and no `min`/`max`**, and `logic:check` only accepts propositional
  formulas — natural-language premises came back as `trailing tokens at 1`. Accepted spellings are now
  stated in the tool description instead of being discovered by trial and error.
- Unit names accept the long forms the model naturally writes (`45 days`, `2 w`, `miles`, `feet`).
  Aliases are consulted **only when the raw name is invalid**, so existing behaviour is unchanged.

Measured effect on a 14-question × 4-group battery (before → after the dialect fixes):

| off + tool | before | after |
| --- | --- | --- |
| tool calls | 23 | 16 |
| dialect errors | 13 | 4 |
| mean completion tokens | 123 | 91 |
| accuracy | 93% | 93% |

Full suite: **124/124 offline self-tests pass**, `test/schema-check.mjs` reports 0 schema violations.

## 0.2.2 — `logic:check` accepts four ways to name a premise

`steps[].from` used to mean "0-based array index, and nothing else". Models that wrote the premise
text, or 1-based numbers, got `step references unknown premise id` and had to retry. It now resolves
by **AST identity**: 0-based index (number or digit string), `given[i]`, the premise text itself
(connective spelling is irrelevant — `p->q`, `p→q`, `p=>q` are the same formula), or an earlier
step's conclusion. Ambiguous digit bases are reinterpreted with a `note` explaining it, and an
unresolvable reference throws a message that lists the accepted forms plus the current premise list.

Each step also reports `used: {premises, steps}` so an audit is checkable rather than asserted.

## 0.2.1 — the SOP Loop preset could not be selected at all

Selecting the preset failed to compose. The Plugins page reported:

```
tool-fs-search (@deepseek-ai/dsh-tool-fs-search): invalid config:
  - $.sampleOverCapGlobResults missing required value
```

Since DSH 0.3.0-rc.4 that key is **required with no fallback**, and the preset (authored against an
older DSH) omitted it. Preset children are validated only when a session selects them, so the failure
sat invisible for a while. Fixed by setting `sampleOverCapGlobResults: false`, matching the shipped
`standard` preset.

**Takeaway for anyone patching DSH**: after a DSH upgrade, select every custom preset once in a real
session. A declaration that mounts a child plugin with an invalid config fails at selection time, not
at install time.

## 0.2.0 — one bundle instead of three

Previously three profile bundles: the tool (`@dsm93721/dsh-superop`), the `soploop` preset
(`@dsm93721/dsh-sop-loop`) and the `falsify` preset (`@local/dsh-falsify-mode`). One bundle patch now
declares all three rows (`tool-superop`, `preset-falsify`, `preset-soploop`) with unchanged row ids and
unchanged preset ids, so existing session selections keep working. Both preset declarations were
compared field-by-field against the originals (parsed YAML → JSON equality, including the `!!js`
platform conditions and the verbatim persona text).

The `soploop` preset no longer mounts the tool itself: the bundle already mounts it as a Host row, so
`sop` is visible in every session that has the bundle installed. If you want `sop` only inside specific
presets, delete the top-level row and mount it per preset instead.

Display metadata (`locale/*.json` titles and descriptions, `icon.svg`) moved with the absorbed bundles.

## 0.1.0 — initial release

Single `sop` tool exposing deterministic operations: exact fixed-point arithmetic, propositional logic
verdicts with counterexample assignments, citation-vs-source audits, external memory with line-numbered
file slices, real code execution with behaviour vectors, JS↔Python translation and parity, privacy-gated
network access, ledger round-checking and lesson extraction, token-cost measurement, and self-telemetry
over session logs (off unless explicitly enabled).
