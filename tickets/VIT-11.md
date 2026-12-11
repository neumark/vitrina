---
id: VIT-11
title: VIT-11 — Publish tracked OKF and app assets safely
status: done
depends_on: [VIT-10, VIT-9]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-10, VIT-9.

### Why

The existing deploy script is a stale BJJ command and blindly copying Markdown risks overwrites.

### What to build

Add an explicit, dry-runnable instance publisher for tracked library Markdown and approved app assets using the existing SSH/rsync transport. Check remote drift, publish notes leaf-first, verify results and report partial failures; never delete media or sync secrets.

### Exit criteria

- [x] synthetic transport tests demonstrate exact path mapping, ordering, drift refusal and no deletion
- [x] npm test and npm run check pass

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Added a dry-run, drift-checked publisher for tracked `library/` Markdown using the configured family SSH alias. Synthetic tests cover exact mapping, concept/leaf/root order, remote drift, idempotent retry and partial failure baselines; npm test/build/check pass. App asset release publication and real Storage Box write verification remain VIT-25/VIT-29 work. No remote writes were made, so this ticket remains in progress._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: Completed the instance publisher boundary. Tracked OKF is drift-checked and verified leaf-first; app assets are allowlisted and staged under an immutable content-hash path with index.html last, without activating the live app or deleting media. Synthetic tests cover exact paths, conflict/partial retry, previous-release preservation and operator-config exclusion. Read-only dry-runs over the real SSH alias succeeded: no OKF changes and 12 app assets planned under `/vitrina/releases/<staged-app-id>/`. npm test (18), build and check pass. No remote writes; catalog/index activation and rollback remain VIT-25/VIT-28._

_2026-12-10: done._
