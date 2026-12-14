---
id: VIT-51
title: VIT-51 — Upload files and directory trees into collection queues
status: done
depends_on: [VIT-49]
parent: VIT-46
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** VIT-49.

### Why

Contributors need browser submission at root or in the chosen physical folder.

### What to build

Implement section 3 accessible Upload flow, preview and incremental hashing, progress, cancellation, retry and pending refresh. Use same-origin browser auth and conditional WebDAV staging. Add installation opt-in and safe-serving prerequisites. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [x] Browser tests verify root and nested destinations, preserved directory paths, unsupported picker guidance and keyboard operation.
- [x] Fault tests cover read-only storage, quota, cancellation, duplicate names, dropped MOVE responses and retries; only complete batches receive one ready marker.
- [x] Tests show no embedded credentials, cross-origin writes, overwrite or silently skipped files.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

2026-12-14: Chromium submitted root files and a complete nested selection. Permission, capacity, conflict, cancellation and lost acknowledgement tests passed. Live inert binary delivery and no-overwrite checks passed.

_2026-12-14: done._
