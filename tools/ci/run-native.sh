#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$QA_OUTPUT"
export ANDROID_AVD_HOME="$RUNNER_TEMP/crossmath-p4-avd"
export ANDROID_SERIAL=emulator-5554
mkdir -p "$ANDROID_AVD_HOME"
# Verify source, exact binary, old APKs and fixture before provisioning Android.
python3 - <<'PY' > "$QA_OUTPUT/arguments.txt"
import hashlib,json,os
from pathlib import Path
bundle=Path(".ci-native")
game=bundle/"native/android/app/build/outputs/apk/releaseCheck/app-releaseCheck.apk"
fixture=bundle/".test-output/playtest52-fixture/crossmath-save-fixtures.apk"
report=json.loads((bundle/".test-output/apk-verification/verification.json").read_text())
sha=hashlib.sha256(game.read_bytes()).hexdigest()
assert sha==report["apkSha256"]
assert not os.getenv("APK_SHA") or sha==os.environ["APK_SHA"]
assert not os.getenv("APK_SOURCE") or report["source"]==os.environ["APK_SOURCE"]
assert report["releaseCandidate"] and not report["debuggable"] and not report["productionSigner"] and not report["stablePlaytestSigner"] and report["package"]=="com.danilah.crossmath.releasecheck"
assert hashlib.sha256(fixture.read_bytes()).hexdigest()==(fixture.parent/"fixture-sha256.txt").read_text().strip()
s=json.loads(Path("tools/ci/native-scenarios.json").read_text())[os.environ["SCENARIO"]]
args=[]
if s.get("old"):
    prefix=s["old"]; folder=bundle/".test-output/p4-upgrade"
    old=folder/(prefix+"-same-ci-signer.apk")
    proof=json.loads((folder/(prefix+"-equivalence.json")).read_text())
    assert proof["allEntriesMatch"] and hashlib.sha256(old.read_bytes()).hexdigest()==proof["resignedSha256"]
    assert proof["originalSha256"]==json.loads(Path("tools/ci/native-baselines.json").read_text())[prefix]["sha"]
    args=["--old-apk",str(old)]
provenance={"scenario":os.environ["SCENARIO"],"source":report["source"],"harness":os.environ["CI_SOURCE_REVISION"],"apkSha256":sha}
(Path(os.environ["QA_OUTPUT"])/"provenance.json").write_text(json.dumps(provenance,indent=2)+"\n")
print("\n".join([str(game),str(fixture),sha,s["scenario"],*args,*s["flags"]]))
PY
mapfile -t resolved < "$QA_OUTPUT/arguments.txt"
test "${#resolved[@]}" -ge 4
game="${resolved[0]}"; fixture="${resolved[1]}"; sha="${resolved[2]}"; scenario="${resolved[3]}"
if [[ "$SCENARIO" == system-ui ]] && ! command -v ffmpeg >/dev/null; then
  sudo apt-get -o Acquire::Retries=2 update
  sudo apt-get -o Acquire::Retries=2 install -y --no-install-recommends ffmpeg
fi
test -e /dev/kvm
sudo chmod a+rw /dev/kvm
image='system-images;android-35;google_apis_playstore;x86_64'
timeout 150 sdkmanager emulator "$image" > "$QA_OUTPUT/emulator-setup.log" 2>&1
default_profile=pixel_7
default_gpu=swiftshader
default_hwui=skiavk
# The pinned Star Race upgrade fixture needs its original GL pipeline to
# receive the setup move before the candidate is installed.
if [[ "$SCENARIO" == ux61-upgrade ]]; then default_hwui=skiagl; fi
if [[ "$SCENARIO" == system-insets ]]; then
  default_profile=pixel_2
  default_gpu=swangle
  default_hwui=skiagl
fi
profile="${QA_AVD_DEVICE:-$default_profile}"
gpu="${QA_AVD_GPU:-$default_gpu}"
hwui="${QA_HWUI_RENDERER:-$default_hwui}"
printf 'profile=%s\ngpu=%s\nandroidHwui=%s\nrunnerCpus=%s\n' "$profile" "$gpu" "$hwui" "$(nproc)" > "$QA_OUTPUT/render-environment.txt"
avdmanager create avd --force --name crossmath-p4 --device "$profile" --package "$image" <<< no >> "$QA_OUTPUT/emulator-setup.log" 2>&1
install -d -m 700 "$HOME/.android"
if [ ! -s "$HOME/.android/adbkey" ]; then (umask 077; adb keygen "$HOME/.android/adbkey"); fi
adb start-server
"$ANDROID_HOME/emulator/emulator" -avd crossmath-p4 -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -gpu "$gpu" -memory 4096 -cores 3 > "$QA_OUTPUT/emulator.log" 2>&1 &
emulator_pid=$!
cleanup() {
  timeout --kill-after=2s 5s adb devices -l > "$QA_OUTPUT/adb-devices-final.txt" 2>&1 || true
  timeout --kill-after=2s 8s adb emu kill >/dev/null 2>&1 || true
  # A stalled emulator must not delay the verdict or the evidence upload.
  kill -KILL "$emulator_pid" >/dev/null 2>&1 || true
}
trap cleanup EXIT
timeout --kill-after=5s 180s bash -c '
  ready=0
  while [ "$ready" -lt 3 ]; do
    if [ "$(timeout 8s adb get-state 2>/dev/null)" = device ] &&
       [ "$(timeout 8s adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ] &&
       timeout 8s adb shell pm path android | grep -q "^package:"; then
      ready=$((ready+1))
    else
      ready=0
    fi
    sleep 2
  done
' > "$QA_OUTPUT/adb-ready.log" 2>&1
adb devices -l > "$QA_OUTPUT/adb-devices.txt"
adb shell setprop debug.hwui.renderer "$hwui"
[[ "$(adb shell getprop debug.hwui.renderer | tr -d '\r')" == "$hwui" ]]
if [[ "$SCENARIO" == daily && -n "${QA_DAILY_DISPLAY:-}" ]]; then
  read -r display_size display_density <<< "$QA_DAILY_DISPLAY"
  adb shell wm size "$display_size"
  adb shell wm density "$display_density"
fi
{
  adb shell wm size
  adb shell wm density
} >> "$QA_OUTPUT/render-environment.txt"
adb shell svc power stayon true
adb shell input keyevent 82
timeout --kill-after=10s 510s python3 -u tools/playtest52-android.py "$game" "$QA_OUTPUT" "$scenario" --apk-sha256 "$sha" --fixture-apk "$fixture" "${resolved[@]:4}"
