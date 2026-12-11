---
id: VIT-15
title: VIT-15 — Finalize instance organization and metadata policy
status: done
depends_on: [VIT-9, VIT-13]
assignee: Peter Neumark
updated: 2026-12-10
---

**Depends on:** VIT-9, VIT-13.

### Why

Directory choices, date aliases and searchable custom fields need an owner-reviewed policy rather than implicit agent guesses.

### What to build

Record the owner's taxonomy, folder creation rules, createdAt/date migration, custom schema mappings and transcript visibility/search policy in instance docs/config; enforce machine-checkable safety rules without moving media.

### Exit criteria

- [x] tests reject paths outside approved rules while allowing existing paths unchanged
- [x] example custom metadata validates and configured fields drive display and suggestions

## Status

_filed 2026-12-10._

_2026-12-10: Owner accepted collection/subject-first organization, optional evidence-backed event dates, and type/year as virtual browse views. Existing media may be reorganized through a reviewed move plan (VIT-19); final top-level labels and date-field semantics remain to be decided._

_2026-12-10: Claimed by Peter Neumark. Approved roots `family-history/` and `family-activities/` with a three-directory limit are enforced for new package uploads, while existing media paths remain unchanged in catalog discovery. Instance `family-metadata.schema.json` defines optional eventDate, digitizedAt, people/event/language fields; `display.browseDate` indexes only evidenced eventDate. Upstream commit c7d6c12 copies the schema into the build and strips operator policy from browser config. A clean fixture and current checkout passed npm test/build/check. No Storage Box paths were moved or published._

_2026-12-10: claimed by Peter Neumark._

_2026-12-10: done._
