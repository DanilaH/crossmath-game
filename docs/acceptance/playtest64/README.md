# 0.5.64 — paid hint readiness and horizontal tray drag

Baseline: 0.5.63 (68), 22ccfcb19389f8af05f53b25f817f72f9df1936a. Owner playtest: exact 60/59 coins and credit priority; near-cell accuracy and travel toward both distant board edges.

Root cause from source: direct reveal is prepared synchronously, but the primary action previously waited for the explanation outcome. Explanation search also ran on the UI thread. A background checkpoint finishing with renderTime only could leave the displayed disabled state stale. Keep transaction and prices unchanged. The reveal route is immediately usable when legal; an already-ready proof is still used. Worker failures/timeouts cannot disable a legal reveal. No changes to Endless policy.

Horizontal gain uses a smooth integrated ramp, starts after half a cell pitch, and scales with directional reach from the captured origin. No velocity accumulation or inertia. Vertical mapping and target hysteresis unchanged.

Verification entrypoints:
- tests/playtest34.test.ts: geometry and monotonicity.
- tools/playtest64-browser.mjs: held proof worker; 60/59/credit; exact receipt, reload; both directions, near targets, actual touch dispatch, stop and placement. Also executed against packaged APK web in P4 audit.
- CI native hint-coins scenario: actual Android emulator UI with independent durable save inspection (offline), three balances and process restart.
- Physical phone: NOT RUN at implementation; owner checks both directions, near target, stopping and comfortable reach. Do not infer tactile feel from browser or emulator.
- Hosted tests/build: pending at commit time. Inspect CI evidence before claiming PASS.

KIT IMPACT: project-local UI/feel correction, no shared runtime changes. No new generic framework behavior established.
