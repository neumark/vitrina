---
id: VIT-66
title: VIT-66 — Upgrade an instance with one command
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-14
---

**Depends on:** none.

### Why

Moving an instance to a new release takes five hand-typed steps that differ between instances that compile the viewer and those that download a pinned archive. Skipping or misordering one leaves a mismatched CLI, viewer and index.

### What to build

Add `vitrina upgrade [--to X.Y.Z] [--dry-run]`. It installs the exact published package, updates the viewer pin when the instance has one, prepares the viewer and index in a new staging directory with the new CLI, and ends with the read-only deployment preview and its review digest. It never uploads or activates. Ship the viewer archive's checksum inside the npm package so the pin does not come from the same place as the archive. A failure restores the previous package files and leaves the prepared release untouched.

### Exit criteria

- [x] a test: a pinned instance upgrades its package, pin and staged release, and storage is unchanged
- [x] a test: an instance without a pin gets a viewer built from the new package
- [x] a test: a failure after installation restores package.json, package-lock.json, viewer-release.json and the staged release
- [x] a test: --dry-run writes nothing, and uncommitted package changes or an older target are refused
- [x] a test: the packaged viewer checksum matches the package version and the README quickstart

## Status

_filed 2026-12-14._

_2026-12-14: claimed by Peter Neumark._

_2026-12-14: Implemented on branch vitrina-upgrade; unit tests, project checks and browser checks pass. Not yet tried against the npm registry or a live Storage Box._
