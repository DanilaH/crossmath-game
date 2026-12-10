import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';

const output = process.argv[2];
assert.ok(output, 'Supply the output directory for the Android fixtures');
const now = new Date().toISOString();
const server = await createServer({
  mode: 'release-candidate',
  server: {middlewareMode: true, watch: null, hmr: false},
});

try {
  const {createSave, decodeSave, settleCompletion} = await server.ssrLoadModule('/src/app/model.ts');
  const {GameSession} = await server.ssrLoadModule('/src/app/session.ts');
  const {SaveRepository} = await server.ssrLoadModule('/src/app/saveRepository.ts');
  const {INLINE_BYTES,planSave} = await server.ssrLoadModule('/src/app/savePages.ts');
  const {notificationProjection} = await server.ssrLoadModule('/src/meta/notifications.ts');
  const {joinLeague,recordLeagueWin} = await server.ssrLoadModule('/src/meta/league.ts');
  const {getPuzzle} = await server.ssrLoadModule('/src/content/catalog.ts');
  const {freeTierOffer,issueFreeTier,tierFreePolicy} = await server.ssrLoadModule('/src/content/freeTiers.ts');
  const {createAttempt, applyCommand} = await server.ssrLoadModule('/src/core/engine.ts');
  const {buildCampaignPlan, campaignRoute} = await server.ssrLoadModule('/src/content/campaign47.ts');
  const {buildCampaignExpansion} = await server.ssrLoadModule('/src/content/campaignExpansion.ts');
  const {readDailyRecipe, registerDailyRecipe, generatedDailyVersion} = await server.ssrLoadModule('/src/content/generatedDailyRecord.ts');
  const {generateDailyRecipe} = await server.ssrLoadModule('/src/content/generateDaily.ts');
  const {reveal, materializeHelp} = await server.ssrLoadModule('/src/help/reveal.ts');
  const {canRequestReward, canShowInterstitial} = await server.ssrLoadModule('/src/platform/adState.ts');
  const answers = {};
  for (const bank of ['content_v09', 'content_v2']) {
    Object.assign(answers, JSON.parse(await readFile(`docs/spec/product/${bank}/author_solutions.json`, 'utf8')));
  }

  const disk = new Map();
  const repository = new SaveRepository({
    getItem: async key => disk.get(key) ?? null,
    setItem: async (key, value) => { disk.set(key, value); },
    removeItem: async key => { disk.delete(key); },
  }, () => createSave('qa-android-ads', now, 'UTC', 'qa-attempt-0'));
  let serial = 0;
  const session = new GameSession(await repository.load(), repository, () => `qa-${++serial}`, () => now);
  await session.restore(true);
  await mkdir(output, {recursive: true});

  async function write(name, save, applicable) {
    const decoded = decodeSave(save);
    assert.ok(applicable(decoded), `Invalid precondition for ${name}`);
    const raw = name.startsWith('notification-') ? (await planSave(decoded)).raw : JSON.stringify(decoded);
    assert.ok(Buffer.byteLength(raw) <= INLINE_BYTES, `${name} no longer fits in a single save root`);
    await writeFile(join(output, name + '.json'), raw);
  }

  let afterFive;
  for (let level = 1; level <= 6; level++) {
    const puzzle = getPuzzle(session.state.attempt.puzzleId);
    const used = new Set();
    for (const cell of puzzle.cells.filter(cell => cell.given === undefined)) {
      const value = answers[puzzle.puzzleId].answer[cell.id];
      const position = puzzle.tray.findIndex((number, index) => number === value && !used.has(index));
      assert.ok(position >= 0);
      used.add(position);
      const move = await session.command({type: 'PlaceFromTray', cellId: cell.id, tokenId: 't' + position});
      assert.equal(move.outcome, 'applied');
    }
    assert.equal(session.state.attempt.status, 'won');
    assert.equal(session.state.profile.solvedIds.length, level);
    if (level === 5) afterFive = structuredClone(session.state);
    if (level < 6) assert.ok(await session.next());
  }
  await write('fullscreen', session.state, canShowInterstitial);

  // Fork the five-win save via the same repository used on a cold load.
  disk.clear();
  disk.set('crossmath.save.v1', JSON.stringify(afterFive));
  session.state = await repository.load();
  assert.ok(await session.navigate('home'));
  await write('banner', session.state, state => state.meta.screen === 'home' && state.profile.solvedIds.length === 5);
  const reminderDate='2026-12-06T17:00:00.000Z';
  const reminder=createSave('qa-notification',reminderDate,'UTC','qa-notification-board');
  reminder.meta.screen='home';
  reminder.meta.leagueReminder='enabled';
  reminder.profile.solvedIds=[reminder.attempt.puzzleId];
  const league=joinLeague(undefined,reminder.profile.id,reminder.profile.timeZone,reminderDate);
  assert.ok(league?.active);
  const points=recordLeagueWin(league,{profileId:reminder.profile.id,weekId:league.active.id,
    receiptId:'win:qa-notification-week',puzzleId:reminder.attempt.puzzleId,mode:'campaign',difficulty:getPuzzle(reminder.attempt.puzzleId).difficulty,
    assisted:false,at:Date.parse(reminderDate)},reminderDate);
  assert.ok(points>0);
  reminder.league=league;
  await write('notification-league',reminder,state=>state.meta.leagueReminder==='enabled'&&!!notificationProjection(state)?.league);

  const notificationDaily=structuredClone(afterFive);
  notificationDaily.meta.dailyReminder='enabled';
  notificationDaily.meta.screen='home';
  await write('notification-daily',notificationDaily,state=>!!notificationProjection(state)?.daily);
  assert.equal(await session.openDaily(session.state.meta.effectiveDay), 'opened');
  const daily = structuredClone(session.state);
  daily.attempt.status = 'out-of-lives';
  daily.attempt.lives = 0;
  await write('daily', daily, state => canRequestReward(state, 'continue'));
  const short = createSave('qa-ux61-short',now,'UTC','qa-ux61-short-board');
  await write('ux61-short',short,state=>state.attempt.status==='playing');
  const dense = structuredClone(short);
  dense.profile.id = 'qa-ux61-dense';
  dense.attempt = createAttempt(getPuzzle('cm-own-02-220'),'qa-ux61-dense-board');
  await write('ux61-dense',dense,state=>state.attempt.puzzleId==='cm-own-02-220');

  for (const [name,coins,credits] of [['pt64-coins',60,0],['pt64-poor',59,0],['pt64-credit',60,1]]) {
    const fixture=structuredClone(dense);
    fixture.profile.id='qa-'+name;
    fixture.attempt.id='qa-'+name+'-board';
    fixture.profile.coins=coins;
    fixture.profile.hintCredits=credits;
    fixture.settings.language='ru';
    await write(name,fixture,state=>state.attempt.status==='playing'&&state.profile.coins===coins&&state.profile.hintCredits===credits);
  }

  const upgrade=createSave('qa-rc62-upgrade',now,'UTC','qa-rc62-field240');
  upgrade.campaignPlan=buildCampaignPlan(upgrade);
  upgrade.campaignExpansion=buildCampaignExpansion(upgrade,campaignRoute(upgrade));
  const route=campaignRoute(upgrade);
  assert.equal(route.length,600);
  upgrade.profile.campaignCursor=239;
  upgrade.profile.solvedIds=route.slice(0,239);
  const board=getPuzzle(route[239]);
  upgrade.attempt=createAttempt(board,'qa-rc62-field240');
  for(const {id,given} of board.cells){
    if(given===undefined)Object.assign(upgrade.attempt,materializeHelp(board,upgrade.attempt,reveal(board,upgrade.attempt,id)));
  }
  upgrade.attempt.status='won';

  const day='2026-12-02';
  const recipe=generateDailyRecipe(day);
  const generated=readDailyRecipe(day,recipe);
  const assignment={puzzleId:generated.puzzleId,calendarVersion:generatedDailyVersion,recipe};
  registerDailyRecipe(day,assignment);
  upgrade.meta.assignments[day]=assignment;
  function parked(puzzle,id,mode){
    const attempt=createAttempt(puzzle,id,mode);
    const cell=puzzle.cells.find(c=>c.given===undefined).id;
    const layout=materializeHelp(puzzle,attempt,reveal(puzzle,attempt,cell));
    assert(layout?.placements[cell]);
    const moved=applyCommand(puzzle,attempt,{type:'PlaceFromTray',cellId:cell,tokenId:layout.placements[cell],
      commandId:id+'-move',expectedRevision:0});
    assert.equal(moved.outcome,'applied');
    assert.equal(moved.state.status,'playing');
    return moved.state;
  }
  const freeOffer=freeTierOffer(upgrade,'easy');
  assert(freeOffer);
  const free=parked(getPuzzle(freeOffer.puzzleId),'qa-rc62-free','free');
  Object.assign(free,{freeTierPolicy:tierFreePolicy,freeTierIndex:issueFreeTier(upgrade.meta,'easy',freeOffer.puzzleId)});
  upgrade.meta.inactive.free={attempt:free,result:null};
  upgrade.meta.inactive['daily:'+day]={attempt:{...parked(generated,'qa-rc62-daily','daily'),dayKey:day},result:null};
  const received=settleCompletion(upgrade,now);
  await write('rc62-upgrade',received,state=>state.profile.campaignCursor===240&&Boolean(state.result));
} finally {
  await server.close();
}
