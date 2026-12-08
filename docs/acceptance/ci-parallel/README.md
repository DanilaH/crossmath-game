# CI parallelization (infrastructure only)

Baseline: 2617e6f9635e8971def968942c0c068f93b8b84a / CI #754 (45m36s wall, host 45m31s, APK 3m17s, last native job at 9m19s, ~102.5 total runner minutes). CI #753: 62m45s wall, sequential RC block 33m25s.

## Architecture

One full CI per package. Static/model checks, current web input preparation, historical preparation and Android build start independently. Twelve isolated web groups; standard and RC builds, League/meta fixtures prepared once; laboratory modes still built separately. Historical source-derived executable/fixture archive cached only under exact generator, dependency lock, archived web ZIP, Node/npm, OS/arch key. A cache hit replaces historical preparation, not migration tests. No private kit tarball or credentials in npm download cache. Fresh current-source artifacts verified by SHA-256 and source. Each group records every command and duration. Final host checks all group results and exact command reports, 720 unique board/layout cases plus four delayed-layout probes. Acceptance requires host, Android build, packaged web and native matrix success.

Twelve independent native scenarios preserved; manual choice also includes system-ui and previously missing rc62-upgrade. Full and targeted checks share registry, runner and cleanup. Every test uses one verified APK and fixture; old APKs verified by original digest and parity. No signing, SDK policy, gameplay, version or runtime pin changes. Evidence names distinguish attempts, APK bundle name remains unchanged.

## Historical native archive

Three original bundles verified and backed up in the owner's Library "Crossmath CI Baselines". Game repo is public; no APK or credential committed to it. Cache is not durable storage. For automatic read after original CI retention expires, put the three named ZIPs in an approved private archive repository release, set CROSSMATH_BASELINE_ARCHIVE_REPO and optionally CROSSMATH_BASELINE_ARCHIVE_TAG (default crossmath-ci-baselines-v1), configure read-only Contents BASELINE_READ_TOKEN. Otherwise use original frozen artifact IDs. A missing/mismatched artifact fails rather than rebuilding and calling it identical. No archive repo, release or token has been created.

## Baseline failures are not bypassed

#754: compact League profile target clipped; 320x430 banner board geometry failed; interstitial dismissal absent; banner runner unavailable. These remain separate product/SDK/runner issues. RC62 race browser test expected extra Match step; #63 goes directly to matching, so verify entry cost before mode selection and enabled Start afterward, keeping no-debit and parked-save assertions.

## Acceptance

Compare exact same application source with original #754: actual wall time, runner-minutes, all group/command results and source parity. Full green cannot be claimed while pre-existing game/SDK gates fail. KIT IMPACT CANDIDATE; promote generic CI isolation/coverage protocol after measured run, not runtime upgrade.
