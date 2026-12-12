# Vitrina

A configurable media library for Hetzner Storage Box. Contributors upload with SFTP or WebDAV; viewers browse, search and play files in a static app. Configure Apache listings, public Google Sheets, JSON subtree manifests or OKF indexes as inventories, then add descriptions from Google Docs, sidecars or JSON.

## Quickstart: install on Hetzner Storage Box

**Release status:** The public wizard requires an [application-neutral immediately.run connection](specs/installation-and-viewer.md#local-companion-boundary), an installer release and a published viewer archive. The earlier [production pilot](docs/setup.md#production-pilot) used a Vitrina-specific host change and is not the public installation path. The current npm package (`0.1.4`) does not have `install`.

1. **Prepare the Storage Box.** Enable HTTPS access to the library and configure SSH/rsync write access to the same directory ([Hetzner access guide](https://docs.hetzner.com/storage/storage-box/access/access-overview/)). Have the HTTPS URL and an SSH alias ready. On your computer, use Node.js 22+, npm, Git, rsync, and Chrome.
2. **Create a local instance.** Once the installer is released, run the following from the parent of a new or empty project directory. Keep the terminal running, confirm the companion connection for the displayed wizard in immediately.run, and allow Chrome's local network permission.

   ```sh
   npx @neumark/vitrina install --directory ./my-library \
     --base-url https://YOUR-SUBACCOUNT.your-storagebox.de/
   ```

   Enter the site name, keep `/vitrina/` as the app directory and `/` as the library directory if your files are at the root, and enter the tag and SHA-256 published with [`vitrina-viewer.zip`](https://github.com/neumark/vitrina/releases). Choose **Review local setup**, then **Request install**. Review the exact changes in the terminal and type `install` there to create the local Git project.
3. **Connect your instance.** Edit the generated, ignored `.env` locally using `.env.example` as the template. Put the HTTPS username and password there. Configure the separate write transport in an ignored `.vitrina/operator.json`:

   ```json
   {"storage":{"type":"rsync","remote":"storagebox:my-library","sshPort":23}}
   ```

   To keep the transport in `config.json` instead, put the same object under `operator`. Replace the alias and directory with your own SSH destination. It must point to the same library as the HTTPS URL. Commit the reviewed instance files, including `library/index.md` and `viewer-release.json`; keep credentials and media out of Git. In the wizard, run **Check read access** and **Check inventory transport**. An empty inventory is valid; upload a sample file first if you want to test browsing and playback.
4. **Install the viewer.** Choose **Prepare viewer and catalog** to download and verify the pinned archive and build the local SQLite catalog. Choose **Review activation**, check the listed destinations, then **Request deploy**. Check the target and exact paths in the terminal and type `deploy` there. The app entry page switches after the release files are in place.
5. **Verify the live site.** Open `https://YOUR-SUBACCOUNT.your-storagebox.de/vitrina/index.html` (or your chosen app path) and sign in using the browser's Storage Box prompt. Check the listing at `/` and, if you uploaded a sample, open it from the viewer and try its direct link. To reopen the wizard later, run `npm run admin -- --base-url https://YOUR-SUBACCOUNT.your-storagebox.de/` from the instance directory.

**Reinstalling on an emptied Storage Box?** Keep the existing instance Git repo and open it in [admin mode](docs/setup.md#reinstall-an-existing-instance) rather than scaffolding over it. Restore any media you want in the catalog before preparing the release. The backup may contain old generated app and catalog files; leave those out of the media restore.

## Try the demo

Requires Node.js 22 or newer and npm.

```sh
npm install
npm test
npm run build
python3 -m http.server 8000 --directory dist
```

Open `http://localhost:8000/`. The demo includes a generated one-second audio tone, with no private recordings or external media dependencies. Its config assumes port 8000.

## Use the installable CLI

The upstream package exposes a `vitrina` executable. An instance can install the published, pinned package (or a reviewed Git ref for development), then run its local binary without copying Vitrina's `src/`, `web/` or `schemas/`:

```sh
npm install --save-exact @neumark/vitrina@0.1.4
npx --no-install vitrina check --config config.json
npx --no-install vitrina build --config config.json --out dist
```

`build` resolves application assets from the installed package and the config/output paths from the instance directory. The CLI also provides read-only `doctor`, `snapshot` and local `bake`. `index` prepares a local catalog release; `deploy` is a dry-run by default, stages immutable app/data with `--apply`, and switches the live entry only with the additional `--activate` flag. Pin an exact published version or reviewed Git commit; an uncommitted local checkout is not an installable release.

This checkout includes `vitrina install-skills` and the headless installer. The published 0.1.4 CLI does not include them. See the [1.0 installation and viewer design](specs/installation-and-viewer.md) and [setup runbook](docs/setup.md#headless-installer). The broader converter, transcription and search workflows in the [agent skills spec](specs/agent-skills.md) remain tracked by VIT-32–VIT-39.

Future npm releases use [GitHub OIDC trusted publishing](docs/publishing.md). The workflow requires matching npm package-side trust settings and an approved GitHub Release; committing it does not publish a version.

`metadata` prepares a reviewable proposal without uploading anything:

```sh
npx --no-install vitrina metadata --config config.json --file '/path/photo.jpg' --tag Family --out .vitrina/proposal.json
npx --no-install vitrina metadata --config config.json --file '/path/letter.pdf' --message 'Describe only what the letter says'
npx --no-install vitrina metadata --config config.json --file '/path/clip.mp4' --transcript '/path/clip.txt'
```

Images/videos use only filename and explicit flags by default; they do not infer dates or contents. Text documents/PDFs and videos with a **supplied** transcript invoke an agent harness. The default is OpenCode V2 `opencode run --standalone --model openai/gpt-6.1-sol --agent vitrina-metadata --format json`; the CLI creates a temporary no-tools agent profile and isolated working directory, sets the child `PWD` to that directory so OpenCode actually loads the profile, strips Storage Box credential environment variables, and may send the attachment to your configured model provider. This profile restricts OpenCode tools, not arbitrary trusted global plugin code or the provider's handling of attached content. A transcript path does not generate a transcript. Configure a different trusted harness in instance `config.json` with `operator.agentHarness`, for example `{"command":["my-metadata-adapter"],"protocol":"json-stdio","timeoutMs":120000}`. The custom adapter receives `{file,prompt}` JSON on stdin and must return only `{title?,summary?,tags?}` JSON on stdout; it is **not** sandboxed by the OpenCode profile. Review factual claims before writing sidecars. Verify your provider and PDF attachment support before relying on live content analysis.

If you already have the title/tags and a supplied transcript, pass `--no-agent` to prepare deterministic metadata without sending the transcript to a model. This does not transcribe or analyze the file; the transcript is preserved for a later reviewed sidecar.

After reviewing the proposal, preview and explicitly apply an upload:

```sh
npx --no-install vitrina upload --config config.json --proposal .vitrina/proposal.json --directory /family-events/reunion
npx --no-install vitrina upload --config config.json --proposal .vitrina/proposal.json --directory /family-events/reunion --apply
```

`operator.storage` in the instance config supplies the transport, e.g. `{"type":"rsync","remote":"storagebox:my-library","sshPort":23}` or a local test/mounted root `{"type":"local","root":"/path/to/storage"}`. Dry-run makes no writes; apply verifies the media and stages sidecar/ancestor OKF edits under the instance's `library/`. It **does not publish the Markdown or refresh a catalog**; those are separate reviewed steps. A conflicting media destination or handwritten concept stops the operation. The local transport requires atomic hard-link support and fails otherwise. Never use a mounted box as a required family viewing path.

Keep machine-specific mount paths and harness commands in an ignored instance `.vitrina/operator.json` containing only `storage` and/or `agentHarness`; it overrides those keys in tracked `config.json` for `metadata`, `upload`, `index` and `deploy`, but cannot override the reviewed organization policy. Pass `--operator-config PATH` for an explicit JSON override. Never put credentials there: Storage Box HTTP credentials belong only in ignored `.env`. The package build does not read the override and strips all operator settings from browser config.

After reviewed OKF publication, prepare a complete release locally without needing an SMB mount:

```sh
npx --no-install vitrina index --config config.json --out dist/data --dry-run
npx --no-install vitrina index --config config.json --out dist/data
```

`index` reads the configured physical storage via SSH/rsync (or a local test transport), joins Git-owned OKF, and strictly fails on missing child indexes or incomplete inventory. It writes versioned `catalog.json`, `browse.json`, `suggestions.json`, optional `fulltext.sqlite`, and a local `data/current.json` pointer last; it also sets `catalogUrl` in staged `dist/config.json`. It **does not upload or activate** any of these assets. Direct media and unindexed files remain in the physical inventory. The current CLI supports this family-style physical+OKF composition; other source combinations remain supported by the older `bake` command.

`vitrina deploy --config config.json --out dist` is a read-only remote dry-run listing exact immutable app/data destinations. `--apply` uploads and verifies only those versioned assets, leaving the live page unchanged. `--apply --activate` additionally publishes a tiny host-neutral `/vitrina/index.html` entry point **last**; each immutable app config points to its own immutable data pointer, so a prior app does not silently load a new incompatible catalog. The activation rechecks the previous entry and attempts to restore it if verification fails. It requires `site.basePath`; a legacy instance may use `--app-path` for staging but not activation. Do not treat staging alone as deployment. No family site activation has been performed. The remote transport uses `operator.storage` without a required SMB mount or `--delete`.

After a successful activation, the result records `previousAppId` when the prior entry was a Vitrina release. `vitrina rollback --config config.json --app-id HEX24` is a read-only check of the retained app, pinned data and release hashes; `--apply` switches the entry back only after verification. Both release directories remain in place. Synthetic Playwright tests open old and new releases and the rollback under two host aliases. This is not a substitute for checking authenticated playback on a real Storage Box site.

`index` refuses untracked `library/*.md` in a Git instance, so review and stage new OKF before building a release. `deploy --apply --activate` rechecks tracked Markdown against the reviewed remote baseline, publishes changed notes leaf-first, then switches the live entry page last. `--apply` without activation stages only immutable assets and does not publish OKF. Concurrent remote editors can still race a compare-before-write; a drift error stops activation for reconciliation. The family can also use its separate `scripts/publish-okf.mjs` for a reviewed metadata-only update.

## Set up your library

Give your coding agent [the setup runbook](docs/setup.md), [configuration reference](docs/configuration.md), and [organization guide](docs/organization.md). The accepted design is in [SPEC.md](SPEC.md); implementation work is tracked in [Dibber tickets](tickets/).

Copy `examples/storagebox.config.json` to your own `config.json` and replace the example URLs and source IDs. Store the Storage Box credentials in a **gitignored `.env`**, using `.env.example` as the template. The file is parsed as data; never execute it or run `source .env`.

```sh
npm run vitrina -- check --config config.json
npm run vitrina -- doctor --config config.json
npm run build -- --config config.json
```

`check` validates config and the credential-file structure without making requests. `doctor` performs read-only source loading and reports errors and record counts. Neither command prints credentials. Source URLs in config must be reachable over HTTP(S); the local config file's directory does not change remote URL resolution. Relative source URLs resolve against `config.json` next to `site.url`.

For a site reached through multiple hostnames, configure `site.basePath` (for example `/vitrina/`) and a same-origin `libraryUrl` path (for example `/`) instead of fixed hostnames. The browser resolves them against its current origin. Offline `doctor`, `snapshot` and `bake` need an explicit fetch origin, e.g. `--base-url https://YOUR-HOST/`; the baked catalog stores same-origin description and localized asset links as root-relative URLs so one release can serve both aliases. A deliberately external absolute `libraryUrl` remains external.

The `--config` build writes the installation config to `dist/config.json` and removes the demo-only files. A build without `--config` installs the demo. Keep your media separate from this build output. Follow the runbook to place the app where it cannot mask an Apache listing.

The React app supports system, light and dark themes with a saved preference. Legacy `site.colors` (`background`, `text`, `accent`) customizes light mode; use `site.colors.light` and `site.colors.dark` objects for separate validated palettes. Background/text and accent contrast must remain readable. The 16/32-pixel favicons and touch icon isolate the dark mark from the owner's `logo.jpeg` comparison; the full comparison graphic is not packaged.

The home page shows literal collection folders derived from the complete catalog, with child-folder counts and breadcrumbs. “All files” and global search stay flat and include metadata-free items. Folder-scoped search is labeled, shareable and offers a “Search all files” escape; no Storage Box folders are created or renamed by browsing.

## Choose membership explicitly

```json
{"op":"join","base":"storage","enrich":["sheet"]}
```

This keeps only files listed by `storage`, adding matching Sheet fields. Missing rows are fine; Sheet-only paths are ignored.

```json
{"op":"union","sources":["storage","sheet"]}
```

This includes paths from either source. A Sheet-only entry can be stale; Vitrina does not issue a HEAD request for every file. Detailed descriptions never create inventory entries.

Later sources override explicitly supplied metadata fields; arrays replace and nullable nulls clear. The first available detailed description wins. Sidecars append their suffix: `lesson.mp4.md`, not `lesson.md`.

## Snapshot a source or bake everything

```sh
npm run vitrina -- snapshot --config config.json --source sheet --out dist/data/sheet.json
npm run vitrina -- bake --config config.json --out dist/data
```

A source snapshot is selected with `load: "snapshot"` and `snapshotUrl` on that source; the rest of the site can remain dynamic. `snapshot` always reads the original live source definition, so retain its URL or Sheet ID in config.

A full bake writes `data/releases/<id>/catalog.json`, localized description images, and `data/current.json`. Set `catalogUrl: "data/current.json"` in the deployed config to use it. If needed, pass `--public-url https://YOUR-HOST/vitrina/data/` to the bake command. The default is `data/` next to `site.url`. Files are read at their existing media URLs; videos are never copied into the app build.

When `fullText: { "transcripts": true }` is configured, bake also emits a release-bound `fulltext.sqlite` with FTS5 passages from descriptions and supplied transcripts. It requires a Node runtime with `node:sqlite` at bake time. The browser loads SQLite WASM and the database **only after a submitted search**; ordinary browsing and compact type-ahead do not fetch transcript text. The packaged build includes the worker, WASM and its license; deploy all three alongside the app and the immutable data release. Search snippets are rendered as text and supplied timecodes can seek without autoplay. A complete inventory and pointer/asset publication are separate deploy responsibilities.

A failed bake preserves the previous pointer. `--allow-degraded` permits missing enrichments/descriptions with diagnostics; inventory failures always stop publication. Upload immutable release directories first and the pointer last. The CLI writes local artifacts; deployment to your Storage Box remains an explicit SFTP/WebDAV operation.

## Formats and checks

Versioned schemas live in [schemas/](schemas/). An installation can replace the default metadata schema and map its own properties to UI title, summary, tags, filters and sorting. See [configuration](docs/configuration.md) for all adapters and formats.

```sh
npm test
npm run build
npm run check
npm run test:browser
```

The browser check uses Playwright Chromium (`npx playwright install chromium` if needed). See [verification](docs/verification.md) for what was run in the development environment and what remains an installation smoke test.

MIT licensed. The architecture and Google-source integration patterns derive from the owner's BJJ app; Vitrina contains no BJJ-specific config or recordings.
