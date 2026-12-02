# Star Race · UX3 meta shelf / event-driven feel — PROTOTYPE / TEST DATA
02.12.2026 · [#21 decisions](https://github.com/DanilaH/crossmath-game/issues/21), current app baseline 0.5.54 @f1ec91ba6b1754f8ac3fec6ae3da79d71434b727, runtime b1bf2026, [kit UX gate](https://github.com/DanilaH/mini-games-kit/blob/80569b47871b21cd8c1eecef3b9b86be7f647aee/docs/visual-preproduction/META_FEATURE_UX_PREPRODUCTION.md). Supersedes UX2/2.1 always-visible opponent tracks, per owner feedback. G3 owner visual acceptance OPEN; G4 production not authorized.
Source IDs guru-star-round/weight/fly/award/retry, guru-star-a and guru-star-b; native evidence Guru4.17 26101374 per #21. Actual live equation scoring and matchmaking presentation are own adaptations, original online participants UNKNOWN. First-ever free entry and continuous wall-clock opponents are owner directions; target30, 1/2/3 weights, fee20, prize50/20/0, two bots and no daily race cap are owner-accepted starting values for playtest, not final release calibration.

## UX/feel contract, candidate v2
Surface | Intent | Presentation | Next action
---|---|---|---
Home | Discover/join | League + Race occupy same two-column strip in existing resume card; states first free, active score, terminal | Continue ordinary board is still primary
Modes | Discover | optional competition tile beneath normal routes | open same admission
First/return invitation | Try optional event | one existing result meta slot; suppressed in collision fixture | Next stays primary
Admission | Know risk | 3 award podium, price, sample weights, offline and absence notice | explicit join or not now
Matching | Anticipation | own avatars/nicknames, strength and two timed reveals; cancel no debit | start after ready frame
Playing | Compare progress | fixed independent Goals/Race touch targets (44px), center current board status; only own stars and progress, no opponent counters outside live details; bottom four core tools| ordinary board/tray/tool input unchanged
Correct example | Earn | after real accepted arithmetic transition, 1 packet ★+N from actual equation to own marker (~300ms); existing wave/stone remains; combine crossings; score update at arrival, no wait for flight | next move immediately
Near finish/overturn | Tension | center message temporarily replaces level status without changing geometry: first/overtaken/regained/near, ~1450ms; terminal priority ~1800ms; no input blocking | keep solving
First finish | Climax/defeat | terminal top strip, stronger pulse and optional coin flight to wallet; preserved board and normal rewards | no modal takeover; explicit details/rematch
Normal field result | Continue | terminal outcome in existing result subtitle + existing rare summary prioritized above other metadata; compact collision groups League/goals/daily into one on-demand row, Next pinned; no second mandatory modal | Next pinned
Home/background/settings | Continuity | opponents wall-clock preplanned progress; freeze first terminal result; missed flights suppressed | resume same in-memory board; no extra fee
Forced ad | Fairness | simulated pause only; production durable handling open | return to board

## Technical bounds
Actual BoardView, engine, markup/CSS, own avatars/alias pool, existing samples and real 605-bank catalog are reused. Prototype uses a few authored legacy boards with real moves, fixed first-success equation receipts per in-memory round. No production writer, no persistent storage, no native SDK, no real analytics/reward, no actual kill/relaunch restore (simulate absence). Opening/closing lab loses all state on reload intentionally. Matchmaking names are fictional, not a claim of real online players. Pacing and XP/rank presentation are fixtures. Partial home/modes/daily/profile and result flows use existing CSS, not full MetaView or all production results; native Phaser decorative canvas omitted. Fee and rewards only in isolated memory. Wall clock simulation is not anti-cheat or authoritative server time. Coin/star flight uses one DOM animation packet per move; actual device vibration/audio/performance unknown. Mobile screenshot and GIF are browser evidence, not phone evidence.

## Run
`npx vite build --config vite.star-race-ux.config.ts` then serve `.test-output/star-race-ux/site` with HTTP; CI artifact includes site, evidence, report and standalone HTML if packager passes. Direct `npm run dev` then /star-race-ux.html also works. Settings icon opens **UX-лаборатория** (test-only controls): density, hide HUD comparison, near win/loss, solve, wall-clock catchup, simulated ad, collision, dark, RU/EN, reduced motion, reset. Use actual drag/tap normally; no forced fixture to test real ease. User tasks: discover first free race; join, solve examples, see star flow/lead; mid-field loss/win, inspect result, continue; exit and return; compare compact geometry and crowded result. Review whether visible tension is sufficient, no overlap or overlarge UI, sound not tiring. CI is scoped to prototype; do not merge branch-only CI routing changes into product.

## Remaining production questions
Actual stars/min by tier, difficulty adaptation, paid/rematch economics/forfeit, eligible mid-board switches/undo/help policy, durable settlement, native ad-time exclusion, full integration and physical feel. Existing G3 owner review mandatory. No ledger parity promotion. KIT IMPACT REUSE.

## UX3 evidence
The dedicated motion trace uses actual tap-to-place on cm-own-01-013 with fixed lab bot due events to show first lead, overtaken, regained and finish. Fixture schedule is not measured human pace. Record baseline with hidden shelf, same puzzle and viewport; 44px independent controls, exact four lower tools, no opponent data on HUD, event geometry, details modal. Goals are fixture presentation, not production quest evaluation; actual Daily lives/optional timer layout, SDK pauses, persistence and native feel remain production/phone work. No full project CI or production merge.
