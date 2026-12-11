---
id: VIT-13
title: VIT-13 — Add bounded filename tag and date suggestions
status: done
depends_on: [VIT-12]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-12.

### Why

The current search scans records on submit and cannot provide fast type-ahead at scale.

### What to build

In upstream Vitrina, build a versioned prefix index from a complete catalog for filename, configured tags and explicit creation dates. Bind it to catalog identity, bound results and payload, support live in-memory refresh and exclude transcripts by default.

### Exit criteria

- [x] synthetic large-catalog tests measure build size and suggestion latency
- [x] tests reject stale indexes and never infer missing creation dates

## Status

_filed 2026-12-10._

_2026-12-10: Family instance chose publish-after-uploads catalog/index releases. Compact suggestions use mapped, evidenced event/capture date, not unverified createdAt. A browser SQLite/WASM FTS5 artifact for submitted full-text search is under discussion; transcript inclusion is not decided._

_2026-12-10: Owner confirmed supplied transcripts belong in submitted full-text search, not compact type-ahead. Separate implementation ticket VIT-21 covers the full-text artifact and SQLite/WASM evaluation._

_2026-12-10: Claimed by Peter Neumark. Upstream emits a release-bound suggestions.json during bake and builds the same typed index in memory for live catalogs. React renders bounded suggestions from filename, mapped title/tags/path and explicitly mapped event/capture date only. A 50k-item synthetic catalog produced about 5.6 MB JSON, built in under 0.6s and queried in under 50ms in this environment. Stale/malformed indexes are rejected; npm test/build/check and Playwright smoke tests pass. Transcript terms are excluded._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
