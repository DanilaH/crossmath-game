# Native integration health candidate — 2026-12-30

Base release/rustore d1c3f23a4a44c2f0c090f26d5b0f65b859b0d32c; published-source Code79 b6c8866a6ae57c0deaf9aad9ee0e38fc7b373d56. This candidate changes no version, production credentials, advertising format/cadence, analytics consent default, or store listing. Do not publish without exact production acceptance and owner decision.

## Boundaries

- Analytics consent is persisted, voluntary, OFF by default. An unknown or failed native preference is not consent. Failed revoke fails closed at the game-event sender; native suspension is attempted, not asserted when transport/SDK fails. No backfill of events while disabled. New native generation retires the old observer; a transient same-generation break invalidates pending hashes and degrades measurement coverage to unavailable, without repeating already observed startup/dedup keys.
- SDK init and adapter readiness are distinct from consent and real traffic. The local adHealth snapshot only reads owner-lifetime bounded statuses and counters. It does not schedule requests, load/show ads, assign rewards, transmit or persist events. Banner counters aggregate sticky and inline; view attachment is not an impression; SDK load attempt/results are not network receipt or revenue.
- Package linkage: verified three slot identifiers in signed Code79 all match the expected RСЯ *application page*. Specific format mapping remains unverified. No raw identifiers or keys here. Production cloud delivery, exact current SDK account binding, actual install/initial-launch count, per-format production request or impression remain unproven.

## Evidence gates

1. Typecheck, targeted synthetic observer tests, full app/kit suite, and store-release web build with exclusions.
2. Local packaged store-release mobile UI on 320 and 390 px, only mock Android bridge and outbound network blocked: unset/default off; bridge error/retry; explicit opt-in then failed withdrawal, retry and verified OFF on reload; touch target >=44 px.
3. Android debug/releaseCheck compile/JVM tests and actual demo SDK scenarios on existing disposable runner. Do not interpret demo callback test as production impressions or revenue. Retain categorical local evidence, no secrets.
4. Separate verified production signer/package/ad blocks + consent check. Real cloud linkage and genuine monetization verified only through authorized controlled delivery and actual reports. Do not create artificial production impressions or click ads to generate revenue.
