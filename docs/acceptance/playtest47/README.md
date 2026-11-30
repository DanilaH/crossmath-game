# P3 #47 · certified early campaign

Candidate 0.5.44/49. Replaces the historical #35 proposal. The first five IDs stay identical. The new route contains 240 IDs, 90 Easy / 45 Normal / 70 Hard / 35 Expert. First Hard L7, first Expert L12. L6 has open terms in multiplication and division. First six cover all four operations. Each three-board window at L6–20 includes a division board. Verify the frozen files with `node tools/campaign47-manifest.mjs`. The generator ran independent uniqueness and verified Explain through completion for all 605 existing boards. The 240 IDs use existing content and payouts.

Base coins and XP move earlier, from 230 to 280 through L20. Full-route base coins and XP stay 3850. Profile migration freezes completed positions, the issued field and the minimum old prefix needed by the unpaid quest witness. The writer commits the plan once. Existing receipts, goals and in-progress layouts retain their identity.

[Migration report](migrations.json) covers all 241 cursor positions for each old content version. Four content-v2 cases retained the old route because the selector could not construct the entire certified suffix at cursors 128, 129, 134, 135. They are explicit legacy fallbacks. The plan also fails closed for an inconsistent historical issued field or witness. Restore of a representative issued quest retained all three old witness offers and their prerequisites, without a new grant.

[Browser route](route.json) records first 15 fields reached by real touch in a packaged Chromium session. [Executable update](historical-540-update.json) replaced the exact web payload of the signed 0.5.40/45 APK at the same origin after seven wins and a move on the next field. The issued ID, placement, profile and receipt history survived. Physical difficulty and native installation are separate checks.

KIT IMPACT: REUSE deterministic selection and versioned campaign identity.
