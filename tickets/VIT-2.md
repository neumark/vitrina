---
id: VIT-2
title: VIT-2 — Define schemas and deterministic catalog composition
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-09
---

**Depends on:** none.

### Why

Implement the accepted Vitrina specification.

### What to build

Implement versioned config, source and description schemas, replaceable metadata, safe canonical paths, union/left joins and provenance per SPEC.md.

### Exit criteria

- [x] node --test test/core.test.mjs passes path, schema, conflict and membership cases

## Status

_filed 2026-12-09._

_2026-12-09: claimed by Peter Neumark._

_2026-12-09: Four core tests pass: path boundaries, union/join membership, replacement schemas and config validation._
