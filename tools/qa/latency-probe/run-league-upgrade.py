import json
from pathlib import Path
import subprocess
import runpy

helpers = runpy.run_path(str(Path(__file__).with_name('android-run.py')))
adb, shell = helpers['adb'], helpers['shell']
invoke, record, extract = helpers['invoke'], helpers['record'], helpers['extract']
qa, traces, app = helpers['qa'], helpers['traces'], helpers['app']
assert shell('getprop', 'sys.boot_completed') == '1'
shell('input', 'keyevent', 'KEYCODE_WAKEUP')
shell('wm', 'dismiss-keyguard')
shell('settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed')
shell('svc', 'wifi', 'disable')
shell('svc', 'data', 'disable')
shell('wm', 'size', '480x960')
shell('wm', 'density', '200')
assert 'Success' in adb('install', qa/'fixture.apk')
assert 'Success' in adb('install', qa/'before.apk')
prior = record('before', 'joint', 0)['durable']
assert prior['league_policy'] == 'league-lab-3' and prior['league_contributions']
assert prior['race_scores'][0] == 30 and prior['race_prize'] == 50
assert 'versionCode=66' in shell('dumpsys', 'package', app)
assert 'Success' in adb('install', '-r', qa/'after.apk')
assert 'versionCode=67' in shell('dumpsys', 'package', app)
restored = extract(adb(*invoke('restart')[1:], timeout=90))['durable']
assert restored == prior, (prior, restored)
shell('am', 'force-stop', app)
second = extract(adb(*invoke('restart')[1:], timeout=90))['durable']
assert second == prior
report = {'status':'PASS', 'androidApi':shell('getprop', 'ro.build.version.sdk'), 'build':shell('getprop', 'ro.build.type'),
 'from':66, 'to':67, 'before':prior, 'after':restored, 'restart':second}
(traces/'league-upgrade.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False,indent=2))
with (traces/'league-upgrade.png').open('wb') as screenshot:
 subprocess.run(['adb','exec-out','screencap','-p'],stdout=screenshot,check=True)
