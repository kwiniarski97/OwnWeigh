# Weight Record: Brainstorm Notes

_Started 2026-12-06. This is a living document, updated as we discuss. Items move to **Decisions** only once agreed._

## The idea, as first described

A simple Android app to track weight loss.

- Cyclic notifications you can set up:
  - reminder to take the Ozempic shot
  - reminder to take measurements (configurable when)
- Record weight and body measurements
- Record notes: how you feel, side effects of weight loss and of the medication
- Timeline with notes and measurements
- Graphs to see how it's going
- ~~Groups: invite other users and share data, to track together~~ (moved out of MVP, see Decisions)
- ~~Google Sheets as the database, for now~~ (replaced, see Decisions)
- Nice UI and UX, with animations
- Users for now: me and my wife

## Why we're building it

- I like Shotsy, but the problem is **data retention**. I don't want my medical data stored "somewhere" by an outside app where anybody could access it.
- **Core principle: we own our data.** Every other choice serves that.

## Decisions

| Date       | Decision |
|------------|----------|
| 2026-12-06 | **Monorepo from the start**, with two parts: the Android app and a **self-hostable API service with its own database**. |
| 2026-12-06 | **Google Sheets is dropped.** It was a stepping stone, and Google is a third party too. |
| 2026-12-06 | **Sharing is optional, configurable and revocable.** The app may later be used by people beyond me and my wife. |
| 2026-12-06 | **Progress photos come later** and are never stored with a third party. |
| 2026-12-06 | **Groups are outside the MVP.** |
| 2026-12-06 | **Medication isn't fixed** to Ozempic. Each user configures their own. |
| 2026-12-06 | **The app works offline** and syncs when it can reach the server. |
| 2026-12-06 | **The server is network-agnostic.** It serves an HTTP API, and how it's reached (home network, VPN, reverse proxy, public domain) is up to whoever hosts it. |
| 2026-12-06 | **No end-to-end encryption in the MVP.** You own the server, so you own the data. Maybe later. |
| 2026-12-06 | **Login goes through an external SSO provider**, configured on the server. The server stores no passwords. |
| 2026-12-06 | **The server is reached over HTTPS.** The app doesn't need to support plain `http://` (a dev-only exception for local testing is fine). |
| 2026-12-06 | **Stack approach A:** React Native (Expo) app, all TypeScript, in a pnpm monorepo. |
| 2026-12-06 | **Backend: NestJS** (instead of plain Fastify). |
| 2026-12-06 | **Polish UI first**, with all text in translation files (JSON) from day one so the language can change later. |
| 2026-12-06 | **Shot schedule is fixed to the calendar** (e.g. every Sunday); overdue shots show on Today, with one follow-up reminder. |
| 2026-12-06 | **Sharing "weight" shares everything, including goal, height and start weight**, for now. Make it configurable later. |
| 2026-12-06 | **"Delete my account and all my data" is in the MVP.** |
| 2026-12-06 | **Visual direction C: Android-native, playful** (Material 3 Expressive: tonal greens, peach accent, scalloped countdown badge, wavy progress line, bouncy springs, shape morphing). |
| 2026-12-06 | **Design language: Android (Material).** The app follows Android conventions; iOS drives no design decisions for now. |
| 2026-12-06 | **Both of us take the medication**, each with our own medication, dose and shot schedule. |
| 2026-12-06 | **Voice: neutral and factual.** Numbers and trends without praise or judgment; no streaks or celebrations. |
| 2026-12-06 | **Exact alarms on** for reminders (`USE_EXACT_ALARM`). No store release for now: the APK is only built locally and sideloaded. |
| 2026-12-07 | **The app is named OwnWeigh**, written that way wherever people see it; lowercase `ownweigh` in ids, addresses and file names (replacing the working name Weight Record), in spite of the similar YourOwnWeigh project, because the app is only for the two of us and sideloaded for now. Renaming it in the code is a separate, planned task. |
| 2026-12-08 | **App lock with PIN and biometrics, plus local encryption of the database and photos (SQLCipher, encrypted photo files), in three steps:** 1. lock and keys, 2. photos, 3. database. Reason: nude progress photos must be hidden from people with access to the unlocked phone and protected if the phone's contents are extracted. Design: `docs/superpowers/specs/2026-12-08-app-lock-design.md`. **Step 1 is built (code and tests, 2026-12-08); still to do on a real phone:** the checklist in Task 9 of `docs/superpowers/plans/2026-12-08-app-lock-step1-lock-and-keys.md` and nothing else about the PIN hashing: pure-JS scrypt took 30 s at N=2^14 on the RMX3851, so the app uses a native scrypt (`react-native-quick-crypto`, with `react-native-nitro-modules`) at N=2^16, measured 171 ms. Nothing is encrypted until steps 2 and 3. |

## Roadmap, as currently understood

1. **MVP:** Android app + self-hosted API/DB, with the core feature list (draft below).
2. **Later:** progress photos, taken in the app and stored on the self-hosted server.
3. **Later:** groups; other people using the app; maybe end-to-end encryption.

## Proposals (Claude's, not yet agreed)

### App name (2026-12-07, open)
- "Weight Record" is a working name. Shortlist: **Kilobook**, **Ownscale**, **Dosewell**, **Homescale**, **Lightkeep**. A quick web search found no app with any of these exact names (near misses: Kibooks, Dosell, Lightkeeper). Not yet checked: Google Play, F-Droid, GitHub, domains, EUIPO/UPRP trademarks.
- **Ownscale** was liked (2026-12-07), but it's taken: OwnScale is an Android weight-scale app on GitHub (MattSEG/OwnScale), ownscale is a self-hosted Tailscale server (ownscale.net), and OwnScale is a scoring app on Google Play. ownscale.com and ownscale.io are registered. Not recommended.
- Closest free variant: **Ownweigh**. No app found; ownweigh.com and ownweigh.org are unregistered (2026-12-07). Homescale and Kilobook are taken on GitHub and .com.
- **openScale** is taken: it's a well-known open-source Android weight tracker (oliexdev/openScale, about 2,700 stars, on F-Droid and Google Play).
- More names like Ownscale (2026-12-07). Free: no app found, and .com and .org unregistered: **Ownweigh**, **Ownkilo**, **Homeweigh**, **Weighden**, **Kilohold**, **Ownmass** (1 small GitHub repo), **Weighhome**. Taken: Selfweigh, Keepscale, Kilokeep, Scalehold, Ownmetric and Privascale (.com registered); Weighkeep (too close to the WeightKeeper app); Myownscale and Ownscales (too close to OwnScale).
- Polish names (2026-12-07). No app found, and .pl and .com free: **Swoja Waga**, **Ubywa**, **Lżejka**. No app found, but the domains are taken: **Ważka**, **Odważnie**, Wagabunda. Taken or too generic: Lekko, Piórko, Moja Waga, Wagowo (.pl registered in October 2026).
- **Ownweigh chosen (2026-12-07); see Decisions.** Checks: no registered trademark found (web search only; EUIPO, UPRP and USPTO not searched directly); ownweigh.com, .org, .pl, .io and .eu are unregistered; no GitHub user or repo with the name. The concern: **YourOwnWeigh** (tomanthony/YourOwnWeigh, about 240 stars, created October 2026) is a self-hosted sync server for Withings scales. Similar name, same self-hosted weight-data niche.
- Dropped: ShotBook (an existing iOS app); Jadeline (nothing found, but the name doesn't fit).

### Login (SSO)
- **Standard OpenID Connect (OIDC)**, so any common self-hostable provider works: Authentik, Keycloak, Authelia, Pocket ID, Zitadel, etc.
- **Server config:** the provider's address (issuer URL), the app's client ID, and optionally a group the user must belong to.
- **First run in the app:** you enter the server address. The app asks the server which SSO provider to use, then opens the provider's login page in a browser tab and returns to the app. Uses the standard secure flow for mobile apps (authorization code with PKCE, via the AppAuth library).
- **The server checks every request's token** against the provider's signing keys. It never sees a password.
- **The account is created on first login**, keyed by the provider's user ID, with name and email taken from the provider.
- **Who gets in** is decided by the SSO provider, plus the optional group restriction on the server.
- The dev setup includes a small test provider (e.g. Dex or Pocket ID), so the stack runs out of the box.

### Plain HTTP (resolved)
- Android blocks plain `http://` by default (since Android 9). Resolved: production is HTTPS only.

### Accounts and sharing (not contradicted so far)
- **Everyone has their own account.** Nothing is shared by default.
- **Sharing goes from one person to another, by category**: weight, measurements, medication/shots, notes (photos later). Shares are **view-only**.
- **You find the person** by the email of an existing user on the same server.
- **Revoke at any time.** The data disappears from their phone at their next sync.
- **This keeps sync simple:** because shares are view-only, a record only ever changes on its owner's devices. Offline conflicts reduce to "newest edit wins" for each record.

### Other app behaviour
- **Reminders are scheduled on the phone** and need no server. Points to handle: notification permission (Android 13+), exact-alarm rules (Android 12+), and re-scheduling after a reboot.
- **No third-party SDKs that send data out:** no analytics, no crash-reporting services, no ads.
- **Distribution:** install the APK directly; no Play Store needed for now.
- **Every record** gets a unique ID (generated on the phone, so it works offline), created/updated timestamps, an owner, and a soft-delete flag.

### Draft MVP feature list (for review)
- **Profile:** height, starting weight, goal weight. Metric units (kg, cm).
- **Weight:** value + date/time + optional note.
- **Measurements:** a default set (waist, hips, chest, neck, upper arm, thigh), plus custom ones.
- **Medication:** name, current dose, schedule (e.g. weekly, Sunday 18:00), and dose history (doses usually step up over time).
- **Shot log:** date/time, dose, injection site. The app suggests the next site, to rotate sites.
- **Check-ins / notes:** how you feel (simple 1–5 scale), side effects as quick tags with severity (nausea, fatigue, constipation, heartburn, headache, + custom), and free text.
- **Reminders:** shot (from the medication schedule), measurements (every N days or weeks, on a chosen weekday and time), optional weigh-in reminder.
- **Timeline:** one chronological feed of everything, filterable by type. Entries from people who share with you can be shown too.
- **Graphs:**
  - weight with a smoothed trend line, a goal line, and markers where the dose changed
  - each measurement over time
  - side effects over time against dose
  - comparison with someone who shares with you
- **Export:** download all your own data (CSV/JSON) from the app. Owning your data includes taking it with you.
- **Language:** Polish first. All UI text lives in translation files (JSON) from day one, so other languages (e.g. English) can be added later.
- **Later (not MVP):** photos, groups, end-to-end encryption, smart-scale import through Android Health Connect.

## Tech stack: chosen

**Approach A with a NestJS backend.**

```
weight-record/
  apps/mobile/      Expo (React Native) app: SQLite on the phone, Reanimated, Skia charts
  apps/server/      NestJS API + SQLite, shipped as a Docker image
  packages/shared/  types, zod validation schemas, sync protocol: used by both sides
  docs/
```

**Claude's calls (correct if needed):**
- **Validation with zod** (via a zod validation pipe, e.g. `nestjs-zod`) instead of Nest's default class-validator. The same schemas in `packages/shared` then check data on the phone and on the server. class-validator relies on decorators, which don't share well with a React Native app.
- **Drizzle ORM on both sides:** expo-sqlite on the phone, SQLite on the server, with Postgres possible later.
- **Auth:** a Nest guard that verifies the SSO provider's tokens (OIDC, provider keys fetched from its JWKS endpoint, e.g. with `jose`).
- **API docs:** OpenAPI generated by Nest (`@nestjs/swagger`), handy for anyone self-hosting.

## Visual direction (decided: C)

Mockups are in `.superpowers/brainstorm/` (browser companion; `.superpowers/` should go in `.gitignore`). All three show the same home screen and data:

- **A. Tape measure:** bold and physical. A chalk-grey background, tape-measure yellow as the single loud colour, condensed numerals (Barlow Condensed). Weight sits on a measuring tape that slides with a spring when you log.
- **B. Weekly cycle:** calm and precise. Porcelain background, ink navy, teal progress, rose for the shot (Instrument Sans). Home is built around the shot week: a 7-day ring that fills up until the next shot, and thin line charts that draw themselves in.
- **C. Android-native, playful:** Material 3 Expressive. Tonal greens, peach accent, scalloped "cookie" countdown badge, wavy progress line (Rubik). Bouncy springs and shapes that change form.

## Tech stack: approaches considered

**Me:** most comfortable with JavaScript/TypeScript and related tech. I know some Kotlin and Java.

**Local machine (checked 2026-12-06):** Node 24, pnpm, Java 17, Docker + Podman, Android SDK + adb, WebStorm/IntelliJ via JetBrains Toolbox.

**Common to both approaches (Claude's call):** the server is **Node + TypeScript** (Fastify), with **SQLite** as the database (one file, easy backup; Drizzle ORM keeps Postgres possible later), shipped as **one Docker image**. The dev `docker-compose.yml` also starts a test SSO provider.

### A. All TypeScript: React Native (Expo) app + Node server (Claude's recommendation)
- **App:** React Native with Expo, TypeScript. Local DB: SQLite on the phone (expo-sqlite + Drizzle). Animations: Reanimated. Charts: a Skia-based chart library (e.g. Victory Native). Reminders: expo-notifications (local schedules, no push service). Login: expo-auth-session (OIDC + PKCE).
- **Monorepo:** pnpm workspaces. `apps/mobile`, `apps/server`, and `packages/shared` for types, validation schemas and the sync protocol, used by both sides, so the app and the server can't drift apart.
- **Gains:** your strongest language everywhere; shared code; fast hot reload; iPhone support later almost for free (useful once other people use it).
- **Costs:** not fully native. Deep Android features (Health Connect, home-screen widgets, exact alarms) go through plugins, or a small Kotlin native module if needed. APK is larger.
- **Privacy note:** builds run locally. Expo's cloud services (EAS Build, OTA updates, push) are optional and won't be used. CLI telemetry can be turned off.

### B. Native Android: Kotlin + Jetpack Compose app + Node server
- **App:** Kotlin, Jetpack Compose (Material 3), Room for the local DB, WorkManager/AlarmManager for reminders, a Compose chart library (e.g. Vico), AppAuth for login.
- **Monorepo:** a Gradle project next to a pnpm project. The API contract is described in OpenAPI, and a Kotlin client is generated from it.
- **Gains:** the most native feel and smoothest Android integration (Compose motion, Health Connect, widgets, exact alarms).
- **Costs:** two languages and two toolchains, with the app in your weaker one. No shared code between app and server. Android only.

### Dropped
- **Kotlin everywhere** (Kotlin Multiplatform + Ktor server): shared code, but all in your weaker language.
- **Flutter:** a new language (Dart) with no gain for this project.
- **Web app / PWA:** scheduled reminders are unreliable, and web push on Android goes through Google's servers.
- **Capacitor (web app in a native shell):** familiar web tech, but the weakest native feel and animation quality of the options.

## Open questions

- ~~Which tech stack approach (A or B)?~~ Answered: A, with NestJS.
- ~~What should the app look like?~~ Answered: direction C.
- Is the draft MVP feature list right?
- Which SSO provider do I run (or plan to run)?
- **Android application id:** placeholder `pl.weightrecord.app` for now. ⚠️ Decide before installing the first release APK with real data on a phone. After that, changing it means a new app: local data and reminders stay with the old one.
- ~~Does my wife also take the medication?~~ Answered: yes, both of us, each with our own schedule.
- ~~Other people: account on my server, or their own copy?~~ Answered: server-agnostic. No end-to-end encryption in the MVP; you own your data.

## Superseded considerations (kept for history)

- Sheets-specific points (Drive sharing as the group mechanism, Sheets API rate limits, OAuth "Testing" mode 7-day token expiry, `drive.file` vs `spreadsheets` scope, encrypting values before writing them to the sheet) no longer apply now that Sheets is dropped.
- Home hosting behind Tailscale was an assumption. It's replaced by "network-agnostic HTTP server".

## Discussion log

- **2026-12-06:** Kickoff. Captured the feature list and first observations.
- **2026-12-06:** Why: Shotsy is good, but data retention is the problem. Privacy and data ownership are the core principle. Claude flagged that Google is also a third party and suggested going self-hosted directly.
- **2026-12-06:** Decided on a monorepo (Android app + self-hostable API/DB) from the start, with Sheets dropped. Sharing must be optional, configurable and revocable, and others may use the app later.
- **2026-12-06:** Decided: groups out of MVP; medication configurable; offline support; the server is network-agnostic over HTTP; no end-to-end encryption in the MVP; login via external SSO configured on the server. Claude proposed OIDC details, flagged Android's default block on plain HTTP, and drafted the MVP feature list.
- **2026-12-06:** Decided: HTTPS only. Me: most comfortable in JS/TS, know some Kotlin/Java. Claude laid out stack approaches A (Expo/React Native + Node, all TypeScript; recommended) and B (Kotlin/Compose + Node).
- **2026-12-06:** Decided: approach A (React Native/Expo), with NestJS as the backend. Claude's calls: zod for validation (shared), Drizzle on both sides, SQLite. Next: the app's look, then the full design doc.
- **2026-12-06:** Ran `/impeccable init`, which wrote `PRODUCT.md` (the durable product record for design work). Decided: Android (Material) design language, both of us on medication, neutral and factual voice. The visual direction is still open (mockups A/B/C).
- **2026-12-06:** Picked visual direction C (Android-native, playful, Material 3 Expressive). Next: confirm the MVP feature list, then write the full design doc.
- **2026-12-06:** Language: Polish first, with translation files from day one.
- **2026-12-06:** Design written: `docs/superpowers/specs/2026-12-06-weight-record-design.md`. A reviewer check led to these decisions: calendar-fixed shot schedule, full profile visible to share recipients (configurable later), account deletion in the MVP. Claude's calls: deletes erase content on the server; separate local data per account, wiped on sign-out. PRODUCT.md (created by the Impeccable plugin) updated to match.
- **2026-12-06:** Voice: factual with a little warmth; small reactions at milestones are fine (no streaks, no guilt).
- **2026-12-06:** Design treated as approved; the build plan will be written in a new session (superpowers:writing-plans), starting from the spec. Still open, not blocking: which SSO provider I run.
- **2026-12-06:** Build plan written: `docs/superpowers/plans/2026-12-06-weight-record-mvp.md` (39 TDD tasks in 6 phases: repo, shared, server, mobile foundation, features, polish). Claude's calls in the plan: the server stores synced records in one generic table (JSON data, tombstones keep entity and category only); shares use dedicated endpoints; the pull cursor is opaque (`vrev:id`) so new grants backfill; deletes always win; local dev tests against Keycloak with `adb reverse`. Needs my input: Android application id and name (before Task 14), exact alarms via `USE_EXACT_ALARM` (before Task 29; the spec says not required), release keystore (before Task 39). SSO provider still open, not blocking.
- **2026-12-06:** Decided: exact alarms on for reminders; no store release for now, APK built locally only. Spec §9 and the plan updated.
- **2026-12-06:** Kept the placeholder app id `pl.weightrecord.app` for now. The plan adds reminders where it would become hard to change: a comment in `app.config.ts`, a README warning, the id shown on the Account screen, and a stop-and-ask before the first release install (Task 39).
- **2026-12-06:** Build started (superpowers:subagent-driven-development, branch `mvp`). **Phase 1 (repository) done:** pnpm monorepo with ESLint, Prettier and Vitest (Task 1), and the privacy guard `scripts/check-privacy.mjs`, which `pnpm lint` runs against `pnpm-lock.yaml` (Task 2). The phase review found that the guard could pass silently when the repo is reached through a symlinked path; this is fixed and covered by tests. Claude's calls: in the banned list, names ending in `/` or `-` are prefixes and all others are exact names, so `expo-updates-interface` (a normal Expo dependency) passes; TypeScript is pinned to 6.0.x, because typescript-eslint doesn't support 7 yet.
- **2026-12-06:** Decided: keep the plan's choices where they differ from the spec: tombstones keep `entity`, `category`, `created_at` and `updated_at` (no health data); deletes always win (a delete is never undone by a later edit); dev login uses Keycloak with `adb reverse`, not Dex on `10.0.2.2`. Also decided: the privacy guard bans more tracking libraries (Mixpanel, New Relic, Datadog `dd-trace`, App Center, LogRocket, Rollbar, Honeybadger, RudderStack, Application Insights, `@firebase/*`, Expo Firebase/Analytics/Facebook, the Facebook SDK).
- **2026-12-06:** **Phase 2 (shared package) done:** constants and id helpers (Task 3), zod schemas for every entity and for sync records (Task 4), sync protocol types, the pull cursor and the merge rules (Task 5). 63 tests pass. Claude's calls: a phone that has deleted a record locally ignores a later incoming live version of it (deletes win on the phone too); when a record still waiting to sync has the same `updatedAt` as the incoming one, the phone keeps its own version and pushes it, and the server accepts it because ties go to the incoming write. The phase review found two bugs in the plan's pull algorithm (Task 11) and two sync risks; these were raised with me before the server work starts.
- **2026-12-06:** Decided after the Phase 2 review: (1) a recipient also receives delete markers for records deleted before the current share was granted, so a revoke, delete and re-share never leaves a deleted entry on an offline recipient's phone (overrides the plan's Task 11 rule); (2) the server validates pushed records one by one and rejects only the invalid ones with `VALIDATION_FAILED`, as the spec says (overrides the plan's whole-batch 400; more than 500 records still fails the whole request); (3) edit times stay as the phone's clock (no "+1 ms" rule), accepting a rare silent disagreement between phones whose clocks differ. Also fixed as a plan bug: the Task 11 pull must page through a share backfill larger than one page (compare with "≥", not ">").
- **2026-12-06:** **Phase 3 (server) done:** NestJS skeleton with config, health and `{code}` errors (Task 6), SQLite schema, migrations and the rev counter (Task 7), OIDC login with just-in-time accounts (Task 8), sync push (Task 9), shares and user lookup (Task 10), sync pull with the visibility map and share backfill (Task 11), delete account (Task 12), the Docker image, a dev Keycloak and a smoke test (Task 13). 117 server tests pass. The phase review found that one user could block another user's profile by pushing a record that reuses their id. Claude's fix: user ids are random (UUIDv4); record ids must be time-based (UUIDv7); built-in measurement types must use their fixed per-user id; the profile can never be deleted by a sync record. The shared schema enforces this, so the phone follows the same rules. Also: an email the login provider marks as unverified is ignored for lookup; a stored row can no longer block pull; docs and Docker fixes (`cp .env.example .env` is now needed for the example compose). Open for the owner: what to do when a server backup is restored (see the Phase 3 report).
- **2026-12-06:** Decided after the Phase 3 review: (1) add a server instance id. The server keeps a random `instanceId` and returns it in the pull and config responses. When a phone sees it change (for example after a backup restore), the phone re-downloads everything from the start and marks all its own records to be sent again. (2) Firebase risk from `expo-notifications`: Claude will check for it at release (Task 39) and tell the owner. (3) Keep Swagger and its `@scarf/scarf` dependency as is: its install script stays blocked and `SCARF_ANALYTICS=false` stays set.
- **2026-12-06:** Server instance id added (owner decision above). Claude's call: since a backup also copies the instance id, the documented backup command (`node scripts/backup.cjs`) gives every backup copy a fresh id, so restoring it makes the phones resync. For copies made another way: `node scripts/backup.cjs --rotate-only <db>` with the server stopped. **Phase 4 progress:** app scaffold with dev/production variants (Task 14, Expo SDK 58), Polish texts and formatting (Task 15), theme with bundled Rubik font (Task 16), server-address step (Task 17). The on-device checks wait for the emulator.
- **2026-12-06:** **Phase 4 (mobile foundation) done:** sign-in through the login provider, with tokens kept in the phone's secure storage (Task 18); a separate local database for each account (Task 19); the sync engine, which sends, pages, removes data no longer shared, and shows status (Task 20); automatic sync, the sync status label and safe sign-out (Task 21). Claude's calls during the phase:
  - "Zaloguj się ponownie" must give back the same user. A different login is refused with a message; to change account, sign out first.
  - Losing the network while renewing the sign-in doesn't sign you out. Only a rejected sign-in does.
  - The app checks once per start whether it is too old for the server, and checks the user's identity before the first sync. If the server reports a different user for the account, the phone wipes that account and goes back to setup.
  - Sign-out warns about changes the server rejected, not only about unsent ones.
  - The phase review found that Android's automatic backup would have uploaded the phone's database to Google Drive. Backup and phone-to-phone transfer are now off for the app.
- **2026-12-06:** Open for the owner: if the server is restored from an **older** backup, records deleted after that backup can come back on the phones. The phone forgets a deletion once the server has accepted it, and the restored server still has the record. Fixing it would mean keeping deletion markers on the phone. For now it is a known limit of restoring old backups.
- **2026-12-07:** GitHub Actions added. `server-image.yml` builds the server image for amd64 and arm64 and pushes it to `ghcr.io/<owner>/ownweigh-server` (`:main` from main, `:X.Y.Z`, `:X.Y` and `:latest` from a `vX.Y.Z` tag; pull requests build only). `mobile-apk.yml` builds the signed production APK on a `vX.Y.Z` tag, runs the privacy audit and attaches it to a GitHub Release for Obtainium. Claude's call: the version comes from the tag (`OW_VERSION`, `OW_VERSION_CODE` read in `app.config.ts`, `versionCode = major*1000000 + minor*1000 + patch`), because Android refuses a lower versionCode and Obtainium compares the tag with versionName. The CI keystore is the same one as for local builds, stored as repository secrets, which is a change from "the APK is only built locally": the signing key now also lives in GitHub's secret store.
- **2026-12-08:** Home screen (Dziś) design critique on the phone: 25/40. Main points: device Material You colours (green/maroon/blue) drift from direction C, content scrolls under the status bar, server-rejected sync changes are buried at the bottom, weight block says little at 0 % (no reading date, no trend), "Samopoczucie" auto-shrinks in the quick actions. Snapshot: `apps/mobile/.impeccable/critique/2026-12-08T14-21-10Z__src-features-today-todayscreen-tsx.md`. Owner's answers: fix all 12 findings; keep Material You (wallpaper colours win over the direction C palette), so the screen must use fewer colour roles to stay calm with any palette.

## Dev stack: `./data` permissions (2026-12-06)

`docker compose -f docker-compose.dev.yml up` failed with `SQLITE_CANTOPEN`. Two causes:
- Docker created the missing `./data` as root, but the server runs as `node` (uid 1000).
- SELinux (Fedora) blocks bind mounts without a label: the volume now uses `./data:/data:Z`.

If `./data` is ever root-owned again: `docker run --rm -v ./data:/data:Z node:24-bookworm-slim chown 1000:1000 /data`.
- **2026-12-07:** Reminders (Task 29), from reading the expo-notifications Android code; the emulator checks are still to do. Its date reminders use exact alarms (`setExactAndAllowWhileIdle`) whenever the app may set exact alarms, so the plan's own exact-alarm module isn't needed. The library also sets its reminders again after a phone restart or an app update, so no extra restart handling was added. Claude's calls:
  - Signing out stops any reminder rescheduling in progress and then removes every scheduled reminder, so a signed-out account's medicine name and dose are never left on the phone.
  - The reminders onboarding step asks for notification permission when you continue, if you haven't been asked yet and a reminder will exist.
  - "Ty → Przypomnienia" is linked from the temporary "Ty" tab until the full tab is built (Task 33).
- **2026-12-07:** Timeline (Task 30) and the weight chart (Task 31) are done. Claude's calls:
  - The timeline's "Edytuj" also opens shots and measurement groups. The shot and measurement sheets can now edit, and they refuse records that aren't yours.
  - Dose changes have no menu in the timeline; they are managed under You → medications.
  - Deleting a check-in also deletes its side effects. Deleting a measurement group deletes every value logged at that time.
  - The chart library victory-native is pinned to 42.0.1. Versions 43 and 44 depend on a renamed Skia package, which would put a second copy of Skia in the app. 42.0.1 declares support for the installed Reanimated 4, but that combination still has to be checked on the emulator.
- **2026-12-07:** Measurement, side-effect and comparison charts (Task 32) are done. Claude's calls:
  - One range picker at the top drives every chart section.
  - Pomiary lists only the types of the viewed person that have values: built-in types first, then custom ones.
  - "Skutki uboczne a dawka" shows weekly bars of the highest severity, with a dose step line on a second axis. The line follows one medicine: the one with the most recent shot. Each week shows the dose in effect at the end of that week, or today for the current week.
  - Porównanie compares you with one person who shares their weight. If you're viewing that person, they're preselected; if several people share, you pick from a list. Both lines start at 0 on the later of the two start dates, and the baseline is each person's last weigh-in on or before that day. The axis reads "Zmiana od startu": higher means less weight, and a gain is plotted below 0 with no negative wording.
  - When the viewed person has no weights, only the Waga card shows the empty message; the other sections still show.
- **2026-12-07:** The You tab (Task 33) is done. Claude's calls:
  - The list: Profil i cel, Leki i dawki, Rodzaje pomiarów, Przypomnienia, Udostępnianie, Eksport, Serwer i konto, Język. Udostępnianie and Eksport show "Wkrótce" until Tasks 34 and 35.
  - Rodzaje pomiarów (added at the owner's request) lists your own types. You can archive a type, restore it, or add a custom one.
  - Dose history (owner's request) lists dose changes newest first. Each can be edited (dose, date) or deleted, except the earliest one, so a medicine always has a dose. Only your own records can be changed.
  - A medicine can be marked inactive and turned back on. Inactive medicines get no reminders and no shot prefill.
  - Editing the profile changes only the profile; the start weigh-in logged during onboarding stays as it was.
  - "Zmień serwer" signs out with the same unsynced-changes warning, then opens the server step. The Account screen shows the app version and application id in small text (via expo-application).
- **2026-12-07:** Sharing (Task 34) is done. Claude's calls:
  - You add someone by email. Spaces and capital letters are ignored, and the server says if no such user exists or if it's your own address.
  - "Udostępniasz" lists only active shares. You can change the categories (at least one must stay ticked) or stop sharing, which asks for confirmation first. "Udostępniają Tobie" is read-only.
  - Sharing needs a connection: offline, the screen says so and the buttons are disabled. Every change is followed by a sync.
  - Development builds show the number of local rows per owner on the Account screen, so a revoke can be checked (counts only, no content).
- **2026-12-07:** Export (Task 35) is done. Claude's calls:
  - Ty → Eksport offers JSON (one document) or a ZIP with one CSV per entity plus export.json (11 files). Both hold only your own, non-deleted records, whoever is picked in the person switcher.
  - Every timestamp keeps its epoch milliseconds and gets an ISO twin column (`createdAtIso` etc.). Internal sync columns are left out.
  - CSVs are UTF-8 with a BOM, CRLF line endings and RFC 4180 quoting. Text that starts with `=`, `+`, `-`, `@`, a tab or a CR gets a leading `'`, so a spreadsheet won't run it as a formula; numbers are left as they are.
  - The file goes to the app's cache and opens the Android share sheet. Earlier export files are deleted at the next export, not right after sharing, because the receiving app may still be reading.
- **2026-12-07:** Delete account (Task 36) is done. Claude's calls:
  - Ty → Serwer i konto has a red "Usuń konto i wszystkie dane" entry. The next screen lists what goes (your records and sharing on this server, your account there, this phone's data), says the SSO account stays, and links to Eksport first.
  - The button works only after typing "USUŃ" (spaces and letter case ignored).
  - The server is asked first; the phone is wiped only after it confirms. Offline, nothing is deleted and the screen says so.
- **2026-12-07:** Phase 5 (Tasks 22–36) is done, ahead of the whole-branch review.
- **2026-12-07:** Phase 5 review fixes. Owner's decisions:
  - Shot window for short schedules: a shot counts as early up to min(48 h, half the interval) before its slot. Weekly schedules keep 48 h; every 3 days gets 36 h, every 2 days 24 h, daily 12 h. Before this, daily and every-2-days schedules gave shots to the wrong slot and never showed "overdue".
  - Reminder notifications are hidden on the lock screen (Android channel `reminders-v2`, visibility PRIVATE; the old `reminders` channel is deleted).
  - Claude's calls in the same fix wave:
    - Delete account pauses sync and waits for any sync in flight before asking the server, so a racing sync can't re-create the account. Offline or on error, sync resumes.
    - Sign-out (and delete account) also removes the export files from the cache, cancels scheduled reminders and clears delivered notifications. A start with no account does the same, and tapping an old notification does nothing.
    - Two dose changes on the same day: the later-created one wins everywhere (Today, prefill, reminders, charts, dose history).
    - Charts got the person switcher.
    - A second device that runs the profile step before its first pull keeps your archived measurement types.
- **2026-12-07:** Phase 5 (Tasks 22–36) is reviewed and fixed. Next is Phase 6 (Task 37).
- **2026-12-07:** Motion (Task 37) is done. Owner's decision: charts animate when their data changes, as the spec says. The plan's task had left this out; the charts already passed a spring, so nothing more was needed. Claude's calls:
  - Reduced motion has one source, `useMotion()`. It follows the system setting live. When it's on, every animation, including the slow lobe rotation and the moving wave, becomes an instant change.
  - The cookie badge morphs into a check only when a new shot shows up for the person on screen, whether logged here or synced from another device. A schedule edit, a missed slot moving on, opening the app and switching person don't trigger it.
  - The overdue badge is now peach (the shot colour) and still, instead of red, as the plan says. It differs from the countdown by its label and by not rotating.
  - The wave moves by sliding a pre-drawn longer wave inside a clip, so it isn't redrawn every frame.
- **2026-12-07:** Renamed to OwnWeigh. Nothing was in use yet, so it's a clean rename with no data migration. People see "OwnWeigh"; ids are lowercase: app id `pl.ownweigh.app` (the final one now, not a placeholder), redirect addresses `ownweigh://` and `ownweigh-dev://`, Expo slug `ownweigh`, database file `ownweigh.db`, Docker image `ownweigh-server` and volume `ownweigh-data`, dev Keycloak realm `ownweigh` with client `ownweigh-app`, export field `app: "ownweigh"`, error code `not_ownweigh`. Kept: the dated plan and spec files.
- **2026-12-07:** The internal short names moved from `wr` to `ow` too: the shared package is `@ow/shared`, local database files are `ow_<key>.db`, the dev Keycloak group is `ow-users`, and the release keystore variables are `OW_KEYSTORE_PATH`, `OW_KEYSTORE_PASSWORD`, `OW_KEY_ALIAS` and `OW_KEY_PASSWORD`. Test fixtures changed to match (`ow.example.com`, realm `ow`).
- **2026-12-07:** Milestone reactions (Task 38) are done. Claude's calls:
  - Milestones: every 5 kg below the start weight, the goal reached (only when the goal is below the start), and 30 days since the first shot. They are worked out from your own data only and shown only while you're looking at yourself, never at someone who shares with you. A gain produces nothing.
  - One line and a small scallop pop at the top of Today, gone after 2.5 s or on a tap. With reduced motion, the line shows without the pop.
  - If several are new at once, the most notable is shown (goal, then the biggest kg step, then the first month) and the rest are counted as seen, so they don't pop up one after another. An existing install sees at most one after the update.
  - Seen milestones are kept per account on the phone and go with the account's data at sign-out.
- **2026-12-07:** Release APK (Task 39) is done. The release keystore lives outside the repo; Gradle reads `OW_KEYSTORE_PATH`, `OW_KEYSTORE_PASSWORD`, `OW_KEY_ALIAS` and `OW_KEY_PASSWORD` from `~/.gradle/gradle.properties`. `pnpm --filter mobile build:apk` builds a signed APK and `apps/mobile/scripts/audit-apk.sh` checks it (AUDIT OK). Owner's decisions:
  - expo-notifications brings Firebase Cloud Messaging with it (firebase-messaging and Play Services cloud messaging), even with no `google-services.json`. It's stripped from both variants by a config plugin (`withNoFirebase`): Gradle excludes, the FCM service removed from the manifest, narrow R8 rules. The release APK defines no Firebase or Play Services classes and starts cleanly on the emulator.
  - Permissions that Expo modules add for features the app doesn't use are blocked in the release build: `ACCESS_WIFI_STATE` (expo-network), `USE_BIOMETRIC` and `USE_FINGERPRINT` (expo-secure-store), the Play Store install-referrer permission (expo-application) and 16 launcher-badge permissions (ShortcutBadger in expo-notifications). A later feature, such as fingerprint unlock, un-blocks one by removing it from `blockedPermissions` and adding it to the audit's allow-list.
  - The audit judges SDKs (Firebase, Sentry, ads, expo-updates) by the classes the APK defines, not by any text in it, because expo-notifications' unused push-token code still names Firebase types. The `clients3.google.com` check stays a text search. The audit fails closed when a tool is missing or the class scan comes back empty.
  - Claude's call: `build:apk` sets `APP_VARIANT=production` for Gradle too. Without it the APK embedded the development variant, which would have shown the dev row counts and accepted `http://` servers.
- **2026-12-07:** The whole-branch final review is done (with fixes, all applied). The release audit now fails closed: a failing or silent `aapt2`, `dexdump` or `apksigner` stops it, and it also fails on a debug-signed APK, on an APK that embeds the development variant (Gradle run without `APP_VARIANT=production`), on any `networkSecurityConfig`, and unless cleartext is explicitly off. The release-signing plugin throws if the Gradle template ever changes shape, instead of quietly signing with the debug key. Kept for later: reduced motion is read asynchronously on each component's first render (Reanimated covers it at start-up); a lost response to "delete account" leaves an empty account row until the user retries; one unused string. No old weight-record names remain outside docs.
- **2026-12-07:** Automatic versioning. Every push to main gets the next `vX.Y.Z` tag from `.github/workflows/release.yml`; `scripts/next-version.sh` picks the bump from Conventional Commits since the last tag (`feat!`/`BREAKING CHANGE` major, `feat` minor, anything else patch; the first tag is `v0.1.0`). The workflow then starts `mobile-apk.yml` and `server-image.yml` on that tag with workflow_dispatch, because a tag pushed with `GITHUB_TOKEN` does not trigger tag-push workflows. Nothing is committed back to main; the version lives only in the tag. `[skip release]` in the last commit message skips a push. Manual tag pushes still work.

## Progress photos (2026-12-07)

Agreed with the owner (requirements only; the build approach is still to be picked in the implementation session):

- **Photos show on the timeline** as their own entries, with a "Photos" option in the timeline's type filter.
- **Photos can be attached to a measurement**: added from the measurement form, shown inside that measurement's timeline card instead of as separate entries.
- **Pose labels are optional**: Przód (front), Bok (side), Tył (back), or none. The owner usually takes front and side.
- **Sharing only if configured**: a new `photos` sharing category, unchecked by default; existing shares don't gain it. A photo attached to a measurement still belongs to `photos`, so sharing measurements alone never shows pictures.
- **Blur setting** in You: photos blurred until tapped (default) or shown plainly. Applies everywhere, including shared people's photos.

Claude's proposals the owner accepted ("looks good"):
- Camera or gallery as the source; photos live only in the app's private storage, never in the phone gallery or its backup.
- Before upload, the phone strips EXIF (GPS, device, timestamps) and re-encodes to JPEG, longest side about 2000 px.
- Server rejects non-images and files over about 10 MB.
- Deleting a photo deletes the file on the server; deleting the account deletes all photo files.
- Export includes the photo files in the ZIP.
- The blur setting is per phone, not synced.
- Recipients' cached copies are removed on revoke and on sign-out, like other shared data.
- Not in this round: side-by-side comparison screen, photos on Charts, cropping or editing.

Build approach (2026-12-07, implementation session):
- **Photo details sync as a normal record; the image file travels separately** (owner's starting point, confirmed): authenticated upload/download by photo id into `/data/photos` on the server. Your own photos stay on the phone and upload from a queue. Shared people's photos download when viewed, into a cache that is deleted on revoke or sign-out. Rejected: the image inside the sync record (too big for the request limit and the databases), the images inside the server's SQLite database (bloats it; the README backup section covers `/data/photos` instead), re-encoding on the server (needs a native library; the phone already does it).
- **Measurements get a real session record** (owner's choice, 2026-12-07): a new `measurement_sessions` entity holds the time; each measurement entry points at its session instead of carrying its own time, and a photo can point at a session. Editing the time changes only the session. Chosen over storing the group's time on the photo, because a session is easier to extend later. The app isn't live and holds no data anywhere, so the schema changes freely, with no data conversion.
- **Deleting a measurement session deletes its attached photos** (owner's choice, 2026-12-07); the confirmation says how many. Consistent with a check-in taking its side effects.
- Accepted with the approach (2026-12-07): the measurement form adds and removes photos; photos taken on my other phone download in the background into permanent app storage (needed offline and for export); photos waiting to upload count as unsynced changes; after a server restore phones upload their photo files again; new server error codes `PHOTO_NOT_FOUND` and `UNSUPPORTED_MEDIA`.
- Design: `docs/superpowers/specs/2026-12-07-progress-photos-design.md`.

Implementation notes (2026-12-07, server batch S2):
- The server declares `express` (5.2.1, the version NestJS already ships) as a direct dependency for the photo raw-body parser. Not a new third party.
- A malformed photo id answers 404 `PHOTO_NOT_FOUND`, like shares do. A body-parser 415 (e.g. unknown `content-encoding`) maps to `UNSUPPORTED_MEDIA`.
- Photo checks run in this order: record ownership (404), then content type and JPEG bytes (415). The size limit (413) applies first, in the parser.
- If deleting a photo file after a push or account deletion fails, the request still succeeds. The error is logged by name only, and the startup sweep removes the file later.
- The startup sweep also removes stray non-`.jpg` files and anything at the photos root that is not an owner folder.
- **2026-12-07:** Photos S3 (mobile Tasks 4–5) done. Claude's calls: the new local tables come in one migration that drops and recreates `measurement_entries` (drizzle-kit's generated ALTER fails on a table with rows; no data exists anywhere); Today and Charts read session times through two live queries joined in code, because a live query only refreshes on its own table and editing a time changes only the session; a measurement card and the session edit/delete only use the session owner's own rows; the export lists entries by `sessionId` without times until Task 17.
- **2026-12-07:** Photos S4 (mobile Tasks 6–7) done. Claude's calls: phone photo files use only the synchronous expo-file-system calls (`File.write` is async in SDK 58, so `writeSync`); moving a staged photo overwrites the target in one call, so a failed move never deletes an existing photo; `downloadPhoto` returns null only for 404 `PHOTO_NOT_FOUND` and raises other errors; the app keeps React Native's own `fetch` for photo bytes until the Task 18 device check shows whether `expo/fetch` is needed.
- **2026-12-07:** Photos S5 (mobile Tasks 8–9) done. Claude's calls: a photo the server refuses (413/415) is marked by HTTP status, since a proxy's 413 has no error code; a refused photo counts as rejected, not as unsynced; the photo step always sweeps, even after a failed upload, so a revoked share's cached photos don't linger; uploads and downloads of photo bytes get 120 s instead of the 20 s of other calls (a few-MB photo on a slow connection); leftover staging files are deleted when an account is activated; sign-out deletes the photo folders of every account (only one is ever signed in).
- **2026-12-07:** Photos S6 (mobile Task 10). **Owner decision:** the app gets the `CAMERA` permission. `expo-image-picker` 58's `launchCameraAsync` refuses to open the system camera unless `CAMERA` is granted (it checks itself before starting the camera app), so blocking it would have made the camera button always fail. `CAMERA` is declared in `app.config.ts` and added to the `audit-apk.sh` allow-list. The spec and plan were updated to match. `RECORD_AUDIO` and `READ_MEDIA_*` stay blocked, and the gallery uses the Android photo picker. Claude's calls: the app asks for the camera permission before launching, and a refusal throws `CameraPermissionError`, so the UI can tell it apart from a failure. If one image of a multi-pick fails to encode, the images already staged by that pick are removed and the error is rethrown. Temp files are deleted only inside the app's cache folder, never through a `content://` URI. A photo's width and height come from the encoded file, not from `fitWithin`.
- **2026-12-07:** Photos S6 review. **Owner decision:** the app now needs Android 10 (minSdk 29 through `expo-build-properties`; it was 24). Below Android 10, `expo-image-picker`'s camera also needs `WRITE_EXTERNAL_STORAGE`, which stays blocked, so the camera would always fail there. Claude's call (review fix): the photo re-encode downsamples while decoding, with the longest-side bound on both sides, instead of decoding the full image and then resizing to exact picker sizes. This avoids running out of memory on 50+ MP photos, and the photo can't be stretched if the picker's sizes disagree with the rotated pixels.
- **2026-12-07:** Photos S7 (mobile Tasks 11–12) done. Claude's calls: the blur switch lives in secure storage as `ow.photoBlur` and sign-out leaves it alone; blur counts as on until it loads and when it can't be read. The session exposes the photo files as `photoFs`. Thumbnails keep the record's aspect ratio, with `size` as the longest side. My own photo is downloaded only while the phone marks it as server-only; an own photo whose file is missing otherwise shows "not available" without asking the server. Downloads never fail loudly (any error other than offline means "not available"), are cancelled at sign-out before the photo folders are purged (so no file of the old account comes back), and a thumbnail showing "offline" or "not available" tries again after the next sync. The viewer is blurred too (spec §5.5), but opening it from a thumbnail already revealed can pass `revealed=1`. `deletePhoto` was built in Task 12, because the viewer needs it. The hook lives in `use-photo-file.ts`, not `ensure-file.ts`, to avoid an import cycle with the session.
- **2026-12-07:** Photos S8 (mobile Tasks 13–14) done. Claude's calls: both photo forms save through one helper that moves new photos out of staging and writes the database in the same step, and moves the files back if the write fails. Cancelling means closing the sheet: photos not yet saved are deleted when it closes, and so is a photo whose processing finishes after the sheet has closed. There is no Cancel button. Save waits while a photo is still being processed. If deleting a removed photo's file fails after a save, the save still counts, and the sync sweep deletes the file later. Editing a session can also change the pose of photos already attached, so the measurement-session edit now takes poses. The edit form for standalone photos only opens on standalone photos; attached ones are edited through the measurement form. "Zapisano zdjęcia" is read aloud by the screen reader only, because the app has no toast. A refused camera has its own message. Quick-log labels shrink a little to fit five buttons (check on the device). Two separate standalone saves in the same minute share a time, so they form one group (spec §6.3 rule).
- **2026-12-07:** Photos S9 (mobile Tasks 15–16) done. Claude's calls: a photo attached to a session shows in that session's card only when the photo and the session have the same owner; any other photo whose session gives no card shows up as a standalone photo item at its own time. Photos stay in a measurement card whatever the filter says, and the photo filter only hides standalone photo items. Today's latest entries count standalone photos only (a photo of an old session would otherwise appear on its own). Deleting a measurement or a photo group removes the files after the rows are soft-deleted. The measurement delete confirmation counts the session's photos. The sharing labels use the existing `sharing.categories.<c>` keys (the plan said `sharing.category.*`), the photos hint is `sharing.categories.photosHint`, and the default share categories are one constant (`DEFAULT_SHARE_CATEGORIES`). Same-minute groups still merge; the owner can say if new saves should keep their seconds.
- **2026-12-07:** Photos S9 review fixes. A photo attached to a session that gives no card on this phone (not synced yet, or not shared) gets its own Timeline item keyed `…:fallback`; it is shown but cannot be edited or deleted as a group, and it never mixes with my own standalone group. Timeline thumbnails now carry the photo's file state, so my own photos that live only on the server download. Photos in a group are sorted front, side, back, none, and the group's id is the first of them. Today's latest entries still show standalone photos only: a fallback photo there would also catch every attached photo of an older session.
- **2026-12-07:** Photos S10 (Task 17, export) done. Claude's calls: the new CSVs follow the existing pattern, so `measurement_sessions.csv` and `photos.csv` also carry the `…Iso` twin of each timestamp (the plan's column list left them out); `file` is the last own column of `photos.csv`, after `height`. The JSON `photos` array has no `file` and no file state. "Missing" means the phone marks my photo as server-only (`fileState` remote, so `missingOwnPhotoCount` needs no file system). The ZIP is written through a synchronous `FileHandle.writeBytesSync` per chunk (the plan said `writeBytes`), which keeps chunks in order with no awaiting. The export screen fetches the missing photos itself (`ensureOwnPhotoFiles`), shows the "N zdjęć nie ma…" dialog, and then passes a no-op `ensureOwn` to `shareExport`, so the offline wait isn't repeated. An image listed for the ZIP is only one whose own file exists, so a photo whose file is gone gets an empty `file` and no entry. The ZIP unit tests cannot see the data-descriptor size of the stored images, so "stored uncompressed" is checked via compression method 0 and the raw bytes appearing in the archive.
- **2026-12-07:** Photos S11 (Task 18) done except the device check. Docs updated (main spec §5/§8/§12a/§13, README backups and `PHOTO_MAX_BYTES`, PRODUCT.md). `backup.cjs` copies the database only, so the README tells self-hosters to copy `/data/photos` themselves. Full checks passed (shared 146, mobile vitest 485 + jest 27, server 152, privacy OK). Release APK built and `audit-apk.sh` says AUDIT OK; `aapt2 dump permissions` shows `CAMERA` and no `READ_MEDIA_*` or `RECORD_AUDIO`. The manual device check (plan Task 18 Step 4) is still to do, because no device was available to Claude.
- **2026-12-07:** Re-blur by long press. A revealed photo thumbnail (Timeline) goes back to blurred on long press, only while the blur setting is on. Long press is Android's standard gesture for a secondary action. Claude's calls: it lives in `PhotoThumb`, so it applies wherever thumbnails show; long-pressing a thumbnail no longer opens the row's edit/delete menu (the thumbnail takes the gesture), the menu still opens from the rest of the row. The full-screen viewer is unchanged.
- **2026-12-07:** BMI chart. Owner chose a BMI card on the Charts tab (approach A: a separate `BmiChart` reusing the weight data, not a generalised `WeightChart`). Claude's calls: today's height for the whole range, neutral unlabelled reference lines at 18.5/25/30, a dashed goal-BMI line, no server or sync change. Design: `docs/superpowers/specs/2026-12-07-bmi-chart-design.md` (awaiting approval).
- BMI card built (BmiChart + ChartsScreen); typecheck and tests pass. Not checked on a device/emulator (none available).
- **2026-12-07:** BMI chart WHO labels. The three reference lines now carry labels ("18,5 · norma", "25 · nadwaga", "30 · otyłość") and a note under the chart explains the WHO adult thresholds and that BMI ignores muscle and does not apply to children. Not checked on a device.
- **2026-12-08:** App lock step 2 (encrypted photos) planned: `docs/superpowers/plans/2026-12-08-app-lock-step2-encrypted-photos.md`. Claude's calls (check them): sealed file format `OWP1`‖nonce‖AES-GCM bound to the photo id; native AES-GCM via quick-crypto, benchmarked on the phone in Task 2 before anything else depends on it; photos shown through decrypted view files in `cache/photo-view`, deleted on lock, cold start and sign-out (cached export files too); disable decrypts before deleting the PIN wrap; a persisted migration flag resumes a crashed enable/disable. Known limit: picker/camera originals sit in the cache in plaintext until capture deletes them.
- **2026-12-08:** App lock step 2 (encrypted photos) built. The device check is pending (no device available to Claude), and so is the native AES benchmark (Task 2 Step 4: a 3 MB seal/open on the owner's RMX3851, target under 150 ms). Claude's calls: photo type sniffing reads a 4-byte header (`readHead`); the native `replace` is crash-safe (expo's overwrite-move deletes the target first, so `list` promotes a lone `.tmp`); disable keeps the migration flag until the wrap is gone, and a resumed `decrypting` flag under a live lock re-encrypts, so an interrupted disable means the user turns the lock off again; after a successful decrypt the session never seals again; sign-out releases the photo migrator; the lint errors that already existed in the lock files were fixed with no change in behaviour. Open questions for the owner: (a) a single undecryptable photo makes "turn off lock" fail every time, and only sign-out or reset gets past it; (b) migration runs synchronously and may freeze the UI for a few seconds with a large library, with no progress UI; (c) a thumbnail shown during a crash-resume can stay broken until the screen remounts.
- **2026-12-08:** App lock step 2, final review fixes. A controller "hold" around the camera/gallery/share sheet, so auto-lock no longer locks (and loses the shot) while they are open; decrypted view files are deleted on every trip to the background, not only on lock; a step-1 install with the lock already on now encrypts its old photos on the next unlock (marker `ow.lock.photos`); a failed "turn off lock" says the photos could not be decrypted (not the PIN) and re-seals what it decrypted; faster byte compare in the migration. Still open, for the device check: (d) on Android a share may end the hold before the app reports `active`, so after sharing the user may see the lock screen ("Od razu") or the export file may be deleted before a slow share target reads it; (e) a held picker that never returns keeps the app unlocked; (f) rare: if deleting the lock config fails after a successful re-seal, photos show as unavailable until the next lock/unlock. Also add to the device check: capture with "Od razu" and with a 30 s+ camera session, share an export with "Od razu", background > 5 min then check `cache/photo-view` is empty, update a step-1 phone with the lock on and check `head -c 4` on old photos. Note: merging to `main` releases the APK, so do the device check before merging.
- **2026-12-08:** App lock step 3 (encrypted database) planned: `docs/superpowers/plans/2026-12-08-app-lock-step3-encrypted-database.md`. Claude's calls (check them): DB key = HKDF-SHA256 of the data key (info `ownweigh-db-v1`), used as a SQLCipher raw key (no PBKDF2 per open); plaintext `ow_<k>.db` and encrypted `ow_<k>.sdb`, exports go to `.tmp` and a rename is the commit; when both exist the lock mode decides which wins, so a failed disable needs no re-encrypt; an encrypt that fails at unlock falls back to the plaintext file and retries next unlock; lock off with only an encrypted file (should not happen) deletes it and lets sync restore; every account file on the phone is migrated, not only the active one; while locked `session.db` is null, so an open form loses unsaved input on lock; a non-forced sign-out while locked answers "has pending". Task 1 is a device gate: SQLCipher really compiled in (`cipher_version`), open+query under 100 ms on the RMX3851, APK size noted. Step 2's device check is still pending and should be done first.
- **2026-12-08:** App lock step 3 (encrypted database) built. The device check is pending (no device available to Claude), including the plan's Task 1 gate: SQLCipher really compiled in (`PRAGMA cipher_version` not empty), open + query under 100 ms on the RMX3851, and the APK size change. If that gate fails, the fallback is approach B (photos only). Claude's calls (check them): the database stays closed while an enable or a disable runs, because a reopen in the middle of a disable could have deleted the fresh plain copy and then the encrypted one; the lock↔database wiring is a small pure module (`auth/account-data-link.ts`); the old "sync once after unlock" effect is gone, because every unlock opens a new sync engine whose triggers sync on start; the new failure message is `you.security.disableDbFailed` ("Nie udało się odszyfrować danych. Blokada pozostaje włączona — spróbuj ponownie."); the Security hint now says the data and photos are encrypted. Device check (record results here): (0) the Task 1 gate above; (1) lock off: `run-as <package> head -c 16 databases/ow_<k>.db` prints `SQLite format 3`; turn the lock on: only `ow_<k>.sdb` remains, its first bytes are not `SQLite format 3`, all screens show the same data; (2) lock the app: reminders still fire, tapping one shows the lock screen and then its screen; (3) unlock: data shows and a sync runs; add a weight and check it on the server; (4) force-stop while unlocked, relaunch: lock screen, then everything is there; (5) kill the app during enable with a large DB (`dev-seed`), relaunch, unlock: only `.sdb`, same row counts; (6) turn the lock off: only `.db`, readable with `sqlite3` after `adb pull` (debug build), same counts; (7) "Forgot PIN" while locked: no `ow_*` file left; (8) lock with "Od razu" mid-sync (airplane mode toggled): no crash, the next unlock syncs. The files live in `files/SQLite/` (expo-sqlite's folder), not `databases/`. Merging to `main` releases the APK, so do the device checks (step 2 and step 3) first.
- **2026-12-08:** Step 3 release build: `pnpm build:apk` succeeds, `audit-apk.sh` says AUDIT OK (no new permissions). The APK grew from 201.7 MB to 219.9 MB (+18.1 MB, all four ABIs; SQLCipher brings its own OpenSSL `libcrypto.so` per ABI). `libexpo-sqlite.so` contains `sqlcipher_export` and `cipher_version`, so SQLCipher is compiled in; the speed check (open + query under 100 ms on the RMX3851) still needs the phone.
- **2026-12-08:** App lock small fixes. "Forgot PIN" now always resets the lock, even when a sign-out step fails (before, the user could be stuck behind the lock screen). A PIN check that throws (store unreadable) shows "Nie udało się sprawdzić PIN-u" instead of hanging. In Security, an enable, PIN change or disable that throws shows the new message `you.security.failed` ("Coś poszło nie tak. Spróbuj ponownie.") instead of leaving the PIN pad stuck. The biometric switch can be turned off when the sensor is unavailable (turning it on still needs the sensor). Biometric, auto-lock and switch failures no longer cause unhandled promise errors. A database whose migrations fail on open is now closed instead of left open.
- **2026-12-08:** Owner's answers to the step 2 open questions: (a) one photo that cannot be decrypted blocking "turn off lock" is fine as is; (c) a thumbnail that stays broken after a crash-resume is fine as is; (b) add a progress bar. Done: the photo migration now converts one photo at a time and yields to the UI between photos, and a full-screen overlay (`MigrationProgress`, above the lock screen) shows "Szyfrowanie zdjęć" / "Odszyfrowywanie zdjęć", a bar and "N z M" while the lock is turned on or off or a crash-resume runs. Nothing shows when no photo needs converting. Claude's calls: the overlay blocks the app and has no cancel (the conversion can't be paused); only files that need converting are counted; a photo deleted or already converted while the migration waits is skipped, not counted as a failure; new photos are written plain while a disable decrypts (the app keeps running during it now), and sealed again if the disable fails; a crash-resume seals with a copy of the key, so a lock in the middle no longer wipes it. The database step after the photos has no progress of its own: the bar stays full until it ends. Strings are under `photos.migration`, because the lock's own strings are tested to make no encryption claims. Check on the device with many photos.
- **2026-12-08:** Today screen polish: all 12 critique findings (F1–F12) fixed by Sonnet agents one at a time (colorize, adapt, harden, clarify, layout, polish), then one Opus review, then a Sonnet pass fixing its findings. Typecheck and tests pass; nothing seen on the device yet (the phone ran a stale bundle while a rebuild ran). Claude's calls (check them): primary colour only for the weight progress and selected buttons; quick actions, icon tiles and the shot card are neutral surfaces, and unselected group buttons (all screens) use `surfaceVariant`; quick action "Samopoczucie" renamed "Nastrój" on Today only; the shot card has an outlined "Zapisz zastrzyk" button when the shot is due today or overdue, and the overdue hint is now only its screen-reader hint; recent rows open the entry's edit sheet (own entries) or the timeline; the weight hero shows "Zmierzono …" with a trend over up to 7 calendar days; a date line sits at the top; the button group wraps into 3+2 when the labels lack room (Today and the check-in sheet). Open for the owner: (a) rejected sync changes now show an error banner on Today and You, but there is no way to see which entries or to retry/discard them (the engine has no list or re-queue), and a rejected deletion can never be cleared, so the banner can stay forever: add engine support, or make the banner dismissable? (b) Charts, Timeline and the You screens still guess the status-bar height (`paddingTop` 56/64): apply the same inset and scrim there? (c) the weight hero stacks four quiet lines and every section uses the same entrance animation; the review suggests trimming.
- **2026-12-08 (later):** Owner chose: (a) make the rejected-changes banner dismissable, (b) apply the status-bar inset fix to every screen, (c) a before/after comparison page. Done, uncommitted. The banner's × stores how many changes were refused when it was hidden (`ow.rejectedDismissed`, per phone); it returns when the count grows past that mark, the mark follows the count down so a later rejection shows it again, and it is ignored until the engine publishes a real count (the blank status reads 0). The count stays under Ty → Serwer i konto. New `ui/ScreenScrollView` (real inset + 16 dp, scrim, refresh spinner offset) replaces the hard-coded 56/64 dp top padding on Today, Charts, Ty and all screens under it; Timeline and the photo viewer use the inset directly. Device check (release build 0.4.0/4000 installed over the real app, same key, data kept) found two bugs, both fixed: on Fabric a view with a Reanimated `entering` animation keeps its first frame if its layout changes mid-animation (the banner appearing late, the button group wrapping), so Today's sections overlapped; they now pair `entering` with a `layout` transition (`useLayoutTransition`). And the button group's fixed 60 dp wrap threshold broke "Zastrzyk" mid-word on a 361 dp screen; the threshold now comes from the longest label word (7.5 dp a character + 12). Comparison page with real before/after screenshots published privately as an artifact (it shows real weight data). The pre-change 0.4.0 APK was pulled from the phone for rollback.
- **2026-12-08:** Owner found the polished Today screen too grey (everything a neutral surface). Colour brought back through tonal containers, with primary still reserved for weight progress and selected buttons: unselected group buttons use `secondaryContainer` on every screen (Today, Charts, check-in sheet); entry icon tiles take a tone by kind, shared by Today and Timeline in `ui/KindTile.tsx` (weight and measurements on primaryContainer, shot and dose change on tertiaryContainer, check-in and photo on secondaryContainer); the shot card is `tertiaryContainer` with its countdown badge in solid `tertiary` and a filled tertiary "Zapisz zastrzyk" button. Chart cards stay neutral (`elevation.level2`). Not yet seen on the device.
- **2026-12-08:** Visual snapshots design (`docs/superpowers/specs/2026-12-08-visual-snapshots-design.md`). Why: check designs without the phone, let Claude see screens while debugging, catch regressions like overlapping text. Decided: Maestro driving a dedicated headless emulator (Google APIs image, root for a pinned clock); real sign-in through a separate throwaway dev stack in Docker (no screenshot mode in the app); fixture data only, baselines committed; font scale 1.0 and 1.3 plus a few shots with animations on. App lock stays off in every flow (FLAG_SECURE blacks out screenshots); the lock screen is checked by hand. Full run always starts fresh; a single-flow run reuses the warm stack and signed-in app for speed. Waiting for the owner's approval of the design.
