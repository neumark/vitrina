---
id: VIT-64
title: VIT-64 — Redesign search results and separate spoken from written matches
status: done
depends_on: []
parent: VIT-57
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Results do not show the matching words or what kind of file matched.

### What to build

Rows with the file's kind, folder, highlighted snippet and a play-from-here link, plus filters for spoken words and for titles and notes. SQLite stays the only search source and zero hits stays final.

### Exit criteria

- [x] a test: spoken and written filters return the right files
- [x] a browser test: matches are highlighted and hostile snippet text stays inert

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
