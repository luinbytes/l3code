#!/usr/bin/env bash
# Rebuilds L3 Code on a newer upstream T3 Code commit. See scripts/sync/SYNC.md.
# Bash 3.2 compatible (macOS): no mapfile, no associative arrays.
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/sync/sync-upstream.sh [gate|fold|sync|finish|extract] [options]

Commands:
  gate   Rebuild the stack on its own base (codemod + l3/stack) and require the
         result to match the L3 base, except derived and gate-excluded paths.
  fold   Run the gate assembly, then commit the L3 base's version of every differing
         path on top of the stack. When the base's scripts/rebrand differs from the
         stack's, the assembly uses the base's codemod (rebuilding the codemod
         commit) and the folded stack must pass the gate with its own rules.
         Prints the commit and the push command.
  sync   (default) gate, then rebuild the stack on the upstream ref, check
         domains, regenerate the lockfile and i18n catalogs, run checks, write
         a report, and only then create the branch sync/upstream-<date>.
         An unresolved conflict writes a manifest, saves the partial branch,
         and exits 3.
  finish Verify the resolved stack on --branch against the blocked manifest,
         then run the remaining sync gates and advance the branch to the adopt commit.
  extract
         Extend the stack with one commit per merged nightly PR since the checkpoint
         named by its newest L3-Extracted-From trailer, up to --main (default
         origin/main), then run the gate. Prints the new tip and, once gated, the push.

Options:
  --upstream <ref>      upstream ref (default upstream/main)
  --base <branch>       target branch on origin (default nightly)
  --main <ref>          L3 base ref (default origin/<base>, or pinned SHA for finish)
  --stack <ref>         trusted patch stack ref (default origin/l3/stack)
  --codemod-from <ref>  take scripts/rebrand from this ref (finish uses the pinned source)
  --skip-checks         sync/finish: skip typecheck, lint, Knip, i18n, tests and the desktop build
  --no-fetch            do not fetch origin and upstream
  --report <file>       sync/finish: report path (default <git dir>/sync-report.md)
  --manifest <file>     sync/finish: blocked manifest (default <git dir>/sync-manifest.json)
  --branch <name>       finish: resolved local sync branch, unchecked out
  --verify-only         finish: verify the stack, base changes and domains without installing
  --allow-empty <sha>   finish: permit an empty resolution of this stack commit (repeatable)
  --keep-upstream <path> finish: permit leaving this path upstream (repeatable)
  --decisions <file>    finish: read keep-upstream decisions with a stack SHA, path and reason
  --date <YYYYMMDD>     sync: branch date (default today, UTC)
  --since <ref>         sync/finish/extract: checkpoint a stack without any trailer reproduces (one-time bootstrap)
  --no-gate             extract: skip the codemod gate (tree arithmetic only; never prints a push)
  -h, --help            show this help

Environment:
  SYNC_PNPM          install command (default: vp env exec with the pinned node and pnpm,
                     then pnpm install --no-frozen-lockfile)
  SYNC_HEAVY_LOCK    lock file serialising the codemod, install, i18n and checks
                     (default /tmp/l3-heavy.lock), taken with flock or lockf. With
                     neither tool the script fails unless this is set to "none".
EOF
}

CODEMOD_SUBJECT="chore(sync): apply the L3 rebrand codemod"
DOMAINS='t3\.codes|t3coderelay|t3tools\.com|t3\.sh|t3\.gg|pinglabs|clerk|posthog|phc_|axiom\.co|u\.expo\.dev|registry\.npmjs\.org/t3|pingdotgg'
DERIVED_EXCLUDES=(
  ':(top,exclude)pnpm-lock.yaml'
  ':(top,exclude,glob)apps/web/src/i18n/translations/*.json'
  ':(top,exclude,glob)apps/mobile/src/i18n/translations/*.json'
  ':(top,exclude,glob)apps/desktop/src/i18n/translations/*.json'
)
REBRAND_FILES="l3-codemod.ts rules.json allowlist.txt"

command_name=sync
case "${1:-}" in
  gate | fold | sync | finish | extract)
    command_name=$1
    shift
    ;;
esac

upstream_ref=upstream/main
base=nightly
main_ref=""
stack_ref=refs/remotes/origin/l3/stack
codemod_from=""
skip_checks=0
fetch=1
report=""
manifest=""
sync_branch=""
allow_empty=""
keep_upstream=()
decisions_file=""
verify_only=0
since=""
gate_extract=1
date_stamp=$(date -u +%Y%m%d)

need_value() {
  if [[ $# -lt 2 || -z "$2" ]]; then
    echo "sync-upstream: $1 needs a value" >&2
    exit 64
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --upstream) need_value "$@"; upstream_ref=$2; shift 2 ;;
    --base) need_value "$@"; base=$2; shift 2 ;;
    --main) need_value "$@"; main_ref=$2; shift 2 ;;
    --stack) need_value "$@"; stack_ref=$2; shift 2 ;;
    --codemod-from) need_value "$@"; codemod_from=$2; shift 2 ;;
    --skip-checks) skip_checks=1; shift ;;
    --no-fetch) fetch=0; shift ;;
    --report) need_value "$@"; report=$2; shift 2 ;;
    --manifest) need_value "$@"; manifest=$2; shift 2 ;;
    --branch) need_value "$@"; sync_branch=$2; shift 2 ;;
    --verify-only) verify_only=1; shift ;;
    --keep-upstream) need_value "$@"; keep_upstream+=("$2"); shift 2 ;;
    --decisions) need_value "$@"; decisions_file=$2; shift 2 ;;
    --allow-empty)
      need_value "$@"
      if [[ $command_name != finish || ! "$2" =~ ^[0-9a-f]{40}$ ]]; then
        echo "sync-upstream: --allow-empty requires finish and a full stack commit SHA" >&2
        exit 64
      fi
      allow_empty="$allow_empty $2"
      shift 2
      ;;
    --date) need_value "$@"; date_stamp=$2; shift 2 ;;
    --since) need_value "$@"; since=$2; shift 2 ;;
    --no-gate) gate_extract=0; shift ;;
    -h | --help) usage; exit 0 ;;
    *) echo "sync-upstream: unknown argument: $1" >&2; usage >&2; exit 64 ;;
  esac
done

if [[ $command_name != finish && ( $verify_only -eq 1 || ${#keep_upstream[@]} -gt 0 || -n "$decisions_file" ) ]]; then
  echo "sync-upstream: --verify-only, --keep-upstream and --decisions are only for finish" >&2
  exit 64
fi

if [[ $command_name != extract && $gate_extract -eq 0 ]]; then
  echo "sync-upstream: --no-gate is only for extract" >&2
  exit 64
fi
if [[ ( $command_name == gate || $command_name == fold ) && -n "$since" ]]; then
  echo "sync-upstream: --since is only for sync, finish and extract" >&2
  exit 64
fi

if ! [[ "$base" =~ ^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$ ]] || ! git check-ref-format --branch "$base" >/dev/null 2>&1; then
  echo "sync-upstream: expected a plain branch name for --base" >&2
  exit 64
fi

if [[ ! "$date_stamp" =~ ^[0-9]{8}$ ]]; then
  echo "sync-upstream: --date must be YYYYMMDD" >&2
  exit 64
fi

repo=$(git rev-parse --show-toplevel)
cd "$repo"
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "sync-upstream: the working tree has uncommitted changes; commit or set them aside first." >&2
  exit 1
fi
git_dir=$(git rev-parse --path-format=absolute --git-common-dir)
report=${report:-"$git_dir/sync-report.md"}
manifest=${manifest:-"$git_dir/sync-manifest.json"}
if [[ "$manifest" != /* ]]; then manifest="$repo/$manifest"; fi

if [[ $command_name == finish ]]; then
  if [[ ! "$sync_branch" =~ ^sync/upstream-[0-9]{8}$ ]]; then
    echo "sync-upstream: finish needs --branch sync/upstream-<YYYYMMDD>" >&2
    exit 64
  fi
  date_stamp=${sync_branch#sync/upstream-}
  fetch=0
  if ! manifest_refs=$(jq -ers --arg branch "$sync_branch" --arg base "$base" '
    def sha: type == "string" and test("\\A[0-9a-f]{40}\\z");
    select(length == 1) | .[0]
    | select(type == "object" and .schema_version == 1 and .sync_branch == $branch
             and (if has("base_branch") then .base_branch == $base else true end)
             and (if has("extract_since") then .extract_since | sha else true end))
    | [.upstream_sha, .main_sha, .stack_sha, .codemod_source_sha, .codemod_sha, .last_clean_sha] as $refs
    | select(all($refs[]; sha) and
             (.remaining_shas | type == "array" and length > 0 and all(.[]; sha)) and
             .first_conflicting_sha == .remaining_shas[0])
    | ($refs + [.extract_since // "-"] | join(" ")), .remaining_shas[]
  ' "$manifest"); then
    echo "sync-upstream: invalid manifest for $sync_branch on base $base: $manifest" >&2
    exit 1
  fi
  read -r upstream_ref pinned_main pinned_stack codemod_from new_codemod_commit last_clean_sha manifest_since \
    <<<"${manifest_refs%%$'\n'*}"
  if [[ $manifest_since != - ]]; then
    # The sync extracted a trailer-less stack from this checkpoint; finish must start there too.
    if [[ -n "$since" && "$(git rev-parse --verify --quiet --end-of-options "$since^{commit}")" != "$manifest_since" ]]; then
      echo "sync-upstream: --since must match the manifest's extract_since $manifest_since" >&2
      exit 64
    fi
    since=$manifest_since
  fi
  manifest_remaining=${manifest_refs#*$'\n'}
  main_ref=${main_ref:-$pinned_main}
elif [[ -n "$sync_branch" ]]; then
  echo "sync-upstream: --branch is only for finish" >&2
  exit 64
else
  sync_branch="sync/upstream-$date_stamp"
fi
if [[ $command_name == extract ]]; then main_ref=${main_ref:-refs/remotes/origin/main}; fi
main_ref=${main_ref:-refs/remotes/origin/$base}

# Serialise heavy steps with other processes on this machine: flock (Linux), lockf (macOS).
# Fail closed: running unlocked needs an explicit SYNC_HEAVY_LOCK=none.
heavy_lock=${SYNC_HEAVY_LOCK:-/tmp/l3-heavy.lock}
if [[ "$heavy_lock" != none ]] && ! command -v flock >/dev/null 2>&1 && [[ ! -x /usr/bin/lockf ]]; then
  echo "sync-upstream: neither flock nor /usr/bin/lockf is available to lock heavy steps." >&2
  echo "  Install flock, or set SYNC_HEAVY_LOCK=none to run them unlocked." >&2
  exit 1
fi
heavy() {
  if [[ "$heavy_lock" == none ]]; then
    "$@"
  elif command -v flock >/dev/null 2>&1; then
    flock "$heavy_lock" "$@"
  else
    /usr/bin/lockf -k "$heavy_lock" "$@"
  fi
}

run_assembled() (
  local directory=$1 name
  local -a environment=("PATH=$PATH")
  shift
  cd "$directory" || exit 1
  while IFS= read -r name; do
    case "$name" in
      HOME | TMPDIR | LANG | LC_* | TERM | CI | GITHUB_ACTIONS | RUNNER_TEMP | NODE_OPTIONS | \
        PNPM_HOME | VP_HOME | VP_NODE_VERSION | COREPACK_HOME | SYNC_HEAVY_LOCK)
        environment+=("$name=${!name}")
        ;;
    esac
  done < <(compgen -e)
  heavy /usr/bin/env -i "${environment[@]}" "$@"
)

if [[ $fetch -eq 1 ]]; then
  git fetch --quiet origin
  git fetch --quiet upstream
fi

resolve() {
  git rev-parse --verify --quiet --end-of-options "$1^{commit}" || {
    echo "sync-upstream: unknown ref $1" >&2
    exit 1
  }
}
upstream_sha=$(resolve "$upstream_ref")
main_sha=$(resolve "$main_ref")
stack_sha=$(resolve "$stack_ref")
if [[ -n "$since" ]]; then since=$(resolve "$since"); fi
# The stack as read from --stack; sync and finish extend it in memory up to their base commit.
stack_source=$stack_sha
if [[ $command_name == finish ]]; then
  if ! git merge-base --is-ancestor "$pinned_main" "$main_sha"; then
    echo "sync-upstream: $main_sha must descend from the manifest's base $pinned_main" >&2
    exit 1
  fi
fi

require_target_main() {
  if ! git merge-base --is-ancestor "$main_sha" "refs/remotes/origin/$base"; then
    echo "sync-upstream: $main_sha is not on origin/$base" >&2
    exit 1
  fi
}
if [[ $command_name == sync ]]; then require_target_main; fi
stack_base=$(git merge-base "$stack_sha" "$upstream_sha")

# load_stack <stack sha>: the codemod commit is the first commit after the stack base; the rest
# is the patch stack. Sets codemod_commit and stack_commits.
codemod_commit=""
stack_commits=""
load_stack() {
  local tip=$1 first_parent
  first_parent=$(git rev-list --reverse --first-parent "$stack_base..$tip")
  codemod_commit=${first_parent%%$'\n'*}
  if [[ -z "$codemod_commit" ]] ||
    [[ "$(git log -1 --format=%s "$codemod_commit")" != "$CODEMOD_SUBJECT"* ]]; then
    echo "sync-upstream: the first commit of $tip after $stack_base is not a codemod commit" >&2
    echo "  expected a subject starting \"$CODEMOD_SUBJECT\"" >&2
    exit 1
  fi
  if [[ -n "$(git rev-list --merges "$codemod_commit..$tip")" ]]; then
    echo "sync-upstream: $tip has merge commits after the codemod commit; keep the stack linear." >&2
    exit 1
  fi
  stack_commits=$(git rev-list --reverse "$codemod_commit..$tip")
}
load_stack "$stack_sha"

work=$(mktemp -d "${TMPDIR:-/tmp}/l3-sync.XXXXXX")
# Worktrees are registered before they are created; cleanup touches only these. The script
# creates its branch as its last step, so cleanup never deletes a branch.
worktrees=""
# shellcheck disable=SC2329 # invoked by the EXIT trap
cleanup() {
  local path
  while IFS= read -r path; do
    [[ -n "$path" ]] || continue
    git -C "$repo" worktree remove --force "$path" >/dev/null 2>&1 || rm -rf "$path"
  done <<<"$worktrees"
  rm -rf "$work"
}
trap cleanup EXIT

# Run git in a temp worktree without the user's hooks or rerere, so nothing resolves or rewrites silently.
# Merge settings are pinned to Git's defaults: extraction replays must give the same trees on any machine.
wgit() {
  local tree=$1
  shift
  git -C "$tree" -c core.hooksPath=/dev/null -c rerere.enabled=false -c commit.gpgSign=false \
    -c core.attributesFile=/dev/null -c diff.renames=true -c merge.renames=true -c merge.renormalize=false \
    -c merge.directoryRenames=conflict -c diff.renameLimit=1000 -c merge.renameLimit=7000 "$@"
}

# new_worktree <name> <commit> [git worktree add options]: sets new_path. Beside the checkout, not in /tmp.
# Hooks are off: a failing post-checkout hook would otherwise leave a half-made worktree behind.
new_path=""
new_worktree() {
  local name=$1 commit=$2
  shift 2
  new_path="$(dirname "$repo")/$(basename "$repo").sync-$$-$name"
  if [[ -e "$new_path" ]]; then
    echo "sync-upstream: $new_path already exists" >&2
    exit 1
  fi
  worktrees="$worktrees$new_path"$'\n'
  git -c core.hooksPath=/dev/null worktree add --quiet "$@" "$new_path" "$commit"
}

# Allowlist lines as grep patterns, filtered as parseAllowlist in l3-codemod.ts does.
load_allow_patterns() {
  sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$1" |
    { grep -v -e '^$' -e '^#' || [[ $? -eq 1 ]]; } >"$work/allow-patterns.txt"
}

# load_codemod <ref>: copies that ref's scripts/rebrand files into $work/rebrand for run_codemod.
codemod_source=""
load_codemod() {
  local file
  codemod_source=$(resolve "$1")
  rm -rf "$work/rebrand"
  mkdir -p "$work/rebrand"
  for file in $REBRAND_FILES; do
    if ! git show "$codemod_source:scripts/rebrand/$file" >"$work/rebrand/$file" 2>/dev/null; then
      echo "sync-upstream: $codemod_source has no scripts/rebrand/$file; pass --codemod-from <ref>" >&2
      exit 1
    fi
  done
  load_allow_patterns "$work/rebrand/allowlist.txt"
}
run_codemod() {
  local tree=$1 upstream_short=$2
  if [[ -e "$tree/scripts/rebrand" ]]; then
    echo "sync-upstream: $tree already has scripts/rebrand; refusing to overwrite it" >&2
    exit 1
  fi
  mkdir -p "$tree/scripts/rebrand"
  cp "$work/rebrand/"* "$tree/scripts/rebrand/"
  echo "Running the codemod on upstream $upstream_short..."
  if ! run_assembled "$tree" node scripts/rebrand/l3-codemod.ts --allow-domains 2>"$work/codemod.log"; then
    cat "$work/codemod.log" >&2
    exit 1
  fi
  rm -rf "$tree/scripts/rebrand"
  wgit "$tree" add -A
  wgit "$tree" commit --quiet --no-verify -m "$CODEMOD_SUBJECT to upstream $upstream_short"
}

auto_resolved=""
dropped=""
conflict_commit=""
conflict_paths=""
pick_status=0
# deleted_by <commit> <path>: succeeds when <commit> itself deletes exactly <path>, renames off.
deleted_by() {
  local commit=$1 path=$2 deleted
  while IFS= read -r -d '' deleted; do
    [[ "$deleted" == "$path" ]] && return 0
  done < <(git diff-tree -r -z --no-renames --diff-filter=D --name-only "$commit^" "$commit")
  return 1
}

# pick_stack <tree> <allow UD> <commits>: sets pick_status 2 on a conflict it may not resolve.
# Results go through globals, never the return code, so errexit stays on inside.
# UD is resolved only when the stack commit deleted that exact path: an upstream rename A->B
# plus a stack deletion of A also shows as UD on B, and must stop for a human.
pick_stack() {
  local tree=$1 allow_ud=$2 commits=$3 commit entry code path unresolved deleted
  : >"$work/auto-resolved.jsonl"
  for commit in $commits; do
    if wgit "$tree" cherry-pick "$commit" >"$work/pick.log" 2>&1; then
      continue
    fi
    if ! wgit "$tree" rev-parse --quiet --verify CHERRY_PICK_HEAD >/dev/null; then
      cat "$work/pick.log" >&2
      exit 1
    fi
    unresolved=""
    deleted=""
    : >"$work/pick-resolved.jsonl"
    while IFS= read -r -d '' entry; do
      code=${entry:0:2}
      path=${entry:3}
      case "$code" in
        DD | AU | UD | UA | DU | AA | UU) ;;
        *) continue ;;
      esac
      if [[ "$code" == UD && "$allow_ud" == 1 ]] && deleted_by "$commit" "$path"; then
        GIT_LITERAL_PATHSPECS=1 wgit "$tree" rm --quiet -- "$path"
        deleted="$deleted- \`$path\`: deleted by stack commit $(git log -1 --format='%h %s' "$commit"), modified upstream; kept deleted"$'\n'
        jq -cn --arg sha "$commit" --arg path "$path" '{sha: $sha, path: $path}' >>"$work/pick-resolved.jsonl"
      else
        unresolved="$unresolved  $code $path"$'\n'
      fi
    done < <(wgit "$tree" status --porcelain=v1 -z --no-renames --untracked-files=no)
    if [[ -n "$unresolved" ]]; then
      wgit "$tree" cherry-pick --abort
      echo "sync-upstream: stack commit $(git log -1 --format='%h %s' "$commit") conflicts:" >&2
      printf '%s' "$unresolved" >&2
      conflict_commit=$commit
      conflict_paths=$unresolved
      pick_status=2
      return 0
    fi
    if wgit "$tree" diff --cached --quiet HEAD; then
      wgit "$tree" cherry-pick --skip
      dropped="$dropped- $(git log -1 --format='%h %s' "$commit")"$'\n'
    else
      GIT_EDITOR=true wgit "$tree" cherry-pick --continue >/dev/null
    fi
    auto_resolved="$auto_resolved$deleted"
    cat "$work/pick-resolved.jsonl" >>"$work/auto-resolved.jsonl"
  done
  pick_status=0
}

# Simulate only the remaining picks, keeping the real branch at the last clean pick.
write_blocked_manifest() {
  local commit entry code path hunks subject temp diagnostic
  temp="$manifest.tmp.$$"
  new_worktree diagnostic "$last_clean_sha" --detach
  diagnostic=$new_path
  : >"$work/remaining.jsonl"
  for commit in $stack_commits; do
    [[ "$commit" == "$conflict_commit" || -s "$work/remaining.jsonl" ]] || continue
    : >"$work/conflicts.jsonl"
    if ! wgit "$diagnostic" cherry-pick --keep-redundant-commits "$commit" >"$work/diagnostic.log" 2>&1; then
      wgit "$diagnostic" rev-parse --quiet --verify CHERRY_PICK_HEAD >/dev/null || {
        cat "$work/diagnostic.log" >&2
        exit 1
      }
      wgit "$diagnostic" status --porcelain=v1 -z --no-renames --untracked-files=no >"$work/conflict-status"
      while IFS= read -r -d '' entry; do
        code=${entry:0:2}
        path=${entry:3}
        case "$code" in
          DD | AU | UD | UA | DU | AA | UU) ;;
          *) continue ;;
        esac
        hunks=0
        if [[ -f "$diagnostic/$path" && ! -L "$diagnostic/$path" ]]; then
          hunks=$(grep -cE '^<+ HEAD(:.*)?$' "$diagnostic/$path") || [[ $? -eq 1 ]]
        fi
        jq -cn --arg status "$code" --arg path "$path" --argjson hunks "$hunks" \
          '{status: $status, path: $path, hunks: $hunks}' >>"$work/conflicts.jsonl"
        if wgit "$diagnostic" rev-parse --verify --quiet ":3:$path" >/dev/null; then
          GIT_LITERAL_PATHSPECS=1 wgit "$diagnostic" checkout --theirs -- "$path" >/dev/null
          GIT_LITERAL_PATHSPECS=1 wgit "$diagnostic" add -- "$path"
        else
          GIT_LITERAL_PATHSPECS=1 wgit "$diagnostic" rm --quiet -- "$path"
        fi
      done <"$work/conflict-status"
      [[ -s "$work/conflicts.jsonl" ]] || { cat "$work/diagnostic.log" >&2; exit 1; }
      if wgit "$diagnostic" diff --cached --quiet HEAD; then
        wgit "$diagnostic" commit --quiet --allow-empty --no-edit
      else
        GIT_EDITOR=true wgit "$diagnostic" cherry-pick --continue >/dev/null
      fi
    fi
    subject=$(git log -1 --format=%s "$commit")
    jq -cn --arg sha "$commit" --arg subject "$subject" --slurpfile conflicts "$work/conflicts.jsonl" \
      '{sha: $sha, subject: $subject, conflicts: $conflicts}' >>"$work/remaining.jsonl"
  done
  mkdir -p "$(dirname "$manifest")"
  if ! jq -n --arg upstream "$upstream_sha" --arg main "$main_sha" --arg base "$base" --arg stack_ref "$stack_ref" \
    --arg stack "$stack_sha" --arg stack_source "$stack_source" --arg source "$codemod_source" --arg codemod "$new_codemod_commit" \
    --arg branch "$sync_branch" --arg last_clean "$last_clean_sha" --arg first "$conflict_commit" \
    --argjson commits_behind "$upstream_count" --slurpfile commits "$work/remaining.jsonl" \
    --arg since "$since" --slurpfile auto_resolved_ud "$work/auto-resolved.jsonl" '
      {
        schema_version: 1, upstream_sha: $upstream, main_sha: $main, base_branch: $base, stack_ref: $stack_ref,
        stack_sha: $stack, stack_source_sha: $stack_source, codemod_source_sha: $source, codemod_sha: $codemod, sync_branch: $branch,
        last_clean_sha: $last_clean, first_conflicting_sha: $first, commits_behind: $commits_behind,
        remaining_shas: [$commits[].sha], commits: $commits, auto_resolved_ud: $auto_resolved_ud,
        totals: {
          remaining_commits: ($commits | length),
          conflicted_commits: ([$commits[] | select(.conflicts | length > 0)] | length),
          conflicted_files: ([$commits[].conflicts[]] | length),
          hunks: ([$commits[].conflicts[].hunks] | add // 0),
          auto_resolved_ud: ($auto_resolved_ud | length)
        }
      } + (if $since == "" then {} else {extract_since: $since} end)
    ' >"$temp" || ! mv -f "$temp" "$manifest"; then
    rm -f "$temp"
    echo "sync-upstream: could not write the manifest $manifest" >&2
    exit 1
  fi
  echo "Manifest: $manifest"
}

# load_excludes <commit>: the derived excludes plus that commit's gate-exclude.txt (one pathspec per
# line; whole lines starting with # are comments). exclude_paths holds the same pathspecs, positive.
excludes=()
exclude_paths=()
load_excludes() {
  local line
  excludes=("${DERIVED_EXCLUDES[@]}")
  while IFS= read -r line; do
    line=$(printf '%s' "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
    [[ -z "$line" || "$line" == "#"* ]] || excludes+=(":(top,exclude)$line")
  done < <(git show "$1:scripts/sync/gate-exclude.txt" 2>/dev/null || true)
  exclude_paths=()
  for line in "${excludes[@]}"; do exclude_paths+=(":(top${line#":(top,exclude"}"); done
}
load_excludes "$main_sha"

gate_tree=""
gate_codemod=""
gate_diff=""
gate_status=0
# run_gate [worktree name]: assemble codemod + stack on the stack base and diff it against main.
# Sets gate_status 0, 1 or 2.
run_gate() {
  new_worktree "${1:-gate}" "$stack_base" --detach
  gate_tree=$new_path
  run_codemod "$gate_tree" "$(git rev-parse --short "$stack_base")"
  gate_codemod=$(git -C "$gate_tree" rev-parse HEAD)
  echo "Picking $(printf '%s\n' "$stack_commits" | grep -c . || true) stack commits onto the stack base..."
  pick_stack "$gate_tree" 0 "$stack_commits"
  if [[ $pick_status -ne 0 ]]; then
    echo "sync-upstream: the stack does not apply to its own base; fix l3/stack." >&2
    gate_status=$pick_status
    return 0
  fi
  gate_diff=$(git -C "$gate_tree" diff --name-status --no-renames HEAD "$main_sha" -- . "${excludes[@]}")
  if [[ -n "$gate_diff" ]]; then
    echo "Tree-match gate FAILED: codemod + $stack_ref differs from $main_ref in these paths:" >&2
    printf '%s\n' "$gate_diff" >&2
    echo "$(printf '%s\n' "$gate_diff" | grep -c .) paths differ (A: only on the base, D: only in the stack, M: different)." >&2
    echo "Fold them into l3/stack: scripts/sync/sync-upstream.sh fold, or list intentional drops in scripts/sync/gate-exclude.txt." >&2
    gate_status=1
    return 0
  fi
  echo "Tree-match gate passed: codemod + $stack_ref reproduces $main_ref."
  gate_status=0
}

# Stack extraction: the stack tip's tree is the rebuild (codemod commit plus linear picks on one
# upstream base), so each merged nightly PR becomes one stack commit by tree arithmetic alone.
upstream_base_of() { git merge-base "$1" "$upstream_sha" 2>/dev/null || true; }

extract_fail() {
  echo "sync-upstream: extract: $*" >&2
  exit 1
}

# Every commit object extraction writes is pinned to UTF-8, whatever the local Git configuration says.
xgit() { git -c i18n.commitEncoding=UTF-8 -c i18n.logOutputEncoding=UTF-8 -c log.showSignature=false "$@"; }
TRAILER=L3-Extracted-From
ADOPT_PREFIX='chore(sync): adopt upstream '
ADOPT_PATTERN='^chore\(sync\): adopt upstream ([0-9a-f]{4,40})$'

# extracted_from <commit>: the L3-Extracted-From values in its trailer block, space-separated. The block
# is the last paragraph after the subject, made only of "Key: value" lines (or indented continuations).
# Parsed here, not by Git, so trailer.* settings (separators, key aliases) never change the result.
# Keep in step with extracted_from in publish.sh.
extracted_from() {
  git cat-file commit "$1" | awk -v key="$TRAILER: " '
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

# stack_trailer <tip>: the newest L3-Extracted-From value on the stack after its codemod commit (load_stack first).
stack_trailer() {
  local commit from=""
  for commit in $(git rev-list --first-parent "$codemod_commit..$1"); do
    from=$(extracted_from "$commit")
    [[ -z "$from" ]] || break
  done
  printf '%s' "$from"
}

# checkpoint_identity <checkpoint>: author and dates every commit extracted from it carries.
x_name="" x_email="" x_author_date="" x_commit_date=""
checkpoint_identity() {
  x_name=$(xgit log -1 --format=%an "$1")
  x_email=$(xgit log -1 --format=%ae "$1")
  x_author_date=$(xgit log -1 --date=raw --format=%ad "$1")
  x_commit_date=$(xgit log -1 --date=raw --format=%cd "$1")
}

# commit_checkpoint <tree> <parent> <checkpoint> [subject]: deterministic commit; sets x_new.
x_new=""
commit_checkpoint() {
  local tree=$1 parent=$2 checkpoint=$3 subject=${4:-} title number pr_pattern='^Merge pull request #([0-9]+) from '
  [[ -n "$subject" ]] || subject=$(xgit log -1 --format=%s "$checkpoint")
  if [[ -z "${4:-}" && "$subject" =~ $pr_pattern ]]; then
    number=${BASH_REMATCH[1]}
    title=$(xgit log -1 --format=%b "$checkpoint" | sed -n '/[^[:space:]]/{p;q;}')
    [[ -z "$title" ]] || subject="$title (#$number)"
  fi
  printf '%s\n\n%s: %s\n' "$subject" "$TRAILER" "$checkpoint" >"$work/extract-message"
  checkpoint_identity "$checkpoint"
  x_new=$(GIT_AUTHOR_NAME=$x_name GIT_AUTHOR_EMAIL=$x_email GIT_AUTHOR_DATE=$x_author_date \
    GIT_COMMITTER_NAME=$x_name GIT_COMMITTER_EMAIL=$x_email GIT_COMMITTER_DATE=$x_commit_date \
    xgit commit-tree --no-gpg-sign "$tree" -p "$parent" -F "$work/extract-message")
}

# replay_commit <original> <tree> <parent> <checkpoint>: rewrites a replayed pick with the original's
# message and author and the checkpoint as committer, so no local setting reaches the object. Sets x_new.
replay_commit() {
  local original=$1 tree=$2 parent=$3 checkpoint=$4 raw
  raw=$(git cat-file commit "$original")
  [[ $'\n'"${raw%%$'\n\n'*}" != *$'\nencoding '* ]] || extract_fail "$original declares a non-UTF-8 encoding"
  printf '%s\n' "${raw#*$'\n\n'}" >"$work/replay-message"
  checkpoint_identity "$checkpoint"
  x_new=$(GIT_AUTHOR_NAME=$(xgit log -1 --format=%an "$original") GIT_AUTHOR_EMAIL=$(xgit log -1 --format=%ae "$original") \
    GIT_AUTHOR_DATE=$(xgit log -1 --date=raw --format=%ad "$original") \
    GIT_COMMITTER_NAME=$x_name GIT_COMMITTER_EMAIL=$x_email GIT_COMMITTER_DATE=$x_commit_date \
    xgit commit-tree --no-gpg-sign "$tree" -p "$parent" -F "$work/replay-message")
}

# provenance_key <commit>: the checkpoint its trailer names, or the stable patch ID of a legacy commit.
# A subject proves nothing about the patch, so a legacy commit only matches the same change.
provenance_key() {
  local from
  from=$(extracted_from "$1")
  if [[ -n "$from" ]]; then
    echo "t $from"
  else
    from=$(xgit -c diff.indentHeuristic=true -c diff.suppressBlankEmpty=false diff-tree -p -a -r --no-commit-id \
      --no-renames --no-color --no-ext-diff --no-textconv --full-index -U3 --diff-algorithm=myers \
      --src-prefix=a/ --dst-prefix=b/ "$1" | git patch-id --stable)
    echo "p ${from%% *}"
  fi
}
count_key() { grep -cFx -- "$1" "$2" || true; }

# compose_tree <checkpoint> <tip>: the checkpoint's tree, with excluded and derived paths from tip.
# Uses the loaded excludes (the checkpoint's own policy). Sets x_tree and proves both halves.
x_tree=""
compose_tree() {
  local checkpoint=$1 tip=$2 index="$work/extract-index" tip_index="$work/extract-tip-index"
  rm -f "$index" "$tip_index"
  GIT_INDEX_FILE=$index git read-tree "$checkpoint"
  GIT_INDEX_FILE=$tip_index git read-tree "$tip"
  GIT_INDEX_FILE=$index git ls-files -z -- "${exclude_paths[@]}" >"$work/extract-drop"
  GIT_INDEX_FILE=$index git update-index -z --force-remove --stdin <"$work/extract-drop"
  GIT_INDEX_FILE=$tip_index git ls-files -s -z -- "${exclude_paths[@]}" >"$work/extract-keep"
  GIT_INDEX_FILE=$index git update-index -z --index-info <"$work/extract-keep"
  x_tree=$(GIT_INDEX_FILE=$index git write-tree)
  git diff-tree -r --quiet --ignore-submodules=none "$x_tree" "$checkpoint" -- . "${excludes[@]}" ||
    extract_fail "the tree built for $checkpoint differs from it on gated paths"
  git diff-tree -r --quiet --ignore-submodules=none "$x_tree" "$tip" -- "${exclude_paths[@]}" ||
    extract_fail "the tree built for $checkpoint differs from $tip on excluded paths"
}

# sync_adoption <checkpoint> <previous>: finds the adopt commit a merged sync PR brings, without
# trusting --upstream. Sets x_adopt (empty for an ordinary PR), x_resolved and x_adopted_base.
x_adopt="" x_resolved="" x_adopted_base=""
sync_adoption() {
  local checkpoint=$1 previous=$2 sha parents subject short="" codemod claims=""
  x_adopt=""
  # Every commit whose subject claims an adoption must verify. A merge is the adopt commit; a single-parent
  # one must belong to the stack it adopted (an extracted sync residue carried by a later sync).
  while IFS=$'\t' read -r sha parents subject; do
    [[ "$subject" == "$ADOPT_PREFIX"* ]] || continue
    if [[ "$parents" != *' '* ]]; then
      claims="$claims $sha"
      continue
    fi
    [[ -z "$x_adopt" ]] || extract_fail "$checkpoint brings more than one adopt commit ($x_adopt, $sha)"
    [[ "$parents" != *' '*' '* && "$subject" =~ $ADOPT_PATTERN ]] ||
      extract_fail "$sha claims an adoption (\"$subject\") but is not a two-parent adopt commit naming an upstream SHA"
    x_adopt=$sha
    short=${BASH_REMATCH[1]}
  done < <(xgit log --format='%H%x09%P%x09%s' --fixed-strings --grep="$ADOPT_PREFIX" "$checkpoint" "^$previous")
  if [[ -z "$x_adopt" ]]; then
    [[ -z "$claims" ]] || extract_fail "$checkpoint brings${claims} with an adopt subject but no adopt commit"
    return 0
  fi
  x_resolved=$(git rev-parse "$x_adopt^2")
  if [[ "$(xgit log -1 --format=%s "$x_resolved")" == 'chore(sync): regenerate the lockfile and i18n catalogs' ]]; then
    x_resolved=$(git rev-parse "$x_resolved^")
  fi
  codemod=$(xgit log -1 --first-parent --format=%H -E --grep='^chore\(sync\): apply the L3 rebrand codemod' "$x_resolved")
  [[ -n "$codemod" && "$(xgit log -1 --format=%s "$codemod")" == "$CODEMOD_SUBJECT"* ]] ||
    extract_fail "the stack adopted by $x_adopt has no codemod commit"
  read -r _ x_adopted_base sha <<<"$(git rev-list --parents -n 1 "$codemod")"
  [[ -n "$x_adopted_base" && -z "$sha" && "$x_adopted_base" == "$short"* ]] ||
    extract_fail "adopt commit $x_adopt names upstream $short, but its codemod commit $codemod sits on ${x_adopted_base:-nothing}"
  git merge-base --is-ancestor "$x_adopted_base" "$upstream_sha" ||
    extract_fail "$upstream_ref does not contain $x_adopted_base, the upstream base $checkpoint adopted; fetch upstream"
  for sha in $claims; do
    git merge-base --is-ancestor "$sha" "$x_resolved" ||
      extract_fail "$sha has an adopt subject but is neither the adopt commit $x_adopt nor part of the stack it adopted"
  done
}

# rebase_onto_sync <checkpoint> <old tip> <old base>: the adopted stack plus the old-stack commits it
# lacks by provenance. Sets x_new; at the first conflict the checkpoint's residue absorbs the rest.
rebase_onto_sync() {
  local checkpoint=$1 old_tip=$2 old_base=$3 replay="" commit key tree
  stack_base=$x_adopted_base
  load_stack "$x_resolved"
  for commit in $stack_commits; do provenance_key "$commit"; done >"$work/adopted-keys"
  stack_base=$old_base
  load_stack "$old_tip"
  for commit in $stack_commits; do provenance_key "$commit"; done >"$work/old-keys"
  # A key the two stacks hold a different number of times replays every commit carrying it.
  for commit in $stack_commits; do
    key=$(provenance_key "$commit")
    [[ "$(count_key "$key" "$work/old-keys")" == "$(count_key "$key" "$work/adopted-keys")" ]] || replay="$replay $commit"
  done
  x_new=$x_resolved
  [[ -n "$replay" ]] || return 0
  echo "Replaying old-stack commits missing from the synced stack $x_resolved:"
  for commit in $replay; do git log -1 --format='  %h %s' "$commit"; done
  new_worktree "extract-$(git rev-parse --short "$checkpoint")" "$x_resolved" --detach
  tree=$new_path
  for commit in $replay; do
    pick_stack "$tree" 0 "$commit"
    if [[ $pick_status -ne 0 ]]; then
      echo "The residue commit for $(git rev-parse --short "$checkpoint") absorbs the rest exactly."
      break
    fi
    if [[ "$(git -C "$tree" rev-parse HEAD)" != "$x_new" ]]; then
      replay_commit "$commit" "$(git -C "$tree" rev-parse 'HEAD^{tree}')" "$x_new" "$checkpoint"
      wgit "$tree" reset --quiet --soft "$x_new"
    fi
  done
  [[ -z "$dropped" ]] || printf 'Dropped as already applied:\n%s' "$dropped"
  conflict_commit="" conflict_paths="" dropped="" auto_resolved="" pick_status=0
  git worktree remove --force "$tree"
}

# extract_stack <target> <stack tip>: sets x_tip, x_line, x_from and x_commits (oldest first).
x_tip="" x_line="" x_from="" x_commits=""
extract_stack() {
  local target=$1 tip=$2 parent matches="" extra commit checkpoint previous line_base checkpoint_base record
  resolve "refs/remotes/origin/$base" >/dev/null
  # A target off the base branch must be a promotion merge: exactly one parent is on origin/<base>
  # with the merge's exact tree. The checkpoints are that parent's first-parent line, one per PR.
  x_line=$target
  if ! git merge-base --is-ancestor "$target" "refs/remotes/origin/$base"; then
    for parent in $(git rev-parse "$target^@"); do
      if git merge-base --is-ancestor "$parent" "refs/remotes/origin/$base" &&
        [[ "$(git rev-parse "$parent^{tree}")" == "$(git rev-parse "$target^{tree}")" ]]; then
        matches="$matches $parent"
      fi
    done
    read -r x_line extra <<<"$matches"
    [[ -n "$x_line" && -z "$extra" ]] ||
      extract_fail "$target is not on origin/$base and not a promotion merge with exactly one parent on it and the same tree"
  fi
  line_base=$(upstream_base_of "$tip")
  stack_base=$line_base
  load_stack "$tip"
  # Resume from recorded provenance: the checkpoint named by the newest extraction commit.
  x_from=$(stack_trailer "$tip")
  if [[ -n "$since" ]]; then
    # A trailer is the only start once present; --since could otherwise merge PRs into one commit.
    [[ -z "$x_from" ]] || extract_fail "--since is only for a stack without $TRAILER trailers; $tip resumes from $x_from"
    x_from=$since
  else
    [[ -n "$x_from" ]] ||
      extract_fail "$tip has no $TRAILER trailer; bootstrap it once with --since <the checkpoint it reproduces>"
    if ! [[ "$x_from" =~ ^[0-9a-f]{40}$ ]] || ! git cat-file -e "$x_from^{commit}" 2>/dev/null; then
      extract_fail "$tip records $TRAILER: $x_from, which is not a known commit"
    fi
  fi
  git merge-base --is-ancestor "$x_from" "$x_line" ||
    extract_fail "$x_from is not on the line of $target"
  record=$(git rev-list --first-parent "$x_from..$x_line" | tail -n 1)
  [[ -z "$record" || "$(git rev-parse "$record^")" == "$x_from" ]] ||
    extract_fail "$x_from is not on the first-parent line of $x_line"
  # Checkpoints from before the stack's upstream base can never be replayed onto it.
  git merge-base --is-ancestor "$line_base" "$x_from" && [[ "$(upstream_base_of "$x_from")" == "$line_base" ]] ||
    extract_fail "$x_from does not sit on the stack's upstream base $line_base"
  echo "Extracting $(git rev-parse --short "$x_from")..$(git rev-parse --short "$x_line") onto $(git rev-parse --short "$tip")."
  x_commits=""
  previous=$x_from
  for checkpoint in $(git rev-list --reverse --first-parent "$x_from..$x_line"); do
    checkpoint_base=$(upstream_base_of "$checkpoint")
    sync_adoption "$checkpoint" "$previous"
    if [[ -n "$x_adopt" ]]; then
      [[ "$checkpoint_base" == "$x_adopted_base" ]] ||
        extract_fail "$checkpoint sits on upstream $checkpoint_base, not the base $x_adopted_base its adopt commit names"
      git merge-base --is-ancestor "$line_base" "$x_adopted_base" ||
        extract_fail "$checkpoint adopts $x_adopted_base, which does not descend from the stack base $line_base"
      rebase_onto_sync "$checkpoint" "$tip" "$line_base"
      echo "Rebased onto the stack adopted by $(git rev-parse --short "$checkpoint"): $x_resolved"
      # Earlier extracted commits are now replayed below or absorbed by this checkpoint's residue.
      x_commits=""
      if [[ "$x_new" != "$x_resolved" ]]; then
        x_commits="$(git rev-list --reverse "$x_resolved..$x_new")"$'\n'
      fi
      tip=$x_new
      line_base=$x_adopted_base
    elif [[ "$checkpoint_base" != "$line_base" ]]; then
      extract_fail "$checkpoint moves the upstream base from $line_base to $checkpoint_base without an adopt commit"
    fi
    load_excludes "$checkpoint"
    compose_tree "$checkpoint" "$tip"
    # A sync checkpoint always records itself, as an empty commit when nothing is left over.
    if [[ -n "$x_adopt" || "$x_tree" != "$(git rev-parse "$tip^{tree}")" ]]; then
      commit_checkpoint "$x_tree" "$tip" "$checkpoint"
      tip=$x_new
      x_commits="$x_commits$tip"$'\n'
    fi
    previous=$checkpoint
  done
  # A bootstrap that wrote nothing (at its own target, or across excluded-only changes) still records
  # where it ended, as an empty commit like an empty sync residue, so the next run resumes from the trailer.
  if [[ -n "$since" && -z "$x_commits" ]]; then
    commit_checkpoint "$(git rev-parse "$tip^{tree}")" "$tip" "$x_line" "chore(sync): record the extraction start"
    tip=$x_new
    x_commits=$tip$'\n'
  fi
  load_excludes "$target"
  x_tip=$tip
  stack_base=$line_base
  load_stack "$x_tip"
}

case "$command_name" in
  sync)
    extract_stack "$main_sha" "$stack_sha"
    stack_sha=$x_tip
    ;;
  finish)
    # A trusted stack that already is the manifest's stack needs no extraction (v1 manifests before it).
    if [[ "$stack_sha" == "$pinned_stack" ]]; then
      x_tip=$stack_sha
    else
      extract_stack "$pinned_main" "$stack_sha"
    fi
    if [[ "$x_tip" != "$pinned_stack" ]]; then
      echo "sync-upstream: extracting $stack_ref up to $pinned_main gives $x_tip, not the manifest's stack $pinned_stack" >&2
      echo "  If l3/stack moved since the sync, pass the tip it had then with --stack <ref>." >&2
      exit 1
    fi
    stack_sha=$x_tip
    load_excludes "$main_sha"
    ;;
  extract)
    extract_stack "$main_sha" "$stack_sha"
    stack_sha=$x_tip
    if [[ "$stack_sha" == "$stack_source" ]]; then
      echo "Nothing to extract: $stack_ref already holds $(git rev-parse --short "$x_line")."
    else
      echo "Extracted commits:"
      for commit in $x_commits; do git log -1 --format='  %h %s' "$commit"; done
    fi
    if [[ $gate_extract -eq 0 ]]; then
      echo "Stack tip: $stack_sha"
      echo "Not gated (--no-gate): never push this tip."
      exit 0
    fi
    echo "Verifying that the stack reproduces $main_ref with its own committed codemod..."
    load_codemod "$stack_sha"
    run_gate
    if [[ $gate_status -ne 0 ]]; then
      echo "sync-upstream: the extracted stack $stack_sha does not pass the gate; not pushing it." >&2
      echo "  If scripts/rebrand changed, rebuild the codemod commit with scripts/sync/sync-upstream.sh fold." >&2
      exit "$gate_status"
    fi
    echo "Stack tip: $stack_sha"
    if [[ "$stack_sha" != "$stack_source" ]]; then
      echo "Push it with: git push origin $stack_sha:refs/heads/l3/stack --force-with-lease=refs/heads/l3/stack:$stack_source"
    fi
    exit 0
    ;;
esac
load_codemod "${codemod_from:-$stack_sha}"

if [[ "$command_name" == gate ]]; then
  run_gate
  exit "$gate_status"
fi

if [[ "$command_name" == fold ]]; then
  rules_changed=0
  for file in $REBRAND_FILES; do
    if [[ "$(git rev-parse --verify --quiet "$main_sha:scripts/rebrand/$file")" != \
      "$(git rev-parse --verify --quiet "$stack_sha:scripts/rebrand/$file")" ]]; then
      rules_changed=1
    fi
  done
  if [[ $rules_changed -eq 1 ]]; then
    # Rebuild the codemod commit with the base's rules; folding their old output as hand edits would hide the change.
    echo "The base's scripts/rebrand differs from $stack_ref: assembling with the base's codemod."
    load_codemod "$main_sha"
  fi
  run_gate
  if [[ $gate_status -eq 0 ]]; then
    echo "Nothing to fold." >&2
    exit 1
  fi
  [[ $gate_status -eq 1 ]] || exit "$gate_status"
  assembled_tree=$(git -C "$gate_tree" rev-parse 'HEAD^{tree}')
  git -C "$gate_tree" diff -z --name-status --no-renames HEAD "$main_sha" -- . "${excludes[@]}" |
    while IFS= read -r -d '' code && IFS= read -r -d '' path; do
      if [[ "$code" == D ]]; then
        GIT_LITERAL_PATHSPECS=1 wgit "$gate_tree" rm --quiet -- "$path"
      else
        GIT_LITERAL_PATHSPECS=1 wgit "$gate_tree" checkout "$main_sha" -- "$path"
      fi
    done
  folded_tree=$(wgit "$gate_tree" write-tree)
  main_short=$(git rev-parse --short "$main_sha")
  branch=${stack_ref#refs/remotes/}
  branch=${branch#origin/}
  if [[ "$(git rev-parse "$gate_codemod^{tree}")" == "$(git rev-parse "$codemod_commit^{tree}")" ]]; then
    parent=$stack_sha
    push="git push origin <sha>:refs/heads/$branch"
  else
    # The fresh codemod output differs from the committed one: the fold sits on the rebuilt stack.
    parent=$(git -C "$gate_tree" rev-parse HEAD)
    push="git push origin <sha>:refs/heads/$branch --force-with-lease=$branch:$stack_sha"
    echo "Note: the codemod output changed since $stack_ref was built, so the codemod commit was rebuilt."
  fi
  folded=$(git commit-tree "$folded_tree" -p "$parent" -m "chore(sync): fold $main_short into the stack")
  echo "Fold commit: $folded"
  if [[ $rules_changed -eq 1 || "$parent" != "$stack_sha" ||
    "$assembled_tree" != "$(git rev-parse "$stack_sha^{tree}")" ]]; then
    echo "Verifying that the folded stack reproduces $main_ref with its own committed codemod..."
    load_stack "$folded"
    load_codemod "$folded"
    run_gate verify
    if [[ $gate_status -ne 0 ]]; then
      echo "sync-upstream: the folded stack $folded does not pass the gate; not pushing it." >&2
      exit "$gate_status"
    fi
  fi
  echo "Push it with: ${push/<sha>/$folded}"
  exit 0
fi

# Shared by sync and finish.
upstream_short=$(git rev-parse --short "$upstream_sha")
upstream_count=$(git rev-list --count "$stack_base..$upstream_sha")
tree_match="not run"
picks="not run"
domain_check="not run"
typecheck="not run"
lint="not run"
knip="not run"
i18n="not run"
tests="not run"
desktop_build="not run"
derive="not run"
stack_tip=""
main_paths_checked=""
allowlist_diff=""
domain_hits=""
i18n_conflicts=""
empty_resolutions=""
check_logs=""
leftover=""
blocked=0

render_report() {
  {
    echo "# Upstream sync $date_stamp"
    echo
    echo "- Upstream: \`$upstream_sha\` ($upstream_count commits since the stack base \`$(git rev-parse --short "$stack_base")\`)"
    echo "- Branch: \`$sync_branch\` into \`$base\` (base commit \`$main_sha\`)"
    if [[ "$stack_sha" != "$stack_source" ]]; then
      echo "- Stack: \`$stack_ref\` at \`$stack_source\`, extracted up to the base as \`$stack_sha\`"
    fi
    if [[ -n "$stack_tip" ]]; then
      echo "- New stack tip: \`$stack_tip\`. The promotion of this PR to main moves l3/stack onto it."
    fi
    echo
    echo "## Gates"
    echo
    echo "| Gate | Result |"
    echo "| --- | --- |"
    echo "| Tree match (stack reproduces the base) | $tree_match |"
    echo "| Stack applies to upstream | $picks |"
    echo "| Domain check | $domain_check |"
    echo "| Lockfile and i18n catalogs | $derive |"
    echo "| Typecheck | $typecheck |"
    echo "| Lint | $lint |"
    echo "| Knip | $knip |"
    echo "| i18n check | $i18n |"
    echo "| Tests | $tests |"
    echo "| Desktop build | $desktop_build |"
    echo
    echo "## Auto-resolved conflicts"
    echo
    if [[ -n "$auto_resolved" ]]; then printf '%s' "$auto_resolved"; else echo "None."; fi
    if [[ -n "$dropped" ]]; then
      echo
      echo "## Stack commits dropped as already upstream"
      echo
      printf '%s' "$dropped"
    fi
    if [[ "$command_name" == finish ]]; then
      echo
      render_resolver_decisions
      echo
      echo '## Base changes checked during resolution'
      echo
      echo "- Pinned base: \`$pinned_main\`"
      echo "- Adopt onto: \`$main_sha\`"
      if [[ -n "$main_paths_checked" ]]; then
        echo
        echo '```'
        printf '%s' "$main_paths_checked"
        echo '```'
      else
        echo '- Changed paths checked: none.'
      fi
      if [[ -n "$allowlist_diff" ]]; then
        echo
        echo '## Allowlist changes made during resolution'
        echo
        echo '```diff'
        printf '%s\n' "$allowlist_diff"
        echo '```'
      fi
    fi
    if [[ -n "$conflict_commit" ]]; then
      echo
      if [[ $blocked -eq 1 ]]; then
        echo "## Blocked"
        echo
        echo "Partial branch at \`$last_clean_sha\`. The manifest records every remaining pick."
        jq -r '.totals |
          "\(.remaining_commits) remaining commits, \(.conflicted_commits) with conflicts, \(.conflicted_files) files, \(.hunks) hunks."' "$manifest" || return 1
      else
        echo "## Conflict"
      fi
      echo
      echo "Stack commit \`$(git log -1 --format='%h %s' "$conflict_commit")\` does not apply:"
      echo
      echo '```'
      printf '%s' "$conflict_paths"
      echo '```'
    fi
    if [[ -n "$gate_diff" ]]; then
      echo
      echo "## Paths that differ from the base"
      echo
      echo '```'
      printf '%s\n' "$gate_diff"
      echo '```'
    fi
    if [[ -n "$domain_hits" ]]; then
      echo
      echo "## T3 domains left after the stack"
      echo
      echo '```'
      printf '%s\n' "$domain_hits"
      echo '```'
    fi
    if [[ -n "$i18n_conflicts" ]]; then
      echo
      echo "## i18n conflicts (main's translation kept; upstream also changed it)"
      echo
      echo '```'
      printf '%s\n' "$i18n_conflicts"
      echo '```'
    fi
    if [[ -n "$leftover" ]]; then
      echo
      echo "## Uncommitted changes left after install (not in the PR)"
      echo
      echo '```'
      printf '%s\n' "$leftover"
      echo '```'
    fi
    [[ -z "$check_logs" ]] || printf '\n%s' "$check_logs"
  }
}

# Errexit is off in callers' || context, so every step is checked: a short write (disk full) fails.
write_report() {
  local content tmp="$report.tmp.$$"
  content=$(render_report) || return 1
  mkdir -p "$(dirname "$report")" || return 1
  if ! printf '%s\n' "$content" >"$tmp" || ! mv -f "$tmp" "$report"; then
    rm -f "$tmp"
    return 1
  fi
  echo "Report: $report"
}

exit_with_report() {
  if [[ $verify_only -eq 0 ]]; then
    write_report || echo "sync-upstream: could not write the report $report" >&2
  fi
  exit "$1"
}

check_main_changes() {
  local sha=$1 stage=$2 path display_path expected actual
  main_paths_checked=""
  gate_diff=""
  git diff --name-only --no-renames --ignore-submodules=none -z "$pinned_main" "$main_sha" \
    -- . "${DERIVED_EXCLUDES[@]}" >"$work/main-paths"
  while IFS= read -r -d '' path; do
    printf -v display_path '%q' "$path"
    main_paths_checked+="$display_path"$'\n'
    expected=$(git --literal-pathspecs ls-tree --full-tree "$main_sha" -- "$path")
    actual=$(git --literal-pathspecs ls-tree --full-tree "$sha" -- "$path")
    if [[ "$expected" != "$actual" ]]; then gate_diff+="$display_path"$'\n'; fi
  done <"$work/main-paths"
  if [[ -n "$gate_diff" ]]; then
    tree_match="fail ($stage)"
    echo "sync-upstream: these paths changed on the base and differ $stage:" >&2
    printf '%s' "$gate_diff" >&2
    echo 'Fold those base changes into the stack (or the resolved picks) and re-run.' >&2
    exit_with_report 1
  fi
  tree_match="pass (preflight and base changes $stage)"
}

load_resolved_allowlist() {
  local path=scripts/rebrand/allowlist.txt
  if ! git cat-file blob "$stack_tip:$path" >"$work/resolved-allowlist.txt" 2>/dev/null; then
    domain_check="fail (missing allowlist)"
    echo "sync-upstream: resolved stack tip $stack_tip has no $path" >&2
    exit_with_report 1
  fi
  allowlist_diff=$(git diff --no-ext-diff --no-textconv --no-color --text "$codemod_source" "$stack_tip" -- "$path")
  if [[ -n "$allowlist_diff" ]]; then
    echo 'Allowlist changes made during resolution'
    printf '%s\n' "$allowlist_diff"
  fi
  load_allow_patterns "$work/resolved-allowlist.txt"
}

# check_domains <commit> <stage>: no T3 domain may remain in that committed tree outside allowlist.txt.
# Exits on a hit or a grep error.
check_domains() {
  local sha=$1 stage=$2 raw status=0
  raw=$(git grep -nIE "$DOMAINS" "$sha" -- . ':!.repos' ':!pnpm-lock.yaml' ':!third-party-licenses') || status=$?
  if [[ $status -gt 1 ]]; then
    domain_check="fail (git grep error)"
    echo "sync-upstream: git grep failed with status $status" >&2
    exit_with_report 1
  fi
  domain_hits=""
  if [[ $status -eq 0 ]]; then
    # Allowlist patterns are anchored on "path:line:", so drop git grep's "<sha>:" prefix.
    domain_hits=$(printf '%s\n' "$raw" | sed "s/^$sha://" | grep -vEf "$work/allow-patterns.txt") || status=$?
    if [[ $status -gt 1 ]]; then
      domain_check="fail (allowlist pattern error)"
      echo "sync-upstream: grep failed with status $status on scripts/rebrand/allowlist.txt" >&2
      exit_with_report 1
    fi
  fi
  if [[ -n "$domain_hits" ]]; then
    domain_check="fail ($stage)"
    echo "sync-upstream: T3 domains remain $stage:" >&2
    printf '%s\n' "$domain_hits" >&2
    exit_with_report 1
  fi
  domain_check=pass
}

check_result=""
# run_check <name> <command...>: sets check_result to pass or fail; a failure is reported, not fatal.
run_check() {
  local name=$1
  shift
  local log="$work/check-$name.log"
  echo "Running $name: $*"
  if run_assembled "$tree" "$@" >"$log" 2>&1; then
    check_result=pass
  else
    check_result=fail
    check_logs="$check_logs<details><summary>$name failed (last 40 lines)</summary>"$'\n\n```\n'"$(tail -n 40 "$log")"$'\n```\n\n</details>\n'
  fi
}

finalize_sync() {
  local node_version package_manager
  local -a install
  if [[ -z "${SYNC_PNPM:-}" ]]; then
    node_version=$(jq -er '.engines.node | strings | select(length > 0)' "$tree/package.json")
    package_manager=$(jq -er '.packageManager | strings | select(length > 0)' "$tree/package.json")
    install=(vp env exec --node "$node_version" --package-manager "$package_manager" -- pnpm install --no-frozen-lockfile)
  else
    install=(sh -c "$SYNC_PNPM")
  fi
  echo "Installing dependencies..."
  if ! run_assembled "$tree" "${install[@]}"; then
    derive="fail (install)"
    exit_with_report 1
  fi
  echo "Deriving i18n catalogs..."
  if ! run_assembled "$tree" node scripts/sync/i18n-derive.ts --base "$new_codemod_commit" \
    --previous "$codemod_commit" --overlay "$main_sha" --conflicts "$work/i18n-conflicts.txt"; then
    derive="fail (i18n)"
    exit_with_report 1
  fi
  wgit "$tree" add -- pnpm-lock.yaml apps/web/src/i18n/translations apps/mobile/src/i18n/translations apps/desktop/src/i18n/translations
  if ! wgit "$tree" diff --cached --quiet; then
    wgit "$tree" commit --quiet --no-verify -m "chore(sync): regenerate the lockfile and i18n catalogs"
  fi
  derive=pass
  # The checks below run code that could commit; everything after this adopts exactly this commit.
  candidate=$(git -C "$tree" rev-parse HEAD)
  i18n_conflicts=$(cat "$work/i18n-conflicts.txt")
  leftover=$(wgit "$tree" status --porcelain --untracked-files=no)
  if [[ $command_name == finish ]]; then
    check_main_changes "$candidate" "after the lockfile and i18n commit"
  fi
  check_domains "$candidate" "after the lockfile and i18n commit"

  if [[ $skip_checks -eq 1 ]]; then
    typecheck=skipped
    lint=skipped
    knip=skipped
    i18n=skipped
    tests=skipped
    desktop_build=skipped
  else
    run_check typecheck vp run typecheck
    typecheck=$check_result
    run_check lint vp run lint
    lint=$check_result
    run_check knip vp run knip:check
    knip=$check_result
    run_check i18n vp run i18n:check
    i18n=$check_result
    run_check tests vp run test
    tests=$check_result
    run_check desktop-build vp run build:desktop
    desktop_build=$check_result
  fi

  # The integration base is the first parent so the adopt commit records upstream ancestry.
  adopt=$(git commit-tree "$candidate^{tree}" -p "$main_sha" -p "$candidate" \
    -m "chore(sync): adopt upstream $upstream_sha")
  if ! write_report; then
    echo "sync-upstream: could not write the report $report" >&2
    exit 1
  fi
}

branch_ref="refs/heads/$sync_branch"

require_unchecked_branch() {
  local worktree_list
  worktree_list=$(git worktree list --porcelain)
  if grep -Fxq "branch $branch_ref" <<<"$worktree_list"; then
    echo "sync-upstream: switch off $sync_branch before running finish" >&2
    exit 1
  fi
}

load_resolver_decisions() {
  local line=0 action sha path reason
  : >"$work/resolver-decisions"
  for path in ${keep_upstream[@]+"${keep_upstream[@]}"}; do
    printf '*\t%q\t%s\n' "$path" 'via --keep-upstream' >>"$work/resolver-decisions"
  done
  [[ -n "$decisions_file" ]] || return 0
  while read -r action sha path reason || [[ -n "$action" ]]; do
    line=$((line + 1))
    [[ -n "$action" && "$action" != \#* ]] || continue
    if [[ "$action" != keep-upstream || ! "$sha" =~ ^[0-9a-f]{4,40}$ || -z "$path" || -z "$reason" ]] ||
      ! sha=$(git rev-parse --verify --quiet "$sha^{commit}") ||
      ! grep -Fxq "$sha" <<<"$manifest_remaining"; then
      echo "sync-upstream: $decisions_file:$line: expected keep-upstream <remaining stack SHA> <path> <reason>" >&2
      exit 64
    fi
    printf '%s\t%q\t%s\n' "$sha" "$path" "$reason" >>"$work/resolver-decisions"
  done <"$decisions_file"
}

render_resolver_decisions() {
  local sha path reason
  echo '## Resolver decisions'
  echo
  if [[ ! -s "$work/resolver-decisions" && -z "$empty_resolutions" ]]; then
    echo 'None.'
  else
    while IFS=$'\t' read -r sha path reason; do
      printf '    keep-upstream %s %s %s\n' "$sha" "$path" "$reason"
    done <"$work/resolver-decisions"
    [[ ! -s "$work/resolver-decisions" ]] || echo
    printf '%s' "$empty_resolutions"
  fi
  echo
  echo 'Path coverage is checked here. Hunk-level fidelity is checked by PR review.'
}

changed_paths() {
  local path
  git diff-tree -r --no-renames --ignore-submodules=none --name-only -z "$1" "$2" |
    while IFS= read -r -d '' path; do printf '%q\n' "$path"; done
}

resolution_failed=0
verify_resolution() {
  local original=$1 resolved=$2 missing
  changed_paths "$original^" "$original" >"$work/original-paths"
  changed_paths "$resolved^" "$resolved" >"$work/resolved-paths"
  if [[ -s "$work/original-paths" && ! -s "$work/resolved-paths" ]]; then
    if [[ "${allow_empty} " != *" $original "* ]]; then
      echo "sync-upstream: $resolved is empty for non-empty stack commit $original (use --allow-empty $original if intentional)" >&2
      cat "$work/original-paths" >&2
      resolution_failed=1
    else
      empty_resolutions="$empty_resolutions- \`$original\` resolved as empty in \`$resolved\`."$'\n'
    fi
    return 0
  fi

  changed_paths "$original" "$resolved" >"$work/different-paths"
  missing=$(awk -F '\t' -v sha="$original" '
    FILENAME == ARGV[1] { touched[$0] = 1; next }
    FILENAME == ARGV[2] { different[$0] = 1; next }
    FILENAME == ARGV[3] { if ($1 == sha || $1 == "*") kept[$2] = 1; next }
    $0 in different && !($0 in touched) && !($0 in kept)
  ' "$work/resolved-paths" "$work/different-paths" "$work/resolver-decisions" "$work/original-paths")
  if [[ -n "$missing" ]]; then
    echo "sync-upstream: $resolved leaves these paths from $original untouched and different from the stack:" >&2
    printf '%s\n' "$missing" >&2
    resolution_failed=1
  fi
}

verify_stack_range() {
  local kind=$1 original resolved original_subject resolved_subject
  while IFS= read -r original; do
    if ! IFS= read -r resolved <&3; then
      echo "sync-upstream: $sync_branch is missing a $kind commit for $original" >&2
      exit 1
    fi
    original_subject=$(git log -1 --format=%s "$original")
    resolved_subject=$(git log -1 --format=%s "$resolved")
    if [[ "$original_subject" != "$resolved_subject" ]]; then
      echo "sync-upstream: $resolved must retain the subject of $original: $original_subject" >&2
      exit 1
    fi
    if [[ "$kind" == clean ]]; then
      if [[ "$(git rev-parse "$original^{tree}")" != "$(git rev-parse "$resolved^{tree}")" ]]; then
        echo "sync-upstream: clean commit $resolved has a different tree from replayed commit $original" >&2
        exit 1
      fi
    else
      verify_resolution "$original" "$resolved"
    fi
  done
  if IFS= read -r resolved <&3; then
    echo "sync-upstream: unexpected $kind commit $resolved on $sync_branch" >&2
    exit 1
  fi
}

verify_resolved_stack() {
  local original first=${manifest_remaining%%$'\n'*} clean=1 replayed_tip
  : >"$work/original-clean"
  : >"$work/original-remaining"
  for original in $stack_commits; do
    if [[ "$original" == "$first" ]]; then clean=0; fi
    if [[ $clean -eq 1 ]]; then
      printf '%s\n' "$original" >>"$work/original-clean"
    else
      printf '%s\n' "$original" >>"$work/original-remaining"
    fi
  done
  if [[ "$(cat "$work/original-remaining")" != "$manifest_remaining" ]]; then
    echo "sync-upstream: the manifest does not describe the remaining suffix of the trusted stack" >&2
    exit 1
  fi
  if [[ "$(git rev-list --parents -n 1 "$new_codemod_commit")" != "$new_codemod_commit $upstream_sha" ]] ||
    [[ "$(git log -1 --format=%s "$new_codemod_commit")" != "$CODEMOD_SUBJECT"* ]] ||
    ! git merge-base --is-ancestor "$new_codemod_commit" "$last_clean_sha" ||
    ! git merge-base --is-ancestor "$last_clean_sha" "$stack_tip" ||
    [[ -n "$(git rev-list --merges "$new_codemod_commit..$stack_tip")" ]]; then
    echo "sync-upstream: $sync_branch must extend the manifest's upstream, codemod and last clean pick in order" >&2
    exit 1
  fi

  new_worktree verify-prefix "$new_codemod_commit" --detach
  pick_stack "$new_path" 1 "$(cat "$work/original-clean")"
  if [[ $pick_status -ne 0 ]]; then
    echo "sync-upstream: the trusted clean prefix conflicts during replay" >&2
    exit 1
  fi
  replayed_tip=$(wgit "$new_path" rev-parse HEAD)
  if [[ "$(git rev-parse "$replayed_tip^{tree}")" != "$(git rev-parse "$last_clean_sha^{tree}")" ]]; then
    echo "sync-upstream: replayed clean prefix does not match the tree at $last_clean_sha" >&2
    exit 1
  fi
  git rev-list --reverse "$new_codemod_commit..$replayed_tip" >"$work/replayed-clean"
  git rev-list --reverse "$new_codemod_commit..$last_clean_sha" >"$work/resolved-clean"
  git rev-list --reverse "$last_clean_sha..$stack_tip" >"$work/resolved-remaining"
  verify_stack_range clean <"$work/replayed-clean" 3<"$work/resolved-clean"
  verify_stack_range resolved <"$work/original-remaining" 3<"$work/resolved-remaining"
  [[ $resolution_failed -eq 0 ]] || exit 1
}

verify_only_stack_tip() {
  local tip=$1 first second extra parent
  read -r _ first second extra <<<"$(git rev-list --parents -n 1 "$tip")"
  if [[ "$first" == "$main_sha" && -n "$second" && -z "$extra" &&
    "$(git log -1 --format=%s "$tip")" == 'chore(sync): adopt upstream '* ]]; then
    if [[ "$(git rev-parse "$tip^{tree}")" != "$(git rev-parse "$second^{tree}")" ]]; then
      echo "sync-upstream: adopt commit $tip must have the assembled tree" >&2
      exit 1
    fi
    tip=$second
    read -r _ parent extra <<<"$(git rev-list --parents -n 1 "$tip")"
    if [[ -n "$parent" && -z "$extra" &&
      "$(git log -1 --format=%s "$tip")" == 'chore(sync): regenerate the lockfile and i18n catalogs' ]] &&
      git diff-tree -r --quiet --ignore-submodules=none "$parent" "$tip" -- . "${DERIVED_EXCLUDES[@]}"; then
      tip=$parent
    fi
  fi
  printf '%s\n' "$tip"
}

if [[ $command_name == finish ]]; then
  if [[ $verify_only -eq 0 ]]; then require_unchecked_branch; fi
  stack_tip=$(resolve "$branch_ref")
  if [[ $verify_only -eq 1 ]]; then stack_tip=$(verify_only_stack_tip "$stack_tip"); fi
  load_resolver_decisions
  verify_resolved_stack
  picks="pass (resolved)"
  auto_resolved=$(jq -r '.auto_resolved_ud[]? | "- `\(.path)`: deleted by stack commit \(.sha), modified upstream; kept deleted"' "$manifest")
  check_main_changes "$stack_tip" "after the stack"
  # Report missing base changes before rejecting a proposed base that is still local.
  require_target_main
  load_resolved_allowlist
  check_domains "$stack_tip" "after the stack"
  if [[ $verify_only -eq 1 ]]; then
    echo "sync-upstream: verified resolved stack $stack_tip on $sync_branch"
    echo "sync-upstream: base changes and domains passed ($pinned_main to $main_sha)"
    render_resolver_decisions
    exit 0
  fi
  new_worktree finish "$stack_tip" --detach
  tree=$new_path
  finalize_sync
  require_unchecked_branch
  git update-ref "$branch_ref" "$adopt" "$stack_tip"
  echo "Branch $sync_branch is at $adopt."
  exit 0
fi

if git show-ref --verify --quiet "$branch_ref"; then
  echo "sync-upstream: branch $sync_branch already exists; delete it or pass --date" >&2
  exit 1
fi
run_gate
if [[ $gate_status -ne 0 ]]; then
  tree_match=fail
  exit_with_report "$gate_status"
fi
tree_match=pass

new_worktree sync "$upstream_sha" --detach
tree=$new_path
run_codemod "$tree" "$upstream_short"
new_codemod_commit=$(git -C "$tree" rev-parse HEAD)
echo "Picking the stack onto upstream $upstream_short..."
pick_stack "$tree" 1 "$stack_commits"
if [[ $pick_status -ne 0 ]]; then
  blocked=1
  picks=blocked
  last_clean_sha=$(git -C "$tree" rev-parse HEAD)
  write_blocked_manifest
  write_report
  git branch "$sync_branch" "$last_clean_sha" || exit 1
  echo "Blocked: branch $sync_branch is at $last_clean_sha."
  exit 3
fi
picks=pass
stack_tip=$(git -C "$tree" rev-parse HEAD)
check_domains "$stack_tip" "after the stack"
finalize_sync

# Fails rather than moves the branch if it appeared meanwhile.
git branch "$sync_branch" "$adopt" || exit 1
echo "Branch $sync_branch is at $adopt."
