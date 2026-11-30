# P3 #45 · touch tray to grid

Baseline 0.5.40/45, verified web payload from the delivered APK. Candidate 0.5.42/47. A touch on a tray piece paints the ghost immediately at the lower edge of the clipped grid. Vertical travel has fixed gain per gesture (1.8 ordinarily), the horizontal gain is 1, and the rendered centre is the drop resolver input. The eight-pixel threshold applies to a deliberate command. A tap selects. Board pickups retain their source-centred geometry and direct movement. Mismatched or cancelled pointers cannot issue a command.

[Before trace](before.json) · [After trace](after.json). Eight viewport/banner combinations executed against packaged Chromium with actual touch events. Earlier PT34 kept all 48 scenarios and uses an independent inverse for the new mapping. Device accuracy and human feel remain open. Hover identity, Undo, multiple pointers and persistence faults remain exercised.

KIT IMPACT: CANDIDATE after physical confirmation and another consumer.
