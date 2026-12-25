# Experimental control row (`tool-control`, 0.4.0+)

This row is **default off**. It is a small step toward treating control as an
execution-loop process rather than a separate external utility: when enabled, the
Host observes committed session events and injects a bounded alarm at the next
root pre-step. Ordinary installs get no new tools or listeners from it.

## Enable

In the bundle's `cordis.patch.yml` (or via plugin compose), set the row config:

```yaml
- id: tool-control
  name: './lib/control/index.js'
  config:
    enabled: true
    cap: 40000
    taskId: my-tree-task
    alarmLog: ./control-alarm.jsonl
```

`cap` is required and must be positive. Optional: `treeLog`, `injectLog`, `stateFile`
(defaults derive from `alarmLog`). Config values are applied only while mounting;
the process environment is restored afterward.

## What it does

- Aggregates committed `assistant/message` usage across a root and its subagent tree
  (root attribution follows persisted `parentSession` links, with live root lookup
  as fallback).
- Uses strict `treeCumulative > cap`. On the first crossing it records
  `firstCross` and emits one `BUDGET_BREACH` alarm at the root's next pre-step.
- Injects `C04A ALARM id=...` into that root step and exposes the experimental
  `alarm_emit` / `alarm_ack` tools while the row is enabled.
- Persists tree usage, crossing, emitted state and pending injection in a local
  sidecar so a restarted single writer does not re-emit the same alarm.
- `measured` is the committed tree usage at the root pre-step when the alarm is
  emitted, not a promise of the final tree total: a concurrently running sibling
  can commit more usage after emission. The single-run C06B-CL01 combined E2E
  observed exactly this gap (`65574` measured vs `75342` after the other child's
  final step) and was therefore REFUTED under its frozen equality criterion; see
  the research mirror's `research-blackboard/C06B-CONTROL-LOOP-RESULT.md`.

## Boundaries

- This is a **local single-writer** state monitor, not a multi-process transaction;
  temp+rename does not merge concurrent writers and crash-window exactly-once is
  not guaranteed.
- It is not an OS/security boundary, not a broad REL efficacy claim, and not a
  production alerting service. H4 recursive governance remains unproven.
- The shipped admission is the hardened C04b tree monitor; other research monitors
  (source conflict, deliverable missing, blackboard) are not silently enabled here.
