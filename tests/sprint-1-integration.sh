#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
level=${LF_INTEGRATION_LEVEL:-acceptance}
case "$level" in
  smoke|acceptance) ;;
  *) echo "Unknown integration level: $level" >&2; exit 2 ;;
esac

failed=0
summary() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    printf '%s\n' "$1" >> "$GITHUB_STEP_SUMMARY"
  fi
}

check() {
  label=$1
  shift
  printf '\n=== %s ===\n' "$label"
  if "$@"; then
    summary "- PASS · $label"
  else
    result=$?
    printf '%s failed (exit %s)\n' "$label" "$result" >&2
    summary "- FAIL · $label (exit $result)"
    failed=1
  fi
}

summary "### Sprint 1 integration · $level"
summary ""
summary "$(printf 'Commit: `%s`' "$(git rev-parse HEAD)")"
summary ""
check 'Contract and fresh DB · HTTPS feed, response schema, fixtures and CORS' sh tests/core-feed.sh
check 'UC01–03 · Registration, verification, authentication, sessions and reset' node tests/core-identity.mjs
check 'UC04 · Profile, avatar and permissions' node tests/core-profile.mjs
check 'UC05–06 · Found and Lost with Worker media, publish and reads' node tests/core-found-post.mjs

if [ "$level" = acceptance ]; then
  check 'UC07 · Verification questions and first-claim lock' node tests/core-verification-questions.mjs
  check 'UC08 · Owner-only reads, counts, history and pagination' node tests/core-my-posts.mjs
  check 'UC08 · Private GEO data and role isolation' node tests/core-geo.mjs
  check 'UC11 · Public feed, status changes and cursor binding' node tests/core-uc11.mjs
  check 'UC12 · Public search, date boundaries and pagination' node tests/core-uc12.mjs
  check 'UC01 Worker · Verification mail retry, recovery and terminal failure' node tests/core-worker-mail.mjs
  check 'Migration · Upgrade from 009 and reapply on an isolated DB' sh tests/core-migration-upgrade.sh
else
  summary "- SKIPPED · Full acceptance cases run on pushes to the integration branch."
fi

exit "$failed"
