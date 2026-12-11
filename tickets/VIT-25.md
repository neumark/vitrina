---
id: VIT-25
title: VIT-25 — Deploy Vitrina releases from the installed CLI
status: done
depends_on: [VIT-8, VIT-9, VIT-11, VIT-24]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8, VIT-9, VIT-11, VIT-24.

### Why

The existing family deploy.sh is a stale BJJ script and cannot safely publish app, index and Git-owned OKF together.

### What to build

Add vitrina deploy with an exact asset/Markdown allowlist, dry-run, drift checks, staged immutable release upload and final pointer switch. Support a configured SSH/rsync transport without requiring an SMB mount, preserve the prior release and media, and verify post-deploy state.

### Exit criteria

- [x] synthetic failure tests preserve old pointer and media with no --delete or secrets
- [x] CLI dry-run lists exact destinations and a clean instance invokes the packaged command

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream CLI now has a dry-run/default `vitrina deploy` that verifies catalog/suggestions/browse/SQLite hashes and an explicit `--apply` that stages only allowlisted immutable app/data assets. Synthetic tests cover conflict, partial retry and preservation of the prior pointer and contributor media. A read-only SSH dry-run for the family instance listed 19 destinations under `/vitrina/releases/` and `/vitrina/data/releases/`; no remote writes occurred. Live pointer/app-shell activation and rollback remain VIT-28, so this ticket stays in progress despite passing the synthetic safety criterion._

_2026-12-10: Family instance pins upstream commit cbfd322. Both its installed CLI and a separate clean fixture ran `vitrina deploy --app-path /vitrina/` as read-only dry-runs, listing the exact 19 immutable data/app paths. npm test/build/check pass in both repositories. No live pointer was changed; activation and rollback are still unimplemented._

_2026-12-10: claimed by Peter Neumark._

_2026-12-11: Completed the packaged CLI release boundary at upstream commit 33b1724. `deploy --apply` stages and verifies immutable data/app assets; `--apply --activate` additionally checks/publishes tracked OKF leaf-first, pins each app shell to its own immutable data pointer and switches the host-neutral `/vitrina/index.html` entry last. Synthetic tests cover conflicting assets, partial failures, old-pointer/media preservation and entry restoration after an injected switch failure. The family instance pins this commit, and a real-SSH **read-only** `deploy --activate` preview listed 20 immutable paths, zero OKF changes and the final entry point. npm test/build/check pass upstream and in the family instance. No live family site activation occurred; VIT-28 remains the browser-level compatibility/rollback gate._

_2026-12-10: done._
