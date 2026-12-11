---
id: VIT-17
title: VIT-17 — Add accessible light and dark themes and branded favicon
status: done
depends_on: [VIT-12]
assignee: Peter Neumark
updated: 2026-12-11
---

**Depends on:** VIT-12.

### Why

The app currently has light-only hard-coded colors and a text V; the owner supplied a dark-mode logo for branding.

### What to build

In upstream React Vitrina, support system/light/dark selection with pre-paint persistence and per-mode configurable tokens; create favicon assets by isolating the supplied dark-mode mark, not using the entire comparison graphic. Obtain an accessible image file or original transparent asset before cropping.

### Exit criteria

- [x] browser tests verify preference persistence, OS changes, keyboard toggle and readable contrast in both modes
- [x] favicon is included in the upstream build and remains legible at 16 and 32 pixels

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream React app now supports system/light/dark selection, pre-paint preference, local persistence, OS change handling and per-mode theme tokens. Unit tests reject insufficient contrast; Playwright verifies both themes, keyboard selection, persistence, OS changes, mobile layout and computed contrast. The displayed comparison image was not accessible as a local asset; favicon cropping and 16/32-pixel checks remain pending, so this ticket stays in progress._

_2026-12-10: claimed by Peter Neumark._

_2026-12-11: The owner supplied `logo.jpeg` in the upstream checkout. Cropped only the dark-mode emblem (420×420 source region at x=800, y=190), not the light/dark comparison labels, into package-owned 16/32-pixel PNG favicons and a 180-pixel touch icon. The source JPEG was unchanged. Browser tests fetch the icons; package/build tests check exact PNG sizes and immutable release staging includes them. Both 16- and 32-pixel marks were visually inspected against the dark background. Upstream npm test/build/check and browser fixtures pass._

_2026-12-11: done._
