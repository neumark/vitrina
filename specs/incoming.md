# Revision 7 — committed OKF, SQLite search and incoming uploads

2026-12-14. For new releases this supersedes the [product spec](../SPEC.md)
on source composition, metadata, runtime discovery, search and upload UI, and the
[viewer design](installation-and-viewer.md) on fallback search. Keep its edition,
provenance and rollback contracts. This is a new contributor workflow alongside
the reviewed operator CLI in [agent skills](agent-skills.md).
The [adversarial review](incoming-review.md) supplies the acceptance scenarios.

## 1. One catalog

Physical inventory determines which media exist. Join by exact canonical library
path to OKF Markdown under the instance's Git `library/` at one resolved commit.
Use its indexes, concepts, `<filename.ext>.md` sidecars, sanitized bodies and
transcripts for descriptive metadata. Retain metadata-free files by path. Missing
optional metadata is normal; conflicting ownership, broken required indexes or
incomplete scans block publication. Require committed inputs for every published
index; bind SQLite, released OKF, tree, commit and inventory timestamp together.

Remove Google Sheets and Docs as inventory, enrichment, description and snapshot
inputs, including loaders, parsers, mappings, settings, dependencies used only
for them, examples and wizard/CLI paths. No third-party metadata fetches.
JSON may carry internal inventory, configuration or generated artifacts, not
an alternative authority for descriptions or search. Reject obsolete inputs
before network access or writes; identify the config key and explain migration:
export wanted content to path-matched OKF, review and commit, rebuild, compare
paths and metadata, then activate. Preserve prior immutable releases for rollback.
Ship a working SQLite demo and installer defaults under this contract.

Reserve the exact decoded segment `incoming` at any depth. Preflight existing
trees before migration: report unrecognized contents for explicit operator
resolution, never silently hide, move or ingest them. Exclude queues and
temporary files from every normal inventory transport before descent where
possible, and always before any OKF join, indexing or publication.

## 2. Search and directory views

All library queries, suggestions, search facets, folder filters and transcript
hits come only from the verified release SQLite worker. Keep bounded pages,
object grouping, edition selection and time links. No in-memory filename scan,
JSON search, Apache query or remote metadata fallback. Zero hits is final.
On missing, incompatible or failed SQLite, explain that search is unavailable,
disable search and offer retry. Allow explicitly labelled directory-only
browsing where listings work. In-document viewer controls are separate.

For an unfiltered physical directory (including root), render its SQLite page
without waiting for HTTP discovery. Independently request its immediate Apache
DirList and its `incoming/` listing. No recursive library crawl or per-file
probes. Keep normal media exclusions. Append separate **Not yet indexed** and
**Pending processing** sections; never reorder or replace indexed cards, counts
or pages. New folders are navigable, even if absent from SQLite; unindexed
media have direct file links. A failed or empty listing cannot remove indexed
items. Offer refresh, cancel on navigation, and ignore late responses.
Do not merge these sections into filtered, recursive or search results.

Compare canonical file and folder paths against the **whole** SQLite release
in bounded worker batches, including all edition paths. In degraded mode show
listing-only rows without claiming index membership. Key requests by release,
folder and refresh generation. Validate same-origin immediate children, reject
login HTML, bound time, bytes, concurrency and rows, and label partial results.
A missing queue (404) is normal; permission or discovery failures are not.
List batch IDs and fetch bounded pages of summaries (`ready.json` and optional
`status.json` per batch), never crawl payloads. Expand the logical tree lazily.
Include ready batches from other browsers after reload. Unknown loose files
are flagged as unmanaged pending entries, not assumed ready.

## 3. Upload from a directory

Offer **Add files → Choose files / Choose a folder** on home and physical collection views
when configured. Show the destination before confirmation. Root targets
`/incoming/`; `/Trips/` targets `/Trips/incoming/`. Paths are relative to the
library root, not the deployed app. Never infer destinations from search,
object titles or virtual groups. Support multiple files and preserve the
selected directory name and nested relative file paths. Explain unsupported
directory pickers and empty-directory limitations before submission.

Use the existing same-origin browser login and WebDAV. No credentials in the
bundle or JS, external relay or browser conversion. Preview files, sizes and
skips. Provide keyboard access, progress, cancellation, retry and actionable
permission, space, network and conflict errors. Never overwrite. Validate
paths and configured limits before transferring data.

Each confirmation creates `incoming/<random-batch-id>/` with the payload tree
under `files/`. Append `.bin` to each stored payload name for inert delivery; the manifest retains its original relative path. Create collections with MKCOL. Upload each file to a unique
temporary name with conditional PUT, then MOVE without overwrite. Write a
versioned readiness manifest last with relative names and sizes. The worker
must ignore partial uploads. On success refresh the pending section immediately.
Show the submitted file tree under the parent with a clear pending label;
never offer pending bytes as processed media. Hide queue internals.

### Transfer contract after review

- Opt in only on a verified same-origin writable installation with trusted
  contributors. UI visibility is not an ACL; a shared account may write anywhere
  it has privileges. Require inert download handling for payloads; do not
  enable if active content can run on the viewer origin. Verify MKCOL, conditional
  PUT, MOVE with `Overwrite: F`, conflict preservation and listing on disposable
  data before enabling. No destructive capability probes at viewer startup.
- Validate both client and worker inputs. Preserve case, Unicode, spaces and
  literal `%`; encode each decoded segment once. Reject traversal, separators
  within segments, hidden, reserved, control and sidecar names, symlinks,
  unsafe types, duplicate or folded collisions and out-of-scope redirects.
  Bound depth, count, sizes, total bytes and parallelism. Report exclusions
  explicitly; never claim an incomplete selection was fully submitted.
- Use a fresh UUID and exclusively create its directory. Stage `ready.json`
  like a payload and MOVE it last. Version 1 contains `version: 1`, `batchId`
  and `files: [{path, bytes, sha256}]` (decoded relative paths below `files/`,
  integer lengths, lowercase hex; hash incrementally). No destination URLs.
  On timeout read back the same ID and compare before retry; on conflict
  stop. Cancellation before readiness leaves no processable batch. After
  readiness report submission, not cancellation. Abandoned staging needs
  explicit retention policy, never automatic promotion.

## 4. Scheduled processing

Provide a reusable one-pass command for operator cron. Discover root and nested
collection queues independently of SQLite. Prune `incoming` at every depth from
ordinary inventory, navigation and indexing. Under an exclusive claim, validate
ready batches, stage locally, detect formats, convert as required, optionally
transcribe eligible items and prepare OKF sidecars and ancestor indexes. Use
instance policy and shared adapters; missing required tools or review must
pause the job. Preserve originals, existing descriptions and relative hierarchy.
For example `Trips/incoming/<id>/files/Day 1/a.heic` may become
`Trips/Day 1/a.jpg` and Git `library/Trips/Day 1/a.jpg.md`.

Verify no-clobber transfer, commit reviewed OKF, build the matching SQLite
release and activate last under operator policy. Verify the active release
before retiring pending entries. Retry failures without duplicate effects.
Report a useful status to contributors and detailed diagnostics to operators.
Keep scheduling, credentials, retention and review policy instance-local.

### Conversion policy

The worker owns **what** a conversion produces. The operator chooses **how**
to produce it. A Mac can use a hardware encoder or `sips` while another host
uses FFmpeg or ImageMagick, without changing catalog paths, review semantics
or browser compatibility.

Register each input family once, with its extensions, destination suffix,
default invocation and independent output checks. `mov` produces H.264
YUV 4:2:0 MP4 with optional AAC audio; `heic` covers HEIC and HEIF and
produces JPEG. An alternative tool for an existing family uses the same
policy key. A new family must define those same properties and exercise the
shared preparation and validation path. Do not add tool-specific branches to
queue processing or let uploads choose executables, flags or destinations.

Both automatic and reviewed processing read optional `conversions` entries
from the operator's ignored `.vitrina/incoming.json`. Each entry names an
absolute `binary` and an `args` array with standalone `{input}` and `{output}`
arguments. Invoke directly without a shell, using local paths and a temporary
output. Only omitted families use defaults. Reject invalid policy or failed
conversion; preserve the original and validate the derivative before use.
Bind preparation and review to the policy so changes cannot silently reuse
stale derivatives or alter an approved publication.

### Recovery contract after review

Use one operator host with a non-overlapping lock, protected durable ledger
keyed by parent, batch ID and manifest hash, and serialized release writes.
Revalidate the complete payload set, sizes and digests against a bounded local
snapshot; reject mutations, extra files and mismatches. Derive destinations
only from the physical parent and validated tree. Sandbox expensive parsers
with resource limits. Preflight converted-name and existing path conflicts
before any publication; pause for resolution, never silently rename.

Persist stage receipts, output hashes, review decisions, Git base and commit,
prior and target release IDs. Use an isolated Git workspace, never commit
unrelated changes. Require human transcript review per VIT-36; allow unattended
steps only under explicit policy. Recheck Git and release bases before changes.
Resume by verifying receipts, including after a lost activation response;
divergence requires review. Final files may appear as **Not yet indexed**
before activation; this is not a completion signal. During that gap retain the
pending batch. Verify originals are preserved outside indexed paths before
retiring queue data; retry cleanup alone after verified publication.

`ready.json` implies **Pending processing**. Optional versioned `status.json`
reports processing, awaiting review, failed or published with a bounded safe
reason code and, for published, the release ID. Render as plain text; status
is advisory, never authorization. Retire from the pending view on confirmed
publication, refresh the active release, and retain prior indexed results if
refresh fails. No private paths, logs or credentials in browser diagnostics.
