# P3 #44 · immersive window and stable board

Baseline [0.5.40/45 @475bd511](https://github.com/DanilaH/crossmath-game/commit/475bd511afa44f9910775ef65e5ae9f997690c42), [CI610](https://github.com/DanilaH/crossmath-game/actions/runs/46408779864). All 34 executable web files used for baseline characterization match the delivered signed APK. Candidate 0.5.41/46.

- Native owns safe content insets. The desk paints behind the inset bounds. Transient system bars overlay the window. The game reapplies immersive mode to its own window on focus, resume and configuration changes. The system swipe remains available. The WebView and native ad sibling share one inset owner.
- Baseline packaged Chromium with scripted native bridge, 65.5 s: 32 unchanged availability polls, 5 acknowledged checkpoints, 816 play-area mutations, 15 token disabled writes, one sampled token foreground color. This reproduces unnecessary rewrites, not the intermittent white number observed by the owner. Its exact physical trigger is unknown.
- Provider readiness changes refresh the ad controls, banner intents and help availability. Banner acknowledgements remeasure geometry. Unchanged readiness keeps presentation stable. Background checkpoints use the existing writer and postpone while a pointer owns a gesture. The clock updates only changed seconds. The calendar refresh preserves unsaved active time.
- Hub content scrolls between the persistent header and navigation. Root tabs retain content scroll and focus without shifting the viewport. Real board commands still patch cells and trays from acknowledged state.

Run `node tools/playtest44-browser.mjs` against the packaged RC. Its report and PNGs are in the project CI UI artifact. Source alteration hashes preserve the prior guard chain. Android immersive/gesture nav/three-button/cutout and actual SDK-window return require a running Android device. A future retest should capture the owner's exact keyboard/navigation mode and a frame trace if white digits recur.

KIT IMPACT: REUSE Solitaire immersive and safe area approach. Stable-render check is a candidate for reuse in another game.
