# Vitrina 1.0 installation and viewer

Agreed product design, 2026-12-12. Transport integration and production verification are implementation gates; see [review and proofs](installation-and-viewer-review.md). This specification extends [the core specification](../SPEC.md).

## Installation and administration

`npx @neumark/vitrina install` starts a foreground Node process on an ephemeral loopback port and opens a dedicated immediately.run admin bundle in this GitHub repository. The CLI pins the compatible bundle revision; the host checks the service protocol version before showing the wizard. `npm run admin` reopens the same application in an existing, explicitly selected instance. Print a connection link for manual opening when browser launch fails. Expire the session when the process exits.

Reuse immediately.run's fragment bootstrap, host/mediator and loopback request transport. The host consumes the locator and sends authenticated requests through the mediator; sandboxed code receives neither the token nor a generic request function. Add a supported platform capability bound to the reviewed bundle identity and revision and a small, loopback-only allowlist for the Vitrina API. Authorize the intended mount, not other apps from the same repo, generic `net:fetch`, or other apps on the same host. Require exact allowed Host and mediator Origin, a per-start credential, bounded versioned JSON, and a fixed operation set. Do not mount the instance as a `dev` filesystem or repurpose existing proxy routes. Denied browser permission, incompatible protocol and a stopped server have distinct error states; CLI management remains usable.

The bundle at `admin/` calls the host protocol method `vitrina:admin`. The host accepts it only from the active `github/neumark/vitrina/<exact release commit>/bundle/admin/` stage of that CLI session. Its request is `{ version: 1, operation, input? }`; the host relays authenticated JSON to `POST /vitrina/v1/admin` on the loopback locator. The route and method are fixed, and the host rejects tailnet targets and locators from other navigation. Use the normal host result envelope; do not expose the locator, auth header or generic mediator access. The production enablement pins the reviewed commit and reads the stage from its GitHub base without a working-tree overlay or precompiled artifacts. Release metadata from the exact npm version supplies the Git commit (`gitHead`); `--bundle-ref` is a development override requiring a full reviewed commit.

1. Select a new empty local directory or explicitly adopt an existing installation. Preflight collisions and Git ignore behavior; never overwrite existing config, history, skills or credentials as a side effect of adoption. Create Git metadata, tracked configuration, `package.json` and lockfile, agent instructions, `library/`, `.env.example` and versioned skills. Pin the CLI exactly and generate scripts for admin, check, prepare/refresh, deploy and rollback. Pin the viewer independently. Don't auto-commit user work. Use the same operation implementations from CLI and UI.
2. Set site name, theme, app path (default `/vitrina/`), library and sources. Separate HTTPS read credentials from operator write transport; check approved origins and SSH/mount configuration separately. Enter and update credentials via a local terminal prompt or existing `.env`; the hosted UI shows only configured/working status. Local preview and check must never disclose them. A valid empty library is supported.
3. Prepare the viewer archive and index; report the selected versions, source checks, unavailable editions, and exact planned destinations. Separate plan, stage and activate. Bind a one-use activation confirmation to the reviewed destination and artifact plan; stale approvals require re-review. Preserve the previous release and report partial operations with a retry path. Adopting an existing site starts with read-only checks and requires explicit activation consent.

## Viewer distribution and file renderers

Publish a versioned viewer archive on GitHub Releases. It contains built HTML, JS, CSS, icons, SQLite worker and WASM, licenses and a manifest of supported data/config versions and assets. Pin release and SHA-256 from trusted release metadata in the instance; never resolve `latest` during deployment. Verify before extraction, allowlist declared assets, bound stored and expanded sizes, and reject duplicate/escaping paths, links, special files and incompatible formats. Keep downloads/staging ignored. No frontend assets are committed to instance Git or built during normal setup.

Deploy verified assets and generated public instance config and data to immutable Storage Box release paths. Activate the entry point last; retain the old shell and matching data for rollback. A refresh can reuse the same viewer archive. Runtime media, app assets, worker, WASM and SQLite are served from Storage Box, with no runtime GitHub or immediately.run dependency. Preserve the Apache library listing and check it on the target origin where fallback is enabled.

The viewer selects a bundled React Component by normalized MIME type. Resolve MIME using a deterministic extension map for existing records, without per-file probes. Registry and discovery allowlist are separate. Give renderers the canonical file URL, title, error callback and optional seek position. Vitrina owns descriptions, metadata, share links and Open/Download; keep these usable for PDF, unknown formats and renderer failures. User-installed plugins are out of scope for 1.0. A built-in GEDCOM viewer renders searchable family trees for `.ged` files opened from instances that include that extension.

## Objects and editions

A Git-owned OKF concept may group multiple files:

```markdown
---
type: book
title: A Family History
resource: family-history.pdf
x-vitrina:
  id: family-history
  editions:
    - resource: family-history.epub
      label: EPUB
---

The history of the family, with photographs and source notes.
```

`x-vitrina` is a Vitrina extension; `resource` remains the default. Additional resources use the same contained OKF link resolution. IDs are explicit instance-wide stable slugs (lowercase ASCII letters, digits and hyphens); unique within an instance and independent of title/path. Use a distinct object-route namespace. Two concepts claiming a path for different objects, repeated membership, and duplicate object IDs fail the build; never group by basename. Include files only if present in the authoritative inventory. Diagnose missing members and choose the first surviving member in declared order if the default is missing. An object with no surviving files is not displayed. Existing single-resource concepts and metadata-free paths remain individually addressable.

Show one result/card for the object; include filenames of all available editions in search, and let visitors select editions on the detail page. Each file retains its canonical path, direct link and MIME dispatch. Assign a grouped object to the folder of its declared default path, even if a different member is currently selected; edition paths do not contribute duplicate folder results. An existing file-detail URL for a grouped path opens its object with that edition selected.

## SQLite catalog, provenance and fallback

Write a release-bound, schema-versioned SQLite database for object navigation, search and details. Store objects, file members, folder relationships, metadata and description search; preserve optional transcript passages and their file/timecode links without using transcript text for type-ahead by default. Query in a browser worker using bounded, paginated results. Verify database integrity/version and release binding before use. Preserve existing releases and explicit legacy modes during migration.

Resolve a full Git commit once and read the complete OKF input tree with Git object reads at that commit. Do not label working-tree or staged bytes as committed. The deploy plan must publish the same committed OKF bytes whose provenance is in the index, or stop and request a new plan. Store `okfCommit`, the OKF tree object ID, and the storage inventory scan timestamp in SQLite metadata. Show the indexed commit and dirty OKF state in admin; compare the current OKF tree rather than marking an unrelated `HEAD` change stale. Storage changes are an independent source of staleness and are not ruled out by matching Git hashes.

When SQLite/WASM or index validation fails, run bounded discovery against the explicitly configured Apache listing. Show a degraded-mode notice; render navigable folders, filename search and file links without guessing editions or descriptions. A valid empty index or query does not fall back. If Apache is absent, blocked, or incomplete, show source failure or the previous complete snapshot if available; do not present partial results as complete.

## Acceptance

- Installed CLI opens the pinned app and an allowed request reaches Node through the immediately.run mediator in normal Chrome; a different app or a denied browser permission cannot use it.
- A new Git instance installs from the packed package, retries safely, installs tracked skills and ignores credentials and archive output. An adoption preview does not rewrite files.
- A pinned archive can be staged, activated and rolled back without a frontend build; a failed fetch, verification or upload preserves the current entry.
- PDF + EPUB appear once, both resolve direct links, and the grouped entry survives a missing edition. Legacy catalog and file links still work. A test viewer can be registered without changing item routing.
- Dirty, staged, clean and unrelated-commit cases correctly report provenance; a Git change between prepare and deploy cannot cause mixed index/OKF inputs.
- SQLite queries support bounded browsing and search; a broken index falls back to Apache while an empty result does not. Verify worker/WASM and fallback in Chrome under a representative authenticated Storage Box origin.
