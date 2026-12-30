"""Exercise the actual Yandex demo APK on a disposable Android USER profile."""
import hashlib
import argparse
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from contextlib import contextmanager
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
from qa.native_events import launch_events, process_event
from qa.window_edges import LIMIT, seam_points, video_top_seam

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("apk", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("scenario", nargs="?", default="candidate",
                    choices=("baseline", "candidate", "focus", "fullscreen", "daily", "banner", "upgrade", "rewarded", "league", "startup", "ux61", "ux61-win-ad", "rc62-upgrade", "hint-coins", "notifications"))
parser.add_argument("--fixture-apk", type=Path)
parser.add_argument("--apk-sha256")
parser.add_argument("--old-apk", type=Path)
parser.add_argument("--interrupt-reward", action="store_true", help="Stop the app after the real earned callback while the ad is still open")
parser.add_argument("--system-ui", action="store_true", help="Exercise transient system bars and the external Settings IME")
parser.add_argument("--startup-diagnostic", choices=("clean","seeded"))
parser.add_argument("--inset-matrix", action="store_true", help="Measure the field through cutout and navigation modes")
parser.add_argument("--resources-delay", action="store_true")
parser.add_argument("--cancel-reward", action="store_true")
parser.add_argument("--close-rewarded-activity", action="store_true")
parser.add_argument("--legacy-choices", choices=("valid", "corrupt"),
                    help="Seed only the obsolete app-owned record before installing the update")
args = parser.parse_args()
apk, out, scenario = args.apk, args.output, args.scenario
seeded = args.fixture_apk is not None
if seeded and (scenario not in {"fullscreen", "daily", "banner", "upgrade", "rewarded", "league", "ux61", "ux61-win-ad", "rc62-upgrade", "hint-coins", "notifications"} or not args.apk_sha256):
    parser.error("Fixture mode requires an acceptance scenario and the exact game APK SHA-256")
if scenario in {"banner","upgrade","rewarded","league","ux61","ux61-win-ad","rc62-upgrade","hint-coins","notifications"} and not seeded:
    parser.error("The acceptance scenario requires the fixture APK")
if scenario in {"upgrade","rc62-upgrade"} and not args.old_apk:
    parser.error("The in-place upgrade must start from its pinned APK")
if args.legacy_choices and (not seeded or scenario != "upgrade"):
    parser.error("Legacy record coverage requires the instrumented upgrade")
if args.interrupt_reward and (not seeded or scenario != "rewarded"):
    parser.error("The earned-receipt interruption requires the rewarded fixture")
if (args.system_ui or args.inset_matrix) and (not seeded or scenario != "banner"):
    parser.error("The system UI check requires the banner fixture")
apk_hash = hashlib.sha256(apk.read_bytes()).hexdigest()
if args.apk_sha256 is not None and args.apk_sha256 != apk_hash:
    parser.error("The game APK SHA-256 does not match the requested artifact")
baseline = scenario=="baseline"
out.mkdir(parents=True, exist_ok=True)
package="com.danilah.crossmath.releasecheck"
activity=package+"/com.danilah.crossmath.MainActivity"
tag="CrossmathBannerCheck"
report={"sha256":apk_hash,"baseline":baseline,"scenario":scenario,"seeded":seeded,"scenes":{}}
sdk_tags=["Yandex Ads:I","[Yandex Ads]:I","CrossmathAdsDemo:I","CrossmathAdsQA:I","CrossmathBannerQA:I","CrossmathStorageQA:I","CrossmathEdgeQA:I","CrossmathStartupQA:I","CrossmathInsetsQA:I",tag+":I","AndroidRuntime:E","ActivityManager:W","InputDispatcher:W"]
launch_index=0
launch_scope=None
show_marker=None
anr_scan=0

class Inconclusive(RuntimeError):
    """The SDK did not provide enough evidence to accept the scenario."""

def adb(*args, timeout=15):
    return subprocess.check_output(["adb",*args],timeout=timeout,stderr=subprocess.STDOUT)

def shell(*args, timeout=15):
    return adb("shell",*args,timeout=timeout).decode(errors="replace").strip()

def checkpoint():
    (out/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")

def mark(name):
    shell("log","-t",tag,name)

def snapshot(name):
    path=out/(name+".png")
    path.write_bytes(adb("exec-out","screencap","-p"))
    return path

def bounds(node):
    return tuple(map(int,re.findall(r"\d+",node.get("bounds",""))))

def tap(node):
    check_anr()
    x,y,r,b=bounds(node)
    assert r>x and b>y
    shell("input","tap",str((x+r)//2),str((y+b)//2))

def hierarchy(timeout=20):
    path="/sdcard/crossmath-52.xml"
    until=time.monotonic()+timeout
    for attempt in range(2):
        remaining=until-time.monotonic()
        if remaining<=0:raise subprocess.TimeoutExpired("uiautomator dump",timeout)
        shell("rm","-f",path,timeout=min(3,remaining))
        shell("uiautomator","dump","--compressed",path,timeout=max(1,until-time.monotonic()))
        try:
            xml=adb("exec-out","cat",path,timeout=max(1,until-time.monotonic()))
            root=ET.fromstring(xml)
            if root.tag!="hierarchy":raise ET.ParseError("Unexpected UIAutomator root "+root.tag)
            return list(root.iter("node"))
        except (ET.ParseError,subprocess.CalledProcessError):
            if attempt:raise
            time.sleep(.15)

def label(node):
    return (node.get("text","")+" "+node.get("content-desc","")).strip()

def check_anr(nodes=None):
    global anr_scan
    stream=out/"stream.log"
    if report.get("anr") or not stream.is_file():
        return
    with stream.open("rb") as f:
        f.seek(anr_scan)
        data=f.read()
        complete=data.rfind(b"\n")+1
        anr_scan+=complete
    pattern=rf"ANR in {re.escape(package)}\b|Window .*{re.escape(activity)}.*is unresponsive"
    match=re.search(pattern,data[:complete].decode(errors="replace"))
    dialog=nodes is not None and any("Crossmath" in label(n) and "isn't responding" in label(n) for n in nodes)
    if not match and not dialog:
        return
    report.update(status="FAIL",anr={"trigger":match[0] if match else "System ANR dialog", "files":{}},interruption="Crossmath ANR")
    checkpoint()
    def collect(name, command, timeout=7):
        try:
            data=adb(*command,timeout=timeout)
            (out/name).write_bytes(data)
            report["anr"]["files"][name]="saved"
        except subprocess.SubprocessError as error:
            report["anr"]["files"][name]=str(error)[:200]
    collect("anr-logcat.txt",("logcat","-d","-v","monotonic","-b","main","-b","system","-b","events","-b","crash"))
    collect("anr.png",("exec-out","screencap","-p"))
    collect("anr-pid.txt",("shell","pidof",package))
    collect("anr-lastanr.txt",("shell","dumpsys","activity","lastanr"))
    collect("anr-window.txt",("shell","dumpsys","window","windows"))
    if nodes is not None:
        ET.ElementTree(nodes[0]).write(out/"anr.xml",encoding="utf-8")
    else:
        try:
            ET.ElementTree(hierarchy(timeout=5)[0]).write(out/"anr.xml",encoding="utf-8")
        except (ET.ParseError,subprocess.SubprocessError) as error:
            report["anr"]["files"]["anr.xml"]=str(error)[:200]
    collect("anr-traces-available.txt",("shell","ls","-l","/data/anr"))
    collect("anr-traces-dropbox.txt",("shell","dumpsys","dropbox","--print","data_app_anr"),12)
    try:
        adb("bugreport",str(out/"anr-bugreport.zip"),timeout=65)
        report["anr"]["files"]["anr-bugreport.zip"]="saved"
    except subprocess.SubprocessError as error:
        report["anr"]["files"]["anr-bugreport.zip"]=str(error)[:200]
    checkpoint()
    raise AssertionError("Crossmath ANR")

def system_intro(nodes):
    check_anr(nodes)
    if any(n.get("resource-id")=="android:id/immersive_cling_title" for n in nodes):
        tap(next(n for n in nodes if n.get("resource-id")=="android:id/ok"))
        return True
    return False

def wait(pattern,timeout=27,enabled=True):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        check_anr()
        try:
            nodes=hierarchy()
            if system_intro(nodes):
                continue
            for node in nodes:
                if (node.get("package")==package and (not enabled or node.get("enabled")=="true") and
                    re.search(pattern,label(node),re.I) and bounds(node)[2]>bounds(node)[0]):
                    return node
        except (ET.ParseError,StopIteration,subprocess.SubprocessError):
            pass
        time.sleep(.2)
    raise TimeoutError(pattern)

def click(pattern,timeout=27):
    node=wait(pattern,timeout)
    if activity not in next((line for line in shell("dumpsys","window").splitlines() if "mCurrentFocus=" in line),""):
        raise AssertionError("Game window lost focus before a game action")
    tap(node)

def logs():
    return adb("logcat","-d","-v","monotonic","-s",*sdk_tags).decode(errors="replace")

def current_logs(after=None):
    trace=logs()
    return launch_events(trace,*launch_scope,after,tag=tag) if launch_scope else trace

def setup_marker():
    marker=f"CROSSMATH_SETUP_{time.monotonic_ns()}"
    mark(marker)
    return marker

def setup_blocked_by_write(marker, target):
    inputs=[json.loads(line.split("web.resourceInput ",1)[1])
            for line in current_logs(marker).splitlines() if "web.resourceInput " in line]
    blocked=next((event for event in inputs if event.get("type")=="click" and event.get("target")==target
                  and event.get("ready") and event.get("busy") and event.get("writing")
                  and event.get("dialog") is None and not event.get("saveFailed")),None)
    if blocked is None or not game_foreground():
        return False
    report.setdefault("setupBlockedByWrite",[]).append({"marker":marker,"input":blocked})
    return True

def open_pause():
    marker=setup_marker()
    click("^Пауза$")
    try:
        wait("^Продолжить$",9)
    except TimeoutError:
        if setup_blocked_by_write(marker,"pause"):
            click("^Пауза$")
        wait("^Продолжить$",18)

def begin_presentation():
    global show_marker
    show_marker=f"CROSSMATH_SHOW_{time.monotonic_ns()}"
    mark(show_marker)

def click_show(pattern):
    begin_presentation()
    click(pattern)

def observe(pattern,timeout=25,after=None):
    presentation=("interstitial" in pattern or "rewarded" in pattern) and any(event in pattern for event in ("shown","dismissed","earned_callback","impression"))
    if after is None and presentation:
        after=show_marker
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        check_anr()
        if re.search(pattern,current_logs(after)):
            return True
        time.sleep(.4)
    return False

def capture(scene,expected):
    begin=scene+"_CAPTURE_START"
    mark(begin)
    time.sleep(.18)
    path=snapshot(scene)
    if expected and seeded and scenario in {"banner","fullscreen"}:
        # A screencap can stall the emulator UI thread. Keep the scene fixed until
        # an actual draw has landed in this capture interval, with a bounded wait.
        observe(re.escape(begin)+r"\s*\n[\s\S]*CrossmathBannerQA: draw .*?visible=true .*?loaded=true",6)
    else:
        time.sleep(.18)
    mark(scene+"_CAPTURE_END")
    report["scenes"][scene]={"expected":expected,"image":path.name}
    checkpoint()

def expect_auto_start(require_banner=True,require_creative=False):
    formats=("rewarded","interstitial","banner") if require_banner else ("rewarded","interstitial")
    expected=r"sdk\.initialized 8\.7\.0"
    if not observe(expected,35):
        raise Inconclusive("SDK initialize callback was not observed")
    until=time.monotonic()+40
    while time.monotonic()<until:
        log=current_logs()
        init=re.search(expected,log)
        after_init=log[init.end():] if init else ""
        requests={ad:bool(re.search(rf"\b{ad}\.request\b",after_init)) for ad in formats}
        loaded=bool(re.search(r"\bbanner\.loaded\b",after_init))
        if all(requests.values()) and (not require_banner or loaded):
            break
        time.sleep(.4)
    report["automaticStartup"]={"initialized":True,"requested":requests,"bannerLoaded":loaded,
                                "initRequests":len(re.findall(r"sdk\.initialize requested",log))}
    assert report["automaticStartup"]["initRequests"]==1,"SDK init must be single-flight in a process"
    if not all(requests.values()) or require_banner and not loaded:
        raise Inconclusive("SDK startup requests or banner load missing; inspect numeric SDK status in logcat")
    if require_creative:
        report["automaticStartup"]["bannerImpression"]=observe(r"\bbanner\.impression\b",30)
        if not report["automaticStartup"]["bannerImpression"]:
            raise Inconclusive("No banner impression after automatic startup")
        creative_ready()

def install_fixture():
    serial = adb("get-serialno").decode().strip()
    emulator = shell("getprop", "ro.boot.qemu") or shell("getprop", "ro.kernel.qemu")
    if not serial.startswith("emulator-") or emulator != "1":
        raise AssertionError("Fixtures require a disposable Android emulator")
    fixture_package = "com.danilah.crossmath.qa"
    installed = set(shell("pm", "list", "packages").splitlines())
    if installed.intersection({f"package:{package}", f"package:{fixture_package}"}):
        raise AssertionError("Fixture mode requires a fresh emulator with neither APK installed")
    for path in (args.old_apk if scenario in {"upgrade","rc62-upgrade"} else apk, args.fixture_apk):
        if "Success" not in adb("install", str(path), timeout=60).decode():
            raise AssertionError("Could not install " + path.name)
    if scenario in {"upgrade","ux61","hint-coins","notifications"}:
        return
    instrument = fixture_package + "/.SaveFixtureInstrumentation"
    receipt = shell("am", "instrument", "-w", "-e", "scenario", scenario, instrument, timeout=30)
    if f"INSTRUMENTATION_RESULT: fixture={scenario}" not in receipt or "INSTRUMENTATION_CODE: -1" not in receipt:
        raise AssertionError("Fixture installation failed: " + receipt)
    shell("am", "force-stop", package)

def inspect_save(*, stopped=False):
    if not stopped:
        shell("am", "force-stop", package)
    instrument = "com.danilah.crossmath.qa/.SaveFixtureInstrumentation"
    status = shell("am", "instrument", "-w", "-e", "scenario", "inspect-rc62" if scenario=="rc62-upgrade" else "inspect", instrument, timeout=30)
    assert "INSTRUMENTATION_CODE: -1" in status, "Could not read the committed QA save"
    def metric(name, shape):
        match = re.search(rf"INSTRUMENTATION_RESULT: {name}=({shape})", status)
        assert match, f"Inspector did not report {name}"
        return match.group(1)
    result = {"hash": metric("saveHash", "[0-9a-f]{64}"),
              **{name: int(metric(name, r"\d+")) for name in ("credits","boardRevision","placements","history")}}
    if scenario=="rc62-upgrade":
        result.update(pinnedHash=metric("pinnedHash", "[0-9a-f]{64}"), campaignCursor=int(metric("campaignCursor", r"\d+")),
                      puzzleId=metric("puzzleId",r"[^\r\n]+"),nextCampaignPuzzleId=metric("nextCampaignPuzzleId",r"[^\r\n]+"))
    if scenario in {"ux61-win-ad","rc62-upgrade"}:
        result.update(coins=int(metric("coins", r"\d+")), attemptId=metric("attemptId", r"[^\r\n]+"),
                      resultId=metric("resultId", r"[^\r\n]+"))
    if scenario in {"hint-coins","rewarded"}:
        fields=("coins","hintsUsed","helpReceipts") if scenario=="hint-coins" else ("coins",)
        result.update({name: int(metric(name, r"\d+")) for name in fields})
    return result


def check_legacy_choices(scenario,present):
    instrument="com.danilah.crossmath.qa/.SaveFixtureInstrumentation"
    receipt=shell("am","instrument","-w","-e","scenario",scenario,instrument,timeout=30)
    assert "INSTRUMENTATION_CODE: -1" in receipt, "Legacy choice fixture did not complete"
    assert f"INSTRUMENTATION_RESULT: legacyChoicePresent={str(present).lower()}" in receipt

def launch_game(delay_write_revision=None):
    global launch_scope,launch_index,show_marker
    check_anr()
    launch_index+=1
    marker=f"CROSSMATH_LAUNCH_{launch_index}_{time.monotonic_ns()}"
    mark(marker)
    launch_scope=None
    show_marker=None
    launch=["am","start","-W","-n",activity,"--ez","crossmath_banner_qa","true"]
    if delay_write_revision is not None:
        launch.extend(["--ei","crossmath_qa_resources_revision",str(delay_write_revision)])
    try:
        shell(*launch,timeout=35)
    except subprocess.SubprocessError:
        check_anr()
        raise
    check_anr()
    pid=shell("pidof",package)
    assert pid.isdecimal(),f"No unique Crossmath process after {marker}"
    launch_scope=(marker,pid)
    report.setdefault("launches",[]).append({"marker":marker,"pid":int(pid)})


def seeded_home_ready():
    until=time.monotonic()+45
    while time.monotonic()<until:
        check_anr()
        try:
            nodes=hierarchy(timeout=6)
        except (ET.ParseError,subprocess.SubprocessError):
            continue
        if system_intro(nodes) or not game_foreground():
            continue
        game=[n for n in nodes if n.get("package")==package]
        title=any(label(n) in {"Задания дня","Daily goals"} for n in game)
        close=next((n for n in game if label(n) in {"Закрыть","Close"} and n.get("enabled")=="true" and len(bounds(n))==4),None)
        if title and close is not None:
            tap(close)
            continue
        if any(label(n) in {"Продолжить","Continue"} and n.get("enabled")=="true" for n in game):
            return
        time.sleep(.25)
    raise TimeoutError("Seeded Home with an actionable Continue button")


def place_on_board(level, puzzle_id=None):
    route=json.loads(Path("src/content/campaign47.json").read_text())["route"]
    puzzle_id=puzzle_id or route[level-1]
    banks=[(Path("docs/spec/product")/bank/"boards.json",Path("docs/spec/product")/bank/"author_solutions.json") for bank in ("content_v09","content_v2")]
    banks.append((Path("src/content/expansionBoards.json"),Path("src/content/expansionAnswers.json")))
    for board_path,answer_path in banks:
        puzzle=next((p for p in json.loads(board_path.read_text()) if p["puzzleId"]==puzzle_id),None)
        if puzzle is not None: break
    assert puzzle is not None, "Missing campaign board fixture"
    cell=next(c for c in puzzle["cells"] if "given" not in c)
    answer=json.loads(answer_path.read_text())[puzzle["puzzleId"]]["answer"][cell["id"]]
    token=puzzle["tray"].index(answer)
    token_label=rf"^Число {answer}, экземпляр {token+1}(?!\d)"
    click(token_label)
    click(rf"Строка {cell['y']+1}, столбец {cell['x']+1}\. Пустая клетка")
    return token_label


def place_on_second_board():
    return place_on_board(2)


def seeded_rc62_upgrade():
    # Scope this scenario to save migration. Other matrix jobs verify live ad playback.
    for radio in ("wifi", "data"):
        shell("svc", radio, "disable")
    old = inspect_save()
    assert old["campaignCursor"] == 240 and old["resultId"] == "win:qa-rc62-field240"
    launch_game()
    wait("Поле 240 пройдено", 45)
    capture("rc62-before", False)
    prior = inspect_save()
    assert all(prior[key] == old[key] for key in ("coins","resultId","campaignCursor","pinnedHash")), prior
    assert "Success" in adb("install", "-r", str(apk), timeout=80).decode()
    launch_game()
    wait("Поле 240 пройдено", 45)
    capture("rc62-after", False)
    current = inspect_save()
    assert current == prior, "Upgrade changed the result, a saved mode or issued Daily"
    report["rc62Upgrade"] = {"migrationVerified": True, "prior": prior, "upgraded": current,
                             "previousApkSha256": hashlib.sha256(args.old_apk.read_bytes()).hexdigest(),
                             "network": "offline"}
    checkpoint()
    launch_game()
    wait("Поле 240 пройдено", 45)
    with screen_record("field240-to-241-next-move"):
        click_show("Следующее поле")
        if observe(r"\binterstitial\.shown\b",12):
            report["rc62Upgrade"]["interstitialDismissed"] = sdk_close("interstitial")
            if not report["rc62Upgrade"]["interstitialDismissed"]:
                raise Inconclusive("Migration verified; SDK interstitial dismissal unobserved")
        wait("^Поле 241$", 45)
        capture("rc62-continued", False)
        place_on_board(241,prior["nextCampaignPuzzleId"])
        wait(hint_button)
        snapshot("rc62-first-move")
    continued = inspect_save()
    assert continued["coins"] == prior["coins"] and continued["resultId"] == "none"
    assert continued["campaignCursor"] == prior["campaignCursor"]
    assert continued["pinnedHash"] == prior["pinnedHash"]
    assert continued["puzzleId"]==prior["nextCampaignPuzzleId"]
    assert continued["placements"]==1 and continued["boardRevision"]==1 and continued["history"]==1
    report["rc62Upgrade"]["continued"] = continued
    launch_game()
    wait("^Поле 241$", 45)
    reloaded = inspect_save()
    assert reloaded == continued, "Restart must preserve field 241 and its first move without a second payout"
    report["rc62Upgrade"]["reloaded"] = reloaded


def seeded_upgrade():
    wait("^Поле 1$")
    solve(1)
    click("Следующее поле")
    wait("^Поле 2$")
    token_label=place_on_second_board()
    capture("p3-before-upgrade", False)
    before=inspect_save()
    report["update"]={"before":before}
    if args.legacy_choices:
        check_legacy_choices("legacy-"+args.legacy_choices,True)
    assert before["placements"]>0 and before["history"]>0,"The pinned APK did not acknowledge a move before upgrade"
    assert "Success" in adb("install", "-r", str(apk), timeout=80).decode()
    # The streaming log retains the old process; startup assertions must observe
    # only the SDK initialization after the package update.
    adb("logcat","-c")
    launch_game()
    wait("^Поле 2$")
    expect_auto_start(require_creative=bool(args.legacy_choices))
    capture("after-upgrade", True)
    after=inspect_save()
    report["update"]["after"]=after
    assert before==after, "Save changed across the same-package update"
    if args.legacy_choices:
        check_legacy_choices("legacy-inspect",False)
    launch_game()
    wait("^Поле 2$")
    click("^(Отмена|Ход назад)$")
    try:
        wait(token_label, 9)
    except TimeoutError:
        # This fixture contains exactly one move. A still-enabled Undo and the
        # missing token identify the same unconsumed command after a lost tap.
        wait("^(Отмена|Ход назад)$", 8)
        snapshot("undo-before-retry")
        click("^(Отмена|Ход назад)$")
        wait(token_label, 24)
    undo=inspect_save()
    report["update"]["undo"]=undo
    assert undo["placements"]<after["placements"] and undo["boardRevision"]>after["boardRevision"], "Undo did not commit the restored board"
    launch_game()
    wait("^Поле 2$")
    capture("p4-after-recreation-undo", False)
    token_label=place_on_second_board()
    # The tray no longer exposes this token only after the actual command ACK.
    # Stop on the first observed committed UI without screenshots or dwell time.
    deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        nodes=hierarchy()
        if any(n.get("package")==package and label(n)=="Поле 2" for n in nodes) and not any(
                n.get("package")==package and re.search(token_label,label(n)) for n in nodes):
            break
    else:
        raise AssertionError("No committed placement observed before process stop")
    observed=time.monotonic()
    old_pid=shell("pidof",package)
    shell("am", "force-stop", package)
    stop_ms=round((time.monotonic()-observed)*1000)
    assert old_pid and not any(line.split()[-1]==package for line in shell("ps","-A").splitlines() if line.strip()), "App process remained alive after force-stop"
    acknowledged=inspect_save(stopped=True)
    assert acknowledged["placements"]==1 and acknowledged["boardRevision"]==undo["boardRevision"]+1
    launch_game()
    wait("^Поле 2$")
    new_pid=shell("pidof",package)
    assert new_pid and new_pid!=old_pid, "No new application process"
    capture("p4-reopened-after-ack-stop", False)
    reopened=inspect_save()
    assert acknowledged==reopened, "The post-ACK placement changed after WebView recreation"
    report["update"].update(installInPlace=True,webViewRecreatedAfterProcessStop=True,
                            ackInterruption={"firstCommittedUiToStoppedMs":stop_ms,"acknowledged":acknowledged,
                                             "reopened":reopened,"newProcess":True})


def open_resources_once(name):
    wallet=r"^Ресурсы.*монет"
    safe=lambda nodes:next((n for n in nodes if n.get("package")==package and n.get("enabled")=="true" and re.search(wallet,label(n),re.I) and len(bounds(n))==4),None)
    until=time.monotonic()+26
    last=None
    while time.monotonic()<until:
        check_anr()
        try:
            nodes=hierarchy(timeout=6)
        except (ET.ParseError,subprocess.SubprocessError):
            continue
        node=safe(nodes) if game_foreground() else None
        rect=bounds(node) if node is not None else None
        if rect and rect==last:
            break
        last=rect
    else:
        raise TimeoutError("Focused wallet with stable, actionable bounds")
    assert shell("pidof",package)==launch_scope[1],"Wallet belongs to a different process"
    ET.ElementTree(nodes[0]).write(out/(name+"-before.xml"),encoding="utf-8")
    marker=f"CROSSMATH_RESOURCES_{time.monotonic_ns()}"
    mark(marker)
    entry={"marker":marker,"pid":launch_scope[1],"tapHostMonotonicMs":round(time.monotonic()*1000),"bounds":rect,
           "point":[(rect[0]+rect[2])//2,(rect[1]+rect[3])//2],"taps":1}
    report.setdefault("resourcesFirstTap",{})[name]=entry
    try:
        tap(node)
        wait(r"^Ресурсы$",15,enabled=False)
        wait(r"^Закрыть$",12)
        assert observe(r"web\.resourcesOpened",8,after=marker),"No Resources dialog acknowledgment for the tap"
        events=[json.loads(line.split("web.resourceInput ",1)[1]) for line in current_logs(marker).splitlines() if "web.resourceInput " in line]
        entry.update(input=events,opened=True)
        assert any(e.get("control")=="wallet" and e.get("type")=="pointerdown" for e in events),events
        assert sum(e.get("control")=="wallet" and e.get("type")=="click" for e in events)==1,events
        wait(r"\+?10 монет за видео",12,enabled=False)
        entry["offer"]=True
        assert not re.search(r"rewarded\.shown",current_logs(marker)),"Resources opening launched a video"
    finally:
        try:
            ET.ElementTree(hierarchy(timeout=6)[0]).write(out/(name+"-after.xml"),encoding="utf-8")
        except (ET.ParseError,subprocess.SubprocessError):
            pass
        (out/(name+"-trace.txt")).write_text(current_logs(marker))
        checkpoint()
    return marker


def seeded_rewarded():
    seeded_home_ready()
    click("^Продолжить$")
    wait("^Поле 6$")
    before=inspect_save()
    if args.resources_delay:
        launch_game(delay_write_revision=before["boardRevision"]+1)
        wait("^Поле 6$")
        assert observe(r"web\.ready",8),"Missing QA ready marker"
        marker=setup_marker()
        place_on_board(6)
        held=observe(r"save.qa-held",8)
        if not held and setup_blocked_by_write(marker,"tray"):
            place_on_board(6)
            held=observe(r"save.qa-held",8)
        assert held,"Storage write did not enter the QA gate"
        open_resources_once("resources-write-held")
        assert observe(r"save.qa-released-by-intent=true",4),"Wallet did not release its pending write"
        entry=report["resourcesFirstTap"]["resources-write-held"]
        assert any(e.get("writing") and e.get("control")=="wallet" for e in entry["input"]),entry
        click("^Закрыть$")
        creative_ready()
        after=inspect_save()
        report["resourcesDelayedSave"]={"before":before,"after":after}
        assert after["placements"]==before["placements"]+1 and after["boardRevision"]==before["boardRevision"]+1,report["resourcesDelayedSave"]
        assert after["credits"]==before["credits"] and after["coins"]==before["coins"],report["resourcesDelayedSave"]
        return
    count=1 if args.interrupt_reward or args.cancel_reward else 5
    close_nonce=None
    if args.close_rewarded_activity:
        assert args.cancel_reward
        close_nonce=str(time.monotonic_ns())
        monitor="com.danilah.crossmath.qa/.RewardedCloseInstrumentation"
        shell("am","instrument","-e","nonce",close_nonce,monitor,timeout=25)
        marker="QA_REWARDED_CLOSE_ARMED_"+close_nonce
        until=time.monotonic()+12
        while marker not in logs():
            check_anr()
            if time.monotonic()>=until:raise Inconclusive("Rewarded close instrumentation did not arm")
            time.sleep(.2)
    for i in range(count):
        if i:
            shell("am","force-stop",package)
        launch_game()
        wait("^Поле 6$")
        marker=open_resources_once(f"resources-cold-{i+1}")
        if i==count-1:
            report["inline"]={"loaded":observe(r"store-inline.loaded",24,after=marker),
                              "impression":observe(r"store-inline.impression",12,after=marker)}
            capture("resources-inline",False)
        click("^Закрыть$")
        wait("^Поле 6$")
        if not observe(r"\bbanner.loaded\b",35):
            raise Inconclusive("Current process did not load a banner")
        creative_ready()
    capture("resources-return",True)
    open_help()
    click_show(r"Кредит подсказки за видео|\+1 подсказка за видео")
    report["rewarded"]={"shown":observe(r"rewarded.shown placement=hint",25)}
    if not report["rewarded"]["shown"]:
        raise Inconclusive("SDK did not show a hint video")
    if args.cancel_reward:
        if close_nonce:
            until=time.monotonic()+8
            while not re.search(r"mCurrentFocus=.*?/com\.yandex\.mobile\.ads\.common\.AdActivity",shell("dumpsys","window")):
                check_anr()
                if time.monotonic()>=until:raise Inconclusive("Rewarded SDK activity did not gain focus")
                time.sleep(.1)
            shell("am","broadcast","-a","com.danilah.crossmath.qa.CLOSE_REWARDED",
                  "-p",package,"--es","nonce",close_nonce)
            assert observe("QA_REWARDED_CLOSE_FINISH_"+close_nonce,5,after=show_marker),"Fixture did not finish the active SDK activity"
            report["cancelFirstAction"]="fixture finished the live SDK activity after actual show"
            if not observe(r"rewarded.dismissed placement=hint",12):
                raise Inconclusive("SDK did not report dismissal after its live activity finished")
        elif not sdk_close("hint",cancel=True):
            raise Inconclusive("SDK did not close the interrupted, unearned video")
        if re.search(r"rewarded.earned_callback placement=hint",current_logs(show_marker)):
            raise Inconclusive("SDK issued a reward before its controls allowed cancellation")
        return_from_help();creative_ready();capture("hint-cancel-return",True)
        after=inspect_save();launch_game();wait("^Поле 6$");reopened=inspect_save()
        assert after["coins"]==before["coins"] and after["credits"]==before["credits"] and reopened==after
        report["cancelledReward"]={"before":before,"after":after,"reopened":reopened}
        return
    capture("hint-video",False)
    if args.interrupt_reward:
        if not observe(r"rewarded.earned_callback placement=hint", 40):
            raise Inconclusive("SDK did not issue an earned callback before process interruption")
        capture("earned-before-force-stop", False)
        if game_foreground() or re.search(r"rewarded.dismissed placement=hint", current_logs(show_marker)):
            raise Inconclusive("SDK closed the ad before the process interruption")
        shell("am", "force-stop", package)
        launch_game()
        wait("^Поле 6$")
        creative_ready()
        capture("earned-after-force-stop", True)
        recovered=inspect_save()
        launch_game()
        wait("^Поле 6$")
        creative_ready()
        reopened=inspect_save()
        report["interruptedReward"]={"before":before,"recovered":recovered,"reopened":reopened,"earnedWhileOpen":True}
        assert recovered["credits"]==before["credits"]+1 and recovered["coins"]==before["coins"] and recovered==reopened, "Interrupted reward was lost or replayed"
        return
    report["rewarded"]["dismissed"]=sdk_close("hint")
    report["rewarded"]["earned"]=observe(r"rewarded.earned_callback placement=hint",2)
    report["rewarded"]["impression"]=observe(r"rewarded.impression placement=hint",2)
    if not (report["rewarded"]["dismissed"] and report["rewarded"]["earned"]):
        raise Inconclusive("SDK reward or dismissal was not observed")
    return_from_help()
    creative_ready()
    capture("hint-return",True)
    shell("input","keyevent","KEYCODE_HOME")
    time.sleep(.8)
    after=inspect_save()
    launch_game()
    wait("^Поле 6$")
    creative_ready()
    capture("hint-process-return",True)
    reopened=inspect_save()
    report["rewardPersistence"]={"before":before,"after":after,"reopened":reopened}
    assert after["credits"]==before["credits"]+1 and after["coins"]==before["coins"] and reopened==after,"Actual SDK receipt did not survive process recreation exactly once"
    if not report["inline"]["impression"]:
        raise Inconclusive("The separate inline placement did not report an impression")
    launch_game()
    wait("^Поле 6$")
    with screen_record("resources-return-first-move"):
        place_on_board(6)
        wait(hint_button)
        snapshot("resources-first-move")
    played=inspect_save()
    assert played["placements"]==reopened["placements"]+1
    assert played["credits"]==reopened["credits"] and played["coins"]==reopened["coins"]
    report["resourcesFirstMove"]={"before":reopened,"after":played}


def creative_ready():
    until = time.monotonic() + 25
    while time.monotonic() < until:
        check_anr()
        frames = re.findall(r"visible=true .*? rect=(\d+),(\d+),(\d+),(\d+) .*? loaded=true", current_logs())
        if frames:
            x, y, w, h = map(int, frames[-1])
            if w > 6 and h > 6:
                with Image.open(snapshot("last-poll")) as screenshot:
                    crop = screenshot.convert("RGB").crop((x+3, y+3, x+w-3, y+h-3))
                    if max(ImageStat.Stat(crop).stddev) > 14:
                        return
        time.sleep(.25)
    raise Inconclusive("SDK view did not paint a creative in the visible slot")

@contextmanager
def screen_record(name):
    remote="/sdcard/crossmath-"+name+".mp4"
    shell("rm","-f",remote)
    proc=subprocess.Popen(["adb","shell","screenrecord","--size","540x1200","--bit-rate","2000000","--time-limit","180",remote],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    start=time.monotonic()
    time.sleep(.5)
    try:
        yield
    finally:
        elapsed=time.monotonic()-start
        try:
            if proc.poll() is None:
                shell("pkill","-INT","-x","screenrecord")
                proc.wait(timeout=12)
            path=out/(name+".mp4")
            adb("pull",remote,str(path),timeout=25)
            report.setdefault("recordings",{})[name]={"file":path.name,"bytes":path.stat().st_size,"seconds":round(elapsed,1),"coversEnd":elapsed<178}
            if elapsed>=178 or path.stat().st_size<1024:
                report["recordings"][name]["warning"]="Recording duration or contents need review"
        except (OSError,subprocess.SubprocessError):
            report.setdefault("recordings",{})[name]={"status":"unavailable"}
        finally:
            if proc.poll() is None: proc.terminate()
            checkpoint()

def seeded_fullscreen():
    wait(r"Поле 6 пройдено|^Отлично!$")
    if not observe(r"\binterstitial.loaded\b", 30):
        raise Inconclusive("SDK did not load an interstitial")
    creative_ready()
    mark("NORMAL_START")
    capture("sixth-win", True)
    mark("NORMAL_END")
    click_show("Следующее поле")
    report["interstitial"] = {"shown": observe(r"\binterstitial.shown\b", 25)}
    if not report["interstitial"]["shown"]:
        raise Inconclusive("SDK did not confirm an interstitial show")
    capture("interstitial", False)
    with screen_record("ad-return-next-move"):
        report["interstitial"]["dismissed"] = sdk_close("interstitial")
        report["interstitial"]["impression"] = observe(r"\binterstitial.impression\b", 2)
        if not report["interstitial"]["dismissed"]:
            raise Inconclusive("Interstitial SDK dismissal was not observed")
        wait("^Поле 7$")
        if not game_foreground():
            raise AssertionError("The seventh board must be in the foreground")
        creative_ready()
        capture("interstitial-return", True)
        place_on_board(7)
        wait(r"^(Помощь|Подсказка)$")
        snapshot("interstitial-next-move")
    committed=inspect_save()
    assert committed["boardRevision"]>=1 and committed["placements"]>=1, committed
    report["interstitial"]["nextMoveCommitted"]=committed
    launch_game()
    wait("^Поле 7$")
    assert inspect_save()==committed,"Next move was lost after recreation"

def seeded_daily():
    wait("Жизни закончились")
    if not observe(r"\brewarded.loaded\b", 30):
        raise Inconclusive("SDK did not load a rewarded video")
    click_show("Ещё одна жизнь за видео")
    report["daily"] = {"shown": observe(r"rewarded.shown placement=continue", 25)}
    if not report["daily"]["shown"]:
        raise Inconclusive("SDK did not confirm a Daily video show")
    capture("daily-video", False)
    report["daily"]["dismissed"] = sdk_close("continue")
    report["daily"]["earned"] = observe(r"rewarded.earned_callback placement=continue", 2)
    if not (report["daily"]["dismissed"] and report["daily"]["earned"]):
        raise Inconclusive("Daily video SDK reward or dismissal was not observed")
    wait(r"Жизни\s*1 ?/ ?3")
    if not game_foreground():
        raise AssertionError("Daily must be in the foreground after the reward")
    capture("daily-paid", True)
    after=inspect_save()
    launch_game()
    wait(r"Жизни\s*1 ?/ ?3")
    reopened=inspect_save()
    report["daily"]["processRecovery"]={"paid":after,"reopened":reopened}
    assert after==reopened,"Daily refund state changed after process recreation"


def ux61_win_ad():
    before=inspect_save()
    launch_game()
    if not observe(r"rewarded.loaded",30):
        raise Inconclusive("SDK did not load a winning-screen video")
    button=wait(r"^(Видео|Video).*\+\d+")
    match=re.search(r"\+(\d+)",label(button))
    if not match:
        raise Inconclusive("The winning-screen video did not expose its reward")
    delta=int(match.group(1))
    begin_presentation()
    tap(button)
    if not observe(r"rewarded.shown placement=win-bonus",25):
        raise Inconclusive("No winning-screen SDK show")
    capture("victory-video",False)
    if not sdk_close("win-bonus") or not observe(r"rewarded.earned_callback placement=win-bonus",4):
        raise Inconclusive("Winning-screen SDK close or earned callback missing")
    wait(r"Поле 6 пройдено|^Отлично!$")
    wait(r"Бонус получен|Bonus claimed",enabled=False)
    capture("victory-video-return",True)
    returned=inspect_save()
    launch_game()
    wait(r"Поле 6 пройдено|^Отлично!$")
    reopened=inspect_save()
    report["winVideo"]={"before":before,"returned":returned,"reopened":reopened,"quoted":delta,"callbacks":True}
    assert before["attemptId"]==returned["attemptId"] and before["resultId"]==returned["resultId"]
    assert returned==reopened, "Winning-screen reward changed after recreation"
    assert returned["coins"]==before["coins"]+delta, "Winning-screen reward must equal the quote"

def seeded_league():
    wait(r"Поле 6 пройдено|^Отлично!$")
    original=inspect_save()
    launch_game()
    wait(r"Поле 6 пройдено|^Отлично!$")
    creative_ready()
    capture("victory-before-league", True)
    click("Открыть Лигу")
    wait("Недельная таблица|О правилах Лиги")
    capture("league-four-scripts", True)
    shell("am","force-stop",package)
    launch_game()
    wait("Недельная таблица|О правилах Лиги")
    click("^Назад$")
    wait(r"Поле 6 пройдено|^Отлично!$")
    creative_ready()
    capture("exact-victory-after-cold-league", True)
    restored=inspect_save()
    report["leagueReturn"]={"before":original,"after":restored,"cold":True}
    assert original==restored,"The League roundtrip changed the committed result or ad state"


def latest_edge_paint(trace):
    return next((line for line in reversed(trace.splitlines()) if "CrossmathEdgeQA" in line and "web=" in line),None)


def edge_pixels(name,previous=None):
    until=time.monotonic()+8
    entry=None
    while time.monotonic()<until:
        check_anr()
        line=latest_edge_paint(current_logs())
        if line and line!=previous:
            path=snapshot(name)
            trace=current_logs()
            if latest_edge_paint(trace)==line:
                entry=measure_edge_frame(path,line,trace)
                # A pre-draw trace can precede the composed screenshot. The
                # transition recordings independently check those earlier frames.
                if (len(entry["points"])>=6 and all(p["delta"]<=LIMIT for p in entry["points"])
                        and all(p["delta"]<=LIMIT for p in entry["adjacentPixels"])):
                    break
        time.sleep(.15)
    if entry is None:
        raise Inconclusive(f"{name} has no stable paint trace bracketing a frame")
    report.setdefault("edgeSurfaces",{})[name]=entry
    checkpoint()
    checks=entry["points"]
    assert len(checks)>=6 and all(p["delta"]<=LIMIT for p in checks),f"{name} edge pixels don't follow the app paint"
    assert all(p["delta"]<=LIMIT for p in entry["adjacentPixels"]),f"{name} has a seam across the WebView boundary"
    return entry


def measure_edge_frame(path,line,trace):
    x,y,w,h=map(int,re.search(r"web=(\d+),(\d+),(\d+),(\d+)",line).groups())
    edges={side:json.loads(re.search(side+r"=(\[[^\]]+\])",line)[1]) for side in ("top","bottom","left","right")}
    assert all(len(edge)==33 for edge in edges.values()), "Only startup paint was applied"
    frame=Image.open(path).convert("RGB")
    width,height=frame.size
    banner=next((l for l in reversed(trace.splitlines()) if "CrossmathBannerQA" in l and "draw ms=" in l),None)
    rect=lambda key: tuple(map(int,re.search(r"\b"+key+r"=(-?\d+),(-?\d+),(\d+),(\d+)",banner).groups()))
    creative=rect("creative") if banner and "visible=true" in banner and "creative=" in banner else None
    checks=[]
    def check(side,px,py,axis,origin,size):
        if not (0<=px<width and 0<=py<height):
            return
        if creative:
            cx,cy,cw,ch=creative
            if cx<=px<cx+cw and cy<=py<cy+ch:
                return
        stops=edges[side]
        at=max(0,min(len(stops)-1,(axis-origin)/(size-1)*(len(stops)-1)))
        lo=int(at)
        hi=min(lo+1,len(stops)-1)
        expected=[round(((stops[lo]>>shift)&255)*(1-at+lo)+((stops[hi]>>shift)&255)*(at-lo)) for shift in (16,8,0)]
        observed=frame.getpixel((px,py))
        delta=max(abs(a-b) for a,b in zip(expected,observed))
        checks.append({"edge":side,"point":[px,py],"expected":expected,"observed":observed,"delta":delta})
    for fraction in (.03,.16,.28,.72,.84,.97):
        px=round(x+(w-1)*fraction)
        if y>3:
            check("top",px,y-3,px,x,w)
        if y+h+4<height:
            check("bottom",px,height-3,px,x,w)
            # Sample the paint just under WebView wherever the SDK rect leaves a gutter.
            check("bottom",px,y+h+3,px,x,w)
    for fraction in (.14,.35,.65,.84):
        py=round(y+(h-1)*fraction)
        if x>3:
            check("left",x-3,py,py,y,h)
        if x+w+3<width:
            check("right",x+w+2,py,py,y,h)
    trace_fields=dict(re.findall(r"(revision|statusDark|navDark|fontScale|textZoom)=([^ ]+)",line))
    entry={"web":[x,y,w,h],"creative":creative,"points":checks,"trace":trace_fields}
    entry["adjacentPixels"]=seam_points(frame,(x,y,w,h),[creative] if creative else [])
    if banner:
        entry["banner"]={k:re.search(r"\b"+k+r"=([^ ]+)",banner)[1] for k in ("rect","root","insets","requests","sdkView")}
    return entry

def inset_evidence(name, image=None, measure_game_pixels=True):
    # Reopening an existing Activity can leave its layout unchanged. The last
    # native/CSS geometry belongs to its PID even before the latest focus handover.
    pid=shell("pidof",package)
    assert launch_scope and pid==launch_scope[1],"Layout evidence requires the tracked process"
    trace=[line for line in reversed(logs().splitlines()) if process_event(line,pid)]
    native=next((line for line in trace if "CrossmathInsetsQA:" in line),None)
    layout=next((line for line in trace if "web.layout " in line),None)
    assert native and layout,"Actual native insets and computed CSS geometry are required"
    web=[int(value) for value in re.search(r"web=([\d,]+)",native)[1].split(',')]
    density=float(re.search(r"density=([\d.]+)",native)[1])
    dom=json.loads(layout.split("web.layout ",1)[1])
    if image is None:image=snapshot(name)
    with Image.open(image) as frame:
        rgb=frame.convert("RGB")
        header=dom.get("header")
        first=None
        if header and measure_game_pixels:
            _,y,_,height=header
            pixels=rgb.load()
            for row in range(max(web[1],round(web[1]+y*density)), min(rgb.height,round(web[1]+(y+height)*density))):
                bg=pixels[0,row]
                if sum(max(abs(a-b) for a,b in zip(pixels[x,row],bg))>36 for x in range(10,rgb.width-10,3))>=5:
                    first=row;break
    buttons={key:round(web[1]+dom[key][1]*density) for key in ('back','wallet','pause') if dom.get(key)}
    assert all(value>=web[1] for value in buttons.values()),"A button enters the unsafe inset"
    (out/(name+"-insets.txt")).write_text(native+"\n"+layout+"\n")
    displays=shell("dumpsys","window","displays",timeout=12)
    assert displays and not re.search(r"Bad window command|no windows match",displays,re.I),"No Android display dump"
    (out/(name+"-displays.txt")).write_text(displays+"\n")
    entry={"native":native,"computed":dom,"buttonsTopPx":buttons,"firstVisiblePixelY":first,"web":web,"image":image.name}
    report.setdefault("upperInset",{})[name]=entry
    checkpoint()
    return entry

def edge_font_scales():
    old_scale=shell("settings","get","system","font_scale")
    evidence=report["edgeTextScales"]=[]
    try:
        for scale in (1.0,1.3,1.5):
            shell("settings","put","system","font_scale",str(scale))
            assert observe(r"CrossmathEdgeQA.*fontScale="+re.escape(str(scale))+r" textZoom=100\b",10), f"Font configuration {scale} did not reach the app"
            wait("^Поле 6$")
            line=next(l for l in reversed(logs().splitlines()) if "CrossmathEdgeQA" in l)
            assert f"fontScale={scale} textZoom=100" in line
            evidence.append({"requested":scale,"fontScale":scale,"webViewTextZoom":100,
                             "image":snapshot("text-scale-"+str(scale)).name})
    finally:
        if old_scale=="null":
            shell("settings","delete","system","font_scale")
        else:
            shell("settings","put","system","font_scale",old_scale)

def system_ui_roundtrip():
    evidence=report["systemUi"]={}
    with Image.open(snapshot("before-transient-bars")) as frame:
        width,height=frame.size
        top=frame.convert("RGB").crop((0,0,width,round(height*.063)))

    def changed_pixels(name):
        with Image.open(snapshot(name)) as frame:
            delta=ImageChops.difference(top,frame.convert("RGB").crop((0,0,*top.size))).convert("L")
            return sum(delta.histogram()[24:])

    def shade_frame(name,previous):
        # statusbar commands return before SystemUI takes focus and draws the panel.
        with Image.open(previous) as frame:
            before=frame.convert("RGB").crop((0,0,width,height//2))
        until=time.monotonic()+10
        while time.monotonic()<until:
            focus=next((line.strip() for line in shell("dumpsys","window").splitlines() if "mCurrentFocus=" in line),"")
            if "com.android.systemui" in focus.lower() or "notificationshade" in focus.lower():
                with Image.open(snapshot(name)) as frame:
                    shown=frame.convert("RGB").crop((0,0,width,height//2))
                    difference=ImageChops.difference(before,shown).convert("L")
                    if sum(difference.histogram()[24:])>width*height*.02:
                        return focus
            time.sleep(.25)
        raise Inconclusive(f"{name} did not produce a focused SystemUI frame")

    shell("input","swipe",str(width//2),"0",str(width//2),str(round(height*.056)),"260")
    appeared=changed_pixels("transient-bars-visible")
    evidence["transientChangedPixels"]=appeared
    assert game_foreground(),"Transient system bars transferred focus out of the game"
    if appeared<110:
        evidence["transientBars"]={"status":"UNKNOWN","reason":"No measurable transient handoff after edge swipe"}
    else:
        until=time.monotonic()+12
        while time.monotonic()<until:
            if changed_pixels("transient-bars-restored")<110:
                break
            time.sleep(.35)
        else:
            raise AssertionError("Transient system bars did not clear")
        evidence["transientRestored"]=True
    creative_ready()
    before=edge_pixels("shade-before-edges")
    before_insets=inset_evidence("shade-before-layout")
    pid=shell("pidof",package)
    with screen_record("edges-shade-and-return"):
        try:
            previous=snapshot("shade-before")
            shell("cmd","statusbar","expand-notifications")
            evidence["shadeFocus"]=shade_frame("shade-open",previous)
            evidence["shadeObserved"]=True
            inset_evidence("shade-open-layout",out/"shade-open.png",measure_game_pixels=False)
            shell("cmd","statusbar","expand-settings")
            evidence["quickSettingsFocus"]=shade_frame("quick-settings",out/"shade-open.png")
            evidence["quickSettingsObserved"]=True
        finally:
            shell("cmd","statusbar","collapse")
        wait("^Поле 6$")
        creative_ready()
        snapshot("shade-return")
    after=edge_pixels("shade-return-edges")
    after_insets=inset_evidence("shade-return-layout")
    assert pid and pid==shell("pidof",package),"System shade return restarted the app process"
    assert before["web"]==after["web"] and before["banner"]==after["banner"],"System shade changed the WebView or banner contract"
    assert before_insets["buttonsTopPx"]==after_insets["buttonsTopPx"],"HUD moved after SystemUI"
    evidence["shadeReturn"]=True
    edge_font_scales()
    shell("am","start","-W","-a","android.settings.SETTINGS",timeout=30)
    nodes=hierarchy()
    search=next((node for node in nodes if re.search(r"\bSearch (your phone|settings)\b",label(node),re.I)
                and len(bounds(node))==4 and bounds(node)[2]>bounds(node)[0]),None)
    if search is None:
        raise Inconclusive("External Settings search field was not exposed")
    tap(search)
    field=next((node for node in hierarchy() if node.get("class")=="android.widget.EditText"
                and len(bounds(node))==4 and bounds(node)[2]>bounds(node)[0]),None)
    if field is not None:
        tap(field)
    until=time.monotonic()+12
    while time.monotonic()<until:
        ime=shell("dumpsys","input_method")
        if re.search(r"\bmInputShown=true\b",ime):
            break
        time.sleep(.35)
    else:
        raise Inconclusive("External input method visibility was not observed")
    assert not game_foreground(), "Settings IME must be outside the game window"
    evidence["externalImeShown"]=True
    snapshot("external-settings-ime")
    launch_game()
    wait("^Поле 6$")
    assert game_foreground() and not re.search(r"\bmInputShown=true\b",shell("dumpsys","input_method")), "IME did not clear on game return"
    creative_ready()
    capture("external-ime-game-return", True)
    evidence["externalImeReturn"]=True


def edge_navigation_modes():
    modes=("gestural","threebutton")
    overlay="com.android.internal.systemui.navbar."
    def active(name):
        return any("[x]" in line and line.endswith(overlay+name) for line in shell("cmd","overlay","list").splitlines())
    original=next((name for name in modes if active(name)),None)
    result=report["edgeNavigationModes"]={}
    try:
        for name in modes:
            shell("cmd","overlay","enable-exclusive","--category",overlay+name)
            if not active(name):
                result[name]={"status":"UNKNOWN","reason":"SystemUI overlay did not become active"}
                continue
            wait("^Поле 6$")
            result[name]={"status":"OBSERVED","image":snapshot("edges-navigation-"+name).name}
            inset_evidence("edges-navigation-"+name,out/("edges-navigation-"+name+".png"))
    finally:
        if original:
            shell("cmd","overlay","enable-exclusive","--category",overlay+original)


def cutout_matrix():
    overlay="com.android.internal.display.cutout.emulation."
    nav="com.android.internal.systemui.navbar."
    listing=shell("cmd","overlay","list")
    original=[line.split()[-1] for line in listing.splitlines() if "[x]" in line and (overlay in line or nav in line)]
    entries=report["cutoutMatrix"]={}
    installed=lambda package: any(line.endswith(package) for line in listing.splitlines())
    try:
        tall=next((mode for mode in ("tall","double","corner") if installed(overlay+mode)),None)
        if tall is None:
            raise Inconclusive("The Android image has no display-cutout emulation overlay")
        # A stock Pixel 2 has no cutout. An optional noCutout overlay is not
        # shipped on all API 35 images; the actual native bounds decide.
        variants=(("noCutout",None),(tall,overlay+tall))
        for variant,target in variants:
            if target:shell("cmd","overlay","enable-exclusive","--category",target)
            for mode in ("gestural","threebutton"):
                shell("cmd","overlay","enable-exclusive","--category",nav+mode)
                wait("^Поле 6$")
                prefix=f"cutout-{variant}-{mode}"
                enabled=shell("cmd","overlay","list")
                expected=(target,nav+mode) if target else (nav+mode,)
                assert all(any(line.endswith(name) and "[x]" in line for line in enabled.splitlines()) for name in expected),prefix
                before=inset_evidence(prefix+"-before")
                css=before["computed"]
                expected_padding="0px" if before["web"][1]>0 else "8px"
                assert css["padding"].split()[0]==expected_padding and css["header"][1]==float(expected_padding[:-2]),before
                if variant=="noCutout":
                    assert "bounds=[]" in before["native"],before["native"]
                else:
                    assert "bounds=[]" not in before["native"],before["native"]
                shell("cmd","statusbar","expand-notifications")
                try:
                    until=time.monotonic()+8
                    while not re.search(r"mCurrentFocus=.*NotificationShade",shell("dumpsys","window")):
                        if time.monotonic()>=until:raise Inconclusive(f"System shade unavailable for {prefix}")
                        time.sleep(.2)
                    during=inset_evidence(prefix+"-during",measure_game_pixels=False)
                finally:
                    shell("cmd","statusbar","collapse")
                wait("^Поле 6$")
                after=inset_evidence(prefix+"-after")
                assert before["web"]==after["web"] and before["buttonsTopPx"]==after["buttonsTopPx"],prefix
                entries[prefix]={"before":before["image"],"during":during["image"],"after":after["image"]}
    finally:
        if tall and overlay+tall not in original:
            shell("cmd","overlay","disable",overlay+tall)
        for package in original:
            shell("cmd","overlay","enable-exclusive","--category",package)


def theme_seam_transition(web):
    def toggle(scene):
        previous=latest_edge_paint(current_logs())
        click("Т[её]мная тема")
        return edge_pixels(scene,previous)
    with screen_record("edges-theme-modal-return"):
        click("Настройки")
        dim=toggle("edges-dark-dialog")
        assert dim["trace"]["statusDark"]=="false","Dark theme revision was not applied"
        click("^Продолжить$")
        wait("^Поле 6$")
        creative_ready()
        stable=edge_pixels("edges-dark-field")
    with screen_record("edges-theme-light-return"):
        open_pause()
        # The details group may already be expanded after the earlier switch.
        if not any(re.search("Т[её]мная тема",label(node)) for node in hierarchy()):click("Настройки")
        dim=toggle("edges-light-dialog")
        assert dim["trace"]["statusDark"]=="true","Light theme revision was not applied"
        click("^Продолжить$")
        wait("^Поле 6$")
        creative_ready()
        edge_pixels("edges-light-field")
    with screen_record("edges-theme-double-switch"):
        open_pause()
        if not any(re.search("Т[её]мная тема",label(node)) for node in hierarchy()):click("Настройки")
        node=wait("Т[её]мная тема")
        previous=latest_edge_paint(current_logs())
        first_tap=time.monotonic()
        tap(node)
        until=time.monotonic()+8
        while True:
            first=latest_edge_paint(current_logs())
            if first and first!=previous and " statusDark=false " in first:break
            if time.monotonic()>=until:raise Inconclusive("First switch in the double-switch probe has no dark revision")
            time.sleep(.05)
        tap_interval_ms=round((time.monotonic()-first_tap)*1000)
        tap(node)
        second=edge_pixels("edges-double-switch",first)
        assert second["trace"]["statusDark"]=="true","Second switch did not apply light"
        report["doubleSwitch"]={"tapIntervalMs":tap_interval_ms,"darkRevision":re.search(r"revision=(\d+)",first)[1],
                                "lightRevision":second["trace"]["revision"]}
        click("^Продолжить$");wait("^Поле 6$")
    with Image.open(out/"edges-field.png") as frame:
        source_size=frame.size
    transitions=report["themeFrameSeams"]={}
    for file in ("edges-theme-modal-return","edges-theme-light-return","edges-theme-double-switch"):
        transitions[file]=video_top_seam(out/(file+".mp4"),source_size,web)
    checkpoint()
    assert all(v["status"]=="PASS" for v in transitions.values()),"Recorded theme transition contains a WebView seam"
    return stable


def seeded_banner():
    wait("Выбрать режим|Новая игра")
    if args.inset_matrix:
        click("^Продолжить$")
        wait("^Поле 6$")
        creative_ready()
        mark("NORMAL_START")
        capture("system-insets-reference",True)
        mark("NORMAL_END")
        cutout_matrix()
        return
    creative_ready()
    mark("NORMAL_START")
    capture("home", True)
    if args.system_ui: edge_pixels("edges-home")
    click("^День$");wait("^Пн$|^[а-яё]+ 20[0-9]{2}$");capture("daily", True)
    click("^Режимы$");wait("^Кампания$");capture("modes", True)
    click("^Профиль$");wait("Статистика по режимам|Рекорды Endless");capture("profile", True)
    click("^Главная$");wait("Выбрать режим|Новая игра");capture("home-return", True)
    if args.system_ui:
        with screen_record("edges-home-to-field"):
            click("Продолжить");wait("^Поле 6$");capture("field-6", True)
    else:
        click("Продолжить");wait("^Поле 6$");capture("field-6", True)
    mark("NORMAL_END")
    if args.system_ui:
        edge_pixels("edges-field")
        system_ui_roundtrip()
    else:
        shell("am", "start", "-W", "-a", "android.settings.SETTINGS", timeout=30)
        report["externalActuallyFocused"] = any("mCurrentFocus=" in line and "com.android.settings" in line
            for line in shell("dumpsys", "window").splitlines())
        assert report["externalActuallyFocused"], "Android Settings did not become the foreground window"
        capture("external-settings", False)
        launch_game()
        wait("^Поле 6$")
        creative_ready()
        capture("external-return", True)
        assert game_foreground(), "Game window did not recover from Android Settings"
    open_help();capture("help-dim",False)
    if args.system_ui: edge_pixels("edges-help")
    return_from_help();creative_ready()
    capture("field-undimmed",True)
    open_pause();capture("pause", False)
    if args.system_ui: edge_pixels("edges-pause")
    for name in ("field-undimmed","help-dim","pause"):
        with Image.open(out/(name+".png")) as source:
            rgb=source.convert("RGB")
            report.setdefault("modalInsetPixels",{})[name]=[rgb.getpixel((3,50)),rgb.getpixel((3,2350))]
    base=report["modalInsetPixels"]["field-undimmed"]
    for name in ("help-dim","pause"):
        dim=report["modalInsetPixels"][name]
        assert all(sum(before)-sum(after)>18 for before,after in zip(base,dim)), f"{name} did not dim both native insets"
    if args.system_ui:
        light=report["edgeSurfaces"]["edges-field"]
        dark=theme_seam_transition(light["web"])
        assert light["web"]==dark["web"],"Theme changed the WebView geometry"
        assert light["banner"]==dark["banner"],"Theme changed the banner rect, SDK view or request count"
        assert light["trace"]["statusDark"]!=dark["trace"]["statusDark"]
        assert light["trace"]["navDark"]!=dark["trace"]["navDark"]
        edge_navigation_modes()
        return
    else:
        click("Настройки");click("Т[её]мная тема");click("^Продолжить$")
    creative_ready()
    capture("field-dark", True)
    for theme in ("field-6", "field-dark"):
        with Image.open(out/(theme+".png")) as source:
            rgb=source.convert("RGB")
            report.setdefault("safeZonePixels", {})[theme]={"top":rgb.getpixel((3,50)), "bottom":rgb.getpixel((3,2350))}
    assert report["safeZonePixels"]["field-6"] != report["safeZonePixels"]["field-dark"], "System insets did not update with the theme"

hint_button = r"^(Помощь|Подсказка)$"

def open_help():
    close=r"^(К полю|Вернуться к полю)$"
    click(hint_button)
    try:
        wait(close,8)
    except TimeoutError:
        nodes=hierarchy()
        if any(re.search(close,label(n),re.I) for n in nodes):
            wait(close)
            return
        if not game_foreground() or not any(re.search(hint_button,label(n),re.I) and n.get("enabled")=="true" for n in nodes):
            raise
        report.setdefault("helpOpenRetries",[]).append("board visible after first tap")
        snapshot("help-open-first-tap")
        click(hint_button)
        wait(close)

def return_from_help():
    close=r"^(К полю|Вернуться к полю)$"
    try:
        click(close,8)
    except TimeoutError:
        nodes=hierarchy()
        if not game_foreground() or any(re.search(close,label(n),re.I) for n in nodes):
            raise
        report.setdefault("helpReturnObservations",[]).append("already returned to game")
    wait(hint_button)

def solve(level):
    load=lambda path:json.loads(Path(path).read_text())
    puzzle_id=load("src/content/campaign47.json")["route"][level-1]
    for bank in ("content_v09","content_v2"):
        base="docs/spec/product/"+bank
        puzzle=next((p for p in load(base+"/boards.json") if p["puzzleId"]==puzzle_id),None)
        if puzzle:
            answer=load(base+"/author_solutions.json")[puzzle_id]["answer"]
            break
    tray=list(enumerate(puzzle["tray"]))
    for cell in (c for c in puzzle["cells"] if "given" not in c):
        index=next(i for i,t in enumerate(tray) if t[1]==answer[cell["id"]])
        token,value=tray.pop(index)
        token_label=rf"Число {value}, экземпляр {token+1}(?!\d)"
        empty=rf"Строка {cell['y']+1}, столбец {cell['x']+1}\. Пустая клетка"
        for _ in range(3):
            try:
                click(token_label,4)
                try:
                    click(empty,4)
                except TimeoutError:
                    pass
                if not any(re.match(token_label,label(n)) for n in hierarchy()):
                    break
            except TimeoutError:
                if not any(re.match(empty,label(n)) for n in hierarchy()):
                    break
        else:
            raise AssertionError(f"Token {token+1} did not reach its cell on board {level}")
    wait(rf"Поле {level} пройдено|^Отлично!$")

def campaign_wins(last):
    for level in range(1,last+1):
        solve(level)
        report["campaignWins"]=level
        checkpoint()
        if level<last:
            click("Следующее поле")
            wait(rf"^Поле {level+1}$")

def meta_and_daily():
    campaign_wins(5)
    click("^Назад$");wait("Выбрать режим|Новая игра")
    mark("NORMAL_START")
    click("^Лига.*Недельная таблица");wait("Недельная таблица|Решайте поля")
    capture("league",True)
    click("^Назад$");wait("Выбрать режим|Новая игра")
    click("Мастерская");wait("Полка|На верстаке")
    capture("workshop",True)
    click("^Назад$");wait("Выбрать режим|Новая игра")
    click("^День$");click(r"^(Играть|Задача дня)")
    wait(r"Жизни\s*3 ?/ ?3")
    capture("daily-playing",True)
    mark("NORMAL_END")
    for turn in range(18):
        if not game_foreground():
            raise AssertionError("Daily lost game focus")
        nodes=hierarchy()
        if any("Жизни закончились" in label(n) for n in nodes):
            break
        tray=[n for n in nodes if re.match(r"Число \d+, экземпляр",label(n)) and n.get("enabled")=="true"]
        cells=[n for n in nodes if re.match(r"Строка \d+, столбец \d+\. Пустая клетка",label(n)) and n.get("enabled")=="true"]
        if not tray or not cells:
            break
        tap(tray[-1]);tap(cells[turn%len(cells)]);time.sleep(.35)
    wait("Жизни закончились",10)
    capture("daily-out-of-lives",True)
    click("Ещё одна жизнь за видео")
    shown=observe("rewarded.shown placement=continue",25)
    report["daily"]={"shown":shown}
    if shown:
        capture("daily-video",False)
        report["daily"]["dismissed"]=sdk_close("continue")
        report["daily"]["earned"]=observe("rewarded.earned_callback placement=continue",2)
        if report["daily"]["dismissed"] and report["daily"]["earned"]:
            wait(r"Жизни\s*1 ?/ ?3")
            capture("daily-paid",True)

def fullscreen_scenes():
    mark("NORMAL_START")
    capture("campaign-start",True)
    campaign_wins(6)
    capture("sixth-win",True)
    mark("NORMAL_END")
    click("Следующее поле")
    shown=observe(r"\binterstitial.shown\b",25)
    report["interstitial"]={"shown":shown}
    if shown:
        capture("interstitial",False)
        report["interstitial"]["dismissed"]=sdk_close("interstitial")
        report["interstitial"]["impression"]=observe(r"\binterstitial.impression\b",2)
        if not report["interstitial"]["dismissed"]:
            return
    wait("^Поле 7$")
    capture("interstitial-return",True)

def game_foreground():
    focus=shell("dumpsys","window")
    return any("mCurrentFocus=" in line and activity in line for line in focus.splitlines())

def pixel2_demo_header_skip(screenshot):
    if screenshot.size != (1080, 1920):
        return None
    pixels = screenshot.convert("RGB")
    if hashlib.sha256(pixels.crop((990, 25, 1045, 78)).tobytes()).hexdigest() != "8f2c0677270d79638f26a43fbb24e52a10339fae6d1734ce83bd1ae250987958":
        return None
    if hashlib.sha256(pixels.crop((0, 20, 160, 75)).tobytes()).hexdigest() != "e64db6895d9feadf85a418a476cff7ebde0369400413ed6b88f8e5597828aa07":
        return None
    return ("pixel2-header-skip", (1017, 52))

def sdk_visual_control(kind):
    # Pixel 7 demo formats draw unlabeled controls in the video header, the
    # row between a card image and CTA, and the final two-offer screen header.
    with Image.open(snapshot(kind+"-control-poll")) as screenshot:
        if screenshot.size == (1080, 1920):
            return pixel2_demo_header_skip(screenshot) if kind == "continue" else None
        if screenshot.size != (1080, 2400):
            return None
        pixels=screenshot.convert("L")
        for y in range(168,238):
            strokes=((1006,y-8),(1022,y-8),(1014,y),(1006,y+8),(1022,y+8))
            spaces=((998,y),(1030,y),(1014,y-8),(1014,y+8),(1006,y),(1022,y))
            stroke_levels=[pixels.getpixel(point) for point in strokes]
            space_levels=[pixels.getpixel(point) for point in spaces]
            dark_cross=max(stroke_levels)<170 and min(space_levels)>210
            light_cross=max(space_levels)<=85 and min(stroke_levels)-max(space_levels)>=70
            if dark_cross or light_cross:
                return "close", (1014,y)
        # On the rewarded video header the compact grey skip icon is a
        # triangle and a separate vertical stroke, on a dark circular control.
        for y in range(178,224):
            strokes=((1007,y-7),(1007,y+7),(1014,y),(1021,y),(1028,y-7),(1028,y+7))
            spaces=((996,y),(1038,y),(1019,y-7),(1019,y+7),(1024,y),(1015,y-15),(1015,y+15))
            background=max(pixels.getpixel(point) for point in spaces)
            if background<55 and min(pixels.getpixel(point) for point in strokes)>background+68:
                return "header-skip",(1017,y)
        # Observed in CI 753 rc62-upgrade: right-edge half-pill with a triangle and bar.
        # The center varies with the creative, so require the complete glyph and dark backing.
        for y in range(400,2000):
            strokes=((1040,y-8),(1040,y),(1040,y+8),(1047,y),(1050,y),(1058,y-8),(1058,y),(1058,y+8))
            spaces=((1030,y),(1054,y),(1066,y),(1048,y-10),(1048,y+10),(1058,y-16),(1058,y+16))
            level=[pixels.getpixel(point) for point in spaces]
            if max(level)<65 and min(pixels.getpixel(point) for point in strokes)>max(level)+65:
                return "skip", (1050,y)
        for rows, background in [(range(168,238),0),(range(1200,1350),255)]:
            for y in rows:
                glyph=((1006,y-7),(1006,y+7),(1010,y),(1016,y),(1025,y-7),(1025,y+7))
                spaces=((993,y),(1037,y),(1017,y-10),(1017,y+10),(1021,y))
                if (all(abs(pixels.getpixel(point)-background)>70 for point in glyph)
                    and all(abs(pixels.getpixel(point)-background)<65 for point in spaces)):
                    return "skip", (1015,y)
    return None

def sdk_close(kind,cancel=False):
    # Interstitial demos may chain multiple creatives and video decodes slowly on CI.
    until=time.monotonic()+(160 if kind=="interstitial" else 70)
    back_at=0
    pixel2_skip_attempted=False
    observations=[]
    close=r"^(close|dismiss|skip|закрыть|пропустить)( рекламу| видео| ad| video)?[.!]?$"
    terminal_pattern = (r"\binterstitial\.dismissed\b" if kind == "interstitial"
                        else r"\brewarded\.dismissed placement=" + re.escape(kind) + r"\b")
    while time.monotonic()<until:
        check_anr()
        trace=current_logs(show_marker)
        if re.search(terminal_pattern,trace):
            return True
        try:
            focus=shell("dumpsys","window")
            sdk_focused=any("mCurrentFocus=" in line and "/com.yandex.mobile.ads.common.AdActivity" in line for line in focus.splitlines())
            current_focus=next((line.strip() for line in focus.splitlines() if "mCurrentFocus=" in line),"")
            if not observations or current_focus!=observations[-1]:
                observations.append(current_focus)
                report[kind+"Focus"]=observations
            if not sdk_focused and (package not in current_focus or activity in current_focus):
                time.sleep(1)
                continue
            earned=cancel or kind=="interstitial" or "rewarded.earned_callback placement="+kind in trace
            if earned and sdk_focused and time.monotonic()-back_at>(.35 if cancel else 6):
                if cancel and not back_at:
                    shell("input","keyevent","KEYCODE_BACK")
                    report["cancelFirstAction"]="back on SDK activity"
                    back_at=time.monotonic()
                    continue
                # Video frames can keep UIAutomator busy. Inspect the SDK control first.
                control=sdk_visual_control(kind)
                if control:
                    name, point=control
                    if name=="pixel2-header-skip":
                        # Exact observed Daily demo glyph, after the actual rewarded callback.
                        if (not pixel2_skip_attempted and not cancel and kind=="continue"
                            and "rewarded.earned_callback placement=continue" in trace):
                            fresh_trace=current_logs(show_marker)
                            if re.search(terminal_pattern, fresh_trace):
                                return True
                            fresh_focus=shell("dumpsys", "window")
                            focused=any("mCurrentFocus=" in line and "/com.yandex.mobile.ads.common.AdActivity" in line for line in fresh_focus.splitlines())
                            if focused and "rewarded.earned_callback placement=continue" in fresh_trace:
                                with Image.open(snapshot(f"{kind}-{name}-control")) as fresh:
                                    verified=pixel2_demo_header_skip(fresh)
                                if verified==control:
                                    pixel2_skip_attempted=True
                                    shell("input", "tap", *map(str, point))
                                    report.setdefault(kind+"Controls", []).append({name:point})
                                    back_at=time.monotonic()
                                    time.sleep(.6)
                                    continue
                        # No repeat; continue the existing semantic AX/Back path.
                    else:
                        snapshot(f"{kind}-{name}-control")
                        shell("input", "tap", *map(str, point))
                        report.setdefault(kind+"Controls", []).append({name:point})
                        back_at=time.monotonic()
                        time.sleep(.6)
                        continue
            nodes=hierarchy(timeout=2 if cancel else 6)
            if system_intro(nodes):
                continue
            if earned:
                buttons=[n for n in nodes if n.get("package")==package and n.get("clickable")=="true" and
                         n.get("enabled")=="true" and re.fullmatch(close,label(n),re.I)]
                if len(buttons)==1:
                    tap(buttons[0])
                elif sdk_focused and time.monotonic()-back_at>6 and time.monotonic()+32>until:
                    shell("input","keyevent","KEYCODE_BACK")
                    back_at=time.monotonic()
        except (ET.ParseError,subprocess.SubprocessError):
            pass
        time.sleep(.6)
    snapshot(kind+"-timeout")
    return False

def compare_draws(trace):
    events=[]
    for line in trace.splitlines():
        if "CrossmathBannerQA" in line and "draw ms=" in line:
            data=dict(re.findall(r"([A-Za-z]+)=([^ ]+)",line))
            events.append(("frame",data))
        elif tag in line and ": " in line:
            events.append(("mark",line.rsplit(": ",1)[1]))
    usable=lambda f:f.get("visible")=="true" and f.get("loaded")=="true" and f.get("sdkView") not in (None,"0")
    def sample_between(begin,end):
        started=False;selected=[]
        for kind,payload in events:
            if kind=="mark" and payload==begin:
                started=True
            elif kind=="mark" and payload==end and started:
                break
            elif started and kind=="frame":
                selected.append(payload)
        return selected
    keys=("rect","web","sdkView","requests","generation")
    natural=sample_between("NORMAL_START","NORMAL_END")
    eligible=[f for f in natural if usable(f)]
    stable=tuple(eligible[0][k] for k in keys) if eligible else ()
    mismatch=lambda frame:any(frame.get(k)!=v for k,v in zip(keys,stable))
    for name,scene in report["scenes"].items():
        frames=sample_between(name+"_CAPTURE_START",name+"_CAPTURE_END")
        if frames:
            scene["lastFrame"]=frames[-1]
        if not scene["expected"] or not stable:
            continue
        same=next((f for f in reversed(frames) if usable(f)),None)
        # The captured screenshot is independent of the native loaded and draw states.
        with Image.open(out/scene["image"]) as im:
            x,y,w,h=map(int,stable[0].split(","))
            crop=im.convert("RGB").crop((x+3,y+3,x+w-3,y+h-3))
            deviation=max(ImageStat.Stat(crop).stddev)
            scene["slotPixelDeviation"]=round(deviation,3)
            crop.save(out/(name+"-creative.png"))
        scene["matchingDraw"]=same is not None and (not mismatch(same))
    negative=False
    if eligible:
        moved=eligible[0].copy()
        x,y,w,h=map(int,moved["rect"].split(","))
        moved["rect"]=f"{x},{y+1},{w},{h}"
        negative=mismatch(moved) and not mismatch(eligible[0])
    return {"frames":len(natural),"hidden":sum(not usable(f) for f in natural),
            "movedOrReloaded":sum(mismatch(f) for f in eligible),"onePixelNegativeControl":negative,
            "drawContract":dict(zip(keys,stable)),
            "sdkImpression":bool(re.search(r"\bbanner.impression\b",trace))}

def focus_scenes():
    def wait_creative():
        started=time.monotonic()
        until=started+10
        while time.monotonic()<until:
            with Image.open(snapshot("last-poll")) as im:
                crop=im.convert("RGB").crop((3,2188,1077,2313))
                if max(ImageStat.Stat(crop).stddev)>14:
                    return round(time.monotonic()-started,3)
            time.sleep(.25)
        return None

    report["initialCreativeWaitSec"]=wait_creative()
    mark("NORMAL_START")
    capture("field-light",True)
    mark("NORMAL_END")
    click("Ресурсы.*монет");wait("10 монет за видео")
    report["inlineLoaded"]=observe(r"store-inline\.loaded",20)
    capture("inline",False)
    click("^Закрыть$")
    report["inlineReturnCreativeWaitSec"]=wait_creative()
    capture("inline-return",True)
    mark("EXTERNAL_START")
    shell("am","start","-W","-a","android.settings.SETTINGS",timeout=30)
    deadline=time.monotonic()+12
    while time.monotonic()<deadline and game_foreground():
        time.sleep(.3)
    report["externalActuallyFocused"]=not game_foreground() and "com.android.settings" in next(line for line in shell("dumpsys","window").splitlines() if "mCurrentFocus=" in line)
    capture("external-settings",False)
    mark("EXTERNAL_END")
    shell("am","start","-W","-n",activity,timeout=30);wait("^Поле 1$")
    report["externalReturnCreativeWaitSec"]=wait_creative()
    capture("external-return",True)
    click("^Пауза$");wait("^Продолжить$");capture("pause",False)
    nodes=hierarchy()
    (out/"pause-accessibility.txt").write_text("\n".join(f"{bounds(n)} {label(n)}" for n in nodes if label(n))+"\n")
    click(r"Настройки")
    click("Т[её]мная тема")
    click("^Продолжить$")
    report["darkCreativeWaitSec"]=wait_creative()
    capture("field-dark",True)
    click("^Назад$");wait("Выбрать режим|Новая игра")
    capture("home-dark",True)
    click("^Режимы$");wait("^Кампания$")
    capture("modes-dark",True)
    click("^Профиль$");wait("Статистика по режимам|Рекорды Endless")
    capture("profile-dark",True)
    report["safeZonePixels"]={}
    for key in ["field-light","field-dark","home-dark","modes-dark","profile-dark"]:
        with Image.open(out/(key+".png")) as img:
            report["safeZonePixels"][key]={label:img.convert("RGB").getpixel(pos) for label,pos in {
                "topInset":(3,50), "topWeb":(3,170), "bottomInset":(3,2350),
                "bannerBacking":(0,2250), "bottomWeb":(3,2180)}.items()}


def pt64_hint_coins():
    """Real Android UI taps with an exact seeded balance and durable save readback."""
    instrument = "com.danilah.crossmath.qa/.SaveFixtureInstrumentation"
    rows = report["paidHints"] = []
    for radio in ("wifi", "data"):
        shell("svc", radio, "disable")
    try:
        for name, coins, credits in (("pt64-coins",60,0),("pt64-poor",59,0),("pt64-credit",60,1)):
            assert shell("pm","clear",package) == "Success"
            receipt = shell("am","instrument","-w","-e","scenario",name,instrument,timeout=45)
            assert "INSTRUMENTATION_CODE: -1" in receipt and f"INSTRUMENTATION_RESULT: fixture={name}" in receipt
            before = inspect_save()
            assert before["coins"] == coins and before["credits"] == credits, before
            launch_game()
            wait(r"^Число \d+, экземпляр",45)
            if name=="pt64-coins":
                with screen_record("hint-payment"):
                    open_help()
                    tap(wait(r"Поставить (?:число|и объяснить).*60 монет"))
                    wait(hint_button)
                    snapshot(name+"-recorded-board")
                expected=(0,0,1)
            elif coins == 59 and credits == 0:
                open_help()
                button = wait(r"Поставить (?:число|и объяснить).*60 монет", enabled=False)
                assert button.get("enabled") == "false"
                wait(r"Не хватает 1 монеты",enabled=False)
                snapshot(name+"-blocked")
                tap(button)
                wait(r"Не хватает 1 монеты",enabled=False)
                return_from_help()
                expected = (59,0,0)
            else:
                open_help()
                button = wait(r"Поставить (?:число|и объяснить).*"+(r"1 кредит" if credits else r"60 монет"))
                snapshot(name+"-ready")
                tap(button)
                wait(hint_button)
                expected = (coins if credits else coins-60,0,1)
            snapshot(name+"-board")
            after = inspect_save()
            c,h,delta=expected
            assert (after["coins"],after["credits"]) == (c,h), after
            for key in ("boardRevision","placements","hintsUsed","helpReceipts"):
                assert after[key] == before[key]+delta, (key,before,after)
            launch_game()
            wait(hint_button)
            reopened=inspect_save()
            assert reopened==after,"The paid hint changed across process restart"
            rows.append({"fixture":name,"before":before,"after":after,"reopened":reopened})
            checkpoint()
    finally:
        for radio in ("wifi","data"):
            shell("svc",radio,"enable")


def ux61_native():
    """Measure observed UI and durable state on the exact disposable APK."""
    instrument = "com.danilah.crossmath.qa/.SaveFixtureInstrumentation"
    evidence = report["ux61"] = {"drops": [], "geometry": {}, "accessibility": {}}
    old_scale = shell("settings", "get", "system", "font_scale")
    fixture = lambda name, *flags: shell("am", "instrument", "-w", "-e", "scenario", name,
                                         *flags, instrument, timeout=45)

    def seed(name):
        assert shell("pm", "clear", package) == "Success"
        assert "INSTRUMENTATION_CODE: -1" in fixture(name)

    def geometry(name):
        nodes = hierarchy()
        labels = [{"name": label(node), "bounds": bounds(node), "class": node.get("class")}
                  for node in nodes if node.get("package") == package and (label(node) or "WebView" in node.get("class", ""))]
        draws = [line for line in logs().splitlines() if "CrossmathBannerQA: draw " in line]
        capture(name, bool(draws and "loaded=true" in draws[-1]))
        evidence["geometry"][name] = {"nodes": labels, "bannerDraw": draws[-1] if draws else None}
        (out/(name+"-window.txt")).write_text(shell("dumpsys", "window", "insets")+ "\n")

    def patch(name, node):
        path = snapshot(name)
        left,top,right,bottom = bounds(node)
        inset = max(2,min(right-left,bottom-top)//5)
        with Image.open(path) as image:
            return image.convert("RGB").crop((left+inset,top+inset,right-inset,bottom-inset))

    def observed_tap(name, node, sample_node):
        initial=patch(name+"-before",sample_node)
        left,top,right,bottom=bounds(node)
        started=time.monotonic()
        shell("log","-t",tag,name+"_INPUT_BEGIN",";", "input","tap",
              str((left+right)//2),str((top+bottom)//2),";","log","-t",tag,name+"_INPUT_END")
        injected=round((time.monotonic()-started)*1000,1)
        for index in range(8):
            frame_at=time.monotonic()
            frame=patch(name+"-frame-"+str(index),sample_node)
            difference=ImageStat.Stat(ImageChops.difference(initial,frame)).mean
            if sum(difference)>2:
                return {"fromInputBracketUpperMs":round((time.monotonic()-started)*1000,1),
                        "screencapMs":round((time.monotonic()-frame_at)*1000,1),"injectionShellMs":injected}
        return {"fromInputBracketUpperMs":None,"injectionShellMs":injected}

    def storage_time(name):
        trace=logs()
        tokens=[(float(m.group(1)),m.group(2)) for line in trace.splitlines()
                if (m:=re.match(r"^\[?\s*(\d+\.\d+)\s.*?[: ](.*)$",line))]
        start=next((at for at,line in tokens if name+"_INPUT_BEGIN" in line),None)
        end=next((at for at,line in tokens if name+"_INPUT_END" in line),None)
        published=next((at for at,line in tokens if start is not None and at>=start and "published boardRevision=1" in line),None)
        if start is None or end is None or published is None:
            return None
        return [round(1000*max(0,published-end),1),round(1000*(published-start),1)]

    try:
        for network in [False, True]:
            for radio in ["wifi", "data"]:
                shell("svc", radio, "enable" if network else "disable")
            for name in ["ux61-short", "ux61-dense"]:
                shell("wm", "size", "800x1200" if name.endswith("dense") else "900x1600")
                shell("wm", "density", "400")
                seed(name)
                adb("logcat", "-c")
                key=name+("-online" if network else "-offline")
                frame = {"fixture": name, "network": network, "completed": False}
                evidence["drops"].append(frame)
                try:
                    launch_game()
                    token=wait(r"^Число \d+, экземпляр",35)
                    if network:
                        frame["bannerCreative"]=observe(r"CrossmathBannerQA: draw .*visible=true .*loaded=true",14)
                    else:
                        frame["bannerCreative"]=False
                    token=wait(r"^Число \d+, экземпляр")
                    frame["pick"]=observed_tap(key+"-pick",token,token)
                    cell=wait(r"^Строка \d+, столбец \d+\. Пустая клетка")
                    before_placement=time.monotonic()
                    frame["place"]=observed_tap(key+"-place",cell,cell)
                    wait(r"Следующее поле" if name.endswith("short") else r"^Сортировка$")
                    frame["followingActionUpperMs"]=round((time.monotonic()-before_placement)*1000,1)
                    frame["storageBracketMs"]=storage_time(key+"-place")
                    persisted = inspect_save()
                    assert persisted["boardRevision"] == 1 and persisted["placements"] == 1
                    frame["persisted"] = persisted
                    launch_game()
                    if name.endswith("dense"):
                        frame["helpToolBounds"] = bounds(wait(hint_button))
                        open_help()
                        snapshot(key+"-help")
                        return_from_help()
                        frame["helpOpenedAndReturned"] = True
                    else:
                        wait(r"Следующее поле")
                    geometry(key)
                    frame["completed"] = True
                except (TimeoutError,subprocess.SubprocessError) as failure:
                    frame["reason"]=str(failure)[:220]
                finally:
                    checkpoint()
        shell("wm", "size", "reset")
        shell("wm", "density", "reset")
        shell("settings", "put", "system", "font_scale", "1.3")
        seed("banner")
        launch_game()
        wait("Выбрать режим|Новая игра")
        for name in ["gestural", "threebutton"]:
            overlay = "com.android.internal.systemui.navbar." + name
            try:
                shell("cmd", "overlay", "enable-exclusive", "--category", overlay)
                selected = "[x]" in next((line for line in shell("cmd", "overlay", "list").splitlines() if overlay in line), "")
                evidence["accessibility"][name] = {"overlayActive": selected}
                if selected:
                    geometry("navbar-"+name)
            except (subprocess.SubprocessError, TimeoutError) as failure:
                evidence["accessibility"][name] = {"status": "INCONCLUSIVE", "reason": str(failure)[:180]}
        click("^День$")
        wait("Играть|Продолжить|Открыть результат")
        geometry("large-system-font-daily")
        click("^Главная$")
        click("Продолжить")
        open_help()
        nodes = hierarchy()
        evidence["accessibility"]["paidHelp"] = [label(node) for node in nodes if re.search(r"Поставить.*(монет|кредит)",label(node))]
        assert evidence["accessibility"]["paidHelp"], "No accessible help action and price"
        geometry("large-system-font-help")
        shell("input", "keyevent", "KEYCODE_BACK")
        wait("^Поле 6$")
        evidence["accessibility"]["backToSameBoard"] = True
        evidence["accessibility"]["fontScale"] = shell("settings", "get", "system", "font_scale")
        evidence["accessibility"]["talkBackPackage"] = bool(shell("pm", "list", "packages", "com.google.android.marvin.talkback"))
        with Image.open(snapshot("system-bars-before")) as reference:
            width,height=reference.size
        shell("input","swipe",str(width//2),"0",str(width//2),str(round(height*.055)),"240")
        snapshot("system-bars-exposed")
        displays=shell("dumpsys","window","displays")
        assert displays and not re.search(r"Bad window command|no windows match",displays,re.I),"No Android display dump"
        (out/"system-bars-exposed-window.txt").write_text(displays+"\n")
        time.sleep(3)
        geometry("system-bars-return")
        (out/"vibrator-service.txt").write_text(shell("dumpsys", "vibrator_manager") + "\n")
        (out/"audio-service.txt").write_text(shell("dumpsys", "audio") + "\n")
        if not all(frame["completed"] for frame in evidence["drops"]):
            raise Inconclusive("One or more native touch probes did not complete")
        if not all(frame.get("storageBracketMs") and frame.get("place",{}).get("fromInputBracketUpperMs") is not None
                   for frame in evidence["drops"]):
            raise Inconclusive("The placement frame or the committed-save timestamp was missing")
        if not all(frame["bannerCreative"] for frame in evidence["drops"] if frame["network"]):
            raise Inconclusive("Missing native banner draw in one or more online touch probes")
        if not all(evidence["accessibility"].get(mode, {}).get("overlayActive") for mode in ["gestural", "threebutton"]):
            raise Inconclusive("At least one navigation mode could not be observed")
    finally:
        for setting, value in [("size", "reset"), ("density", "reset")]:
            shell("wm", setting, value)
        if old_scale == "null":
            shell("settings", "delete", "system", "font_scale")
        else:
            shell("settings", "put", "system", "font_scale", old_scale)

def native_notifications():
    def set_time(moment):
        shell("cmd","alarm","set-time",str(int(moment.timestamp()*1000)))
        epoch=shell("date","+%s")
        assert epoch.isdecimal() and abs(int(epoch)-moment.timestamp())<15,"Emulator clock did not change"

    def observed(check,reason,seconds=40):
        until=time.monotonic()+seconds
        while time.monotonic()<until:
            check_anr()
            if check():return
            time.sleep(.4)
        raise AssertionError(reason)

    runtime_day=datetime.now(timezone.utc)+timedelta(days=1)
    sunday=datetime(2026,12,6,19,tzinfo=timezone.utc)
    monday=sunday+timedelta(days=1)
    cases=[
        ("league-opening",monday,"notification-league","Новая неделя Лиги",r"^В новую неделю$",True),
        ("league-closing",sunday,"notification-league","Последний вечер Лиги",r"^Недельная таблица$",False),
        ("daily",runtime_day.replace(hour=19,minute=0,second=0,microsecond=0),"notification-daily","Задача дня",r"^Пн$|^Вт$|^Ср$|^Чт$|^Пт$|^Сб$|^Вс$",False),
    ]
    old_auto=shell("settings","get","global","auto_time")
    old_scale=shell("settings","get","system","font_scale")
    old_theme=shell("cmd","uimode","night").split()[-1]
    original_device=int(shell("date","+%s")); started=time.monotonic()
    shell("settings","put","global","auto_time","0")
    report["notifications"]=[]
    name="setup"
    def evidence(name):
        for filename,command in [("alarms",("dumpsys","alarm")),("active",("dumpsys","notification","--noredact")),
                ("journal",("am","instrument","-w","-e","scenario","notification-inspect","com.danilah.crossmath.qa/.SaveFixtureInstrumentation"))]:
            try:(out/(name+"-"+filename+".txt")).write_text(shell(*command,timeout=30)+"\n")
            except subprocess.SubprocessError:pass
    try:
        for name,due,fixture,title,destination,cold in cases:
            assert "Success" in shell("pm","clear",package)
            dark=name=="league-closing"
            shell("cmd","uimode","night","yes" if dark else "no")
            shell("settings","put","system","font_scale","1.3" if dark else "1.0")
            set_time(due-timedelta(minutes=3))
            result=shell("am","instrument","-w","-e","scenario",fixture,"com.danilah.crossmath.qa/.SaveFixtureInstrumentation",timeout=30)
            assert "INSTRUMENTATION_CODE: -1" in result and f"fixture={fixture}" in result,result
            shell("pm","grant",package,"android.permission.POST_NOTIFICATIONS")
            launch_game()
            wait("Новая игра|Выбрать режим|Кампания|Продолжить",60,enabled=False)
            observed(lambda:"DAILY_ALARM" in shell("dumpsys","alarm"),"Reminder alarm was not scheduled")
            shell("input","keyevent","KEYCODE_HOME")
            observed(lambda:not game_foreground(),"Gameplay did not leave the foreground")
            set_time(due-timedelta(seconds=18))
            (out/(name+"-armed.txt")).write_text(shell("dumpsys","alarm")+"\n")
            notification=""
            def posted():
                nonlocal notification
                notification=shell("dumpsys","notification","--noredact")
                keys=shell("cmd","notification","list").splitlines()
                return any(f"|{package}|" in key for key in keys) and title in notification
            observed(posted,"No real Android notification for "+name,105)
            (out/(name+"-notification.txt")).write_text(notification+"\n")
            if cold:
                shell("am","kill",package)
                observed(lambda:not any(row.split()[-1]==package for row in shell("ps","-A").splitlines() if row.split()),
                         "Cold entry requires a stopped process",15)
            with screen_record(name+"-shade-to-game"):
                shell("cmd","statusbar","expand-notifications")
                def tap_shade():
                    node=next((n for n in hierarchy() if n.get("package")=="com.android.systemui" and title in label(n)),None)
                    if node is None:return False
                    snapshot(name+"-shade")
                    tap(node)
                    return True
                observed(tap_shade,"The notification was unavailable in the Android shade")
                wait(destination,45,enabled=False)
                assert game_foreground(),"Notification tap did not open Crossmath"
                snapshot(name+"-destination")
            report["notifications"].append({"case":name,"screen":"league" if name.startswith("league") else "calendar",
                "title":title,"clock":"controlled wall clock, actual AlarmManager and SystemUI","cold":cold,
                "systemTheme":"dark" if dark else "light","fontScale":1.3 if dark else 1.0})
            checkpoint()
    except (AssertionError,TimeoutError,ET.ParseError,subprocess.SubprocessError):
        snapshot(name+"-failure")
        evidence(name)
        raise
    finally:
        shell("cmd","statusbar","collapse")
        shell("cmd","uimode","night",old_theme if old_theme in ["yes","no","auto","custom"] else "no")
        if old_scale=="null":shell("settings","delete","system","font_scale")
        else:shell("settings","put","system","font_scale",old_scale)
        set_time(datetime.fromtimestamp(original_device+time.monotonic()-started,timezone.utc))
        if old_auto=="null":shell("settings","delete","global","auto_time")
        else:shell("settings","put","global","auto_time",old_auto)

try:
    report.update(api=shell("getprop","ro.build.version.sdk"),build=shell("getprop","ro.build.type"),
                  webview=shell("dumpsys","webviewupdate").splitlines()[1])
    assert report["build"]=="user"
    if seeded:
        install_fixture()
    else:
        assert "Success" in adb("install",str(apk),timeout=60).decode()
    shell("input","keyevent","KEYCODE_WAKEUP")
    shell("wm","dismiss-keyguard")
    adb("logcat","-c")
    log_file=(out/"stream.log").open("wb")
    logger=subprocess.Popen(["adb","logcat","-v","monotonic","-s",*sdk_tags],stdout=log_file)
    if scenario=="notifications":
        native_notifications()
        report["status"]="PASS"
        sys.exit(0)
    if scenario=="hint-coins":
        pt64_hint_coins()
        report["status"]="PASS"
        sys.exit(0)
    if scenario=="ux61":
        ux61_native()
        report["status"]="PASS"
        sys.exit(0)
    if scenario=="rc62-upgrade":
        seeded_rc62_upgrade()
        report["status"]="PASS"
        sys.exit(0)
    if args.startup_diagnostic:
        if args.startup_diagnostic=="clean":
            assert "Success" in shell("pm","clear",package)
        launch_game()
        if args.startup_diagnostic=="seeded":
            seeded_home_ready()
        else:
            wait(r"^Поле 1$",60)
        assert observe(r"CrossmathStartupQA: .*web\.firstFrame",15),"First rendered WebView frame trace missing"
        assert observe(r"CrossmathStartupQA: .*web\.ready",15),"WebView ready trace missing"
        check_anr()
        report["startupDiagnostic"]=args.startup_diagnostic
        report["scenes"]["first-ready"]={"image":snapshot("first-ready").name,"expected":False}
        report["status"]="PASS"
        sys.exit(0)
    launch_game()
    if seeded and scenario=="rewarded":
        seeded_home_ready()
    else:
        wait("Число 5|Ресурсы.*монет",60)
    if scenario == "upgrade":
        seeded_upgrade()
        report["status"] = "PASS"
        sys.exit(0)
    expect_auto_start(require_banner=not seeded or scenario!="daily",require_creative=scenario=="startup")
    if scenario=="startup":
        capture("startup-banner",True)
        report["status"]="PASS"
        sys.exit(0)
    if seeded:
        execute = {"fullscreen": seeded_fullscreen, "daily": seeded_daily, "banner": seeded_banner, "rewarded": seeded_rewarded, "league": seeded_league, "ux61-win-ad":ux61_win_ad}
        execute[scenario]()
        report["status"] = "PASS"
        sys.exit(0)
    if not baseline:
        assert observe(r"visible=true .* loaded=true"),"Loaded creative has no valid native draw"
    action={"focus":focus_scenes,"fullscreen":fullscreen_scenes,"daily":meta_and_daily}.get(scenario)
    if action:
        action()
        sys.exit(0)
    mark("NORMAL_START")
    capture("field-1",True)
    solve(1);capture("victory-1",not baseline)
    click("Следующее поле");wait("^Поле 2$");capture("field-2",True)
    click("^Назад$");wait("Выбрать режим|Новая игра|Продолжить");capture("home",not baseline)
    click("^День$");wait("^Пн$|^[а-яё]+ 20[0-9]{2}$");capture("daily",not baseline)
    click("^Режимы$");wait("^Кампания$");capture("modes",not baseline)
    click("^Профиль$");wait("Статистика по режимам|Рекорды Endless");capture("profile",not baseline)
    if not baseline:
        click("^Главная$");capture("home-return",True)
        click("Продолжить");wait("^Поле 2$");capture("field-return",True)
    mark("NORMAL_END")
    if not baseline:
        open_help();capture("help-modal",False);return_from_help();capture("help-return",True)
        click("Ресурсы.*монет");wait("10 монет за видео");observe(r"store-inline\.loaded",20);capture("resources",False)
        click("^Закрыть$");capture("resources-return",True)
        mark("BACKGROUND_START");shell("input","keyevent","KEYCODE_HOME");time.sleep(.9)
        shell("am","start","-W","-n",activity,timeout=30);wait("^Поле 2$");capture("background-return",True)
        click("^Пауза$");wait("^Продолжить$");capture("settings",False)
        click("Настройки")
        try:
            click("Т[её]мная тема",10)
        except TimeoutError:
            pass
        click("^Продолжить$");capture("settings-return",True)
        open_help()
        click(r"Кредит подсказки за видео|\+1 подсказка за видео")
        if observe("rewarded.shown placement=hint",25):
            capture("rewarded-demo",False)
            closed=sdk_close("hint")
            report["rewarded"]={"shown":True,"dismissed":closed,"earned":observe("rewarded.earned_callback placement=hint",2)}
            if closed:
                if not game_foreground():
                    shell("am","start","-W","-n",activity,timeout=30)
                return_from_help();capture("rewarded-return",True)
        checkpoint()
except Inconclusive as failure:
    report.update(status="INCONCLUSIVE", interruption=str(failure))
except (AssertionError,TimeoutError,ET.ParseError,subprocess.SubprocessError) as failure:
    if seeded or scenario=="startup":
        report["status"] = "FAIL"
    report["interruption"]=str(failure)[:240]
    try:
        state=adb("get-state",timeout=5).decode(errors="replace").strip()
        report["adbStateAtFailure"]=state
        if state!="device": report["failureDomain"]="emulator/ADB unavailable; game outcome not established"
    except subprocess.SubprocessError:
        report["failureDomain"]="emulator/ADB unavailable; game outcome not established"
    try:
        snapshot("interruption")
    except subprocess.SubprocessError:
        pass
finally:
    if "logger" in locals():
        logger.terminate()
        logger.wait(timeout=10)
        log_file.close()
    try:
        current=logs()
    except subprocess.SubprocessError:
        current=""
    (out/"logcat.txt").write_text(current)
    if not baseline:
        trace=(out/"stream.log").read_text() if (out/"stream.log").is_file() else current
        report["continuity"]=compare_draws(trace)
    if seeded and scenario in {"banner", "fullscreen"} and report.get("status") == "PASS":
        frames = report["continuity"]
        if (not frames["frames"] or frames["hidden"] or frames["movedOrReloaded"]
                or not frames["onePixelNegativeControl"] or any(
                    not scene.get("matchingDraw") or scene.get("slotPixelDeviation", 0) <= 14
                    for scene in report["scenes"].values() if scene["expected"])):
            report.update(status="FAIL", interruption="Expected SDK banner samples or creative pixels did not match")
    checkpoint()
    print(json.dumps(report,ensure_ascii=False,indent=2))

if (seeded or scenario=="startup") and report.get("status") != "PASS":
    sys.exit(1)
