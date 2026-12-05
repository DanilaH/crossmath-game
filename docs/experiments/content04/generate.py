"""Independent content pilot. Own geometry only; do not overwrite or route existing fields."""
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
import hashlib, importlib.util, json, random, statistics, math, argparse

ROOT=Path(__file__).resolve().parents[3]
SEED=2026120204
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
base=load('own_v2','docs/spec/product/content_v2/build.py')
geometry_lab=load('own_content03','docs/experiments/content03/generate.py')
solver=load('independent_solver','docs/spec/product/content_v2/verify.py')
BANKS=['docs/spec/product/content_v09/boards.json','docs/spec/product/content_v2/boards.json','src/content/additionalBoards.json']
ANSWERS=['docs/spec/product/content_v09/author_solutions.json','docs/spec/product/content_v2/author_solutions.json','src/content/additionalAnswers.json']
GROUPS=['easy','standard','hard','expert','daily']
# Quotas chosen to repair the actual campaign shortage after L20, not merely inflate the bank.
STRATA={'easy':{'short':20,'full':80},'standard':{'short':30,'full':20},
        'hard':{'short':20,'full':60},'expert':{'short':20,'mid':15,'large':15},
        'daily':{'direct':16,'other':24}}
EXPANSION_STRATA={'easy':{'short':40,'full':160},'standard':{'short':95,'full':65},
                 'hard':{'short':30,'full':160},'expert':{'short':40,'mid':55,'large':55}}
CAP={'easy':30,'standard':40,'hard':50,'expert':80,'daily':50}
OLD=[p for name in BANKS for p in json.loads((ROOT/name).read_text())]
ANS={k:v for name in ANSWERS for k,v in json.loads((ROOT/name).read_text()).items()}
ROUTE=json.loads((ROOT/'src/content/campaign47.json').read_text())['route']
BY_ID={p['puzzleId']:p for p in OLD}
FTUE=set(json.loads((ROOT/'docs/spec/product/content_v09/routes.json').read_text())['campaignSequence'][:5])

def group(p):
    return 'daily' if p.get('bucket')=='daily' else p['difficulty']

def lines_of(p):
    coords={c['id']:(c['x'],c['y']) for c in p['cells']}
    result=[]
    for e in p['equations']:
        a,b,c=[coords[i] for i in e['cells']]
        dx=(b[0]-a[0])//2;dy=(b[1]-a[1])//2
        result.append(tuple((a[0]+j*dx,a[1]+j*dy) for j in range(5)))
    return result

def canonical(points,values=None):
    # D4 equivalence of numeric locations, optionally mask or answer labels.
    keys=[]
    for t in range(8):
        v=[]
        for i,(x,y) in enumerate(points):
            if t&1:x,y=y,x
            v.append((-x if t&2 else x,-y if t&4 else y,'' if values is None else str(values[i])))
        mx=min(x for x,y,z in v);my=min(y for x,y,z in v)
        keys.append(';'.join(sorted(f'{x-mx},{y-my}:{z}' for x,y,z in v)))
    return min(keys)

def shape(p):return canonical([(c['x'],c['y']) for c in p['cells']])
def mask(p):return canonical([(c['x'],c['y']) for c in p['cells']],['g' if 'given' in c else 'h' for c in p['cells']])
def numeric(p,answer):return canonical([(c['x'],c['y']) for c in p['cells']],answer)

def peel(pins,hidden):
    left=set(hidden);initial=sum(len(s&left)==1 for s in pins);rounds=0
    while left:
        singles={next(iter(s&left)) for s in pins if len(s&left)==1}
        if not singles:break
        left-=singles;rounds+=1
    return initial,len(left),rounds

def stratum(p):
    g=group(p);n=len(p['equations'])
    if g=='daily':return 'direct' if template_info(p)[1][1]==0 else 'other'
    if g=='expert':return 'large' if n>=22 else 'mid' if n>=15 else 'short'
    return 'full' if n>=(7 if g=='easy' else 9) else 'short'

def template_info(p):
    lines=lines_of(p);pins=[set(l[::2]) for l in lines];hidden={(c['x'],c['y']) for c in p['cells'] if 'given' not in c}
    return lines,peel(pins,hidden)

@lru_cache(None)
def rows_by_op(cap):
    ix=defaultdict(list)
    for row in base.rows(cap)[-1,0]:
        op=row[3];ix[-1,0,op].append(row)
        for i,v in enumerate(row[:3]):ix[i,v,op].append(row)
    return ix

def quota(n,rng,g):
    bands={'easy':[.15,.20,.25,.30],'standard':[.20,.25,.30,.33],
           'hard':[.20,.25,.30,.33],'expert':[.15,.20,.25,.30],
           'daily':[.12,.16,.20,.24]}
    md=max(1,min(n-2,round(n*rng.choice(bands[g]))))
    mult=rng.randint(1,md-1) if md>=2 else rng.randrange(2)
    plus=max(1,min(n-md-1,(n-md)//2+rng.choice([-1,0,0,1])))
    return {'+':plus,'-':n-md-plus,'*':mult,'/':md-mult}

def equation_key(row):
    a,b,c,op=row
    if op in '+*' and a>b:
        a,b=b,a
    return op,a,b,c

def assign(lines,cap,allow_one,rng,targets,target_max,equation_frequency,*,seeded=None,ordinary_cap=None):
    coords=sorted({p for l in lines for p in l[::2]})
    known={rng.choice(coords):1} if allow_one else {}
    ops=Counter();symbols={};catalog=rows_by_op(cap)
    degree=Counter(p for l in lines for p in l[::2]);visits=0
    repeat_cap=max(2,math.ceil(len(coords)*.12))
    used_equations=set()
    for line,row in (seeded or {}).items():
        op=row[3]
        if ops[op]>=targets[op] or any(p in known and known[p]!=v for p,v in zip(line[::2],row[:3])):
            return None
        key=equation_key(row)
        if key in used_equations:return None
        known.update(zip(line[::2],row[:3]))
        ops[op]+=1;symbols[line]=op;used_equations.add(key)
    counts=Counter(known.values())
    def walk(remaining,maximum):
        nonlocal visits
        visits+=1
        if visits>650:return False
        if not remaining:return maximum>=target_max
        line=max(remaining,key=lambda l:(sum(p in known for p in l[::2]),sum(degree[p] for p in l[::2])))
        cells=line[::2];fixed=[(i,known[p]) for i,p in enumerate(cells) if p in known]
        new=[i for i,p in enumerate(cells) if p not in known];choices=[]
        for op in '+-*/':
            if ops[op]>=targets[op]:continue
            candidates=catalog[(*(fixed[0] if fixed else (-1,0)),op)]
            possible=[]
            for row in candidates:
                if any(row[i]!=v for i,v in fixed):continue
                if ordinary_cap is not None and (any(row[i]>ordinary_cap for i in new)
                    or op=='*' and min(row[:2])>=11):
                    continue
                if any(row[i]==1 for i in new):continue # explicit 0/1-board quota
                if equation_key(row) in used_equations:continue
                c=Counter(row[i] for i in new)
                if any(counts[v]+n>repeat_cap for v,n in c.items()):continue
                if len(remaining)==1 and max(maximum,*row[:3])<target_max:continue
                possible.append(row)
            if not possible:continue
            selected=rng.sample(possible,min(18,len(possible)))
            ranked=[]
            for row in selected:
                vals=[row[i] for i in new]
                cost=.75*sum(counts[v] for v in vals)+.65*(len(vals)-len(set(vals)))+rng.random()
                # Spread repeated facts across fields; neither end of the numeric range is cheaper.
                cost+=.32*math.log1p(equation_frequency[equation_key(row)])
                if maximum<target_max<=max(row[:3]):
                    cost-=.8
                ranked.append((cost,row))
            for cost,row in sorted(ranked)[:7]:
                # Quota urgency and row diversity; tie-breaking seeded.
                choices.append((cost-.7*(targets[op]-ops[op])/max(1,targets[op])+rng.random()*.18,row))
        rest=[l for l in remaining if l!=line]
        for _,row in sorted(choices):
            op=row[3];vals=[row[i] for i in new]
            key=equation_key(row)
            known.update((cells[i],row[i]) for i in new);counts.update(vals);ops[op]+=1;symbols[line]=op
            used_equations.add(key)
            if walk(rest,max(maximum,*row[:3])):return True
            used_equations.remove(key)
            for i in new:del known[cells[i]]
            counts.subtract(vals);ops[op]-=1;del symbols[line]
            if visits>650:break
        return False
    unresolved=[line for line in lines if line not in symbols]
    return (known,symbols,visits) if walk(unresolved,max(known.values(),default=0)) else None

def summarize(ps,answers):
    vals=[v for p in ps for v in answers[p['puzzleId']]['answer']]
    counts=Counter(vals);trays=Counter(v for p in ps for v in p['tray'])
    eq=Counter(e['op'] for p in ps for e in p['equations'])
    sh=Counter(shape(p) for p in ps)
    return dict(fields=len(ps),oneBoards=sum(1 in answers[p['puzzleId']]['answer'] for p in ps),
        multipleOneBoards=sum(answers[p['puzzleId']]['answer'].count(1)>1 for p in ps),
        trayOneBoards=sum(1 in p['tray'] for p in ps),numberCells=len(vals),ones=counts[1],trayOnes=trays[1],
        valueHistogram={str(k):v for k,v in sorted(counts.items())},trayHistogram={str(k):v for k,v in sorted(trays.items())},
        operationCounts=dict(eq),multiplyDivideShare=(eq['*']+eq['/'])/sum(eq.values()),
        shapes=len(sh),maxShape=max(sh.values()),shapeMaskCount=len({mask(p) for p in ps}),
        medianEquations=statistics.median(len(p['equations']) for p in ps),
        medianHoles=statistics.median(len(p['tray']) for p in ps),
        medianMaxNumber=statistics.median(max(answers[p['puzzleId']]['answer']) for p in ps),
        medianDistinctTray=statistics.median(len(set(p['tray']))/len(p['tray']) for p in ps),
        directOnly=sum(template_info(p)[1][1]==0 for p in ps))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--out',type=Path,default=ROOT/'.test-output/content04')
    parser.add_argument('--expansion',action='store_true',help='generate the 700-field Campaign and Free pack')
    args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    strata=EXPANSION_STRATA if args.expansion else STRATA
    target={g:sum(q.values()) for g,q in strata.items()}
    assert len(OLD)==len(BY_ID)==605
    assert set(BY_ID)==set(ANS)
    old_shapes={shape(p) for p in OLD};old_masks={mask(p) for p in OLD}
    masks=set(old_masks);numbers={numeric(p,ANS[p['puzzleId']]['answer']) for p in OLD}
    out=[];answers={};records={};report={'seed':SEED,'source':'0.5.55 @14da569b','baseline':{},'generation':{},'target':target,'strata':strata}
    for g in strata:
        rng=random.Random(SEED+GROUPS.index(g)*1009)
        controls=[p for p in OLD if group(p)==g and p['puzzleId'] not in FTUE and len(p['equations'])>= (4 if g in ('easy','standard') else 5)]
        # Sample the existing structural bands, not an imported donor board. Prefer new geometry and masks.
        usage=Counter();reject=Counter();group_items=[];new_shape_count=0
        equation_frequency=Counter()
        report['baseline'][g]=summarize([p for p in OLD if group(p)==g],ANS)
        for band,wanted in strata[g].items():
            templates=defaultdict(list)
            for p in controls:
                if stratum(p)==band:templates[shape(p)].append(p)
            template_shapes=sorted(templates)
            assert template_shapes,(g,band)
            for allow_one in [False,True]:
                admitted_one=round(wanted*.2)
                admitted=admitted_one if allow_one else wanted-admitted_one
                # Hardest expert fields have a stricter current v3 Explain budget.
                # Oversample those rather than weakening runtime proof constraints.
                multiplier=5 if g=='expert' and band=='large' else 1.65
                need=math.ceil(admitted*multiplier)+3
                made=0;attempts=0
                while made<need and attempts<6000:
                    attempts+=1
                    sh=min(rng.sample(template_shapes,min(6,len(template_shapes))),key=lambda s:usage[s])
                    template=rng.choice(templates[sh]);old_lines,old_peel=template_info(template)
                    n=len(old_lines);holes=len(template['tray']);size=max(template['width'],template['height'])
                    want_direct=old_peel[1]==0
                    if attempts%2==1 and n>=5:
                        bound=max(size,9 if g in ('easy','standard','hard') else 11)
                        if args.expansion and g in ('standard','hard'):
                            bound=max(bound,11)
                        lines=geometry_lab.geometry(bound,n,rng)
                        if not lines:lines=old_lines
                    else:lines=old_lines
                    coords=sorted({p for l in lines for p in l[::2]});pins=[set(l[::2]) for l in lines]
                    if len(coords)<holes:reject['geometry_cells']+=1;continue
                    signature=canonical(coords)
                    if usage[signature]>=max(6,math.ceil(target[g]/12)):
                        reject['shape_concentration']+=1;continue
                    for _ in range(140):
                        hidden=set(rng.sample(coords,holes))
                        initial,residual,rounds=peel(pins,hidden)
                        if initial<1 or (residual==0)!=want_direct:continue
                        if not want_direct and abs(residual-old_peel[1])>max(3,old_peel[1]//2):continue
                        m=canonical(coords,['h' if p in hidden else 'g' for p in coords])
                        if m not in masks:break
                    else:reject['mask']+=1;continue
                    old_max=max(ANS[template['puzzleId']]['answer'])
                    cap=max(12,min(CAP[g],max(holes,round(old_max*rng.choice([.9,1,1.1,1.2])))))
                    target_max=min(cap,math.ceil(.9*old_max))
                    assignment=assign(lines,cap,allow_one,rng,quota(n,rng,g),target_max,equation_frequency)
                    if not assignment:reject['arithmetic_budget']+=1;continue
                    known,operators,visits=assignment
                    board=base.layout(lines,known,operators,hidden,rng)
                    if max(board['width'],board['height'])>13:reject['bounds']+=1;continue
                    answer=[known[p] for p in sorted(coords,key=lambda p:(p[1],p[0]))]
                    assert answer.count(1)==int(allow_one)
                    if numeric(board,answer) in numbers:reject['numeric_duplicate']+=1;continue
                    if len(set(board['tray']))/len(board['tray'])<.67:reject['repeated_tray']+=1;continue
                    try:unique=solver.count_solutions(board)
                    except RuntimeError:reject['solver_budget']+=1;continue
                    if unique!=1:reject['nonunique']+=1;continue
                    bucket='daily' if g=='daily' else template.get('bucket') or {'easy':'easy-short','standard':'normal-short','hard':'hard-short','expert':'expert-short'}[g]
                    if args.expansion:
                        assert len(out)<9999,'expansion namespace exceeded'
                        id=f'cm-own-04-{1+len(out):04}'
                    else:
                        assert len(out)<909,'candidate namespace exceeded'
                        id=f'cm-own-03-{91+len(out):03}'
                    board.update(puzzleId=id,contentVersion=4 if args.expansion else 3,rulesetVersion='cm-integer-1',difficulty=template['difficulty'],
                        bucket=bucket,campaignPosition=1,decisionTags=['content04-candidate','numeric-diversity'])
                    out.append(board);group_items.append(board);answers[id]={'answer':answer}
                    records[id]={'group':g,'stratum':band,'template':template['puzzleId'],'one':allow_one,'directClass':want_direct,'initial':initial,
                        'peelResidual':residual,'peelRounds':rounds,'newShape':signature not in old_shapes,'assignmentVisits':visits,
                        'cap':cap,'targetMax':target_max}
                    equation_frequency.update(equation_key((*[known[p] for p in line[::2]],op)) for line,op in operators.items())
                    new_shape_count+=int(signature not in old_shapes);usage[signature]+=1;masks.add(m);numbers.add(numeric(board,answer));made+=1
                    if made%10==0 or made==need:print(g,band,'one',allow_one,'accepted',made,'of',need,'attempts',attempts,flush=True)
                if made!=need:raise RuntimeError((g,band,allow_one,made,need,dict(reject)))
        report['generation'][g]={'candidates':summarize(group_items,answers),'newShapeBoards':new_shape_count,'rejections':dict(reject)}
    report['canonicalCampaign']=[{'start':i+1,**summarize([BY_ID[id] for id in ROUTE[i:i+20]],ANS)} for i in range(0,240,20)]
    for name,data in [('candidates.json',out),('candidateAnswers.json',answers),('provenance.json',records)]:
        raw=(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n').encode()
        (args.out/name).write_bytes(raw);report[name+'Sha256']=hashlib.sha256(raw).hexdigest()
    (args.out/'generation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'generated':len(out),'groups':{g:report['generation'][g]['candidates']['fields'] for g in strata}}),flush=True)

if __name__=='__main__':main()
