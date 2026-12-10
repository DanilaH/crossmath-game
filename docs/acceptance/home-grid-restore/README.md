# Home layout regression — 0.5.68 (73)

Owner identified lost Home grid after review of 0.5.67. Cause confirmed by diff f4827f9 (post-0.5.58 RC62 polish): separated Daily and Workshop into one-column rows at every height; moved competitions out of resume card; reduced preview height globally. The pre-regression reference is 3c62c07 (UX61) and shipped 0.5.58 (63), CI 47069259045, not a new mockup.

Restore the earlier paired composition when usable viewport is at least 360×681 CSS px (including actual native banner reservation). Competitions inside resume card, goals on own row, Daily + Workshop paired beneath, old preview height. Keep compact priority stack exactly for smaller viewports. Same action nodes are reparented only on breakpoint changes; focus retained, no duplicated business logic. Preserve #63 labels, navigation and state. Roomy League receives full-width join action; compact join remains beside countdown. No economy, content, runtime or signing policy changes.

0.5.69 (74) caps preview height near the 681 CSS px boundary so both paired tiles clear the bottom tabs. The original preview rule applies once the viewport has enough vertical room.

`tools/home-grid-browser.mjs` covers both sides of the breakpoint, the minimum height after 50 px banner reservation, and an 800 px tablet with the banner reservation. The twelve viewport/banner combinations cover both languages and locked/unlocked states. Resize checks preserve focus and save identity. The matrix runs against the web build and the web payload extracted from the APK. Physical phone acceptance is separate.

KIT IMPACT: candidate general responsive acceptance criterion: preserve prior grid on spacious viewports while introducing constrained fallback. No shared runtime change.
