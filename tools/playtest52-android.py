"""Exercise the actual Yandex demo APK on a disposable Android USER profile."""
import hashlib
import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image, ImageStat

apk, out = map(Path, sys.argv[1:3])
scenario = sys.argv[3] if len(sys.argv)>3 else "candidate"
baseline = scenario=="baseline"
out.mkdir(parents=True, exist_ok=True)
package="com.danilah.crossmath.releasecheck"
activity=package+"/com.danilah.crossmath.MainActivity"
tag="CrossmathBannerCheck"
report={"sha256":hashlib.sha256(apk.read_bytes()).hexdigest(),"baseline":baseline,"scenes":{}}
sdk_tags=["CrossmathAdsDemo:I","CrossmathBannerQA:I",tag+":I","AndroidRuntime:E"]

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
    x,y,r,b=bounds(node)
    assert r>x and b>y
    shell("input","tap",str((x+r)//2),str((y+b)//2))

def hierarchy():
    path="/sdcard/crossmath-52.xml"
    shell("rm","-f",path)
    shell("uiautomator","dump","--compressed",path,timeout=20)
    return list(ET.fromstring(adb("exec-out","cat",path)).iter("node"))

def label(node):
    return (node.get("text","")+" "+node.get("content-desc","")).strip()

def system_intro(nodes):
    if any(n.get("resource-id")=="android:id/immersive_cling_title" for n in nodes):
        tap(next(n for n in nodes if n.get("resource-id")=="android:id/ok"))
        return True
    if any("Pixel Launcher isn't responding" in label(n) for n in nodes):
        tap(next(n for n in nodes if n.get("resource-id")=="android:id/aerr_close"))
        return True
    return False

def wait(pattern,timeout=27):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        try:
            nodes=hierarchy()
            if system_intro(nodes):
                continue
            for node in nodes:
                if (node.get("package")==package and node.get("enabled")=="true" and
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

def observe(pattern,timeout=25):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        if re.search(pattern,logs()):
            return True
        time.sleep(.4)
    return False

def capture(scene,expected):
    mark(scene+"_CAPTURE_START")
    time.sleep(.18)
    path=snapshot(scene)
    time.sleep(.18)
    mark(scene+"_CAPTURE_END")
    report["scenes"][scene]={"expected":expected,"image":path.name}
    checkpoint()

def setup():
    click("Ресурсы.*монет")
    click("^Реклама и данные$")
    click("13 лет и старше")
    click("^Не согласен$")
    click("Сохранить выбор")
    wait("Выбор сохранён")
    click("^Закрыть$")
    assert observe(r"\bbanner.loaded\b",40),"SDK banner load not observed"

def open_help():
    click("^Помощь$")
    wait("^К полю$")

def return_from_help():
    click("^К полю$")
    wait("^Помощь$")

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
    click("^Назад$");wait("Новая игра")
    mark("NORMAL_START")
    click("^Лига.*Недельная таблица");wait("Решайте поля")
    capture("league",True)
    click("^Назад$");wait("Новая игра")
    click("Мастерская");wait("На верстаке")
    capture("workshop",True)
    click("^Назад$");wait("Новая игра")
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

def sdk_close(kind):
    until=time.monotonic()+70
    back_at=0
    observations=[]
    close=r"^(close|dismiss|skip|закрыть|пропустить)( рекламу| видео| ad| video)?[.!]?$"
    terminal_pattern=r"(rewarded\.dismissed placement="+kind+r"|interstitial\.dismissed)"
    while time.monotonic()<until:
        trace=logs()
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
            nodes=hierarchy()
            if system_intro(nodes):
                continue
            earned=kind=="interstitial" or "rewarded.earned_callback placement="+kind in trace
            if earned:
                buttons=[n for n in nodes if n.get("package")==package and n.get("clickable")=="true" and
                         n.get("enabled")=="true" and re.fullmatch(close,label(n),re.I)]
                if len(buttons)==1:
                    tap(buttons[0])
                elif time.monotonic()+32>until and time.monotonic()-back_at>9:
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
    click("^Назад$");wait("Новая игра")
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

try:
    report.update(api=shell("getprop","ro.build.version.sdk"),build=shell("getprop","ro.build.type"),
                  webview=shell("dumpsys","webviewupdate").splitlines()[1])
    assert report["build"]=="user"
    assert "Success" in adb("install",str(apk),timeout=60).decode()
    shell("input","keyevent","KEYCODE_WAKEUP")
    shell("wm","dismiss-keyguard")
    adb("logcat","-c")
    log_file=(out/"stream.log").open("wb")
    logger=subprocess.Popen(["adb","logcat","-v","monotonic","-s",*sdk_tags],stdout=log_file)
    shell("am","start","-W","-n",activity,"--ez","crossmath_banner_qa","true",timeout=30)
    wait("Число 5|Ресурсы.*монет",60)
    capture("privacy-unset",False)
    setup()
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
    click("^Назад$");wait("Новая игра|Продолжить");capture("home",not baseline)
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
        click("Кредит подсказки за видео")
        if observe("rewarded.shown placement=hint",25):
            capture("rewarded-demo",False)
            closed=sdk_close("hint")
            report["rewarded"]={"shown":True,"dismissed":closed,"earned":observe("rewarded.earned_callback placement=hint",2)}
            if closed:
                if not game_foreground():
                    shell("am","start","-W","-n",activity,timeout=30)
                return_from_help();capture("rewarded-return",True)
        checkpoint()
except (AssertionError,TimeoutError,subprocess.SubprocessError) as failure:
    report["interruption"]=str(failure)[:240]
    try:
        snapshot("interruption")
    except subprocess.SubprocessError:
        pass
finally:
    if "logger" in locals():
        logger.terminate()
        logger.wait(timeout=10)
        log_file.close()
    current=logs()
    (out/"logcat.txt").write_text(current)
    if not baseline:
        trace=(out/"stream.log").read_text() if (out/"stream.log").is_file() else current
        report["continuity"]=compare_draws(trace)
    checkpoint()
    print(json.dumps(report,ensure_ascii=False,indent=2))
