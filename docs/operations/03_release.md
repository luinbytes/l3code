# Release runbook

## Promote nightly

Target `nightly` for all integration PRs, including upstream syncs. The [promotion workflow](../../.github/workflows/promote-nightly.yml) runs on `main` at 09:17 UTC on the sync's schedule (`17 9 */3 * *`), four hours after sync starts. You can also run **Promote nightly** on `main` from Actions.

Promotion skips when `nightly` has no new commits or the exact tip lacks a successful `CI` push run. Otherwise it opens or reuses a `nightly` → `main` PR and enables auto-merge with a merge commit. The required `promotion-source` check verifies the PR's source and checks nightly push CI again for each head commit. If CI has yet to register a run, rerun `promotion-source` once CI passes.

### Configure GitHub

1. Create `nightly` from `main` and protect it from force pushes and deletion. Require PRs and the CI jobs `check` and `test-web` for changes to `nightly`.
2. Enable **Allow auto-merge** and **Allow merge commits**. Keep `main` as the default branch for scheduled workflows.
3. Protect `main`. Require PRs and the GitHub Actions check `promotion-source`, block force pushes and deletion, and disallow bypasses. Allow merge commits without requiring the PR branch to be up to date with `main`. If required reviews are enabled, auto-merge waits for them.
4. Set `PROMOTION_TOKEN` to a fine-grained PAT owned by `luinbytes`, scoped to this repo with **Contents** and **Pull requests** write access. The PAT makes the merge emit the event that starts Release. The workflow's `GITHUB_TOKEN` handles read-only CI checks.

## Publish a release

The [release workflow](../../.github/workflows/release.yml) builds the promotion merge commit and publishes a stable [GitHub Release](https://github.com/luinbytes/l3code/releases). It bumps the patch of the highest plain `vMAJOR.MINOR.PATCH` tag, with the desktop and server package versions as a floor. For example, a base version of `1.0.0` produces `v1.0.1`. Retrying a tagged commit reuses its version.

For an explicit version, push a release tag or dispatch **Release** with a version such as `1.0.0`. On dispatch, **Build and smoke test without tagging or publishing** defaults to enabled. Clear it to publish. An explicit existing tag selects that tag's commit.

## Verify the release artifacts

1. Check for `L3-Code-x86_64.AppImage`, `latest-linux.yml`, the `.deb`, `l3-<version>-linux-x64.tar.gz`, and `SHA256SUMS`. SSH bootstrapping and server updates use the CLI archive and its checksum.
2. Launch the AppImage and verify that a previous fork release can update to it in place.
3. If the build includes a macOS DMG, verify installation and launch manually. macOS builds are unsigned and use manual updates.
4. Exercise a remote server update and database migration before handing off the release. Keep the old database in `scripts/fixtures/desktop-launch` to check forward migrations.

Keep `engines.node` exact in the root `package.json`: standalone CLI builds require the pinned Node version. See [desktop artifact prerequisites](./00_development.md#desktop-artifacts) for local packaging.

## Windows payload topology and update validation

Local Windows builds package the server and its native modules in `resources/server.asar` and `resources/server.asar.unpacked`. Pass the matching Linux CLI archive via `--wsl-runtime` to embed it with its checksum for WSL. The desktop packager checks archive layout and native module loading. Keep unpacking limited to required files to keep installer blockmaps small.

## Build the sites

Set `L3CODE_SITE_URL` to the deployment origin for canonical links and sitemaps. Leave it unset for local builds. Run `vp run build` in `apps/marketing` to build both sites. The docs are served at `/docs` in the marketing output.
