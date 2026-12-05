"""Research-only canonical route candidate. Never modifies assigned campaign plans or product files."""
from collections import Counter,defaultdict
import argparse, hashlib, json, importlib.util
from pathlib import Path
from statistics import median

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('generator',HERE/'generate.py')
g=importlib.util.module_from_spec(spec);spec.loader.exec_module(g)
OUT=g.ROOT/'.test-output/content04'
parser=argparse.ArgumentParser()
parser.add_argument('--install',action='store_true',help='write the verified Campaign and Free expansion into src/content')
args=parser.parse_args()
report=json.loads((OUT/'runtime-report.json').read_text())
assert report['status']=='PASS'
for filename,digest in [('boards.json',report['hashes']['boards']),('author_solutions.json',report['hashes']['answers'])]:
    assert hashlib.sha256((OUT/filename).read_bytes()).hexdigest()==digest, filename
new=json.loads((OUT/'boards.json').read_text());na=json.loads((OUT/'author_solutions.json').read_text())
answers={**g.ANS,**na};catalog={**g.BY_ID,**{p['puzzleId']:p for p in new}}
baseline=[catalog[id] for id in g.ROUTE];route_ids=set(g.ROUTE)
def num1(p):return answers[p['puzzleId']]['answer'].count(1)
def key(p):return (g.group(p),g.stratum(p))
def hole(p):return len(p['tray'])
def eq(p):return len(p['equations'])
sh={id:g.shape(p) for id,p in catalog.items()}
groups=defaultdict(list)
for i,p in enumerate(baseline):
    if i>=20:groups[key(p)].append(i)
spares=defaultdict(list)
for p in catalog.values():
    if p['puzzleId'] in route_ids or g.group(p)=='daily' or p['puzzleId'] in g.FTUE:continue
    if p['difficulty'] in ('easy','standard') and hole(p)<7:continue
    if num1(p)<=1:spares[key(p)].append(p)
# Determine feasible one slots per structural group and distribute them evenly.
want_one=set();plans={}
for k,positions in groups.items():
    zeros=sum(num1(baseline[i])==0 for i in positions)
    newzeros=sum(num1(p)==0 for p in spares[k])
    want=max(round(len(positions)*.2),len(positions)-zeros-newzeros)
    available=[i for i in positions if num1(baseline[i])>0]
    want=min(want,len(available))
    for j in range(want):
        center=positions[round((j+.5)*len(positions)/want-.5)]
        choice=min((i for i in available if i not in want_one),key=lambda i:(abs(i-center)+3*int(num1(baseline[i])>1),i))
        want_one.add(choice)
    plans[str(k)]={'positions':len(positions),'oneTarget':want,'baselineZeros':zeros,'spareZeros':newzeros}
# Keep first20 unchanged; try to preserve existing zero IDs and single-1 IDs where selected.
# Exclude the next two original shape classes conservatively. No smaller structural family substitution.
out=baseline[:20];used={p['puzzleId'] for p in out};fallback=[]
for i in range(20,len(baseline)):
    old=baseline[i];k=key(old);wanted=int(i in want_one);recent={sh[p['puzzleId']] for p in out[-2:]}
    future={sh[p['puzzleId']] for p in baseline[i+1:i+3]}
    def admissible(p):
        return p['puzzleId'] not in used and sh[p['puzzleId']] not in recent and key(p)==k and (p['difficulty'] in ('hard','expert') or hole(p)>=7)
    if admissible(old) and num1(old)==wanted:
        chosen=old
    else:
        pool=[p for p in spares[k] if admissible(p) and num1(p)==wanted]
        # Reserve existing numeric/difficulty scales. Avoid making size a proxy for all difficulty.
        def cost(p):
            return (4*int(sh[p['puzzleId']] in future)+2*abs(eq(p)-eq(old))+1.5*abs(hole(p)-hole(old))
                    +.07*abs(max(answers[p['puzzleId']]['answer'])-max(answers[old['puzzleId']]['answer']))
                    -.15*int(p['puzzleId'] in na),p['puzzleId'])
        if pool:chosen=min(pool,key=cost)
        elif admissible(old):chosen=old;fallback.append({'level':i+1,'reason':'matching spare exhausted','desiredOne':wanted})
        else:
            pool=[p for p in spares[k] if admissible(p)]
            if not pool:raise RuntimeError(('route geometry unavailable',i+1,k))
            chosen=min(pool,key=lambda p:(int(num1(p)!=wanted),cost(p)));fallback.append({'level':i+1,'reason':'shape collision fallback','desiredOne':wanted})
    out.append(chosen);used.add(chosen['puzzleId'])
assert len(used)==len(out)==240
assert all(key(a)==key(b) for a,b in zip(baseline,out))
assert all(p['difficulty']==old['difficulty'] for p,old in zip(out,baseline))
assert all(p['difficulty'] in ('hard','expert') or hole(p)>=7 for p in out[20:])
assert all(sh[p['puzzleId']] not in {sh[q['puzzleId']] for q in out[max(0,i-2):i]} for i,p in enumerate(out) if i>=20)
assert [p['puzzleId'] for p in out[:20]]==g.ROUTE[:20]
def metrics(ps):
    return {'fields':len(ps),'ones':sum(num1(p)>0 for p in ps),'multipleOnes':sum(num1(p)>1 for p in ps),
       'medianEquations':median(eq(p) for p in ps),'medianHoles':median(hole(p) for p in ps)}
result={'status':'CANDIDATE_ONLY','old':metrics(baseline),'new':metrics(out),'changed':sum(a['puzzleId']!=b['puzzleId'] for a,b in zip(out,baseline)),
        'newFieldsUsed':sum(p['puzzleId'] in na for p in out),'groupPlans':plans,'fallbacks':fallback,
        'blocks':[{'start':i+1,'old':metrics(baseline[i:i+20]),'new':metrics(out[i:i+20])} for i in range(0,240,20)],
        'route':[p['puzzleId'] for p in out],'first20Frozen':True,'note':'No migration/production change; only proposed canonical route, requires full issuance/save/phone acceptance.'}
(OUT/'campaign-candidate.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:v for k,v in result.items() if k not in ('route','groupPlans')},ensure_ascii=False))

if len(new)==700:
    pattern=('easy','hard','standard','hard','easy','expert','standard','hard','easy','hard',
             'standard','expert','easy','hard','standard','hard','easy','expert','standard','hard')
    start=len(out)
    route_candidates=defaultdict(list)
    for p in catalog.values():
        tier=g.group(p)
        if tier not in pattern or num1(p)>1 or tier in ('easy','standard') and hole(p)<7:
            continue
        route_candidates[tier].append(p)
    remaining=Counter(pattern*18)
    zeros={tier:sum(p['puzzleId'] not in used and num1(p)==0 for p in pool)
           for tier,pool in route_candidates.items()}
    ones_target={tier:max(round(count*.2),count-zeros[tier]+2) for tier,count in remaining.items()}
    preferred_size={'easy':(8,8),'standard':(9,10),'hard':(10,12),'expert':(16,20)}
    assigned=Counter()
    for position in range(360):
        tier=pattern[position%len(pattern)]
        recent={sh[p['puzzleId']] for p in out[-2:]}
        count=remaining[tier]
        phase=pattern.index(tier)*count//len(pattern)
        step=assigned[tier]
        rate=ones_target[tier]
        wanted=((step+1)*rate+phase)//count-(step*rate+phase)//count
        assigned[tier]+=1
        available=[p for p in route_candidates[tier] if p['puzzleId'] not in used and sh[p['puzzleId']] not in recent]
        # Keep the established field sizes and spread one-cell and shape repeats.
        equations,holes=preferred_size[tier]
        chosen=min(available,key=lambda p: (num1(p)!=wanted,p['puzzleId'] not in na,abs(eq(p)-equations),
                                            abs(hole(p)-holes),p['puzzleId']))
        out.append(chosen)
        used.add(chosen['puzzleId'])
    assert len(out)==len(used)==600
    assert all(sh[p['puzzleId']] not in {sh[q['puzzleId']] for q in out[i-2:i]} for i,p in enumerate(out) if i>=20)
    windows=[metrics(out[i:i+20])['ones'] for i in range(20,len(out)-19)]
    assert max(windows)<=8
    print(json.dumps({'campaign':metrics(out),'newTail':metrics(out[start:]),
                      'minOnesPer20':min(windows),'maxOnesPer20':max(windows)},ensure_ascii=False))
    if args.install:
        folder=g.ROOT/'src/content'
        for name,data in [('expansionBoards.json',new),('expansionAnswers.json',na),
                          ('expansionCampaign.json',[p['puzzleId'] for p in out])]:
            (folder/name).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n')
elif args.install:
    raise SystemExit('Installing requires all 700 accepted expansion fields')
