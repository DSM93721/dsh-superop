# dsh-superop (`sop`) — deterministic tool surface for DeepSeek Harness

One DSH plugin that registers **one** tool `sop` exposing ~29 operations: exact math, formal logic checks,
anti-hallucination citation audits, external memory, real code execution, language/token cost, network
fetch behind a privacy gate, ledger writing, and agent telemetry. Everything runs on **your** machine,
with your model. No hosted service, no account.

> 中文完整说明见 [README.zh.md](./README.zh.md)，本节为英文概览。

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

# C. optional agent preset (the loop mode itself)
dsh plugin --profile desktop add /absolute/path/to/dsh-superop-main/presets/falsify-loop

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
dsh --profile desktop --dump-config | grep superop     # expect: - id: tool-superop
node bin/sop.mjs --selftest                           # expect: {"pass":109,"fail":0,...}
node test/contract.mjs                                # expect: 18/18 PASS
node test/schema-check.mjs                            # expect: violations=0
```

Restart the app (or use the Plugins panel, which hot-reloads when HMR is enabled). The model then sees a
single tool named `sop`.

## What the model can call

| op | does | needs network | writes local state |
|---|---|---|---|
| `math:eval\|stats\|unit\|int\|hash\|date` | 60-digit fixed-point arithmetic, stats, units, bignum ints, hashes, dates | no | no |
| `logic:check\|table` | truth-table entailment, counterexample assignment, contradiction/redundancy/premise audit | no | no |
| `cite:check` | claim-vs-source audit: coverage, must-appear numbers, superlative value comparison | no | no |
| `mem:op` | put/get/search/list + `slice` (line-numbered, hash-stamped file excerpts) | no | yes (`~/.dsh/sop/mem.json`) |
| `code:check` | real syntax check + risk scan + behaviour regression on input/output vectors | no | temp files |
| `code:xlate\|parity` | js↔python subset translation; parity = run both, same inputs, compare outputs | no | temp files |
| `priv:scan\|preflight` | detect secrets/PII/local paths; preflight an outbound request (allow/deny, stripped headers) | no | no |
| `web:search\|fetch\|grab\|read\|cache` | Bing search, fetch, same-origin crawl with robots check, anchored reading | **yes** | cache `~/.dsh/sop/cache` |
| `lang:cost\|check\|fix\|pair\|calib` | zh/en token cost (real tiktoken or estimator), mixed-script style audit, lossless normalisation | no | only if you pass `target` |
| `sum:round\|lesson\|write` | ledger health check, lesson extraction with dedup, section-aware idempotent append | no | only the file you name |
| `silence:gate\|calib\|dots\|policy` | route a question to DIRECT / THINK / REFUSE / CORRECT; calibrate on a battery | no | no |
| `agent:tools\|subagents\|waste` | measure your own tool usage: counts, failure rate, p50/p95 latency, wasted KB | no | **reads session logs — opt-in only** |
| `sop:selftest` | run the whole suite (109 offline checks; 17 more gated behind env flags) | no | no |

Batch: `{"jobs":[{"op":...,"args":{...}}, ...]}` — one call, per-item `ok`/`err`, read-only jobs run concurrently.

## Noise (measured, be honest about it)

- Per-op in-process cost: **0.5 ms** median (`sop:selftest` 109 checks ≈ 45 s because it really spawns interpreters).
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

## Uninstall

```bash
dsh plugin --profile desktop remove @dsm93721/dsh-superop
rm -rf ~/.dsh/sop          # removes memory and web cache
```

## Layout

```
cordis.patch.yml      # mounts ./lib/index.js as a plugin
lib/index.js          # registers the single `sop` tool (zero host imports)
engine/*.mjs          # math, logic, cite, mem, code, priv, web, lang, sum, silence, telemetry, api
bin/sop.mjs           # offline CLI: --selftest / --batch / one-shot ops
test/                 # contract (fake ctx), schema subset check, prune check, fixtures
presets/falsify-loop/ # agent preset: hypothesis → falsification → timed test → ledger, mounts sop
docs/                 # PRIVACY.md, NOISE.md
```

## License

MIT — see [LICENSE](./LICENSE).
