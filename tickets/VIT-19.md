---
id: VIT-19
title: VIT-19 — Plan and safely move existing family media
status: done
depends_on: [VIT-10, VIT-11, VIT-15]
assignee: Peter Neumark
updated: 2026-12-11
---

**Depends on:** VIT-10, VIT-11, VIT-15.

### Why

The owner approved collection-first organization and reorganization, but physical moves change canonical identity and remote notes already exist.

### What to build

Inventory real Storage Box media and indexes; propose a reviewed old-to-new map under collection roots without inventing dates; build a dry-run, drift-checked move and recovery flow. After review, move bytes with checksum verification, update Git-owned OKF and every configured reference, and verify catalog discovery. Account for root app assets and old URL breakage; never delete unrelated media.

### Exit criteria

- [x] a reviewed move map identifies all existing media, sidecars, links, collisions and ambiguous classifications
- [x] synthetic tests cover dry run, checksum, conflict, partial failure and unchanged unrelated files
- [x] live post-move verification confirms each exact path and corresponding OKF metadata

## Status

_filed 2026-12-10._

_2026-12-10: Read-only inventory found five media files and four sidecars. `docs/existing-media-move-plan.md` proposes destinations but requires owner review; `npm run doctor` returned family-okf HTTP 401. No remote file was moved or published._

_2026-12-10: Owner approved the five destinations in the draft map, retaining filenames and not treating years as verified dates. Execution remains blocked on live access/discovery verification, drift checks and tested move/recovery tooling._

_2026-12-10: Operator's `/Volumes/<local-storage-mount>` mount matches the SSH OKF snapshot and can be used for the one-time move, but is not a required viewer/build path. Owner accepts old direct media URL breakage after known internal references are updated. Publish-after-uploads inventory replaces dependence on browser Apache discovery for this instance._

_2026-12-10: Claimed by Peter Neumark. Added the approved machine-readable five-file map and a read-only planner with streaming SHA-256, destination collision and symlink checks, sidecar drift detection and a guard against unplanned old `/videos/` media. Synthetic tests pass; the real mounted-box plan completed for all five files without writes. `npm run doctor` still returns HTTP 401, and OKF reference rewrites/partial-move recovery are not implemented. No media was moved; exit criteria for execution and live verification remain open._

_2026-12-10: claimed by Peter Neumark._

_2026-12-11: Completed the approved five-file migration. Server-side no-clobber copies and SHA-256 checks placed every media file under its approved collection while retaining the old originals until the new catalog was active. Four tracked concept sidecars were relocated byte-for-byte; the collection index chain and root navigation were rewritten without asserting dates or content. `/videos/` is excluded from new inventory. Immutable app `<collection-app-id>` and data `<collection-data-id>` were deployed with ten drift-checked OKF writes, root entry last. System Chrome opened the new direct release with five new paths and native media metadata; authenticated `doctor` returned five items and no diagnostics. HTTPS returned 206 for each exact new media path; catalog title/tags matched all four moved concepts. After activation, a checksum/drift-checked finalizer deleted only the five old media paths and seven obsolete OKF files, updating the ignored baseline. A fresh remote inventory found five new media paths, no old paths or old OKF, and no unrelated media; old URLs returned 404. Dry-run retry found no remaining deletions. Synthetic stage/finalize/recovery tests cover conflicts, partial failures, idempotency and unrelated-path preservation. The owner separately authorized removal of `.vitrina/rollback-root-<run-id>/`, which was deleted. Retained old app releases require checksum-verified media restoration before rollback because their catalogs use old paths._

_2026-12-11: Post-cleanup system Chrome followed a new full-path deep link and sought to five seconds without errors. A subsequent read-only index dry-run and authenticated doctor each found exactly the five target paths. The old direct URLs returned 404, while all five targets returned 206._

_2026-12-11: done._
