# Release runbook

## Promote nightly

Target `nightly` for all integration PRs, including upstream syncs. Reserve `main` for promotions. The [promotion workflow](../../.github/workflows/promote-nightly.yml) runs on `main` at 09:17 UTC on the sync's schedule (`17 9 */3 * *`), four hours after sync starts. You can also run **Promote nightly** on `main` from Actions.

Promotion skips when `nightly` has no new commits or the exact tip lacks a successful `CI` push run. Otherwise it opens or reuses a promotion PR and enables auto-merge with a merge commit. The `promotion-source` job checks the PR's source and the nightly push CI result for its head commit. If no push CI run exists yet, rerun the check after CI passes.

### Bootstrap the release flow

1. Merge the PR that introduces the nightly release flow into `nightly`.
2. Review and manually merge a PR from this repository's `nightly` into `main`. Keep `main` as the default branch. GitHub starts scheduling promotion once the workflow is on the default branch. This merge can start Release. Disable **Promote nightly** in Actions until you verify the merge gate. [GitHub's schedule rules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
3. Create a fine-grained PAT owned by `luinbytes` with access to this repo only. Grant **Contents** and **Pull requests** write access. Save it as the Actions secret `PROMOTION_TOKEN`. The PAT lets the merge trigger Release. [GitHub's workflow trigger rules](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow)
4. Enable **Allow auto-merge** and **Allow merge commits**.
5. Require PRs on `main` and `nightly`, and block force pushes and deletion on both. Require the `check` and `test-web` CI jobs on `nightly`. On `main`, require the trusted promotion gate below without bypasses. Allow merge commits without requiring the PR branch to be up to date with `main`.
6. Verify that the trusted check passes for a same-repository `nightly` PR with green push CI. Verify that a PR from another branch pointing to the same head SHA stays blocked. Then enable **Promote nightly** and rely on the schedule.

### Require a trusted promotion check

The in-repo `promotion-source` check is a guardrail. A PR can change the workflow that reports it, so the check alone cannot enforce the source branch.

GitHub offers **Require workflows to pass before merging** through organization and enterprise rulesets. For an eligible repository, target `main` and require `.github/workflows/promote-nightly.yml` from a reviewed commit on protected `main`. Pin the workflow to that commit SHA in the rule. [Ruleset workflow availability](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-workflows-to-pass-before-merging) · [Ruleset workflow pinning](https://docs.github.com/en/enterprise-cloud@latest/rest/orgs/rules#create-an-organization-repository-ruleset)

This personal repository needs a separate trusted GitHub App for automated enforcement. Require the App's status on `main` and select the App as the expected source. The App must verify the PR's base, head repository, head branch, and nightly push CI outside the PR's workflows. Give the App check a distinct name and report it on the PR's current test merge commit. Until that gate is active, keep scheduled auto-merge disabled and have Lu verify and merge promotions manually. [Requiring a check from a specific GitHub App](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-status-checks-to-pass-before-merging)

## Publish a release

The [release workflow](../../.github/workflows/release.yml) publishes a stable [GitHub Release](https://github.com/luinbytes/l3code/releases) from a merged PR to `main` only if its head is this repository's `nightly` branch. An ordinary PR merged to `main` does not trigger publishing.

Automatic versioning increments the patch of the highest plain `vMAJOR.MINOR.PATCH` tag, with the desktop and server package versions as a floor. For example, a base version of `1.0.0` produces `v1.0.1`. A retry reuses the same commit's tag. Before allocating a version, the workflow skips a promotion if its commit no longer contains the tip of `main` or a descendant already has a stable tag. If the release already exists, the retry verifies its published assets against `SHA256SUMS`.

For an explicit version, push a release tag or dispatch **Release** with a version such as `1.0.0`. An explicit existing tag selects that tag's commit. Enable **Build and smoke test without tagging or publishing** to opt into a dry run.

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
