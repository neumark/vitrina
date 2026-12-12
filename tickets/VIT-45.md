---
id: VIT-45
title: VIT-45 — Connect the immediately.run Vitrina wizard to the local service
status: available
depends_on: [VIT-43, VIT-44]
---

**Depends on:** VIT-43, VIT-44.

### Why

The installation UI needs intentionally scoped local filesystem and deploy operations through immediately.run.

### What to build

Ship a dedicated admin bundle in this repository and integrate the platform host entitlement, mediator route and versioned Node service for install and admin. See specs/installation-and-viewer.md and its browser PoC.

### Exit criteria

- [ ] The real pinned app and normal Chrome permission flow connect in install and admin modes.
- [ ] Another mount, a stale plan and a refused browser permission cannot use privileged operations.
- [ ] New and adopted synthetic instances complete the appropriate wizard paths.

## Status

_filed 2026-12-12._
