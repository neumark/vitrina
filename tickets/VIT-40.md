---
id: VIT-40
title: VIT-40 — Dispatch built-in file viewers through a MIME registry
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-12
---

**Depends on:** none.

### Why

Additional built-in viewers must not require changes to the common file-detail page.

### What to build

Extract audio, video and image components and dispatch them in ItemView as specified in specs/installation-and-viewer.md. Keep open/download and seek behavior; isolate rendering failures.

### Exit criteria

- [x] MIME dispatch covers existing types and a test-only GED viewer without changing ItemView.
- [x] Browser checks preserve playback, seeking and file actions.

## Status

_filed 2026-12-12._

_2026-12-12: claimed by Peter Neumark._

_2026-12-12: done._
