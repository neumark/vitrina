---
id: VIT-24
title: VIT-24 — Generate published catalog and search indexes
status: done
depends_on: [VIT-8, VIT-13, VIT-18, VIT-21]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-8, VIT-13, VIT-18, VIT-21.

### Why

The family chose publish-after-uploads inventory and needs browse, type-ahead and transcript search without a required local mount.

### What to build

Add vitrina index: inventory a complete remote library through configured transport, compose tracked OKF and descriptions, generate a versioned catalog, folder tree, compact suggestions and opted-in full-text transcript artifact with matching release identity. Reject missing inventory and measure artifact size.

### Exit criteria

- [x] synthetic tests cover complete/partial inventories, absent media, exact path identity and matching release hashes
- [x] a clean instance can build indexes without /Volumes/<local-storage-mount>

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream commit f298d31 adds `vitrina index`: strict SSH/rsync or local physical inventory joined with tracked OKF, local catalog/browse/suggestions/optional SQLite artifacts sharing a catalog hash, and a local pointer written last. Synthetic tests cover bare and stale OKF paths, Unicode/literal percent identity, missing child indexes, symlinks, partial listings and pointer preservation. Installed CLI built a local family release from five SSH-inventoried media paths without an SMB mount; a separate clean instance fixture also installed from the pinned Git commit and built the indexes. npm test/build/check pass upstream and family; Playwright SQLite/browser tests pass upstream. No family release was uploaded or activated. `vitrina deploy` remains VIT-25._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
