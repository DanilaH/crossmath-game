# Audit #63 — 0.5.65 / 70

Base: c2a04f21a601fa6ed3c4ec1872cff6715e513303 (0.5.64 / 69). Runtime unchanged. No prices, opening thresholds, rewards or drag gain changed.

## Android baseline #753
- Hint coins: emulator reports PASS at 60/0, 59/0, 60/1, including durable readback and cold restart.
- Fullscreen: interstitial shown, SDK dismissal not observed. Do not infer that the app itself failed to resume.
- RC62 upgrade: durable before/after save hash identical; subsequent interstitial did not dismiss. Right-edge skip glyph in captured timeout frame was outside prior detector. Detector now checks the full observed glyph and still requires the SDK callback.
- Rewarded: stopped on initial help opening after closing Resources; final capture has game board and help button. Retry only when board is still foreground and modal not present. Cause of the lost tap is not established. Rewarded-restore was PASS.
- Upgrade: ADB device disappeared before report; no game-level conclusion.

## Changes and verification
A02 focus title, reset dialog scroll, preserve shelf position; browser repeated-open checks. A03 defer proof publication while finger is down, keep Reveal available while preparing; retain exact paid-receipt checks. A04 candidate Home chooses existing Modes tab, preserves attempt. A05 remaining wins and locked entry labels; first achievement prompt. A06 race entry / collapsed rules / matching after eligible mode selection. A07 initial league rule and countdown. A08 free retry and return to selected date. A09 feature trophy or league rise ahead of other detail; retain rewards and race podium. A10 explicit last-action save error and retry/reload labels. A11 renamed Undo; unchanged drag path. Existing guards and tests retained; updated expectations for changed navigation and labels.

CI required before claiming acceptance. Android screenrecord captures actual interstitial return/next move and coin payment; only a recording covering the verified final state is eligible for delivery. Real cancellation, all compact-layout paths, and physical-phone feel remain to be verified. Browser evidence is not physical-device evidence.

KIT IMPACT: long-dialog acceptance must capture initial title/top content without manual scrolling, prove bottom CTA reachable, close/reopen and verify originating scroll position.
