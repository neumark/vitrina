---
id: VIT-38
title: VIT-38 — Find canonical media in the active authenticated release
status: available
depends_on: []
---

**Depends on:** none.

### Why

Host-neutral config has no HTTPS origin, and a stale local index or unsafe redirect could return wrong URLs or leak Basic credentials.

### What to build

Add a read-only find command that resolves a configured operator-only HTTPS base origin or explicit --base-url, parses the active known bootstrap and pinned catalog, validates release hashes, ranks canonical filename/path/tag/summary matches and optional submitted full-text hits, and returns bounded authenticated-safe URLs. Support a contained read-only --mount fallback without inventing a URL. Never read or print .env directly; use the data-only credential reader. Follow specs/agent-skills.md.

### Exit criteria

- [ ] Tests cover exact and ambiguous Unicode/percent paths, stale local catalog, invalid active entry, mismatched SQLite hash and bounded results.
- [ ] 401/404, cross-origin redirects, embedded URL credentials, loopback SSRF and mount symlinks fail without leaking credentials or reading outside the root.
- [ ] An authorized live read-only check on the primary Storage Box origin finds an exact file URL without a required SMB mount.

## Status

_filed 2026-12-11._
