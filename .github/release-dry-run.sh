#!/usr/bin/env bash
# Makes this checkout what the commit of a release is, with a number that is not taken: VERSION, package.json, the changelog.
set -euo pipefail
echo 0.25 > VERSION
sed 's/"version": "[^"]*"/"version": "0.25.0"/' package.json > package.json.new && mv package.json.new package.json
{
  printf '# Changelog\n\n## [0.25] - today\n\n'
  for one in .changelog/unreleased/*.md; do awk 'body { print } /^---$/ && ++n == 2 { body = 1 }' "$one"; done
  tail -n +2 CHANGELOG.md
} > CHANGELOG.new && mv CHANGELOG.new CHANGELOG.md
