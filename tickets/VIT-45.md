---
id: VIT-45
title: VIT-45 — Connect the immediately.run Vitrina wizard to the local service
status: in-progress
depends_on: [VIT-43, VIT-44]
assignee: Peter Neumark
---

**Depends on:** VIT-43, VIT-44.

### Why

The installation UI needs intentionally scoped local filesystem and deploy operations through immediately.run.

### What to build

Ship a dedicated admin bundle in this repository and integrate the platform host entitlement, mediator route and versioned Node service for install and admin. See specs/installation-and-viewer.md and its browser PoC.

### Exit criteria

- [ ] The real pinned app and normal Chrome permission flow connect in install and admin modes.
- [ ] Another mount, a stale plan and a refused browser permission cannot use privileged operations.
- [x] New and adopted synthetic instances complete the appropriate wizard paths.

## Status

_filed 2026-12-12._

- 2026-12-12: the bundle and loopback service passed Chrome through a fixture host, including read-only adoption of an existing instance. The mediator rehearsal accepted the candidate POST route and refused invalid tokens/unlisted routes/denied browser permission. The production host still needs the app-bound `vitrina:admin` capability and mediator route; the real hosted gate and a foreign-mount denial in the real host remain unverified.

_2026-12-12: claimed by Peter Neumark._

- 2026-12-12: [production host PR](https://github.com/immediately-run/immediately-run-site-main/pull/817), [initial rollout](https://github.com/immediately-run/deploy/actions/runs/48966301639), and [updated rollout](https://github.com/immediately-run/deploy/actions/runs/48967637686). Chrome verified production read-only adoption and Storage Box read access, denial from a different mount, and denial when loopback permission was refused. The revised wizard completed a synthetic installation against the production candidate. Final production smoke tests use `scripts/admin-production-check.mjs`.
