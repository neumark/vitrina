---
id: VIT-22
title: VIT-22 — Add configurable metadata generation to Vitrina CLI
status: done
depends_on: [VIT-8]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8.

### Why

Family uploads need validated metadata without hard-coding Codex or inventing facts from videos.

### What to build

Add vitrina metadata with deterministic image/video defaults and a configurable argv-based agent harness (OpenCode by default) for text documents, PDFs and explicitly enabled video transcript processing. Bound time/output, preserve supplied transcript, validate output as data, and provide reviewable JSON before upload.

### Exit criteria

- [x] synthetic tests cover deterministic metadata, mocked harness output, malformed output, timeouts, injection text and absent transcript
- [x] CLI help documents privacy, review and opt-in transcript processing

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream commit 0868ab5 adds `vitrina metadata`, configurable argv/JSON harness, OpenCode V2 plan-agent default, deterministic image/video proposals and supplied transcript analysis. Synthetic tests, npm test/build/check pass. A live OpenCode provider invocation and real PDF/video analysis were not run; they remain integration verification, and `--transcript` accepts a supplied text file rather than generating one._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
