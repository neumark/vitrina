---
id: VIT-27
title: VIT-27 — Keep operator settings out of portable and browser config
status: done
depends_on: [VIT-9, VIT-23]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-9, VIT-23.

### Why

A mount path or harness command in tracked config can break clean installs, and a legacy builder can leak operator settings into dist/config.json.

### What to build

Support an ignored local operator override or explicit operator-only flags for machine-specific transport settings. Strip operator settings from every build path and browser-facing artifact, including the migrated family instance. Preserve portable instance config and validate precedence.

### Exit criteria

- [x] a clean instance builds without /Volumes paths or an operator override
- [x] tests inspect all browser artifacts and reject operator command, mount path and credential material

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream commit 88e9a2b supports an ignored `.vitrina/operator.json` or explicit `--operator-config` for storage/harness settings, while rejecting organization-policy overrides and symlinks. The build never reads that override and strips all operator settings. A clean instance without the mount or override installed, built and checked; synthetic package tests scan all textual browser artifacts for a fake mount path, harness command and credential marker. Family check now verifies the ignored override and browser assets. Upstream npm test/build/check and family npm test/build/check pass. No Storage Box write or npm publish occurred._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
