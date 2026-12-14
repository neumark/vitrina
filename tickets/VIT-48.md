---
id: VIT-48
title: VIT-48 — Route all library search through the SQLite worker
status: done
depends_on: []
parent: VIT-46
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Legacy fallback can show partial or misleading matches.

### What to build

Implement section 2 search including suggestions, filters, transcript links, pagination and worker recovery. Remove alternate library search paths and filename search from degraded browsing. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [x] Browser tests trace worker-only search for empty and populated results, suggestions, filters and edition filenames with no listing or JSON search requests.
- [x] Missing pointer, invalid database, worker death and bookmarked queries disable search without stale hits; retry restores it.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

2026-12-14: Chromium exercises worker-only queries, typeahead, facets, transcript links, empty results, invalid and missing pointers, worker failure and retry.

_2026-12-14: done._
