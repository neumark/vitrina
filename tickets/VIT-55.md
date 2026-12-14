---
id: VIT-55
title: VIT-55 — Verify the incoming workflow in Chromium and on WebDAV
status: in-progress
depends_on: [VIT-50, VIT-51, VIT-54]
parent: VIT-46
assignee: Peter Neumark
---

**Depends on:** VIT-50, VIT-51, VIT-54.

### Why

The initial browser PUT experiment did not exercise directory writes or the processing lifecycle.

### What to build

Add deterministic end-to-end coverage and an opt-in disposable live capability check extending scripts/browser-upload-poc.mjs. Document migration, trusted-writer limits, activation prerequisites, recovery and rollout gates. Follow specs/incoming.md and the corresponding cases in specs/incoming-review.md.

### Exit criteria

- [ ] A browser run submits root files and a nested directory, reloads pending state, processes, activates and finds the new content only through SQLite.
- [ ] Record live MKCOL, conditional PUT, no-clobber MOVE, duplicate protection, listing, safe serving and verified cleanup outcomes; keep unsupported installations disabled.
- [ ] npm test, npm run build, npm run check and npm run test:browser pass.

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._
