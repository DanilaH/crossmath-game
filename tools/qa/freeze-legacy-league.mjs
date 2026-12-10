/** These historical economy models replay their original dates and v3 rules. */
export function freezeLegacyLeague(){
 return {
  name:'freeze-legacy-league',
  enforce:'pre',
  transform(code,id,options){
   if(!options?.ssr||!id.endsWith('/src/meta/league.ts'))return;
   const cutover=/^export const equationLeagueStart='\d{4}-\d{2}-\d{2}';$/m;
   if(!cutover.test(code))throw Error('The historical League model could not freeze the scoring policy');
   return {code:code.replace(cutover,"export const equationLeagueStart='9999-12-31';"),map:null};
  }
 };
}
