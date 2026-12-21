# Vitrina

A static media library for Hetzner Storage Box. Commit OKF Markdown in Git and publish a SQLite index for browsing and search. [Browser uploads](docs/incoming.md) go to a collection’s `incoming/` queue for offline processing.

**Upgrading?** See [Upgrade an instance](docs/setup.md#upgrade-an-instance). From 0.3.0, migrate any Google Sheet or Doc sources to committed Markdown first; see [Migrate and enable](docs/incoming.md#migrate-and-enable).

## Quickstart: install on Hetzner Storage Box

Use [subvolume SSH](docs/setup.md#storage-box-ssh)
for password-free operator access, including [deleting a collection](docs/incoming.md#delete-a-collection).
The following quickstart uses the older WebDAV transport.

**We recommend the headless installer for new instances.** Run `vitrina init` in the terminal to create a local Git repository, then preview and activate the deployment. You can open the browser admin later.

You’ll need Node.js 22+, npm, Git and a [Storage Box subaccount](https://docs.hetzner.com/storage/storage-box/access/access-overview/) with HTTPS directory listings and write access. This example serves the library from `/` and the viewer from `/vitrina/`.

1. **Save `settings.json`** in the parent directory of the new instance. Change the site name as desired. The example pins the [v0.7.0 viewer archive](https://github.com/neumark/vitrina/releases/tag/v0.7.0) by SHA-256.

   ```json
   {
     "config": {
       "version": 1,
       "site": { "name": "My library", "basePath": "/vitrina/" },
       "libraryUrl": "/",
       "directorySources": [{ "id": "storage", "type": "apache", "url": "/" }],
       "inventory": "storage"
     },
     "viewer": {
       "tag": "v0.7.0",
       "sha256": "8750f905dfb74d81ddec8b6482b14905bfcedab70f1aa3100a3cd3e26c557ac7"
     }
   }
   ```

2. **Create the instance.** Enable [WebDAV](docs/setup.md#storage-box-webdav) on the subaccount. From the directory containing `settings.json`, preview the files, then create the project:

   ```sh
   npx @neumark/vitrina@0.7.0 init --directory ./my-library --settings settings.json
   npx @neumark/vitrina@0.7.0 init --directory ./my-library --settings settings.json --apply
   cd my-library
   mkdir -p .vitrina
   ```

3. **Connect the Storage Box.** Fill in the username and password in the generated, ignored `.env`. Create `.vitrina/operator.json` with your subaccount URL, including the trailing slash:

   ```json
   {"storage":{"type":"webdav","url":"https://YOUR-SUBACCOUNT.your-storagebox.de/"}}
   ```

   For other SSH servers, use `{"storage":{"type":"rsync","remote":"YOUR-SSH-ALIAS:my-library","sshPort":22}}` instead. Set the alias and directory to the same library served over HTTPS.

4. **Check access and prepare the release.** Replace `YOUR-SUBACCOUNT` below. An empty library is valid. Review the staged files before committing; `refresh` indexes the committed `library/` Markdown, downloads and verifies the viewer, and builds the SQLite catalog.

   ```sh
   npm run check
   npx --no-install vitrina doctor --base-url https://YOUR-SUBACCOUNT.your-storagebox.de/
   git add .agents .env.example .gitignore AGENTS.md config.json library package*.json viewer-release.json
   git diff --cached --stat
   git commit -m "Initialize Vitrina library"
   npm run refresh
   npm run deploy -- --activate
   ```

5. **Activate and verify.** Check the preview destinations, then confirm in the terminal. For automation, append `--review REVIEW_DIGEST` using the preview's `review` value.

   ```sh
   npm run deploy -- --activate --apply
   ```

   Open `https://YOUR-SUBACCOUNT.your-storagebox.de/vitrina/index.html` and sign in at the browser prompt. Check that `/` still lists the library and open a sample file if available.

### Optional browser admin

From the instance directory, run `npm run admin` (or `vitrina admin` with the CLI on your PATH) and keep the terminal running. In Chrome, choose **See what it offers**, allow local network access, then review the actions and choose **Allow**. Choose the [opening collection](docs/configuration.md#display-case) in the display case. The standard immediately.run editor opens from the platform menu. Edits you run in this session can use the same [local companion](specs/installation-and-viewer.md#local-companion-boundary) until you disconnect.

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
npm install --save-exact @neumark/vitrina@0.7.0
npx --no-install vitrina check --config config.json
npx --no-install vitrina build --config config.json --out dist
```

`build` resolves application assets from the installed package and the config/output paths from the instance directory. The CLI also provides read-only `doctor`, `snapshot` and local `bake`. `index` prepares a local catalog release; `deploy` is a dry-run by default, stages immutable app/data with `--apply`, and switches the live entry only with the additional `--activate` flag. Pin an exact published version or reviewed Git commit; an uncommitted local checkout is not an installable release.

Version `0.7.0` adds [collection deletion with local backup](docs/incoming.md#delete-a-collection), interactive approval for reviewed operations, and Storage Box operator access over rsync and SFTP. See the [setup runbook](docs/setup.md#upgrade-an-instance) to upgrade an existing instance.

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

`operator.storage` in the instance config supplies the transport, e.g. `{"type":"rsync","remote":"media-server:my-library","sshPort":22}` or a local test/mounted root `{"type":"local","root":"/path/to/storage"}`. For Storage Box, use a subaccount WebDAV override and [subvolume-only SSH key for incoming uploads](docs/incoming.md). Dry-run makes no writes; apply verifies the media and stages sidecar/ancestor OKF edits under the instance's `library/`. It **does not publish the Markdown or refresh a catalog**; those are separate reviewed steps. A conflicting media destination or handwritten concept stops the operation. The local transport requires atomic hard-link support and fails otherwise. Never use a mounted box as a required family viewing path.

Keep machine-specific mount paths and harness commands in an ignored instance `.vitrina/operator.json` containing only `storage` and/or `agentHarness`; it overrides those keys in tracked `config.json` for `metadata`, `upload`, `index` and `deploy`, but cannot override the reviewed organization policy. Pass `--operator-config PATH` for an explicit JSON override. Never put credentials there: Storage Box HTTP credentials belong only in ignored `.env`. The package build does not read the override and strips all operator settings from browser config.

After reviewed OKF publication, prepare a complete release locally without needing an SMB mount:

```sh
npx --no-install vitrina index --config config.json --out dist/data --dry-run
npx --no-install vitrina index --config config.json --out dist/data
```

`index` inventories storage and joins it to the committed `library/` Markdown. It writes immutable SQLite data and compatibility artifacts locally, then updates the staged pointer. The viewer never searches those JSON artifacts. Use `fullText.transcripts: true` to include reviewed transcript passages.

`vitrina deploy --config config.json --out dist` is a read-only remote dry-run listing exact immutable app/data destinations. `--apply` uploads and verifies only those versioned assets, leaving the live page unchanged. `--apply --activate` additionally publishes a tiny host-neutral `/vitrina/index.html` entry point **last**; each immutable app config points to its own immutable data pointer, so a prior app does not silently load a new incompatible catalog. The activation rechecks the previous entry and attempts to restore it if verification fails. It requires `site.basePath`; a legacy instance may use `--app-path` for staging but not activation. Do not treat staging alone as deployment. No family site activation has been performed. The remote transport uses `operator.storage` without a required SMB mount or `--delete`.

After a successful activation, the result records `previousAppId` when the prior entry was a Vitrina release. `vitrina rollback --config config.json --app-id HEX24` is a read-only check of the retained app, pinned data and release hashes; `--apply` switches the entry back only after verification. Both release directories remain in place. Synthetic Playwright tests open old and new releases and the rollback under two host aliases. This is not a substitute for checking authenticated playback on a real Storage Box site.

`index` reads only committed Markdown; review and commit new OKF before building a release. `deploy --apply --activate` rechecks tracked Markdown against the reviewed remote baseline, publishes changed notes leaf-first, then switches the live entry page last. `--apply` without activation stages only immutable assets and does not publish OKF. Concurrent remote editors can still race a compare-before-write; a drift error stops activation for reconciliation. The family can also use its separate `scripts/publish-okf.mjs` for a reviewed metadata-only update.

## Set up your library

Give your coding agent [the setup runbook](docs/setup.md), [configuration reference](docs/configuration.md), and [organization guide](docs/organization.md). The accepted design is in [SPEC.md](SPEC.md); implementation work is tracked in [Dibber tickets](tickets/).

Copy `examples/storagebox.config.json` to your own `config.json` and replace the example URLs and source IDs. Configure [Storage Box SSH](docs/setup.md#storage-box-ssh) in the ignored operator file. Only legacy HTTP credentials belong in **gitignored `.env`**. Never execute it or run `source .env`.

```sh
npm run vitrina -- check --config config.json
npm run vitrina -- doctor --config config.json --base-url https://YOUR-HOST/
npm run build -- --config config.json
```

`check` validates config and the credential-file structure without making requests. `doctor` performs read-only source loading and reports errors and record counts. Neither command prints credentials. Source URLs in config must be reachable over HTTP(S); the local config file's directory does not change remote URL resolution. Relative source URLs resolve against `config.json` next to `site.url`.

For a site reached through multiple hostnames, configure `site.basePath` (for example `/vitrina/`) and a same-origin `libraryUrl` path (for example `/`) instead of fixed hostnames. The browser resolves them against its current origin. Offline `doctor`, `snapshot` and `bake` need an explicit fetch origin, e.g. `--base-url https://YOUR-HOST/`; the baked catalog stores same-origin description and localized asset links as root-relative URLs so one release can serve both aliases. A deliberately external absolute `libraryUrl` remains external.

The `--config` build writes the installation config to `dist/config.json` and removes the demo-only files. A build without `--config` installs the demo. Keep your media separate from this build output. Follow the runbook to place the app where it cannot mask an Apache listing.

The React app supports system, light and dark themes with a saved preference. Legacy `site.colors` (`background`, `text`, `accent`) customizes light mode; use `site.colors.light` and `site.colors.dark` objects for separate validated palettes. Background/text and accent contrast must remain readable. Leave `site.colors` out to use the built-in palette; the lit case on the home page and the objects on the shelves keep their own colours. The typeface, Schibsted Grotesk, is embedded in `style.css` under the SIL Open Font License. The 16/32-pixel favicons and touch icon isolate the dark mark from the owner's `logo.jpeg` comparison; the full comparison graphic is not packaged.

The home page shows one collection at a time in a lit display case, then a shelf for each of the first few collections. The case shows collections with the most kinds of files first, and only the case loads real photos and video frames; everywhere else a drawn object stands for each kind of file. **Collections** lists every folder that holds files, grouped by top-level folder. Names and introductions come from the first heading and opening paragraph of each folder's committed `index.md`, or the folder name when there is none. “All files” and global search stay flat and include metadata-free items. Search can be narrowed by kind of file and, where transcripts are indexed, to spoken words or to titles and notes. Folder-scoped search is labeled, shareable and offers a “Search all files” escape; no Storage Box folders are created or renamed by browsing.

## Browser contributions

To [import a local collection](docs/incoming.md#import-a-local-folder), preview `vitrina import-folder ~/Pictures/Reunion --directory /family-events` and add `--apply` to publish it. The source folder stays local.

From a prepared instance, run `vitrina process-incoming --dry-run` to list uploads, then `vitrina process-incoming` to convert, commit OKF, rebuild SQLite, publish and clean up verified inputs. See [the incoming runbook](docs/incoming.md#automatic-publication) for rsync setup, the separate review workflow and recovery. The **Add files** control appears only in unfiltered physical directory views. Pending files are visible there before they are searchable.

## Formats and checks

Versioned schemas live in [schemas/](schemas/). An installation can replace the default metadata schema and map its own properties to UI title, summary, tags, filters and sorting. See [configuration](docs/configuration.md) for all adapters and formats.

```sh
npm test
npm run build
npm run check
npm run test:browser
```

The browser check uses Playwright Chromium (`npx playwright install chromium` if needed). See [verification](docs/verification.md) for what was run in the development environment and what remains an installation smoke test.

MIT licensed.
