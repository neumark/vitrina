---
id: VIT-10
title: VIT-10 — Migrate OKF to a tracked instance library tree
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** none.

### Why

Remote-only OKF notes are not versioned and a fresh local tree could overwrite handwritten notes.

### What to build

Introduce library/ as the canonical Git-owned Markdown mirror; inventory and review existing remote OKF before any publish, record baselines, keep media out of Git, and separate project index.md from library/index.md. No live upload as part of migration preparation.

### Exit criteria

- [x] a test maps library/a/clip.mp4.md to /a/clip.mp4.md and excludes media and repo index.md
- [x] a test rejects divergent or malformed remote notes without overwriting them

## Status

_filed 2026-12-10._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: Added local-only import planning, validation, Git media exclusions and synthetic tests. npm test/build/check pass. Actual remote Markdown inventory and reviewed import remain pending; no Storage Box connection or publication was made, so the ticket stays in progress._

_2026-12-10: Read-only rsync inventory and remote Markdown snapshot obtained. Imported eight existing OKF files into tracked `library/` and recorded an ignored digest baseline. No remote writes. Final review/check-in remains before closing this ticket._

_2026-12-10: Reviewed the eight imported Markdown files against the mounted Storage Box byte-for-byte; no divergent notes or media were imported. Synthetic import tests and npm test/build/check pass. The local baseline remains ignored and can be re-established from a read-only remote snapshot on another checkout. Publishing/moves remain separate tickets._

_2026-12-10: done._
