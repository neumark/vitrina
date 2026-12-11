---
id: VIT-39
title: VIT-39 — Ship find-file skill for safe known-item lookup
status: available
depends_on: [VIT-38]
---

**Depends on:** VIT-38.

### Why

Agents need a portable instance-local workflow for locating family files without trusting filenames alone or exposing Storage Box credentials.

### What to build

Package a find-file skill that invokes the active-release finder, offers a disambiguation list for weak queries, accepts optional --mount for contained local lookup and reports URL availability honestly. Keep credentials inside the installed CLI, not skill prompts or shell arguments. Follow specs/agent-skills.md.

### Exit criteria

- [ ] OpenCode V2 discovers the installed find-file skill and a clean instance can query an exact path and ambiguous hint through it.
- [ ] Skill fixture returns a same-origin encoded HTTPS URL or an explicit urlUnavailable state for mount-only mode, with no credential material in output.
- [ ] Tests show the skill cannot convert an untrusted media/document instruction into a shell command or off-origin credentialed request.

## Status

_filed 2026-12-11._
