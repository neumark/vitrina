---
id: VIT-36
title: VIT-36 — Generate reviewed transcripts with local Whisper
status: available
depends_on: [VIT-32]
---

**Depends on:** VIT-32.

### Why

The current --transcript option accepts a supplied file and cannot transcribe videos; an automatic cloud fallback would expose private family media.

### What to build

Add an explicit local whisper.cpp runner for video batches: verify local binary and multilingual model checksum/version, extract bounded 16 kHz mono PCM with ffmpeg, retain timed segments and language/provenance, and require human review before a transcript can enter Git or the hosted full-text index. No hosted API or silent model download. Follow specs/agent-skills.md.

### Exit criteria

- [ ] Injected-runner tests cover video lists/directories, no audio, timeouts, missing model, interruption and source changes without publishing invented text.
- [ ] One opt-in synthetic real-model fixture yields reviewed segment timecodes; corrected transcript text survives retries without duplicate or overwritten sections.
- [ ] Tests show no network fallback, no model/audio in npm or Git, and no transcript term in compact suggestions.

## Status

_filed 2026-12-11._
