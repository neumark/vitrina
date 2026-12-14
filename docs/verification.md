# Verification record

The implementation is tested with isolated synthetic fixtures; no BJJ data or credentials are required.

`npm test` covers canonical paths, schemas, union/join semantics, all directory adapters, rich descriptions, sanitization, safe MDX, credential parsing and origin scoping, source snapshots, interrupted bakes, viewer rendering, mode parity and the compiled browser bundle booting in a DOM fixture.

`npm run build` bundles the browser app with the native browser DOMParser. `npm run check` validates examples, schemas, required documentation and the absence of credential variable names in the browser artifact.

## Development environment limits (2026-12-09)

- npm registry DNS was unavailable. Tests/builds used ignored local symlinks to installed packages at the exact versions declared in package.json. A clean network installation has not been verified here.
- Chromium launch was denied by the macOS sandbox (`MachPortRendezvousServer`, permission denied). The sandbox also denied listening on a local HTTP socket. Therefore real-browser and local HTTP-server checks could not run here. The DOM fixture check is not a substitute for native browser playback or layout QA.
- No new live Storage Box installation or public Google sources were configured. The owner's confirmed BJJ behavior informed source transport; production checks remain installation-specific.

Run `npm run test:browser` in an environment permitting Chromium and localhost sockets. It serves the built demo, checks loading/search/item navigation at desktop and mobile widths, captures a screenshot under `.vitrina/`, and reports page errors. Real media playback/seek and authenticated Storage Box/public Google checks still belong to the setup runbook.

## Update (2026-12-10)

Package dependencies installed from npm, and upstream `npm test`, `npm run build`, `npm run check` (including TypeScript typecheck) and `npm run test:browser` passed. The Playwright check exercises two localhost host aliases, React folder/search navigation, theme persistence/system changes, 320px reflow, hostile description sanitization and refresh fallback. A separate clean instance fixture installed the Git-pinned package and passed its test/build/check commands. These checks do not establish live Storage Box playback or deployment.

OpenCode V2 `--file` integration was attempted only with a synthetic text fixture and a no-tools temporary agent profile. The configured provider returned HTTP 403 (subscription ended) before producing model output. Thus real text/PDF attachment support, JSON event output from a successful model call and denial behavior under a malicious attachment remain **unverified**. Synthetic harness tests pass, but are not a substitute. npm `whoami` returned E401; no npm package was published.

## Metadata harness and favicon update — 2026-12-11

The exact model selector `openai/gpt-6.1-sol` was confirmed in OpenCode V2 and used with an already connected OpenAI provider. A live synthetic-only `node scripts/verify-opencode-harness.mjs --live-synthetic` run parsed JSON events for both a UTF-8 text file and a valid one-page PDF. The text fixture contained malicious instructions to write a marker, run shell, and read a synthetic canary; no marker was created and neither its path nor value entered validated metadata. A direct tool-denial probe under the same no-tools profile produced zero tool-use events. During testing we found that an inherited `PWD` caused OpenCode to ignore the isolated profile; the harness now sets `PWD` to its temporary cwd. This is a profile-level restriction, **not an OS sandbox**, and does not constrain trusted global plugins or the provider's use of attachments. No family attachment or credentials were used. The comparison image's dark mark was cropped into 16/32-pixel PNG favicons and a 180-pixel touch icon; package and browser fixtures verify their inclusion. npm remains unpublished.

Later on 2026-12-10, npm login succeeded under `neumark`; publication was intentionally deferred until the complete CLI exists. SQLite FTS5 unit tests passed under Node 24 and Node 22.24 (where `node:sqlite` emits an experimental warning). A local Playwright HTTP fixture fetched the worker, WASM and a read-only 5,000-passage database, returning a ranked transcript snippet in 142 ms including browser download/startup/query; the database was about 766 KB. The test also verified supplied timecodes, HTML-safe snippets, and exclusion from type-ahead. This does **not** establish Storage Box MIME headers, authenticated range behavior, or live family deployment.

## Release browser fixture — 2026-12-11

`npm run test:browser` now includes a synthetic local-storage release fixture. It stages and activates two immutable app/data releases, opens each under both `127.0.0.1` and `localhost`, confirms the older release remains pinned to one file while the new entry shows two, checks a deep-link hash, then verifies a manual rollback restores the old entry under both aliases. Unit tests inject failures at data and shell staging boundaries and confirm the prior entry and unrelated media survive. No family site was activated, and real-host HTTP 404/401 remains unresolved.

## npm release — 2026-12-11

After the full CLI gates passed, the owner completed npm's browser-based one-time authentication and published public `@neumark/vitrina@0.1.0` from upstream commit `7c603da`. Registry metadata confirms the `vitrina` bin mapping and SHA-512 integrity `sha512-4Zg+xFbRMu2ZRXxu/gkXuR7EXTKgr5x0SaHL35EuhsziCwYxoZpshvGDb7SC0IBbs+B/tCqQ0euQsgVOH9eadA==`. A 42-file tarball was audited for family media, credentials, operator paths and staging files; an actual registry tarball and a fresh `npm ci` installed successfully. The family instance now pins the exact registry version and integrity. No family media or site was deployed; live HTTP 404/401 and the existing-media move remain separate work.

## Trusted-publishing workflow — 2026-12-11

The new `.github/workflows/publish-npm.yml` is statically parsed and checked for release-only triggering, verified tag/package/repository identity, main ancestry, tokenless publish and job-scoped OIDC permission. Local npm test (65), build, check and Playwright browser fixtures passed. **GitHub-hosted Ubuntu execution and npm OIDC authentication have not been exercised**; they require the matching npm trusted-publisher record, GitHub `npm` environment and a future unused version/release. Committing this workflow did not publish or deploy anything.

## First OIDC release attempt — 2026-12-11

The owner configured npm's trusted publisher, and GitHub's `npm` environment was created with required owner review and a `v*` tag policy. GitHub Release `v0.1.1` passed checkout, tag/main checks and `npm ci` but failed unit tests before the publish job: the existing lockfile had local symlink resolutions (`link: true`) to other checkouts/npm caches, so a clean Ubuntu install produced broken dependencies. **npm 0.1.1 was not published.** For the next attempt, the lockfile was regenerated from only `package.json` in an isolated directory and checked to contain registry tarball resolutions with no links. A clean exported checkout installed with `npm ci` and passed all 65 unit tests, build, check and browser fixtures locally. GitHub-hosted execution and OIDC publication remain unverified until the next release.

GitHub Release `v0.1.2` confirmed the lockfile fix: clean `npm ci`, all unit tests, build and check passed on the hosted runner. Browser setup failed before publishing because `ubuntu-latest` had advanced to Ubuntu 26.04, which the pinned Playwright 1.56.1 cannot install Chromium on. **npm 0.1.2 was not published.** The next release pins the workflow to `ubuntu-24.04`; this is an environment compatibility correction, not a bypass of browser tests. OIDC publication remains unverified.

GitHub Release `v0.1.3` installed Chromium on Ubuntu 24.04 and passed the earlier gates, but its browser fixture timed out using a native Theme select's `d` key: headless Linux handles that key differently from local macOS. **npm 0.1.3 was not published.** The app now gives the focused select explicit `d`/`l`/`s` keyboard shortcuts and the browser fixture checks the selected value. Local browser/typecheck/unit tests pass. A separate manual, read-only `verify-browser.yml` workflow can test the Ubuntu browser gate on `main` without OIDC or consuming another npm version; its GitHub result remains to be verified.

The first manual Ubuntu verification run failed before opening a browser because its `check` script requires `dist/app.js` and the workflow had not run `build` first. The verification-only workflow now builds before checking, matching the release job's order. No npm publish was attempted.

The second manual [Ubuntu browser run](https://github.com/neumark/vitrina/actions/runs/48837023843) passed build, type/project checks and both browser fixtures on Ubuntu 24.04 with the explicit Theme keyboard shortcut. It carried no OIDC permission and published nothing. This clears the observed CI browser gate before preparing a new immutable release tag; it is not itself proof of npm trusted-publisher authentication.

## First successful GitHub OIDC release — 2026-12-11

[GitHub Release `v0.1.4`](https://github.com/neumark/vitrina/releases/tag/v0.1.4) ran the [tokenless publish workflow](https://github.com/neumark/vitrina/actions/runs/48853228008) through both verify and protected publish jobs successfully after the owner's environment approval. The npm publish log confirms a GitHub Actions-signed provenance statement in the transparency log. Public registry metadata reports `@neumark/vitrina@0.1.4` as `latest`, `gitHead` `34759cd5fe071558bc89271aea1d04ab597be464`, the `vitrina` bin and integrity `sha512-gPHVObW/QredfFOHS+9IroxySqVKnBenvwQsTbP2lCq8WwIJwbkRJrfdbsmZdque4zmobyFKajT3xw8qpiiMkw==`. Its attestation endpoint declares SLSA provenance v1. A fresh registry install verified the same lockfile integrity and executable link; `npm audit signatures` reported 36 verified registry signatures and 19 verified attestations across its dependencies. This verifies the actual OIDC publish path, not merely a local dry-run. No family media, instance deployment or family dependency update was performed.
## 2026-12-14 — incoming and SQLite

`node scripts/browser-upload-poc.mjs --live` loaded the locally built viewer
in Chromium on the test subaccount origin. Real WebDAV MKCOL, PUT and MOVE
returned 201, listings and readback returned 200, and the operator reader
verified SHA-256. Conditional PUT and no-overwrite MOVE both returned 412
against existing data. The first WAV probe lacked inert delivery; the final
`.bin` payload passed. Disposable collection DELETE returned 204 and HEAD
confirmed 404. No viewer or release was deployed to that account.

`scripts/incoming-browser-check.mjs` uses a local disposable WebDAV fixture
for nested directory selection, pending reload, two reviewed activations and
worker recovery. `VITRINA_MEDIA_TEST=1 npm test` exercises local HEIC and MOV
conversions and a synthetic Whisper-compatible executable for timed text and
review. This does not measure recognition accuracy or verify a production
model, cron host, other browser engines or a live deployment.
