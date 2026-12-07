#!/usr/bin/env bash

stable_release_version='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

exit_if_promotion_superseded() {
  local commit=$1 descendant_tags
  git merge-base --is-ancestor origin/main "$commit" || {
    if [[ $? != 1 ]]; then
      exit 1
    fi
    echo '::notice::Skipping superseded promotion. The current main tip is outside its history.'
    exit 0
  }
  descendant_tags=$(git tag --list 'v*.*.*' --contains "$commit")
  if awk -v stable="$stable_release_version" 'substr($0, 2) ~ stable { found = 1 } END { exit !found }' <<< "$descendant_tags"; then
    echo '::notice::Skipping superseded promotion. A descendant already has a stable release tag.'
    exit 0
  fi
}
