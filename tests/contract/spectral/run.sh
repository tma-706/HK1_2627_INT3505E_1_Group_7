#!/bin/sh
set -eu

cd "$(dirname "$0")/../../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

infra/mock/node_modules/.bin/redocly bundle docs/api/core/v1/openapi.yaml --output "$tmp/core-openapi.json"
infra/mock/node_modules/.bin/spectral lint "$tmp/core-openapi.json" \
  --ruleset tests/contract/spectral/.spectral.yaml --fail-severity warn
