"""Compare the actual green-CI APK with its stable-signed delivery; no signing or keys here."""
import argparse, hashlib, json, re, zipfile
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('ci_apk',type=Path);p.add_argument('delivered_apk',type=Path)
p.add_argument('--ci-verification',type=Path,required=True)
p.add_argument('--stable-verification',type=Path,required=True)
p.add_argument('--out',type=Path,required=True)
a=p.parse_args()
sha=lambda data:hashlib.sha256(data).hexdigest()
ci=json.loads(a.ci_verification.read_text());stable=json.loads(a.stable_verification.read_text())
assert sha(a.ci_apk.read_bytes())==ci['apkSha256'],'Raw CI APK must match its actual verification receipt'
assert sha(a.delivered_apk.read_bytes())==stable['apkSha256'],'Delivery must match the actual official-tool receipt'
assert stable['stablePlaytestSigner'] and stable['certificateSha256']=='5f4432685e6ae74b9777454c1606828dbc1a5aee385662c296ef719ebc44ad22'
assert stable['v2'] and stable['zipalign16k'] and not stable['debuggable']
for field in ['package','versionName','versionCode','kitRef','freeIssuancePolicy','releaseCandidate','additionalBank','leagueEnabled','contentLab','leagueLab','source','adSdk','webPayload']:
    assert stable[field]==ci[field],field
assert stable['package']=='com.danilah.crossmath.releasecheck' and stable['releaseCandidate']
signature=re.compile(r'^META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC))$',re.I)
def payload(path):
    with zipfile.ZipFile(path) as z:
        names=z.namelist();assert len(names)==len(set(names)),'Duplicate ZIP entries are not a valid comparison'
        return {name:dict(bytes=len(z.read(name)),sha256=sha(z.read(name))) for name in sorted(names) if not signature.fullmatch(name)}
original=payload(a.ci_apk);delivered=payload(a.delivered_apk)
assert original==delivered,'Every non-signature ZIP entry must match, including META-INF metadata/DEX/resources/web'
manifest=sha(json.dumps(original,sort_keys=True,separators=(',',':')).encode())
dex=[name for name in original if re.fullmatch(r'classes\d*\.dex',name)]
assert dex
with zipfile.ZipFile(a.delivered_apk) as z:
    for name,digest in ci['webPayload'].items():assert sha(z.read('assets/public/'+name))==digest,name
report={'status':'PASS','scope':'Actual raw green-CI APK versus stable-signed delivery; all non-signature ZIP entry bytes identical. Only APK signing envelope is allowed to differ. Official Android verification receipts checked independently.','package':stable['package'],'versionName':stable['versionName'],'versionCode':stable['versionCode'],'ciSource':ci['source'],'ciApkSha256':ci['apkSha256'],'deliveredApkSha256':stable['apkSha256'],'deliveredBytes':a.delivered_apk.stat().st_size,'certificateSha256':stable['certificateSha256'],'v2':stable['v2'],'zipalign16k':stable['zipalign16k'],'debuggable':stable['debuggable'],'nonSignatureEntryCount':len(original),'nonSignaturePayloadManifestSha256':manifest,'dexEntryCount':len(dex),'canonicalWebEntryCount':len(ci['webPayload']),'allEntryBytesMatch':True,'runtime':'NOT RUN; APK comparison is not Android installation/SDK/phone acceptance','production':'CLOSED / NO PUBLICATION'}
a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
