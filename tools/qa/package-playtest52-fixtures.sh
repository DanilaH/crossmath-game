#!/usr/bin/env bash
set -euo pipefail

apk=$1
output=$2
sdk="$ANDROID_HOME/build-tools/36.0.0"
android_jar="$ANDROID_HOME/platforms/android-36/android.jar"
debug_key="$HOME/.android/debug.keystore"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

test -z "${ANDROID_PREVIEW_KEYSTORE:-}"
test -f "$debug_key"
certificate() {
  "$sdk/apksigner" verify --print-certs "$1" |
    awk '/^Signer #1 certificate SHA-256 digest: / { print $NF }'
}
game_certificate=$(certificate "$apk")
[[ "$game_certificate" =~ ^[a-f0-9]{64}$ ]]

mkdir -p "$scratch/assets" "$scratch/classes" "$scratch/dex" "$output"
node tools/qa/playtest52-fixtures.mjs "$scratch/assets"
javac --release 8 -classpath "$android_jar" -d "$scratch/classes" \
  tools/qa/android-fixture/SaveFixtureInstrumentation.java \
  tools/qa/android-fixture/RewardedCloseInstrumentation.java
mapfile -d '' -t classes < <(find "$scratch/classes" -name '*.class' -print0)
"$sdk/d8" --lib "$android_jar" --min-api 23 --output "$scratch/dex" "${classes[@]}"
"$sdk/aapt2" link -I "$android_jar" --manifest tools/qa/android-fixture/AndroidManifest.xml \
  --min-sdk-version 23 --target-sdk-version 35 -A "$scratch/assets" -o "$scratch/unsigned.apk"
zip -q -j "$scratch/unsigned.apk" "$scratch/dex/classes.dex"
"$sdk/zipalign" -f 4 "$scratch/unsigned.apk" "$scratch/aligned.apk"
"$sdk/apksigner" sign --ks "$debug_key" --ks-key-alias androiddebugkey \
  --ks-pass pass:android --key-pass pass:android \
  --out "$output/crossmath-save-fixtures.apk" "$scratch/aligned.apk"
test "$(certificate "$output/crossmath-save-fixtures.apk")" = "$game_certificate"
sha256sum "$output/crossmath-save-fixtures.apk" | cut -d ' ' -f 1 > "$output/fixture-sha256.txt"
