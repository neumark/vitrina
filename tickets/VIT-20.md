---
id: VIT-20
title: VIT-20 — Restore Apache discovery without root app page
status: done
depends_on: [VIT-16]
assignee: Peter Neumark
updated: 2026-12-11
---

**Depends on:** VIT-16.

### Why

The deployed Storage Box contains index.html at the library root while configured Apache inventory expects a directory listing, and the live doctor currently returns HTTP 401.

### What to build

Verify authenticated listing on each intended hostname, move app assets to a dedicated /vitrina/ path or choose another complete inventory source, update host-neutral config and deployment accordingly, then verify both app and media. Do not remove root app assets until a working replacement exists.

### Exit criteria

- [x] read-only diagnostics prove complete inventory on the deployed origin
- [x] browser checks load the app and an exact media path under each intended hostname

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. The instance now has host-neutral config and a complete SSH-backed physical inventory; read-only `vitrina index --dry-run` found all five media paths without relying on Apache. Live `doctor --base-url` returned HTTP 404 on primary subaccount because `/vitrina/config.json` is not deployed there, and HTTP 401 on secondary subaccount. No root app assets were removed or replaced. Browser playback and both-host verification remain blocked until a safe app/data release is activated and access is corrected._

_2026-12-10: claimed by Peter Neumark._

_2026-12-11: The owner chose installation at the **primary subaccount root**, not `/vitrina/`, and approved the explicit `/index.html` entry URL after an isolated `.htaccess` probe showed bare `/` always serves the Storage Box listing. The secondary subaccount is not an intended deployment hostname and remains HTTP 401. Root `/index.html` now redirects to immutable app release `<previous-app-id>`, pinned to data release `<previous-data-id>`. The complete physical SSH inventory excludes `/data/`, `/releases/` and earlier `/vitrina/` staging; deployed catalog and authenticated `doctor --base-url` both report all five media files. System Chrome on the primary subaccount loaded the app, an exact H.264 file, metadata and five-second seeking with no autoplay or page errors. A deep link survived the entry redirect; HTTP range returned 206. The previous root index was backed up and verified under ignored `.vitrina/rollback-root-<run-id>/`; no media or prior staging was deleted during this deployment. The original request to move app assets under `/vitrina/` was superseded by the owner's root preference; physical SSH inventory rather than Apache is the authoritative publication source._

_2026-12-11: done._
