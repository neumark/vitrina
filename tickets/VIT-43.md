---
id: VIT-43
title: VIT-43 — Browse indexed objects and editions through SQLite
status: done
depends_on: [VIT-40, VIT-41]
assignee: Peter Neumark
updated: 2026-12-12
---

**Depends on:** VIT-40, VIT-41.

### Why

Visitors should see one book or other object even when the library holds several files for it.

### What to build

Add OKF edition grouping, object/file routes and search, SQLite worker browse and detail, legacy catalog compatibility, and bounded Apache fallback. See specs/installation-and-viewer.md.

### Exit criteria

- [x] One object with two editions is browsable and searchable once, retains direct links and survives a missing member.
- [x] A valid empty index does not fall back, while a broken database falls back with a source notice.
- [x] Representative size, startup and worker query performance are measured.

## Status

_filed 2026-12-12._

- 2026-12-12: the 5,001-entry index fixture measured about 2.25 MB and 13 ms for six local queries; synthetic HTTPS browser startup to the first group was about 170 ms. See `test/object-index.test.mjs` and `scripts/release-browser-check.mjs`.

_2026-12-12: claimed by Peter Neumark._

_2026-12-12: done._
