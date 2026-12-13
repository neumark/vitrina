# Agent setup runbook

1. Read the accepted spec, config reference and AGENTS.md. Inspect the intended library structure. Ask for the site name, Storage Box HTTPS URL and desired source composition only if not already provided.
2. Use a scoped Storage Box subaccount. Verify HTTPS access and contributor SFTP/WebDAV access. Keep viewers read-only where the hosting account arrangement permits it. The app supplies no additional authorization layer.
3. Create installation `config.json` from an example. Prefer `/vitrina/index.html` for the app and preserve the Apache index at the library root when using Apache discovery. Choose descriptive, shallow media paths and maintain OKF indexes where configured.
4. Copy `.env.example` to `.env` and have the operator populate the username/password. `.env` is data, never a shell program. Do not source, execute, display, commit or copy it to `dist`. Do not put credentials in command arguments, URLs or browser config. The CLI uses them only for the configured Storage Box origin.
5. Run `npm run vitrina -- check --config config.json`, then `doctor`. Public Google Sheets and published Docs are prerequisites for those adapters. Check joins with one bare file, one enriched file and an orphan row/description.
6. Run tests and `npm run build -- --config config.json`; this installs your configuration and removes demo-only files. Snapshot selected sources or bake the whole catalog as configured. Verify description assets are localized for a full bake.
7. Preview locally over HTTP. Check item links, search, filters, mobile layout and playback/seek behavior. A local app fetching authenticated remote storage is cross-origin; production should use same-origin hosting. Use a local demo or source snapshots for local UI checks, and verify authenticated runtime discovery on the final origin.
8. Prepare the exact upload set. Upload app assets to its dedicated directory using SFTP/WebDAV; upload immutable `data/releases/<id>/` before updating `data/current.json`. Never use a recursive delete against contributor media. Keep the prior release available. On a host supporting rename/MOVE, upload a temporary pointer and rename it last. Do not assume separate uploads form a transaction.
9. Deploy only within the operator's authorization. Verify the app page, the Apache root index if configured, one playable file, deep links, source refresh and baked freshness. For baked mode, confirm there are no Google/listing requests from the page. A failed pointer update should leave the old release usable.

The CLI does not configure Hetzner accounts. For the manual workflow above, use your existing SFTP/WebDAV tooling; the wizard and CLI can also deploy through a configured transport after explicit approval. Never shell-source `.env` to feed a transport. A wrapper consuming `.env` must use data-only parsing like `src/node-tools.mjs` and avoid logging credentials.

For a Git-owned `library/`, use `vitrina index --committed-okf` to index the committed Markdown rather than the worktree. The receipt and SQLite index identify that commit, its OKF tree and the time of the storage scan. Commit reviewed OKF edits before running it. Activation rejects a release if the committed OKF tree has advanced since indexing; unrelated commits do not block it.

## Storage Box WebDAV

With the checkout CLI (use `npm pack` and `init --package` for 0.2.0 development installs), enable WebDAV and directory listings on the scoped account. Set the username and password in the instance's ignored `.env`. Put the following in the ignored `.vitrina/operator.json`, using the full HTTPS library directory, including its trailing slash:

```json
{"storage":{"type":"webdav","url":"https://YOUR-SUBACCOUNT.your-storagebox.de/"}}
```

The hostname must match the account in `.env`. Use the same library path in `config.json` and the same origin for `--base-url`. Inventory uses the authenticated Apache listings. Upload, deployment and rollback use HTTPS WebDAV, without SSH configuration. Media is verified before a no-overwrite MOVE. For a first install, commit the scaffold including `library/index.md`, then refresh and review activation as below.

## Reinstall an existing instance

Use the existing instance Git repository and preserve its configuration, library paths, metadata schema and `library/` Markdown. Install an exact released CLI version that includes the wizard. For a legacy instance without `viewer-release.json`, record the exact `{ "tag": ..., "sha256": ... }` published with the reviewed viewer archive.

Start with `npx --no-install vitrina admin --read-only --base-url https://YOUR-SUBACCOUNT.your-storagebox.de/` from the instance directory. Check HTTPS access and physical inventory separately. On an empty Storage Box the HTTPS root listing can succeed while **Check read access** returns 404 if the existing config expects a remote OKF `index.md` that has not been published yet. **Check inventory transport** uses SSH/rsync and committed local Markdown and can pass with zero files.

Restore contributor files at their original paths if you want them in the first index. Leave generated app entries, app releases and data releases out of the restore. For Git-owned Markdown, check the existing remote baseline before activation: `.vitrina/okf-baseline.json` records files that were previously published. If it expects files that are now missing, activation will stop with **Remote OKF drift**. Verify that the loss was intentional, then reconcile the tracked notes against the backup and the recorded hashes. For a verified empty replacement, retain the old baseline separately before starting with a fresh one. Do not clear the baseline to bypass a conflict with existing remote files.

Reopen admin without `--read-only` after reviewing the target. Start with a new ignored staging directory: move any old `dist/` aside before choosing **Prepare viewer and catalog**. Review activation and verify the installed site as described in the [quickstart](../README.md#quickstart-install-on-hetzner-storage-box).

## Production pilot

The [earlier production pilot](../specs/installation-and-viewer-review.md#production-pilot) used a Vitrina-specific grant. The quickstart uses the [application-neutral companion connection](../specs/installation-and-viewer.md#local-companion-boundary) and the checksum-pinned viewer release.

Keep the terminal open and the printed connection link private. A browser request for install, staging, activation or rollback only starts a confirmation in that terminal. Check the project or storage target and the plan there before accepting it.

## Test against the immediately.run local stack

Use the running stack at `https://local.immediately.run/`. From the `immediately-run-site-main` checkout, run `npm run prepare:companion-local` to serve the current mediator and runner from the local sandbox's `dist-dev`. From Vitrina, run `npm ci` and then `node scripts/admin-local-check.mjs`. The smoke test uses system Chrome and the actual local host, sandbox, mediator and CLI. It serves the pinned Git object responses from Vitrina's current local commit, so the source does not have to be pushed. Add `--create` to confirm and create a disposable Git instance through a real CLI terminal (requires Python 3).

For a Vitrina bundle commit already readable on GitHub, use `node bin/vitrina.mjs install --origin https://local.immediately.run --bundle-ref COMMIT --directory NEW_DIR`. Use a reviewed local tarball with `--package ARCHIVE` if the version being tested is not yet on npm.

## Headless installer

The headless workflow is available in the checkout:

1. Write a local settings JSON object with `config` (the installation config) and `viewer` (the exact `{ "tag": ..., "sha256": ... }` pin from the reviewed GitHub Release).
2. `vitrina init --directory my-library --settings settings.json` previews the scaffold. Add `--apply` to create the project. During development, `--package /path/to/packed-vitrina.tgz` explicitly selects a local npm pack; do not use that machine-specific dependency for a portable install.
3. Configure the read credentials in ignored `.env` and set up the write transport. Review and commit `library/` before `npm run refresh`.
4. `npm run deploy -- --activate` previews activation. Review its destinations before adding `--apply --review DIGEST`, using the returned `review` digest. Use `vitrina adopt --directory PATH` for read-only inspection of an existing instance.
5. To change the viewer pin or refresh staged public configuration, prepare a new staging directory. Activation preserves the previous app and catalog for rollback.

## Troubleshooting

- **HTTP 401/403:** check subaccount access and credentials with the operator; do not retry indefinitely.
- **Hosted wizard never shows “Local project”:** check whether Chrome can load the pinned repo from GitHub. If the GitHub API returns 403 with no quota remaining, wait for the quota to reset before retrying.
- **Not an Apache index:** an index page or login page may be replacing the listing. Verify the configured root URL.
- **Missing Google data:** verify Sheet public readability and Doc publication; distinguish an empty source from a failed response.
- **Empty join:** compare full library paths, including case and spaces. Do not match by basename.
- **Slow dynamic loading:** inspect directory count and sidecar probes. Prefer shallow structure, explicit description JSON or source snapshots for large collections.
- **MDX rejected:** remove JavaScript/props or convert the description to ordinary Markdown/HTML.
- **Baked images point to the wrong host:** check `site.url` or provide the correct `--public-url` when baking.
- **Browser cannot play a file:** the container/codec may be unsupported; opening/downloading remains available. Vitrina does not transcode.
