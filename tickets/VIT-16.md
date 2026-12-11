---
id: VIT-16
title: VIT-16 — Make Vitrina host-neutral at runtime
status: done
depends_on: [VIT-8]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8.

### Why

The same installation is reachable through more than one hostname, while site.url and libraryUrl currently hard-code one origin.

### What to build

In upstream and instance config, use window.location for browser origin and relative same-origin source/media links; keep an explicit external URL escape hatch and a separate offline fetch base. Migrate family config without assuming one hostname.

### Exit criteria

- [x] browser tests on two aliases produce links and fetches on the active alias
- [x] offline bake and subpath tests preserve intended external URLs and encoded paths

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream commit a788aeb adds path-based browser config, explicit --base-url for offline source fetching, portable baked description links and tests for aliases, subpaths, percent encoding and external URLs. Upstream npm test/build/check and Playwright alias smoke checks pass. Family config still has absolute secondary subaccount URLs because its legacy upload script requires them; change that after VIT-14, and verify on the real host before closing this ticket._

_2026-12-10: Family upload migrated in VIT-14. Replaced the working config's static secondary subaccount `site.url`/`libraryUrl` with `site.basePath: /vitrina/` and `libraryUrl: /`, preserving the user's other config edits. The installed package built and indexed five media into host-neutral local artifacts; `dist/config.json` points to `/vitrina/data/current.json`. Family npm test/build/check and upstream two-alias Playwright tests pass. Offline doctor now requires explicit `--base-url`; authenticated real-host verification still returns HTTP 401 and belongs to VIT-20. No site was deployed._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
