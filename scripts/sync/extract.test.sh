#!/usr/bin/env bash
# Self-check for `sync-upstream.sh extract` and `publish.sh --stack` on a throwaway repository.
# Run: bash scripts/sync/extract.test.sh (needs node for the gate's stand-in codemod)
set -euo pipefail

# The self-check controls these variables because the bootstrap guard reads them.
unset CI GITHUB_ACTIONS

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

# Round 2, finding 5: a bootstrap that extracts nothing still records its checkpoint, so the next run resumes.
out=$(extract --stack "$stack" --main "$nightly0" --since "$nightly0") || fail "bootstrap at its target: $out"
marker=$(tip_of "$out")
[[ "$(git rev-parse "$marker^")" == "$stack" && "$(trailer "$marker")" == "$nightly0" &&
  "$(git rev-parse "$marker^{tree}")" == "$(git rev-parse "$stack^{tree}")" ]] || fail "no empty bootstrap marker: $out"
grep -q 'Tree-match gate passed' <<<"$out" || fail "the gate did not pass over the empty marker: $out"
out=$(x --stack "$marker" --main main) || fail "resume after the marker: $out"
[[ "$(git rev-list --count "$marker..$(tip_of "$out")")" == 1 ]] ||
  fail "resume after the marker: $out"

# Round 2, finding 3: --since cannot override a trailer, so it can never fold two PRs into one commit.
out=$(x --stack "$tip1" --main main --since "$nightly0") && fail "--since overrode a trailer: $out"
grep -q -e '--since is only for a stack without' <<<"$out" || fail "--since with a trailer: unexpected failure: $out"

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
codemod1=$(git rev-parse HEAD)
git cherry-pick "$stack^..$s20" >/dev/null
resolved=$(git rev-parse HEAD)
printf 'lock sync\n' >pnpm-lock.yaml
commit_all "chore(sync): regenerate the lockfile and i18n catalogs"
# Round 2, finding 2: older syncs named upstream with core.abbrev, which can be shorter than 7.
adopt=$(git commit-tree "HEAD^{tree}" -p "$pr20" -p HEAD -m "chore(sync): adopt upstream $(git rev-parse --short=5 "$upstream1")")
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
git switch --quiet --detach "$codemod1"
git cherry-pick "$stack" >/dev/null
synced_legacy=$(git rev-parse HEAD)
git switch --quiet nightly
out=$(x --stack "$synced_legacy" --main main --since "$pr22") && fail "extracted a pre-sync checkpoint onto the synced stack: $out"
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

# Round 2, finding 4: trailer.* settings cannot hide or invent provenance.
git config trailer.separators '#'
git config trailer.from.key L3-Extracted-From
again=$(x --stack "$t23" --main main) || fail "trailer config: rerun: $again"
out=$(x --stack "$stack" --main main --since "$nightly0") || fail "trailer config: from the start: $out"
git config --unset trailer.separators
git config --unset trailer.from.key
grep -q '^Nothing to extract' <<<"$again" && [[ "$(tip_of "$out")" == "$t23" ]] ||
  fail "trailer config changed provenance: $again $out"

# Round 2, finding 2: every adopt claim must verify; a sync residue carried by a later sync is no claim.
claim() {
  git update-ref refs/remotes/origin/nightly "$1"
  x --stack "$t23" --main "$1"
}
side=$(git commit-tree "$pr23^{tree}" -p "$pr23" -m "side")
forged=$(git commit-tree "$pr23^{tree}" -p "$pr23" -p "$side" -m "chore(sync): adopt upstream main")
out=$(claim "$forged") && fail "a two-parent commit claimed an adoption without naming upstream: $out"
grep -q 'claims an adoption' <<<"$out" || fail "forged adopt: unexpected failure: $out"
forged=$(git commit-tree "$pr23^{tree}" -p "$pr23" -m "chore(sync): adopt upstream $upstream1")
out=$(claim "$forged") && fail "a single-parent commit claimed an adoption: $out"
grep -q 'with an adopt subject but no adopt commit' <<<"$out" || fail "single-parent claim: unexpected failure: $out"
git switch --quiet upstream
printf 'upstream k\n' >k.txt
commit_all "upstream: third"
upstream2=$(git rev-parse HEAD)
git switch --quiet --detach "$upstream2"
printf 'l3 a\n' >a.txt
commit_all "chore(sync): apply the L3 rebrand codemod to upstream $(git rev-parse --short "$upstream2")"
git cherry-pick --allow-empty --keep-redundant-commits "$codemod1..$t23" >/dev/null
adopt2=$(git commit-tree "HEAD^{tree}" -p "$pr23" -p HEAD -m "chore(sync): adopt upstream $upstream2")
git switch --quiet nightly
git merge --quiet --no-ff "$adopt2" -m "Merge pull request #25 from example/sync2" -m "chore(sync): adopt upstream again"
pr25=$(git rev-parse HEAD)
git log --format=%s "$pr23..$pr25" | grep -x 'chore(sync): adopt upstream (#23)' >/dev/null ||
  fail "the second sync lacks the carried residue"
out=$(claim "$pr25") || fail "a sync carrying an earlier sync residue: $out"
[[ "$(git rev-parse "$(git log -1 --first-parent --format=%H --grep='^chore(sync): apply the L3' "$(tip_of "$out")")^")" == "$upstream2" ]] ||
  fail "second sync: the stack does not sit on upstream2: $out"
git reset --quiet --hard "$pr23"
git update-ref refs/remotes/origin/nightly nightly
# shellcheck disable=SC2016 # matches the script's source text
grep -Fq -- '-m "chore(sync): adopt upstream $upstream_sha")' "$script" || fail "sync no longer names upstream by its full SHA"

# Round 2, finding 7: a legacy commit matches only the same patch, never just the same subject.
git switch --quiet --detach "$stack"
printf 'old\n' >h.txt
commit_all "fix: same subject"
legacy=$(git rev-parse HEAD)
git switch --quiet --detach "$codemod1"
git cherry-pick "$stack" >/dev/null
printf 'new\n' >i.txt
commit_all "fix: same subject"
adopt3=$(git commit-tree "HEAD^{tree}" -p "$legacy" -p HEAD -m "chore(sync): adopt upstream $upstream1")
git switch --quiet -c side-nightly "$legacy"
git merge --quiet --no-ff "$adopt3" -m "Merge pull request #30 from example/sync3" -m "chore(sync): adopt upstream side"
git update-ref refs/remotes/origin/side-nightly HEAD
side30=$(git rev-parse HEAD)
git switch --quiet nightly
out=$(x --base side-nightly --stack "$legacy" --main "$side30" --since "$legacy") || fail "legacy patch match: $out"
lx=$(tip_of "$out")
[[ "$(git log -1 --format=%s "$lx~1")" == "fix: same subject" && "$(git diff-tree -r --no-commit-id --name-only "$lx~1")" == h.txt ]] ||
  fail "a distinct legacy patch with a matching subject was collapsed: $(git log --format='%h %s' -3 "$lx")"

# Round 2, findings 1 and 6: the trusted publisher recomputes the extraction and pushes only as luinbytes.
git update-ref refs/remotes/origin/main main
git update-ref refs/remotes/upstream/main upstream
promotion15=$(git rev-parse main^1)
publish_candidate() { # <candidate> <old tip> <main> [publish options]
  local candidate=$1 from=$2 main=$3
  shift 3
  git update-ref refs/remotes/origin/l3/stack "$from"
  git update-ref refs/heads/l3-stack-candidate "$candidate"
  git bundle create --quiet "$root/stack.bundle" refs/heads/l3-stack-candidate "^$from" "^$main"
  git update-ref -d refs/heads/l3-stack-candidate
  GIT_ALLOW_PROTOCOL='file' "$publish" --stack "$candidate" --stack-from "$from" --main-sha "$main" \
    --bundle "$root/stack.bundle" "$@" 2>&1
}
out=$(publish_candidate "$tip2" "$tip1" "$promotion15" --dry-run) || fail "fast-forward publish: $out"
grep -Fq -e "--force-with-lease=refs/heads/l3/stack:$tip1" <<<"$out" || fail "fast-forward publish: no lease: $out"
out=$(publish_candidate "$t23" "$s20" "$(git rev-parse main)" --dry-run) || fail "rebase publish: $out"
grep -q 'trusted extraction from' <<<"$out" || fail "rebase publish: $out"
out=$(publish_candidate "$tip1" "$stack" "$(git rev-parse main)" --dry-run) && fail "published a stale tree: $out"
grep -q 'differs from' <<<"$out" || fail "stale tree: unexpected failure: $out"
# Same final tree and plausible trailers, but not the history trusted extraction gives.
forged=$(git commit-tree "$tip2^{tree}" -p "$tip1" -m "feat: something else" -m "L3-Extracted-From: $(trailer "$tip2")")
out=$(publish_candidate "$forged" "$tip1" "$promotion15" --dry-run) && fail "published a forged fast-forward: $out"
grep -q 'trusted extraction from .* gives' <<<"$out" || fail "forged fast-forward: unexpected failure: $out"
forged=$(git commit-tree "$t23^{tree}" -p "$resolved" -m "$(git log -1 --format=%B "$t23")")
out=$(publish_candidate "$forged" "$s20" "$(git rev-parse main)" --dry-run) && fail "published a forged rebase: $out"
grep -q 'trusted extraction from .* gives' <<<"$out" || fail "forged rebase: unexpected failure: $out"
# A trailer-less old stack cannot be recomputed: only a confirmed local --bootstrap pushes over it.
out=$(publish_candidate "$tip2" "$stack" "$promotion15" --dry-run) && fail "published over a trailer-less stack: $out"
grep -q 'bootstrap it once' <<<"$out" || fail "trailer-less publish: unexpected failure: $out"
out=$(publish_candidate "$tip2" "$stack" "$promotion15" --dry-run --bootstrap) || fail "bootstrap publish: $out"
grep -Fq -e "--force-with-lease=refs/heads/l3/stack:$stack" <<<"$out" || fail "bootstrap publish: no lease: $out"
out=$(CI=true publish_candidate "$tip2" "$stack" "$promotion15" --dry-run --bootstrap) && fail "bootstrap ran in CI: $out"
out=$(publish_candidate "$tip2" "$tip1" "$promotion15" --dry-run --bootstrap) && fail "bootstrap over a trailer: $out"
grep -q 'publish without --bootstrap' <<<"$out" || fail "bootstrap over a trailer: unexpected failure: $out"
mkdir -p "$root/bin"
printf '#!/bin/sh\ncase "$*" in "auth token"*) echo token ;; "api user"*) echo someone-else ;; *) exit 1 ;; esac\n' >"$root/bin/gh"
chmod +x "$root/bin/gh"
out=$(PATH="$root/bin:$PATH" GH_TOKEN=token publish_candidate "$tip2" "$tip1" "$promotion15") && fail "pushed as another account: $out"
grep -q 'must act as luinbytes' <<<"$out" || fail "stack push skipped the identity check: $out"

# Round 2, finding 5: a blocked sync from a bootstrap records --since, and finish uses it. A v1 manifest
# whose stack is the trusted stack itself still passes by equality.
manifest_for() { # <extra JSON> <stack sha> <remaining...>
  jq -n --arg u "$upstream1" --arg m "$nightly0" --arg s "$2" --arg src "$stack" --arg c "$codemod1" \
    --argjson extra "$1" --args '$ARGS.positional as $r | {schema_version: 1, upstream_sha: $u, main_sha: $m,
      base_branch: "nightly", stack_ref: "refs/remotes/origin/l3/stack", stack_sha: $s, stack_source_sha: $src,
      codemod_source_sha: $src, codemod_sha: $c, sync_branch: "sync/upstream-20990101", last_clean_sha: $c,
      first_conflicting_sha: $r[0], commits_behind: 1, remaining_shas: $r,
      commits: [$r[] | {sha: ., subject: "s", conflicts: []}], auto_resolved_ud: [],
      totals: {remaining_commits: ($r | length), conflicted_commits: 0, conflicted_files: 0, hunks: 0, auto_resolved_ud: 0}}
      + $extra' "${@:3}"
}
finish() { SYNC_HEAVY_LOCK=none "$script" finish --no-fetch --verify-only --branch sync/upstream-20990101 --stack "$stack" "$@" 2>&1; }
manifest_for "{\"extract_since\": \"$nightly0\"}" "$marker" "$stack" "$marker" >"$root/since.json"
git branch sync/upstream-20990101 "$codemod1"
out=$(GIT_ALLOW_PROTOCOL='file' "$publish" --blocked --dry-run --no-board --manifest "$root/since.json" 2>&1) || fail "blocked publish: $out"
grep -Fq -- "--stack $stack --since $nightly0 --no-gate" <<<"$out" || fail "resolver commands omit --since: $out"
git switch --quiet sync/upstream-20990101
git cherry-pick "$stack" >/dev/null
git cherry-pick --allow-empty --keep-redundant-commits "$marker" >/dev/null
git switch --quiet nightly
out=$(finish --manifest "$root/since.json") || fail "finish did not extract from the manifest's start: $out"
git branch -f sync/upstream-20990101 "$codemod1"
git switch --quiet sync/upstream-20990101
git cherry-pick "$stack" >/dev/null
git switch --quiet nightly
manifest_for '{}' "$stack" "$stack" >"$root/v1.json"
out=$(finish --manifest "$root/v1.json") || fail "a v1 manifest at the trusted stack no longer finishes: $out"

echo "extract self-check passed"
