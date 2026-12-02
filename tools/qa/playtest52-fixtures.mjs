import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'vite';

const output = process.argv[2];
assert.ok(output, 'Supply the output directory for the three Android fixtures');
const now = new Date().toISOString();
const server = await createServer({
  mode: 'release-candidate',
  server: {middlewareMode: true, watch: null, hmr: false},
});

try {
  const {createSave, decodeSave} = await server.ssrLoadModule('/src/app/model.ts');
  const {GameSession} = await server.ssrLoadModule('/src/app/session.ts');
  const {SaveRepository} = await server.ssrLoadModule('/src/app/saveRepository.ts');
  const {INLINE_BYTES} = await server.ssrLoadModule('/src/app/savePages.ts');
  const {getPuzzle} = await server.ssrLoadModule('/src/content/catalog.ts');
  const {createAttempt} = await server.ssrLoadModule('/src/core/engine.ts');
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
    const raw = JSON.stringify(decoded);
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
} finally {
  await server.close();
}
