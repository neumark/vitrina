---
id: VIT-8
title: VIT-8 — Package reusable Vitrina upstream
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** none.

### Why

The family instance duplicates all application source and cannot depend on a released Vitrina.

### What to build

In the vitrina upstream repository, expose installable CLI, build, schemas and browser entry points from a pinned Git/package dependency, resolving resources independent of cwd. Validate clean package installation and preserve MIT attribution.

### Exit criteria

- [x] a clean fixture installs the package from an immutable ref without a sibling checkout and builds an instance
- [x] npm test, npm run build and npm run check pass upstream

## Status

_filed 2026-12-10._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: Upstream branch feat/installable-vitrina-cli commit 4801d4b exposes package bin/exports/assets and `vitrina build`. A separate temporary fixture installed `git+file://<local-upstream-checkout>#4801d4b` and built without a sibling checkout; npm test/build/check passed upstream. The commit is local and not published to a remote; users elsewhere cannot install it until reviewed and pushed._

_2026-12-10: done._
