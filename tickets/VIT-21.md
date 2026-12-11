---
id: VIT-21
title: VIT-21 — Publish transcript and description full-text search
status: done
depends_on: [VIT-12, VIT-13, VIT-14]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-12, VIT-13, VIT-14.

### Why

The family wants submitted searches to find spoken words in supplied transcripts, without putting them into type-ahead suggestions.

### What to build

Build a release-matched full-text artifact from approved descriptions and supplied transcript passages. Evaluate SQLite FTS5 with browser WASM Worker against a simpler format; load only on submitted queries, return bounded escaped snippets and supplied timecodes, and avoid stale or orphan matches. Keep the compact suggestion index separate and exclude transcript terms from it.

### Exit criteria

- [x] tests find a transcript passage and timecode while type-ahead excludes its terms
- [x] tests reject stale artifact IDs, orphan paths and unsafe query/snippet content
- [x] browser tests and benchmarks cover database download, startup and query performance on a synthetic large corpus

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream commit 62557a5 emits a release-bound SQLite FTS5 artifact from selected descriptions/transcripts, loads it only on submitted browser search in a Worker, returns escaped snippets and supplied seek timecodes, and rejects catalog-hash mismatches. Compact suggestions exclude transcripts. A 5,000-passage Playwright fixture exercised WASM/database download/startup/query in 142 ms locally (766 KB DB); Node tests benchmark build/query and verify stale, orphan and injection cases. Node 22.24 FTS5 tests pass with an experimental warning. Family instance pins the commit and stages worker/WASM/license assets; npm test/build/check pass upstream and in the instance. No family transcript DB has been published; authenticated Storage Box behavior remains VIT-25/VIT-29._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
