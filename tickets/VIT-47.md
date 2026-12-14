---
id: VIT-47
title: VIT-47 — Remove Google sources and migrate metadata to committed OKF
status: done
depends_on: []
parent: VIT-46
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Sheet and Doc loaders and snapshots bypass the Git metadata authority.

### What to build

Implement section 1 across adapters, schemas, wizard, CLI, generated contracts, docs and examples. Retain internal inventory JSON. Ship a committed-OKF SQLite demo and enforce publication provenance. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [x] Offline tests reject legacy sources before requests or writes with migration guidance; packaged code contains no GViz or Google Docs loaders.
- [x] Demo and installer tests verify committed descriptions, transcripts, editions and bare files, reject working-tree publication and preserve rollback.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

2026-12-14: Removed both adapters and mappings. Verified legacy rejection, demo SQLite, committed input provenance, bare files, editions and rollback.

_2026-12-14: done._
