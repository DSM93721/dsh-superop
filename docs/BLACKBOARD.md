# Experimental blackboard row (`tool-blackboard`, 0.5.0+)

Default off. With `enabled: false` it registers no tools. It is a **local shared
filesystem coordination prototype**, not a security boundary, not a lease service,
and not a proven reasoning/team-quality improvement.

## Enable

```yaml
- id: tool-blackboard
  name: './lib/blackboard/index.js'
  config:
    enabled: true
    dir: ./my-board            # shared directory; required (or C06B_BOARD_DIR)
    tasks: [T01, T02, T03]     # optional; initializes only if meta.json is absent
```

Prefer a dedicated directory controlled by the participants. Do not point it at
private or production data; claims/notes/completions are readable files.

## Tools

- `claim_task({taskId})`: atomic file-exclusive claim; unique winner, otherwise
  `already-claimed` / `already-completed`.
- `board_list({})`: tasks with `open` / `claimed` / `completed` and owner.
- `board_note_read({key})`: versioned shared note.
- `board_note_write({key, expectedRevision, value})`: compare-and-swap; stale
  revision returns `conflict`.
- `complete_task({taskId})`: only the current claimant can mark completion; it
  is recorded once.

## Boundaries

- The implementation inherits the C06a file locks, exclusive claim files, CAS
  notes and restricted cost append. Tests cover 8-process claims, 6-process CAS
  and completion ownership; these are local file semantics, not a distributed
  transaction or exactly-once protocol.
- No lease expiry, crash recovery, reclamation, access control or multi-tenant
  isolation. Stale claims remain claimed; concurrent writers to the same notes
  are detected by CAS but a caller must retry.
- C06b v1/v2/v4 showed natural-language prompt-only can be clean on simple tasks;
  only the no-message lower bound (v3, n=3) separated the board. Do not use this
  row to claim general team or thinking improvement.
