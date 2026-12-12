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

The CLI prepares local releases and performs read-only diagnostics. It does not configure Hetzner accounts or automatically publish to remote storage. Use the operator's existing SFTP/WebDAV tooling; never shell-source `.env` to feed it. A wrapper consuming `.env` must use data-only parsing like `src/node-tools.mjs` and avoid logging credentials.

For a Git-owned `library/`, use `vitrina index --committed-okf` to index the committed Markdown rather than the worktree. The receipt and SQLite index identify that commit, its OKF tree and the time of the storage scan. Commit reviewed OKF edits before running it. Activation rejects a release if the committed OKF tree has advanced since indexing; unrelated commits do not block it.

## Developer installer

The immediately.run admin bundle and loopback CLI are available as a pinned production pilot; see [VIT-45](../tickets/VIT-45.md) for the rollout and verification. A development CLI can open the approved wizard with `--bundle-ref` and the full commit from the rollout. For an existing installation, invoke `vitrina admin --directory PATH --bundle-ref COMMIT --read-only`; supply the authorized Storage Box `--base-url` to check a host-neutral configuration. The published npm package is still 0.1.4.

The headless workflow is available in this checkout:

1. Write a local settings JSON object with `config` (the installation config) and `viewer` (the exact `{ "tag": ..., "sha256": ... }` pin from the reviewed GitHub Release).
2. `vitrina init --directory my-library --settings settings.json` previews the scaffold. Add `--apply` to create the project. During development, `--package /path/to/packed-vitrina.tgz` explicitly selects a local npm pack; do not use that machine-specific dependency for a portable install.
3. Configure the read credentials in ignored `.env` and set up the write transport. Review and commit `library/` before `npm run refresh`.
4. `npm run deploy -- --activate` previews activation. Review its destinations before adding `--apply --review DIGEST`, using the returned `review` digest. Use `vitrina adopt --directory PATH` for read-only inspection of an existing instance.
5. To change the viewer pin or refresh staged public configuration, prepare a new staging directory. Activation preserves the previous app and catalog for rollback.

## Troubleshooting

- **HTTP 401/403:** check subaccount access and credentials with the operator; do not retry indefinitely.
- **Not an Apache index:** an index page or login page may be replacing the listing. Verify the configured root URL.
- **Missing Google data:** verify Sheet public readability and Doc publication; distinguish an empty source from a failed response.
- **Empty join:** compare full library paths, including case and spaces. Do not match by basename.
- **Slow dynamic loading:** inspect directory count and sidecar probes. Prefer shallow structure, explicit description JSON or source snapshots for large collections.
- **MDX rejected:** remove JavaScript/props or convert the description to ordinary Markdown/HTML.
- **Baked images point to the wrong host:** check `site.url` or provide the correct `--public-url` when baking.
- **Browser cannot play a file:** the container/codec may be unsupported; opening/downloading remains available. Vitrina does not transcode.
