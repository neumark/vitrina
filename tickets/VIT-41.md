---
id: VIT-41
title: VIT-41 — Pin SQLite catalog inputs and publication to committed OKF
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-12
---

**Depends on:** none.

### Why

Index freshness is only useful if the recorded commit identifies the Markdown actually indexed and published.

### What to build

Read an explicitly resolved Git tree for the 1.0 index, store full commit/tree and independent storage scan time, and ensure the deployment plan publishes exactly those bytes. Preserve legacy release behavior during migration.

### Exit criteria

- [x] Tests cover dirty/staged edits, unrelated commits, and index/deploy input drift.

## Status

_filed 2026-12-12._

_2026-12-12: claimed by Peter Neumark._

_2026-12-12: done._
