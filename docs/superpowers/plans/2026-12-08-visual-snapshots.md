# Visual snapshots on the emulator: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `pnpm snap` boots a dedicated headless emulator and a throwaway dev stack, signs the dev-variant app in for real, screenshots every area at font scale 1.0 and 1.3 (plus a few shots with animations on), and diffs them against committed baselines with a text summary and an HTML report.

**Architecture:** Bash orchestrates (`apps/mobile/snap/snap.sh` plus small `lib/*.sh` files: emulator, stack, build). TypeScript run with `tsx` does the parts worth testing: a pure fixture builder (validated against `@ow/shared` schemas) with a thin loader that pushes it through the sync API, and a pure diff/report module with a thin CLI. Maestro YAML flows drive the app; every flow resets the pinned clock first and leaves the data as it found it, so a single flow can reuse a warm emulator and stack.

**Tech Stack:** Android emulator (Google APIs x86_64, API 37) + adb, Maestro CLI (pinned), Docker Compose (project `ow-snap`), Expo prebuild + Gradle `assembleRelease` of the dev variant, Node 24 + `tsx`, `pixelmatch` + `pngjs`, vitest (`apps/mobile/test/*.test.ts`), ImageMagick (one-off placeholder photo).

**Spec:** `docs/superpowers/specs/2026-12-08-visual-snapshots-design.md`

## Global Constraints

- Never touch the owner's setup: not `./data`, not the dev stack's containers, not the `Medium_Phone` AVD, not the owner's phone. The snapshot emulator is AVD `ow-snap` on console port 5560 (adb serial `emulator-5560`); every `adb` call passes `-s emulator-5560`.
- Pinned values live in one file, `apps/mobile/snap/lib/env.sh`, and nowhere else:
  - `SNAP_AVD=ow-snap`, `SNAP_SERIAL=emulator-5560`
  - `SNAP_IMAGE='system-images;android-37.0;google_apis;x86_64'` with its revision recorded in `SNAP_IMAGE_REVISION` (setup fails if the installed revision differs)
  - `SNAP_NOW_ISO=2026-06-15T10:00:00+02:00` (a Monday), `SNAP_TZ=Europe/Warsaw`, `SNAP_LOCALE=pl-PL`
  - `SNAP_MAESTRO_VERSION` (latest release at build time, pinned)
  - `SNAP_USER=alice`, password `dev-password`
  - `SNAP_PASSES="font-1.0 font-1.3 anim"`
- The app lock stays off in every flow. No flow may open the PIN setup. The Security screen is captured with the lock off.
- Flows never save, delete without undo, or change settings: they open sheets and cancel them, so the data after any flow equals the fixture. The warm single-flow mode depends on this.
- Fixture data only. No real names, weights or photos anywhere in `snap/`.
- No app code changes, except adding `testID` props where Polish text can't find an element.
- Shot names are `<flow>-<shot>` (kebab case). Baselines: `apps/mobile/snap/baselines/<pass>/<flow>-<shot>.png` (committed). The last run: `apps/mobile/snap/out/` (gitignored). APK cache: `apps/mobile/snap/.cache/` (gitignored). Stack data: `apps/mobile/snap/.stack/` (gitignored).
- Commands from the repo root: `pnpm snap:setup`, `pnpm snap [flow]`, `pnpm snap:update`. Checks: from `apps/mobile` run `pnpm test` and `pnpm typecheck`; from the root run `pnpm lint`.
- Log decisions and anything the owner must check in `docs/brainstorm.md` (dated line).

## Review Focus

- **The owner's dev stack is running** (ports 8080/3000 taken): `pnpm snap` must stop before doing anything else, name the cause and the command to stop the dev stack, and never stop it. Test: Task 2, Step 4.
- **Relative times drift during a run** ("12 min temu" turns into "14 min temu"): the clock is reset to `SNAP_NOW_ISO` before each flow, and the fixture never puts entries within 60 minutes of the pinned time. Tests: the fixture test in Task 3 and the double-run check in Task 7.
- **The baseline folder is empty or a flow is new**: every shot is reported as `new`, the exit code is 0, and `snap:update` creates the folders. Test: Task 5.
- **The image changes size** (a different AVD or a status bar change): the shot is reported as `size` with both sizes, not a crash in pixelmatch, and the exit code is 1. Test: Task 5.
- **The warm state is stale** (the emulator was rebooted, the stack is gone, the APK was rebuilt, or the app was signed out): the single-flow run falls back to a fresh start and says so, instead of failing on a sign-in screen. Test: Task 6, Step 5.

---

### Task 1: Setup and a prepared emulator

**Files:**
- Create: `apps/mobile/snap/snap.sh` (entry: `setup | run [flow] | update`; this task does `setup` and a hidden `device` subcommand for checking)
- Create: `apps/mobile/snap/lib/env.sh`, `apps/mobile/snap/lib/setup.sh`, `apps/mobile/snap/lib/emulator.sh`
- Modify: `package.json` (root scripts `snap`, `snap:setup`, `snap:update` → `apps/mobile/snap/snap.sh …`)
- Modify: `.gitignore` (add `apps/mobile/snap/out/`, `apps/mobile/snap/.cache/`, `apps/mobile/snap/.stack/`)

**Interfaces:**
- Produces (shell functions, sourced from `lib/`):
  - `snap_setup`: installs Maestro `$SNAP_MAESTRO_VERSION` to `~/.maestro` if missing or a different version, runs `sdkmanager "$SNAP_IMAGE"`, and creates the `ow-snap` AVD if missing (`avdmanager create avd -n ow-snap -k "$SNAP_IMAGE" -d pixel_6` with `hw.lcd.density=480`, `hw.lcd.width=1080`, `hw.lcd.height=2400` in its `config.ini`, which gives 360 dp). Safe to run again.
  - `snap_check_tools`: fails with one line per missing piece (`maestro`, the image, the AVD, `docker`, `jq`, `magick`) and "run pnpm snap:setup".
  - `emulator_boot`: starts the AVD headless if `emulator-5560` isn't booted (`-port 5560 -no-window -no-audio -no-boot-anim -no-snapshot-save -gpu swiftshader_indirect`), waits for `sys.boot_completed`, runs `adb root`.
  - `emulator_prepare <font_scale> <animations:on|off>`: `auto_time 0`, `auto_time_zone 0`, timezone `$SNAP_TZ`, locale `$SNAP_LOCALE`, `settings put system font_scale`, the three animation scales (0 or 1), status bar demo mode (clock `1000`, battery 100 not charging, wifi full, no notifications), `adb reverse tcp:8080 tcp:8080` and `tcp:3000 tcp:3000`, then `emulator_set_clock`.
  - `emulator_set_clock`: sets the device clock to `$SNAP_NOW_ISO` (as root, `date -u MMDDhhmmYYYY.ss` from the UTC form of the instant).
  - Chrome's first-run screens are switched off once in `emulator_boot` (the `chrome-command-line` file with `--disable-fre --no-default-browser-check --no-first-run` and `am set-debug-app --persistent com.android.chrome`), so the Keycloak page opens directly.

- [ ] **Step 1: Write `env.sh`, `setup.sh`, `emulator.sh`, `snap.sh` and the root scripts**

`snap.sh` uses `set -euo pipefail`, sources `lib/*.sh` relative to its own folder, and has a `device <font_scale> <on|off>` subcommand that runs `snap_check_tools`, `emulator_boot`, `emulator_prepare` and prints the checks from Step 3. GPU: start with `swiftshader_indirect`; Task 7 checks whether it gives stable pixels.

- [ ] **Step 2: Run setup**

Run: `pnpm snap:setup`
Expected: Maestro reports `$SNAP_MAESTRO_VERSION`; `avdmanager list avd` shows `ow-snap`; `Medium_Phone` is unchanged (compare its `config.ini` checksum from before and after). Write the installed image revision into `SNAP_IMAGE_REVISION`.

- [ ] **Step 3: Boot and check the device state**

Run: `apps/mobile/snap/snap.sh device 1.3 off`
Expected output contains:
```
date: Mon Jun 15 10:00:0x CEST 2026
locale: pl-PL
font_scale: 1.3
animator_duration_scale: 0
wm size: Physical size: 1080x2400
wm density: Physical density: 480
```
A second run of the same command reuses the booted emulator (no second emulator process).

- [ ] **Step 4: Commit**

```bash
git add apps/mobile/snap/snap.sh apps/mobile/snap/lib package.json .gitignore
git commit -m "feat(snap): setup and a prepared headless emulator"
```

---

### Task 2: The throwaway snapshot stack

**Files:**
- Create: `apps/mobile/snap/docker-compose.yml` (the same two services as `docker-compose.dev.yml`, paths relative to this file: realm `../../../dev/keycloak/ownweigh-realm.json`, build context `../../..`, data volume `./.stack/data:/data:Z`)
- Create: `apps/mobile/snap/lib/stack.sh`

**Interfaces:**
- Produces:
  - `stack_up_fresh`: `docker compose -p ow-snap -f apps/mobile/snap/docker-compose.yml down -v`, empties `.stack/data` (only that folder), `up -d --build --wait`, then waits until `curl -fsS localhost:3000/api/…` answers (use the server's health or config endpoint).
  - `stack_is_up`: exit 0 when both `ow-snap` services are running and healthy.
  - `stack_check_ports`: exit 1 with a message when port 8080 or 3000 is in use by anything other than the `ow-snap` project.

- [ ] **Step 1: Write the compose file and `stack.sh`**

`stack_check_ports` message, exactly:
```
Ports 8080/3000 are in use (is the dev stack running?). Stop it with:
  docker compose -f docker-compose.dev.yml down
then run pnpm snap again. Nothing was changed.
```

- [ ] **Step 2: Bring it up fresh**

Run: `bash -c 'source apps/mobile/snap/lib/env.sh; source apps/mobile/snap/lib/stack.sh; stack_check_ports && stack_up_fresh && stack_is_up && echo UP'`
Expected: `UP`; `scripts/dev-token.sh alice` prints a token.

- [ ] **Step 3: Check the owner's data is untouched**

Run: `ls -la data/` before and after Step 2.
Expected: identical listing and times; `docker ps` shows only `ow-snap-*` containers were created.

- [ ] **Step 4: Check the refusal (Review Focus: dev stack running)**

With `ow-snap` down, run `docker compose -f docker-compose.dev.yml up -d`, then the Step 2 command.
Expected: the message from Step 1, exit code 1, the dev stack still running (`docker compose -f docker-compose.dev.yml ps`). Then put the dev stack back the way it was before the step (down if it was down).

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/snap/docker-compose.yml apps/mobile/snap/lib/stack.sh
git commit -m "feat(snap): throwaway ow-snap dev stack"
```

---

### Task 3: Fixture data

**Files:**
- Create: `apps/mobile/snap/fixture/build-fixture.ts`
- Create: `apps/mobile/snap/fixture/load.ts`
- Create: `apps/mobile/snap/fixture/placeholder.jpg` (generated once: `magick -size 600x800 gradient:'#cfe3d6-#1F6B45' -quality 85 placeholder.jpg`; no person, no text)
- Modify: `apps/mobile/package.json` (devDependency `tsx`)
- Test: `apps/mobile/test/snap-fixture.test.ts`

**Interfaces:**
- Produces:
  - `buildFixture(ownerId: string, now: number): { records: LiveRecord[]; photoIds: string[] }`. It's pure and deterministic: UUIDv7 ids come from `v7({ msecs, random })` with a seeded PRNG (mulberry32, seed 1), and the built-in measurement types use `builtinMeasurementTypeId`.
  - `load.ts` is a CLI: `tsx apps/mobile/snap/fixture/load.ts`. It gets a token for `$SNAP_USER` by password grant, reads `GET /api/me` for the owner id, pushes `records` with `POST /api/sync/push` in batches that respect the server's push limit (look up the limit in `apps/server/src/sync`), fails if any result isn't `accepted`, then sends `placeholder.jpg` to each id with `PUT /api/photos/:id` and `content-type: image/jpeg`. It prints `fixture: N records, M photos`.

The data set, all relative to `now` (`SNAP_NOW_ISO`):
- **Profile:** height 178 cm, start weight 104.0 kg, start date `now` minus 120 days, goal 85 kg.
- **Weights:**
  - one entry every 2 days at 07:30 local time, from the start date to today;
  - the trend falls from 104.0 to about 92.4 kg, with noise of ±0.4 kg;
  - 3 entries have notes, one of which is longer than 120 characters in Polish.
- **Medication:** one active medication named "Semaglutyd – wstrzykiwacz raz w tygodniu".
  - Schedule: weekly, weekday 2 (Tuesday), 09:00.
  - Dose changes: 0.25 → 0.5 → 1.0 → 1.7 mg, one every 4 weeks.
  - Shots: every Tuesday for 16 weeks, the last on 2026-06-09, sites rotating through `SITES`.
  - The next shot is due tomorrow.
- **Measurements:**
  - types: all 6 built-in keys, plus one custom type "Obwód łydki prawej (stojąc)";
  - a session every 14 days with all 7 values, trending down.
- **Check-ins:** 10 of them, with moods 2 to 5 and two long notes.
  - Side effects include `nausea` (severity 2) and a custom one, "Zgaga wieczorem po większym posiłku" (severity 1).
- **Photos:** one session 30 days ago with poses front, side and back, and one front photo 2 days ago; each is 600×800.
- **Reminder rules:** one `weigh_in` rule, weekly, enabled.
- **No entry within 60 minutes before `now`, and none after `now`.**

- [ ] **Step 1: Write the failing test**

```ts
import { syncRecordSchema, MEASUREMENT_KEYS } from '@ow/shared';
import { buildFixture } from '../snap/fixture/build-fixture';

const OWNER = '0190a000-0000-7000-8000-000000000001';
const NOW = Date.parse('2026-06-15T10:00:00+02:00');

describe('snap fixture', () => {
  const f = buildFixture(OWNER, NOW);

  it('every record is a valid sync record of the owner', () => {
    for (const r of f.records) {
      expect(syncRecordSchema.safeParse(r).success).toBe(true);
      expect(r.ownerId).toBe(OWNER);
    }
  });
  it('is deterministic', () => expect(buildFixture(OWNER, NOW)).toEqual(f));
  it('has the profile, all built-in measurement types and a custom one', () => {
    expect(f.records.filter((r) => r.entity === 'profile')).toHaveLength(1);
    const types = f.records.filter((r) => r.entity === 'measurement_types');
    expect(types.map((t) => t.key).filter(Boolean).sort()).toEqual([...MEASUREMENT_KEYS].sort());
    expect(types.some((t) => t.customName === 'Obwód łydki prawej (stojąc)')).toBe(true);
  });
  it('puts nothing in the last hour or the future', () => {
    for (const t of eventTimes(f.records)) expect(t).toBeLessThanOrEqual(NOW - 60 * 60_000);
  });
  it('last shot is Tuesday 2026-06-09, so the next one is due tomorrow', () => {
    const last = Math.max(...f.records.filter((r) => r.entity === 'shots').map((s) => s.takenAt));
    expect(new Date(last).toISOString().slice(0, 10)).toBe('2026-06-09');
  });
  it('has photos with uploads and long Polish text', () => {
    expect(f.photoIds).toHaveLength(4);
    expect(f.records.some((r) => r.entity === 'weight_entries' && (r.note?.length ?? 0) > 120)).toBe(true);
  });
});
```
`eventTimes` is a small helper in the test file: it picks `measuredAt` / `takenAt` / `at` / `effectiveFrom` from each record.

- [ ] **Step 2: Run it to see it fail**

Run (in `apps/mobile`): `pnpm exec vitest run test/snap-fixture.test.ts`
Expected: FAIL. The module `../snap/fixture/build-fixture` can't be resolved.

- [ ] **Step 3: Implement `buildFixture` and `load.ts`, and generate `placeholder.jpg`**

- [ ] **Step 4: Run the test to see it pass**

Run: `pnpm exec vitest run test/snap-fixture.test.ts`
Expected: PASS.

- [ ] **Step 5: Load the fixture into the stack from Task 2**

Run: `pnpm --dir apps/mobile exec tsx snap/fixture/load.ts`
Expected: `fixture: N records, 4 photos`, exit 0. `GET /api/sync/pull?since=0&limit=1000` as alice returns N live records.

- [ ] **Step 6: Commit**

```bash
git add apps/mobile/snap/fixture apps/mobile/test/snap-fixture.test.ts apps/mobile/package.json pnpm-lock.yaml
git commit -m "feat(snap): deterministic fixture data loaded through the sync API"
```

---

### Task 4: App build and a real sign-in

This task proves the riskiest part from start to finish: Chrome and the Keycloak page on the emulator. Get it working before writing the other flows.

**Files:**
- Create: `apps/mobile/snap/lib/build.sh`
- Create: `apps/mobile/snap/flows/_sign-in.yaml`
- Create: `apps/mobile/snap/flows/_home.yaml` (launches the app and waits until the Today tab is visible)

**Interfaces:**
- Produces:
  - `build_hash`: prints the sha256 of the contents of `git ls-files -co --exclude-standard apps/mobile packages/shared`, leaving out `apps/mobile/snap/` and `apps/mobile/test/`.
  - `build_apk`: prints the path `apps/mobile/snap/.cache/app-<hash>.apk`. It builds only when that file is missing:
    - `APP_VARIANT=development expo prebuild --clean -p android`;
    - then `./gradlew assembleRelease -PreactNativeArchitectures=x86_64`, which bundles the JS and is signed with the debug key;
    - then it copies the APK into the cache and deletes older `app-*.apk` files.
  - `app_install_fresh <apk>`: runs `adb install -r`, then `pm clear pl.ownweigh.app.dev`, then `pm grant pl.ownweigh.app.dev android.permission.POST_NOTIFICATIONS`. It writes the hash to `/data/local/tmp/ow-snap-apk-hash` on the device.
  - `_sign-in.yaml` steps:
    1. launch the app and type `http://localhost:3000` into "Adres serwera";
    2. tap "Dalej", then "Zaloguj się";
    3. on the Keycloak page, type `alice` / `dev-password` and submit;
    4. wait until the Today tab is visible.
    - It takes two shots: `onboarding-server` and `onboarding-signin`.
    - It reads `SNAP_OUT` (passed with `-e`) and saves each shot with `takeScreenshot: ${SNAP_OUT}/<name>`.

- [ ] **Step 1: Write `build.sh` and the two flows**

If the Keycloak fields can't be found by their labels, use `id: username` / `id: password`. Writing the flow so the field gets focus first and then typing into it is fine.

- [ ] **Step 2: Build**

Run: `bash -c 'source apps/mobile/snap/lib/env.sh; source apps/mobile/snap/lib/build.sh; build_apk'`
Expected: a path to an existing APK. A second run prints the same path straight away and doesn't call Gradle.

- [ ] **Step 3: Install, sign in, and land on Today with the fixture data**

First run Task 2's `stack_up_fresh` and Task 3's loader. Then `app_install_fresh`, then `maestro --device emulator-5560 test -e SNAP_OUT="$PWD/apps/mobile/snap/out/try" apps/mobile/snap/flows/_sign-in.yaml`.
Expected:
- the flow passes;
- the `onboarding-*.png` files exist;
- a manual `adb exec-out screencap -p` shows Today with a weight near 92 kg and "Zastrzyk" due tomorrow.

Read that PNG and check it. If Chrome is missing from the image, or its first-run screen still shows, stop and report that. Don't work around it in app code.

- [ ] **Step 4: Commit**

```bash
git add apps/mobile/snap/lib/build.sh apps/mobile/snap/flows/_sign-in.yaml apps/mobile/snap/flows/_home.yaml
git commit -m "feat(snap): cached dev-variant APK and real sign-in flow"
```

---

### Task 5: Diff and report

**Files:**
- Create: `apps/mobile/snap/diff/compare.ts`
- Create: `apps/mobile/snap/diff/cli.ts`
- Modify: `apps/mobile/package.json` (devDependencies `pixelmatch`, `pngjs`, `@types/pngjs`)
- Test: `apps/mobile/test/snap-compare.test.ts`

**Interfaces:**
- Produces:
  - `type ShotStatus = 'same' | 'changed' | 'new' | 'missing' | 'size'`
  - `type ShotResult = { pass: string; name: string; status: ShotStatus; ratio?: number; sizes?: { base: string; current: string }; lookOnly: boolean }`
  - `type RunManifest = { mode: 'full' | 'single'; flows: string[]; passes: string[]; lookOnlyPasses: string[] }`. It's written by `snap.sh` to `out/run.json`.
  - `compareRun(baselineRoot: string, outRoot: string, manifest: RunManifest, opts?: { threshold?: number; maxRatio?: number }): ShotResult[]`. The defaults are `threshold: 0.1` (pixelmatch per-pixel) and `maxRatio: 0.0005` (0.05 % of pixels).
    - It writes diff images to `out/diff/<pass>/<name>.png`.
    - In single mode, `missing` only counts shots whose names start with `<flow>-` for the flows that ran.
    - Shots from `lookOnlyPasses` (the `anim` pass) are compared and shown, but they never fail.
  - `formatSummary(results: ShotResult[]): string`. It writes one line per shot that isn't `same`, such as `changed: font-1.3/today-main (2.10 % pixels)`, `new: …`, `missing: …` and `size: … (1080x2400 → 1080x2340)`. The last line is `N same, N changed, N new, N missing` followed by ` (look-only: …)` when that applies.
  - `renderReport(results: ShotResult[], outRoot: string): string`. It returns HTML for `out/report.html` with relative image paths. Changed shots come first, each with three columns (baseline, current, diff), then new shots, and then the same shots folded away under `<details>`.
  - `failed(results): boolean`. It's true when any result that isn't look-only has the status `changed` or `size`.
  - `updateBaselines(baselineRoot, outRoot, manifest): string[]`. It copies the shots from the last run into the baselines and returns the paths it changed. In full mode it also deletes baselines that the run didn't produce. In single mode it deletes only those of the flows that ran.
  - `cli.ts compare` writes `out/summary.txt` and `out/report.html`, prints the summary, and exits 1 when `failed`. `cli.ts update` prints the paths it changed.

- [ ] **Step 1: Write the failing tests** (they make PNGs with `pngjs` in a temp directory)

```ts
it('identical images are same');                      // status 'same', failed() false
it('one changed block is changed with its ratio');    // 20x20 block on 100x100 → ratio 0.04, failed() true, diff png exists
it('no baseline folder → all new, not failed');       // Review Focus
it('baseline without current shot → missing (full)');
it('single mode only reports missing for flows that ran'); // baseline timeline-x, today-y; run flows ['today'] → only today-y missing
it('different sizes → size with both sizes, failed'); // Review Focus; no exception
it('look-only pass changes never fail');              // anim pass changed → failed() false, summary mentions look-only
it('summary lines and totals');                       // exact string for one changed (2.10 %) + one new
it('update copies shots and removes stale ones in full mode only');
```
Each test gets real assertions for the values in its comment.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm exec vitest run test/snap-compare.test.ts`
Expected: FAIL. The module can't be found.

- [ ] **Step 3: Implement `compare.ts` and `cli.ts`**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm exec vitest run test/snap-compare.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/snap/diff apps/mobile/test/snap-compare.test.ts apps/mobile/package.json pnpm-lock.yaml
git commit -m "feat(snap): pixel diff, text summary and HTML report"
```

---

### Task 6: The orchestrator, passes and warm single-flow mode

**Files:**
- Modify: `apps/mobile/snap/snap.sh` (`run`, `update`)
- Create: `apps/mobile/snap/flows/today.yaml` (the first area flow, used to prove the run end to end; the other areas come in Task 7)

**Interfaces:**
- Consumes: Task 1 `emulator_*`, Task 2 `stack_*`, Task 3 `load.ts`, Task 4 `build_apk` / `app_install_fresh` / `_sign-in.yaml` / `_home.yaml`, Task 5 `cli.ts`.
- Produces:
  - **`pnpm snap` (full):** in this order:
    1. `snap_check_tools` and `stack_check_ports`;
    2. `build_apk`, `emulator_boot`, `stack_up_fresh` and `load.ts`;
    3. `emulator_prepare 1.0 off`, `app_install_fresh` and `_sign-in.yaml` (only in the `font-1.0` pass);
    4. then, for each pass:
       - `emulator_prepare <scale> <anim>`;
       - for each area flow in `flows/*.yaml` (not `_*`), in name order: `emulator_set_clock`, then `maestro test -e SNAP_OUT=out/<pass> flows/<flow>.yaml`;
    5. write `out/run.json`, run `cli.ts compare` and exit with its code;
    6. write `.cache/warm.json` = `{ apkHash, stackId }`, where `stackId` is the keycloak container id.
    - The `anim` pass runs at font scale 1.0, with animations on, and only the flows listed in `SNAP_ANIM_FLOWS="today log"`.
    - A flow failure is printed with Maestro's own output folder, and the run goes on with the next flow. The shots that are missing then show up as `missing`. Exit code 1.
  - **`pnpm snap <flow>` (single):** passes `font-1.0` and `font-1.3`. It's warm when all of these hold:
    - `emulator-5560` is booted;
    - `stack_is_up`;
    - the keycloak container id equals `warm.json.stackId`;
    - the hash on the device equals `build_hash`;
    - `_home.yaml` reaches Today within 15 s.
    - Otherwise it prints `warm state not usable (<which check>), starting fresh` and does the full setup (steps 1–3 above), then runs only that flow.
  - **`pnpm snap:update`:** runs `cli.ts update` on the last run.
  - An unknown flow name prints the available flows and exits 2.
  - `today.yaml` captures:
    - `today-main` (top);
    - `today-scrolled` (after scrolling to the end);
    - `today-shot-card` (the shot card in view).

- [ ] **Step 1: Write `run`/`update` and `today.yaml`**

- [ ] **Step 2: Full run with no baselines**

Run: `pnpm snap`
Expected:
- the summary lists every shot as `new` and exits 0;
- the `out/font-1.0`, `out/font-1.3` and `out/anim` folders hold PNGs;
- `out/report.html` exists.

Read `out/font-1.3/today-main.png` and check that it shows the fixture data.

- [ ] **Step 3: Accept and compare again**

Run: `pnpm snap:update && pnpm snap`
Expected: `N same, 0 changed, 0 new, 0 missing`, exit 0. If anything changes between two runs with no code change, fix the cause in Task 7 Step 3 before going on.

- [ ] **Step 4: Warm single flow**

Run: `time pnpm snap today`
Expected:
- no `stack_up_fresh` or sign-in in the output;
- the run finishes in about a minute or less;
- all `today-*` shots are `same`.

- [ ] **Step 5: Stale warm state (Review Focus)**

Run each case on its own, then `pnpm snap today`:
- `adb -s emulator-5560 shell pm clear pl.ownweigh.app.dev`
- `docker compose -p ow-snap -f apps/mobile/snap/docker-compose.yml down`
- `adb -s emulator-5560 emu kill`

Expected for each: the `warm state not usable (…)` line names the right check, the run continues from a fresh start, and the shots come out `same`.

- [ ] **Step 6: Commit**

```bash
git add apps/mobile/snap/snap.sh apps/mobile/snap/flows/today.yaml
git commit -m "feat(snap): full and warm single-flow runs over three passes"
```

---

### Task 7: The other area flows, a stability check and the baselines

**Files:**
- Create in `apps/mobile/snap/flows/`:
  - `timeline.yaml`: shots `list`, `filter-scrolled`, `edit-sheet` (it taps a weight row, takes the shot, then cancels), `undo-snackbar` (it deletes a check-in, takes the shot, then taps undo). It ends with an assertion that the deleted entry is back.
  - `charts.yaml`: one shot per chart section and range the screen offers, and the measurements chart with "Wszystkie".
  - `you.yaml`: Ty, plus each sub-screen under `app/you/` except `delete-account`, which is only opened and captured. Never tap the confirm button there.
  - `log.yaml`: the sheets for weight, shot, measurements, check-in and photo. Each sheet is opened, captured, and then cancelled.
  - `security.yaml`: the Security screen with the lock off. It never taps the switch that turns the lock on.
- Modify: app files only to add `testID` where a flow can't find an element by its Polish text (list them in the commit message).
- Create: `apps/mobile/snap/README.md`
- Create: `apps/mobile/snap/baselines/**` (generated)
- Modify: `docs/brainstorm.md`

**Interfaces:**
- Consumes: the Task 6 runner, `_home.yaml`, `SNAP_OUT`.

- [ ] **Step 1: Write the flows**

Take tab and button labels from `src/i18n/pl.json`. Before each `takeScreenshot`, wait for content with `extendedWaitUntil` until an element is visible. A fixed sleep is allowed only in the `anim` pass, where it catches the animation partway through on purpose. Mark each such sleep with a comment.

- [ ] **Step 2: Run each flow on its own and read its shots**

Run: `pnpm snap <flow>` for each flow.
Expected: the flow passes. Open every new PNG and check:
- it shows the intended screen with the fixture data;
- there's no keyboard or leftover sheet in the frame;
- the status bar shows 10:00.

- [ ] **Step 3: Stability**

Run: `pnpm snap:update && pnpm snap && pnpm snap`
Expected: both comparisons report `0 changed`, apart from look-only `anim` shots.

If a shot that isn't look-only changes, find the cause and fix it at the source. Likely causes, roughly in this order:
- the clock;
- the GPU mode (try `-gpu host` against `swiftshader_indirect` and keep the stable one);
- a blinking caret (hide it with Maestro's `hideKeyboard` / by blurring the field);
- an animation without reduced motion.

Raise `maxRatio` only as a last resort, and note why in `docs/brainstorm.md`.

Also check whether the `anim` shots are stable across the two runs. If they are, record "anim pass could fail on change" in the brainstorm line as the owner's choice, and leave it look-only.

- [ ] **Step 4: Regression check**

Temporarily raise the button group's wrap threshold in the app so that "Zastrzyk" breaks again (the 2026-12-08 bug), then run `pnpm snap today`.
Expected:
- the run reports `changed` for the affected `font-1.3` shot and exits 1;
- `out/report.html` shows the break in the diff column.

Revert the change and confirm the shot is `same` again.

- [ ] **Step 5: README, baselines and log**

`README.md` (short) covers:
- what it does;
- the three commands;
- what a warm run reuses;
- where the report is (`apps/mobile/snap/out/report.html` and `out/summary.txt`);
- how to add a flow (`<flow>-<shot>` names, never save, cancel sheets);
- that the dev stack must be stopped first;
- that the lock screen is checked by hand.

Then make the final baselines with `pnpm snap && pnpm snap:update`.

Add a dated line to `docs/brainstorm.md`. It should say:
- what was built;
- the GPU mode that was chosen;
- the thresholds;
- whether the anim pass is look-only;
- the time a full run takes and the time a warm single-flow run takes;
- any `testID`s that were added.

- [ ] **Step 6: Final checks**

Run, in `apps/mobile`: `pnpm test && pnpm typecheck`; then at the root: `pnpm lint`.
Expected: all pass.

- [ ] **Step 7: Commit**

```bash
git add apps/mobile/snap apps/mobile/src apps/mobile/app docs/brainstorm.md
git commit -m "feat(snap): area flows, README and first baselines"
```
