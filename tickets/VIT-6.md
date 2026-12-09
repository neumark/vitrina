---
id: VIT-6
title: VIT-6 — Add source snapshots and atomic bake tooling
status: done
depends_on: [VIT-4]
assignee: Peter Neumark
updated: 2026-12-09
---

**Depends on:** VIT-4.

### Why

Implement the accepted Vitrina specification.

### What to build

Add Node CLI for config checks, data-only dotenv access, source snapshots, full bake with localized assets and immutable release pointer.

### Exit criteria

- [x] node --test test/cli.test.mjs passes snapshots, bake failure retention and dotenv nonexecution

## Status

_filed 2026-12-09._

_2026-12-09: claimed by Peter Neumark._

_2026-12-09: CLI fixtures verify dotenv nonexecution, credential origin scoping, source snapshots, baked pointer loading and previous-release retention after failure._
