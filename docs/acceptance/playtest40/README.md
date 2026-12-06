# P2-01 #40 · terminal authority and optional SDK recovery

Baseline: delivered0.5.36/41, PR4 `841d1e7e7719dbea6963460a604bb0018cc77f74`, CI598/46312278274. Candidate0.5.37/42. The full CI for this exact committed tree must be green before #41 acceptance; per-commit run links are maintained in PR4. No intermediate APK is delivered. Runtime b1bf2026 unchanged; #35 PAUSED.

## Reproduction and correction

`baseline-red.txt` records three desired assertions failing on unchanged baseline adapters/controller/session: both formats remain blocked after a genuine matching close when RPC never replies; an admitted SDK failed-before-shown incorrectly writes lastInterstitial=0. These are scripted transport counterexamples, not observed Android incidents.

`createAndroidAdsProvider` now races the validated exact-ID terminal event as a peer completion authority, only after dispatch. First completion owns typed evidence, retires both listeners and request/presentation maps; pre-dispatch, malformed, stale/other-ID events and late RPCs cannot release another presentation. Durable MON-01 request fencing and protocol2/3 consumers remain. Hung/rejected registration is still fenced; admission with no actual terminal/RPC remains blocked. Earned/ACK/replay is independent, including honest queued earned after dismissal.

Native protocol4 adds optional terminal `evidence`: `sdk-failed-before-shown` + failed; `sdk-dismissed` + shown; `sdk-failed-after-shown` + shown-risk. Admission/willOpen still owns input/audio safety, never an impression. Only authoritative failed-to-show before any onAdShown/impression uses existing30-active-second failure retry and leaves lastInterstitial untouched. Shown/dismissed and contradictory failure after shown retain180-second protective cooldown. Legacy payloads decode conservatively. Ambiguous throws after admission do not fabricate close or earnings: wait for an SDK terminal. Token first terminal is immutable; callbacks after terminal cannot revise it or a newer owner. Actual earned remains a separately bound receipt, not a show result.

## Optional loading

Each loading slot has a30s monotonic watchdog, one per current generation. On expiry, fullscreen loaders call documented `cancelLoading()` before retiring the slot and using existing30/60/120s backoff. A failed cancellation quarantines that loader for the owner; no overlapping request/retry storm. Late callbacks cannot install/clear a newer cache. Banner expiry detaches/destroys only the obsolete SDK view while preserving the measured neutral FrameLayout bounds and current geometry; it observes the same bounded retry. No watchdog expires fullscreen admission or an unknown earned receipt.

The public SDK8 initialization guide specifies manual initialize and its completion callback but provides no cancellation/retry contract. Therefore a single **process-scoped** gate permits one managed initialize; loss of callback after30s or a thrown initialization makes custom loading unavailable until process restart. Activity recreation cannot overlap initialize, and stale completion cannot activate a retired generation. A successful global initialization can be reused by a new owner only after its own confirmed privacy choices are applied. This is an explicit vendor limitation, not an invented retry guarantee.

Official SDK8 [interstitial](https://ads.yandex.com/helpcenter/en/dev/android/interstitial), [rewarded](https://ads.yandex.com/helpcenter/en/dev/android/rewarded), [initialization](https://ads.yandex.com/helpcenter/en/dev/android/quick-start), [API reference](https://doc-static.yandex.net/src/support/RSYA-RMP/mobile-ads/ru/sdk8/javadoc/index.html), reviewed30.11.2026. Retain the official `setAdEventListener(null)` terminal cleanup. A callback already queued before detach is regression-tested; whether SDK invokes onRewarded after the listener was actually detached is **UNKNOWN**, not proven by a queued fake callback. No production callback is fabricated.

## Evidence and preserved gates

- `tests/playtest40.test.ts`:13 actual adapter/controller/session cases, both formats, hung/rejected RPC/reconciliation, stale/malformed/pre-dispatch, opened/no-terminal beyond deadline, exact first terminal, next owner, receipt replay/reload, additive modal/background, wallet/Undo and30/180 policy.
- `Playtest40Test`:14 pure owner/token/load/init JVM cases; old15 DemoAdapter cases retained. `local-jvm.txt`:29 PASS with Java21, not Android SDK execution. Full Gradle CI compiles the actual typed8.7.0 provider.
- `tools/playtest40-browser.mjs`:7 packaged UI fault/outcome scenarios; `browser-report.json` records actual Next/input/receipt/eligibility/listener retirement through scripted native protocol4. No fake SDK runtime claim. Previous protocol2/3, #30–39, UI matrices and605 uniqueness/Reveal/Explain suites retained in full CI.
- `playtest536-web.zip`:all36 exact public entries from stable-signed delivered APK754b10…; four actual executable migrations add to53 historical updates. Same-signature physical Android install/update is a separate #43 gate.
- MON27 invariant projection remains729 source IDs/status/comparison,34 contracts and2 availability flags. No source IDs added or donor parity promotion. Existing first5/180/120/420/30, once-per-result reservation, +1hint/+1life, help debit, saves/CAS/receipts and art stay unchanged. Yandex8.7.0/AppMetrica8.6.0/three demo IDs pinned; production guard closed.

**NOT RUN:** actual Android SDK init/load/paint/impression/fullscreen/reward/terminal callbacks, native input/audio return, physical feel and same-signer installation. Browser/JVM/static APK checks do not establish these. Final P2 delivery includes a single stable-signed candidate and explicit #43 phone checklist if no runner is available.

KIT IMPACT: CANDIDATE correlated terminal outraces hung RPC; admission versus presentation evidence. REUSE existing lease/receipt/blocker contracts. No shared extraction/runtime update without independent consumer/device proof.
