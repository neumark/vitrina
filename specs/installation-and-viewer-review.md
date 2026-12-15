# Adversarial review: Vitrina 1.0 installation and viewer

2026-12-12. Review of the [1.0 design](installation-and-viewer.md) against the current Vitrina and immediately.run implementations. This is design review and proof tracking, not a production security audit.

| Failure case | Design correction and proof |
| --- | --- |
| The production host has no application-neutral local service API. CSP and the mediator reject a new REST path even after a valid pairing link. | Reuse the mediator for a platform-defined companion connection. Bind authorization to the exact running stage and keep Vitrina operations in the service. Test two distinct app/companion pairs on the same platform build. |
| A different app, a pasted locator or a stale tab attempts a deployment. | Strip locator from sandbox/navigation, bind calls to the selected bundle and use expiring local sessions and one-use confirmations bound to the plan. Test a sibling mount and stale/replayed approval. |
| A hosted UI could see a password entered into its own form; HTTPS and SSH checks also prove different permissions. | Enter secrets locally; expose only status. Auth scopes, redirects, preflight and the write-transport check must not forward those credentials. Check artifact/response/log contents in synthetic tests. |
| Installing over a live instance overwrites its skills, working tree or root entry. | Require distinct init/adopt modes, conflict preflight and explicit staging/activation. Run first against fixtures and then read-only against the existing family instance. Keep the current active entry recoverable before any activation. |
| A release tag or download changes, or an archive expands outside staging. | Pin and verify a separately trusted digest, then enforce extraction bounds, exact entries and version compatibility. Test a valid release and corrupted, oversized and maliciously structured inputs. |
| New SQLite is uploaded under an old app, or failed OKF publication is mistaken for an atomic rollback. | Version app and data together, switch only after verification, and record OKF writes separately. Probe retry and rollback after failures at upload, note publication and activation boundaries. |
| Existing file URL changes when it first joins a book or when a format is removed. | Keep file routes and stable object routes separate; select the requested member if available and report unavailable members. Do not choose identity by filename, case folding, title or default extension. |
| Two concepts claim a path, conflicting slugs exist, or one member crosses outside the library. | Validate before release generation; reject duplicates and uncontained links. Distinguish invalid concepts from legitimate missing storage files and preserve the previous active release on invalid input. |
| SQLite says it used `HEAD` while the index read staged/worktree content or deployment publishes a different tree. | Read a pinned commit's tree, record both IDs, and verify identical inputs at deploy. Test dirty, staged, unrelated commit and concurrent-edit cases. Git only explains OKF freshness; report storage scan time independently. |
| Initial SQLite startup is too slow or crashes on a large index; fallback floods the origin or reveals a misleading partial library. | Benchmark startup/size and worker memory using representative scale; bound fallback crawl; show the source locally. A valid empty index is authoritative. Never query Apache merely because one query has no hits. |
| A plugin throws or attempts to display unsupported content. | Isolate renderer failure from navigation/actions, allow only compiled React components and preserve open/download for every file. An extension mapping is dispatch information, not a security or file-validation claim. |
| Apache is hidden behind the active `index.html` or rejects authentication. | Probe the exact listing URL separately; require a working listing to advertise fallback. Report the degraded or unavailable path honestly. |

## Proof gates

1. **Connection:** Browser rehearsal of loopback CORS/local-network permission, mediator request and fixed route; actual hosted app authorization/pinning separately. No secrets or writes in the proof.
2. **Artifact:** Create and verify a synthetic archive, then serve a compiled viewer/worker/WASM and database same-origin. Rehearse release verification and rollback on a fixture before an actual GitHub Release.
3. **Catalog:** Read pinned Git inputs, index a PDF/EPUB group plus standalone media with SQLite, and test membership, object search, empty queries and a failed-index fallback.
4. **Family:** First open the actual wizard in adoption mode and perform read-only checks against the authorized family origin; do not count a synthetic local instance as this test. Any activation must be against its explicitly approved plan, with old entry verified and the exact installed tool/bundle versions recorded privately.

## Proof results

- `node scripts/probe-admin-bridge.mjs <site-main>/devbridge` used Chrome 158 and the mediator from site-main `cec384f35457b9218fed04d408f84be38b154c9f`. With the original mediator the new route was refused. With one candidate POST route, a synthetic host sent authenticated JSON to real loopback Node; bad credentials, an unlisted route and denied Chrome permission were refused. The browser used intercepted host/mediator origins and a normal permission decision set in the test context. This proves browser transport, not production bundle authorization or platform release readiness.
- `node scripts/probe-viewer-release.mjs` checked a digest-pinned synthetic ZIP, same-origin loading of the archived worker/WASM in Chrome, a grouped FTS5 index from the committed version of a staged-edited note, a zero-result query and independent discovery of both editions through the existing Apache loader. Storage Box staging/activation and automatic browser fallback were outside this fixture.

## Implementation verification

- `npm run test:browser` now exercises a synthetic HTTPS Storage Box release, from packaged archive through deploy and rollback. It checks same-origin WASM, one book card and two available editions, a missing member, stable file links, no JSON catalog fetch during indexed browsing, and Apache fallback only after SQLite failure.
- `scripts/admin-browser-check.mjs` runs the real wizard against the encrypted Node endpoint through a fixture host. It creates a project from a packed CLI, prepares a checksum-pinned viewer, indexes a committed OKF tree, saves a display case selection and activates against disposable storage. Cancelling in the browser and changing the storage target both leave the entry point unwritten. It then reopens the project read-only. `test/admin-server.test.mjs` checks unapproved methods and stale preview receipts. These checks do not exercise consent in the deployed host.

## Production pilot

These runs verified the earlier app-specific pilot. They do not satisfy the [application-neutral connection requirement](installation-and-viewer.md#local-companion-boundary). The host PR is held; its checks are historical evidence for the transport and wizard behavior.

The [host change](https://github.com/immediately-run/immediately-run-site-main/pull/817) binds the mediator call to the reviewed GitHub stage and excludes editor overlays. Normal Chrome sandboxing exposed a real difference from the fixture: native form submission does not run in the contained frame. The wizard now handles button and keyboard actions without submitting a browser form.

The [initial production rollout](https://github.com/immediately-run/deploy/actions/runs/48966301639) passed a real read-only existing-instance connection and Storage Box read check. The real host refused a different mount of the same repository and refused denied browser permission. A Chrome rehearsal using the production headers, candidate host build and candidate mediator completed a new synthetic install with the revised UI. Public GitHub repository reads used the authenticated local `gh` CLI when the anonymous quota was exhausted; the browser did not receive GitHub credentials. The [updated rollout](https://github.com/immediately-run/deploy/actions/runs/48967637686) pins the tested wizard revision.

The updated rollout passed `scripts/admin-production-check.mjs` in Chrome 158 against the live host and mediator: synthetic project creation from a packed CLI, rejection with Chrome permission denied, rejection from a different mount of the same repo, and read-only existing-instance adoption with successful Storage Box read access. No writes to the existing instance or its Storage Box were part of the production verification.
