import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';

const out=process.env.LEAGUE_BALANCE_OUT??'.test-output/league-equations';
const server=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const localZone='Asia/Yekaterinburg',monday='2026-12-07',sample=200;
try{
 const {createSave}=await server.ssrLoadModule('/src/app/model.ts');
 const {campaignRoute,buildCampaignPlan}=await server.ssrLoadModule('/src/content/campaign47.ts');
 const {getPuzzle}=await server.ssrLoadModule('/src/content/catalog.ts');
 const {equationWeights}=await server.ssrLoadModule('/src/meta/starRace.ts');
 const {generateDailyRecipe}=await server.ssrLoadModule('/src/content/generateDaily.ts');
 const {readDailyRecipe}=await server.ssrLoadModule('/src/content/generatedDailyRecord.ts');
 const {leagueLocalInstant,joinLeague,leagueRows,leagueNearestRival,leagueDailyBonus,equationLeaguePolicy}=await server.ssrLoadModule('/src/meta/league.ts');
 const iso=(at)=>new Date(at).toISOString();
 const day=(index)=>iso(Date.parse(monday)+index*86_400_000).slice(0,10);
 const at=(index,hour)=>leagueLocalInstant(day(index),hour*60,localZone);
 const examples=(puzzle)=>equationWeights(puzzle).filter(Boolean).length;
 const todayDates=[2,4,6].map(day);
 const dailies=todayDates.map(date=>{const puzzle=readDailyRecipe(date,generateDailyRecipe(date));return {date,puzzleId:puzzle.puzzleId,points:examples(puzzle)};});
 const cadences=[
  {id:'two-short',joinDay:5,endingDay:5,fields:8,daily:false,description:'Два захода по 4 поля. Суббота, 21:00. Вступление после поля 6.'},
  {id:'field-27-saturday',joinDay:1,endingDay:5,fields:26,daily:false,description:'Во вторник 14 полей, в субботу ещё 12. Открыто поле 27, суббота, 21:00.'},
  {id:'steady-week',joinDay:1,endingDay:6,fields:28,daily:true,description:'Четыре поля в день. Сегодняшние дэйлики в среду, пятницу и воскресенье. Срез в воскресенье, 21:00.'}
 ];
 const rows=[];
 for(let roster=0;roster<sample;roster++){
  const profileId=`league-balance-${roster}`;
  const save=createSave(profileId,iso(at(0,9)),localZone,'first');
  save.campaignPlan=buildCampaignPlan(save);
  const campaign=campaignRoute(save);
  for(const plan of cadences){
   const league=joinLeague(undefined,profileId,localZone,iso(at(plan.joinDay,19)));
   assert.equal(league?.active?.policy.version,'league-lab-4');
   const week=league.active;
   // The sixth victory enrols the player. Its already completed examples earn no points.
   for(const id of campaign.slice(6,plan.fields))week.equationPoints[id]=examples(getPuzzle(id));
   const campaignPoints=Object.values(week.equationPoints).reduce((sum,n)=>sum+n,0);
   if(plan.daily)for(const daily of dailies){week.equationPoints[daily.puzzleId]=daily.points;week.dailyPoints[daily.date]=`win:${daily.date}`;}
   const standings=leagueRows(week,at(plan.endingDay,21)),self=standings.find(row=>row.id==='self');
   const rival=standings.find(row=>row.id!=='self');
   const nearest=leagueNearestRival(standings,self);
   rows.push({roster,scenario:plan.id,campaignPoints,dailyExamples:plan.daily?dailies.reduce((sum,d)=>sum+d.points,0):0,
    dailyBonus:plan.daily?dailies.length*leagueDailyBonus:0,points:self.points,place:self.place,leaderGap:rival.points-self.points,
    nearestGap:nearest.points-self.points,nearestPlace:nearest.place});
  }
 }
 const range=(values)=>{const sorted=[...values].sort((a,b)=>a-b);return {min:sorted[0],median:(sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2,max:sorted.at(-1)};};
 const summary=cadences.map(plan=>{
  const group=rows.filter(row=>row.scenario===plan.id);
  const distribution=Object.fromEntries(Array.from({length:10},(_,i)=>[i+1,group.filter(row=>row.place===i+1).length]));
  return {scenario:plan.id,description:plan.description,distribution,...Object.fromEntries(['campaignPoints','dailyExamples','dailyBonus','points','place','leaderGap','nearestGap'].map(key=>[key,range(group.map(row=>row[key]))]))};
 });
 await mkdir(out,{recursive:true});
 await writeFile(`${out}/balance.json`,JSON.stringify({sample,localZone,dailies,bands:equationLeaguePolicy.bands,summary,rows},null,2)+'\n');
 console.log(JSON.stringify({sample,dailies,summary},null,2));
}finally{await server.close();}
