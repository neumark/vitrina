# Publishing `@neumark/vitrina` from GitHub Actions

The tokenless workflow is [`.github/workflows/publish-npm.yml`](../.github/workflows/publish-npm.yml). It runs only when a **non-prerelease GitHub Release** is published from a `vMAJOR.MINOR.PATCH` tag that exactly matches `package.json`, points to the checked-out commit and is on `main`. Verification runs on a GitHub-hosted Ubuntu runner with Node 24: clean `npm ci`, unit tests, build, type/project checks, Playwright browser fixtures and a pack dry-run. A separate job receives `id-token: write` and runs `npm publish --access public --ignore-scripts` without a long-lived npm token, dependency installation or package lifecycle scripts. npm automatically generates provenance for a public GitHub repository when OIDC trusted publishing succeeds.

## One-time account setup (owner action)

1. In GitHub, create an environment named **`npm`** for `neumark/vitrina`. Add required reviewers and restrict which release tags can deploy according to your repository policy. Protect release tags such as `v*` from unreviewed changes.
2. On [npmjs.com](https://www.npmjs.com/package/@neumark/vitrina/access), open `@neumark/vitrina` package settings → **Trusted publishing** → **GitHub Actions**. Set **Organization or user:** `neumark`; **Repository:** `vitrina`; **Workflow filename:** `publish-npm.yml` (filename only); **Environment name:** `npm`; and allow direct **`npm publish`**. Do not configure an `NPM_TOKEN` secret. These values must match exactly, including case and the `.yml` suffix.
3. Configure the npm trusted publisher only when the next version is ready: a newly created configuration expires unless its first successful publish occurs within **two days**. If it expires, delete it and create a new one. After the first successful OIDC publish, consider requiring 2FA and disallowing traditional publish tokens in npm package settings.

## Release procedure

1. Bump `package.json` **and** `package-lock.json` to an unused stable version above the published release. Review the diff, run `npm test`, `npm run build`, `npm run check` and `npm run test:browser`, and verify `npm pack --dry-run --json` contains only intended public files.
2. Merge that version to protected `main`, tag **that commit** as `vX.Y.Z`, push the tag and publish a non-prerelease GitHub Release for it. Publishing the release triggers the workflow; pushing a tag alone does not. Do not use `workflow_dispatch` or run `npm publish` on arbitrary pull requests.
3. Inspect the Actions verify/publish jobs. Confirm `npm view @neumark/vitrina@X.Y.Z version dist.integrity bin --json` and provenance on the package page. Update any instance's exact dependency and lockfile integrity in a separate reviewed change. A successful npm release does **not** deploy an instance or upload family media.

The workflow file and npm account-side trust record are both required. Creating the YAML alone does not grant GitHub permission to publish, and no new npm release is triggered by committing it. GitHub-hosted runners and npm CLI 11.5.1+ are required; self-hosted runners do not support this npm OIDC flow. If the workflow reports `ENEEDAUTH`, first check the npm trusted-publisher repository, workflow filename, environment and direct-publish permission rather than adding a token.
