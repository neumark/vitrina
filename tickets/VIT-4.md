---
id: VIT-4
title: VIT-4 — Implement rich description adapters
status: done
depends_on: [VIT-3]
assignee: Peter Neumark
updated: 2026-12-09
---

**Depends on:** VIT-3.

### Why

Implement the accepted Vitrina specification.

### What to build

Implement published Docs, adjacent HTML/Markdown/MDX/TXT and hierarchical JSON descriptions, sanitized rendering and first-match selection.

### Exit criteria

- [x] node --test test/descriptions.test.mjs passes matching, sanitization, sidecars and safe MDX cases

## Status

_filed 2026-12-09._

_2026-12-09: claimed by Peter Neumark._

_2026-12-09: Description fixtures pass: published Docs, JSON, full-name sidecars, sanitization and non-executable MDX. All 12 tests pass._
