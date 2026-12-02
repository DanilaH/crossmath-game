import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';

const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {updateRacePace}=await vite.ssrLoadModule('/src/meta/starRace.ts');
const {advanceRaceBoard,initialRaceBoard,raceOrder,racePrizes,raceTarget}=await vite.ssrLoadModule('/src/meta/starRaceClock.ts');
const profiles={easy:.82,comparable:1,strong:1.25,overwhelming:2};
const rows=[];
function play(seed,rate,profile,adaptive,pattern){
  const strength=profiles[profile];
  const opponents=[
    {alias:'Ладога',avatar:1,strength:profile,factor:strength,burst:false,seed},
    {alias:'Тальник',avatar:2,strength:'comparable',factor:1,burst:true,seed:seed*541+103},
  ];
  const active={board:initialRaceBoard(0,opponents),initialPace:10,pace:10,activeSeconds:0,window:[],updateAfter:25};
  let potential=0,accounted=0;
  for(let t=1;t<=1800;t++){
    const away=pattern==='away'&&t>=26&&t<86;
    if(!away)potential+=rate/60*(pattern==='burst'?(t<=25?.48:1.65):pattern==='slowdown'?(t<=25?1.45:.55):1);
    const earned=Math.floor(potential)-accounted;
    accounted+=earned;
    active.board=advanceRaceBoard(active.board,t*1000,earned,active.pace,opponents);
    if(active.board.scores.includes(raceTarget)){
      const place=raceOrder(active.board).indexOf(0);
      return {place,seconds:active.board.at/1000,net:racePrizes[place]-20};
    }
    if(adaptive&&!away)updateRacePace(active,1,earned,10);
  }
  throw Error('Race did not reach the terminal score');
}
try{
  for(const rate of [6,10,15,22])for(const profile of Object.keys(profiles))for(const pattern of ['steady','burst','slowdown','away'])
    for(const adaptive of [false,true]){
      const results=Array.from({length:72},(_,index)=>play(index+1,rate,profile,adaptive,pattern));
      const net=results.reduce((sum,result)=>sum+result.net,0)/results.length;
      const seconds=results.map(result=>result.seconds).sort((a,b)=>a-b);
      const counts=[0,1,2].map(place=>results.filter(result=>result.place===place).length);
      assert.equal(counts.reduce((sum,count)=>sum+count,0),72);
      rows.push({rate,profile,pattern,adaptive,places:counts,medianSeconds:seconds[36],meanPaidNet:Number(net.toFixed(2)),
        allPaidNetAtVolume:Object.fromEntries([1,3,5,10].map(volume=>[volume,Number((net*volume).toFixed(2))]))});
    }
  const row=(rate,profile,pattern)=>rows.find(sample=>sample.rate===rate&&sample.profile===profile&&sample.pattern===pattern&&sample.adaptive);
  assert.ok(row(10,'overwhelming','steady').places[0]<row(10,'comparable','steady').places[0]||row(10,'overwhelming','steady').medianSeconds<row(10,'comparable','steady').medianSeconds);
  assert.ok(row(22,'overwhelming','burst').places[0]>0,'The highest strength can be beaten');
  const out='.test-output/star-race';
  await mkdir(out,{recursive:true});
  await writeFile(out+'/balance.json',JSON.stringify({status:'PASS',provenance:'Synthetic profiles only; nominal history 10 stars/min, 72 seeds per cell. Net excludes ordinary progress, help, and optional ads. First free adds 20 coins to paid net.',
    trials:rows.length*72,rows},null,2)+'\n');
  console.log('Star Race balance model PASS · '+rows.length*72+' synthetic traces across four strengths and fixed/adaptive controls');
}finally{await vite.close();}
