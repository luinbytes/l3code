#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/sync/publish.sh [options]

  --branch <name>        sync/upstream-<YYYYMMDD> (defaults to the manifest branch)
  --main-sha <sha>       expected main commit (defaults to the manifest or origin/main)
  --upstream-sha <sha>   expected upstream commit for a blocked bundle
  --bundle <file>        read the branch from this bundle instead of the local ref
  --report <file>        PR body (default <git dir>/sync-report.md)
  --manifest <file>      blocked manifest, also required when publishing after finish
  --blocked              publish the partial branch and open or update its issue
  --board                post to the Board using local Vercel authentication if needed
  --no-board             skip the Board post
  --dry-run              verify local inputs and print planned writes without contacting services
  -h, --help             show this help
EOF
}

die() {
  echo "publish-sync: $*" >&2
  exit 1
}

branch=""
main_sha=""
upstream_sha=""
bundle=""
report=""
manifest=""
blocked=0
board=auto
dry_run=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --branch | --main-sha | --upstream-sha | --bundle | --report | --manifest)
      [[ $# -ge 2 && -n "$2" ]] || die "$1 needs a value"
      case "$1" in
        --branch) branch=$2 ;;
        --main-sha) main_sha=$2 ;;
        --upstream-sha) upstream_sha=$2 ;;
        --bundle) bundle=$2 ;;
        --report) report=$2 ;;
        --manifest) manifest=$2 ;;
      esac
      shift 2 ;;
    --blocked) blocked=1; shift ;;
    --board) board=yes; shift ;;
    --no-board) board=no; shift ;;
    --dry-run) dry_run=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

repo=luinbytes/l3code
git_dir=$(git rev-parse --path-format=absolute --git-common-dir)
report=${report:-"$git_dir/sync-report.md"}
if [[ $blocked -eq 1 ]]; then
  manifest=${manifest:-"$git_dir/sync-manifest.json"}
fi

blocked_sha=""
if [[ -n "$manifest" ]]; then
  manifest_refs=$(jq -er '
    select(.schema_version == 1 and (.sync_branch | test("^sync/upstream-[0-9]{8}$")))
    | [.upstream_sha, .main_sha, .codemod_sha, .last_clean_sha, .first_conflicting_sha,
       .stack_sha, .codemod_source_sha] as $shas
    | select(all($shas[]; type == "string" and test("^[0-9a-f]{40}$")))
    | select((.remaining_shas | type == "array" and length > 0)
             and all(.remaining_shas[]; type == "string" and test("^[0-9a-f]{40}$"))
             and .remaining_shas[0] == .first_conflicting_sha
             and .remaining_shas == [.commits[].sha])
    | [.sync_branch, .upstream_sha, .main_sha, .codemod_sha, .last_clean_sha]
    | join(" ")
  ' "$manifest") || die "invalid manifest: $manifest"
  read -r manifest_branch manifest_upstream manifest_main codemod_sha blocked_sha <<<"$manifest_refs"
  branch=${branch:-$manifest_branch}
  upstream_sha=${upstream_sha:-$manifest_upstream}
  main_sha=${main_sha:-$manifest_main}
  [[ "$branch" == "$manifest_branch" && "$upstream_sha" == "$manifest_upstream" && "$main_sha" == "$manifest_main" ]] ||
    die "the branch, upstream and main must match the manifest"
fi

[[ "$branch" =~ ^sync/upstream-[0-9]{8}$ ]] || die "expected --branch sync/upstream-<YYYYMMDD>"
main_sha=${main_sha:-$(git rev-parse --verify 'refs/remotes/origin/main^{commit}')}
[[ "$main_sha" =~ ^[0-9a-f]{40}$ ]] || die "unexpected main SHA: $main_sha"
if [[ $dry_run -eq 0 || -n "$bundle" ]]; then
  git merge-base --is-ancestor "$main_sha" refs/remotes/origin/main || die "$main_sha is not on origin/main"
fi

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
else
  read -r _ first second extra <<<"$(git rev-list --parents -n 1 "$tip")"
  if [[ "$first" != "$main_sha" || -z "$second" || -n "$extra" ||
    "$(git log -1 --format=%s "$tip")" != "chore(sync): adopt upstream"* ]]; then
    die "$ref must be an adopt commit with main $main_sha as the first of its two parents"
  fi
  if [[ -n "$blocked_sha" ]]; then
    git merge-base --is-ancestor "$blocked_sha" "$second" || die "the adopt candidate must extend $blocked_sha"
  fi
  [[ -s "$report" ]] || die "missing PR report: $report"
fi

push_urls=$(git remote get-url --push --all origin)
case "$push_urls" in
  https://github.com/luinbytes/l3code | https://github.com/luinbytes/l3code.git) ;;
  *) die "origin must have one HTTPS push URL for $repo" ;;
esac

print_command() {
  printf '$'
  printf ' %q' "$@"
  printf '\n'
}

run() {
  if [[ $dry_run -eq 1 ]]; then print_command "$@"; else "$@"; fi
}

work=$(mktemp -d "${TMPDIR:-/tmp}/l3-sync-publish.XXXXXX")
trap 'rm -rf "$work"' EXIT

# shellcheck disable=SC2016 # Resolver commands show literal shell expressions.
write_issue_body() {
  local abbreviated=${1:-0}
  jq -r '"- Upstream `\(.upstream_sha)` (\(.commits_behind) commits since the stack base)
- First conflicting stack commit `\(.first_conflicting_sha)`
- Partial branch `\(.sync_branch)` at `\(.last_clean_sha)`"' "$manifest"
  printf -- '- %s\n\n' "$totals"
  if [[ $abbreviated -eq 0 ]]; then
    jq -r '
      def cell: @html | gsub("[|]"; "&#124;") | gsub("[\r\n]"; " ");
      .commits[] |
      "### `\(.sha)` \(.subject | cell)\n",
      (if .conflicts == [] then "No conflicts during the diagnostic replay."
       else "| Status | Path | Hunks |", "| --- | --- | ---: |",
         (.conflicts[] | "| \(.status | cell) | <code>\(.path | cell)</code> | \(.hunks) |")
       end), ""
    ' "$manifest"
  else
    jq -r '.commits[] |
      "- `\(.sha)` · \(.conflicts | length) conflicted paths, \([.conflicts[].hunks] | add // 0) hunks"' "$manifest"
    printf '\nThe full conflict listing exceeds the GitHub issue body limit. '
    if [[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]]; then
      printf 'Download `manifest.json` from the [sync workflow artifact](https://github.com/%s/actions/runs/%s).\n\n' \
        "$repo" "$GITHUB_RUN_ID"
    else
      printf 'Get the manifest file from the publisher.\n\n'
    fi
  fi
  cat <<'EOF'
## Resolve the stack

1. Save the manifest JSON to a file and set `manifest` to its absolute path. Use a local checkout with the sync scripts from `main`.
2. Fetch the partial branch and the pinned stack. Check out the partial branch and verify its tip matches the manifest.
EOF
  printf '\n```sh\ngit fetch origin refs/heads/%s:refs/remotes/origin/%s %s\ngit switch --track origin/%s\ntest "$(git rev-parse HEAD)" = %s\n```\n\n' \
    "$branch" "$branch" "$(jq -r '.stack_sha' "$manifest")" "$branch" "$blocked_sha"
  cat <<'EOF'
3. Cherry-pick the remaining commits in the order shown. Resolve each conflict, stage the result, and run `git cherry-pick --continue`. If Git refuses an empty resolution, run `git commit --allow-empty --no-edit` and continue any remaining picks. Keep each original subject.
EOF
  printf '\n```sh\ngit cherry-pick --keep-redundant-commits %s\n```\n\n' "$(jq -r '.remaining_shas | join(" ")' "$manifest")"
  cat <<'EOF'
4. Switch off the resolved branch and run `finish` from the checkout with the sync scripts.
EOF
  printf '\n```sh\ngit switch --detach origin/main\nscripts/sync/sync-upstream.sh finish --branch %s --manifest "$manifest"\n```\n\n' "$branch"
  cat <<'EOF'
5. Publish the finished branch, then close this issue once the PR is open. Lu merges the PR.
EOF
  printf '\n```sh\nscripts/sync/publish.sh --branch %s --manifest "$manifest"\n```\n\n' "$branch"
  if [[ $abbreviated -eq 0 ]]; then
    printf '<details>\n<summary>Blocked manifest JSON</summary>\n\n````json\n'
    jq -c . "$manifest"
    printf '````\n\n</details>\n'
  fi
}

if [[ $blocked -eq 1 ]]; then
  title="Sync blocked: upstream ${upstream_sha:0:10} (${branch#sync/upstream-})"
  issue_body="$work/issue.md"
  totals=$(jq -er '.totals |
    "\(.remaining_commits) remaining commits, \(.conflicted_commits) with conflicts, \(.conflicted_files) files, \(.hunks) hunks"' "$manifest")
  write_issue_body >"$issue_body"
  if (( $(wc -c <"$issue_body") > 65536 )); then
    write_issue_body 1 >"$issue_body"
  fi
fi

if [[ $dry_run -eq 1 ]]; then
  print_command git ls-remote --heads "$push_urls" "$ref"
  # A preview assumes a new branch, or the expected blocked ref for a resolver push.
  remote_sha=""
  if [[ $blocked -eq 0 ]]; then remote_sha=$blocked_sha; fi
else
  GH_TOKEN=${GH_TOKEN:-$(gh auth token --hostname github.com)}
  export GH_TOKEN GH_HOST=github.com
  [[ "$(gh api user --hostname github.com --jq .login)" == luinbytes ]] ||
    die "GitHub credential must act as luinbytes"
  SYNC_GIT_AUTH="Authorization: Basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
  export SYNC_GIT_AUTH
  remote=$(git ls-remote --heads "$push_urls" "$ref")
  remote_sha=${remote%%[[:space:]]*}
fi

if [[ "$remote_sha" == "$tip" ]]; then
  if [[ $blocked -eq 0 ]]; then
    open_prs=$(gh pr list --repo "$repo" --head "$branch" --state open --json number --jq length)
    [[ "$open_prs" == 0 ]] || die "$branch is already on origin with an open PR"
    echo "$branch is already on origin at $tip without an open PR. Opening the PR."
  fi
else
  lease=""
  if [[ $blocked -eq 0 && -n "$blocked_sha" ]]; then
    lease=$blocked_sha
  fi
  [[ "$remote_sha" == "$lease" ]] || die "$branch on origin does not match the expected ref; refusing the push"
  run git --config-env=http.https://github.com/.extraheader=SYNC_GIT_AUTH -c core.hooksPath=/dev/null \
    push --force-with-lease="$ref:$lease" origin "$tip:$ref"
fi

if [[ $blocked -eq 0 ]]; then
  run gh pr create --repo "$repo" --base main --head "$branch" \
    --title "chore(sync): adopt upstream ${branch#sync/upstream-}" --body-file "$report"
  exit 0
fi

find_label=(gh label list --repo "$repo" --search sync-blocked --json name --jq 'any(.[]; .name == "sync-blocked")')
issue_filter=".[] | select(.pull_request == null and .title == $(jq -n --arg title "$title" '$title')) | .html_url"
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
printf '[T3: l3-sync] @luinbytes/moxie\n\nIssue %s\nBranch %s\nUpstream %s\n%s.\n' \
  "$issue_url" "$branch" "$upstream_sha" "$totals" >"$post"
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
