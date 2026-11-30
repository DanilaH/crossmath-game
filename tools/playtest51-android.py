"""Best-effort genuine Yandex demo run on an isolated disposable USER emulator.

Uses the assembled releaseCheck, UIAutomator, touchscreen and SDK logs.
Never clicks an ad creative or changes an installed user's data.
"""
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

apk, out = map(Path, sys.argv[1:3])
scenario = sys.argv[3] if len(sys.argv)>3 else "combined"
assert scenario in ("combined","inline","store-coin","store-hint","hint","continue","win-bonus","interstitial")
out.mkdir(parents=True, exist_ok=True)
package = "com.danilah.crossmath.releasecheck"
checks = {x: "NOT RUN" for x in ("installed", "sticky", "inline", "store-coin", "store-hint", "hint", "continue", "win-bonus", "interstitial")}
config = json.loads(Path("android-project.json").read_text())
report = {"scenario":scenario,"checks": checks, "versionName": config["versionName"], "versionCode": config["versionCode"],
          "apkSha256": hashlib.sha256(apk.read_bytes()).hexdigest(), "transport": "actual Android UI / Yandex demo logs; emulator, no physical phone"}
def checkpoint():
    target = out/"report.json"
    replacement = target.with_suffix(".tmp")
    replacement.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    replacement.replace(target)
def adb(*args, timeout=15):
    return subprocess.check_output(["adb", *args], timeout=timeout, stderr=subprocess.STDOUT)
def shell(*args):
    return adb("shell", *args).decode(errors="replace").strip()
def logs():
    return adb("logcat", "-d", "-s", "CrossmathAdsDemo:I", "AndroidRuntime:E").decode(errors="replace")
def tree():
    path = "/sdcard/crossmath-p3-qa.xml"
    shell("rm", "-f", path)
    output = adb("shell", "uiautomator", "dump", "--compressed", path, timeout=24).decode(errors="replace")
    if "dumped to" not in output:
        raise ET.ParseError("No fresh UI hierarchy")
    return ET.fromstring(adb("exec-out", "cat", "/sdcard/crossmath-p3-qa.xml"))
def label(node):
    return (node.get("text") or "") + " " + (node.get("content-desc") or "")
def dismiss_system_notice(nodes):
    notices = (
        ("android:id/immersive_cling_title", r"Viewing full screen", "android:id/ok", "immersive"),
        ("android:id/alertTitle", r"Pixel Launcher isn't responding", "android:id/aerr_close", "launcher-anr"),
    )
    for title, caption, control, kind in notices:
        if any(n.get("resource-id") == title and re.search(caption,label(n),re.I) for n in nodes):
            button = next((n for n in nodes if n.get("resource-id") == control), None)
            if button is not None:
                tap(button)
                report.setdefault("dismissedSystemNotices", []).append(kind)
                return True
    return False
def wait(rx, timeout=45, enabled=True):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            nodes = list(tree().iter("node"))
            if dismiss_system_notice(nodes):
                continue
            node = next((n for n in nodes if re.search(rx, label(n), re.I)
                         and (not enabled or n.get("enabled") == "true")), None)
            if node is not None:
                return node
        except (ET.ParseError, subprocess.SubprocessError):
            pass
        time.sleep(.5)
    raise TimeoutError(rx)
def tap(node):
    x, y, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
    if right <= x or bottom <= y:
        raise AssertionError("Empty UI bounds")
    shell("input", "tap", str((x + right)//2), str((y + bottom)//2))
def focused_window():
    return next((line.strip() for line in shell("dumpsys", "window").splitlines() if "mCurrentFocus=" in line), "")
def click(rx, timeout=45):
    node = wait(rx, timeout)
    if package+"/com.danilah.crossmath.MainActivity" not in focused_window():
        raise AssertionError("Game UI no longer owns input")
    tap(node)
def screenshot(name):
    (out / (name + ".png")).write_bytes(adb("exec-out", "screencap", "-p"))
def observation(marker, timeout=18):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        if marker in logs():
            return True
        time.sleep(1)
    return False
def dismiss(kind, limit=68):
    started = time.monotonic()
    caption = r"^\s*(Close|Skip|Закрыть|Пропустить)( ad| рекламу)?\s*$"
    back_sent = False
    snapshots = set()
    while time.monotonic() - started < limit:
        trace = logs()
        if "rewarded.dismissed placement="+kind in trace or kind == "interstitial" and "interstitial.dismissed" in trace:
            return True
        try:
            window = tree()
            elapsed = time.monotonic() - started
            for anchor in (12,24,40,55):
                if elapsed >= anchor and anchor not in snapshots:
                    snapshots.add(anchor)
                    screenshot(f"{kind}-sdk-{anchor}s")
                    (out/f"{kind}-sdk-{anchor}s.xml").write_bytes(ET.tostring(window,encoding="utf-8"))
            sdk_focus = package+"/com.yandex.mobile.ads.common.AdActivity" in focused_window()
            for node in window.iter("node"):
                resource = node.get("resource-id", "").lower()
                is_close = re.search("close|skip", resource) or node.get("class") in ("android.widget.ImageButton","android.widget.Button")
                if ((kind == "interstitial" or "rewarded.earned_callback placement="+kind in trace)
                    and sdk_focus and re.search(caption, label(node), re.I) and is_close and
                    node.get("package") == package and node.get("clickable") == "true" and node.get("enabled") == "true"):
                    tap(node)
                    break
        except (ET.ParseError, subprocess.SubprocessError):
            pass
        if not back_sent and time.monotonic() - started > 49:
            shell("input", "keyevent", "4")
            back_sent = True
        time.sleep(1)
    return False
def video(kind, control):
    visible_balance = None
    win_delta = None
    if kind=="win-bonus":
        label_before = label(wait(control,18,False))
        delta = re.search(r"\+\s*(\d+)", label_before)
        wallet = re.search(r"Ресурсы\s*·\s*(\d+)", label(wait(r"Ресурсы.*монет",12,False)))
        if delta and wallet:
            win_delta = int(delta[1])
            win_total = int(wallet[1])+win_delta
    if kind in ("store-coin","store-hint"):
        field = "Монеты" if kind == "store-coin" else "Подсказки"
        visible_balance = re.search(field+r": (\d+)", label(wait(field+r": \d+", 12, False)))
    click(control, 37)
    if not observation("rewarded.shown placement="+kind):
        checks[kind] = "NO SDK SHOWN CALLBACK"
        checkpoint()
        return False
    screenshot(kind+"-sdk")
    terminal = dismiss(kind)
    trace = logs()
    callbacks = {event: "rewarded."+event+" placement="+kind in trace for event in ("shown","impression","earned_callback","dismissed")}
    checks[kind] = callbacks
    checkpoint()
    if kind=="win-bonus" and callbacks["earned_callback"] and win_delta and scenario=="win-bonus":
        if not terminal:
            shell("am","force-stop",package)
            shell("am","start","-W","-n",package+"/com.danilah.crossmath.MainActivity")
        wait(r"Бонус получен",28,False)
        wait(rf"Ресурсы\s*·\s*{win_total}(?!\d)",15,False)
        callbacks["visibleReward"] = win_delta
        callbacks["verifiedAfterColdLaunch"] = not terminal
        screenshot("win-bonus-paid")
        checkpoint()
    if terminal and callbacks["earned_callback"] and visible_balance:
        expected = int(visible_balance[1]) + (10 if kind == "store-coin" else 1)
        wait(field+rf": {expected}(?!\d)", 15, False)
        callbacks["visibleReward"] = expected-int(visible_balance[1])
        screenshot(kind+"-paid")
        checkpoint()
    return terminal and callbacks["earned_callback"]
def read_product(path):
    return json.loads(Path(path).read_text())

def place(board, solution):
    available = list(enumerate(board["tray"]))
    for cell in (c for c in board["cells"] if "given" not in c):
        value = solution[cell["id"]]
        index = next(i for i, row in enumerate(available) if row[1] == value)
        token, value = available.pop(index)
        piece = rf"Число {value}, экземпляр {token+1}(?!\d)"
        try:
            click(piece, 5)
        except TimeoutError:
            try:
                click("Предыдущие числа", 4)
            except TimeoutError:
                pass
            for page in range(4):
                try:
                    click(piece, 4)
                    break
                except TimeoutError:
                    if page==3:
                        raise
                    click("Следующие числа", 6)
        click(rf"Строка {cell['y']+1}, столбец {cell['x']+1}\.", 24)

def campaign(target="combined"):
    route = read_product("src/content/campaign47.json")["route"]
    boards = {p["puzzleId"]:p for family in ("content_v09","content_v2") for p in read_product(f"docs/spec/product/{family}/boards.json")}
    answers = {key: row["answer"] for family in ("content_v09","content_v2")
               for key,row in read_product(f"docs/spec/product/{family}/author_solutions.json").items()}
    limit = {"continue":5,"win-bonus":6,"interstitial":6,"combined":7}[target]
    for level, board_id in enumerate(route[:limit],1):
        wait(rf"Поле {level}(?!\d)", 12)
        place(boards[board_id],answers[board_id])
        wait(rf"Поле {level} пройдено|Отлично!", 20, False)
        report["campaignWinsObserved"] = level
        checkpoint()
        if level==limit and target!="interstitial":
            if target!="continue":
                attempt("win-bonus",lambda:video("win-bonus",r"×3 монеты за видео"))
            return
        click(r"Следующее поле|Продолжить кампанию")
        if level==6:
            shown=observation("interstitial.shown",18)
            if shown:
                screenshot("interstitial-sdk")
                dismiss("interstitial")
            trace=logs()
            checks["interstitial"]={event:"interstitial."+event in trace for event in ("shown","impression","dismissed")}
            checkpoint()

def daily():
    click(r"Crossmath.*на главную|^\s*(На главную|Назад)\s*$",15)
    click(r"^\s*(День|Календарь)\s*$",24)
    click(r"^\s*Играть|Продолжить задачу",18)
    report["dailyStartedOn"] = shell("date","+%F")
    screenshot("daily-attempt")
    checkpoint()
    epoch=date.fromisoformat(read_product("docs/spec/product/content_v09/routes.json")["dailyEpoch"])
    day=date.fromisoformat(shell("date", "+%F"))
    pool=[p for path in ("docs/spec/product/content_v2/boards.json","src/content/additionalBoards.json")
          for p in read_product(path) if p["bucket"]=="daily"]
    board=pool[(day-epoch).days%len(pool)]
    answer_file=read_product("docs/spec/product/content_v2/author_solutions.json")
    if board["puzzleId"] in answer_file:
        answer=answer_file[board["puzzleId"]]["answer"]
    else:
        mapping=next(x for x in read_product("docs/acceptance/release29/content-map.json") if x["product"]==board["puzzleId"])
        answer=read_product("docs/experiments/content03/author_solutions.json")[mapping["source"]]["answer"]
    blanks=[c for c in board["cells"] if "given" not in c]
    wrong=answer.copy()
    for i, cell in enumerate(blanks):
        wrong[cell["id"]]=answer[blanks[(i+1)%len(blanks)]["id"]]
    try:
        place(board,wrong)
    except TimeoutError:
        # A third wrong equation may end input before every token is used.
        wait(r"Жизни закончились",4,False)
    targets=[c for c in blanks if wrong[c["id"]]!=answer[c["id"]]]
    for i in range(5):
        try:
            wait(r"Жизни закончились",2,False)
            break
        except TimeoutError:
            for cell in targets[:2]:
                click(rf"Строка {cell['y']+1}, столбец {cell['x']+1}\.",6)
    screenshot("daily-out-of-lives")
    if video("continue",r"Ещё одна жизнь за видео"):
        wait(r"1\s*/\s*3",12,False)
        screenshot("continue-paid")

def attempt(name, action):
    try:
        action()
    except (TimeoutError, AssertionError, subprocess.SubprocessError) as error:
        if checks[name] == "NOT RUN":
            checks[name] = {"attempted": True, "error": str(error)[:230]}

try:
    report.update(androidApi=shell("getprop", "ro.build.version.sdk"), systemBuild=shell("getprop", "ro.build.type"),
                  model=shell("getprop", "ro.product.model"),
                  webView=shell("dumpsys", "webviewupdate").splitlines()[:4])
    assert report["systemBuild"] == "user", "Release test requires a USER system image"
    assert "Success" in adb("install", "-r", str(apk), timeout=50).decode()
    adb("logcat", "-c")
    checks["installed"] = "PASS"
    checkpoint()
    shell("input", "keyevent", "KEYCODE_WAKEUP")
    shell("wm", "dismiss-keyguard")
    start=shell("am", "start", "-W", "-n", package+"/com.danilah.crossmath.MainActivity")
    report["launch"]=start[:600]
    if "Error" in start:
        raise AssertionError(start)
    screenshot("after-launch")
    wait(r"Ресурсы.*монет|Реклама и данные|Число 5", 70, False)
    screenshot("first-field")
    click(r"Ресурсы\s*[·].*монет")
    wait(r"10 монет за видео", 25, False)
    screenshot("privacy-before")
    click(r"^\s*Реклама и данные\s*$")
    click(r"13 лет и старше")
    click(r"Не согласен")
    click(r"Сохранить выбор")
    wait(r"Выбор сохранён")
    click(r"^\s*Закрыть\s*$")
    checks["sticky"] = {"impression":observation("banner.impression", 35), "loaded":"banner.loaded" in logs()}
    screenshot("sticky")
    checkpoint()
    click(r"Ресурсы\s*[·].*монет")
    checks["inline"] = {"impression":observation("store-inline.impression", 35), "loaded":"store-inline.loaded" in logs(), "measured":"store-inline.view_visible" in logs()}
    screenshot("inline")
    checkpoint()
    if scenario=="inline":
        sys.exit(0)
    if scenario in ("store-coin","store-hint"):
        control = r"10 монет за видео" if scenario=="store-coin" else r"1 подсказка за видео"
        attempt(scenario,lambda:video(scenario,control))
        sys.exit(0)
    if scenario in ("continue","win-bonus","interstitial"):
        click(r"^\s*Закрыть\s*$",15)
        try:
            campaign(scenario)
        except (TimeoutError, AssertionError, subprocess.SubprocessError):
            if (scenario!="continue" or report.get("campaignWinsObserved")!=4 or
                package+"/com.danilah.crossmath.MainActivity" in focused_window()):
                raise
            shell("am","start","-W","-n",package+"/com.danilah.crossmath.MainActivity")
            wait(r"Поле 5 пройдено",25,False)
            report["campaignWinsObserved"] = 5
            report["recoveredCommittedResult"] = True
            screenshot("campaign-cold-resume")
            checkpoint()
        if scenario=="continue":
            attempt("continue",daily)
        sys.exit(0)
    if scenario=="hint":
        click(r"^\s*Закрыть\s*$",15)
        click(r"^\s*Помощь\s*$")
        attempt("hint",lambda:video("hint",r"Кредит подсказки за видео"))
        sys.exit(0)
    attempt("store-coin", lambda: video("store-coin",r"10 монет за видео"))
    attempt("store-hint", lambda: video("store-hint",r"1 подсказка за видео"))
    click(r"^\s*Закрыть\s*$", 15)
    click(r"^\s*Помощь\s*$")
    attempt("hint", lambda: video("hint",r"Кредит подсказки за видео"))
    click(r"^\s*(Закрыть|К полю)\s*$", 12)
    attempt("interstitial",campaign)
    attempt("continue",daily)
except (TimeoutError, AssertionError, subprocess.SubprocessError) as error:
    report["interruption"] = str(error)[:300]
    try:
        screenshot("interruption")
        (out/"window.xml").write_bytes(ET.tostring(tree(),encoding="utf-8"))
    except (ET.ParseError,FileNotFoundError,subprocess.SubprocessError):
        pass
    try:
        report["focused"]=[line.strip() for line in shell("dumpsys","window").splitlines() if "mCurrentFocus" in line or "mFocusedApp" in line]
        (out/"startup-logcat.txt").write_bytes(adb("logcat","-d","-s","ActivityTaskManager:I","AndroidRuntime:E","chromium:E","Capacitor/Console:E","CrossmathAdsDemo:I"))
    except subprocess.SubprocessError:
        pass
finally:
    try:
        (out/"logcat.txt").write_text(logs())
    except subprocess.SubprocessError:
        pass
    checkpoint()
    print(json.dumps(report,ensure_ascii=False))
