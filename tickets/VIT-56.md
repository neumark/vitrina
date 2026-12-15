---
id: VIT-56
title: VIT-56 — Detect non-WebDAV viewer aliases before offering uploads
status: available
depends_on: []
---

**Depends on:** none.

### Why

The same viewer release can be accessed through multiple Storage Box subaccounts. A browsing-only alias currently accepts a file selection and reports a misleading MKCOL 405 on submission.

### What to build

Check the current collection origin with a read-only OPTIONS request before prompting for files. Explain when WebDAV is unavailable and suggest using a writable login. Distinguish an existing incoming directory from a disabled method; keep UUID creation exclusive and preserve selections for retry. Do not infer or redirect to other account hostnames.

### Exit criteria

- [ ] A browser test with GET, HEAD, POST and OPTIONS only and no DAV header explains unavailable uploads without sending MKCOL or file data.
- [ ] A WebDAV collection advertising DAV and MOVE but omitting MKCOL and PUT on the directory still accepts uploads, including when incoming already exists.
- [ ] A 405 on an absent queue or new batch cannot trigger any payload writes and reports an actionable error.

## Status

_filed 2026-12-14._
