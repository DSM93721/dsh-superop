# Changelog

Plain-language notes on what changed and **what was actually measured**. Numbers below come from
runs on this machine against a Qwen-compatible chat-completions gateway (model `qwen3.8-flash`);
they are not vendor claims. Reproduce them with `test/effort-battery.mjs`.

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
