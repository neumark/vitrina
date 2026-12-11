---
id: VIT-37
title: VIT-37 — Ship upload-with-transcript skill and full-text release flow
status: available
depends_on: [VIT-36]
---

**Depends on:** VIT-36.

### Why

A transcript-bearing upload must reuse the safe batch workflow, retain corrected timecodes in OKF and publish only a matching SQLite release.

### What to build

Package upload-with-transcript as a video-only skill invoking the shared upload-file coordinator with local Whisper preprocessing, review and correction. Stage labeled transcript Markdown under Git-owned concepts and verify the submitted full-text corpus and release hash before activation; never include transcript terms in type-ahead. Follow specs/agent-skills.md.

### Exit criteria

- [ ] A clean instance invokes the installed skill on a single video, video list and directory; non-video and missing-audio entries are reported before writes.
- [ ] Synthetic end-to-end fixtures show a corrected timed phrase in OKF and submitted SQLite search, absent from compact suggestions.
- [ ] Partial transcript/media/OKF/deploy failure leaves the prior active release and reviewed text intact, with exact retry state and no cloud request.

## Status

_filed 2026-12-11._
