---
id: VIT-23
title: VIT-23 — Add safe upload and OKF staging commands
status: done
depends_on: [VIT-8, VIT-10, VIT-22]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8, VIT-10, VIT-22.

### Why

The family-specific add-file script hard-codes an SSH destination and publishes remote OKF before it is tracked in Git.

### What to build

Move reusable upload planning, destination validation, checksum transfer and local-first concept/index staging to upstream vitrina CLI. Use instance-configured transport and organization policy, preserve existing notes, detect drift, expose dry-run/apply and recover partial transfers. Keep instance media outside Git.

### Exit criteria

- [x] synthetic transport tests verify no overwrite, temp transfer, exact paths, staged Markdown and idempotent retry
- [x] npm test passes upstream and instance-specific scripts can delegate to the CLI

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream commit 858c985 adds `vitrina upload` dry-run/apply, local and rsync media transports, local-first concept/index staging, supplied transcript preservation, conflict checks and synthetic tests. npm test/build/check pass upstream. The family instance still has its older scripts and has not installed this unpublished upstream branch; rsync against a real Storage Box, drift-safe Markdown publication, and instance delegation remain unverified. No family media or site was uploaded._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: VIT-14 now delegates the family wrapper to installed `@neumark/vitrina/metadata` and `/upload` and stages local Git-owned OKF. VIT-11 publishes tracked Markdown with remote drift checks. Synthetic package/family tests verify temporary no-overwrite transfer, exact paths, transcript retention, repeat runs and partial failures. Upstream npm test/build/check and family npm test/build/check pass. Real SSH upload behavior remains VIT-29; no family media was uploaded merely to close this ticket._

_2026-12-10: done._
