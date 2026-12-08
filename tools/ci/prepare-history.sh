#!/usr/bin/env bash
set -euo pipefail
archive=.test-output/ci-history.tar
digest=.test-output/ci-history.sha256
mkdir -p .test-output
if [ "${1:-}" = restore ]; then
  sha256sum -c "$digest"
  mkdir -p ../rc30-baselines
  tar -xf "$archive" -C ../rc30-baselines
  exit 0
fi
node tools/rc30-baselines.mjs --prepare
# Keep only actual historical executables and fixture inputs; never cache credentials or symlinks.
paths=()
for root in ../rc30-baselines/*; do
  name=$(basename "$root")
  for item in dist artifact-web fixtures.json provenance.json; do
    if [ -e "$root/$item" ]; then paths+=("$name/$item"); fi
  done
done
paths+=(legacy526/.test-output/meta18/fixtures.json legacy526/docs/spec/product/content_v2)
tar -C ../rc30-baselines -cf "$PWD/$archive" "${paths[@]}"
sha256sum "$archive" > "$digest"
