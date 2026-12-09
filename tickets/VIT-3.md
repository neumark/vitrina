---
id: VIT-3
title: VIT-3 — Implement directory source adapters
status: done
depends_on: [VIT-2]
assignee: Peter Neumark
updated: 2026-12-09
---

**Depends on:** VIT-2.

### Why

Implement the accepted Vitrina specification.

### What to build

Implement bounded Apache traversal, public Sheet live/snapshot loading, hierarchical JSON and OKF indexes with completeness validation.

### Exit criteria

- [x] node --test test/sources.test.mjs passes all four adapters, recursion failure and snapshot cases

## Status

_filed 2026-12-09._

_2026-12-09: claimed by Peter Neumark._

_2026-12-09: Adapter fixtures pass for Apache recursion, JSON includes/cycles, Sheets and snapshots, OKF concepts and indexes._
