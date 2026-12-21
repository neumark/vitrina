# Agent setup runbook

1. Read the spec, [configuration](configuration.md) and [incoming workflow](incoming.md). Use a scoped Storage Box subaccount with SSH, HTTPS and Apache directory listings. Enable WebDAV for browser uploads. Keep the viewer under `/vitrina/` so it does not hide the root listing.
2. Start with `examples/storagebox.config.json` and a Git repository containing `library/index.md`. Configure operator storage as below. Use `check` and the read-only `incoming` preflight before migrating.
3. Commit reviewed Markdown, build or prepare the matching viewer, index, review the deploy plan and activate explicitly. Verify playback, search, folder navigation and the previous release before enabling uploads.

The CLI does not configure Hetzner accounts. For the manual workflow above, use your existing SFTP/WebDAV tooling; the wizard and CLI can also deploy through a configured transport after explicit approval. Never shell-source `.env` to feed a transport. A wrapper consuming `.env` must use data-only parsing like `src/node-tools.mjs` and avoid logging credentials.

For a Git-owned `library/`, use `vitrina index --committed-okf` to index the committed Markdown rather than the worktree. The receipt and SQLite index identify that commit, its OKF tree and the time of the storage scan. Commit reviewed OKF edits before running it. Activation rejects a release if the committed OKF tree has advanced since indexing; unrelated commits do not block it.

## Storage Box SSH

Use the CLI from this checkout or a release containing `storagebox` support
(newer than 0.6.0). Enable SSH for a subaccount whose root is the library.
Register a public key only on this subaccount and verify the host key on
port 23 in OpenSSH's known hosts. Install `ssh` and `rsync`. Store the
private key outside Git, with owner-only permissions (`chmod 600`). The
worker runs unattended without an agent, password or passphrase prompt.

Put this in the ignored `.vitrina/operator.json`, replacing the example
hostname with the subaccount hostname:

```json
{
  "storage": {
    "type": "storagebox",
    "host": "u123456-sub1.your-storagebox.de",
    "sshPort": 23,
    "identityFile": "storagebox-subvolume-key"
  }
}
```

The CLI resolves the key relative to the instance, or accepts an absolute
path. It derives the user from the host. A parent account or SSH alias is
not accepted. The library starts at the subvolume root, regardless of any
older rsync path in `config.json`. OpenSSH must support the SFTP subsystem;
the server must support `hardlink@openssh.com` and `posix-rename@openssh.com`.

To migrate, finish any in-progress jobs using their original settings.
Replace just `storage` in the operator file, preserving other settings.
Check that Git ignores your key (`git check-ignore storagebox-subvolume-key`).
Run `vitrina check`, `vitrina doctor`, `vitrina index --dry-run` and
`vitrina process-incoming --dry-run`. No password or `.env` is needed for
this transport. Browser sign-in and WebDAV uploads remain independent.
Legacy HTTP `snapshot` and `bake` are superseded by `index` for this mode.

## Storage Box WebDAV

Use CLI 0.3.0 or later and enable WebDAV and directory listings on the scoped account. Set the username and password in the instance's ignored `.env`. Put the following in the ignored `.vitrina/operator.json`, using the full HTTPS library directory, including its trailing slash:

```json
{"storage":{"type":"webdav","url":"https://YOUR-SUBACCOUNT.your-storagebox.de/"}}
```

The hostname must match the account in `.env`. Use the same library path in `config.json` and the same origin for `--base-url`. Inventory uses the authenticated Apache listings. Upload, deployment and rollback use HTTPS WebDAV, without SSH configuration. Media is verified before a no-overwrite MOVE. For a first install, commit the scaffold including `library/index.md`, then refresh and review activation as below.

## Reinstall an existing instance

Use the existing instance Git repository and preserve its configuration, library paths, metadata schema and `library/` Markdown. Install an exact released CLI version that includes the wizard. For a legacy instance without `viewer-release.json`, record the exact `{ "tag": ..., "sha256": ... }` published with the reviewed viewer archive.

Start with `npm run admin -- --read-only` from the instance directory. Under **Project and publishing**, check HTTPS access and physical inventory separately. The read check uses the configured WebDAV origin; for a host-neutral SSH/rsync project, pass `--base-url https://YOUR-SUBACCOUNT.your-storagebox.de/` for that check. On an empty Storage Box the HTTPS root listing can succeed while **Check read access** returns 404 if the existing config expects a remote OKF `index.md` that has not been published yet. **Check inventory transport** uses the configured transport and committed local Markdown and can pass with zero files.

Restore contributor files at their original paths if you want them in the first index. Leave generated app entries, app releases and data releases out of the restore. For Git-owned Markdown, check the existing remote baseline before activation: `.vitrina/okf-baseline.json` records files that were previously published. If it expects files that are now missing, activation will stop with **Remote OKF drift**. Verify that the loss was intentional, then reconcile the tracked notes against the backup and the recorded hashes. For a verified empty replacement, retain the old baseline separately before starting with a fresh one. Do not clear the baseline to bypass a conflict with existing remote files.

Reopen admin without `--read-only` after reviewing the target. Start with a new ignored staging directory: move any old `dist/` aside before choosing **Prepare viewer and catalog**. Review activation and verify the installed site as described in the [quickstart](../README.md#quickstart-install-on-hetzner-storage-box).

## Production pilot

The [earlier production pilot](../specs/installation-and-viewer-review.md#production-pilot) used a Vitrina-specific grant. The quickstart uses the [application-neutral companion connection](../specs/installation-and-viewer.md#local-companion-boundary) and the checksum-pinned viewer release.

Keep the terminal open and the printed connection link private. The connected app, including edits run in this session, can use the write methods you allow. Review install, staging, activation and rollback plans in the browser. No terminal response is required.

## Test against the immediately.run local stack

Use the running stack at `https://local.immediately.run/`. From the `immediately-run-site-main` checkout, run `npm run prepare:companion-local` to serve the mediator from the local sandbox's `dist-dev`. From Vitrina, run `npm ci` and then `node scripts/admin-local-check.mjs`. The smoke test uses system Chrome and the actual local host, sandbox, mediator and CLI. It serves Git objects from Vitrina's current local commit, so the source does not have to be pushed. The standard editor and file explorer still need to load. Add `--create` to create a disposable Git instance from the browser.

After you allow the connection, choose **Edit** from the platform menu. Edits you run in the preview can call the same local process with the approved methods. **Run** returns to the full preview. Use **Disconnect** in the platform menu to end access. After a reload, start the CLI again for a fresh link.

For a Vitrina bundle commit already readable on GitHub, use `node bin/vitrina.mjs install --origin https://local.immediately.run --bundle-ref COMMIT --directory NEW_DIR`. Use a reviewed local tarball with `--package ARCHIVE` if the version being tested is not yet on npm.

## Headless installer

The [quickstart](../README.md#quickstart-install-on-hetzner-storage-box) uses the published CLI:

1. Write a local settings JSON object with `config` (the installation config) and `viewer` (the exact `{ "tag": ..., "sha256": ... }` pin from the reviewed GitHub Release).
2. `vitrina init --directory my-library --settings settings.json` previews the scaffold. Add `--apply` to create the project. During development, `--package /path/to/packed-vitrina.tgz` explicitly selects a local npm pack; do not use that machine-specific dependency for a portable install.
3. Configure [Storage Box SSH](#storage-box-ssh) or a legacy transport. Review and commit `library/` before `npm run refresh`.
4. `npm run deploy -- --activate` previews activation. The scaffold's deploy and rollback scripts use `--require-review`. Add `--apply` to confirm interactively (Enter cancels), or `--apply --review DIGEST` with the preview's `review` value for automation. The CLI rechecks the digest before writing. Use `vitrina adopt --directory PATH` for read-only inspection of an existing instance.
5. To change the viewer pin or refresh staged public configuration, prepare a new staging directory. Activation preserves the previous app and catalog for rollback.

## Opening the current library

Bookmark the viewer’s `index.html` under `site.basePath` (for example,
`/index.html` or `/vitrina/index.html`). A Storage Box directory URL may
show a WebDAV listing. In testing, Storage Box ignored `.htaccess` rules
for `DirectoryIndex`, redirects and cache headers. On a server you control,
set `Cache-Control: no-cache` on the entry point so browsers revalidate it.
Keep directory listings accessible if the library uses Apache discovery.

Viewers with release detection check the entry point on load, on return to
the tab and when you choose **Check for new files**. **Open the current
version** keeps the page URL parameters and fragment, including the selected
file. **Stay here** dismisses the notice for that target until reload.
Previously published viewer code stays unchanged.

## Upgrade an instance

Commit any `library/`, `package.json`, `package-lock.json` and `viewer-release.json` changes first. From the instance directory, run the new release's own CLI:

```sh
npx @neumark/vitrina@latest upgrade
```

Once the instance has a version that includes this command, `npx --no-install vitrina upgrade` also works. Use `--to X.Y.Z` for an exact version or `--dry-run` to see the planned change without writing.

The command installs the exact package, prepares the viewer and index in a new staging directory, and prints the deployment preview. It **does not upload or activate anything**. Instances with `viewer-release.json` get the new pinned archive, using the checksum shipped in the npm package; others get a viewer built from the package. If a step fails, the previous package files are restored and `dist/` is left as it was. After success, the earlier `dist/` is kept in `.vitrina/previous-dist`.

Review the `deployment` destinations, then run the command shown in `next` to go live. Commit the files listed in `commit`. If the instance uses the packaged agent skills, run `npx --no-install vitrina install-skills` to update them. Rollback restores the previous site, not the installed package.

## Troubleshooting

- **HTTP 401/403:** check subaccount access and credentials with the operator; do not retry indefinitely.
- **Hosted wizard never shows “Local project”:** check whether Chrome can load the pinned repo from GitHub. If the GitHub API returns 403 with no quota remaining, wait for the quota to reset before retrying.
- **Not an Apache index:** an index page or login page may be replacing the listing. Verify the configured root URL.
- **Empty join:** compare full library paths, including case and spaces. Do not match by basename.
- **Search unavailable:** verify the active release pointer, worker, SQLite and WASM assets. Directory browsing does not provide search.
- **Browser cannot play a file:** check the container and codec. The incoming processor can prepare MOV derivatives before publication.
