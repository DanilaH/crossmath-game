import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {canonicalBoardShape} from '../src/content/boardShape.ts';

const sources = [
  'docs/spec/product/content_v09/boards.json',
  'docs/spec/product/content_v2/boards.json',
  'src/content/additionalBoards.json',
  'src/content/expansionBoards.json',
];
const read = async path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const puzzles = (await Promise.all(sources.map(async path => JSON.parse(await read(path))))).flat();
const keys = new Map();
const ids = {};
for (const puzzle of puzzles) {
  assert.ok(!Object.hasOwn(ids,puzzle.puzzleId),puzzle.puzzleId);
  const shape = canonicalBoardShape(puzzle);
  if (!keys.has(shape)) keys.set(shape,keys.size);
  ids[puzzle.puzzleId] = keys.get(shape);
}
const output = 'src/content/staticBoardShapes.json';
const generated = JSON.stringify({keys:[...keys.keys()],ids}) + '\n';
if (process.argv.includes('--write')) {
  await writeFile(new URL('../' + output, import.meta.url), generated);
} else {
  assert.ok(await read(output) === generated,'Regenerate with node tools/static-board-shapes.mjs --write');
}
console.log(`Static shapes: ${puzzles.length} puzzles, ${keys.size} distinct keys`);
