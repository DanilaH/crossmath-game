from pathlib import Path
import json
from statistics import median

folder=Path(__file__).resolve().parent/'recordings'
keys=('pick1','release1','pick2','release2','next')
records=[]
proofs={}
for path in sorted(folder.glob('*-[012].json')):
    variant,case,rep=path.stem.split('-')
    r=json.loads(path.read_text())
    if case=='level12':assert r['viewport']['level']=='Поле 12'
    else:assert r['durable']['race_scores'][0]==30
    proof={k:v for k,v in r['durable'].items() if k!='commandIds'}
    if 'race_scores' in proof:proof['race_player_score']=proof.pop('race_scores')[0]
    assert proofs.setdefault(case,proof)==proof
    touches=r['touches']
    probe=r['probe']
    if case=='joint':
        selection=(0,1,4)
        native=[touches[0]['downNs'],touches[1]['upNs'],touches[1]['upNs']]
        events=[probe['down'][0][0],probe['up'][1][0],probe['up'][1][0]]
    else:
        selection=tuple(range(5))
        native=[touches[0]['downNs'],touches[1]['upNs'],touches[2]['downNs'],touches[3]['upNs'],touches[3]['upNs']]
        events=[probe['down'][0][0],probe['up'][1][0],probe['down'][2][0],probe['up'][3][0],probe['up'][3][0]]
    app=probe['visible']
    bounds=[r['windowSamples']['bounds'][i] for i in selection]
    selected_keys=[keys[i] for i in selection]
    visible={}
    for key, start, (lower,upper) in zip(selected_keys,native,bounds):
        if not upper:
            visible[key]=None
            continue
        assert upper>=start and lower<upper,(path.name,key,start,lower,upper)
        visible[key]=[round(max(0,lower-start)/1e6,2),round((upper-start)/1e6,2)]
    row={'sample':path.stem,'field':case,'variant':variant,'windowBoundsMs':visible,
        'domMs':{key:round(app[str(i)]-event,2) for i,key,event in zip(selection,selected_keys,events)},
        'nextStage':probe['nextStage'],'copies':r['windowSamples']['copies'],'errors':r['windowSamples']['errors']}
    records.append(row)
    print(row,flush=True)
for case in proofs:
    print(case,'durable match',{k:proofs[case][k] for k in ['coins','xp','campaignCursor','boardRevision','receipt_coins']},flush=True)
    for variant in ['before','after']:
        rows=[r for r in records if r['variant']==variant and r['field']==case]
        assert len(rows)==2,(variant,case,len(rows))
        summary={}
        for key in rows[0]['domMs']:
            bounds=[r['windowBoundsMs'][key] for r in rows if r['windowBoundsMs'][key]]
            summary[key]={'count':len(bounds),'bounds':[round(median(r[i] for r in bounds),1) for i in [0,1]] if bounds else None}
        print(case,variant,'window median bounds',summary,flush=True)
        print(case,variant,'Next opening stages',[r['nextStage'] for r in rows],flush=True)
        print(case,variant,'DOM medians',{k:round(median(r['domMs'][k] for r in rows),1) for k in rows[0]["domMs"]},flush=True)
(folder/'window-results.json').write_text(json.dumps(records,indent=2)+'\n')
