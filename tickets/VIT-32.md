---
id: VIT-32
title: VIT-32 — Plan bounded directory uploads with deterministic metadata
status: available
depends_on: []
---

**Depends on:** none.

### Why

The current metadata/upload commands handle one file; a directory can hide secrets, symlinks, unsupported files and colliding converted names.

### What to build

Add a package-owned batch planner for file/list/directory sources. Traverse bounded trees without following symlinks or sidecars, suggest policy-approved destinations from full paths, record source hash/size/mtime and allowlisted EXIF provenance without inventing event dates, preflight exact and case-folded collisions, and produce a reviewable no-write plan and per-file receipt contract per specs/agent-skills.md.

### Exit criteria

- [ ] Synthetic nested-directory tests report every eligible, excluded and unsupported file deterministically without reading hidden credentials or following symlinks.
- [ ] Tests cover Unicode, literal percent, full-path routing ambiguity, converted-name collisions, remote conflicts and changed source hashes before apply.
- [ ] No EXIF or filesystem timestamp silently becomes eventDate; operator-only or sensitive EXIF fields do not enter public metadata.

## Status

_filed 2026-12-11._
