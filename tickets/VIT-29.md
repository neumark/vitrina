---
id: VIT-29
title: VIT-29 — Verify real Storage Box transport and recovery
status: done
depends_on: [VIT-23, VIT-11]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-23, VIT-11.

### Why

Synthetic local upload tests cannot establish rsync/SSH quoting, no-overwrite behavior, SMB hard-link support or recovery after a partial network transfer.

### What to build

Exercise the configured transport against isolated synthetic files over the actual Storage Box protocol when authorized, with dry-run and exact path checks first. Verify checksums, concurrent destination refusal, drift handling and partial recovery without deleting contributor media; document SMB limitations and keep credentials out of logs.

### Exit criteria

- [x] transport integration checks pass for spaces, Unicode and literal percent paths without overwriting existing files
- [x] a forced partial failure reports what reached storage and rerun neither duplicates notes nor overwrites changed remote content
- [x] no family media or unrelated remote path is changed by the tests

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Owner explicitly authorized synthetic writes limited to a unique `/vitrina-test/<uuid>/` directory and targeted cleanup. Two real SSH/rsync runs passed for `synthetic-unicode-name.mp4`: checksum verification, identical retry, conflicting-byte refusal, forced concept-before-index partial publication, retry and drift refusal. Both runs removed only their own test directory; read-only inventories before/after had identical unrelated paths. No family media/app/OKF was touched. SMB hard-link probe under a separate isolated test directory returned ENOTSUP, so the package local transport must fail there and SSH/rsync remains the supported write path. Family npm test/build/check pass; HTTPS host verification remains VIT-20._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
