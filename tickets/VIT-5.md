---
id: VIT-5
title: VIT-5 — Build the configurable browser viewer
status: done
depends_on: [VIT-4]
assignee: Peter Neumark
updated: 2026-12-09
---

**Depends on:** VIT-4.

### Why

Implement the accepted Vitrina specification.

### What to build

Build responsive accessible catalog and item routes with configurable colors, search/filters, native media controls, source status and bounded pagination.

### Exit criteria

- [x] npm run build produces a self-contained demo site
- [x] node --test test/viewer.test.mjs passes viewer rendering and routing cases

## Status

_filed 2026-12-09._

_2026-12-09: claimed by Peter Neumark._

_2026-12-09: Viewer unit checks and esbuild demo build pass; full browser integration remains in VIT-7._
