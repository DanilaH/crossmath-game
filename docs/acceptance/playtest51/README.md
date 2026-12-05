# P3 #51 · Crossmath 0.5.48 / 53

This demo candidate uses the current project package and stable test signer. Yandex Mobile Ads 8.7.0 and mandatory AppMetrica 8.6.0 remain pinned. Only the three existing public demo IDs are configured. Production stays closed, custom telemetry delivery stays disabled, and no store is involved.

## Actual product routes

| Placement | Trigger and authority |
| --- | --- |
| Gameplay sticky | Playing beneath the tools. The native sibling reserves SDK-measured space. No visible slot during background, menus or fullscreen. |
| Interstitial | Deliberate Next, after five different wins. New shown intervals use 60 active seconds. Import the prior deadline at 180 seconds, retain the 30-second retry and the earned extension of 120 capped at 420. No forced video after accepting the optional victory offer on the same receipt. |
| Help video | Help → one hint credit. Apply is separate. The 60-coin path remains available. |
| Daily continuation | Out of lives → one life on the eligible saved attempt. The free restart remains. |
| Victory video | Optional 3× base coin offer on a first unique Campaign/Free win after five wins. Award +2× the base from the saved target. Next stays available during the result sequence. |
| Resources video | Open the wallet or Settings → Resources. Separate +10 coins once per request day and +1 hint credit. Pending blocks a second lease. No-fill or close consumes no daily cap. |
| Resources inline | Own adaptive inline candidate, beneath the offers. Independent native SDK view, size and generation. A background save write blocks reward input while the visible slot stays eligible. Attach the measured native slot before requesting the creative. Suppress sticky while resources is open. Skip insufficient bounds and suspend during scroll, touches, background and fullscreen. |
| Privacy | Ordinary Settings entry and on eligible demo offers when choices are missing. Save explicit age and data choices before SDK initialization. |

An approved demo request must reserve its immutable target before calling the native provider. Only SDK earned enters the durable reward journal. Commit pays through GameSession CAS; ACK follows commit. A duplicate, wrong profile, late conflicting same-day reward, ordinary close or no-fill cannot create a second grant. The new store kinds and victory policy coexist with all older kinds and the lab policy. The result cooldown honors protocol 4 terminal evidence and preserves the previous deadline. Shown, impression and earned remain separate SDK observations.

## Evidence

- [Commercial scope](commercial-scope.json) records the baseline and original builds, evidence and candidate comparison by ID. It includes tickets, Battle, ineffective routes, paid No Ads/Premium/IAP and remote policies. Original live result and Store payout, remote cadence and MREC scene/size are UNKNOWN.
- The exact 729-row pinned inventory and consumer ledger pass the kit's verifier. Physical success requires actual SDK logs and a captured device state. The 101-row commercial extraction preserves previously recorded status/comparison.
- Run `node tools/playtest51-browser.mjs` on the packaged RC for UI and exact save transactions with scripted callbacks. Run `npx vitest run --mode release-candidate tests/playtest51.test.ts` for deadline migration, duplicate/late receipt, day rollback, invalid amount, CAS failure and profile boundary.
- Cadence [script](../../../tools/playtest51-cadence.mjs) is synthetic. For 3 and 6 wins both delays predict 0 and 1 shows respectively. For 12 evenly spaced wins in 10/20 minutes, 60 seconds predicts 4/7, compared with 2/4 for 180 seconds. The scenario assumes every eligible request is shown and no earned extensions.
- The CI Android job attempts an isolated USER emulator and actual SDK callbacks. Its report distinguishes missing boot/setup, missing callbacks, observed shown, impression, earned and dismissal. The ephemeral CI artifact has the same executable entries as the verified stable-signed delivery once the digest comparison passes. Physical-phone sound, vibration and ad creative UX remain separate.
- The user can reproduce the device checks in `PHONE_CHECKLIST_RU.md`.

KIT IMPACT: reuse request/earn/CAS/ACK, exact native terminal evidence and measured layout. Keep demo cadence, positions and grant values in Crossmath.
