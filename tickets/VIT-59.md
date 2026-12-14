---
id: VIT-59
title: VIT-59 — Serve collections, file kinds, previews and transcripts from the SQLite worker
status: done
depends_on: []
parent: VIT-57
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

The new screens need what each collection holds, its readable name, and timed transcript lines. The index stores only raw folder names and counts.

### What to build

Bounded worker queries for collections, file kinds and transcript lines. Read folder titles and introductions from committed index.md files into the release database. Releases built before this must keep working with raw folder names.

### Exit criteria

- [x] a test: collection results are paged and report kinds and preview items
- [x] a test: folder titles come from index.md and a database without them still answers
- [x] a test: transcript lines return in order with their times

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
