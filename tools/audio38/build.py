"""Reproduce the offline sampled palette. Requires ffmpeg; no generated oscillators/noise."""
import array, hashlib, json, math, pathlib, subprocess, wave
ROOT=pathlib.Path(__file__).resolve().parents[2]
RATE=22050
sources=json.loads((ROOT/'tools/audio38/sources.json').read_text())
by_name={pathlib.Path(s['file']).name:s for s in sources}
def segment(name, ms, gain=1):
    s=by_name[name]; raw=(ROOT/s['file']).read_bytes()
    assert hashlib.sha256(raw).hexdigest()==s['originalSha256']
    pcm=subprocess.check_output(['ffmpeg','-v','error','-i',str(ROOT/s['file']),'-f','f32le','-ac','1','-ar',str(RATE),'-'])
    a=array.array('f');a.frombytes(pcm)
    peak=max(map(abs,a)); onset=next((i for i,x in enumerate(a) if abs(x)>peak*.012),0)
    n=round(ms*RATE/1000); a=list(a[onset:onset+n]);a += [0.]*(n-len(a))
    peak=max(map(abs,a)) or 1
    for i in range(n):a[i]=a[i]/peak*.62*gain*min(1,i/(RATE*.0015),(n-1-i)/(RATE*.008))
    return a,dict(source=name,startMs=round(onset/RATE*1000,4),endMs=round(onset/RATE*1000+ms,4),gain=gain)
manifest=[]
def render(key, parts, audition=False):
    clips=[]; details=[]
    for name,ms,at,gain in parts:
        a,d=segment(name,ms,gain); clips.append((round(at*RATE/1000),a));details.append(dict(d,offsetMs=at))
    mixed=[0.]*max(at+len(a) for at,a in clips)
    for at,a in clips:
        for i,x in enumerate(a):mixed[at+i]+=x
    # Composite overlap also has the same conservative peak ceiling.
    peak=max(map(abs,mixed)) or 1; scale=min(1,.62/peak)
    data=array.array('h',(round(x*scale*32767) for x in mixed))
    directory=ROOT/('docs/acceptance/playtest38/auditions' if audition else 'public/audio');path=directory/(key+'.wav')
    with wave.open(str(path),'wb') as w:w.setparams((1,2,RATE,0,'NONE','not compressed'));w.writeframes(data.tobytes())
    manifest.append(dict(key=key,path=str(path.relative_to(ROOT)),parts=details,processing='ffmpeg mono 22050Hz; relative 1.2% onset trim; peak .62; 1.5ms attack/8ms release; composite peak cap .62; PCM16',compositeScale=scale,bytes=path.stat().st_size,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),durationMs=len(mixed)/RATE*1000,peakDbFS=20*math.log10(max(map(abs,data))/32768),audition=audition))
def one(key,name,ms,gain=1,audition=False):render(key,[(name,ms,0,gain)],audition)
for i in range(3):one('wood'+str(i),'impactWood_light_00'+str(i)+'.ogg',78)
one('ui','click2.ogg',56);one('pick','impactWood_light_002.ogg',55,.6)
render('swap',[('impactWood_light_000.ogg',75,0,1),('impactWood_light_001.ogg',70,32,.85)])
render('return',[('impactWood_light_002.ogg',55,0,.55),('impactWood_light_000.ogg',78,40,.8)])
render('undo',[('impactWood_light_001.ogg',65,0,.65),('impactWood_light_002.ogg',62,65,.65)])
render('sort',[('impactWood_light_002.ogg',55,0,.55),('impactWood_light_001.ogg',55,45,.6),('impactWood_light_000.ogg',55,90,.7)])
one('start','impactWood_light_001.ogg',105,.7)
one('right','confirmation_001.ogg',180)
render('right-contact',[('impactWood_light_000.ogg',78,0,.85),('confirmation_001.ogg',180,30,.8)])
render('right-double',[('impactWood_light_000.ogg',68,0,.6),('confirmation_001.ogg',170,20,.85),('glass_001.ogg',145,60,.6)])
render('right-swap',[('impactWood_light_000.ogg',75,0,.8),('impactWood_light_001.ogg',70,32,.7),('confirmation_001.ogg',170,35,.8)])
one('wrong','bong_001.ogg',125,.7)
render('wrong-contact',[('impactWood_light_001.ogg',78,0,.6),('bong_001.ogg',125,28,.7)])
render('wrong-swap',[('impactWood_light_000.ogg',75,0,.6),('impactWood_light_001.ogg',70,32,.6),('bong_001.ogg',125,32,.7)])
one('win','confirmation_004.ogg',490)
one('coin','solitaire-coins-arrive.wav',400,.85)
one('xp','maximize_001.ogg',250,.8)
one('rank','confirmation_002.ogg',540)
one('award','confirmation_003.ogg',320,.9)
one('league','glass_001.ogg',260,.85)
for key,name,ms in [('ui-B','click_001.ogg',90),('wood-B','impactWood_medium_000.ogg',95),('right-B','glass_001.ogg',200),('win-B','confirmation_002.ogg',490)]:one(key,name,ms,audition=True)
for key,name,ms in [('ui-A','click2.ogg',56),('wood-A','impactWood_light_000.ogg',78),('right-A','confirmation_001.ogg',180),('win-A','confirmation_004.ogg',490)]:one(key,name,ms,audition=True)
total=sum(r['bytes'] for r in manifest if not r['audition']);assert total<=500*1024
(ROOT/'tools/audio38/manifest.json').write_text(json.dumps(dict(schema=1,license='CC0-1.0',runtimeBytes=total,sources=sources,clips=manifest,conservativeFourVoicePeakDbFS=20*math.log10(.62*.32*4)),indent=2)+'\n')
print('Sample pack:',total,'bytes; four voices peak upper bound',20*math.log10(.62*.32*4),'dBFS')
