---
type: Specification
title: Vitrina product and architecture specification
description: Composable media catalogs and discoverable file organization on Hetzner Storage Box.
x-vitrina-status: accepted
---

# Vitrina

**Revision 7:** [Committed OKF, SQLite search and incoming uploads](specs/incoming.md). This amendment supersedes the historical revision 6 rules below for new releases.

**Storage Box operator access (2026-12-16):** A CLI host should need one
credential scoped to its library, not a second password for publishing.
Use the `storagebox` transport in ignored `.vitrina/operator.json` with a
subaccount `host`, `sshPort` (normally 23) and `identityFile` (relative to
the instance or absolute). Derive the SSH user from the subaccount hostname.
Treat the subvolume root as `/`; never prepend a parent-account path. Use
only that key, with host verification and no password, SSH agent, parent
alias or WebDAV fallback. Keep operator settings and private key material
out of Git, logs, commands shown to users and browser artifacts.

The transport owns connection setup and path handling. Use rsync for
inventory, incoming files and bulk transfers, and SFTP for file operations,
activation, rollback and cleanup. All operator workflows, including local
imports and reviewed publication, share this boundary. Verify staged bytes
before promotion; immutable destinations must never be replaced. Replace
mutable pointers atomically, last, with rollback and read-back verification.
Treat missing files separately from access or connection errors. Only
remove verified inputs and empty directories, never recursively delete a
queue. Fail closed if a required operation is unavailable.

Browser access remains independent: HTTPS for viewing and same-origin
WebDAV for browser uploads. Existing explicit WebDAV operator configurations
remain supported for migration. Selecting `storagebox` must not require
`.env`, implicitly change an existing instance or disable browser uploads.

**Collection removal:** `delete-collection` addresses one exact, non-root
library directory and its descendants. Preview the full media and OKF scope
without writes. Require `--apply` with either interactive confirmation
or an explicit `--review DIGEST` bound to storage, Git and the reviewed
contents. For deletion and review-required deploy and rollback, show the
plan summary in the terminal, default to cancellation, and revalidate the
preview digest after confirmation. Never accept piped input as confirmation.
Reject app assets, links, unknown files, pending
uploads, drift and out-of-policy locations. Retain a recoverable local copy
before removing verified files, remove only empty directories, update the
parent index and commit the metadata change. Rebuild and publish the current
catalog; do not rewrite historical Git commits, release archives or other
collections. A site rollback is not a media restore.

**Conversion policy (2026-12-16):** Operator hosts differ in installed codecs,
hardware acceleration and native media tools. Keep the published format stable
while letting each instance choose how to produce it. Organize new converters
by [input family and output contract](specs/incoming.md#conversion-policy),
not by executable, operating system or CLI command.

Revision 6 — 2026-12-12. The 1.0 [installation and viewer design](specs/installation-and-viewer.md) defines the agreed installer, viewer distribution, edition grouping and SQLite catalog. Its [adversarial review](specs/installation-and-viewer-review.md) records verification gates. The 2026-12-09 defaults still apply.

## Product

Vitrina is an open source, configurable video and rich media sharing app for Hetzner Storage Box. Reuse suitable code from `../bjj`, generalizing its sources, metadata and presentation. No S3 service, upload UI, runtime LLM, transcoding, comments or app-managed accounts are required.

Contributors upload via SFTP or WebDAV. Administrators launch the setup wizard with `npx @neumark/vitrina install`; coding agents may assist with discoverable names and directory organization. Installation requires configuration, not application source edits. Built-in React viewers resolve through a MIME-type registry. Support native video/audio, images and PDF open/download, searchable descriptions, configurable filters, shareable URLs, accessible responsive UI and bounded rendering for large catalogs. Files without metadata remain browsable. Dates are optional; no default filter hides undated or future files.

## Two source interfaces

Directory-list adapters produce file records and source diagnostics. Description adapters produce detailed descriptions keyed by file path. Both support live loading and preprocessed snapshots through the same normalization and rendering pipeline.

A directory-list result contains records, source identity, retrieval time, completeness status and diagnostics. A description result contains keyed descriptions, equivalent provenance and diagnostics. Sources cannot directly change UI state: composition produces one validated canonical catalog. All loaders require cancellation, timeouts, response validation, bounded concurrency and cleanup.

### Directory-list adapters

| Adapter | Input and behavior |
| --- | --- |
| Apache | Fetch and parse HTML directory indexes, beginning at the configured root; recursively visit eligible child directories. |
| Google Sheet | Public Sheet, one row per file, with full paths in the configured key column. Load directly at runtime or read a JSON snapshot produced by a build command. |
| JSON directory list | Versioned manifest describing files in a directory subtree, optionally extended by explicitly referenced manifests in subdirectories. |
| OKF index | Read OKF v0.3 `index.md` listings, follow directory entries to child indexes, and resolve linked assets or resource-bearing concept documents into file records. |

An installation may use any adapter alone or combine them. Apache is not mandatory. A Sheet or manifest chosen as inventory is authoritative for its declared files without a per-file existence probe. It may therefore become stale. Only a source chosen to reflect physical storage, such as Apache, filters out records for files absent from that source.

### Composition

Provide two explicit operations, nestable as a small acyclic expression tree:

- `union`: include all distinct file paths from the named inventory sources.
- `join`: preserve exactly the paths in the base inventory expression, enriching only matching records from the named sources. Never add keys from enrichment sources.

The original BJJ-like behavior is `join(apache, sheet)`, followed by descriptions. `union(apache, sheet)` deliberately permits Sheet-only files. Description sources never create files in either mode. Ignore unmatched descriptions and enrichment before deriving tags, groups, search indexes or downloading assets.

Proposed conflict rule: process sources in declared order; later explicitly present metadata fields override earlier ones. Missing fields do not erase values. Null clears an optional nullable field; empty strings/arrays are explicit values, subject to the instance schema. Arrays replace rather than concatenate. File path and provenance are not overridable metadata. Preserve field-level source attribution. Duplicate conflicting records within one source are validation errors, not an implicit ordering rule. Require complete successful results for every inventory source in the expression; never silently publish a reduced union after one source fails.

### Identity and paths

Use one library-root namespace. Canonical keys are decoded, absolute library paths such as `/workshops/intro clip.mp4`, not OS paths or full HTTP URLs. Sheets store these full paths. Explicit adapter configuration may accept existing BJJ relative keys and prefix `/`; do not guess basenames.

JSON manifests declare a root-relative `basePath`; file entries and child-manifest references resolve within that subtree. OKF and Apache adapters resolve their own link syntax before converting to the canonical namespace. Preserve case, Unicode, spaces and literal percent characters. URL encoding occurs only at the transport boundary; decode URL paths once. Reject escaping dot segments, ambiguous encoded separators, malformed encodings and paths outside the library root. Do not case-fold or trim keys silently. Media URLs derive from the configured library URL and canonical path. Renaming changes identity; an agent must update references together with any planned moves.

### Apache discovery

Use a DOM parser and link hrefs, not displayed/truncated names. Discard parent/self, sort/query and external links; deduplicate directories. Apache indexes are not recursive: every included directory requires its own request. Do not infer unchanged descendants from an unchanged parent response.

Proposed defaults: concurrency four, depth eight, 1,000 directories, 50,000 records, 10 MiB per listing, 20-second timeout, two retries for transient errors. These are configurable limits, not permission to silently truncate. Any included directory failure or limit hit makes inventory incomplete. A valid empty index succeeds; a login form or app page returning 200 does not.

Exclude app output, manifests, description sidecars, hidden files and configured auxiliary paths from media discovery. Default media types are video, audio, images and PDF; extension rules are configurable. Do not issue HEAD per file. Report requests, depth, files and duration so the setup agent can recommend shallow organization or manifests. Uploading under an excluded temporary suffix and renaming on completion avoids exposing unfinished files where contributor tools support it.

### Hierarchical JSON manifests

Proposed envelope: `version`, `basePath`, `files`, optional `includes` and provenance. A record has required `path` and optional `metadata`. `includes` explicitly names child manifest URLs beneath the current subtree. Read each canonical manifest URL once, detect cycles, bound response sizes/depth/count, and reject scope escapes. Do not probe every possible directory for JSON files: that would negate the performance advantage. An explicitly included missing or invalid manifest makes that source incomplete.

Parent and child records combine as a union within the source; conflicting duplicate paths require correction. Child records may add files not in the parent. There is no implicit deletion, replacement of an entire subtree, or nested override priority. Updating an index is the contributor/agent's responsibility; merely uploading a file cannot update a Sheet or JSON inventory automatically.

## Extensible metadata and JSON schemas

Ship explicit versioned JSON Schemas (proposed dialect: 2020-12) for installation config, directory manifests, description manifests, source snapshots and the canonical baked catalog. These are implementation deliverables; this specification defines their required contracts.

Separate required protocol fields (`version`, record `path`, source identity) from replaceable descriptive metadata. Supply a default metadata schema with optional title, summary, tags, date, media type, size and modified time. An instance may extend or replace this schema entirely with its own properties. No title/tag/date field is required by the engine. A configured display mapping assigns metadata properties to title, summary, tags, filters and sorting; absent mappings fall back to filename and path. Size/modified claims from metadata must not be presented as storage-verified facts.

The same instance schema validates metadata from Sheets and JSON manifests. Sheet column mappings specify source label, target property and conversion; no arbitrary expressions. Conversions include string, number, boolean, ISO date, and configured list/JSON-cell parsing. Distinguish missing cells from explicit empty values. Unknown-property handling follows the instance schema and must be documented. Required protocol fields cannot be renamed away; Sheet columns may map into them. Validate merged metadata too, since independently valid fragments can produce invalid combinations.

Protocol/schema errors in an inventory source block publication of that inventory. Invalid enrichment metadata is omitted with diagnostics while retaining base files; optional invalid fields can be omitted individually when the instance schema permits. Missing row/description is normal, not a warning or error. Expose row/path/field locations in actionable diagnostics without secret values.

## Detailed description adapters

| Adapter | Behavior |
| --- | --- |
| Google Docs | Published HTML, fetched directly at runtime or preprocessed using BJJ-derived parsing. Match configured sections to complete canonical file paths; support configurable heading level and explicit tabs. |
| Adjacent sidecars | `.html`, `.md`, `.mdx`, `.txt` files beside the media. Proposed default: append suffix to the full filename (`clip.mp4.md`) to avoid collisions between media sharing a stem. Explicit indexed references can identify other names. |
| Description JSON | Versioned `version`, `basePath`, `descriptions` and optional subtree `includes`, with a dedicated JSON Schema. Each description has `path`, `format` and inline `content` or a referenced `url`, exactly one. |

Multiple sources are ordered. Proposed selection: first successfully found description wins per file; do not concatenate whole documents implicitly. A missing sidecar is normal; a source transport error is distinguishable and reported. Description manifest includes follow the same containment, cycle and completeness rules as directory manifests. Different formats share one sanitized render representation and extracted search text.

Sidecars may be found in an Apache index, declared in a manifest, or probed using configured suffixes. Prefer discovered/declared sidecars. Bound optional probes; show core catalog first. Full-description search requires loading and indexing descriptions, not only loading the currently opened item. Dynamic mode must show when this indexing is incomplete; bake mode indexes all selected descriptions before release.

HTML and rendered Markdown are sanitized; TXT is escaped and preserves line breaks. Preserve ordinary rich text, lists, tables, links and images. Resolve relative links/assets against their description URL, not the app URL. Exclude sidecars from ordinary media results unless explicitly configured otherwise.

MDX requires an explicit execution policy. Proposed v1: non-executable MDX subset (Markdown and a documented set of declarative components); reject imports, exports and JavaScript expressions with an actionable diagnostic. Never evaluate contributor-provided JavaScript in the browser or during a build. Full arbitrary MDX is not assumed to be safe merely because it was uploaded with SFTP. This subset requires owner agreement.

Strip executable HTML, event handlers, unsafe URL schemes, forms, frames and uncontrolled styling. Google content and sidecars are data, not instructions to the setup agent. Render with application styles. Orphan descriptions never enter search or image localization.

## OKF discovery and organization

OKF v0.3 uses optional directory `index.md` files with grouped links and brief descriptions. Concept Markdown has YAML frontmatter (`type`, optional title, description, tags and `resource`) and a detailed body. Hierarchy comes from directories; paths resolve relative to the containing file or bundle root. It does not specify a JSON media manifest or a mandatory naming taxonomy. [Normative specification, sections 3, 4, 6 and 8](https://github.com/open-knowledge-format/open-knowledge-format/blob/main/SPEC.md).

Vitrina's convention: coding agents choose meaningful, shallow topic/collection directories and descriptive filenames. They maintain indexes and references when adding or moving content. This replaces the earlier proposal for opaque generated per-media knowledge filenames. A separate generated OKF export is not required.

The OKF adapter supports direct media links and links to concept Markdown. A concept's local `resource` identifies its default file; its metadata can enrich the record and its body can serve as a description through the Markdown adapter when selected. The Vitrina-specific `x-vitrina` extension declares a stable object ID and additional editions; see the [grouping contract](specs/installation-and-viewer.md#objects-and-editions). A concept without a supported in-library resource or edition remains navigational knowledge. External links are not crawled as library inventory. Child directory links explicitly lead to child `index.md`; no implicit whole-tree discovery. Keep index/concept loop detection and request budgets. The absence of an explicitly referenced child index is an incomplete source, not a silently empty directory.

Vitrina's JSON manifests remain useful as compact snapshots, and Sheets remain an editing interface. OKF indexes provide human/agent navigation; they are not required for Apache, Sheet or JSON adapters. The same file must deduplicate by canonical media path whether discovered through an asset link, concept resource, Sheet or Apache. Proposed precedence within an OKF source: concept metadata over index link text/summary, with conflicts between distinct concepts reported.

## Runtime, snapshots and baking

Each source config selects live loading or a preprocessed source snapshot. Source snapshots retain normalized source records, scope, provenance and retrieval timestamp. They are distinct from a fully baked catalog. Mixing live Apache discovery with a baked Sheet snapshot must work; composition rules remain unchanged. Version mismatches fail explicitly.

A full bake resolves the composition and descriptions, localizes required description assets and emits one canonical catalog. Media stays in place. The browser then makes no source discovery requests. Dynamic and baked results must agree on identical inputs, apart from timestamps, transport status and localized asset paths. No relay is needed or included.

The 1.0 wizard deploys a release-bound SQLite index as the primary viewer read model for search, navigation and details. It records the exact Git commit of the OKF inputs and the separate storage inventory scan time. When the index cannot load, use the configured Apache listing in a visibly degraded file-level mode, where available. Existing live and JSON-catalog releases remain readable; a successful empty SQLite query does not trigger discovery.

BJJ evidence: `1899f81^:src/google_docs.ts` directly fetches published Doc HTML. `src/google_sheets.ts` retains the gviz hidden-iframe callback loader; reuse it with allowed Google endpoints, timeouts and cleanup. Build-time `parseGvizResponse` parses data without script execution. `src/golden_page.ts` provides fixture parity patterns. Google Sheets must be public and Docs published; private Storage Box access does not make Google sources private. Direct source transport is a settled decision, subject to routine setup checks.

An inventory refresh failure preserves the previous complete catalog; first-load failure is an error, not empty results. Dynamic enrichment/description failures retain base files and show source status. Strict bake fails on any configured source failure, preserving the previous release; explicit degraded mode may omit failed enrichments, never failed inventory. Valid empty inventory replaces prior entries. Missing metadata records never fail either mode.

Use staged immutable release assets with a final pointer switch, retaining a prior release for rollback. Upload failures must not break the previous catalog. Never delete contributor media during deploy. Baked data and manifests represent their recorded time, not guaranteed current physical existence; handle unavailable playback gracefully.

Release viewers check the same-origin entry point without using the browser cache on load, on return to the tab and on manual refresh. When another release is active (including after rollback), offer a dismissible link to that release preserving the current query and fragment. Never switch automatically or execute fetched markup. A missing, invalid or unreachable entry point must not interrupt the open viewer.

Indexed file and object views offer Back and Forward links and a position
within the containing collection. Follow the unfiltered direct-child browse
order across pages, counting an edition group once in its declared folder.
Stop at each end and omit navigation for a single item.
Collection listings show clickable photo and video previews on the item
cards. Load previews only as cards become visible. Keep links usable when
previews fail or the media type has no visual preview. Individual detail
views keep the position and sequential links without a thumbnail grid.

## Installation config and credentials

Every installation has a JSON config with a version and schema reference. Required concepts: site URL, site name, color scheme, library base URL, directory sources/composition and description sources. Also support source loading/snapshot choices, metadata schema, display mappings, filters, exclusions and request limits. Color scheme is a validated theme-token object, not executable CSS. Resolve relative config URLs against the config file. Validate unique source IDs, references and acyclic composition before requests.

Illustrative shape (exact schema names are proposed, not implemented commands):

```json
{
  "version": 1,
  "site": {
    "url": "https://example.your-storagebox.de/vitrina/index.html",
    "name": "My library",
    "colors": { "background": "#ffffff", "text": "#17202a", "accent": "#2459b8" }
  },
  "libraryUrl": "https://example.your-storagebox.de/",
  "directorySources": [
    { "id": "storage", "type": "apache", "url": "../", "load": "live" },
    { "id": "catalog", "type": "sheet", "sheetId": "PUBLIC_SHEET_ID", "keyColumn": "filename", "load": "snapshot", "snapshotUrl": "data/sheet.json" }
  ],
  "inventory": { "op": "join", "base": "storage", "enrich": ["catalog"] },
  "descriptionSources": [
    { "id": "notes", "type": "sidecar", "suffixes": [".md", ".html", ".txt"], "load": "live" }
  ],
  "metadataSchema": "schemas/my-metadata.schema.json",
  "display": { "title": "title", "summary": "summary", "tags": "tags" }
}
```

Only legacy password-authenticated operator access uses the ignored `.env`
(`VITRINA_STORAGEBOX_USER` and `VITRINA_STORAGEBOX_PASSWORD`). Parse this
file as data; never execute, shell-source, evaluate, print or publish it.
Browser access uses native HTTP authentication, not this file.

Prefer same-origin app and media. Keep the app in `/vitrina/index.html` when Apache discovery requires a listing at `/`; installing an index page there can hide the listing. Verify directory indexing after deployment. A Sheet/JSON/OKF-only installation does not inherently need Apache enumeration. Hosting access is the authorization boundary; metadata filters are not access control.

## Setup and reuse

Ship an agent-neutral README, AGENTS.md, setup runbook, schemas, template config, Sheet/Docs examples, sanitized fixtures and diagnostics. The wizard lives in this GitHub repository as a separate immediately.run bundle and uses an authenticated local Node service. It scaffolds a versioned instance repository and installs skills. Deployment downloads a pinned, verified viewer archive from GitHub Releases and serves its assets on Storage Box alongside instance data. Commands must be repeatable and usable noninteractively, with secret-free diagnostics. Report directory request cost and snapshot freshness.

Reuse BJJ React views, routing, parsing fixtures, image localization and canonical-data separation. Replace its hard-coded IDs, BJJ-specific model, date-first assumptions, fixed field vocabulary and first-word filename parsing. Copy no private recordings, account config or generated source content into the open source project. Select a license and preserve required attribution.

## Acceptance criteria

- Apache, Sheet, Sheet snapshot, hierarchical JSON and OKF indexes each work as inventory; every description adapter works independently of Sheets.
- For Apache A/B/C and Sheet B/X, join yields A/B/C; union yields A/B/C/X. Descriptions for other paths never create records.
- A metadata-free file survives all joins. Instance fields can replace the default metadata schema and drive display/filter roles.
- Full-path collisions, Unicode, spaces, literal percent characters and hostile path encodings behave consistently across adapters and routes.
- Missing included manifests/indexes, loops, depth limits and partial crawls cannot produce a supposedly complete inventory.
- Root manifests can describe entire subtrees without crawling them; child extensions are fetched only through declared references.
- Conflicting fields follow configured order; duplicate records and invalid schema values have deterministic diagnostics.
- Live sources, mixed snapshots and full bake produce equivalent catalogs for equivalent inputs.
- Sidecars do not become media cards; relative images resolve correctly; orphan descriptions and unsafe active content never enter output.
- OKF concept/resource and direct media links deduplicate; navigation-only concepts do not invent media.
- `.env` is ignored, parsed without shell evaluation, never echoed, and absent from artifacts; configured command-line access works.
- Deployment preserves media and the previous release on failure; Apache listing remains accessible when required.
- Large/deep fixtures verify bounded crawl and UI rendering; real Storage Box/public Google checks validate configured installations.
- The [1.0 design acceptance checks](specs/installation-and-viewer.md#acceptance) cover hosted installer communication, viewer archives, grouping, SQLite provenance and the Apache fallback.

## Accepted decisions

On 2026-12-09 the owner approved all four defaults: later-listed metadata sources win; first available detailed description wins; sidecars append the suffix to the full media filename; MDX supports only a non-executable declarative subset; the project uses MIT licensing.

Site-specific URLs, themes and field mappings remain installation configuration. The spec is accepted for ticketing and implementation.

## Evidence

BJJ files and history cited above were inspected locally. The operator verified same-origin `fetch('/')` returns the Apache listing and confirmed public Google source access. [Hetzner Storage Box access](https://docs.hetzner.com/storage/storage-box/access/access-overview/) documents the target service. [Google's OKF announcement](https://cloud.google.com/blog/products/data-analytics/introducing-okf-v0-3) and its linked normative specification establish the OKF version; Vitrina-specific naming and adapter policies above are project conventions.
