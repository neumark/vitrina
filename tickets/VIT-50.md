---
id: VIT-50
title: VIT-50 — Render indexed folders first and append local and pending files
status: done
depends_on: [VIT-49, VIT-48]
parent: VIT-46
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** VIT-49, VIT-48.

### Why

An expensive recursive listing delays the first page and can duplicate grouped editions.

### What to build

Implement section 2 overlays, whole-index membership queries, degraded directory-only navigation and bounded pending summaries from section 4. Support refresh and navigation to folders absent from SQLite. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [x] A browser test holds listings open while indexed cards render; late responses never alter another route, counts, pagination or grouped results.
- [x] Root, nested and queue-only fixtures show pending trees after reload, failures, unmanaged files and processing status without payload crawls or search leakage.
- [x] Tests distinguish missing, forbidden, login HTML and truncated listings and verify no recursive discovery.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

2026-12-14: Chromium rendered while the root listing was held, navigated to a nested folder, and verified pending reload, unmanaged and failed listing states. SQLite tests cover hidden edition membership.

_2026-12-14: done._
