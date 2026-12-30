#!/usr/bin/env python3
"""One-shot QA-only Crossmath control; never print secrets, payloads, identifiers or raw logs."""
import hashlib, json, os, pathlib, re, struct, subprocess, sys, time, xml.etree.ElementTree as ET, zipfile

ROOT=pathlib.Path.cwd()
SOURCE="973089647b02fbdfd147627cc6e6cb709cdc2e13"
PACKAGE="com.danilah.crossmath.playtest"
ACTIVITY=PACKAGE+"/com.danilah.crossmath.MainActivity"
OUT=ROOT/".test-output/cross-analytics-control"
APK=ROOT/"native/android/app/build/outputs/apk/debug/app-debug.apk"
GRADLE=ROOT/"native/android/app/build.gradle"
ADS=ROOT/"native/android/app/src/debug/java/com/danilah/crossmath/ads/AdProviderFactory.java"
STUB=ROOT/"native/android/app/src/debug/java/com/danilah/crossmath/ads/AppMetricaMapping.java"
REAL=ROOT/"native/android/app/src/yandex/java/com/danilah/crossmath/ads/AppMetricaMapping.java"
REVIEW=ROOT/"native/android/app/src/reviewOff/java/com/danilah/crossmath/ReviewSdkFactory.java"
BANNED_ENV=("ANDROID_RELEASE_KEYSTORE","ANDROID_RELEASE_KEYSTORE_BASE64","ANDROID_RELEASE_STORE_PASSWORD","ANDROID_RELEASE_KEY_ALIAS","ANDROID_RELEASE_KEY_PASSWORD","ANDROID_PREVIEW_KEYSTORE","YANDEX_BANNER_AD_UNIT_ID","YANDEX_INTERSTITIAL_AD_UNIT_ID","YANDEX_REWARDED_AD_UNIT_ID","CROSSMATH_YANDEX_BANNER_ID","CROSSMATH_YANDEX_INTERSTITIAL_ID","CROSSMATH_YANDEX_REWARDED_ID","APPMETRICA_API_KEY","CROSSMATH_APPMETRICA_KEY","CROSSMATH_TEST_APPMETRICA_KEY")
TAG="CrossmathCloudQA"
EVENTS={"ACCEPTED_FIRST_PLAYABLE_OPEN":"first_playable_open","ACCEPTED_PUZZLE_STARTED_BY_PLAYER":"puzzle_started_by_player","ACCEPTED_PUZZLE_FIRST_ACTION":"puzzle_first_action"}
MARKERS=set(EVENTS)|{"PREF_FRESH_ALLOWED","SDK_ACTIVATED","FLUSH_REQUESTED","FLUSH_FAILED"}
QA_CONTROL="crossmath_cloud_control_"+os.environ.get("GITHUB_RUN_ID","")

class Gate(RuntimeError):
    pass

def need(ok,reason):
    if not ok:
        raise Gate(reason)

def run(*a,timeout=30,allow_fail=False):
    p=subprocess.run(a,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
    if p.returncode and not allow_fail:
        raise Gate("SUBPROCESS_FAILED")
    return p.stdout

def check_env(expect_key=False):
    need(re.fullmatch(r"crossmath_cloud_control_[1-9][0-9]{4,20}",QA_CONTROL) is not None,"RUN_MARKER_INVALID")
    need(all(not os.environ.get(k) for k in BANNED_ENV),"FORBIDDEN_SERVICE_INPUT")
    need(os.environ.get("CROSSMATH_INTERNAL_ANALYTICS_TEST")=="0","UNEXPECTED_RC_TEST")
    need(os.environ.get("CROSSMATH_RUSTORE_REVIEW_QA")=="0","REVIEW_QA_FORBIDDEN")
    key=os.environ.get("CROSSMATH_QA_APPMETRICA_KEY","")
    if expect_key:
        need(os.environ.get("CROSSMATH_QA_CLOUD_ANALYTICS")=="1","QA_BUILD_FLAG_MISSING")
        need(re.fullmatch(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}",key) is not None,"ANALYTICS_KEY_ABSENT_OR_INVALID")
    else:
        need(not key and os.environ.get("CROSSMATH_QA_CLOUD_ANALYTICS")=="0","KEY_OUTSIDE_BUILD")
    return key

def blob(p):
    b=p.read_bytes()
    return hashlib.sha1(("blob "+str(len(b))+"\0").encode()+b).hexdigest()

def replace_exact(s,before,after):
    need(s.count(before)==1,"OVERLAY_SOURCE_DRIFT")
    return s.replace(before,after,1)

def prepare():
    check_env()
    need(run("git","rev-parse","HEAD").decode().strip()==SOURCE,"SOURCE_MISMATCH")
    for p,sha in [(GRADLE,"eaf2f276300e600ec5f0a755e6b86b96f3ffa9f8"),(ADS,"f0919f78ac579c587b26cfecd34987509e14d095"),(STUB,"d1dbddafe21088c5d073a389c8d1c6e552274231"),(REAL,"0dab5cecb886d6d7b17890c6c413afff64c5dee1"),(REVIEW,"08656fca6a327c06a235f64a137fd9319968b3f1")]:
        need(blob(p)==sha,"OVERLAY_SOURCE_BLOB_MISMATCH")
    s=GRADLE.read_text()
    s=replace_exact(s,"def analyticsTest=",'''def qaCloudAnalytics=System.getenv('CROSSMATH_QA_CLOUD_ANALYTICS')=='1'
def qaCloudKey=qaCloudAnalytics?System.getenv('CROSSMATH_QA_APPMETRICA_KEY'):''
if(qaCloudAnalytics && !(qaCloudKey ==~ /[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}/))throw new GradleException('QA analytics key absent or invalid')
def analyticsTest=''')
    s=replace_exact(s,"  debug { manifestPlaceholders=[hostAppLabel:'@string/app_preview_name'];applicationIdSuffix '.playtest';if(System.getenv('ANDROID_PREVIEW_KEYSTORE'))signingConfig signingConfigs.preview }",'''  debug { manifestPlaceholders=[hostAppLabel:'@string/app_preview_name'];applicationIdSuffix '.playtest';if(System.getenv('ANDROID_PREVIEW_KEYSTORE'))signingConfig signingConfigs.preview
   if(qaCloudAnalytics) {
    buildConfigField 'boolean','STORE_RELEASE','true'
    buildConfigField 'String','ANALYTICS_CHANNEL','"production"'
    buildConfigField 'String','INTERNAL_ANALYTICS_KEY',quote(qaCloudKey)
   }
  }''')
    s=replace_exact(s,"dependencies {\n releaseImplementation",'''dependencies {
 if(qaCloudAnalytics)debugImplementation 'io.appmetrica.analytics:analytics:8.6.0'
 releaseImplementation''')
    s=replace_exact(s,"if(reviewQa)configurations.configureEach",'''if(qaCloudAnalytics)configurations.configureEach {
 if(name.startsWith('debug'))resolutionStrategy.deactivateDependencyLocking()
}
if(reviewQa)configurations.configureEach''')
    s+=r'''
// Temporary QA-only proof; never use this configuration for a release task.
tasks.register('verifyQaCloudAnalyticsDependencies') {
 doLast {
  if(!qaCloudAnalytics)throw new GradleException('One-shot analytics QA flag absent')
  def graph=configurations.getByName('debugRuntimeClasspath').incoming.resolutionResult.allComponents.collect{it.moduleVersion}.findAll{it!=null}.collect{it.toString()}
  if(!graph.contains('io.appmetrica.analytics:analytics:8.6.0'))throw new GradleException('Exact production analytics SDK missing')
  if(graph.any{it.startsWith('com.yandex.android:mobileads:')||it.startsWith('com.yandex.ads:')||it.startsWith('com.yandex.ads.')||(it.startsWith('com.google.android.gms:play-services-ads')&&!it.startsWith('com.google.android.gms:play-services-ads-identifier:'))||it.startsWith('com.google.ads.mediation:')||it.startsWith('com.applovin:')||it.startsWith('com.android.billingclient:')||it.startsWith('ru.rustore.sdk:review:')})throw new GradleException('Forbidden ad, billing or review dependency')
  def report=rootProject.file('../../.test-output/cross-analytics-control'); report.mkdirs()
  new File(report,'debug-dependencies-pass.txt').text='APP_METRICA_8_6_ONLY\n'
 }
}
'''
    GRADLE.write_text(s)
    # Keep exact production consent/activation source, add only categorical QA records,
    # an allowlist for 3 naturally generated events, and one real buffer flush.
    j=REAL.read_text()
    j=replace_exact(j,"        return allowed;\n    }\n\n    public static synchronized boolean setConsent",'''        if(allowed)android.util.Log.i("CrossmathCloudQA","PREF_FRESH_ALLOWED");
        return allowed;
    }

    public static synchronized boolean setConsent''')
    j=replace_exact(j,"            activated = true;\n        } else",'''            activated = true;
            android.util.Log.i("CrossmathCloudQA","SDK_ACTIVATED");
        } else''')
    j=replace_exact(j,'''        return (name, fields) -> {
            AppMetrica.reportEvent(name, fields);
            return true;
        };''','''        return AppMetricaMapping::qaSend;''')
    j=replace_exact(j,"    private static SharedPreferences settings(Context context)",'''    // Only this ephemeral debug copy receives the QA filter and one-shot flush.
    private static final java.util.Set<String> qaAccepted=new java.util.HashSet<>();
    private static boolean qaFlushScheduled;
    private static synchronized boolean qaSend(String name, java.util.Map<String,Object> fields) {
        final String marker;
        switch(name) {
            case "first_playable_open": marker="ACCEPTED_FIRST_PLAYABLE_OPEN"; break;
            case "puzzle_started_by_player": marker="ACCEPTED_PUZZLE_STARTED_BY_PLAYER"; break;
            case "puzzle_first_action": marker="ACCEPTED_PUZZLE_FIRST_ACTION"; break;
            default: return false;
        }
        if(qaAccepted.contains(name))return false;
        java.util.Map<String,Object> tagged=new java.util.HashMap<>(fields);
        tagged.put("qa_control","crossmath_cloud_control_20261230");
        AppMetrica.reportEvent(name,tagged);
        qaAccepted.add(name);
        android.util.Log.i("CrossmathCloudQA",marker);
        if(!qaFlushScheduled&&qaAccepted.contains("first_playable_open")&&qaAccepted.contains("puzzle_first_action")) {
            qaFlushScheduled=true;
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->{
                try {
                    AppMetrica.sendEventsBuffer();
                    android.util.Log.i("CrossmathCloudQA","FLUSH_REQUESTED");
                } catch(RuntimeException ignored) {
                    android.util.Log.i("CrossmathCloudQA","FLUSH_FAILED");
                }
            },3000);
        }
        return true;
    }

    private static SharedPreferences settings(Context context)''')
    j=replace_exact(j,'"crossmath_cloud_control_20261230"',json.dumps(QA_CONTROL))
    STUB.write_text(j)
    need(blob(ADS)=="f0919f78ac579c587b26cfecd34987509e14d095","AD_PROVIDER_CHANGED")
    need(blob(REVIEW)=="08656fca6a327c06a235f64a137fd9319968b3f1","REVIEW_PROVIDER_CHANGED")
    print("QA overlay prepared: exact production analytics mapping; debug Unconfigured ads; no key")

def preflight():
    check_env(expect_key=True)
    need("CrossmathAdProvider.Unconfigured()" in ADS.read_text(),"AD_PROVIDER_NOT_DISABLED")
    need(blob(ADS)=="f0919f78ac579c587b26cfecd34987509e14d095","AD_PROVIDER_CHANGED")
    need(blob(REVIEW)=="08656fca6a327c06a235f64a137fd9319968b3f1" and "return null;" in REVIEW.read_text(),"REVIEW_PROVIDER_NOT_DISABLED")
    stamp=json.loads((ROOT/"native/android/app/src/main/assets/public/native-build.json").read_text())
    need(stamp.get("channel")=="release" and stamp.get("storeRelease") is True and stamp.get("releaseCandidate") is False and stamp.get("demoCommerce") is False,"WRONG_WEB_PROFILE")
    print("Store-profile web; only authorized analytics secret present in build environment")

def save(name,obj):
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/name).write_text(json.dumps(obj,indent=2,ensure_ascii=False)+"\n")

# Inspect actual DEX class definitions, not mere type references from AppMetrica's
# optional attribution compatibility code. Never emit descriptors or DEX bytes.
def dex_definitions(data):
    need(data.startswith(b"dex\n") and len(data)>=112,"BAD_DEX")
    def u32(off):
        need(0<=off<=len(data)-4,"BAD_DEX_INDEX")
        return struct.unpack_from("<I",data,off)[0]
    need(u32(40)==0x12345678,"BAD_DEX_ENDIAN")
    sc,so,tc,to,cc,co=(u32(x) for x in (56,60,64,68,96,100))
    need(so+4*sc<=len(data) and to+4*tc<=len(data) and co+32*cc<=len(data),"BAD_DEX_TABLE")
    classes=set()
    for i in range(cc):
        ci=u32(co+32*i)
        need(ci<tc,"BAD_DEX_TYPE")
        si=u32(to+4*ci)
        need(si<sc,"BAD_DEX_STRING")
        pos=u32(so+4*si)
        # Skip the UTF-16 length ULEB128.
        for n in range(5):
            need(pos<len(data),"BAD_DEX_DESCRIPTOR")
            value=data[pos]; pos+=1
            if value<128:break
        else:raise Gate("BAD_DEX_DESCRIPTOR")
        end=data.find(b"\0",pos)
        need(pos<end and end-pos<=16384,"BAD_DEX_DESCRIPTOR")
        classes.add(data[pos:end])
    return classes

def no_service_definitions(classes):
    forbidden=(b"Lcom/yandex/mobile/ads/",b"Lcom/yandex/ads/",b"Lcom/google/ads/mediation/",b"Lcom/applovin/",b"Lcom/android/billingclient/",b"Lcom/google/android/play/core/review/",b"Lru/rustore/sdk/review/")
    return not any(c.startswith(forbidden) or (c.startswith(b"Lcom/google/android/gms/ads/") and not c.startswith(b"Lcom/google/android/gms/ads/identifier/")) for c in classes)

def verify():
    key=check_env(expect_key=True)
    need((OUT/"debug-dependencies-pass.txt").read_text().strip()=="APP_METRICA_8_6_ONLY","DEPENDENCY_GATE_MISSING")
    cfg=(ROOT/"native/android/app/build/generated/source/buildConfig/debug/com/danilah/crossmath/BuildConfig.java").read_text()
    need(re.search(r'boolean STORE_RELEASE\s*=\s*true;',cfg) is not None,"WRONG_PRIVACY_MODE")
    need(re.search(r'String ANALYTICS_CHANNEL\s*=\s*"production";',cfg) is not None,"WRONG_ANALYTICS_MODE")
    need(re.search(r'String INTERNAL_ANALYTICS_KEY\s*=\s*'+re.escape(json.dumps(key))+r';',cfg) is not None,"KEY_MAPPING_MISMATCH")
    need("YANDEX_BANNER_ID" not in cfg and "YANDEX_INTERSTITIAL_ID" not in cfg and "YANDEX_REWARDED_ID" not in cfg,"AD_CONFIG_PRESENT")
    aapt=str(pathlib.Path(os.environ["ANDROID_HOME"])/"build-tools/36.0.0/aapt")
    apksigner=str(pathlib.Path(os.environ["ANDROID_HOME"])/"build-tools/36.0.0/apksigner")
    meta=run(aapt,"dump","badging",str(APK)).decode()
    need(re.search(r"package: name='com\.danilah\.crossmath\.playtest' versionCode='79' versionName='0\.5\.73'",meta) is not None,"PACKAGE_OR_VERSION_MISMATCH")
    manifest=run(aapt,"dump","xmltree",str(APK),"AndroidManifest.xml").decode()
    need(not any(x in manifest for x in ("com.yandex.mobile.ads.","com.yandex.ads.","com.google.android.gms.ads.","com.google.ads.mediation.","com.applovin.","com.android.billingclient.","com.android.vending.BILLING","com.google.android.play.core.review.","ru.rustore.sdk.review.")),"FORBIDDEN_MANIFEST_COMPONENT")
    cert=run(apksigner,"verify","--print-certs",str(APK)).decode()
    need("CN=Android Debug" in cert,"NOT_DISPOSABLE_DEBUG_SIGNER")
    with zipfile.ZipFile(APK) as z:
        need(z.testzip() is None,"APK_CRC_FAILURE")
        dexes=[z.read(n) for n in z.namelist() if re.fullmatch(r"classes\d*\.dex",n)]
    need(bool(dexes),"MISSING_DEX")
    defined=set().union(*(dex_definitions(d) for d in dexes))
    dex=b"".join(dexes)
    need(no_service_definitions(defined),"FORBIDDEN_SDK_CLASS_DEFINED")
    need(b"Lcom/danilah/crossmath/ads/YandexDemoProvider;" not in defined,"AD_PROVIDER_COMPILED")
    need(b"Lcom/danilah/crossmath/ads/CrossmathAdProvider$Unconfigured;" in defined and b"Lio/appmetrica/analytics/AppMetrica;" in defined,"EXPECTED_NATIVE_CLASSES_MISSING")
    need(b"CrossmathCloudQA" in dex and QA_CONTROL.encode() in dex,"QA_GUARD_MISSING")
    save("build.json",{"status":"PASS","source":SOURCE,"package":PACKAGE,"versionCode":79,"versionName":"0.5.73","apkSha256":hashlib.sha256(APK.read_bytes()).hexdigest(),"apkBytes":APK.stat().st_size,"storePrivacyPath":True,"analyticsChannel":"production","configuredFromAuthorizedExistingSecret":True,"sdk":"AppMetrica 8.6.0","noAdSdkGraph":True,"noAdActivity":True,"noForbiddenServiceClasses":True,"unconfiguredAds":True,"reviewProviderDisabled":True,"qaControl":QA_CONTROL,"disposableDebugSigner":True,"notForDistribution":True})
    print("BUILD PASS: actual AppMetrica key mapping present (no value); ad graph/activity absent; debug signer")

def adb(*a,timeout=20,allow_fail=False):
    return run("adb",*a,timeout=timeout,allow_fail=allow_fail).decode(errors="replace").strip()
def shell(*a,timeout=20,allow_fail=False):
    return adb("shell",*a,timeout=timeout,allow_fail=allow_fail)
def active_network_validated(snapshot):
    active=re.search(r"(?m)^\s*Active default network:\s*(\d+)\s*$",snapshot)
    if not active:return False
    network=active.group(1)
    entries=[line for line in snapshot.splitlines() if re.search(r"NetworkAgentInfo\{network\{"+re.escape(network)+r"\}",line)]
    return len(entries)==1 and re.search(r"\bVALIDATED\b",entries[0]) is not None and re.search(r"\bINTERNET\b",entries[0]) is not None
def require_network():
    end=time.monotonic()+20
    while time.monotonic()<end:
        if active_network_validated(shell("dumpsys","connectivity",timeout=8)):
            return
        time.sleep(1)
    raise Gate("DEFAULT_NETWORK_NOT_VALIDATED_PRELAUNCH")
def own_focus():
    return any("mCurrentFocus=" in l and (ACTIVITY in l or (PACKAGE+"/.MainActivity") in l) for l in shell("dumpsys","window").splitlines())
def hierarchy():
    path="/sdcard/crossmath-analytics-ui.xml"
    shell("rm","-f",path)
    shell("uiautomator","dump","--compressed",path,timeout=12)
    xml=run("adb","exec-out","cat",path,timeout=12)
    root=ET.fromstring(xml)
    need(root.tag=="hierarchy","WRONG_HIERARCHY")
    return list(root.iter("node"))
def label(n):
    return (n.get("text","")+" "+n.get("content-desc","")).strip()
def bounds(n):
    return tuple(map(int,re.findall(r"\d+",n.get("bounds",""))))
def valid(n,package=PACKAGE):
    b=bounds(n)
    return n.get("package")==package and n.get("enabled")=="true" and len(b)==4 and b[2]>b[0] and b[3]>b[1]
def tap(n):
    b=bounds(n)
    shell("input","tap",str((b[0]+b[2])//2),str((b[1]+b[3])//2))
def wait_node(pattern,seconds=45):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            nodes=hierarchy()
            # Exact existing system immersive education control; never grant app permissions.
            if any(n.get("resource-id")=="android:id/immersive_cling_title" and n.get("package")=="android" for n in nodes):
                intro=[n for n in nodes if n.get("resource-id")=="android:id/ok" and valid(n,"android")]
                if len(intro)==1: tap(intro[0])
                continue
            if not own_focus(): time.sleep(.5); continue
            found=[n for n in nodes if valid(n) and re.search(pattern,label(n))]
            need(len(found)<=1,"AMBIGUOUS_GAME_CONTROL")
            if found:return found[0]
        except (ET.ParseError,subprocess.TimeoutExpired):pass
        time.sleep(.5)
    raise Gate("GAME_CONTROL_OR_OWN_FOCUS_UNAVAILABLE")
def markers():
    lines=adb("logcat","-d","-v","brief","-s",TAG+":I","*:S",timeout=10).splitlines()
    # No raw line, PID, device, or event field is retained or printed.
    return [m.group(1) for l in lines if (m:=re.fullmatch(r"I/"+TAG+r"\s*\(\s*\d+\):\s+([A-Z0-9_]+)",l.strip())) and m.group(1) in MARKERS]
def wait_marks(required,seconds):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        observed=markers()
        if set(required)<=set(observed):return observed
        if "FLUSH_FAILED" in observed:raise Gate("SDK_FLUSH_FAILED")
        time.sleep(1)
    raise Gate("EXPECTED_SDK_ACCEPTANCE_NOT_OBSERVED")

def run_game():
    check_env()
    proof=json.loads((OUT/"build.json").read_text())
    need(hashlib.sha256(APK.read_bytes()).hexdigest()==proof["apkSha256"],"APK_CHANGED")
    result={"status":"INCONCLUSIVE","source":SOURCE,"apkSha256":proof["apkSha256"],"qaControl":QA_CONTROL,"launches":0,"gameplayMoves":0,"stage":"BEFORE_INSTALL","sdkAccepted":[],"sdkFlushRequested":False,"dashboardDelivery":"NOT CHECKED"}
    try:
        need(not shell("pm","path",PACKAGE,allow_fail=True).startswith("package:"),"PACKAGE_NOT_FRESH")
        need("Success" in adb("install",str(APK),timeout=90),"INSTALL_FAILED")
        result["stage"]="INSTALLED"
        require_network()
        result["networkValidatedBeforeLaunch"]=True
        adb("logcat","-c")
        result["launches"]=1
        result["stage"]="LAUNCH_ISSUED"
        save("runtime.json",result)
        shell("am","start","-W","-n",ACTIVITY,timeout=40)
        wait_node(r"^(Поле 1|Field 1)$",70)
        need(own_focus(),"OWN_FOCUS_UNAVAILABLE")
        result["stage"]="REAL_FIELD_ONE_VISIBLE"
        # No fixture seed, injected event, forced preference or rewarded action.
        wait_marks({"PREF_FRESH_ALLOWED","SDK_ACTIVATED","ACCEPTED_FIRST_PLAYABLE_OPEN"},45)
        result["stage"]="STARTUP_EVENT_ACCEPTED"
        route=json.loads((ROOT/"src/content/campaign47.json").read_text())["route"]
        puzzle_id=route[0]
        banks=[(ROOT/"docs/spec/product"/bank/"boards.json",ROOT/"docs/spec/product"/bank/"author_solutions.json") for bank in ("content_v09","content_v2")]
        banks.append((ROOT/"src/content/expansionBoards.json",ROOT/"src/content/expansionAnswers.json"))
        puzzle=None
        for board_path,answer_path in banks:
            puzzle=next((p for p in json.loads(board_path.read_text()) if p["puzzleId"]==puzzle_id),None)
            if puzzle is not None:break
        need(puzzle is not None,"FIRST_BOARD_NOT_PINNED")
        cell=next(c for c in puzzle["cells"] if "given" not in c)
        answer=json.loads(answer_path.read_text())[puzzle["puzzleId"]]["answer"][cell["id"]]
        token=puzzle["tray"].index(answer)+1
        tile=wait_node(rf"^(Число {answer}, экземпляр {token}|Number {answer}, piece {token})(?!\d)")
        need(own_focus(),"LOST_FOCUS_BEFORE_TILE")
        tap(tile)
        target=wait_node(rf"(Строка {cell['y']+1}, столбец {cell['x']+1}\. Пустая клетка|Row {cell['y']+1}, column {cell['x']+1}\. Empty cell)")
        need(own_focus(),"LOST_FOCUS_BEFORE_CELL")
        tap(target)
        result["gameplayMoves"]=1
        result["stage"]="REAL_MOVE_ISSUED"
        wait_marks({"ACCEPTED_PUZZLE_FIRST_ACTION","FLUSH_REQUESTED"},60)
        result["stage"]="SDK_FLUSH_REQUESTED"
        # Allow transport on normal network; do not relaunch or click anything else.
        time.sleep(75)
        observed=markers()
        need(all(observed.count(m)<=1 for m in (set(EVENTS)|{"SDK_ACTIVATED","FLUSH_REQUESTED"})),"EVENT_CARDINALITY_FAILURE")
        need(own_focus(),"OWN_FOCUS_LOST_AFTER_FLUSH")
        result["status"]="SDK_ACCEPTED_FLUSH_REQUESTED"
    except Gate as e:
        result["reason"]=str(e)
    except (subprocess.SubprocessError,ET.ParseError,OSError,ValueError,KeyError,StopIteration):
        result["reason"]="HARNESS_OR_ENVIRONMENT_FAILURE"
    finally:
        try: observed=markers()
        except Exception: observed=[]
        result["sdkAccepted"]=[EVENTS[m] for m in observed if m in EVENTS]
        result["sdkActivationReturned"]="SDK_ACTIVATED" in observed
        result["freshDefaultAllowed"]="PREF_FRESH_ALLOWED" in observed
        result["sdkFlushRequested"]="FLUSH_REQUESTED" in observed
        result["sdkFlushFailed"]="FLUSH_FAILED" in observed
        save("runtime.json",result)
        print(json.dumps(result,ensure_ascii=False))
    need(result["status"]=="SDK_ACCEPTED_FLUSH_REQUESTED","NO_COMPLETE_SDK_CONTROL_PROOF")

if __name__=="__main__":
    try:
        mode=sys.argv[1]
        if mode=="prepare":prepare()
        elif mode=="preflight":preflight()
        elif mode=="verify":verify()
        elif mode=="runtime":run_game()
        else:raise Gate("UNKNOWN_MODE")
    except Gate as e:
        print("CONTROL BLOCKED: "+str(e),file=sys.stderr)
        raise SystemExit(1)
    except Exception:
        print("CONTROL BLOCKED: UNEXPECTED_HARNESS_OR_ENVIRONMENT_FAILURE",file=sys.stderr)
        raise SystemExit(1)
