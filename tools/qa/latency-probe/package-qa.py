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
for name, web in [('before',root/'before-web'),('after',root/'crossmath-game/dist')]:
    if name=='after':
        run(sdk/'apksigner','sign','--ks',key,'--ks-key-alias','androiddebugkey','--ks-pass','pass:android',
            '--key-pass','pass:android','--v4-signing-enabled','false','--out',qa/'after.apk',qa/'current-ci.apk')
        run('python3',root/'crossmath-game/tools/p4-apk-parity.py',qa/'current-ci.apk',qa/'after.apk')
        continue
    unsigned=qa/'unsigned.tmp.apk'
    with zipfile.ZipFile(qa/'rc59.apk') as base, zipfile.ZipFile(unsigned,'w') as patched:
        for entry in base.infolist():
            if entry.filename.startswith('META-INF/'): continue
            if entry.filename.startswith('assets/public/') and entry.filename not in ('assets/public/cordova.js','assets/public/cordova_plugins.js'): continue
            patched.writestr(entry,base.read(entry.filename))
        for path in sorted(web.rglob('*')):
            if path.is_file():
                patched.write(path,'assets/public/'+path.relative_to(web).as_posix(),zipfile.ZIP_DEFLATED)
    sign(unsigned,qa/(name+'.apk'))
    unsigned.unlink()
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
