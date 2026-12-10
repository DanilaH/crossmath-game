**№64 · REUSE.** Применён [GameKit #166](https://github.com/DanilaH/mini-games-kit/pull/166) в [контракте оформления Android](acceptance/issue64/README.md). Runtime закреплён на `b1bf2026`.

> **№56.** Из [Solitaire PR #263](https://github.com/DanilaH/asoc-solitair/pull/263) переняли запуск Yandex Ads при загрузке нативного плагина. Защитные настройки выставляются до вызова SDK. Crossmath использует существующие правила загрузки, размещения баннера и доставки квитанций. Проверки обновления и SDK ведём на [одном APK](acceptance/playtest56/README.md). Runtime `b1bf2026eda7dd68a5ccbc883946191e03d235af`.

# Kit adoption matrix

Runtime is pinned to `b1bf2026eda7dd68a5ccbc883946191e03d235af`. The earlier interstitial pilot used guidance `469928d03f4bae5053e23db26e82187bedbc252e`. P4 uses the reviewed [PR 161](https://github.com/DanilaH/mini-games-kit/pull/161) and exactly [PR 162 revision 29ddd288](https://github.com/DanilaH/mini-games-kit/tree/29ddd2881b941575b163d13358757331f8cecc50) for visual and release checks, with a separate checkout for the tools.

P4 applies [Android Release Acceptance](https://github.com/DanilaH/mini-games-kit/blob/29ddd2881b941575b163d13358757331f8cecc50/docs/ANDROID_RELEASE_ACCEPTANCE.md). The current demo build uses a persistent measured native Yandex banner sibling under the root's safe-area owner. See [#52 banner and foreground](acceptance/playtest52/README.md), [#53 pointer latency](acceptance/playtest53/README.md), [#54 result and transfer](acceptance/playtest54/README.md), [#55 League return](acceptance/playtest55/README.md) and [P4 acceptance](acceptance/p4-final/README.md).

P4 recorded exact APK payload parity across signers, Android USER upgrades from P3, creative visibility, demo SDK impressions and exactly-once receipt recovery after the process stops. The project's acceptance record links the evidence for each stage. [P4 evidence](acceptance/p4-final/README.md#артефакт-и-свидетельства).

| Contract | Choice | Consumer boundary |
| --- | --- | --- |
| Android Phaser/Capacitor bootstrap | REUSE | Portrait, own provisional package, native AtomicFile KV/Back/lifecycle/insets and release checks |
| JsonStorageRepository / StorageAdapter | REUSE | Crossmath codec, one root snapshot, backup, revision/readback/quarantine are local policy |
| GameplayActivityCoordinator | REUSE | Additive external blockers; user/modal reasons separate. Only user pause persists |
| Native Banner Placement / Foreground Transition | REUSE | Persistent native sibling and safe area owner, scene transition gates, exact SDK draw and actual impression evidence in separate scenarios |
| Performance Playbook / Pointer Session | REUSE | Frame-coalesced drag projection and actual durable acknowledgement measurement. Hit geometry and puzzle commit remain Crossmath-owned |
| Stable Progress UI / Visual Audit / Value Transfer | REUSE | Compact victory layout, separate coins and XP, skip-safe rank transition, and one result-to-League return bound to the committed attempt |
| Android Release Acceptance | REUSE | Compare the P3 payload in place in the isolated CI signer, test optimized P4 payload on USER Android, verify the one owner APK after signing with the pinned test certificate |
| OwnedDomMotion | REUSE | Cancel-safe return presentation; board owns hit geometry and command acceptance |
| OneShotPlayer | REUSE | Own sampled OGG/WAV cues from #38; decoded sample buffers, one priority cue, bounded voices, no stale playback queue |
| StartupTimeline / density / destroyRenderer | REUSE | Actual first Phaser frame, semantic DOM board, quiet canvas underlay, dirty painting |
| DurablePendingTransactionSession | NOT APPLICABLE | No random staged resolution: attempt, debit, progress and receipt are one deterministic atomic root replacement |
| RevisionSnapshotQueue | NOT APPLICABLE to commands | Never coalesce accepted commands/help/rewards. Periodic time checkpoints are separate |
| DurableReceiptQueue | REUSE | Reward events settle through the single session writer before acknowledgement. Exact-target policy is local. |
| ActionInterstitialGate | REUSE | The shared gate manages one deadline and durable request reservations. Crossmath supplies its active-time clock, win count and policy. |
| Calendar day / tier progress | REUSE | `calendarDayIndex`, `isCalendarDay`, `getTierProgress`; own IANA/effective-day policy, dated receipts and immutable puzzle assignment |
| Hint budget | LOCAL POLICY | Explicit 60 coins/credits, no generic free-hint budget |
| Yandex web SDK | NOT APPLICABLE | Android is not the web SDK. Later web port requires another adapter |
| App-owned typed product measurements | CANDIDATE | #42 schema/receipt and callback seams; shipped custom telemetry is no-op, only QA passes a collecting sink. No kit extraction or donor transport parity |
| Gameplay, proof, content, economy | LOCAL POLICY | Specific Crossmath rules; no common extraction justified |

Routes: new repository/architecture and approved UI/input/feel. Read pinned API, setup, UX & Art System and UI Motion. Reference is the owner's own HTML v0.10 and field-12 images, not an unobserved claim about competitor APK runtime.

KIT IMPACT: **REUSE**. No kit changes or new shared API proposed. Intrinsic-width correction belongs in this consumer's board layout.

D routes: Calendar/Tier Progress and UX & Art System/Stable Progress UI. Applied action hierarchy to saved-game/today/campaign priority, actual 48px controls and wrapping names in the 320px album; evidence in `evidence/meta-d/`. Reused day/tier primitives, atomic writer and additive navigation blocker. Crossmath mission reachability and reward policy remain consumer code; no upstream extraction proposed.

E1 KIT IMPACT: **REUSE** existing atomic writer, additive activity/navigation blockers and DOM/input controls; score/run/achievement rules remain local. Pinned UX & Art System applied to explicit Submit, neutral pre-submit state, separate record categories, partial-history labels and a bottom action reachable before scrolling at four viewports; evidence in `evidence/endless-e1/`. No new kit API, motion or art direction, and no pin change.

E2 KIT IMPACT: **REUSE** DurableReceiptQueue for external reward delivery plus additive activity reasons. E2 initially used a local confirmed-display and active-time policy. The later interstitial pilot uses the shared gate with the same active-time clock. See ACCEPTANCE_E2_2026-11-19.md for the native contract and tested cases.

Historical checkpoint MONETIZATION #27 / isolated #14 (0.5.26/31): **KIT IMPACT REUSE** pinned b1bf2026 ActionInterstitialGate and DurableReceiptQueue with outcome-keyed envelope, app-owned GameSession writer and native durable journal. The native provider was Unconfigured at this checkpoint. [Proof and SDK limits](acceptance/monetization27/README.md).
