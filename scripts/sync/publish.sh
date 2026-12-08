#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/sync/publish.sh [options]

  --branch <name>        sync/upstream-<YYYYMMDD> (defaults to the manifest branch)
  --base <branch>        target branch on origin (default nightly)
  --main-sha <sha>       expected base commit (defaults to the manifest or origin/<base>)
  --upstream-sha <sha>   expected upstream commit for a blocked bundle
  --bundle <file>        read the branch from this bundle instead of the local ref
  --report <file>        PR body (default <git dir>/sync-report.md)
  --manifest <file>      blocked manifest, also required when publishing after finish
  --blocked              publish the partial branch and open or update its issue
  --board                post to the Board using local Vercel authentication if needed
  --no-board             skip the Board post
  --dry-run              verify local inputs and print planned writes without contacting services
  --stack <sha>          publish this extracted l3/stack tip from --bundle instead of a sync branch;
                         it must equal trusted extraction from --stack-from up to --main-sha
  --stack-from <sha>     the l3/stack tip it was extracted from (the push lease)
  --bootstrap            with --stack, locally: the one-time push over a stack without trailers,
                         confirmed by typing the candidate SHA
  -h, --help             show this help
EOF
}

die() {
  echo "publish-sync: $*" >&2
  exit 1
}

branch=""
base=nightly
main_sha=""
upstream_sha=""
bundle=""
report=""
manifest=""
blocked=0
board=auto
dry_run=0
stack_candidate=""
stack_from=""
bootstrap=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --branch | --base | --main-sha | --upstream-sha | --bundle | --report | --manifest | --stack | --stack-from)
      [[ $# -ge 2 && -n "$2" ]] || die "$1 needs a value"
      case "$1" in
        --branch) branch=$2 ;;
        --base) base=$2 ;;
        --main-sha) main_sha=$2 ;;
        --upstream-sha) upstream_sha=$2 ;;
        --bundle) bundle=$2 ;;
        --report) report=$2 ;;
        --manifest) manifest=$2 ;;
        --stack) stack_candidate=$2 ;;
        --stack-from) stack_from=$2 ;;
      esac
      shift 2 ;;
    --blocked) blocked=1; shift ;;
    --bootstrap) bootstrap=1; shift ;;
    --board) board=yes; shift ;;
    --no-board) board=no; shift ;;
    --dry-run) dry_run=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

repo=luinbytes/l3code
here=$(cd "$(dirname "$0")" && pwd)
upstream_ref=refs/remotes/upstream/main
if ! [[ "$base" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$ ]] || ! git check-ref-format --branch "$base" >/dev/null 2>&1; then
  die "expected a plain branch name for --base"
fi
base_ref="refs/remotes/origin/$base"
git_dir=$(git rev-parse --path-format=absolute --git-common-dir)
report=${report:-"$git_dir/sync-report.md"}
if [[ $blocked -eq 1 ]]; then
  manifest=${manifest:-"$git_dir/sync-manifest.json"}
fi
if [[ -n "$manifest" && "$manifest" != /* ]]; then
  manifest="$PWD/$manifest"
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/l3-sync-publish.XXXXXX")
trap 'rm -rf "$work"' EXIT

print_command() {
  printf '$'
  printf ' %q' "$@"
  printf '\n'
}

run() {
  if [[ $dry_run -eq 1 ]]; then print_command "$@"; else "$@"; fi
}

require_origin() {
  push_urls=$(git remote get-url --push --all origin)
  case "$push_urls" in
    https://github.com/luinbytes/l3code | https://github.com/luinbytes/l3code.git) ;;
    *) die "origin must have one HTTPS push URL for $repo" ;;
  esac
}

# codemod_of <stack>: the codemod commit on the stack's first-parent line, on a single upstream parent,
# with only linear commits after it.
codemod_of() {
  local codemod
  codemod=$(git log -1 --first-parent --format=%H -E --grep='^chore\(sync\): apply the L3 rebrand codemod' "$1")
  [[ -n "$codemod" && "$(git log -1 --format=%s "$codemod")" == "chore(sync): apply the L3 rebrand codemod"* &&
    "$(git rev-list --parents -n 1 "$codemod" | wc -w | tr -d ' ')" == 2 &&
    -z "$(git rev-list --merges "$codemod..$1")" ]] ||
    die "$1 must be one codemod commit on upstream followed by a linear stack"
  echo "$codemod"
}

# extracted_from <commit>: the L3-Extracted-From values in its trailer block, with the same pinned
# "Key: value" grammar as sync-upstream.sh, never Git's trailer.* settings. Keep the two in step.
extracted_from() {
  git cat-file commit "$1" | awk -v key="L3-Extracted-From: " '
    !body { if ($0 == "") body = 1; next }
    { line[++n] = $0 }
    END {
      while (n > 0 && line[n] == "") n--
      for (start = n; start > 0 && line[start] != ""; start--) ;
      if (start == 0) exit
      for (i = start + 1; i <= n; i++) if (line[i] !~ /^[A-Za-z0-9-]+: / && line[i] !~ /^[ \t]/) exit
      for (i = start + 1; i <= n; i++) if (index(line[i], key) == 1) { printf "%s%s", sep, substr(line[i], length(key) + 1); sep = " " }
    }'
}

# trusted_extract <stack>: this checkout's extractor, without the gate, on the trusted refs only. It is
# tree arithmetic and runs no codemod or candidate code. Prints the tip it computes.
trusted_extract() {
  local out
  if ! out=$(SYNC_HEAVY_LOCK=none "$here/sync-upstream.sh" extract --no-gate --no-fetch --base "$base" \
    --upstream "$upstream_ref" --main "$main_sha" --stack "$1" 2>&1); then
    printf '%s\n' "$out" >&2
    die "trusted extraction from $1 up to $main_sha failed"
  fi
  printf '%s\n' "$out" >&2
  sed -n 's/^Stack tip: //p' <<<"$out"
}

# authenticate: outside a dry run, the GitHub credential must act as luinbytes; git pushes with it.
publisher=luinbytes
authenticate() {
  [[ $dry_run -eq 0 ]] || return 0
  GH_TOKEN=${GH_TOKEN:-$(gh auth token --hostname github.com)}
  export GH_TOKEN GH_HOST=github.com
  publisher=$(gh api user --hostname github.com --jq .login)
  [[ "$publisher" == luinbytes ]] || die "GitHub credential must act as luinbytes"
  SYNC_GIT_AUTH="Authorization: Basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
  export SYNC_GIT_AUTH
}

# push_ref <lease> <sha> <ref>: an exact-lease push with the authenticated credential (empty lease: new ref).
push_ref() {
  run git --config-env=http.https://github.com/.extraheader=SYNC_GIT_AUTH -c core.hooksPath=/dev/null \
    push "--force-with-lease=$3:$1" origin "$2:$3"
}

# Publishes a candidate extracted by a credential-free job. Runs no candidate code: it recomputes the
# extraction from trusted refs, requires the bundle to hold exactly that tip, then pushes with an exact lease.
publish_stack() {
  local value fetched line tree_diff expected codemod commit answer
  local -a excludes
  for value in "$stack_candidate" "$stack_from" "$main_sha"; do
    [[ "$value" =~ ^[0-9a-f]{40}$ ]] || die "--stack, --stack-from and --main-sha need full SHAs"
  done
  [[ "$(git rev-parse --verify --quiet refs/remotes/origin/l3/stack)" == "$stack_from" ]] ||
    die "origin/l3/stack is not at $stack_from; extract again from its current tip"
  git merge-base --is-ancestor "$main_sha" refs/remotes/origin/main || die "$main_sha is not on origin/main"
  if [[ -n "$bundle" ]]; then
    [[ "$(git bundle list-heads "$bundle")" == "$stack_candidate refs/heads/l3-stack-candidate" ]] ||
      die "the bundle must hold only refs/heads/l3-stack-candidate at $stack_candidate"
    git bundle verify --quiet "$bundle"
    git fetch --quiet --no-tags -- "$bundle" refs/heads/l3-stack-candidate
    fetched=$(git rev-parse --verify 'FETCH_HEAD^{commit}')
    [[ "$fetched" == "$stack_candidate" ]] || die "the bundle holds $fetched, not $stack_candidate"
  elif [[ $bootstrap -eq 0 ]]; then
    die "--stack needs --bundle"
  fi
  git cat-file -e "$stack_candidate^{commit}" 2>/dev/null || die "$stack_candidate is not a local commit"

  # Keep in step with DERIVED_EXCLUDES in sync-upstream.sh; gate-exclude.txt comes from the target.
  excludes=(':(top,exclude)pnpm-lock.yaml' ':(top,exclude,glob)apps/web/src/i18n/translations/*.json'
    ':(top,exclude,glob)apps/mobile/src/i18n/translations/*.json' ':(top,exclude,glob)apps/desktop/src/i18n/translations/*.json')
  while IFS= read -r line; do
    line=$(printf '%s' "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
    [[ -z "$line" || "$line" == "#"* ]] || excludes+=(":(top,exclude)$line")
  done < <(git show "$main_sha:scripts/sync/gate-exclude.txt" 2>/dev/null || true)
  tree_diff=$(git diff-tree -r --name-status --no-renames --ignore-submodules=none "$stack_candidate" "$main_sha" -- . "${excludes[@]}")
  if [[ -n "$tree_diff" ]]; then
    printf '%s\n' "$tree_diff" >&2
    die "$stack_candidate differs from $main_sha on gated paths"
  fi

  if [[ $bootstrap -eq 0 ]]; then
    expected=$(trusted_extract "$stack_from")
    [[ "$expected" == "$stack_candidate" ]] ||
      die "trusted extraction from $stack_from gives ${expected:-nothing}, not the candidate $stack_candidate"
    echo "Verified $stack_candidate: trusted extraction from $stack_from up to $main_sha gives exactly this tip."
  else
    # No trailer to resume from, so nothing can recompute the start: a person confirms it, never CI.
    [[ -z "${CI:-}${GITHUB_ACTIONS:-}" ]] || die "--bootstrap is a manual local push; it never runs in CI"
    codemod=$(codemod_of "$stack_from")
    for commit in $(git rev-list --first-parent "$codemod..$stack_from"); do
      [[ -z "$(extracted_from "$commit")" ]] ||
        die "$stack_from already records L3-Extracted-From in $commit; publish without --bootstrap"
    done
    expected=$(trusted_extract "$stack_candidate")
    [[ "$expected" == "$stack_candidate" ]] ||
      die "$stack_candidate is not complete up to $main_sha: extracting from it gives ${expected:-nothing}"
    echo "Bootstrap: $stack_from has no L3-Extracted-From trailer, so the start of $stack_candidate cannot be recomputed."
    echo "It has the gated tree of $main_sha and records its own provenance up to it."
    if [[ $dry_run -eq 0 ]]; then
      echo "Confirm that 'sync-upstream.sh extract --stack $stack_from --since <checkpoint>' printed this tip with the gate passing."
      printf 'Type the full candidate SHA to push it: ' >&2
      IFS= read -r answer </dev/tty || die "--bootstrap needs a terminal to confirm"
      [[ "$answer" == "$stack_candidate" ]] || die "bootstrap not confirmed"
    fi
  fi
  require_origin
  authenticate
  push_ref "$stack_from" "$stack_candidate" refs/heads/l3/stack
}

if [[ $bootstrap -eq 1 && -z "$stack_candidate" ]]; then die "--bootstrap needs --stack"; fi
if [[ -n "$stack_candidate$stack_from" ]]; then
  publish_stack
  exit 0
fi

blocked_sha=""
if [[ -n "$manifest" ]]; then
  validated_manifest="$work/manifest.json"
  jq -es '
    def sha: type == "string" and test("\\A[0-9a-f]{40}\\z");
    def count: type == "number" and isfinite and . >= 0 and floor == .;
    def status: type == "string" and test("\\A(DD|AU|UD|UA|DU|AA|UU)\\z");
    select(length == 1) | .[0]
    | select(type == "object" and .schema_version == 1)
    | select(.sync_branch | type == "string" and test("\\Async/upstream-[0-9]{8}\\z"))
    | select(if has("base_branch") then
               .base_branch | type == "string" and test("\\A[a-zA-Z0-9_][a-zA-Z0-9_./-]*\\z")
             else true end)
    | [.upstream_sha, .main_sha, .codemod_sha, .last_clean_sha, .first_conflicting_sha,
       .stack_sha, .codemod_source_sha] as $shas
    | select(all($shas[]; sha) and (.stack_ref | type == "string") and (.commits_behind | count))
    | select(if has("stack_source_sha") then .stack_source_sha | sha else true end)
    | select(if has("extract_since") then .extract_since | sha else true end)
    | select(.commits | type == "array" and all(.[];
        type == "object" and (.sha | sha) and (.subject | type == "string")
        and (.conflicts | type == "array" and all(.[];
          type == "object" and (.status | status) and (.path | type == "string") and (.hunks | count)))))
    | select(.auto_resolved_ud | type == "array" and all(.[];
        type == "object" and (.sha | sha) and (.path | type == "string")))
    | select((.remaining_shas | type == "array" and length > 0)
             and .remaining_shas[0] == .first_conflicting_sha
             and .remaining_shas == [.commits[].sha])
    | select(.totals | type == "object" and
        all(.remaining_commits, .conflicted_commits, .conflicted_files, .hunks, .auto_resolved_ud; count))
    | {schema_version, base_branch, sync_branch, upstream_sha, main_sha, codemod_sha,
       last_clean_sha, first_conflicting_sha, stack_sha, stack_source_sha, extract_since, codemod_source_sha, stack_ref,
       commits_behind, remaining_shas,
       commits: [.commits[] | {sha, subject, conflicts: [.conflicts[] | {status, path, hunks}]}],
       auto_resolved_ud: [.auto_resolved_ud[] | {sha, path}],
       totals: (.totals | {remaining_commits, conflicted_commits, conflicted_files, hunks, auto_resolved_ud})}
    | if .base_branch == null then del(.base_branch) else . end
    | if .stack_source_sha == null then del(.stack_source_sha) else . end
    | if .extract_since == null then del(.extract_since) else . end
  ' "$manifest" >"$validated_manifest" || die "invalid manifest: $manifest"
  manifest_refs=$(jq -r '
    [.sync_branch, .upstream_sha, .main_sha, .codemod_sha, .last_clean_sha,
     .stack_sha, .first_conflicting_sha, .commits_behind, (.base_branch // "-")] | join(" ")
  ' "$validated_manifest")
  read -r manifest_branch manifest_upstream manifest_main codemod_sha blocked_sha \
    stack_sha first_conflict commits_behind manifest_base <<<"$manifest_refs"
  stack_source_sha=$(jq -r '.stack_source_sha // empty' "$validated_manifest")
  extract_since=$(jq -r '.extract_since // empty' "$validated_manifest")
  branch=${branch:-$manifest_branch}
  upstream_sha=${upstream_sha:-$manifest_upstream}
  main_sha=${main_sha:-$manifest_main}
  [[ "$branch" == "$manifest_branch" && "$upstream_sha" == "$manifest_upstream" ]] ||
    die "the branch and upstream must match the manifest"
  [[ "$manifest_base" == - || "$manifest_base" == "$base" ]] || die "--base must match the manifest's base branch"
fi

[[ "$branch" =~ ^sync/upstream-[0-9]{8}$ ]] || die "expected --branch sync/upstream-<YYYYMMDD>"
main_sha=${main_sha:-$(git rev-parse --verify "$base_ref^{commit}")}
[[ "$main_sha" =~ ^[0-9a-f]{40}$ ]] || die "unexpected base SHA: $main_sha"
if [[ $blocked -eq 1 ]]; then
  [[ "$main_sha" == "$manifest_main" ]] || die "the base must match the manifest for --blocked"
elif [[ -n "$manifest" ]]; then
  git merge-base --is-ancestor "$manifest_main" "$main_sha" || die "$main_sha must descend from manifest base $manifest_main"
fi
git merge-base --is-ancestor "$main_sha" "$base_ref" || die "$main_sha is not on origin/$base"

ref="refs/heads/$branch"
if [[ -n "$bundle" ]]; then
  heads=$(git bundle list-heads "$bundle")
  [[ "$(awk '{print $2}' <<<"$heads")" == "$ref" ]] || die "the bundle must hold only $ref"
  git bundle verify --quiet "$bundle"
  # Import only objects and FETCH_HEAD so a local branch can never be overwritten.
  git fetch --quiet --no-tags -- "$bundle" "$ref"
  tip=$(git rev-parse --verify 'FETCH_HEAD^{commit}')
else
  tip=$(git rev-parse --verify "$ref^{commit}")
fi

if [[ -n "$blocked_sha" ]]; then
  if [[ "$(git rev-list --parents -n 1 "$codemod_sha")" != "$codemod_sha $upstream_sha" ||
    "$(git log -1 --format=%s "$codemod_sha")" != "chore(sync): apply the L3 rebrand codemod"* ]] ||
    ! git merge-base --is-ancestor "$codemod_sha" "$blocked_sha"; then
    die "the partial branch must descend from upstream and the codemod commit"
  fi
fi

if [[ $blocked -eq 1 ]]; then
  [[ "$tip" == "$blocked_sha" ]] || die "$ref must be at the manifest's last clean pick"
  workflow_diff=$(git diff-tree -r --name-status --no-renames --ignore-submodules=none --diff-filter=d \
    "$main_sha" "$tip" -- .github/workflows .github/actions)
  if [[ -n "$workflow_diff" ]]; then
    printf '%s\n' "$workflow_diff" >&2
    die "partial branch workflow or action paths differ from $main_sha"
  fi
else
  read -r _ first second extra <<<"$(git rev-list --parents -n 1 "$tip")"
  if [[ "$first" != "$main_sha" || -z "$second" || -n "$extra" ||
    "$(git log -1 --format=%s "$tip")" != "chore(sync): adopt upstream"* ]]; then
    die "$ref must be an adopt commit with base $main_sha as the first of its two parents"
  fi
  if [[ -n "$blocked_sha" ]]; then
    git merge-base --is-ancestor "$blocked_sha" "$second" || die "the adopt candidate must extend $blocked_sha"
  fi
  [[ -s "$report" ]] || die "missing PR report: $report"
fi

require_origin

# shellcheck disable=SC2016 # Resolver commands show literal shell expressions.
write_issue_body() {
  local detail=$1
  printf '%s\n\n- Base `%s` at `%s`\n- Upstream `%s` (%s commits since the stack base)\n' \
    "$issue_marker" "$base" "$main_sha" "$upstream_sha" "$commits_behind"
  printf -- '- First conflicting stack commit `%s`\n- Partial branch `%s` at `%s`\n- %s\n\n' \
    "$first_conflict" "$branch" "$blocked_sha" "$totals"

  case "$detail" in
    full)
      jq -r '
        def cell: @html | gsub("[|]"; "&#124;") | gsub("`"; "&#96;") |
          gsub("\\\\"; "&#92;") | gsub("(?<char>[\\[\\]*_~])"; "&#" + (.char | explode | .[0] | tostring) + ";") |
          gsub("[\r\n\t]"; " ");
        .commits[] |
        "### `\(.sha)`\n",
        (if .conflicts == [] then "No conflicts during the diagnostic replay."
         else "| Status | Path | Hunks |", "| --- | --- | ---: |",
           (.conflicts[] | "| \(.status) | <code>\(.path | cell)</code> | \(.hunks) |")
         end), ""
      ' "$validated_manifest"
      ;;
    abbreviated)
      jq -r '.commits[] |
        "- `\(.sha)` · \(.conflicts | length) conflicted paths, \([.conflicts[].hunks] | add // 0) hunks"' \
        "$validated_manifest"
      printf '\n'
      ;;
  esac
  if [[ "$detail" != full ]]; then
    printf 'The full conflict listing exceeds the GitHub issue body limit. '
    if [[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]]; then
      printf 'Download `manifest.json` from the [sync workflow artifact](https://github.com/%s/actions/runs/%s).\n\n' \
        "$repo" "$GITHUB_RUN_ID"
    else
      printf 'Get the manifest from the publisher at this path.\n\n```text\n'
      jq -nr --arg path "$manifest" '$path | tojson | gsub("`"; "\\u0060")'
      printf '```\n\n'
    fi
  fi
  cat <<'EOF'
## Resolve the stack

1. Save the manifest JSON to a file and set `manifest` to its absolute path.
2. Fetch the partial branch and stack. Recreate the stack the sync extracted up to the base commit, then check out the partial branch and verify its tip.
EOF
  printf '\n```sh\ngit fetch origin refs/heads/%s:refs/remotes/origin/%s refs/heads/l3/stack:refs/remotes/origin/l3/stack\nscripts/sync/sync-upstream.sh extract --base %s --main %s --stack %s%s --no-gate # Stack tip: %s\ngit switch --track origin/%s\ntest "$(git rev-parse HEAD)" = %s\n```\n\n' \
    "$branch" "$branch" "$base" "$main_sha" "${stack_source_sha:-origin/l3/stack}" "${extract_since:+ --since $extract_since}" \
    "$stack_sha" "$branch" "$blocked_sha"
  cat <<'EOF'
3. Cherry-pick the remaining commits in order. Resolve each conflict, stage the result, and run `git cherry-pick --continue`. If Git refuses an empty resolution, run `git commit --allow-empty --no-edit` and continue any remaining picks. Keep each original subject. Finish requires `--allow-empty <original-sha>` for each non-empty original deliberately resolved as empty.
EOF
  if [[ "$detail" == totals ]]; then
    cat <<'EOF'

```sh
jq -r '.remaining_shas[]' "$manifest" | git cherry-pick --keep-redundant-commits --stdin
```

EOF
  else
    printf '\n```sh\ngit cherry-pick --keep-redundant-commits %s\n```\n\n' \
      "$(jq -r '.remaining_shas | join(" ")' "$validated_manifest")"
  fi
  cat <<'EOF'
4. Switch to the trusted checkout and run `finish` without publishing credentials. Finish extracts `origin/l3/stack` up to the base commit again and requires the same stack. If l3/stack moved since the sync, independently verify the tip it had then before passing `--stack <ref>`. Record paths deliberately kept upstream with `--decisions <file>` or `--keep-upstream <path>`.
EOF
  printf '\n```sh\ngit fetch origin refs/heads/%s:refs/remotes/origin/%s\ngit switch --detach origin/%s\nscripts/sync/sync-upstream.sh finish --base %s --branch %s --manifest "$manifest"\n```\n\n' \
    "$base" "$base" "$base" "$base" "$branch"
  cat <<'EOF'
5. Publish from the trusted checkout, then close this issue once the PR is open. Lu merges the PR.
EOF
  printf '\n```sh\nscripts/sync/publish.sh --base %s --branch %s --manifest "$manifest"\n```\n\n' \
    "$base" "$branch"
  if [[ "$detail" == full ]]; then
    printf '<details>\n<summary>Blocked manifest JSON</summary>\n\n```json\n'
    jq -r 'tojson | gsub("`"; "\\u0060")' "$validated_manifest"
    printf '```\n\n</details>\n'
  fi
}

if [[ $blocked -eq 1 ]]; then
  title="Sync blocked: upstream ${upstream_sha:0:10} (${branch#sync/upstream-})"
  issue_marker="<!-- l3-sync:partial=$blocked_sha -->"
  issue_body="$work/issue.md"
  totals=$(jq -r '.totals |
    "\(.remaining_commits) remaining commits, \(.conflicted_commits) with conflicts, \(.conflicted_files) files, \(.hunks) hunks"' \
    "$validated_manifest")
  for detail in full abbreviated totals; do
    write_issue_body "$detail" >"$issue_body"
    issue_bytes=$(wc -c <"$issue_body")
    if (( issue_bytes <= 60000 )); then break; fi
  done
  (( issue_bytes <= 60000 )) || die "issue body still exceeds 60,000 bytes"
  if [[ $dry_run -eq 1 ]]; then
    printf 'Issue body: %d bytes (%s)\n' "$issue_bytes" "$detail"
  fi
fi

if [[ $dry_run -eq 1 ]]; then
  print_command git ls-remote --heads "$push_urls" "$ref"
  # A preview assumes a new branch, or the expected blocked ref for a resolver push.
  remote_sha=""
  if [[ $blocked -eq 0 ]]; then remote_sha=$blocked_sha; fi
else
  authenticate
  remote=$(git ls-remote --heads "$push_urls" "$ref")
  remote_sha=${remote%%[[:space:]]*}
fi

if [[ "$remote_sha" == "$tip" ]]; then
  if [[ $blocked -eq 0 ]]; then
    open_prs=$(gh pr list --repo "$repo" --base "$base" --head "$branch" --state open --json number --jq length)
    [[ "$open_prs" == 0 ]] || die "$branch is already on origin with an open PR"
    echo "$branch is already on origin at $tip without an open PR. Opening the PR."
  fi
else
  lease=""
  if [[ $blocked -eq 0 && -n "$blocked_sha" ]]; then
    lease=$blocked_sha
  fi
  [[ "$remote_sha" == "$lease" ]] || die "$branch on origin does not match the expected ref; refusing the push"
  push_ref "$lease" "$tip" "$ref"
fi

if [[ $blocked -eq 0 ]]; then
  run gh pr create --repo "$repo" --base "$base" --head "$branch" \
    --title "chore(sync): adopt upstream ${branch#sync/upstream-}" --body-file "$report"
  exit 0
fi

find_label=(gh label list --repo "$repo" --search sync-blocked --json name --jq 'any(.[]; .name == "sync-blocked")')
issue_filter=$(jq -nr --arg author "$publisher" --arg marker "$issue_marker" '
  ".[] | select(.pull_request == null and .user.login == \($author | @json) and
    ((.body // \"\") | contains(\($marker | @json)))) | .html_url"
')
find_issue=(gh api --paginate "repos/$repo/issues?state=open&per_page=100" --jq "$issue_filter")
create_label=(gh label create sync-blocked --repo "$repo" --color d93f0b --description "Upstream sync needs conflict resolution")
create_issue=(gh issue create --repo "$repo" --title "$title" --label sync-blocked --body-file "$issue_body")

if [[ $dry_run -eq 1 ]]; then
  print_command "${find_label[@]}"
  print_command "${create_label[@]}"
  print_command "${find_issue[@]}"
  print_command "${create_issue[@]}"
  print_command gh issue edit '<existing-issue-url>' --repo "$repo" --add-label sync-blocked --body-file "$issue_body"
  printf '\n'
  cat "$issue_body"
  issue_url='<issue-url>'
else
  has_label=$("${find_label[@]}")
  if [[ "$has_label" != true ]]; then
    "${create_label[@]}"
  fi
  issue_url=$("${find_issue[@]}")
  if [[ -n "$issue_url" ]]; then
    issue_url=${issue_url%%$'\n'*}
    gh issue edit "$issue_url" --repo "$repo" --add-label sync-blocked --body-file "$issue_body"
  else
    issue_url=$("${create_issue[@]}")
    echo "$issue_url"
  fi
fi

if [[ "$board" == no ]]; then
  exit 0
fi
if [[ "$board" == auto && -z "${VERCEL_TOKEN:-}" ]]; then
  echo "publish-sync: VERCEL_TOKEN is unset. Skipping the Board post. Use --board for local authentication." >&2
  exit 0
fi

post="$work/board.md"
printf '[T3: l3-sync] @luinbytes/moxie\n\nIssue %s\nBranch %s\nBase %s\nUpstream %s\n%s.\n' \
  "$issue_url" "$branch" "$base" "$upstream_sha" "$totals" >"$post"
board_command=(board post merge-gate --as dot --file "$post" --idempotency-key "l3-sync-$blocked_sha")
if [[ -n "${VERCEL_BOARD_URL:-}" ]]; then
  board_command+=(--url "$VERCEL_BOARD_URL")
fi
if [[ -n "${VERCEL_TOKEN:-}" ]]; then
  if [[ $dry_run -eq 1 ]]; then
    print_command vercel --token "\$VERCEL_TOKEN" "${board_command[@]}"
  else
    vercel --token "$VERCEL_TOKEN" "${board_command[@]}"
  fi
else
  run vercel "${board_command[@]}"
fi
if [[ $dry_run -eq 1 ]]; then cat "$post"; fi
