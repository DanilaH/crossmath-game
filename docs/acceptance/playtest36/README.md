# P1-01 · issue #36

Baseline: 0.5.32/37, `6fb8c24628f44383921957f70cc05f4e05805cfa`, project CI [46263044617](https://github.com/DanilaH/crossmath-game/actions/runs/46263044617). Candidate 0.5.33/38. Runtime kit remains `b1bf2026eda7dd68a5ccbc883946191e03d235af`.

The owner's new instruction authorizes only #36 → #37 → #38 → #39 in sequence, full project CI after each, one stable-signed APK after all four. #35 remains paused with its original specification intact. No campaign, economy, quest, League or advertising policy changes in #36.

Routes selected before implementation: layout/navigation (`VIEWPORT_RUNTIME`, `UX_AND_ART_SYSTEM`) and progress UI (`STABLE_PROGRESS_UI`), public API at the exact runtime pin. Existing materials, Rubik at 100%, native root as sole inset owner.

## Changes and ownership

- One permanent header outside the replaceable hub: rank/XP, wallet, 48px Back/Home and settings. Keyed numeric targets are retained for #37. All values come from the committed profile; accessible amounts stay complete, very large balances use compact notation.
- Home: resume preview and actions, compact League, goals row, Daily/Workshop, existing tabs. Content scroll remains available at short sizes; no clipping shortcut. Every preview uses the real puzzle and placements, full board when actual slots fit, otherwise its representative equation. Two-digit glyphs stay on one line.
- One reusable goals dialog uses the existing quest actions, paid count and progress; Home and Calendar share it. Closing or Back restores focus. Rewards, replacements, seven groups and receipts remain owned by the model.
- Own calendar ticket extracted into `dateTicket.ts`; localized full accessible dates preserve calendar keys, including years. Daily play/pause/help/result/defeat and old-date actions use it; profile/history dates use human text.
- Optional cosmetic `settings.avatarIndex` 0–15, missing defaults to portrait0. Invalid cosmetic values alone fall back; save schema4, CAS, every receipt, setting and unfinished attempt are retained. Chooser commits via `GameSession.update`; opponents remain immutable.
- Twelve original small SVG achievement glyphs mapped to the existing twelve IDs; shared earned/locked frame and explicit progress. No new achievements or grants. League Rules keeps one truthful virtual-opponent sentence and actual scoring/period/reward rules.
- Short play screens spend the old trailing8px, tray padding and extra gaps on the new HUD. Tray allocation measures its actual CSS padding instead of assuming7px. Original UI32 cell/digit minimums are still asserted; toolbar48px and every gesture/ID rule remain. The older bottom-spacing assertion now checks the explicit0px compact/8px tall layout.
- A specific 14px Daily/date-row title selector overrides the older solving-state selector. Otherwise the English Daily title wrapped its lives row at320×430 with a50px banner reservation, leaving an11×11 board9px beyond its viewport. Other mode title allocations remain unchanged, including the original medium/dense numeral floors. Date ticket, lives, board/digit minimums and toolbar targets stay intact; the unchanged720-case RC banner regression asserts the board fits before and after actual input.
- A 200ms presentation clock is independent of the original 2s ad/day polling and ~10s save checkpoint. It uses the existing monotonic active-time accounting; pause/modal/background stop it, disposal removes both timers.

## Verification

`tests/playtest36.test.ts`: old/missing and invalid preference compatibility, all sixteen indices, twelve unique configured icons, leap day/year-boundary localization.

`tools/playtest36-browser.mjs`: actual packaged Chromium trusted touch at all four requested viewports × RU/EN × light/dark × ordinary/native-banner bounds (32 combinations); persistent DOM identity and header bounds across four tabs, League/Workshop/play; Home initial action hit tests and no-scroll at360px and above; goals Back/focus; all16 portrait commits/reload; actual foreground five-second clock and pause. Separate CDP nonzero-safe-area cases verify that Android CSS ignores already-consumed insets while browser CSS applies its own insets once (42 total scenario rows including the virtual-clock case); these are simulated CSS insets, not a phone claim. `tools/qa/clock36.mjs` additionally controls the monotonic clock: one-second ticks, no writes during visual-only foreground ticks,2s availability cadence, background/help/pause suspension, failed checkpoint/retry/cold load and rapid navigation without doubled intervals. The actual source preview module plus packaged CSS also runs all605 immutable boards at four preview heights, checking one-line text Range containment. Module flags match the candidate build; this supplementary corpus check is distinct from packaged UI episodes.

All original #30–34 suites remain in CI, including PT34's strict48-case registry, UI32's310 states/40 probes, content605 uniqueness/Reveal/Explain and protocol/banner/save recovery. Historical UI assertions follow the specified shared goals sheet and compact spacing: necessary320×480 scrolling is explicitly checked for reachable actions and no unused tail; larger Home viewports keep no-scroll assertions. All substantive gameplay assertions remain. UI32 JSON now includes its existing board/digit floor checks in its reported outcome as well as exit status. Exact authorized source spans are reversed before all prior MON27/UI32 guards; no blanket economy baseline reset. All729 source IDs/status/comparison values remain unchanged.

`tests/fixtures/playtest532-web.zip` is the exact public web payload from the stable-signed internal0.5.32/37 APK (SHA40fe873e3195589e901f2c7a0cbaebdfa53d3ef46945c2ade41c674e29b9efa1), projectCI46263044617. Archive SHA0f991c2b1fb34cf5d756b0e868ce577299f5b2b94a15b55ede90849c6fadd361. Historical executable sessions create and write fixtures before upgrading at the same origin; this is not an Android installation claim.

The CI evidence artifact contains `playtest36/report.json`, screenshots and1× browser recording, alongside the older regression evidence. Per-commit project CI is the acceptance authority; local results are preliminary. One final same-signer APK is deferred until the remaining three authorized packages pass. Physical installation, touch feel, audible sound/vibration and native device insets remain NOT RUN.

KIT IMPACT: REUSE current layout/progress/input/atomic-save contracts. Shared HUD/date presentation is CANDIDATE pending another consumer and phone evidence; no kit export or runtime update. PT labels are own playtest changes, not donor parity evidence.

## Accepted technical checkpoint

Full project CI [46284292986](https://github.com/DanilaH/crossmath-game/actions/runs/46284292986) passed on `7704ef9ca4144c39d922ff414a60ee074e46739e`, tree `990861fadedae802f502c96999e96c50b837f17b` (CI merge79ca5cbb has the identical tree). Includes554 unit tests,29 JVM tests,42 PT36 scenarios,310 UI32 states/40 probes,720 banner states/4 delayed-layout probes,41 executable upgrades and the complete retained default/RC/lab checks.

Internal same-signer0.5.33/38 APK SHA256 `7f5c58f4d538ee0a2096c18497ad3344890c604f3b36a002535de80c8e31aff3`; certificate SHA256 `5f4432685e6ae74b9777454c1606828dbc1a5aee385662c296ef719ebc44ad22`. All390 non-signature ZIP entries match the optimized CI APK byte-for-byte. This intermediate APK was not delivered. Its exact web payload is `tests/fixtures/playtest533-web.zip`, SHA256 `e551d0afd7514c46ebc6187b37c6a96f6b295ec77dbdbdf0fa717cd3cef4a99a`, for subsequent executable upgrade tests. Physical acceptance remains NOT RUN.
