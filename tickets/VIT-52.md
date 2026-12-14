---
id: VIT-52
title: VIT-52 — Discover and claim ready incoming batches for cron
status: in-progress
depends_on: [VIT-49]
parent: VIT-46
assignee: Peter Neumark
---

**Depends on:** VIT-49.

### Why

Periodic processing must survive concurrent runs, partial uploads and changing inputs.

### What to build

Provide a one-pass operator command with bounded root and nested discovery independent of SQLite, exclusive locking, protected ledger, snapshot validation and safe status reporting. Document cron invocation and retention controls. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [ ] Two concurrent runs claim each ready batch once, skip abandoned staging and find queues in unindexed collections.
- [ ] Tests reject altered digests, extra files, symlinks, oversized input and forged status; restart resumes verified work without trusting remote claims.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._
