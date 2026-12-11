---
id: VIT-30
title: VIT-30 — Publish reviewed Vitrina package to npm
status: done
depends_on: [VIT-9, VIT-12, VIT-16, VIT-17, VIT-18, VIT-21, VIT-23, VIT-24, VIT-25, VIT-26, VIT-27, VIT-28, VIT-29]
assignee: Peter Neumark
updated: 2026-12-11
---

**Depends on:** VIT-9, VIT-12, VIT-16, VIT-17, VIT-18, VIT-21, VIT-23, VIT-24, VIT-25, VIT-26, VIT-27, VIT-28, VIT-29.

### Why

The owner wants an instance-installable npm CLI, but unscoped vitrina belongs to another package and npm is not authenticated here.

### What to build

Publish the completed upstream package as public @neumark/vitrina with the vitrina bin after scope access is verified. Choose unused semver, inspect npm pack for private content, install and exercise the actual tarball in a clean fixture, publish with the operator's npm authentication, verify registry metadata and pin the release/integrity in the family instance. Never publish a partial CLI as latest or deploy the family site as part of npm publication.

### Exit criteria

- [x] a clean fixture installs the packed release and exercises documented build, metadata, upload, index and deploy dry-runs
- [x] npm pack contains no credentials, family media, operator paths or staging files
- [x] npm view @neumark/vitrina confirms the intended version and the family lockfile records its integrity

## Status

_filed 2026-12-10._

_2026-12-10: 2026-12-10: Owner chose to wait for the complete CLI before npm publication; do not publish this partial package under latest or next. npm whoami currently returns E401; operator will authenticate when release criteria are met._

_2026-12-10: 2026-12-10: npm whoami now returns neumark, matching the chosen @neumark scope. Package still absent from registry; owner chose to wait for index/deploy and remaining release criteria before publishing._

_2026-12-11: Claimed by Peter Neumark after VIT-17/VIT-26 closed. The 42-file tarball passed a fresh install and build, deterministic metadata, upload and index dry-runs, a local index build and deploy dry-run; a text-file audit found no family paths, credentials, staging or canary data. npm 11's publish warning about the leading `./` bin path was addressed before release. The first publish attempt required browser-based one-time auth; the owner completed publication. Registry `npm view` confirms public `@neumark/vitrina@0.1.0`, executable `vitrina`, and SHA-512 integrity `sha512-4Zg+xFbRMu2ZRXxu/gkXuR7EXTKgr5x0SaHL35EuhsziCwYxoZpshvGDb7SC0IBbs+B/tCqQ0euQsgVOH9eadA==`. A direct registry-tarball install and fresh `npm ci` passed; the family package/lockfile now pin the registry version and matching integrity. No family deployment occurred._

_2026-12-11: claimed by Peter Neumark._

_2026-12-11: done._
