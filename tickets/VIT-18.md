---
id: VIT-18
title: VIT-18 — Add folder and collection browsing to Vitrina
status: done
depends_on: [VIT-12]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-12.

### Why

Flat search results work for finding a known item but not exploring a family archive.

### What to build

In upstream React UI, add a folder browse route from the complete canonical catalog with immediate child folders, descendant counts, breadcrumbs, scoped file listing and a global All files escape. Preserve flat global search and metadata-free files; add curated collection/format/date pivots only from explicit validated metadata.

### Exit criteria

- [x] tests cover folder counts, direct versus descendant results, missing metadata, deep links and flat global search
- [x] browser tests verify keyboard breadcrumbs, focus and narrow-screen navigation

## Status

_filed 2026-12-10._

_2026-12-10: Owner chose collections/folders on the home page, All files one action away, and first-version collections as literal folder subtrees. Cross-folder virtual membership is deferred._

_2026-12-10: Claimed by Peter Neumark. Upstream React app derives literal collection folders from canonical paths, shows child/descendant counts, folder-scoped search and breadcrumbs, and retains flat global results and metadata-free/root files. Unit tests cover counts, deduplication and encoded deep links; Playwright verifies scoped/global navigation, focus and 320px reflow. npm test/build/check pass upstream. No media paths were changed._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
