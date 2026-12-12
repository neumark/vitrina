---
id: VIT-43
title: VIT-43 — Browse indexed objects and editions through SQLite
status: available
depends_on: [VIT-40, VIT-41]
---

**Depends on:** VIT-40, VIT-41.

### Why

Visitors should see one book or other object even when the library holds several files for it.

### What to build

Add OKF edition grouping, object/file routes and search, SQLite worker browse and detail, legacy catalog compatibility, and bounded Apache fallback. See specs/installation-and-viewer.md.

### Exit criteria

- [ ] One object with two editions is browsable and searchable once, retains direct links and survives a missing member.
- [ ] A valid empty index does not fall back, while a broken database falls back with a source notice.
- [ ] Representative size, startup and worker query performance are measured.

## Status

_filed 2026-12-12._
