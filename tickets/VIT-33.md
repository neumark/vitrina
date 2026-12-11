---
id: VIT-33
title: VIT-33 — Convert HEIC and MOV to reviewed web media
status: available
depends_on: [VIT-32]
---

**Depends on:** VIT-32.

### Why

The current upload command can publish HEIC/MOV bytes without a browser-compatible derivative or output validation.

### What to build

Add local HEIC-to-JPEG and MOV-to-MP4 adapters with bounded, no-network argv execution, EXIF/privacy handling, no-clobber staging, output probing and a tested H.264 yuv420p/AAC-LC/faststart profile based on the BJJ ffmpeg example. Preserve originals and require approval for lossy HDR, resolution, frame-rate, audio or subtitle changes. Target latest Chrome on macOS, Windows and Linux plus Safari on iOS per specs/agent-skills.md.

### Exit criteria

- [ ] Tiny synthetic HEIC/MOV fixtures verify orientation, color, stream mapping, output checksum, source preservation and failure on collisions or malformed input.
- [ ] Recorded browser-matrix checks demonstrate play and seek on latest Chrome macOS/Windows/Linux and real Safari iOS, including silent/audio, rotation and resolution fixtures; missing targets remain unverified.
- [ ] A converted file on an authenticated test host passes MIME and HTTP range checks, or the workflow refuses a web-ready claim and offers original download.

## Status

_filed 2026-12-11._
