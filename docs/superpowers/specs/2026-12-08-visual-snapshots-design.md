# Visual snapshots on the emulator

Approved by the owner 2026-12-08.

## Intent

Today every visual check needs the owner's phone on a cable and `adb`. We want one local command that
puts the real app on screen with known data, screenshots its screens, and compares them with saved
baselines. Three uses, all equal:

1. **Design review:** the owner (and Claude) can look at how screens look without the phone.
2. **Debugging by Claude:** Claude can run it unattended and read the PNGs to see what a change did.
3. **Regressions:** catch layout breaks like the overlapping Today sections and "Zastrzyk" breaking
   mid-word (both found by hand on the phone on 2026-12-08).

## Goals

- One command (`pnpm snap` from the repo root, name is the builder's call) that: starts what's needed,
  installs a build, drives the app, takes screenshots, diffs them against baselines, prints a short
  summary and writes a report folder. Exit code non-zero when anything differs.
- A second command updates the baselines from the last run (`pnpm snap:update`).
- A way to run one flow only (e.g. `pnpm snap timeline`) for fast debugging (about a minute): it reuses
  the running stack, emulator and signed-in app if they are there, and falls back to a fresh start if not.
  The full run (`pnpm snap`) always starts fresh (new server data, cleared app, real sign-in): that is the
  trustworthy comparison. (Owner decision.)
- Runs headless; the owner's phone is never needed (the flows still work on a plugged-in phone).
- Real rendering: real Android, real Skia charts, real fonts and text wrapping, real Material You colours.
- Repeatable: two full runs in a row with no code change produce no differences.
- **The app lock stays off in every flow.** With a PIN set, the app sets FLAG_SECURE
  (`src/lock/LockProvider.tsx`), which blacks out all screenshots. The lock screen is not captured; it is
  checked by hand on the phone. No flow may set a PIN. (Owner decision: no app change for this.)
- Every screen at font scale 1.0 and 1.3 (1.3 is where overlaps and word breaks show).
- A small set of shots with animations **on** (Today right after launch, a sheet opening), because the
  Today overlap came from a Reanimated `entering` animation and would hide with animations off. These may
  need a looser threshold or be "look-only" (not failing) — builder's call after seeing how stable they are.
- Baselines are committed (fake data only), so changes to them show up in review.

## Non-goals

- CI. Local only for now (could move to GitHub Actions later with an emulator runner).
- Testing behaviour or sync correctness — Vitest/Jest and `scripts/smoke.sh` cover that.
- iOS, tablets, dark mode (dark mode can be a later addition: one more pass).
- Pixel-perfect match with the owner's phone (different device; same width in dp is enough).

## Anti-goals

- Real health data anywhere in the screenshots, baselines or report. Fixture data only.
- Flaky runs. A tool that cries wolf gets ignored; better fewer shots that are stable.
- Changing app code to make screenshots work (owner chose the real sign-in path over a test mode).
  Adding `testID`s for Maestro to find elements is fine.
- Touching the owner's normal dev setup: their `./data` folder, their dev users' data, their AVD.

## Constraints and facts found

- `/dev/kvm` is available, Java 17, Android SDK with emulator. Existing AVD `Medium_Phone` uses a
  **Play Store** image (no root). The owner's phone is a Realme RMX3851, about 361 dp wide.
- The app needs an account: `app/index.tsx` redirects to onboarding (server address → Keycloak sign-in
  → profile) until signed in with a profile.
- Dev stack: `docker-compose.dev.yml` (Keycloak 26.8 with `dev/keycloak/ownweigh-realm.json`, users
  alice/bob/carol with password `dev-password`; server on host network, port 3000, data in `./data`).
  The emulator reaches both through `adb reverse` (localhost:8080 and :3000) — the issuer must be
  `http://localhost:8080`.
- `scripts/dev-token.sh` gets a token by password grant; `scripts/smoke.sh` shows how to push records
  through `POST /api/sync/push` (UUIDv7 ids).
- About 70 places call `Date.now()` / `new Date()`, and the screens show relative and absolute dates, so
  the emulator's clock must be pinned.
- Material You colours come from the wallpaper; the emulator's default wallpaper is fixed per system image.
- The app's dev variant uses package `….dev` and scheme `ownweigh-dev`.

## Approaches considered

- **Maestro on the emulator (picked).** YAML flows tap through the real app via adb, wait for the UI to
  settle, take screenshots. Reaches sheets, dialogs and snackbars. Cost: one more tool (Java CLI).
- Deep links + `adb screencap` only: nothing new to install, but only whole routes — no sheets/dialogs.
- A dev-only gallery screen paging through components in fixed states: most deterministic, but most code
  and shows components outside their real navigation.
- JVM renderers (Paparazzi/Roborazzi) or react-native-web in a browser: rejected — can't run RN's JS on
  the JVM; the web render would differ exactly where we look (Skia, fonts, Material You).

Getting past sign-in:

- **Real path, run locally (picked by the owner).** Dev stack in Docker, Maestro signs in through the
  Keycloak page, fixture data comes from the server by sync. No new app code.
- A dev-only "screenshot mode" with a fake local account and pinned clock: faster, no Docker, but adds app
  code that must be proven absent from production. Rejected by the owner.

## Design

### Emulator

- A **dedicated AVD** (e.g. `ow-snap`), created by the script if missing, so the owner's `Medium_Phone`
  is untouched. Image: **Google APIs (not Play Store) x86_64**, API 37, so `adb root` works and the clock
  can be set. Screen chosen so the width is ~360 dp like the owner's phone (e.g. 1080 px wide at 480 dpi).
  Pin the system image revision in the script so wallpaper colours and fonts don't drift.
- Started headless (`-no-window -no-audio -no-boot-anim`), GPU via SwiftShader or host — whichever gives
  stable pixels (builder checks with two runs). Left running between runs; the script reuses it.
- Before each run: animations scale 0 (except the animations-on pass), `auto_time 0`, timezone
  `Europe/Warsaw`, clock set to the pinned date (e.g. 2026-06-15 10:00), Polish locale, font scale per pass,
  status bar demo mode (fixed time, full battery, no notification icons) so the status bar is identical.

### Server and data

- A **separate compose project** for snapshots (e.g. `docker compose -p ow-snap`) with its own throwaway
  data folder, started fresh every run, so the owner's `./data` and dev users are never touched. Same
  Keycloak realm; ports are the same as the dev stack, so the script refuses to start if the dev stack is
  already running (or stops nothing and says so — builder's call, but never stop the owner's stack silently).
- A fixture script loads a fixed data set through the server API as one dev user, with dates relative to
  the pinned date: several months of weights with a visible trend, medication and shots (including a next
  shot due soon), check-ins, all measurement types, at least one progress photo (a generated placeholder
  image, never a real photo). Enough to fill every screen, plus long Polish labels to stress wrapping.
- The profile (needed to pass `hasOwnProfile`) comes either from the fixture via sync or from Maestro
  filling the onboarding profile step — builder checks which the app supports.

### App build

- A build that runs without Metro (JS bundled into the APK) of the **dev variant**, so it talks to
  `localhost` and installs next to the real app. Built once and reused until the mobile source changes
  (cache keyed on a hash of `apps/mobile` sources — builder's call). Install with `pm clear` first so every
  run starts from a fresh app.

### Flows

- Maestro flows in `apps/mobile/snap/flows/`: one sign-in/onboarding flow, then one per area: Today,
  Timeline (incl. edit sheet and undo snackbar), Charts (each chart type), Ty and its sub-screens, logging
  sheets (weight, shot, measurements, check-in, photo), the Security screen with the lock off.
  No lock screen (see Goals).
- Each flow waits for settled content (an element visible) before `takeScreenshot`; no fixed sleeps except
  where unavoidable.
- Elements found by visible Polish text where stable, otherwise by `testID` added to the app.

### Diff and report

- Baselines in `apps/mobile/snap/baselines/<pass>/<name>.png` (committed). Last run in a gitignored
  `apps/mobile/snap/out/`.
- Compare with a Node pixel diff (pixelmatch or odiff) with a small anti-aliasing tolerance. Output per
  changed shot: before, after, and diff image, plus a `report.html` showing them side by side and a plain
  text summary (`changed: today@1.3 (2.1 % pixels)`), so Claude can read it without a browser.
- New shots with no baseline are listed as "new", not failures. Shots whose baseline has no current shot
  are listed as "missing".

### Setup

- A one-time setup step installs Maestro (pinned version) and the system image, and creates the AVD; the
  run command checks for them and says what's missing instead of failing obscurely.
- Short usage section in `apps/mobile/snap/README.md`; decisions logged in `docs/brainstorm.md`.

## Left to the builder

Exact command names, AVD screen numbers, diff tool and thresholds, build caching, how the fixture is
written (Node script reusing `smoke.sh` patterns is the obvious choice), the exact list of shots, and the
handling of the animations-on pass — as long as the goals and anti-goals above hold.
