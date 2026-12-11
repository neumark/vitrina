---
id: VIT-26
title: VIT-26 — Constrain and verify metadata harness execution
status: done
depends_on: [VIT-22]
assignee: Peter Neumark
updated: 2026-12-11
---

**Depends on:** VIT-22.

### Why

A prompt and OpenCode plan mode do not prevent an agent from reading secrets, using tools, or mishandling a private attachment.

### What to build

Enforce an isolated, read-only harness profile or sandbox with explicit restrictions on writes, shell, network and secret-file access. Verify OpenCode V2 attachment support and JSON events with synthetic text/PDF fixtures; fail clearly for unsupported formats. Keep model output as validated data and never log private contents or credentials.

### Exit criteria

- [x] tests deny writes, shell and secret-file access despite malicious document instructions
- [x] an integration test exercises actual OpenCode V2 text/PDF attachment and output parsing or reports a documented unsupported format
- [x] npm test and npm run check pass upstream

## Status

_filed 2026-12-10._

_2026-12-10: Claimed by Peter Neumark. Upstream metadata harness now creates an isolated temporary OpenCode V2 primary agent with wildcard tool permission denial and a project tool-use deny policy; it strips Storage Box credential environment fields and redacts provider-auth response details. Synthetic tests validate the profile and safe failure. An actual `opencode run --standalone --file` attempt with a synthetic text fixture returned provider-auth HTTP 403 (subscription ended) before model output; PDF attachment behavior and real tool-denial behavior remain unverified. No private family document was sent. Upstream npm test/check pass, but this ticket cannot close until working provider integration and permission tests pass._

_2026-12-10: Family instance dependency updated to upstream commit 5c12f5d containing the restricted metadata profile. Fresh isolated npm install and family npm test/build/check pass. Live provider integration remains blocked._

_2026-12-10: claimed by Peter Neumark._

_2026-12-11: Confirmed `openai/gpt-6.1-sol` in V2's model list and an already-working OpenAI connection using synthetic prompts. Found a real isolation bug: Node `spawn({cwd})` preserved the caller's `PWD`, so OpenCode selected the wrong Location and ignored the temporary profile. Fixed `PWD` in the child environment and pinned the default metadata harness model to GPT-6.1 Sol. `scripts/verify-opencode-harness.mjs --live-synthetic` then successfully parsed JSON metadata from real text and PDF attachments; the malicious synthetic text requested a write, shell call and read of a canary. A direct no-tools probe produced zero tool-use events, no marker file and no canary in output. Unsupported binary formats now fail before OpenCode is invoked. npm test/build/check pass upstream. This is profile-level containment, not a sandbox for global plugins or a guarantee about provider-side handling; no family data or credentials were used._

_2026-12-11: done._
