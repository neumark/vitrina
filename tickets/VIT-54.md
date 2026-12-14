---
id: VIT-54
title: VIT-54 — Publish processed batches and reconcile interrupted releases
status: in-progress
depends_on: [VIT-53, VIT-47]
parent: VIT-46
assignee: Peter Neumark
---

**Depends on:** VIT-53, VIT-47.

### Why

A crash between media transfer, Git commit and activation can duplicate work or lose originals.

### What to build

Implement section 4 serialized no-clobber publication, isolated OKF commit, SQLite build, activation verification, status and retention. Bind approvals to receipts and halt on divergence. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [ ] Inject failures after transfer, commit, index, activation and cleanup; retries verify receipts and never duplicate commits, media or releases.
- [ ] Tests preserve previous active search on failed activation, stop on divergent Git or storage, and retire pending data only after verified release and original preservation.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._
