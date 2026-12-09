---
id: VIT-6
title: VIT-6 — Add source snapshots and atomic bake tooling
status: available
depends_on: [VIT-4]
---

**Depends on:** VIT-4.

### Why

Implement the accepted Vitrina specification.

### What to build

Add Node CLI for config checks, data-only dotenv access, source snapshots, full bake with localized assets and immutable release pointer.

### Exit criteria

- [ ] node --test test/cli.test.mjs passes snapshots, bake failure retention and dotenv nonexecution

## Status

_filed 2026-12-09._
