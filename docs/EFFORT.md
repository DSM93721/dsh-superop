# Should the model think? Measurements behind three kinds of "silence"

Everything in `sop` exists because a model was wrong where a machine is trivially right. This document
records the other half of that question, measured on 2026-12-23: **when should the model be prevented
from thinking at all**, and how do you even know it happened?

All numbers come from runs on one machine against a Qwen-compatible chat-completions gateway, model
`qwen3.8-flash`, reasoning effort as noted. They are not vendor claims and will not transfer verbatim
to another model. Reproduce them with [`../test/effort-battery.mjs`](../test/effort-battery.mjs).

## "Silent" is three different claims

| claim | observable? | where |
| --- | --- | --- |
| ① the model produced no reasoning at all | yes | reasoning blocks in the transcript; `reasoning_content` in the API response; output tokens |
| ② it reasoned but showed nothing | yes | reasoning blocks present, visible text short |
| ③ it *faked* silence with `...` filler | yes, and it is measurable harm | text blocks consisting of ellipses/empty paragraphs |

A prompt can only ever affect ② and ③. ① is a model/route setting. Conflating them is how "the agent
is being terse" folklore gets started — so we measured each separately.

## How to look

Agent sessions persist as compressed per-session logs. `test/session-check.cjs` decodes one and prints:

- the agent preset the session actually ran under, and the tool list handed to the model;
- every `sop` call with its operation, whether the engine accepted it, and its verbatim result;
- a **silence report**: per step, reasoning characters, visible characters, tool calls, output tokens,
  plus flags for zero-reasoning steps, ellipsis-filler steps, and reasoning that merely restates
  numbers the tool already returned.

```bash
node test/session-check.cjs <session-id-or-log-dir> --silence
```

It reads only the local session store, resolves `DSH_HOME` or your home directory, prints no message
bodies beyond what you ask it to check, and touches nothing.

## What we found

### 1. Telling the model not to think does not stop it from thinking

Four agent sessions (8, 6, 14 and 191 assistant steps) running an explicit output discipline — reasoning
contains criteria and verdicts only, replies at three lines plus tool calls, no restating tool output —
produced **zero steps without a reasoning block, out of 219 steps**. One isolated run was instructed
"reply with a single number, no explanation, no restatement, no plan": the visible answer was 3
characters and the reasoning block was 689 characters.

So the discipline works — on ②. The reasoning is still produced and still billed.

### 2. Only the route can produce ①

The provider's own model metadata has to advertise the levels. Declaring them on the route made the
selector offer `off`, and then:

| group | reasoning | visible | output tokens |
| --- | --- | --- | --- |
| `reasoning_effort=off` | **0 ch** | 3 ch | 42 |
| `reasoning_effort=high` | 128 ch | 3 ch | 98 |
| unspecified (route default) | 354 ch | 3 ch | 137 |

Same trivial question, all three answered `204`. This is the first time in the whole exercise that a
step had **no reasoning at all**.

Two things worth knowing before you try it:

- the gateway **rejects** `reasoning_effort: "off"` (`400 … must be one of: 'none', 'minimal', …`);
  what actually zeroes reasoning is `reasoning_effort: "none"`, `enable_thinking: false`, or
  `chat_template_kwargs: {enable_thinking: false}`. DSH's `off` level works because the vendor
  compatibility shape translates it to the provider's own field.
- on a plain chat-completions route, declaring an `off` level **without** selecting a vendor thinking
  format sends nothing on the wire — the level exists in the selector and does nothing.

### 3. Turning reasoning off costs accuracy only where intermediate values matter

14 questions, 4 groups, ground truth computed by the engine rather than typed by a human. "plain" = no
tool offered, "tool" = the `sop` tool available:

| group | accuracy | mean output tokens | mean latency |
| --- | --- | --- | --- |
| off, plain | 57% | 4 | 722 ms |
| high, plain | 93% | 241 | 3 150 ms |
| **off, tool** | **93%** | **91** | 2 073 ms |
| high, tool | 93% | 231 | 3 550 ms |

The failures of `off, plain` were exactly what you would expect from mental arithmetic: `(2^10+3^4)/5`,
`((15+9)/4)^2-5`, `(2^31+5) mod 1000` — questions whose trap is a lost intermediate value, not a missing
concept. Single-step multiplications, unit conversions, date arithmetic and `gcd` were fine without
thinking.

**Handing the arithmetic to the tool recovers all of it**: 57% → 93%, matching thinking, at 38% of the
output tokens (1 214 vs 3 219 over the shared items; medians 64 vs 100.5; item-by-item, the tool group
was cheaper on 10 of 13 and dearer on 3).

Use the paired comparison, not the means: the mean for `high, plain` moved 148 → 241 between two runs of
the identical script because one single question burned 1 840 tokens. Means lie; per-item pairing does not.

### 4. Tool dialect errors were the entire overhead

Before the 0.2.3 fixes, 30 of 46 tool calls failed on argument shape — wrong parameter names,
`%` in an expression, `days` instead of `d`, natural-language sentences fed to a propositional checker.
The model retried, and the saving evaporated (83% of the thinking baseline instead of a fraction of it).
After making the errors explicit and accepting the natural unit spellings: calls 23 → 16, dialect errors
13 → 4, mean tokens 123 → 91, accuracy unchanged.

**A tool that rejects bad input with an actionable message is cheaper than a tool that guesses.** The
`math:date` case was worse than expensive: a wrong-but-plausible date came back as `ok:true`.

### 5. Logic questions are the exception — and the failure was severe

`logic:check` accepts propositions, not sentences. When the persona said, unconditionally, "write your
reasoning validity as `logic:check`", on natural-language syllogisms the model pushed sentences into
`given`, hit errors, retried, and **often never answered**:

| natural-language logic items | old one-line rule | split rule |
| --- | --- | --- |
| `logic:check` calls per item | 3.67 | 0 |
| mean output tokens | 260 | 1 |
| correct answers | 33% | 100% |
| dialect errors | 16 | 0 |
| **no answer at all** (round budget exhausted) | **4 of 6** | 0 of 6 |

Symbolic-premise items were untouched by the change (1 call, 55 tokens, 100% correct either way), which
is the point: the rule must say *which inputs* a tool is for, not merely that the tool exists.

In a real session under the preset with the split rule installed, the transcript shows exactly one tool
call for a three-question prompt — `logic:check{given:["p→q","p"], assert:"q"}`, the symbolic one — and
direct answers with counterexamples for the two natural-language ones.

### 6. `silence:gate` already routes correctly, for free

On an 18-question battery graded by the engine, the gate routed 8 single-fact questions to `DIRECT`,
7 multi-step ones to `THINK`, 2 unknowable ones to `REFUSE` and 1 false-premise one to `CORRECT`.
Cross-checked against which items were measured to be safe without reasoning, that is **18/18 agreement**.

So the router does not need to be invented. It needs to be wired: `DIRECT`/`REFUSE`/`CORRECT` are
cheap-and-safe without thinking; `THINK` is not.

## The rule we operate by

| request | reasoning effort | give it the tool? |
| --- | --- | --- |
| single fact, no computation | off | no |
| arithmetic / modulo / units / dates / statistics / hash / gcd | **off** | **yes** — the tool is the arithmetic |
| validity of an argument whose premises are **already symbolic** | off | yes |
| validity of an argument stated in **natural language** | keep thinking | no — symbolising *is* the thinking |
| private, real-time, or unknowable values | off | no: refuse. Do not let it speculate |
| false premise | off | no: correct the premise first |

## Honest limits

- 14 questions and 18 gate cases is a *direction*, not a benchmark. Single-question variance is large
  (one question cost 1 840 tokens in one run and 543 in another).
- The real-session check after the persona change is **n = 1**, with no old-rule session under identical
  conditions; the before/after contrast there comes from the offline A/B.
- Accuracy was graded by keyword matchers; two of them were wrong before we fixed them (a curly
  apostrophe and an ambiguous tank question). If you reuse this harness, distrust the graders first.
- Token and latency figures are one gateway on one day, under cache-warm conditions.
- Session telemetry reads local session logs; it is off unless you set `SOP_ALLOW_SESSIONS=1`.

## Reproducing

```bash
export QIANWEN_API_KEY=...           # your key; the script never prints it
export SOP_BASE_URL=https://...      # chat-completions base URL
export SOP_MODEL=qwen3.8-flash
node test/effort-battery.mjs         # probe → 14 questions × 4 groups → paired stats
node test/session-check.cjs <id> --silence   # audit a real session of your own
node bin/sop.mjs --selftest          # 124 offline checks
```
