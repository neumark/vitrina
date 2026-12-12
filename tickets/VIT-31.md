---
id: VIT-31
title: VIT-31 — Install versioned agent skills without overwriting instance edits
status: done
depends_on: []
assignee: Peter Neumark
updated: 2026-12-12
---

**Depends on:** none.

### Why

The CLI needs to place portable skills in an instance, and upgrades must preserve Git-owned customizations.

### What to build

Add vitrina install-skills with package-owned upload-file, upload-with-transcript and find-file templates under .agents/skills; track template digests and CLI compatibility in a Git-visible manifest, preflight conflicts/symlinks, journal partial writes, retain obsolete files and keep skills out of every deploy allowlist. Follow specs/agent-skills.md.

### Exit criteria

- [x] A clean packed CLI installs all three path-derived skill IDs; a second run makes no changes.
- [x] Tests inject edited files, symlinks, an interrupted multi-file upgrade and a newer template; no user edit is overwritten and the manifest is written last.
- [x] Installed skills and manifest are Git-visible while packaged and family deploy dry-runs list no skill paths or update candidates.

## Status

_filed 2026-12-11._

_2026-12-12: claimed by Peter Neumark._

_2026-12-12: done._
