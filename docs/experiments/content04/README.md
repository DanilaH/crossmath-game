# Content04 · numeric variety / expansion pilot

## Расширение кампании и Свободной игры

0.5.57 (62), runtime `b1bf2026eda7dd68a5ccbc883946191e03d235af`. Владелец расширил
объём [№60](https://github.com/DanilaH/crossmath-game/issues/60) на оба режима.
В проверяемом наборе 700 новых полей, суммарно 1 305 уникальных полей.

| Режим | Было | Стало |
| --- | ---: | ---: |
| Кампания | 240 | 600 |
| Свободная игра, Easy | 185 | 385 |
| Свободная игра, Standard | 120 | 280 |
| Свободная игра, Hard | 130 | 320 |
| Свободная игра, Expert | 65 | 215 |
| Daily | 100 | 100 |

Маршруты используют общий банк. Первые 20 позиций новой Кампании совпадают с
прошлым каноническим маршрутом. Начиная с уровня 21 в любом окне из 20
полей нового маршрута от одной до семи головоломок с единицей. После 20-го
уровня каждое поле содержит не более одной единицы, а геометрия отличается
от двух предыдущих с учётом поворотов и отражений.

Сохранение старого маршрута остаётся источником замороженного префикса.
Расширение закрепляет пройденные позиции, текущую или отложенную партию и
зависимости выданных заданий. Если историческое назначение не удаётся
согласовать с маршрутом, профиль продолжает его исходный план. Старый
результат уровня 240 сохраняется. Продолжить открывает уровень 241. В Free
выбор учитывает долю полей с единицами, долю нового контента и недавние
выдачи. Предпочтение нерешённых полей и журнал попыток работают с обоими
банками.

```sh
python3 -B docs/experiments/content04/generate.py --expansion
CONTENT04_PILOT=1 npx vitest run --mode release-candidate tests/content04-pilot.test.ts tests/content04-expansion.test.ts
python3 -B docs/experiments/content04/route.py --install
git diff --exit-code -- src/content/expansionBoards.json src/content/expansionAnswers.json src/content/expansionCampaign.json
```

1 401 кандидат прошёл независимую Python-проверку, 1 270 также прошли игровые
парсер, подсказки и второй решатель. Выбраны 700 полей по квотам и
геометрии. Проверки сохранений охватывают все 240 текущих позиций трёх
старых маршрутов. Проверки Free проходят слой выдачи по каждому tier до
исчерпания и ещё 20 повторов. На собранном веб-кандидате при 360×640
проверены холодный запуск, сохранение прежнего результата уровня 240,
касание «Дальше», возврат к уровню 241 после перезапуска и выбор всех
четырёх сложностей. Использована заглушка нативного моста.
Связанные исходные ID
`guru-mask-history`, `guru-seed-mask-variants` и
`guru-issuance-filter-equation-count` остаются ориентирами исследования.
Темп человека и восприятие сложности проверяются плейтестом.

**KIT IMPACT — REUSE.** Переиспользованы геометрия, решатели, граница Reveal
и хранилище игры.

## Исправление числового генератора

Для новых экспериментов `generate.py` использует диапазон собственного поля-шаблона.
Поиск сохраняет настроенный потолок и завершает заполнение, если максимальное число
достигает 90% максимума шаблона или текущего потолка, когда он ниже. Для этого
не требуется приближать каждую клетку к одной точке диапазона. Точное равенство
может встретиться на поле один раз, включая перестановки в сложении и умножении.
При поиске менее частые равенства получают преимущество среди кандидатов одной
группы, сохраняя случайный выбор, квоты операций и ограничения на повтор чисел.
80% полей в каждой группе по-прежнему без единицы, 20% с одной единицей.

### Результат на 320 прошедших полях

| Группа | Разных равенств, прежний → новый | Медиана максимума, прежний → новый | Медиана равенств и пустот |
| --- | ---: | ---: | ---: |
| Easy | 294 → 382 | 19 → 21 | 8 / 8 |
| Standard | 278 → 336 | 24 → 31 | 5 / 7 |
| Hard | 429 → 516 | 27,5 → 28 | 10 / 12 |
| Expert | 591 → 678 | 53,5 → 61 | 16 / 20 |
| Daily | 473 → 551 | 36,5 → 37 | 16 / 17 |

По всему пакету количество разных равенств выросло с 1 133 до 1 376.
Раньше одинаковый пример повторялся на восьми полях, в новом пакете таких полей ноль. Единица на поле
осталась у 64 из 320, в лотке встречается у 40 против 31 у прежнего пилота.
Доля умножения и деления составляет 23,0% против 22,5%. Медиана максимума
Hard всё ещё ниже текущего банка, где она 32,5.

Два прогона Python дали побайтно одинаковые кандидаты. Все 653 поля
прошли Python-проверку единственности. Игровой парсер, независимый TypeScript-решатель
и подсказки от пустого и частично заполненного поля прошли 615 кандидатов.
У 38 полей исчерпался штатный лимит Explain, эти поля исключены из набора.
Отобранные 320 прошли проверки диапазона и равенств. Маршрут-кандидат по-прежнему
даёт 56 из 240 полей с единицей, сохраняет первые 20 полей и не имеет полей
с несколькими единицами после L20. Сложность для игрока проверяется плейтестом.

Для воспроизведения из корня игры с её зависимостями:

```sh
python3 -B docs/experiments/content04/generate.py
CONTENT04_PILOT=1 npx vitest run --mode release-candidate tests/content04-pilot.test.ts
python3 -B docs/experiments/content04/route.py
```

Прежний пилот №60 воспроизводится на [своей ревизии](https://github.com/DanilaH/crossmath-game/tree/de3c0dcf398cbaf1703dcb6b862fcc7fcd227c6a/docs/experiments/content04)
и закреплён в [артефакте CI](https://github.com/DanilaH/crossmath-game/actions/runs/46868718778).
Выходы двух генераторов используют один диапазон временных идентификаторов.
Пакеты предназначены для сравнения как отдельные кандидаты. Для новой
версии каталога используйте условия интеграции и закрепления ID из [№60](https://github.com/DanilaH/crossmath-game/issues/60).

Обычный набор тестов пропускает эксперимент, поскольку входные файлы
создаёт отдельный запуск генератора.

**KIT IMPACT — REUSE.** Геометрия, маски, правила игры и проверки используют
существующие реализации. Лимиты подсказок взяты из текущей игры.

## Исходный эксперимент №60

02.12.2026, Crossmath 0.5.55 @14da569b6f5302dd093cc27101dc2ed1a503781d, runtime b1bf2026. Owner observed frequent 1s and approved starting content work. No production changes. Existing 605 IDs, data, assigned boards, routes, saves, prices, rules unchanged.

## Diagnosis
Actual bank: legacy 3/240 boards contain 1; v2 274/275; additional 90/90. Canonical campaign47 208/240, levels1–20 7/20,21–40 17/20,121–240 almost all. 109 campaign boards contain multiple 1s. No trivial identity multiplication/division in audited answers. Root cause own content_v2/build.py assign(): sorting candidates by +n/cap explicitly favors small numbers, with no whole-board quota on 1; content03 imports same function. This is a generator issue, not an arithmetic validator defect.

## Experiment
320 admitted target: 100 Easy, 50 Standard, 80 Hard, 50 Expert +40 Daily. First candidate 240 PASS (c3ff8c6/46867886900) revealed that uniform geometry sampling overselected short Hard/Expert. New quotas explicitly preserve long fields and add enough full Easy/Hard supply to repair the canonical campaign: L21+ includes 80/80 Easy with 1, 66/66 Hard with 1, 34/34 Expert with 1, 21/40 Standard with 1. Existing spare Easy with >=7 holes and no 1: zero. 80 full Easy and 60 full Hard candidates are essential for future route repair. Arithmetic cap varies from each own template's prior maximum, operation ratios vary by tier; do not just make all numbers large. Candidate 80% without 1,20% exactly one, never identity multiplication/division, diversified operation quotas and number frequencies; bounded repeated values, varied original geometric/mask classes. Reuse own geometry and grammar, create fresh masks and numeric solutions, D4 duplicate filters against existing board/mask/answer sets. The 20% and quotas are researcher pilot values, not donor frequencies or final difficulty. No copied donor puzzles. Guru source IDs guru-mask-history, guru-seed-mask-variants, guru-stuck-mask-topology, guru-issuance-filter-equation-count and operation-ratio filters: inspiration for own variation/metrics; exact donor numeric distribution and human difficulty UNKNOWN.

Generate.py uses deterministic seed and independent existing Python value solver. Vitest uses actual current parser, independent TS countSolutions, production-default Explain and proof verifier through completion from empty and alternate correct prefix. No budget relaxation; failures rejected and reported, never admitted because generator supplied an answer. Keep Reveal answers separate; real Reveal/catalog/issuance/save integration and physical difficulty/phone playtest required before adoption. The experiment uses free IDs cm-own-03-091+ and existing accepted grammar only in isolated test; do not merge candidate into catalog or increase contentVersion without migration/validation.
Output in `.test-output/content04` includes candidate and admitted JSON, answers, provenance, metrics, seed and rejects. The acceptance checks require complete proof and structural quotas.
Next: compare actual counts by tier, proof effort, shape/mask variety; choose future versioned campaign suffix and Free/Daily issuance after owner review; never rewrite completed/issued IDs or existing daily mapping. Avoid changing current #59/Star Race package, no full CI for this lab. KIT IMPACT REUSE (existing own content generation and proof gates).
