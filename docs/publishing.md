# Publishing `@neumark/vitrina` from GitHub Actions

The tokenless workflow is [`.github/workflows/publish-npm.yml`](../.github/workflows/publish-npm.yml). It runs only when a **non-prerelease GitHub Release** is published from a `vMAJOR.MINOR.PATCH` tag that exactly matches `package.json`, points to the checked-out commit and is on `main`. Verification runs on GitHub-hosted **Ubuntu 24.04** with Node 24 (Playwright 1.56.1 does not support the current Ubuntu 26.04 `ubuntu-latest`): clean `npm ci`, unit tests, build, type/project checks, Playwright browser fixtures and a pack dry-run. A separate job receives `id-token: write` and runs `npm publish --access public --ignore-scripts` without a long-lived npm token, dependency installation or package lifecycle scripts. npm automatically generates provenance for a public GitHub repository when OIDC trusted publishing succeeds.

## One-time account setup (owner action)

1. In GitHub, create an environment named **`npm`** for `neumark/vitrina`. Add required reviewers and restrict which release tags can deploy according to your repository policy. Protect release tags such as `v*` from unreviewed changes.
2. On [npmjs.com](https://www.npmjs.com/package/@neumark/vitrina/access), open `@neumark/vitrina` package settings → **Trusted publishing** → **GitHub Actions**. Set **Organization or user:** `neumark`; **Repository:** `vitrina`; **Workflow filename:** `publish-npm.yml` (filename only); **Environment name:** `npm`; and allow direct **`npm publish`**. Do not configure an `NPM_TOKEN` secret. These values must match exactly, including case and the `.yml` suffix.
3. Configure the npm trusted publisher only when the next version is ready: a newly created configuration expires unless its first successful publish occurs within **two days**. If it expires, delete it and create a new one. After the first successful OIDC publish, consider requiring 2FA and disallowing traditional publish tokens in npm package settings.

## Release procedure

The hosted installer is release-blocked until the [application-neutral companion connection](../specs/installation-and-viewer.md#local-companion-boundary) has passed production verification. The earlier Vitrina-specific host grant is not a release prerequisite to promote.

1. Bump `package.json` **and** `package-lock.json` to an unused stable version above the published release. Generate the lockfile in a clean environment: the first OIDC attempt failed because the old lockfile recorded local symlinks. `test/package-cli.test.mjs` now rejects any `link: true` or non-registry resolution. Review the diff, run `npm test`, `npm run build`, `npm run check` and `npm run test:browser`, and verify `npm pack --dry-run --json` contains only intended public files.
2. Merge the reviewed release commit into `main`. The launcher resolves the wizard from the package's `gitHead`, so exercise the exact release commit in a packed-CLI rehearsal. A Vitrina release requires no immediately.run code or configuration update.
3. Tag the release commit as `vX.Y.Z`, push the tag, and prepare the GitHub Release as a draft. Attach [`vitrina-viewer.zip`](#viewer-archive) built from that commit and put the matching SHA-256 in the release notes. Verify the archive and the hosted wizard with the packed CLI before publishing the non-prerelease GitHub Release. Publishing the release triggers the workflow; pushing a tag alone does not.
4. Inspect the Actions verify/publish jobs. Check `npm view @neumark/vitrina@X.Y.Z version gitHead dist.integrity bin --json` against the tagged release commit and verify provenance on the package page. Smoke-test `npx @neumark/vitrina@X.Y.Z install` in a clean directory, with a real release pin and a synthetic library. Update any existing instance's exact dependency and lockfile integrity in a separate reviewed change.

The workflow file and npm account-side trust record are both required. Creating the YAML alone does not grant GitHub permission to publish, and no new npm release is triggered by committing it. GitHub-hosted runners and npm CLI 11.5.1+ are required; self-hosted runners do not support this npm OIDC flow. If the workflow reports `ENEEDAUTH`, first check the npm trusted-publisher repository, workflow filename, environment and direct-publish permission rather than adding a token.

The first successful trusted publish was [`v0.1.4`](https://github.com/neumark/vitrina/actions/runs/48853228008). Its published npm metadata carries GitHub Actions provenance; see the [verification record](verification.md#first-successful-github-oidc-release--2026-12-11). No persistent npm publish token is configured in this workflow.

Before spending a new immutable release version on browser-gate changes, run the manual, **verification-only** [Ubuntu browser workflow](../.github/workflows/verify-browser.yml) on `main`. It requests only `contents: read`, installs Chromium on Ubuntu 24.04, runs `npm run check` and `npm run test:browser`, and has no publish step or OIDC permission.

## Viewer archive

On the reviewed release commit, run `node scripts/package-viewer.mjs /path/to/vitrina-viewer.zip` (requires `zip` for the release builder only). It compiles the browser assets and prints a `{ "tag": ..., "sha256": ... }` pin. Attach `vitrina-viewer.zip` and publish its checksum with the GitHub Release for that exact tag. Administrators record the reviewed pin in their instance's `viewer-release.json`.

Run `vitrina prepare-viewer --out dist` in the instance, with `dist` a new, ignored directory. This downloads and verifies the archive, materializes a browser-safe config and needs no frontend build. Then run `vitrina index --committed-okf --out dist/data` and the normal deploy preview and activation commands. Serving the staged release does not access GitHub. An existing output directory is refused; use a new staging directory for a new viewer preparation.
