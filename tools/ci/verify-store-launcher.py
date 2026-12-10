"""Install the signed store artifact and inspect its Russian launcher label."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument("artifact", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)


def adb(*command, timeout=20):
    return subprocess.check_output(["adb", *command], stderr=subprocess.STDOUT, timeout=timeout)


def shell(*command, timeout=20):
    return adb("shell", *command, timeout=timeout).decode().strip()


def wait_for(operation, description, seconds=90):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            value = operation()
            if value:
                return value
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
            pass
        time.sleep(2)
    raise RuntimeError(f"Timed out waiting for {description}")


def foreground_home():
    focused = shell("dumpsys", "window")
    fields = [line for line in focused.splitlines() if "mCurrentFocus" in line or "mFocusedApp" in line]
    (args.output / "window-focus.txt").write_text("\n".join(fields) + "\n")
    return any(
        "mCurrentFocus" in line and f"{launcher}/" in line
        for line in fields
    )


def screen_size():
    size = re.findall(r"(\d+)x(\d+)", shell("wm", "size"))
    return tuple(map(int, size[-1]))


def swipe(start, end):
    shell("input", "swipe", str(width // 2), str(int(height * start)),
          str(width // 2), str(int(height * end)), "350")
    time.sleep(1)


def launcher_tree():
    remote = "/sdcard/crossmath-store-launcher.xml"
    shell("rm", "-f", remote)
    dump = shell("uiautomator", "dump", "--compressed", remote, timeout=30)
    (args.output / "launcher-uiautomator.txt").write_text(dump + "\n")
    xml = adb("exec-out", "cat", remote)
    root = ET.fromstring(xml)
    if root.tag != "hierarchy":
        raise ET.ParseError(f"Unexpected UI Automator root {root.tag}")
    (args.output / "launcher.xml").write_bytes(xml)
    return root


def screenshot():
    (args.output / "launcher.png").write_bytes(adb("exec-out", "screencap", "-p"))


config = json.loads(Path("android-project.json").read_text())
app_id = config["appId"]
receipt = json.loads((args.artifact / "verification.json").read_text())
apk = args.artifact / f"crossmath-{config['versionName']}-rustore.apk"
digest = hashlib.sha256(apk.read_bytes()).hexdigest()
assert receipt["source"] == os.getenv("STORE_APK_SOURCE", os.environ["GITHUB_SHA"])
assert receipt["apkSha256"] == digest
assert receipt["certificateSha256"] == config["certificateSha256"]
assert receipt["package"] == app_id and receipt["versionCode"] == config["versionCode"]
strings = Path("native/android/app/src/release/res/values/strings.xml")
expected = ET.parse(strings).findtext("./string[@name='app_name']")
assert expected

wait_for(lambda: shell("getprop", "sys.boot_completed") == "1", "Android boot", 150)
adb("root")
adb("wait-for-device", timeout=40)
shell("setprop", "persist.sys.locale", "ru-RU")
adb("reboot")
adb("wait-for-device", timeout=100)
wait_for(lambda: shell("getprop", "sys.boot_completed") == "1", "Android reboot", 125)


def russian_config():
    actual = shell("am", "get-config")
    return actual if re.search(r"(?:^|[-\s])ru(?:-rRU|[-\s])", actual) else None


actual_locale = wait_for(russian_config, "active Android Russian resource configuration")
(args.output / "android-config.txt").write_text(actual_locale + "\n")
shell("settings", "put", "global", "device_provisioned", "1")
shell("settings", "put", "secure", "user_setup_complete", "1")
shell("svc", "power", "stayon", "true")
shell("input", "keyevent", "82")
shell("wm", "dismiss-keyguard")
assert "Success" in adb("install", str(apk), timeout=75).decode()
installed = shell("dumpsys", "package", app_id)
version_code = int(re.search(r"\bversionCode=(\d+)", installed)[1])
assert version_code == config["versionCode"], version_code
def home_component():
    result = shell("cmd", "package", "resolve-activity", "--brief", "-a",
                   "android.intent.action.MAIN", "-c", "android.intent.category.HOME")
    (args.output / "home-resolution.txt").write_text(result + "\n")
    candidate = result.splitlines()[-1]
    return candidate if "/" in candidate and "FallbackHome" not in candidate else None


component = wait_for(home_component, "a launcher after Android unlock")
launcher = component.split("/")[0]
assert launcher.startswith("com."), component
home = shell("am", "start", "-W", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.HOME",
             "-n", component, timeout=35)
(args.output / "launcher-start.txt").write_text(home + "\n")
try:
    wait_for(foreground_home, "the Android launcher")
except RuntimeError:
    screenshot()
    raise
width, height = screen_size()
swipe(0.88, 0.22)
match = None
for position in range(7):
    screenshot()
    tree = wait_for(launcher_tree, "launcher UI hierarchy", seconds=30)
    match = next((node.attrib for node in tree.iter("node")
                  if node.get("package") == launcher
                  and expected in (" ".join(node.get("text", "").split()),
                                   " ".join(node.get("content-desc", "").split()))), None)
    if match:
        break
    if position < 6:
        swipe(0.78, 0.28)
screenshot()
if not match:
    raise RuntimeError(f"The launcher did not expose the installed app label {expected!r}")

result = {
    "source": receipt["source"],
    "package": app_id,
    "versionCode": version_code,
    "apkSha256": digest,
    "certificateSha256": receipt["certificateSha256"],
    "launcherPackage": launcher,
    "androidApi": int(shell("getprop", "ro.build.version.sdk")),
    "locale": shell("getprop", "persist.sys.locale"),
    "label": expected,
    "launcherText": match.get("text"),
    "launcherContentDescription": match.get("content-desc"),
    "bounds": match["bounds"],
    "evidence": ["launcher.png", "launcher.xml"],
}
(args.output / "launcher-proof.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
print(json.dumps(result, ensure_ascii=False))
