"""Generate isolated large Expert and Daily boards using the existing Content04 search."""
from collections import Counter
from itertools import combinations
from pathlib import Path
import importlib.util
import json
import random

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('content04', HERE.parent / 'content04/generate.py')
content = importlib.util.module_from_spec(spec)
spec.loader.exec_module(content)

ORDINARY_CAP = 120
EXCEPTION_CAP = 200
PRODUCTS = [(a, b, a*b, '*') for a in range(11, 16) for b in range(11, 16) if a*b <= EXCEPTION_CAP]
TARGET = {'expert': {1: 10, 2: 8}, 'daily': {1: 10, 2: 8}}


def build():
    expanded = json.loads((content.ROOT / 'src/content/expansionBoards.json').read_text())
    old = content.OLD + expanded
    used_masks = {content.mask(board) for board in old}
    boards, answers = [], {}
    frequency = Counter()
    product_frequency = Counter()

    for group, targets in TARGET.items():
        min_eq, min_holes = (16, 18) if group == 'expert' else (15, 16)
        templates = [
            board for board in old if content.group(board) == group
            and len(board['equations']) >= min_eq and len(board['tray']) >= min_holes
        ]
        rng = random.Random(2026120207 + int(group == 'daily'))
        for count, wanted in targets.items():
            made = 0
            shape_use = Counter()
            for attempt in range(4000):
                if made == wanted:
                    break
                template = rng.choice(templates)
                lines = content.lines_of(template)
                pins = [set(line[::2]) for line in lines]
                coords = sorted(set.union(*pins))
                degree = Counter(p for pin in pins for p in pin)
                shape = content.canonical(coords)
                if shape_use[shape] >= 2:
                    continue
                # The exceptional result must be shared, and two exceptions may not share cells.
                options = [line for line in lines if degree[line[-1]] == 2]
                anchors = [combo for combo in combinations(options, count)
                           if sum(len(set(line[::2])) for line in combo)
                           == len({p for line in combo for p in line[::2]})]
                if not anchors:
                    continue
                chosen = rng.choice(anchors)
                forced = {line[-1] for line in chosen}
                holes = len(template['tray'])
                hidden = forced | set(rng.sample([p for p in coords if p not in forced], holes-count))
                if not content.peel(pins, hidden)[0]:
                    continue
                signature = content.canonical(coords, ['h' if p in hidden else 'g' for p in coords])
                if signature in used_masks:
                    continue

                pairs = sorted(PRODUCTS, key=lambda row: product_frequency[content.equation_key(row)] + rng.random()*2)
                seeded = {}
                for line in chosen:
                    row = next(r for r in pairs if r[2] not in {v[2] for v in seeded.values()})
                    seeded[line] = row
                quota = content.quota(len(lines), rng, group)
                while quota['*'] < count:
                    quota[max(('+','-'), key=quota.get)] -= 1
                    quota['*'] += 1
                assigned = content.assign(
                    lines, EXCEPTION_CAP, False, rng, quota, 0, frequency,
                    seeded=seeded, ordinary_cap=ORDINARY_CAP,
                )
                if assigned is None:
                    continue
                values, operators, _ = assigned
                board = content.base.layout(lines, values, operators, hidden, rng)
                if len(set(board['tray'])) / holes < .67:
                    continue
                try:
                    if content.solver.count_solutions(board) != 1:
                        continue
                except RuntimeError:
                    continue

                id = f'cm-lab-wide-{group}-{count}-{made+1:02}'
                board.update(puzzleId=id,contentVersion=4,rulesetVersion='cm-integer-1',
                             difficulty='expert',bucket='daily' if group == 'daily' else 'hell-short',
                             campaignPosition=1,decisionTags=['wide-arithmetic-pilot'])
                ordered = sorted(coords,key=lambda p:(p[1],p[0]))
                answers[id] = {'answer':[values[p] for p in ordered]}
                boards.append(board)
                used_masks.add(signature)
                shape_use[shape] += 1
                frequency.update(content.equation_key((*[values[p] for p in line[::2]],op))
                                 for line,op in operators.items())
                product_frequency.update(content.equation_key(row) for row in seeded.values())
                made += 1
                print(id,'tries',attempt+1,'products',[v[2] for v in seeded.values()],flush=True)
            if made != wanted:
                raise RuntimeError(f'{group}/{count}: generated {made} of {wanted}')
    return boards, answers


if __name__ == '__main__':
    result = content.ROOT / '.test-output/wide-arithmetic'
    result.mkdir(parents=True, exist_ok=True)
    boards, answers = build()
    for filename, data in [('candidates.json',boards),('candidate-answers.json',answers)]:
        (result / filename).write_text(json.dumps(data, ensure_ascii=False, separators=(',',':'))+'\n')
