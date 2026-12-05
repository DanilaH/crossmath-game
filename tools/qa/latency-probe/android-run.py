import argparse
import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import time

qa=Path(__file__).resolve().parent
traces=qa/'recordings'
traces.mkdir(exist_ok=True)
app='com.danilah.crossmath.releasecheck'
fixture='com.danilah.crossmath.qa/.SaveFixtureInstrumentation'
def adb(*args,timeout=60,check=True):
    return subprocess.run(['adb',*map(str,args)],text=True,capture_output=True,check=check,timeout=timeout).stdout.strip()
def shell(*args,**kwargs):
    return adb('shell',*args,**kwargs)
def invoke(scenario):
    return ['adb','shell','am','instrument','-w','-e','scenario',scenario,fixture]

def extract(out):
    if 'INSTRUMENTATION_CODE: -1' not in out:
        raise RuntimeError(out)
    return {key:json.loads(value) for key,value in re.findall(r'^INSTRUMENTATION_RESULT: (\w+)=(\{.*\}|\[.*\])$',out,re.M)}

def record(variant,case,n):
    stem=f'{variant}-{case}-{n}'
    basetag=traces/stem
    print(datetime.datetime.now().isoformat(),stem,flush=True)
    assert shell('pm','clear',app)=='Success'
    command=invoke(case)
    if variant=='video':command[-1:-1]=['-e','capture','true']
    out=adb(*command[1:],timeout=90)
    basetag.with_suffix('.txt').write_text(out)
    result=extract(out)
    basetag.with_suffix('.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    for event in result['probe']['down']:
        assert event[2:] == ['touch',True], event
    moves=1 if case=='joint' else 2
    assert len(result['touches'])==2*moves
    assert result['durable']['status']=='won' and len(result['durable']['placements'])==result['durable']['boardRevision']
    assert len(result['probe']['visible'])==2*moves+1
    if case=='joint':
        assert result['durable']['race_scores'][0]==30 and result['durable']['race_prize']==50
    assert result['windowSamples']['copies']>0, result['windowSamples']
    return result

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--samples',type=int,default=3)
    parser.add_argument('--variants',nargs='+',default=['before','after'])
    parser.add_argument('--cases',nargs='+',default=['level12','joint'])
    args=parser.parse_args()
    assert shell('getprop sys.boot_completed')=='1'
    boot={k:shell('getprop',k) for k in ['ro.build.version.sdk','ro.build.type','ro.hardware','ro.product.cpu.abi']}
    boot['webview']=shell('dumpsys webviewupdate')
    (traces/'device.json').write_text(json.dumps(boot,indent=2))
    print(boot,flush=True)
    shell('input','keyevent','KEYCODE_WAKEUP')
    shell('wm','dismiss-keyguard')
    shell('settings','put','secure','immersive_mode_confirmations','confirmed')
    assert shell('settings','get','secure','immersive_mode_confirmations')=='confirmed'
    shell('svc','wifi','disable')
    shell('svc','data','disable')
    shell('wm','size','480x960')
    shell('wm','density','200')
    shell('settings','put','system','accelerometer_rotation','0')
    time.sleep(1)
    print(adb('install','-r',qa/'fixture.apk'),flush=True)
    for n in range(args.samples):
        for variant in args.variants[::1 if n%2==0 else -1]:
            adb('uninstall',app,check=False)
            print(adb('install',qa/(variant+'.apk')),flush=True)
            for case in args.cases:
                baseline=record(variant,case,n)
                if n==0:
                    restored=extract(adb(*invoke('restart')[1:],timeout=90))
                    assert baseline['durable']==restored['durable'],(baseline['durable'],restored['durable'])
                    (traces/f'{variant}-{case}-restart.json').write_text(json.dumps(restored,indent=2))

    if 'joint' in args.cases and 'after' in args.variants:
        adb('uninstall',app,check=False)
        adb('install',qa/'after.apk')
        recording='/sdcard/crossmath-star-race.mp4'
        with subprocess.Popen(['adb','shell','screenrecord','--time-limit','45','--size','480x960',recording]) as video:
            try:
                time.sleep(1)
                record('video','joint',9)
                time.sleep(2)
            finally:
                shell('pkill','-2','screenrecord',check=False)
                video.wait(timeout=30)
        adb('pull',recording,traces/'android-joint-finish.mp4')
