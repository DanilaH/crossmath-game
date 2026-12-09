# Home layout regression — 0.5.68 (73)

Owner identified lost Home grid after review of 0.5.67. Cause confirmed by diff f4827f9 (post-0.5.58 RC62 polish): separated Daily and Workshop into one-column rows at every height; moved competitions out of resume card; reduced preview height globally. The pre-regression reference is 3c62c07 (UX61) and shipped 0.5.58 (63), CI 47069259045, not a new mockup.

Restore the earlier paired composition when usable viewport is at least 360×681 CSS px (including actual native banner reservation). Competitions inside resume card, goals on own row, Daily + Workshop paired beneath, old preview height. Keep compact priority stack exactly for smaller viewports. Same action nodes are reparented only on breakpoint changes; focus retained, no duplicated business logic. Preserve #63 labels, navigation and state. Roomy League receives full-width join action; compact join remains beside countdown. No economy, content, runtime or signing policy changes.

Verification: tools/home-grid-browser.mjs checks seven viewport/banner variants × two languages × locked/unlocked plus resize, actual hit geometry, ordering, full card widths, text bounds, navigations, and save identity. Runs in normal and packaged-browser CI. Local Chromium navigation is blocked by administrator in current environment; source review is not a measured visual pass. Do not claim final device acceptance until observed candidate evidence.

KIT IMPACT: candidate general responsive acceptance criterion: preserve prior grid on spacious viewports while introducing constrained fallback. No shared runtime change.
