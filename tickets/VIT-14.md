---
id: VIT-14
title: VIT-14 — Make uploads local-first with optional transcripts
status: done
depends_on: [VIT-10, VIT-11]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-10, VIT-11.

### Why

The existing upload script and skill stage only ignored files and write remote OKF directly; neither accepts or creates transcripts.

### What to build

Update family upload script and add-files skill to stage and validate Git-tracked sidecar/index changes, safely publish with drift checks, preserve supplied transcript text and report partial media/metadata outcomes. Never invent or externally transcribe without authorization.


### Exit criteria

- [x] tests cover supplied transcript preservation, idempotent retry, conflicting remote edits and partial publish
- [x] documentation distinguishes supplied transcript from authorized transcription

## Status

_filed 2026-12-10._

_2026-12-10: Owner confirmed family transcripts may remain in the private instance repository's Git history. External transcription and public transcript search are not authorized by that decision._

_2026-12-10: Owner subsequently opted into transcript full-text search for hosted family viewers, excluding transcript terms from type-ahead. External transcription remains unauthorized; VIT-21 tracks search implementation._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: Family `scripts/add-file.sh` now delegates metadata/upload to the installed package and stages concepts/indexes under tracked `library/` rather than writing remote-first. Upstream commit 79fa3fe adds `--no-agent` for supplied transcript plus explicit facts, avoiding the unavailable provider. The add-files skill and README now require review, Git staging and drift-checked OKF publication as separate steps. Synthetic tests cover transcript preservation, no remote metadata before publication, idempotent retry, batch conflict, remote drift and a partial publisher retry. Upstream npm test (42)/build/check and family npm test (18)/build/check pass; a prepare-only synthetic video used no SSH or model provider. No family media or OKF was uploaded. Live transport verification remains VIT-29._

_2026-12-10: done._
