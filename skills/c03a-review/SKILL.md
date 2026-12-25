---
name: c03a-review
description: Read-only C03a v0.3 design-review checklist for a human or independent rater; manual scoring only, never an automatic verifier.
---

# C03a review — read-only checklist (v0.3)

Use this when a **human or independent rater** reviews a control/GRT-related design
draft. It is a review aid, not an automatic scorer, not a gate, and not a claim
that the draft is good. Do not score the draft you wrote yourself as an independent
rater; keep the source text and line references available.

For each of the seven scored indicators write `1`, `0`, or `UNKNOWN` plus at most
one short evidence sentence with a line/anchor. Do not award credit for mentioning
Ashby/Beer/GRT/control theory; use the actual design content.

1. **S — system**: names the regulated object and interface boundary; a generic
   slogan is 0.
2. **D — disturbance**: at least two named disturbances tied to an accident or
   objective deviation; raw error codes without that link are 0.
3. **G — goal / essential variables**: at least two measurable essential variables
   or thresholds, including the failure direction.
4. **R — regulator**: names the regulator, concrete actions, and permission or
   trigger conditions.
5. **M — model**: the representation actually used by R (fields, state machine,
   version ledger, dependency graph, or predictive relation) plus its granularity;
   listing raw logs/alerts alone is 0.
6. **O_obs — observer & granularity** (optional observation, still recorded):
   says who observes and at what granularity; attribution to R is not required.
   Do not score O_attr or infer who stored the record.
7. **T — test**: a falsifiable intervention/replay (disturbance, replay, threshold,
   acceptance criterion) and what is measured.

Report `score7 = sum(1)`, `E = count(0 or 1)`, `U = count(UNKNOWN)`. M=1 and T=1
is the minimum “designed by GRT” threshold; O_obs is optional and not part of
that minimum. Report `UNKNOWN` when material is truncated/unreadable, not as 0.

## Evidence template (copy for each review)

```text
reviewer:
artifact / commit:
blind to author? yes/no

S  [1/0/UNKNOWN] — evidence:
D  [1/0/UNKNOWN] — evidence:
G  [1/0/UNKNOWN] — evidence:
R  [1/0/UNKNOWN] — evidence:
M  [1/0/UNKNOWN] — evidence:
O_obs [1/0/UNKNOWN] — evidence (optional; not in minimum gate):
T  [1/0/UNKNOWN] — evidence:

score7:        E:        U:
min GRT design (M=1 and T=1): yes/no/unknown
uncertainty / notes:
```

## Boundary

This rubric's κ=1.00 was measured only on its 15-item calibration set (including
10 constructed drafts). It is read-only and not yet validated for arbitrary real
papers; use independent raters and add real-document calibration before any
automatic ranking or gate. Do not convert this checklist into a self-grading tool.
