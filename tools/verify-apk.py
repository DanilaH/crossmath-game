"""Official Android-tool verification of the exact generated application's APK."""
import argparse,hashlib,json,os,re,subprocess,tempfile,zipfile
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('apk',type=Path);p.add_argument('--kind',choices=['release','releasecheck'],required=True);p.add_argument('--out',type=Path,required=True);p.add_argument('--stable-playtest',action='store_true');p.add_argument('--release-candidate',action='store_true');p.add_argument('--issuance-pilot',action='store_true');p.add_argument('--content-lab',action='store_true');p.add_argument('--league-lab',action='store_true');a=p.parse_args()
assert not (a.issuance_pilot or a.release_candidate) or a.kind=='releasecheck'
assert not a.league_lab or a.content_lab and a.issuance_pilot
assert not a.content_lab or a.kind=='releasecheck' and a.issuance_pilot
cfg=json.loads(Path('android-project.json').read_text());a.out.mkdir(parents=True,exist_ok=True)
sdk=Path(os.environ['ANDROID_HOME'])/'build-tools'/'36.0.0'
# dexdump prints DEX modified UTF-8 strings; only ASCII class/method metadata is parsed.
def run(tool,*args):return subprocess.check_output([str(sdk/tool),*map(str,args)],text=True,encoding='utf-8',errors='replace' if tool=='dexdump' else 'strict',stderr=subprocess.STDOUT)
sign=run('apksigner','verify','--verbose','--print-certs',a.apk);assert 'Verified using v2 scheme (APK Signature Scheme v2): true' in sign
cert=re.search(r'Signer #1 certificate SHA-256 digest: ([a-fA-F0-9:]+)',sign)[1].replace(':','').lower()
if a.kind=='release':assert cert==(cfg.get('certificateSha256') or '').lower(),'Production signer mismatch'
elif cfg.get('certificateSha256'):assert cert!=cfg['certificateSha256'].lower(),'Release-check must not use the production signer'
if a.stable_playtest:assert a.kind=='releasecheck' and cert==cfg.get('playtestCertificateSha256'),'Stable playtest signer mismatch'
alignment=run('zipalign','-c','-P','16','4',a.apk)
badging=run('aapt','dump','badging',a.apk);manifest=run('aapt','dump','xmltree',a.apk,'AndroidManifest.xml')
package=cfg['appId']+('.releasecheck' if a.kind=='releasecheck' else '')
assert f"package: name='{package}'" in badging
assert f"versionCode='{cfg['versionCode']}'" in badging and f"versionName='{cfg['versionName']}'" in badging
assert 'application-debuggable' not in badging
if cfg['orientation']!='responsive':assert re.search(r'android:screenOrientation[^\n]*\(type 0x10\)0x'+('1' if cfg['orientation']=='portrait' else '0')+r'(?:\s|$)',manifest)
store=a.kind=='release'
full_game=store or a.release_candidate
web={};ad_sdk=None
with zipfile.ZipFile(a.apk) as z:
    if a.kind=='releasecheck':
        ad_sdk=json.loads(z.read('assets/crossmath-ad-config.json'))
        assert ad_sdk==json.loads(Path('native/android/app/src/releaseCheck/assets/crossmath-ad-config.json').read_text())
        assert ad_sdk['mode']=='demo' and ad_sdk['sdkVersion']=='8.7.0' and ad_sdk['appMetricaVersion']=='8.6.0'
        assert ad_sdk['placements']=={'banner':'demo-banner-yandex','interstitial':'demo-interstitial-yandex','rewarded':'demo-rewarded-yandex'}
        assert ad_sdk['supportsWinBonusInP3Demo'] is True
        assert ad_sdk['initialization']=='managed-on-native-plugin-load'
        assert 'com.yandex.mobile.ads.core.initializer.YandexAdsInitializeProvider' in manifest
        assert re.search(r'com.yandex.mobile.ads.AUTOMATIC_SDK_INITIALIZATION[^\n]*\n[^\n]*android:value[^\n]*0x0',manifest),'Automatic SDK initialization must be disabled'
        assert 'android.permission.ACCESS_FINE_LOCATION' not in badging and 'android.permission.ACCESS_COARSE_LOCATION' not in badging
        dex_bytes=b''.join(z.read(n) for n in z.namelist() if re.fullmatch(r'classes\d*\.dex',n))
        for ad_id in ad_sdk['placements'].values():assert ad_id.encode() in dex_bytes,'Demo ID missing from compiled provider'
        assert not any(n.endswith('.so') for n in z.namelist()),'New native SDK library requires independent ELF16K audit'
    else:
        assert 'assets/crossmath-ad-config.json' not in z.namelist(),'Demo ad manifest must stay outside the store APK'
        ids=[os.environ.get(name,'') for name in ('YANDEX_BANNER_AD_UNIT_ID','YANDEX_INTERSTITIAL_AD_UNIT_ID','YANDEX_REWARDED_AD_UNIT_ID')]
        analytics=os.environ.get('APPMETRICA_API_KEY','')
        assert len(set(ids))==3 and all(re.fullmatch(r'R-M-[0-9]+-[0-9]+',value) for value in ids),'Missing production ad verification inputs'
        assert re.fullmatch(r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}',analytics),'Missing production analytics verification input'
        dex_bytes=b''.join(z.read(n) for n in z.namelist() if re.fullmatch(r'classes\d*\.dex',n))
        assert all(value.encode() in dex_bytes for value in [*ids,analytics]),'Live service values missing from the exact APK'
        assert all(value not in dex_bytes for value in (b'demo-banner-yandex', b'demo-interstitial-yandex', b'demo-rewarded-yandex')),'Demo IDs leaked into the store APK'
        assert 'com.yandex.mobile.ads.core.initializer.YandexAdsInitializeProvider' in manifest
        assert re.search(r'com.yandex.mobile.ads.AUTOMATIC_SDK_INITIALIZATION[^\n]*\n[^\n]*android:value[^\n]*0x0',manifest),'Automatic SDK initialization must be disabled'
        assert not any(value in badging for value in ('android.permission.ACCESS_FINE_LOCATION','android.permission.ACCESS_COARSE_LOCATION','com.google.android.gms.permission.AD_ID'))
        approved=Path('native/android/app/src/main/res/drawable-nodpi/crossmath_launcher_foreground.webp').read_bytes()
        assert any(z.read(n)==approved for n in z.namelist() if n.endswith('.webp')),'Approved launcher artwork missing from optimized APK'
        assert not any(n.endswith('.so') for n in z.namelist()),'New native SDK library requires independent ELF16K audit'
        ad_sdk={'mode':'live','sdkVersion':'8.7.0','appMetricaVersion':'8.6.0','analyticsOptIn':True}
    native=json.loads(z.read('assets/capacitor.config.json'))
    assert native['appId']==cfg['appId'] and native['android']['webContentsDebuggingEnabled'] is False
    assert native['loggingBehavior']=='debug' and native['plugins']['SystemBars']['insetsHandling']=='disable'
    public={name.removeprefix('assets/public/'):name for name in z.namelist() if name.startswith('assets/public/') and not name.endswith('/')}
    stamp=json.loads(z.read(public['native-build.json']));assert stamp['channel']=='release'
    assert stamp.get('storeRelease',False)==store
    assert stamp.get('freeIssuancePolicy','legacy')==('d4-v2' if a.issuance_pilot or full_game else 'legacy'),'Wrong Free issuance policy in APK'
    assert stamp.get('releaseCandidate',False)==a.release_candidate and stamp.get('additionalBank',False)==full_game
    assert stamp.get('leagueEnabled',False)==(full_game or a.league_lab)
    assert stamp.get('leagueLab',False)==a.league_lab,'Wrong league channel'
    assert stamp.get('contentLab',False)==a.content_lab,'Wrong laboratory channel'
    assert stamp.get('winBonusCandidate',False)==full_game
    assert stamp.get('demoCommerce',False)==a.release_candidate and stamp['versionCode']==cfg['versionCode'],'Demo commerce excluded from regular APK'
    assert not set(cfg['releaseExcludedPaths'])&set(public)
    if store:
        assert 'Политика конфиденциальности'.encode() in z.read(public['index.html'])
        assert b'analytics-allowed' in z.read(public['index.html'])
    for path in Path('dist').rglob('*'):
        if not path.is_file():continue
        name=path.relative_to('dist').as_posix();data=z.read(public[name]);assert data==path.read_bytes(),name
        web[name]=hashlib.sha256(data).hexdigest()
        if name.endswith(('.js','.html')):
            for marker in cfg['releaseExcludedMarkers']:assert marker.encode() not in data,'Excluded debug/lab content'
    assert set(public)-set(web)<={'cordova.js','cordova_plugins.js'}
    output=[]
    with tempfile.TemporaryDirectory() as temp:
        for name in z.namelist():
            if re.fullmatch(r'classes\d*\.dex',name):
                file=Path(temp)/name;file.write_bytes(z.read(name));output.append(run('dexdump',file))
    blocks=re.split(r'(?=Class #\d+)','\n'.join(output));descriptor='L'+cfg['appId'].replace('.','/')+'/GameStoragePlugin;'
    plugin=[b for b in blocks if re.search(r"Class descriptor\s*:\s*'"+re.escape(descriptor)+"'",b)];assert plugin,'Storage bridge removed by R8'
    for method in ['get','set','remove','list','compareAndSet']:assert any(re.search(r"name\s*:\s*'"+method+"'",b) for b in plugin),method
    ads_descriptor='L'+cfg['appId'].replace('.','/')+'/CrossmathAdsPlugin;'
    ads_plugin=[b for b in blocks if re.search(r"Class descriptor\s*:\s*'"+re.escape(ads_descriptor)+"'",b)]
    assert ads_plugin,'Optional ads bridge removed by R8'
    for method in ['availability','pendingRewards','acknowledge','showRewarded','showInterstitial','cancelUnopened','reconcileReward','setBanner','setInlineBanner']:
        assert any(re.search(r"name\s*:\s*'"+method+"'",b) for b in ads_plugin),method
    for removed in ('adPrivacy','saveAdPrivacy'):
        assert not any(re.search(r"name\s*:\s*'"+removed+"'",b) for b in ads_plugin),removed
    haptic_descriptor='L'+cfg['appId'].replace('.','/')+'/CrossmathHapticsPlugin;'
    haptic_plugin=[b for b in blocks if re.search(r"Class descriptor\s*:\s*'"+re.escape(haptic_descriptor)+"'",b)]
    assert haptic_plugin,'Native haptic bridge removed by R8'
    for method in ['configure','pulse']:assert any(re.search(r"name\s*:\s*'"+method+"'",b) for b in haptic_plugin),method
    if ad_sdk:
        descriptor='L'+cfg['appId'].replace('.','/')+'/ads/YandexDemoProvider;'
        assert any(re.search(r"Class descriptor\s*:\s*'"+re.escape(descriptor)+"'",b) for b in blocks),'Typed SDK adapter removed'
mapping=Path('native/android/app/build/outputs/mapping')/('release' if a.kind=='release' else 'releaseCheck')/'mapping.txt';assert mapping.is_file() and mapping.stat().st_size>1000
report={'kind':a.kind,'package':package,'versionName':cfg['versionName'],'versionCode':cfg['versionCode'],'kitRef':stamp['kitRef'],'freeIssuancePolicy':stamp.get('freeIssuancePolicy','legacy'),'releaseCandidate':stamp.get('releaseCandidate',False),'additionalBank':stamp.get('additionalBank',False),'leagueEnabled':stamp.get('leagueEnabled',False),'contentLab':stamp.get('contentLab',False),'leagueLab':stamp.get('leagueLab',False),'source':os.environ.get('GITHUB_SHA','local'),'apkSha256':hashlib.sha256(a.apk.read_bytes()).hexdigest(),'bytes':a.apk.stat().st_size,'certificateSha256':cert,'productionSigner':a.kind=='release','stablePlaytestSigner':cert==cfg.get('playtestCertificateSha256'),'v2':True,'zipalign16k':True,'debuggable':False,'webViewDebuggingConfigured':False,'nativeInsetOwner':'content-root','webPayload':web,'nativeRuntime':'NOT RUN','adSdk':ad_sdk,'liveServices':'DEMO SDK INSTALLED; actual runtime NOT RUN' if ad_sdk else 'UNCONFIGURED'}
for name,text in [('signing.txt',sign),('badging.txt',badging),('manifest.txt',manifest),('alignment.txt',alignment)]: (a.out/name).write_text(text)
(a.out/'verification.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:v for k,v in report.items() if k!='webPayload'},indent=2))
