---
id: VIT-65
title: VIT-65 — Generate small preview images when files are processed
status: available
depends_on: []
parent: VIT-57
---

**Depends on:** none.

### Why

Lists use drawn objects because loading full-size photos and videos for thumbnails would be slow and costly.

### What to build

Decide where previews are generated and stored, specify it, then produce bounded photo and video previews without changing the originals and use them in lists. Files without a preview keep the drawn object.

### Exit criteria

- [ ] a reviewed specs/ amendment covers storage paths, limits, privacy and rollback
- [ ] a test: a list view requests previews and never originals

## Status

_filed 2026-12-14._
