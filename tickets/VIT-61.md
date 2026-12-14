---
id: VIT-61
title: VIT-61 — Add a collections page with cabinet and list views
status: done
depends_on: []
parent: VIT-57
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

There is no one place to see every collection.

### What to build

A #/collections route grouped by top-level folder, with a name filter, a cabinet or list choice that is remembered, and links to files outside any collection.

### Exit criteria

- [x] a browser test: filtering by name narrows the page and an unmatched name explains what to do
- [x] a browser test: the chosen view survives a reload

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
