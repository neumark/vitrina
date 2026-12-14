---
id: VIT-62
title: VIT-62 — Redesign folder pages and the upload panel
status: done
depends_on: []
parent: VIT-57
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Folder pages are text cards, and the upload panel shows raw browser file inputs.

### What to build

Show files as objects on shelves, filter by file kind, and restyle upload, pending and not-yet-indexed sections. Keep destination, sizes, progress, cancel and retry behaviour.

### Exit criteria

- [x] a browser test: the kind filter narrows a folder
- [x] the existing incoming browser check passes, with only wording and locator changes

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
