---
id: VIT-28
title: VIT-28 — Make app shell release and rollback safe
status: done
depends_on: [VIT-25, VIT-16]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-25, VIT-16.

### Why

Switching only the catalog pointer cannot keep index.html/app.js compatible with a changed data schema during partial deployment.

### What to build

Extend packaged deploy to version or stage the app shell, check old/new shell and data compatibility, switch the entry point last, retain prior assets, and provide tested rollback. Keep same-origin links host-neutral under both aliases and do not touch media.

### Exit criteria

- [x] synthetic failure tests at every app-shell and data stage keep the prior working entry point
- [x] browser fixture verifies old/new compatibility and a rollback under two hostnames

## Status

_filed 2026-12-10._

_2026-12-11: Claimed by Peter Neumark. Upstream deploy keeps versioned app assets pinned to immutable data, switches the host-neutral entry page last and reports previousAppId. Added a verified `vitrina rollback --app-id` dry-run/apply operation; corrupted retained assets block a switch, and an interrupted rollback restores the active entry. Synthetic tests inject a failure at every one of 18 immutable staging positions and preserve the prior entry/media. A local Playwright fixture activated two releases, checked old/new data under 127.0.0.1 and localhost, preserved a deep link, and rolled back under both aliases. Upstream npm test/build/check and combined browser suite pass. This was local synthetic storage only; HTTPS family deployment and playback remain unverified._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._

_2026-12-11: Family instance pinned upstream commit 4d9d50c. A clean fixture installed the Git dependency; family npm test/build/check passed. A real-SSH `deploy --activate` **dry-run** verified 20 immutable paths, zero OKF changes and the intended `/vitrina/index.html` entry point. No live family release was activated._
