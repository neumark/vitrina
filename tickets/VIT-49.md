---
id: VIT-49
title: VIT-49 — Define incoming batches and exclude queues from inventory
status: in-progress
depends_on: []
parent: VIT-46
assignee: Peter Neumark
---

**Depends on:** none.

### Why

Partially uploaded and untrusted files must never enter a normal catalog scan.

### What to build

Implement shared versioned readiness and status contracts, canonical path and limit checks, migration preflight and queue exclusion across local, rsync, WebDAV, OKF and viewer discovery. Expose a distinct bounded queue reader. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [ ] Synthetic tests reject malformed, escaping, colliding and over-budget manifests and flag pre-existing unmanaged incoming content without mutation.
- [ ] Nested queue fixtures never reach ordinary inventory, SQLite, suggestions or release assets; similarly named sibling directories remain browsable.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._
