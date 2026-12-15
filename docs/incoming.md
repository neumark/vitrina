# Browser contributions and scheduled processing

Use the CLI and viewer from the same revision. An existing immutable app keeps
its old behavior until the new viewer and data are activated together.

## Migrate and enable

1. Export wanted Sheet rows and published Doc sections to UTF-8 OKF Markdown,
   keyed by full library path. For example, link `birds.mp4.md` from
   `library/Trips/index.md`, set `type: Video` and `resource: birds.mp4` in its
   YAML frontmatter, and put the description and optional `## Transcript`
   with `00:01 text` lines in the body. Link `Trips/` from `library/index.md`.
   Review and commit. Replace obsolete source definitions and snapshot
   references with the Apache example in `examples/storagebox.config.json`.
   Rebuild and compare paths, bare files, editions and search against the
   previous release. Never reuse staged JSON as a SQLite release.
2. Use a single operator checkout with a clean `library/`, Git author identity,
   ignored `.vitrina/` and `dist/`, and [operator storage](setup.md#storage-box-webdav).
   `vitrina incoming` is a read-only scan. Resolve unmanaged entries and any
   pre-existing `incoming/` collections before migration. This exact directory
   name at any depth is reserved. The command supports WebDAV and local
   filesystems (including a mounted library); rsync-only storage needs a
   WebDAV override for queue processing. Use the same storage root throughout.
3. Use trusted writers only. A shared writable login also grants direct WebDAV
   access outside the queue. The viewer has no separate upload credentials.
   Keep the app in `/vitrina/`, the library and app on the same HTTPS origin,
   and Apache directory indexes enabled. Keep `uploads` absent or false on
   read-only, cross-origin or unverified installations.
4. On a disposable test subaccount, from the source checkout with the test
   `.env`, run `npm run build` then `node scripts/browser-upload-poc.mjs --live`.
   This loads local demo assets in isolated Chromium, writes a random collection
   through the real Storage Box login and checks the upload, listing, conditional
   PUT, MOVE without overwrite, byte identity, binary serving and cleanup.
   Require `.bin` to be served as an attachment or `application/octet-stream`,
   and JSON as non-executable JSON. Verify these properties on the target host.
   If any check fails, leave uploads disabled. After verification set
   `"uploads": true` at the top level of the instance config. Prepare the viewer,
   index, review and activate as in [setup](setup.md).

## Submit

On the home page or inside a physical folder choose **Add files**, then **Choose files**
or **Choose a folder**. Verify the destination, names and sizes, then **Upload**.
The directory picker includes the selected folder name and hierarchy; empty
directories are not transferred. The entire selection is rejected if validation
fails. Limits per batch: 1,000 files, 16 path segments, 8 GiB per file, 32 GiB
total and a 1 MiB manifest. Supported input suffixes are in `src/incoming.mjs`;
the final format must also be allowed by the instance. Existing extensions
are preserved except HEIC/HEIF → JPEG and MOV → MP4.

`/Trips/incoming/<UUID>/files/Day 1/a.mov.bin` is the inert copy of
`Day 1/a.mov`. The final no-overwrite MOVE of `ready.json` submits the batch.
Cancelled partials are ignored. If confirmation is uncertain, use Retry on the
same batch or check the pending section before resubmitting. Pending and newly
discovered files are not search results. Search needs a valid SQLite release.
Refresh rechecks the current release and the current folder. To see a newly
activated release, reopen `/vitrina/index.html`.

## Run the worker

Prepare the matching viewer in `dist/` before publication. Install ImageMagick
with HEIC support for photos, FFmpeg and ffprobe for conversions. Run parsers
under a restricted operator account with disk and process quotas. To generate
transcripts locally, set `fullText.transcripts` to `true` for indexing and put
the following in ignored `.vitrina/incoming.json` (replace paths and digest):

```json
{"whisper":{"binary":"/opt/bin/whisper-cli","model":"/models/ggml-small.bin","sha256":"REPLACE_WITH_VERIFIED_MODEL_SHA256"}}
```

Without that policy no transcript is generated. The runner verifies the local
model and never downloads one. Missing tools, unsafe payloads or collisions
require operator attention. Review the conversion, especially color, orientation,
audio, subtitles and frame rate, before approving a derivative.

## Automatic publication

From the instance checkout, with a prepared viewer in `dist/`, a clean Git
index and committed `library/`, run:

```sh
vitrina process-incoming --dry-run
vitrina process-incoming
```

The first command lists ready browser batches, loose files, partial batches
and unmanaged entries. The second **publishes live**. It downloads the inputs,
converts media, adds `.md` sidecars and folder links, commits them locally,
rebuilds SQLite and activates the release. Push the Git commits separately.
Run only one publisher at a time. Use this workflow for trusted contributions
that don't need individual review.

For rsync, configure `operator.storage` in `config.json`, for example
`{"type":"rsync","remote":"storagebox:my-library","sshPort":23}`. Use an
SSH alias with noninteractive key access. With a WebDAV storage override in
`.vitrina/operator.json`, both transports must point at the same library:
rsync lists the tree and downloads selected files, while WebDAV verifies
the inputs, inventories the library, publishes and removes queue files.
Without an override, rsync and SSH handle both directions.

Loose uploads retain the hierarchy below each `incoming/` directory:
`/Trips/incoming/Day 1/film.MOV` becomes `/Trips/Day 1/film.mp4`,
`/incoming/photo.HEIC` becomes `/photo.jpg`, and `/Trips/incoming/a.pdf`
becomes `/Trips/a.pdf`. Instance destination restrictions still apply.
Use a `.uploading` suffix until the transfer is complete, then rename it.
Loose files form one batch; UUID browser batches require `ready.json`.
Conflicts stop processing without overwriting existing media.

After release verification, the worker checks the archived original,
published media and queued bytes before removing each input. Browser
manifests and status files remain. Local originals and receipts stay in
`.vitrina/incoming/`. Retry interrupted runs with the same command and
checkout. Reconcile any reported changes before retrying.

## Review before publication

For browser batches only, the original `incoming` command keeps manual
review and retains remote originals. Example crontab on the operator host,
with Node and media tools on `PATH`:

```cron
*/15 * * * * cd /path/to/instance && umask 077 && ./node_modules/.bin/vitrina incoming --apply
```

`--apply` validates and stages batches, including original copies, draft OKF
and transcript text, under `.vitrina/incoming/`. It updates advisory statuses.
Inspect the printed receipt and prepared files. Correct any `transcript-N.txt`
in the job directory and rerun preparation to regenerate notes and the review
digest. Review the **whole** draft, including ancestor indexes. With the
current digest for one approved batch:

```sh
vitrina incoming --apply --activate --review DIGEST
```

This transfers verified media without overwrite, fast-forwards the local Git
branch with the approved notes, builds a committed index, then stages and
activates the release. Push the resulting Git commits using your instance
workflow. Other batches can require fresh review after the base changes.
Do not run other release writers concurrently. A single-host lock prevents
overlapping incoming runs. A stale `.vitrina/incoming/lock` after a hard crash
requires verifying no process is active before removing the empty lock directory.

### Recovery for reviewed batches

Retry an interrupted approval with the same digest and staging directory.
The receipt binds input hashes, outputs, notes, config, Git and release bases.
If a base, remote file, or source changed, stop and reconcile manually. Do not
clear receipts or OKF baselines to bypass conflicts. Final media may be visible
as **Not yet indexed** before activation. Failed activation leaves the old
search release in place. After verification only pending status is retired.
Originals, remote batch files and local receipts are retained; archive verified
completed batches and abandoned partials under your own retention policy.
Keep receipts when pruning remote jobs. For rollback use the previous verified
app ID; this does not remove media or undo Git commits.
