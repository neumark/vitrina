---
id: VIT-42
title: VIT-42 — Prepare a verified viewer archive for Storage Box deployment
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-12
---

**Depends on:** none.

### Why

Instances need reproducible frontend assets without a local compile or a runtime dependency on GitHub.

### What to build

Support a pinned GitHub viewer release, checksum and version validation, bounded safe extraction, exact deployment allowlist and legacy rollback. See specs/installation-and-viewer.md.

### Exit criteria

- [x] Synthetic archive deploy and rollback work with the packed CLI without a build; invalid bytes, incompatible formats and unexpected entries are refused.
- [x] HTTPS viewer loads worker and WASM from the same origin.

## Status

_filed 2026-12-12._

_2026-12-12: claimed by Peter Neumark._

_2026-12-12: done._
