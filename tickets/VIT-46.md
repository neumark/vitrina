---
id: VIT-46
title: VIT-46 — Deliver OKF-only metadata, SQLite search and incoming uploads
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Contributors need to submit whole collections without blocking indexed browsing or publishing unprocessed files.

### What to build

Coordinate specs/incoming.md and specs/incoming-review.md across migration, viewer, WebDAV and cron. Close after the child work and release verification pass.

### Exit criteria

- [x] A synthetic end-to-end run migrates a library, submits a directory, shows pending files, processes them and finds only the activated results in SQLite.
- [x] npm test, npm run build, npm run check and npm run test:browser pass; record live capability results and limitations.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

2026-12-14: 88 tests passed with VITRINA_MEDIA_TEST=1. Build, check, and browser suite passed. Live storage tests used a disposable collection only. See docs/incoming.md and docs/verification.md.

_2026-12-14: done._
