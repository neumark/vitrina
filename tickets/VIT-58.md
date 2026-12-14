---
id: VIT-58
title: VIT-58 — Add viewer design tokens, a bundled typeface and a quieter page frame
status: done
depends_on: []
parent: VIT-57
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

The redesign needs one palette for light and dark, and fonts served from the installation because the viewer makes no third-party requests.

### What to build

New default tokens in web/style.css, with site.colors overrides still honoured. Schibsted Grotesk (OFL) embedded by the build so the viewer archive's file list does not change. Header with Collections and All files; theme and refresh move to the footer.

### Exit criteria

- [x] a test: the built stylesheet embeds the typeface and refers to no external URL
- [x] a test: default light and dark palettes pass the 4.5 contrast check and overrides still apply

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch lit-display-case; unit tests, project checks and browser checks pass. Not yet deployed or tried on the live Storage Box._
