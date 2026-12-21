#!/usr/bin/env bash
set -euo pipefail

metadata=$(cat)
version=$(jq -er '.version | select(test("^[0-9]+[.][0-9]+[.][0-9]+$"))' <<< "$metadata")
published=$(jq -er '.gitHead | select(test("^[0-9a-f]{40}$"))' <<< "$metadata")
git merge-base --is-ancestor "$published" HEAD

if [[ "$published" == "$(git rev-parse HEAD)" ]]; then
  # A retry after npm succeeded may still need to create the GitHub release.
  echo "version=$version"
elif git diff --quiet "$published" HEAD -- src package.json package-lock.json README.md SKILL.md LICENSE; then
  echo "No package changes since $version" >&2
else
  [[ $? == 1 ]] || exit 1
  echo "version=${version%.*}.$((${version##*.} + 1))"
  echo 'publish=true'
fi
