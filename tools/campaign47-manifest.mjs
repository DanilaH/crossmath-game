import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';

const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
const digest=value=>createHash('sha256').update(value).digest('hex');
try{
  const {boards,referenceBoards,additionalBoards,config}=await vite.ssrLoadModule('/src/content/catalog.ts');
  const {countSolutions}=await vite.ssrLoadModule('/src/content/validator.ts');
  const {createAttempt,applyHelpLayout}=await vite.ssrLoadModule('/src/core/engine.ts');
  const {prepareExplanation,verifyExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
  const {materializeHelp}=await vite.ssrLoadModule('/src/help/reveal.ts');
  const rows=[];
  const rejected=[];
  for(const puzzle of [...boards,...referenceBoards,...additionalBoards]){
    const id=puzzle.puzzleId;
    const holes=new Set(puzzle.cells.filter(cell=>cell.given===undefined).map(cell=>cell.id));
    const remaining=new Set(holes);
    const singleton=()=>puzzle.equations.map(eq=>eq.cells.filter(id=>remaining.has(id))).filter(ids=>ids.length===1).map(([id])=>id);
    const initialSingle=singleton().length;
    for(let cells;(cells=singleton()).length;)cells.forEach(cell=>remaining.delete(cell));
    const byId=new Map(puzzle.cells.map(cell=>[cell.id,cell]));
    const x0=Math.min(...puzzle.cells.map(c=>c.x)),y0=Math.min(...puzzle.cells.map(c=>c.y));
    const coordinate=id=>{const {x,y}=byId.get(id);return [x-x0,y-y0];};
    const signature=JSON.stringify([
      puzzle.cells.map(c=>[...coordinate(c.id),holes.has(c.id)]).sort(),
      puzzle.equations.map(e=>[e.op,e.cells.map(coordinate)]).sort()
    ]);
    let attempt=createAttempt(puzzle,'p3-proof'),steps=0,nonDirect=0,advanced=0,proofSearchUnits=0,maxNonDirectRun=0,run=0;
    const unique=countSolutions(puzzle);
    if(unique.count!==1||unique.exhausted){rejected.push({id,reason:unique});continue;}
    while(attempt.status==='playing'&&steps<holes.size){
      const result=prepareExplanation(puzzle,attempt);
      if(result.outcome!=='ready'||!verifyExplanation(puzzle,attempt,result.plan)){rejected.push({id,reason:result.outcome});break;}
      proofSearchUnits+=result.proofSearchUnits??0;
      if(result.plan.rule.startsWith('direct_'))run=0;
      else{nonDirect++;run++;maxNonDirectRun=Math.max(maxNonDirectRun,run);}
      if(result.plan.rule==='propagation'||result.plan.rule==='contradiction')advanced++;
      const layout=materializeHelp(puzzle,attempt,result.plan);
      assert.ok(layout,id);
      attempt=applyHelpLayout(puzzle,attempt,layout,`p3-proof-${steps++}`);
    }
    if(attempt.status!=='won')continue;
    const unknownWith=op=>puzzle.equations.some(eq=>eq.op===op&&eq.cells.some(id=>holes.has(id)));
    rows.push({id,tier:puzzle.difficulty,bucket:puzzle.bucket,w:puzzle.width,h:puzzle.height,
      holes:holes.size,equations:puzzle.equations.length,initialSingle,peelResidual:remaining.size,
      nonDirect,advanced,maxNonDirectRun,proofSearchUnits,ops:[...new Set(puzzle.equations.map(e=>e.op))].sort(),
      division:unknownWith('/'),multiply:unknownWith('*'),distinctTray:new Set(puzzle.tray).size,shape:digest(signature).slice(0,20)});
  }
  assert.equal(rows.length+rejected.length,605);
  const early='EEEEENHENHEXNEHN EHNE'.replaceAll(' ','');
  assert.equal(early,'EEEEENHENHE XNEHNEHNE'.replaceAll(' ',''));
  const templates=[early,...Array.from({length:10},(_,i)=>[0,3,6].includes(i)
    ?'EHEEHNXEHENHEXEHNHEX':'EHNEHNXEHENHEXEHNHEX'),'EHNHEXEHNXEHEXNHEHEX'];
  assert.ok(templates.every(row=>row.length===20),JSON.stringify(templates));
  const tiers=templates.join('').split('').map(c=>({E:'easy',N:'standard',H:'hard',X:'expert'})[c]);
  const order={easy:[],standard:[],hard:[],expert:[]};
  for(const board of rows){
    const {tier,bucket,initialSingle,holes,nonDirect,advanced,peelResidual}=board;
    if(bucket==='daily'||initialSingle===0)continue;
    if(tier==='easy'&&(holes<4||nonDirect>1||advanced))continue;
    if(tier==='standard'&&(holes<5||nonDirect<1||advanced>1))continue;
    if(tier==='hard'&&(holes<10||nonDirect<2||peelResidual<4))continue;
    if(tier==='expert'&&(holes<16||nonDirect<4||peelResidual<10))continue;
    order[tier].push(board);
  }
  const compare=(a,b,values)=>{for(const value of values){const diff=value(a)-value(b);if(diff)return diff;}return a.id<b.id?-1:1;};
  for(const [tier,queue] of Object.entries(order))queue.sort((a,b)=>compare(a,b,
    tier==='easy'||tier==='standard'?[r=>r.holes,r=>r.nonDirect,r=>r.w*r.h]:
      [r=>r.nonDirect,r=>r.advanced,r=>r.maxNonDirectRun,r=>r.peelResidual,r=>r.holes,r=>r.w*r.h]));
  const route=rows.slice(0,5),used=new Set(route.map(b=>b.id));
  for(let index=5;index<tiers.length;index++){
    const level=index+1,tier=tiers[index];
    let pool=order[tier].filter(board=>!used.has(board.id)&&!route.slice(-2).some(r=>r.shape===board.shape)
      &&(level<=20||tier==='hard'||tier==='expert'||board.holes>=7)
      &&(level>20||route.slice(-2).some(r=>r.division)||board.division));
    if(level===6)pool=pool.filter(b=>b.division&&b.multiply&&b.w!==b.h&&b.holes<=7);
    if(level===7)pool=pool.filter(b=>b.bucket==='hard-short'&&b.division);
    if(level===8)pool=pool.filter(b=>b.w!==b.h&&b.holes<=9);
    if(level===12)pool=pool.filter(b=>b.bucket==='expert-short'&&b.holes<=20);
    if(level<=20&&pool.length){
      const size=b=>[Math.min(b.w,b.h),Math.max(b.w,b.h)].join('x');
      const usedSizes=new Set(route.map(size));
      if(usedSizes.size<4&&pool.some(b=>!usedSizes.has(size(b))))pool=pool.filter(b=>!usedSizes.has(size(b)));
    }
    const chosen=pool[0];
    assert.ok(chosen,`Missing proof-certified candidate at level ${level} (${tier})`);
    route.push(chosen);used.add(chosen.id);
  }
  assert.equal(used.size,240);
  assert.deepEqual(Object.fromEntries(Object.keys(order).map(t=>[t,tiers.filter(x=>x===t).length])),{easy:90,standard:45,hard:70,expert:35});
  for(let i=5;i<18;i++)assert.ok(route.slice(i,i+3).some(b=>b.division),`Division reach at level ${i+1}`);
  assert.equal(new Set(route.slice(0,6).flatMap(r=>r.ops)).size,4);
  const manifest={version:'campaign-v3-pt47',route:route.map(r=>r.id),
    queues:Object.fromEntries(Object.entries(order).map(([key,queue])=>[key,queue.map(r=>[r.id,r.holes,r.shape])])),
    shapes:Object.fromEntries(rows.filter(r=>r.bucket!=='daily').map(r=>[r.id,r.shape]))};
  const metrics={measured:605,verified:rows.length,rejected,route,
    baseCoins:route.reduce((total,r)=>total+config.difficultyRewards[r.tier].coins,0)};
  const files=[['src/content/campaign47.json',JSON.stringify(manifest)+'\n'],['docs/acceptance/playtest47/proof-metrics.json',JSON.stringify(metrics)+'\n']];
  for(const [path,contents] of files){
    if(process.argv.includes('--write'))await writeFile(path,contents);
    else assert.equal(digest(await readFile(path)),digest(contents),path+' exact reproduction');
  }
  console.log('PT47: '+rows.length+' verified boards, '+route.length+' unique campaign positions; base coins '+metrics.baseCoins);
}finally{await vite.close();}
