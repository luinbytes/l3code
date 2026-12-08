#!/usr/bin/env bash
# Self-check for `sync-upstream.sh extract` and `publish.sh --stack` on a throwaway repository.
# Run: bash scripts/sync/extract.test.sh (needs node for the gate's stand-in codemod)
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
script="$here/sync-upstream.sh"
publish="$here/publish.sh"
root=$(mktemp -d "${TMPDIR:-/tmp}/l3-extract-test.XXXXXX")
trap 'rm -rf "$root"' EXIT
repo="$root/repo"
git init --quiet -b main "$repo"
cd "$repo"
git config user.name test
git config user.email test@example.com
git config commit.gpgSign false
git remote add origin https://github.com/luinbytes/l3code.git

fail() {
  echo "FAIL: $*" >&2
  exit 1
}
commit_all() { git add -A && git commit --quiet -m "$1"; }
extract() {
  SYNC_HEAVY_LOCK=none "$script" extract --no-fetch --upstream upstream --base nightly "$@" 2>&1
}
x() { extract --no-gate "$@"; }
tip_of() { sed -n 's/^Stack tip: //p' <<<"$1"; }
trailer() { git log -1 --format='%(trailers:key=L3-Extracted-From,valueonly)' "$1"; }
# merge_pr <number> <branch> <title>: merges the branch into nightly like a GitHub PR merge.
merge_pr() {
  git switch --quiet nightly
  git merge --quiet --no-ff "$2" -m "Merge pull request #$1 from example/$2" -m "$3"
  git update-ref refs/remotes/origin/nightly nightly
}
# promote <number>: merges nightly into main like a promotion PR.
promote() {
  git switch --quiet main
  git merge --quiet --no-ff nightly -m "Merge pull request #$1 from example/nightly" -m "chore(release): promote nightly"
  git switch --quiet nightly
}
# start_pr <number>: a feature branch off nightly.
start_pr() { git switch --quiet -c "pr$1" nightly; }

# Upstream, then the legacy stack (no trailers): codemod commit plus one patch that carries a
# stand-in codemod rewriting "upstream" to "l3" in a.txt.
printf 'upstream a\n' >a.txt
printf 'gone\n' >gone.txt
printf '#!/bin/sh\n' >tool.sh
printf 'lock 0\n' >pnpm-lock.yaml
commit_all "upstream: initial"
git branch upstream
upstream0=$(git rev-parse HEAD)
git switch --quiet -c stack
printf 'l3 a\n' >a.txt
commit_all "chore(sync): apply the L3 rebrand codemod to upstream $(git rev-parse --short upstream)"
printf 'patch\n' >b.txt
mkdir -p scripts/rebrand
printf 'import { readFileSync, writeFileSync } from "node:fs";\nwriteFileSync("a.txt", readFileSync("a.txt", "utf8").replaceAll("upstream", "l3"));\n' \
  >scripts/rebrand/l3-codemod.ts
printf '{}\n' >scripts/rebrand/rules.json
printf '# none\n' >scripts/rebrand/allowlist.txt
commit_all "feat: first patch"
stack=$(git rev-parse HEAD)

# Nightly reproduces the stack except for its derived lockfile.
git switch --quiet -c nightly
printf 'lock nightly\n' >pnpm-lock.yaml
commit_all "chore: regenerate the lockfile"
nightly0=$(git rev-parse HEAD)
git branch -f main HEAD
git update-ref refs/remotes/origin/nightly nightly

# PR #12: modify, add, delete, mode change, and a derived-file change that must stay out. Promotion #13.
start_pr 12
printf 'l3 a, changed\n' >a.txt
printf 'new\n' >d.txt
git rm --quiet gone.txt
chmod +x tool.sh
printf 'lock feature\n' >pnpm-lock.yaml
commit_all "feat: dummy change"
merge_pr 12 pr12 "feat: dummy change"
pr12=$(git rev-parse HEAD)
promote 13

out=$(x --stack "$stack" --main main) && fail "a trailer-less stack resumed without --since: $out"
grep -q 'bootstrap it once with --since' <<<"$out" || fail "missing bootstrap hint: $out"

out=$(x --stack "$stack" --main main --since "$nightly0") || fail "first run: $out"
tip1=$(tip_of "$out")
grep -q 'Push it with' <<<"$out" && fail "--no-gate printed a push: $out"
[[ "$(git rev-list --count "$stack..$tip1")" == 1 ]] || fail "expected one stack commit: $out"
[[ "$(git log -1 --format=%s "$tip1")" == "feat: dummy change (#12)" ]] || fail "subject: $(git log -1 --format=%s "$tip1")"
[[ "$(trailer "$tip1")" == "$pr12" ]] || fail "missing trailer"
[[ "$(git diff-tree -r --no-renames --name-status "$stack" "$tip1")" == $'M\ta.txt\nA\td.txt\nD\tgone.txt\nM\ttool.sh' ]] ||
  fail "unexpected change set: $(git diff-tree -r --no-renames --name-status "$stack" "$tip1")"
[[ "$(git ls-tree "$tip1" tool.sh | cut -c1-6)" == 100755 ]] || fail "mode change not captured"
git diff --quiet "$tip1" "$pr12" -- . ':(exclude)pnpm-lock.yaml' || fail "gated paths differ from the PR merge"
git diff --quiet "$tip1" "$stack" -- pnpm-lock.yaml || fail "derived lockfile leaked into the stack"

again=$(x --stack "$tip1" --main main) || fail "rerun from the trailer: $again"
[[ "$(tip_of "$again")" == "$tip1" ]] || fail "rerun moved the tip"
grep -q '^Nothing to extract' <<<"$again" || fail "rerun produced commits: $again"

# Finding 4: the gate runs even when nothing is extracted, and only a gated run prints the push (with a lease).
out=$(extract --stack "$stack" --main main --since "$nightly0") || fail "gated run: $out"
[[ "$(tip_of "$out")" == "$tip1" ]] || fail "gated run differs from --no-gate"
grep -Fq "Push it with: git push origin $tip1:refs/heads/l3/stack --force-with-lease=refs/heads/l3/stack:$stack" <<<"$out" ||
  fail "gated run did not print a leased push: $out"
out=$(extract --stack "$tip1" --main main) || fail "gated run with nothing to extract: $out"
grep -q 'Tree-match gate passed' <<<"$out" || fail "nothing to extract skipped the gate: $out"
grep -q 'Push it with' <<<"$out" && fail "printed a push with nothing to push: $out"
out=$(extract --stack "$stack" --main main --since "$pr12") && fail "--since at the target skipped the gate: $out"
grep -q 'Tree-match gate FAILED' <<<"$out" || fail "expected a gate failure: $out"

# Finding 2: a second promotion extracts only its own PR, titled by the PR.
start_pr 14
printf 'e\n' >e.txt
commit_all "feat: add e"
GIT_AUTHOR_NAME='Zoë Test' GIT_COMMITTER_NAME='Zoë Test' merge_pr 14 pr14 "feat: add e"
promote 15
out=$(x --stack "$tip1" --main main) || fail "second promotion: $out"
tip2=$(tip_of "$out")
[[ "$(git rev-list --count "$tip1..$tip2")" == 1 ]] || fail "second promotion: expected one commit: $out"
[[ "$(git log -1 --format=%s "$tip2")" == "feat: add e (#14)" ]] || fail "second promotion subject: $(git log -1 --format=%s "$tip2")"
out=$(x --stack "$stack" --main main --since "$nightly0") || fail "two promotions at once: $out"
[[ "$(tip_of "$out")" == "$tip2" ]] || fail "two promotions at once differ from one at a time"

# Finding 5: add then revert gives the same two commits incrementally and at once.
start_pr 16
printf 'f\n' >f.txt
commit_all "feat: add f"
merge_pr 16 pr16 "feat: add f"
pr16=$(git rev-parse HEAD)
start_pr 17
git rm --quiet f.txt
commit_all "revert: add f"
merge_pr 17 pr17 "revert: add f"
pr17=$(git rev-parse HEAD)
t16=$(tip_of "$(x --stack "$tip2" --main "$pr16")")
t17=$(tip_of "$(x --stack "$t16" --main "$pr17")")
out=$(x --stack "$tip2" --main "$pr17") || fail "add and revert at once: $out"
[[ "$(tip_of "$out")" == "$t17" && "$(git rev-list --count "$tip2..$t17")" == 2 ]] ||
  fail "add and revert: incremental $t17, at once $(tip_of "$out")"

# Finding 6: each checkpoint uses its own gate-exclude.txt, so a later exclusion never rewrites history.
start_pr 18
printf 'g 1\n' >g.txt
commit_all "feat: add g"
merge_pr 18 pr18 "feat: add g"
pr18=$(git rev-parse HEAD)
start_pr 19
mkdir -p scripts/sync
printf 'g.txt\n' >scripts/sync/gate-exclude.txt
printf 'g 2\n' >g.txt
commit_all "chore: exclude g"
merge_pr 19 pr19 "chore: exclude g"
pr19=$(git rev-parse HEAD)
t18=$(tip_of "$(x --stack "$t17" --main "$pr18")")
t19=$(tip_of "$(x --stack "$t18" --main "$pr19")")
out=$(x --stack "$t17" --main "$pr19") || fail "exclusion at once: $out"
[[ "$(tip_of "$out")" == "$t19" ]] || fail "a later gate-exclude.txt changed earlier commits"
[[ "$(git show "$t19:g.txt")" == "g 1" ]] || fail "an excluded path took the checkpoint's version"

# A sync PR (#23) adopts upstream1 after nightly commit x1; commit y1, with the same subject, lands in between.
printf 'x 1\n' >x.txt
commit_all "chore: same subject"
git update-ref refs/remotes/origin/nightly nightly
pr20=$(git rev-parse HEAD)
s20=$(tip_of "$(x --stack "$t19" --main "$pr20")")
git switch --quiet upstream
printf 'upstream c\n' >c.txt
commit_all "upstream: second"
upstream1=$(git rev-parse HEAD)
git switch --quiet --detach "$upstream1"
printf 'l3 a\n' >a.txt
commit_all "chore(sync): apply the L3 rebrand codemod to upstream $(git rev-parse --short "$upstream1")"
git cherry-pick "$stack^..$s20" >/dev/null
resolved=$(git rev-parse HEAD)
printf 'lock sync\n' >pnpm-lock.yaml
commit_all "chore(sync): regenerate the lockfile and i18n catalogs"
adopt=$(git commit-tree "HEAD^{tree}" -p "$pr20" -p HEAD -m "chore(sync): adopt upstream $(git rev-parse --short "$upstream1")")
git switch --quiet nightly
printf 'y 1\n' >y.txt
git add y.txt
GIT_AUTHOR_NAME='Zoë Test' GIT_COMMITTER_NAME='Zoë Test' git commit --quiet -m "chore: same subject"
pr22=$(git rev-parse HEAD)
git merge --quiet --no-ff "$adopt" -m "Merge pull request #23 from example/sync" -m "chore(sync): adopt upstream"
git update-ref refs/remotes/origin/nightly nightly
pr23=$(git rev-parse HEAD)
promote 24

# Finding 3: a stale upstream ref cannot hide the sync; the adopted base must be in it.
out=$(x --stack "$s20" --main main --upstream "$upstream0") && fail "stale upstream extracted the sync: $out"
grep -q 'does not contain' <<<"$out" || fail "stale upstream: unexpected failure: $out"

out=$(x --stack "$s20" --main main) || fail "sync: $out"
t23=$(tip_of "$out")
[[ "$(git rev-parse "$(git log -1 --first-parent --format=%H --grep='^chore(sync): apply the L3' "$t23")^")" == "$upstream1" ]] ||
  fail "sync: the stack does not sit on upstream1"
git diff --quiet "$t23" "$pr23" -- . ':(exclude)pnpm-lock.yaml' || fail "sync: gated paths differ from the sync merge"
# Finding 8: y1 shares a subject with x1 but is missing from the adopted stack, so it is replayed.
[[ "$(git rev-list --count "$resolved..$t23")" == 2 ]] || fail "sync: expected a replay and a record: $out"
[[ "$(trailer "$t23~1")" == "$pr22" && "$(git log -1 --format=%s "$t23~1")" == "chore: same subject" ]] ||
  fail "sync: y1 was not replayed: $out"
# Finding 5: an empty residue still records the sync checkpoint.
[[ "$(trailer "$t23")" == "$pr23" && "$(git rev-parse "$t23^{tree}")" == "$(git rev-parse "$t23~1^{tree}")" ]] ||
  fail "sync: missing empty provenance record"
again=$(x --stack "$t23" --main main) || fail "rerun after the sync: $again"
[[ "$(tip_of "$again")" == "$t23" ]] || fail "rerun after the sync moved the tip"
out=$(x --stack "$t23" --main main --since "$pr22") && fail "extracted a pre-sync checkpoint onto the synced stack: $out"
grep -q "does not sit on the stack's upstream base" <<<"$out" || fail "pre-sync --since: unexpected failure: $out"

out=$(x --stack "$stack" --main main --since "$nightly0") || fail "everything at once: $out"
[[ "$(tip_of "$out")" == "$t23" ]] || fail "everything at once differs from one promotion at a time"

# Finding 7: local settings that change commit objects do not change extracted SHAs.
git config i18n.commitEncoding ISO-8859-1
git config i18n.logOutputEncoding ISO-8859-1
git config merge.renames false
out=$(x --stack "$stack" --main main --since "$nightly0") || fail "conflicting config: $out"
git config --unset i18n.commitEncoding
git config --unset i18n.logOutputEncoding
git config --unset merge.renames
[[ "$(tip_of "$out")" == "$t23" ]] || fail "local Git config changed the extracted SHA"

# Finding 1 and 9: the trusted publisher checks bundle, tree and shape, and pushes with a lease.
git update-ref refs/remotes/origin/l3/stack "$stack"
publish_candidate() {
  git update-ref refs/heads/l3-stack-candidate "$1"
  git bundle create --quiet "$root/stack.bundle" refs/heads/l3-stack-candidate "^$stack" "^$2"
  git update-ref -d refs/heads/l3-stack-candidate
  "$publish" --dry-run --stack "$1" --stack-from "$stack" --main-sha "$2" --bundle "$root/stack.bundle" 2>&1
}
git update-ref refs/remotes/origin/main main
promotion15=$(git rev-parse main^1)
out=$(publish_candidate "$tip2" "$promotion15") || fail "fast-forward publish: $out"
grep -Fq -e "--force-with-lease=refs/heads/l3/stack:$stack" <<<"$out" || fail "fast-forward publish: no lease: $out"
out=$(publish_candidate "$t23" "$(git rev-parse main)") || fail "rebase publish: $out"
grep -q 'rebase onto' <<<"$out" || fail "rebase publish: $out"
out=$(publish_candidate "$tip1" "$(git rev-parse main)") && fail "published a stale tree: $out"
grep -q 'differs from' <<<"$out" || fail "stale tree: unexpected failure: $out"

echo "extract self-check passed"
