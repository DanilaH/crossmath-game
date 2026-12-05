import pathlib, zipfile, subprocess
qa=pathlib.Path(__file__).resolve().parent
root=qa.parent
sdk=qa/'android-16'
def run(*args):
    subprocess.run([str(i) for i in args],check=True)
key=qa/'latency-test.keystore'
if not key.exists():
    run('keytool','-genkeypair','-alias','androiddebugkey','-keystore',key,'-storepass','android',
        '-keypass','android','-keyalg','RSA','-keysize','2048','-validity','1','-dname','CN=Crossmath latency test')
def sign(src,dest):
    aligned=qa/'align.tmp.apk'
    run(sdk/'zipalign','-f','-p','4',src,aligned)
    run(sdk/'apksigner','sign','--ks',key,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android',
        '--key-pass','pass:android','--v4-signing-enabled','false','--out',dest,aligned)
    aligned.unlink()
for name,source in [('before','previous-ci.apk'),('after','current-ci.apk')]:
    native=qa/source
    signed=qa/(name+'.apk')
    run(sdk/'apksigner','sign','--ks',key,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android',
        '--key-pass','pass:android','--v4-signing-enabled','false','--out',signed,native)
    run('python3',root/'crossmath-game/tools/p4-apk-parity.py',native,signed)
jar=qa/'android-36/android.jar'
run('java','com.sun.tools.javac.Main','-source','8','-target','8','-classpath',jar,'-d',qa/'fixture-classes',qa/'SaveFixtureInstrumentation.java')
run(sdk/'d8','--lib',jar,'--min-api','23','--output',qa/'fixture-dex',
    *sorted((qa/'fixture-classes/com/danilah/crossmath/qa').glob('SaveFixtureInstrumentation*.class')))
fixture=qa/'fixture-unsigned.apk'
run(sdk/'aapt2','link','-I',jar,'--manifest',qa/'fixture-manifest.xml','--min-sdk-version','23',
    '--target-sdk-version','35','-A',qa/'fixture-assets','-o',fixture)
with zipfile.ZipFile(fixture,'a') as apk:
    apk.write(qa/'fixture-dex/classes.dex','classes.dex')
sign(fixture,qa/'fixture.apk')
