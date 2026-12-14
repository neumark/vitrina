---
id: VIT-63
title: VIT-63 — Show a clickable transcript beside the player
status: done
depends_on: []
parent: VIT-57
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Transcripts are buried in the description, so people cannot jump to a moment.

### What to build

List timed transcript lines beside audio and video, play from a chosen line and mark the current one. Show file details in plain labels with the path last.

### Exit criteria

- [x] a browser test: choosing a line moves playback to its time
- [x] a browser test: a file without a transcript shows no transcript panel

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
