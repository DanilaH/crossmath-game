#!/usr/bin/env bash
set -euo pipefail
dir=.test-output/ci-web-inputs
mkdir -p "$dir"
git rev-parse HEAD > "$dir/source.txt"
test "$(cat "$dir/source.txt")" = "$CI_SOURCE_REVISION"
node tools/league22-model.mjs
node tools/meta18-fixtures.mjs
npm run build
mv dist "$dir/standard"
npm run build:rc
mv dist "$dir/rc"
tar -cf .test-output/ci-web-inputs.tar "$dir" .test-output/meta18 .test-output/league22
sha256sum .test-output/ci-web-inputs.tar > .test-output/ci-web-inputs.sha256
