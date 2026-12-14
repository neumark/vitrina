---
id: VIT-57
title: VIT-57 — Redesign the viewer as a lit display case
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

The viewer works but shows nothing of what the files are: every button looks primary, search sits below the fold, and raw paths and field names stand in for content. The owner approved a new design on 2026-12-14.

### What to build

Implement the approved design in web/ across home, collections, folder, file and search views, in both themes, without changing the release-bound SQLite, upload and fallback contracts in specs/incoming.md. Design canvas (private to the owner): https://claude.ai/artifact/BkWs9fkdfHi9WQcYMEKbzt. The child tickets carry the work.

### Exit criteria

- [x] npm test, npm run build, npm run check and npm run test:browser pass
- [x] every child ticket except the thumbnail follow-up is done

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
