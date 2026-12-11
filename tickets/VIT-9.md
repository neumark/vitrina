---
id: VIT-9
title: VIT-9 — Replace instance source copy with pinned dependency
status: done
depends_on: [VIT-8]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8.

### Why

Keeping a fork in the family repository defeats upstream updates and confuses ownership.

### What to build

Pin the installable vitrina package in the instance lockfile; delegate build/check/CLI to it, remove only demonstrably duplicated source and generic assets, retain family config, credentials policy, OKF and upload tools. Do not lose existing family edits.

### Exit criteria

- [x] a clean instance checkout installs and builds without ../vitrina
- [x] npm test, npm run build and npm run check pass

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Replaced the vendored app, schemas, generic tests and build scripts with a Git-pinned @neumark/vitrina dependency. Family upload tools now import documented package exports. A clean exported instance outside both repositories ran npm ci, npm test (11 tests), npm run build and npm run check successfully. Its lockfile was regenerated in isolation after the original checkout's symlinked node_modules polluted the first attempt. The pre-existing secondary subaccount hostname edits in working config.json were not staged; only its schema reference changed._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
