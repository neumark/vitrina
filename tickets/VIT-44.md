---
id: VIT-44
title: VIT-44 — Scaffold and manage an instance from the install CLI
status: done
depends_on: [VIT-31, VIT-42]
assignee: Peter Neumark
updated: 2026-12-12
---

**Depends on:** VIT-31, VIT-42.

### Why

A new install and ongoing administration should be reproducible with a pinned CLI and standard instance repository.

### What to build

Create or explicitly adopt an instance, pin dependencies and viewer, install skills, provision credentials locally and expose shared preflight, prepare, deploy and rollback operations. See specs/installation-and-viewer.md.

### Exit criteria

- [x] The packed CLI initializes a new repo safely, retries safely, installs tracked skills and ignores credentials and generated data.
- [x] Adoption previews do not mutate a fixture; deploy cannot happen without a reviewed plan.

## Status

_filed 2026-12-12._

_2026-12-12: claimed by Peter Neumark._

_2026-12-12: done._
