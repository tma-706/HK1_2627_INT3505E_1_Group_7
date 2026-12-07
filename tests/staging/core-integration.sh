#!/usr/bin/env bash
set -euo pipefail

evidence=${INTEGRATION_EVIDENCE:?Set INTEGRATION_EVIDENCE to the report directory}
mkdir -p "$evidence"
printf 'check\texit\n' > "$evidence/checks-in-progress.tsv"

failed=0
check() {
  local name=$1 status=0
  shift
  # Assertions can print credentials or signed URLs on failure.
  "$@" >/dev/null 2>&1 || status=$?
  printf '%s\t%s\n' "$name" "$status" >> "$evidence/checks-in-progress.tsv"
  printf '%s returned %s\n' "$name" "$status"
  if (( status != 0 )); then
    failed=1
  fi
}

check contract node tests/contract/check-core-contract.mjs
check identity node tests/core-identity.mjs
check profile node tests/core-profile.mjs
check publication node tests/core-found-post.mjs
check questions node tests/core-verification-questions.mjs
check my-posts node tests/core-my-posts.mjs
check feed node tests/core-uc11.mjs
check search node tests/core-uc12.mjs
check media node tests/core-media.mjs

mv "$evidence/checks-in-progress.tsv" "$evidence/checks.tsv"
exit "$failed"
