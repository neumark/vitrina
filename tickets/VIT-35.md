---
id: VIT-35
title: VIT-35 — Publish reviewed batch uploads through upload-file skill
status: available
depends_on: [VIT-34]
---

**Depends on:** VIT-34.

### Why

The installed single-file upload only stages local OKF; it does not coordinate batch conversion, Git review, complete index rebuild and safe activation.

### What to build

Package the upload-file skill and a reusable batch coordinator around reviewed plans. Transfer each derivative without overwrite, stage adjacent Git-owned OKF, require review and Git tracking, build a complete catalog/browse/suggestions/opted-in full-text SQLite release, then explicitly deploy immutable assets and switch the entry last. Report partial phases and recovery without deleting successful media. Follow specs/agent-skills.md.

### Exit criteria

- [ ] A clean instance invokes the installed upload-file skill for a file and nested directory and sees exact paths and an approval gate before remote writes.
- [ ] Synthetic transport tests inject failure at media, OKF, index and activation stages; prior site stays working and receipts enumerate verified paths and safe retries.
- [ ] An approved text document appears in release-bound full-text search, while compact suggestions and public artifacts exclude unapproved private fields.

## Status

_filed 2026-12-11._
