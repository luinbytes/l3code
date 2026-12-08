#!/usr/bin/env bash
# Self-check for `sync-upstream.sh extract` tree arithmetic on a throwaway repository.
# Run: bash scripts/sync/extract.test.sh
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/sync-upstream.sh"
root=$(mktemp -d "${TMPDIR:-/tmp}/l3-extract-test.XXXXXX")
trap 'rm -rf "$root"' EXIT
repo="$root/repo"
git init --quiet -b main "$repo"
cd "$repo"
git config user.name test
git config user.email test@example.com
git config commit.gpgSign false

fail() {
  echo "FAIL: $*" >&2
  exit 1
}
commit_all() { git add -A && git commit --quiet -m "$1"; }
extract() {
  SYNC_HEAVY_LOCK=none "$script" extract --no-fetch --no-gate --upstream upstream --base nightly "$@" 2>&1
}
tip_of() { sed -n 's/^Stack tip: //p' <<<"$1"; }

# Upstream, then the stack: codemod commit plus one patch.
printf 'upstream a\n' >a.txt
printf 'gone\n' >gone.txt
printf '#!/bin/sh\n' >tool.sh
printf 'lock 0\n' >pnpm-lock.yaml
commit_all "upstream: initial"
git branch upstream
git switch --quiet -c stack
printf 'l3 a\n' >a.txt
commit_all "chore(sync): apply the L3 rebrand codemod to upstream $(git rev-parse --short upstream)"
printf 'patch\n' >b.txt
commit_all "feat: first patch"
stack=$(git rev-parse HEAD)

# Nightly reproduces the stack except for its derived lockfile.
git switch --quiet -c nightly
printf 'lock nightly\n' >pnpm-lock.yaml
commit_all "chore: regenerate the lockfile"
git branch -f main HEAD

# One PR: modify, add, delete, mode change, and a derived-file change that must stay out.
git switch --quiet -c feature
printf 'l3 a, changed\n' >a.txt
printf 'new\n' >d.txt
git rm --quiet gone.txt
chmod +x tool.sh
printf 'lock feature\n' >pnpm-lock.yaml
commit_all "feat: dummy change"
git switch --quiet nightly
git merge --quiet --no-ff feature -m "Merge pull request #12 from example/feature" -m "feat: dummy change"
pr_merge=$(git rev-parse HEAD)

# Promotion merge into main.
git switch --quiet main
git merge --quiet --no-ff nightly -m "Merge pull request #13 from example/nightly" -m "chore(release): promote nightly"
git switch --quiet --detach
git update-ref refs/remotes/origin/nightly nightly

out=$(extract --stack "$stack" --main main) || fail "first run: $out"
tip=$(tip_of "$out")
[[ "$(git rev-list --count "$stack..$tip")" == 1 ]] || fail "expected one stack commit: $out"
[[ "$(git log -1 --format=%s "$tip")" == "feat: dummy change (#12)" ]] || fail "subject: $(git log -1 --format=%s "$tip")"
git log -1 --format=%B "$tip" | grep -Fxq "L3-Extracted-From: $pr_merge" || fail "missing trailer"
[[ "$(git diff-tree -r --no-renames --name-status "$stack" "$tip")" == $'M\ta.txt\nA\td.txt\nD\tgone.txt\nM\ttool.sh' ]] ||
  fail "unexpected change set: $(git diff-tree -r --no-renames --name-status "$stack" "$tip")"
[[ "$(git ls-tree "$tip" tool.sh | cut -c1-6)" == 100755 ]] || fail "mode change not captured"
git diff --quiet "$tip" "$pr_merge" -- . ':(exclude)pnpm-lock.yaml' || fail "gated paths differ from the PR merge"
git diff --quiet "$tip" "$stack" -- pnpm-lock.yaml || fail "derived lockfile leaked into the stack"

again=$(extract --stack "$stack" --main main) || fail "rerun from the old stack: $again"
[[ "$(tip_of "$again")" == "$tip" ]] || fail "extraction is not deterministic"

second=$(extract --stack "$tip" --main main) || fail "second run: $second"
[[ "$(tip_of "$second")" == "$tip" ]] || fail "second run moved the tip"
grep -q '^Nothing to extract' <<<"$second" || fail "second run produced commits: $second"

echo "extract self-check passed"
