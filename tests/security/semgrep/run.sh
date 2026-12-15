#!/bin/sh
set -eu
export SEMGREP_SEND_METRICS=off SEMGREP_ENABLE_VERSION_CHECK=0
dir=tests/security/semgrep
semgrep --test --config "$dir/rules" "$dir/fixtures"
semgrep scan --error --config "$dir/rules" apps/core/src
