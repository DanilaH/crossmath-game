from pathlib import Path
import json
import statistics
import struct
import subprocess

directory=Path(__file__).resolve().parent/'recordings'
KEY=b'#VV1NSC0PET1ME2#'
FIELD_KEYS=['pick1','release1','pick2','release2','next']
def capture(clip,dpr,x,y):
    data=clip.read_bytes()
    start=data.index(KEY)+len(KEY)
    version,_,count=struct.unpack_from('<IQI',data,start)
    assert version==2
    timestamps=struct.unpack_from(f'<{count}Q',data,start+16)
    width=round(60*dpr)
    crop=f'crop={width}:4:{round(x+12*dpr)}:{round(y+12*dpr)}:exact=1'
    frames=subprocess.check_output(['ffmpeg','-loglevel','error','-i',str(clip),'-vf',crop,'-vsync','0','-pix_fmt','rgb24','-f','rawvideo','-'])
    stride=width*4*3
    assert len(frames)==stride*count,(len(frames),stride*count)
    colors=[(255,0,255),(0,255,255),(255,255,0),(0,255,0),(255,0,0)]
    seen={}
    for i in range(count):
        for j,color in enumerate(colors):
            offset=i*stride+3*(width+min(width-1,int((6+12*j)*dpr)))
            if j not in seen and all(abs(f-c)<60 for f,c in zip(frames[offset:offset+3], color)):
                seen[j]=[timestamps[i],i]
    return seen,timestamps

allrows=[]
proofs={}
for clip in sorted(directory.glob('*.mp4')):
    sample=clip.with_suffix('.json')
    if not sample.exists():
        continue
    result=json.loads(sample.read_text())
    view=result['viewport']
    variant,case,rep=clip.stem.split('-')
    assert view['level']=={'level12':'Поле 12','dense':'Поле 207'}[case],view
    durable={k:v for k,v in result['durable'].items() if k!='commandIds'}
    prior=proofs.setdefault(case,durable)
    assert prior==durable,(clip.stem,prior,durable)
    seen,timestamps=capture(clip,view['dpr'],view['screenX'],view['screenY'])
    touches=result['touches']
    native=[touches[0]['downNs'],touches[1]['upNs'],touches[2]['downNs'],touches[3]['upNs'],touches[3]['upNs']]
    assert len(seen)==5,(clip.stem,seen)
    assert timestamps[0]<native[0],(clip.stem,timestamps[0],native[0])
    observed={k:round((seen[i][0]-native[i])/1e6,2) for i,k in enumerate(FIELD_KEYS) if i in seen}
    assert all(v>=0 for v in observed.values()),observed
    print(clip.stem,observed, 'total frames',len(timestamps), flush=True)
    allrows.append({'sample':clip.stem,'observedMs':observed,'frameIndex':seen,'totalFrames':len(timestamps)})
(directory/'frame-results.json').write_text(json.dumps(allrows,indent=2))
for case in ['level12','dense']:
    print(case,'durable match', {k:proofs[case][k] for k in ['coins','xp','campaignCursor','boardRevision','receipt_coins']},flush=True)
    for variant in ['before','after']:
        rows=[row['observedMs'] for row in allrows if row['sample'].startswith(f'{variant}-{case}-')]
        if rows:
            print(case,variant,{k:round(statistics.median(vals),1) for k in FIELD_KEYS if (vals:=[r[k] for r in rows if k in r])})
