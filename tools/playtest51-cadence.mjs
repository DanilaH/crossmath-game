import {ActionInterstitialGate} from '@danilah/mini-games-kit/platform';
import {mkdir,writeFile} from 'node:fs/promises';
const out='.test-output/playtest51';
const rows=[];
for(const wins of [3,6,12])for(const minutes of [10,20]){
  const result={};
  for(const gap of [60,180]){
    let time=0;
    const gate=new ActionInterstitialGate(()=>time,{initialGraceMs:0,minIntervalMs:gap*1000,protectedWins:5,
      minActionsBetweenRequests:1,retryIntervalMs:30000,rewardedExtensionMs:120000,maxRewardedProtectionMs:420000});
    let shown=0;
    for(let win=1;win<=wins;win++){
      time=Math.round(60000*minutes*win/wins);
      if(gate.beginRequest('result-'+win,win)&&gate.settleRequest('result-'+win,'shown'))shown++;
    }
    result[gap]=shown;
  }
  rows.push({wins,minutes,result});
}
await mkdir(out,{recursive:true});
await writeFile(out+'/cadence.json',JSON.stringify({scope:'Synthetic evenly spaced deliberate Next actions, every eligible request assumed shown, no earned extensions. No revenue or SDK inference.',rows},null,2)+'\n');
console.log(JSON.stringify(rows));
