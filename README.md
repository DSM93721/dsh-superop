# dsh-superop (`sop`) — deterministic tools and control plugins for DeepSeek Harness

One DSH **bundle** for deterministic tooling, runtime control, and agent observability. It exposes the
`sop` tool (~29 operations: exact math, formal logic checks, citation audits, memory, code execution,
language/token cost, privacy-gated web, ledgers, and telemetry), a default-on **outcome typing** row that
marks payload-level failures from `sop`, `pwsh`/`bash`/`shell` and `web_fetch` as typed
`ToolOutcomeError` results, the experimental **REL-0** self-binding
and metrics tools, **default-off** `tool-control` tree-budget monitoring, **default-off**
`tool-algedonic` exception advisories (bounded pre-step digest + ACK), and **default-off**
`tool-blackboard` claim/notes/complete coordination. The **SOP Loop** agent preset (`soploop`) is
included and also mounts the built-in Creator tool surface. Search terms: DSH plugin, DeepSeek
Harness, Cordis, algedonic, runtime control, budget alarm, observability, exception monitoring,
multi-agent, blackboard, falsification loop. Everything runs on **your** machine, with your model; no
hosted service or account.

> 中文完整说明见 [README.zh.md](./README.zh.md)，本节为英文概览。

## Quick start

```bash
# DeepSeek Harness ≥ 0.3 + Node ≥ 20, then:
dsh plugin --profile desktop add github:DSM93721/dsh-superop
```

No git transport? Download the bundle directly and add it by absolute path:

```bash
curl -L -o sop.tgz https://codeload.github.com/DSM93721/dsh-superop/tar.gz/refs/heads/main
tar -xzf sop.tgz                                   # -> dsh-superop-main/
dsh plugin --profile desktop add /absolute/path/to/dsh-superop-main
```

Restart the app (or use the Plugins panel), then pick **SOP Loop** in the mode
selector. Everything below is the detail: **Install**, **Verify**, and the per-op reference.

## Why

LLMs are unreliable exactly where a computer is trivially reliable: long-digit arithmetic, entailment
counterexamples, "did I actually read that in the file", "what does this code print". `sop` moves those
judgments out of the model and into deterministic local code, and returns **auditable** results
(numbers, exit codes, error text, file:line, hashes) instead of confident prose.

Measured effect on a 27-item battery (same model, `qwen4-max`):

| axis | raw model, no tools | this stack |
|---|---|---|
| exact numerics | 57% (avg 1411 completion tokens, 12.7 s) | **100%** (avg 2 ms) |
| local-file evidence | 0% (structurally impossible) | **100%** |
| machine telemetry | 25% | **100%** |
| formal logic | 100% | 100% (adds counterexamples + audit trail) |
| code behaviour | 100% on easy traps | 100% (executed, not recalled) |

## Requirements

- [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) ≥ 0.3 with a profile that mounts the default tool root (`@deepseek-ai/dsh-base`).
- Node.js ≥ 20.
- A chat-completions-compatible model configured in the profile (any provider).
- Optional: `python3` + `tiktoken` for real token counts (`lang:*` falls back to a calibrated estimator, holdout MAE ≈ 19%).

## Install

```bash
# A. from GitHub via git (needs git-over-HTTPS to github.com:443)
dsh plugin --profile desktop add github:DSM93721/dsh-superop

# B. no git transport? (measured here: `git ls-remote https://github.com/DSM93721/
#    dsh-superop.git` → "Failed to connect to github.com:443", yet api.github.com,
#    raw.githubusercontent.com and codeload.github.com all return 200) — use the archive:
curl -L -o sop.tgz https://codeload.github.com/DSM93721/dsh-superop/tar.gz/refs/heads/main
tar -xzf sop.tgz            # -> dsh-superop-main/
dsh plugin --profile desktop add /absolute/path/to/dsh-superop-main

# C. the SOP Loop agent preset is declared by this bundle's own cordis.patch.yml
#    (row `preset-soploop`). Pick it in the session's mode selector.

# D. no `dsh plugin` CLI? edit your profile package.json by hand:
git clone https://github.com/DSM93721/dsh-superop.git
dsh plugin --profile desktop add ./dsh-superop   # or see the jsonc below
```

Windows note: use PowerShell's `Invoke-WebRequest -Uri ... -OutFile sop.tgz` and `tar -xzf sop.tgz`
(tar ships with Windows 10+). Paths passed to `dsh plugin add` must be **absolute**.

Prefer the CLI? Manual equivalent: add to your profile `package.json`

```jsonc
"dependencies": { "@dsm93721/dsh-superop": "link:C:/abs/path/to/dsh-superop-main" },
"dsh": { "profile": { "bundles": ["@dsm93721/dsh-superop"] } }
```

## Verify

```bash
dsh --profile desktop --dump-config | grep -E 'superop|soploop'
# expect rows: tool-superop, tool-rel-0, tool-control, tool-blackboard, tool-algedonic, tool-outcome-typing, preset-soploop
node bin/sop.mjs --selftest                           # expect: {"total":154,"pass":137,"fail":0,"skippedNet":17}
node test/contract.mjs                                # expect: 18/18 PASS
node test/schema-check.mjs                            # expect: violations=0
node test/outcome-typing.test.mjs                     # merged outcome classifier + listener wiring
# Preset composition check — needs an asar-capable runtime, plain node cannot read app.asar:
#   bash:       ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" test/preset-check.mjs
#   powershell: $env:ELECTRON_RUN_AS_NODE=1; Start-Process -FilePath "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe" `
#               -ArgumentList '"<abs>\test\preset-check.mjs"' -NoNewWindow -Wait -RedirectStandardOutput out.txt -RedirectStandardError err.txt
# expect: summary pass=47/47
node test/session-check.cjs <session-id> --silence     # audit what a real session did (see below)
QIANWEN_API_KEY=… SOP_BASE_URL=… node test/effort-battery.mjs   # reasoning-effort battery
```

Restart the app (or use the Plugins panel, which hot-reloads when HMR is enabled). The model then sees
`sop` plus the experimental REL-0 tools. The REL row is inert unless a REL tool or a scoped commitment
is used; existing `sop` calls do not go through its gate.

## What the model can call

| op | does | needs network | writes local state |
|---|---|---|---|
| `math:eval\|stats\|unit\|int\|hash\|date\|permtest\|stability` | 60-digit fixed-point arithmetic, stats, units, bignum ints, hashes, dates, paired sign-permutation test, explicit-Euler stability bound | no | no |
| `logic:check\|table` | truth-table entailment, counterexample assignment, contradiction/redundancy/premise audit; `steps[].from` accepts a 0-based index, `given[i]`, the premise text itself (connective spelling-free), or an earlier step's `to` | no | no |
| `cite:check` | claim-vs-source audit: coverage, must-appear numbers, superlative value comparison | no | no |
| `mem:op` | put/get/search/list + `slice` (line-numbered, hash-stamped file excerpts) | no | yes (`~/.dsh/sop/mem.json`) |
| `code:check` | real syntax check + risk scan + behaviour regression on input/output vectors | no | temp files |
| `code:xlate\|parity` | js↔python subset translation; parity = run both, same inputs, compare outputs | no | temp files |
| `priv:scan\|preflight` | detect secrets/PII/local paths; preflight an outbound request (allow/deny, stripped headers) | no | no |
| `web:search\|fetch\|grab\|read\|cache` | Bing search, fetch, same-origin crawl with robots check, anchored reading | **yes** | cache `~/.dsh/sop/cache` |
| `lang:cost\|check\|fix\|pair\|calib` | zh/en token cost (real tiktoken or estimator), mixed-script style audit, lossless normalisation | no | only if you pass `target` |
| `sum:round\|lesson\|write` | ledger health check, lesson extraction with dedup, section-aware idempotent append | no | only the file you name |
| `silence:gate\|calib\|dots\|policy` | route a question to DIRECT / THINK / REFUSE / CORRECT; calibrate on a battery | no | no |
| `doubt:triage` | classify a second-round rebuttal → `HOLD` / `AUDIT` / `RESTATE` / `ADOPT-CHECK`, with the measured reply-token budget; never emits a probability | no | no |
| `agent:tools\|subagents\|waste\|cost\|pack` | measure your own tool usage: counts, failure rate, p50/p95 latency, wasted KB; `agent:cost` gives session-tree tokens/wall and optional budget verdict; `agent:pack` cuts a `## <id>` task file into role-scoped prompts | no | **reads session logs — opt-in only** |
| `sop:selftest` | run the whole suite (137 offline checks of 154; the rest gated behind env flags) | no | no |

Batch: `{"jobs":[{"op":...,"args":{...}}, ...]}` — one call, per-item `ok`/`err`, read-only jobs run concurrently.

### Outcome typing: typed payload failures (0.8.0+, enabled by default)

The root row `tool-outcome-typing` (`lib/outcome-typing/index.js`) replaces the former standalone
`@local/dsh-outcome-typing` bundle. It classifies structured payload failures without regexing display
text: `web_fetch` HTTP >=400 (429 separately), foreground `pwsh`/`bash`/`shell` non-zero exit or timeout,
and any failed `sop` entry. The result keeps the original model-visible content but gains
`message.isError=true`, `error.name="ToolOutcomeError"`, `error.code="OUTCOME_<KIND>"` and
`outcome_kind`/`outcome_kinds`/`reason` (plus `status_code` or `exit_code` when applicable). It does not
retry, back off, or change tool content; behavioural effects are measured separately. Details and limits:
[docs/OUTCOME-TYPING.md](docs/OUTCOME-TYPING.md).

### Experimental REL-0: self-binding gates + numeric self-mirror (0.3.0+)

The bundle mounts a second Host plugin row, `tool-rel-0` (`lib/rel/index.js`). It adds five tools:
`rel_bind` declares task-specific deterministic checks (currently `file_exists`, `file_contains`) over
workspace-relative artifacts and names the tools they gate; `rel_verify` records evidence and returns
typed failures; `rel_status` reads the sidecar ledger; `rel_submit` accepts only verified, still-current
commitments; `rel_metrics` returns a numeric snapshot of tokens (input/output/cache/reasoning when the
provider reports them), wall/step/tool latencies, Unicode character counts, workload, tool/workflow
topology, answer-surface signals, REL events, and observable silence proxies (first-visible latency,
reasoning-stream chars, silent steps, and `sop silence:gate` route counts). Hidden activations or private
chain-of-thought are explicitly listed as unmeasured, not estimated. A `turn-stopping` listener may
steer an additional step after free text is published; it cannot retract published text.
0.3.1 adds the opt-in `REL_REQUIRE_METRICS=1` close gate (one steer when `rel_metrics` was never called) so the numeric mirror is not merely available but requested before closing.
0.3.2 adds `metric_min` commitments (e.g. `metricsCalls >= 1` before `rel_submit`) and `REL_FIXED_COMMITMENTS` / `REL_FIXED_ONLY=1` for externally fixed checklist comparisons against actor-selected commitments.
0.3.3 hardens ledger writes with unique temp names and transient Windows retry; it is not a cross-process transaction or a merged multi-writer ledger.

**Soft boundary:** this is an experimental research prototype. The ledger is a sidecar under the OS temp
state directory by default; a model with full filesystem/profile access can tamper with the linked
plugin, ledger, or environment. It is not an OS sandbox. For auditable experiments, install it in an
isolated CLI profile and set `REL_STATE_DIR` / `REL_METRICS_DIR`; see [docs/REL-0.md](docs/REL-0.md).
The DSH backend in this workspace exposed no final-text pre-commit hook, so do not expect interception
of direct final prose. Treat REL as **soft self-binding** until an external immutable profile/OS boundary
is added.

**Research status (2026-12-25):** mechanism tests pass, but task efficacy is not confirmed; the external non-writable profile/OS boundary (G3) is still missing. In the small BudgetReply pilots prompt-only succeeded 1/3, feedback-only 2/3, a fixed external gate 3/3, and a self-selected bound reserve 3/3 — fixed enforcement helped in this narrow setting, but S did not beat F. The storageDomain probe also showed that its default `single` layout can lose concurrent cross-process updates, so the plugin still keeps its JSON sidecar ledger. Do not read these pilots as strong self-control or REL task-efficacy evidence. A separate research-side C04b tree-budget monitor was also hardened (M1–M3 unit tests 18/18; one pre-registered two-child E2E passed with cap 40000, trigger→inject→ack→final and persisted sidecar). From 0.4.0 that monitor is available as the **default-off** `tool-control` row described below; its state is single-writer, not a multi-process transaction. Details: [docs/RESEARCH-STATUS.md](docs/RESEARCH-STATUS.md); results: https://github.com/DSM93721/rel-self-governance/blob/main/c04b-tree/C04B-TREE-HARDENING-RESULTS.md .

### Experimental control row: tree-budget monitor (0.4.0+, default off)

The experimental `tool-control` row (`lib/control/index.js`) is an opt-in process-level control surface. With the shipped `enabled: false` it registers nothing. With `enabled: true` and a positive `cap`, it mounts the hardened C04b tree-budget monitor inside the Host: committed usage from the root and subagent tree is aggregated, strict `treeCumulative > cap` emits one `BUDGET_BREACH` JSONL alarm at the root's next pre-step, and the alarm text is injected into that step; sidecar state preserves crossing/emitted/pending across a normal single-writer restart. Optional `settledOnly: true` (0.6.0+, default false) defers alarm while a contributing child has not `turn/end`, then emits after all such children settle so `measured` can equal their final usage; it is an accounting-snapshot option, not a timely circuit breaker. The experimental `alarm_emit`/`alarm_ack` tools are available only while enabled. It is not a cross-process transaction or an OS/security boundary, and it does not establish H4 or REL task efficacy. See [docs/CONTROL.md](docs/CONTROL.md).

### Experimental blackboard row: claim/notes/complete (0.5.0+, default off)

The experimental `tool-blackboard` row (`lib/blackboard/index.js`) is inert until `config.enabled: true` (with `dir`, and optionally `tasks` to initialize a fresh board). It then exposes `claim_task`, `board_list`, `board_note_read`, `board_note_write` (compare-and-swap) and owner-only `complete_task`. It is a local shared-file coordination prototype, not a lease/security/quality claim; C06b showed natural-language teams already handle simple tasks, and only the no-message lower bound separated the board. See [docs/BLACKBOARD.md](docs/BLACKBOARD.md).

### Experimental algedonic advisory row: exception-first monitoring (0.7.0+, default off)

The `tool-algedonic` row (`lib/algedonic/index.js`) is an **advisory** runtime exception channel, disabled by default. When explicitly enabled it observes trusted session events, applies deterministic rules for repeated tool calls, fatal tool-error streaks (known business rejections such as `already-claimed` are not fatal), and step token spikes, queues each exception for the nearest live parent or root, and injects at most `k` compact `ALGEDONIC DIGEST` messages at that agent's next pre-step. It exposes `algedonic_ack` and writes a JSONL audit log plus a local single-writer pending/seen/acked sidecar. It does **not** automatically stop, restart, or reassign work. See [docs/ALGEDONIC.md](docs/ALGEDONIC.md) for configuration, event semantics, Phase 0 replay findings, and the single-root Phase 1 smoke boundary.

### Read-only review skill: `c03a-review`

`skills/c03a-review/SKILL.md` is mounted by `skill-filesystem` in SOP Loop as a read-only checklist for a **human or independent rater** (S/D/G/R/M/O_obs/T; 1/0/UNKNOWN with evidence). It is never auto-scored or used as a gate: κ=1.00 only held on its 15-item calibration set (10 constructed drafts), not arbitrary real papers. Read it directly or use `skill` in a SOP Loop session; do not convert it into self-grading.

## Agent presets

The bundle ships one ordinary `@deepseek-ai/dsh-agent-preset` row, `preset-soploop`.

| row id | preset id | roster name | what it mounts |
|---|---|---|---|
| `preset-soploop` | `soploop` | SOP Loop | the same loop with `sop` as the default oracle, the silence gate (DIRECT / THINK / REFUSE / CORRECT), **and the full Creator surface**: `plugin_manager`, `cordis_inspect`, skills (`dsh-doc`), `present`, `todo_write`, `exit_plan_mode`, `subagent` / `subagent_fork` / `workflow`, `schedule`, compaction (8192/4096/1024) |

`soploop` is row-for-row aligned with the built-in **Creator** preset (`cordis`) — same rows, same
`group` / `isolate` / `disabled` shapes — so a loop in that mode can install and change DSH itself,
not only read it. Since 0.9.0 the former prompt-only `falsify` preset has been removed at the user's
request; SOP Loop is the only agent preset shipped in this bundle.

**Difficult-problem methodology (0.10.0+, in the SOP Loop persona):** when a problem is hard or research stalls, **first free-associate** — generate many directions, analogies, counterexamples, red flags and unexpected paths without premature judgment; **then converge on one big goal** stated as a verifiable criterion (scope, non-goals, what failure would mean); **decompose it into small goals/tasks**, labelling each with cost (tokens/compute/wall-clock/dependencies) and feedback speed; **start with the cheapest, fastest-feedback task that can most cheaply kill a wrong assumption**, not the most expensive experiment. **"Start cheap" does not mean serially finishing one subproject before opening another**: keep 2–3 inexpensive falsifiable subprojects/hypotheses in flight, re-rank budget by cost × feedback speed × information, pause and switch arms when one stalls, and let positive/negative results cross-fertilize while every arm still has a criterion, budget and stopping rule. After each task, write the result and reusable lesson into `LAB.md` (`## 循环` / `## 经验`, including failures and counterexamples), then revise the decomposition or goal from evidence. When mature enough to deliver, feed validated lessons back into the workflow, plugin code and tests—not only a report. Divergence is not a conclusion and a big goal is not a slogan.

**Evidence-scope discipline (0.11.0+, in the SOP Loop persona):** **a component fix passing ≠ the overall goal or effect threshold passing**. A model fit, selection rate, API success or other local pass supports only its own subclaim; report effect, budget, failed gates and untested boundaries separately, and never promote a local PASS into system success. Before claiming fresh seeds, machine-audit a wide index superset of candidate domain constants in source instead of trusting a handwritten list; disclose contamination while preserving old evidence. Confirm what a cost metric counts—measured `rel_metrics` can be root-session-only; child costs belong in separate session logs with concurrency caveats, and parent deltas or cumulative totals are not net savings. Give each scoring threshold just-outside/just-inside counterexample tests (e.g. “at least two numeric anchors” must reject a one-anchor report). Major conclusions still require a fresh verifier to reread primary sources and recompute.

**User-facing communication (0.12.0+, in the SOP Loop persona):** keep skepticism, alternative hypotheses and uncertainty in internal reasoning, but make the user-facing reply affirmative and direct: say **what the result is, what was gained, and what can be done now**, stating established facts positively. Do not stack “not yet / does not prove / cannot” disclaimers that dilute the main conclusion. Use negative or limiting framing only when technically or factually necessary for safety, decisions or credibility, or when the user asks for risks; put essential limits in one compact note after the conclusion. Say “certain” when evidence supports it; say “uncertain” with the key reason when it does not—do not substitute vague conservatism for an answer.

**Final handoff commitment (0.13.0+, in the SOP Loop persona):** in a controlled synthetic handoff study (P48/P49), defensive wording with identical evidence pushed parent agents toward ASK_CHILD/ESCALATE, and telling the parent “you are authorized and final” did not restore first-pass acceptance. The final message to a parent or child agent must therefore end with the sender’s commitment: one clear recommendation or judgment, the evidence boundary and next step, and who owns it. Keep adversarial alternatives in internal reasoning, but do not let “cannot guarantee / cannot confirm / please decide” absorb the conclusion or push responsibility back. When evidence is truly insufficient, still commit affirmatively: “I cannot decide yet; X is missing and Y must supply it.” That is a commitment too.

**Web source routing (0.14.0+, in the SOP Loop persona):** SOP `web:*` search often returns China-biased or irrelevant results; use it for Chinese-accessible/cached sources, privacy preflight and fallback, not as the sole search for international literature. Use the runtime's built-in `web_search` (DeepSeek) to discover international papers, official docs and APIs, then verify at the source. GitHub may be reachable through a domestic route or cache/CDN mirror; try that first, and if unavailable or incomplete switch immediately to the built-in search/fetch path. Never keep retrying one failing URL. Record URLs and separate source statements from our inferences.

**External-first research discipline (0.15.0+, in the SOP Loop persona):** before any experiment longer than five minutes, record the strongest existing baseline, the baseline you expect to beat, and the decision the result would change; otherwise do not run it. Use existing benchmarks and code first: verify TSB-AD/TSB-UAD/TimeEval availability, whether they contain count-type data, and whether reference baselines run locally; reproduce 1–2 strong baselines before developing custom methods. Differentiate subagents by role and source (papers/repos/issues, data curation, independent reproduction, adversarial review); do not collect repeated opinions from same-model clones. Spend compute on public-benchmark sweeps and real-data/baseline reproductions rather than private 20-minute sample loops. Pull back to the decision level: cheap always-on monitoring, sleep, LLM waking and isolated investigation must beat always-on/human baselines with costs and net benefit on an actionable task.

The loop: `goal → hypothesis → refutation test → time-boxed experiment → verdict → revised hypothesis →
journal`, repeated until the goal's criterion is satisfied by data. The journal is `LAB.md` in the
workspace: `## 目标` one verifiable criterion, `## 循环` one table row per round
(`| n | H | 判据 | 预算 | 结果 | 证据 | 下一步 |`), `## 经验` reusable lessons. Each round writes the file
before advancing, so cross-round state lives in the file rather than in memory.

Output discipline is fixed by the persona: reasoning keeps criteria and verdicts only, replies stay at
three lines plus tool calls, tool output is never restated, no plan drafts or progress summaries, and a
shell call always carries `timeoutMs` (60–120 s). A timeout counts as undecided: keep the partial
output, narrow the experiment, or switch hypothesis — never repeat the same wait. Independent hypotheses
go out in one batch instead of polling. Three consecutive `INCONCLUSIVE` rounds mean change the
observation method, not the wording.

**Long-context conclusion verification (0.2.8, preset-level rule):** when a conclusion depends on
long context, compacted summaries, old read caches, or large tool outputs (practical triggers:
>32KB text, >=5 sources, or a second-hand summary instead of the original), write a <=15-line
verification packet before writing the journal or delivering: claims, source paths/URLs with lines
or hashes, and criteria/counterexamples. Then use a **fresh `subagent`** (not `subagent_fork`) to
reopen the originals, recompute key numbers, and seek counterexamples. Evidence-free, unverified,
or over-budget conclusions must be marked `未独立复核`, never `已验证`; skip this for short
single-fact reads and allow at most one verifier per round. This is prompt-level discipline, not
deterministic interception; the verifier must not rely only on the lead's summary.

Tune SOP Loop in **Plugins → SOP Loop → compose**, or edit `cordis.patch.yml` and
reinstall: the budget sentence lives in the persona, as do the journal path and table columns; bring a
tool back by adding its row (for example `- id: tool-todo` / `name: '@deepseek-ai/dsh-tool-todo'`).
A composition saved from the Web editor replaces the whole `config.plugins` list of that row by id.
Watch the required keys: `tool-fs-search.sampleOverCapGlobResults`, `tool-todo.allowParallelInProgress`
and `plan-mode.section` have no fallback, and a preset child with an invalid config fails only when a
session selects the mode. `node test/preset-check.mjs` (asar-capable runtime, see **Verify**) checks all
of it offline, including that the surface still matches the shipped `cordis` preset.

Limits: the loop is prompt-level — it shapes behaviour and enforces nothing; the only hard bound is the
per-call `timeoutMs`, which hands an overrunning command to a background job. Goal continuation is capped
by the goal's own round limit, refutation criteria stay the model's own, and after a resume or fork the
goal remains disarmed until a human asks to resume it. Verify the tool surface itself with `sop:selftest`.

Second limit: a preset is a **tool surface**, not a **permission mode**. Sandbox mode and approval
policy (`workspace-write` / `danger-full-access`) are session-level and configured per profile —
an agent may select a preset and a permission preset independently. SOP Loop sessions can now call
`plugin_manager`; whether that needs an approval prompt still depends on the session's permission mode.

## Reasoning effort and silence — measured, not asserted

The presets tell a model to be terse. Does that make it *stop thinking*? No: across four agent sessions
(219 assistant steps) the number of steps with no reasoning block was **0**, even when the visible answer
was 3 characters. Prompt discipline governs what is *shown*; only the model route can stop the reasoning,
and when it does (`reasoning_effort: off`) reasoning measures **0 characters** for 42 output tokens.

What that costs, measured on 14 questions × 4 groups (ground truth computed by the engine):

| group | accuracy | mean output tokens |
| --- | --- | --- |
| off, no tool | 57% | 4 |
| high thinking, no tool | 93% | 241 |
| **off + `sop` tool** | **93%** | **91** |
| high thinking + `sop` tool | 93% | 231 |

Handing arithmetic to the tool recovers everything reasoning was buying, at 38% of its output tokens —
provided the tool refuses bad input loudly instead of guessing (see the `math:date` note in
[CHANGELOG.md](./CHANGELOG.md)). The exception is logic questions phrased in natural language: symbolising
the sentence *is* the thinking, and forcing them through `logic:check` made the model burn its round
budget and fail to answer at all in 4 of 6 offline runs. Full write-up, honest limits and repro commands:
[docs/EFFORT.md](./docs/EFFORT.md) / [docs/EFFORT.zh.md](./docs/EFFORT.zh.md).

`silence:gate` routes these cases correctly on its own — it agreed with the measured "safe to run without
reasoning" verdict on **18/18** battery items (`DIRECT`/`REFUSE`/`CORRECT` → cheap, `THINK` → keep thinking).

## Audit your own sessions

`test/session-check.cjs` decodes a local session log and prints the preset it actually ran under, the tool
list handed to the model, every `sop` call with its verbatim result, unsettled background jobs, and a
**silence report** (reasoning characters vs visible characters per step, plus flags for zero-reasoning steps,
ellipsis filler, and reasoning that merely restates tool output). It reads only your own session store, and
writes nothing:

```bash
node test/session-check.cjs 68aa… --silence        # id, session directory, or log path
node test/session-check.cjs <id> --require sop      # exit 1 unless the tool was really called
```

## Noise (measured, be honest about it)

- Per-op in-process cost: **0.5 ms** median (`sop:selftest` 154 checks, 42.8 s, because it really spawns interpreters).
- Cold CLI: 48 ms/op → always run in-process, never shell out to it.
- `code:*` is the only slow family (interpreter start): js ≈ 0.8 s, python ≈ 1.5 s, rust/c/java ≈ 2–3.6 s.
- `priv:preflight` denies a `code:probe`-style full sweep; use it once, results are memoised.
- Model-facing surface is deliberately small: 1 tool name, description ≈ 2.0k chars, JSON schema ≈ 0.8k chars;
  three ops were pruned as unused (`logic:table`, `sop:help`, `code:probe`).
- Every result is bounded (`maxChars`, `top`, `max`), so a tool result is 0.1–1.8k chars, not a page.

## Privacy — read this

- **Nothing leaves your machine except what you explicitly ask `web:*` to fetch.** No analytics, no crash
  reporting, no update checks, no phone-home of any kind in this package.
- All outbound requests pass `priv:preflight` first: non-HTTPS is refused, credentials in URLs refused,
  private/loopback addresses refused (SSRF), `Authorization`/`Cookie` headers stripped, browser/machine
  fingerprint in `User-Agent` replaced with `Mozilla/5.0 (compatible; sop/1.0)`, secrets in the body
  refused, PII (email/phone/ID/`C:\Users\<you>`) redacted before sending.
- Local state lives in `~/.dsh/sop/` (`mem.json`, `cache/`) — outside your repo, nothing is committed.
- Session telemetry (`agent:*`) is **off by default**: reading `~/.dsh/sessions` requires
  `SOP_ALLOW_SESSIONS=1` (or an explicit `root`). Sample strings in this README/tests are synthetic.
- Kill switch: `SOP_OFFLINE=1` disables all `web:*` network access at the engine level.
- Env knobs: `SOP_HOME`, `SOP_MEM`, `SOP_CACHE`, `SOP_REF`, `SOP_LANG_TARGET`, `SOP_SESSIONS`,
  `SOP_ALLOW_SESSIONS`, `SOP_OFFLINE`, `SOP_NET`, `SOP_LANGS`.

## Safety boundaries

- `cite:check` audits literal and numeric support, **not** semantic entailment.
- `logic:check` is propositional logic; >16 atoms is refused rather than approximated.
- `code:xlate` covers a declarative subset; control flow / comprehensions / destructuring are flagged as residue.
- `sum:write` modifies the file you name (use `dry:true` first); `lang:fix` refuses to write if it would change
  the number/Han-character/word sequence.
- `silence:*` is an output-discipline aid: it never claims the model "did not reason", and forbids faking
  reasoning with `...` filler (measured: filler is *worse* on multi-step items, 57.1% vs 71.4%).
- `silence:*` cannot turn reasoning off. That is a route/model setting; see [docs/EFFORT.md](./docs/EFFORT.md).

## Uninstall

```bash
dsh plugin --profile desktop remove @dsm93721/dsh-superop
rm -rf ~/.dsh/sop          # removes memory and web cache
```

Removing the bundle takes the tools and the SOP Loop preset with it.

## Layout

```
cordis.patch.yml      # one patch, seven inserted rows: tool-superop, tool-rel-0, tool-control, tool-blackboard, tool-algedonic, tool-outcome-typing, preset-soploop
lib/index.js          # registers the single `sop` tool (zero host imports)
lib/outcome-typing/index.js # merged root classifier for payload-level tool failures
lib/rel/*.js          # experimental REL-0 tools, soft commitment ledger/gates and numeric telemetry
lib/control/*.js      # default-off experimental control row (hardened C04b tree-budget monitor)
lib/blackboard/*.js   # default-off experimental file blackboard row (claim/notes/complete)
lib/algedonic/*.js    # default-off experimental advisory row
skills/c03a-review/SKILL.md  # read-only manual/independent-rater checklist
engine/*.mjs          # math, logic, cite, mem, code, priv, web, lang, sum, silence, telemetry, api
bin/sop.mjs           # offline CLI: --selftest / --batch / one-shot ops
test/                 # contract, schema subset check, preset composition check, prune check, session-check, effort-battery, fixtures
locale/{en,zh}.json   # bundle title and description for Plugin Manager
icon.svg              # bundle icon
docs/                 # PRIVACY.md, NOISE.md, EFFORT.md (+ .zh.md), REL-0.md, CONTROL.md, BLACKBOARD.md, ALGEDONIC.md, OUTCOME-TYPING.md, METHOD.md
CHANGELOG.md          # what changed, with the measurements behind it
.gitignore            # engine/mem.json (local runtime state) is never committed
```

Before the 0.2.0 merge this was three profile bundles: `@dsm93721/dsh-superop` (the tool),
`@dsm93721/dsh-sop-loop` (the `soploop` preset) and `@local/dsh-falsify-mode` (the `falsify` preset).
All three original rows were absorbed into this package; later releases added `tool-rel-0`, `tool-control`,
`tool-blackboard`, `tool-algedonic`, and (0.8.0) `tool-outcome-typing`. As of 0.9.0 the `preset-falsify`
row is removed and only SOP Loop remains as an agent preset.

- **0.2.1** — the `soploop` preset carried `tool-fs-search` without `sampleOverCapGlobResults`, which is
  required without a fallback since DSH 0.3.0-rc.4, so selecting that preset failed to compose (the
  Plugins page showed 加载失败). The row now sets `false`, matching the shipped `standard` preset.
- **0.2.2** — `logic:check` `steps[].from` resolved by AST identity instead of a bare array index, so
  premise text, `given[i]`, 0-based and 1-based digit references all work; an ambiguous or unknown
  reference now throws a message listing the accepted forms plus the current premise list.
- **0.2.3** — `math:date` no longer returns an unshifted date when you use the wrong parameter name, and
  long unit spellings (`45 days`, `miles`) are accepted; tool dialect is documented instead of discovered.
  Measured effect: tool calls 23 → 16, dialect errors 13 → 4, mean tokens 123 → 91, accuracy unchanged.
- **0.2.4** — the `soploop` preset carries the Creator (`cordis`) tool surface row for row: `plugin_manager`,
  `cordis_inspect`, skills, `present`, `todo_write`, plan mode, delegation and workflow, schedule, and a
  compaction backend (the Web profile disables the host rows, so an unmounted preset had none). The
  `dsh-doc` skill path anchors on `profileContext.installAnchor` instead of the bundle's own `baseUrl`,
  which cannot resolve `@deepseek-ai/*` from the profile directory. `test/preset-check.mjs` guards it.
- **0.3.0** — adds the experimental soft REL-0 row (`rel_bind`, `rel_verify`, `rel_status`, `rel_submit`,
  `rel_metrics`). This is a research prototype: numeric measurements are deterministic snapshots of
  observable session events; silence is a proxy; self-binding is not an OS boundary. Existing `sop`
  operations and both presets are unchanged.

## License

MIT — see [LICENSE](./LICENSE).
