---
id: VIT-53
title: VIT-53 — Prepare incoming media and reviewed OKF sidecars
status: in-progress
depends_on: [VIT-52, VIT-32, VIT-33, VIT-36]
parent: VIT-46
assignee: Peter Neumark
---

**Depends on:** VIT-52, VIT-32, VIT-33, VIT-36.

### Why

Raw submissions may need conversion, timed transcripts and metadata before publication.

### What to build

Connect the cron command to shared batch, conversion and local transcription adapters. Preserve relative paths, preflight output collisions, stage sidecars and ancestor indexes in isolation and persist approvals. Bound parser resources. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [ ] Synthetic nested HEIC, MOV and pass-through inputs produce expected destinations and OKF without altering originals or handwritten text.
- [ ] Tests pause on unavailable tools, conflicting converted paths or pending transcript review and resume without duplicate work or cloud fallback.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._
