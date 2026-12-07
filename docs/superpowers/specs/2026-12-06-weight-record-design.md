# Weight Record: Design

_Date: 2026-12-06. Status: draft for approval. Background and the full discussion: `docs/brainstorm.md`._

Items marked **(builder's call)** are left to whoever implements. Items marked **(Claude's call)** were proposed during brainstorming and not contradicted. Everything else was decided by the owner.

---

## 1. Intent

A private weight-loss tracker for people on GLP-1 medication (Ozempic and similar). It starts with two users: the owner and their wife.

**Why build it instead of using an existing app (e.g. Shotsy):** data ownership. The owner doesn't want medical data, and later progress photos, kept by a third party "somewhere" where anyone might access it. Every piece of data lives on a server the user hosts. **This principle overrides convenience everywhere.**

### Goals (MVP)
- Log weight, body measurements, medication shots, and check-ins (how you feel, side effects).
- Local reminders for the shot and for measurements.
- A timeline of everything, and graphs that show progress, including against dose changes.
- Optional, revocable, per-category sharing with other users on the same server (e.g. husband and wife).
- Works fully offline and syncs with the self-hosted server when it can reach it.
- A polished, animated, Android-native look (Material 3 Expressive, direction C).
- Polish UI first, with all text translatable.

### Non-goals (MVP)
- ~~Progress photos~~ (built; see the progress photos spec).
- Groups (planned later; person-to-person sharing covers the MVP).
- End-to-end encryption (maybe later; you own the server, so you own the data).
- iOS builds (React Native keeps this open, but nothing is done or tested for it).
- Imperial units, a web dashboard, an admin UI, Health Connect / smart-scale import, Play Store release.

### Anti-goals (would make it a failure even if it works)
- Any user data, including crash reports, analytics or usage pings, leaving the user's phone for anywhere other than **their own server**. No analytics, crash-reporting, ads or other "phone home" SDKs. No Expo cloud services (EAS Build, EAS Update/OTA, Expo push).
- The app being unusable without a network connection.
- Shared data the owner can't take back. Revoking a share must remove the data from the recipient's app.
- Passwords stored or handled by our server.

## 2. Constraints

- **Platform:** Android phone app. Distributed as a signed APK (sideloaded).
- **Owner's skills:** strongest in JavaScript/TypeScript; some Kotlin/Java. Code should be TypeScript wherever possible.
- **Self-hostable server:** one Docker image, configured by environment variables, reachable over **HTTPS** however the host chooses (reverse proxy, VPN, public domain). The server itself speaks plain HTTP behind the host's TLS termination. The app requires `https://` in production; plain `http://` is allowed only in dev builds.
- **Login:** an external SSO provider via **OpenID Connect**, configured on the server. Any standard provider (Authentik, Keycloak, Authelia, Pocket ID, Zitadel, ...).
- **Scale:** a handful of users per server, thousands of records each. No need for horizontal scaling.

## 3. Approaches considered

| Option | Summary | Outcome |
|---|---|---|
| **A. All TypeScript: React Native (Expo) app + Node server** | One language; app and server share types and validation; iPhone possible later; Reanimated/Skia give strong animation. Costs: not fully native, deep Android features via plugins. | **Chosen**, with **NestJS** as the server framework (owner's choice). |
| B. Native Kotlin + Jetpack Compose app + Node server | Most native feel and Android integration. Costs: two languages, the app in the owner's weaker one, no shared code, Android only. | Rejected. |
| Kotlin Multiplatform + Ktor | Shared code, but all in the weaker language. | Dropped. |
| Flutter | New language, no gain. | Dropped. |
| Web app / PWA | Unreliable scheduled reminders; web push on Android goes via Google. | Dropped. |
| Capacitor | Web skills, but weakest native feel and animations. | Dropped. |
| Google Sheets as storage (original idea) | Free sync and sharing via Drive, but Google is a third party, plus API quotas and OAuth friction. | Dropped in favour of self-hosting from day one. |

## 4. Architecture

```
weight-record/                      pnpm workspace monorepo
  apps/
    mobile/                         Expo (React Native) app, TypeScript
    server/                         NestJS API, TypeScript, Docker image
  packages/
    shared/                         zod schemas, types, constants, sync protocol, pure logic
  docs/
  docker-compose.dev.yml            server + test OIDC provider for local development
  docker-compose.example.yml        production example for self-hosters
```

```
 ┌──────────── phone ────────────┐            ┌──────── self-hosted ────────┐
 │ UI (Expo Router, Reanimated)  │            │ NestJS API                  │
 │   ↕ live queries              │  HTTPS     │   OIDC token guard (jose)   │
 │ SQLite (expo-sqlite + Drizzle)│ ◀────────▶ │   Sync, sharing, config     │
 │ Sync engine (push/pull)       │  /api/...  │ SQLite (better-sqlite3 +    │
 │ Local notifications           │            │   Drizzle), file in /data   │
 │ Tokens in secure storage      │            └─────────────────────────────┘
 └───────────────────────────────┘                        ▲
            │ login in browser tab (PKCE)                  │ verifies tokens (JWKS)
            ▼                                              │
      ┌──────────────── SSO provider (OIDC) ───────────────┘
```

- **Offline-first:** the UI only reads and writes the local database. The sync engine moves changes to and from the server in the background. Nothing in the UI waits on the network, except login and the first sync.
- **Single writer per record:** only the owner's devices can change a record. Shares are view-only. This keeps sync conflicts trivial.

### Stack
| Area | Choice |
|---|---|
| Monorepo | pnpm workspaces (Claude's call) |
| Language | TypeScript everywhere, strict mode |
| Validation and types | zod schemas in `packages/shared`, used by app and server (Claude's call) |
| Server | NestJS, zod validation pipe (e.g. `nestjs-zod`), Drizzle ORM on SQLite via `better-sqlite3`, `jose` for JWT/JWKS, OpenAPI via `@nestjs/swagger` (Claude's call) |
| Server DB | SQLite (WAL mode), one file in a mounted `/data` volume. Drizzle migrations run on startup. Postgres stays possible later via Drizzle (Claude's call) |
| App | Expo (development builds / prebuild, not Expo Go), Expo Router, expo-sqlite + Drizzle (with live queries), Reanimated, react-native-svg and/or Skia, expo-notifications (local only), expo-auth-session (OIDC + PKCE), expo-secure-store, i18next + react-i18next + expo-localization |
| Charts | Skia-based charting (e.g. Victory Native) or hand-drawn with Skia/SVG **(builder's call)** |
| Material 3 components | react-native-paper (MD3) as a base where it fits, plus custom components for the Expressive parts (scalloped shapes, wavy progress, shape morphing) **(builder's call on the exact split)** |
| Tests | Vitest for `shared` and server unit tests, Nest e2e tests with supertest, jest-expo for app logic **(builder's call on tools)** |

## 5. Data model

All synced tables share these columns:

| Column | Notes |
|---|---|
| `id` | UUIDv7, generated on the device that creates the record (works offline) |
| `owner_id` | the user who owns the record |
| `created_at`, `updated_at` | UTC timestamps (ISO 8601 / epoch ms) set by the owner's device |
| `deleted_at` | soft delete (null when live); deletes must sync |
| `rev` | **server only**: a monotonically increasing integer assigned on every accepted write (a global sequence across all tables). Used as the pull cursor. |

All weights are in **kg**, all lengths in **cm**, all doses in **mg**. Metric only.

| Entity | Fields (besides the common ones) | Sharing category |
|---|---|---|
| `users` (server-only, not synced as data) | `oidc_issuer`, `oidc_subject` (unique pair), `email`, `display_name`, `created_at` | n/a |
| `profile` (one per user) | `height_cm`, `start_weight_kg`, `start_date`, `goal_weight_kg` | `weight` |
| `weight_entries` | `measured_at`, `weight_kg`, `note?` | `weight` |
| `measurement_types` | `key?` (for built-in types: `waist`, `hips`, `chest`, `neck`, `upper_arm`, `thigh`), `custom_name?`, `sort_order`, `archived` | `measurements` |
| `measurement_sessions` | one measuring occasion; groups the entries taken together (see the [progress photos spec](2026-12-07-progress-photos-design.md)) | `measurements` |
| `measurement_entries` | `type_id`, `measured_at`, `value_cm`, `session_id?` | `measurements` |
| `photos` | progress photo metadata (`taken_at`, size, optional `session_id`); the JPEG is uploaded separately to the server (see the [progress photos spec](2026-12-07-progress-photos-design.md)) | `photos` |
| `medications` | `name`, `schedule` (JSON, see below), `active`, `started_on` | `medication` |
| `dose_changes` | `medication_id`, `dose_mg`, `effective_from` | `medication` |
| `shots` | `medication_id`, `taken_at`, `dose_mg`, `site` (`abdomen_left`, `abdomen_right`, `thigh_left`, `thigh_right`, `arm_left`, `arm_right`), `note?` | `medication` |
| `checkins` | `at`, `mood` (1–5), `note?` | `notes` |
| `side_effects` | `checkin_id`, `tag` (built-in key or `custom`), `custom_name?`, `severity` (1 mild, 2 moderate, 3 severe) | `notes` |
| `reminder_rules` | `kind` (`measurement`, `weigh_in`), `schedule` (JSON), `enabled` | never shared |
| `shares` | `recipient_id`, `categories` (set of `weight`, `measurements`, `medication`, `notes`, `photos`), `revoked_at?` | n/a (visible to owner and recipient) |

- **Built-in side-effect tags:** nausea, vomiting, constipation, diarrhea, heartburn, fatigue, headache, dizziness, low appetite, injection-site reaction; plus custom.
- **Schedules** (`packages/shared`, zod): `{ type: "weekly", weekday: 1–7, time: "HH:mm" }` or `{ type: "every_n_days", n, anchor_date, time }`. Times are local wall-clock time on the phone.
- **Shot reminders** come from each active medication's schedule. No separate reminder rule.
- **Shot schedules are fixed to the calendar (owner's decision).** The next shot is due at the next scheduled slot (e.g. every Sunday at 18:00), whenever the last shot was actually taken. The user can change the schedule (e.g. move the day) in settings. A shot logged on or after a slot's reminder time, or within the 2 days before it **(builder's call on the exact window)**, counts for that slot. A slot passes without a shot logged → the shot is **overdue**: the Today badge shows the overdue state instead of a countdown, and **one follow-up reminder** fires a few hours after the original (Claude's call; no repeated nagging).
- **Built-in measurement types** are created for a user when their profile is first set up, and labelled through i18n keys. Custom types have a user-entered name.
- **Default values** in forms: a new shot defaults to the medication's current dose (latest `dose_changes` row whose `effective_from` ≤ now) and to the **suggested next site**: the next site in a fixed rotation order after the last logged one.
- **Photos:** a `photos` entity (metadata synced like the rest; the image file uploaded separately to the server's `/data/photos` folder) under the `photos` sharing category. Design: [progress photos spec](2026-12-07-progress-photos-design.md).

## 6. Sync protocol

Lives in `packages/shared` (types + pure merge logic) and is implemented by both sides.

**Push** (`POST /api/sync/push`): the client sends every local record changed since its last successful push (tracked by a local dirty flag). For each record:
- Reject it if `owner_id` isn't the caller.
- Upsert it if it's new, or if its `updated_at` ≥ the stored `updated_at` (last write wins; on an exact tie, the incoming write wins). Assign a new `rev`.
- Otherwise ignore it (the server has a newer version, which the client will pull).
- Validate it with the shared zod schemas. Respond with per-record results.

**Pull** (`GET /api/sync/pull?since=<rev>`): returns, in pages:
1. All records with `rev > since` that the caller can see: their own, plus records of owners who have an **active share** to the caller covering the record's category.
2. For a share granted after `since`: **all** of that owner's records in the newly shared categories, regardless of `rev` (the recipient has never had them).
3. The caller's current **visibility map**: `{ ownerId → categories[] }` for every active share to the caller, plus the display names of those owners.
4. The new cursor (`rev` to send next time).

The client applies the records, then **purges** every local record whose owner isn't the caller and isn't covered by the visibility map. That's how revoking works.

**When it syncs:** on app start, on return to foreground, after local writes (debounced), on network regained, and on pull-to-refresh. No background sync while the app is closed in the MVP **(builder may add WorkManager-style background fetch if cheap)**.

**Deletes erase content (Claude's call).** When a record is deleted, the server keeps only a tombstone: `id`, `owner_id`, `deleted_at`, `rev`. All health data fields are cleared. Phones apply the tombstone, then remove the row locally once it has been pushed. Tombstones stay on the server so that offline devices learn about the delete.

**Local data per account (Claude's call).** The phone keeps a separate local database for each (server URL, account) pair. Signing out deletes that local database and the stored tokens. If changes haven't synced yet, the app warns the user and offers to sync first, or to sign out anyway and lose them. Changing the server URL means signing out and starting fresh. Two people's data never mix on one phone.

**Sync status** is visible in the UI (last synced, pending changes, offline, signed-out / server unreachable), so the user can tell their data has reached their server.

## 7. Authentication (OIDC)

**Server configuration (env vars):** `OIDC_ISSUER`, `OIDC_CLIENT_ID` (a public client used by the app), optional `OIDC_AUDIENCE`, optional `OIDC_REQUIRED_GROUP` + `OIDC_GROUPS_CLAIM` (default `groups`), `PUBLIC_URL`.

**Flow:**
1. First run: the user enters the server URL. The app calls `GET /api/config` (public), which returns the issuer, client ID, scopes and server version.
2. The app runs Authorization Code + PKCE via expo-auth-session in a browser tab, with redirect URI `weightrecord://auth/callback`. Scopes: `openid profile email offline_access` (plus `groups` if configured).
3. Tokens (access + refresh) are stored in expo-secure-store. The app refreshes silently, and offline use never requires a valid token.
4. Every API call sends `Authorization: Bearer <access token>`. A Nest guard verifies the JWT signature against the issuer's JWKS (cached), and checks `iss`, `exp`, audience/`azp` and the optional group.
5. **Just-in-time accounts:** the first valid request from an unknown `(iss, sub)` creates the user, with email and name taken from the token claims (or the userinfo endpoint).

**Requirement:** the provider must issue **JWT access tokens** (Authentik, Keycloak, Zitadel and Pocket ID do by default; Authelia can be configured to). The README states this. Supporting opaque tokens via the userinfo endpoint is out of scope **(builder may add it if trivial)**.

**Dev:** `docker-compose.dev.yml` starts the server plus a lightweight OIDC provider with a static test user (e.g. Dex). The Android emulator reaches it via `10.0.2.2`. Dev builds allow `http://`.

## 8. Sharing

- Off by default. In **You → Sharing**, a user adds a recipient by **email of an existing user on the same server** (the server confirms the user exists, without revealing anything else), then picks categories: weight, measurements, medication, notes, photos.
- **View-only.** The recipient can't change anything.
- **Change or revoke** at any time. The recipient's app drops the data at its next sync.
- The **recipient** sees the owner in a **person switcher** (a segmented button on Today, Timeline and Charts, as in mockup C). Charts can overlay their weight trend on yours (**comparison**), as a relative change (kg lost / % lost) so different starting weights compare fairly.
- The recipient can hide a share they don't want to see **(builder's call whether to include in MVP)**.
- **For now, the `weight` category includes the whole profile** (goal weight, height, start weight), so the recipient sees the sharer's progress toward the goal (owner's decision). **Later:** make this configurable (e.g. share the goal separately).
- A recipient never gets reminders for the sharer's schedules.

## 9. Reminders (local notifications)

- Scheduled on the phone with expo-notifications. No push service, no server involvement.
- **Shot:** at each active medication's scheduled time. Tapping opens the shot log, pre-filled with dose and suggested site. Logging the shot clears or reschedules it.
- **Measurements:** per `reminder_rules` (every N days or weekly on a weekday, at a time).
- **Weigh-in:** optional rule, same shape.
- Reschedule everything after any schedule change, on app start, and after sync (rules sync between a user's own devices). Ask for notification permission (Android 13+) during onboarding, explaining why.
- **Verify (builder):** that scheduled notifications survive a phone reboot with expo-notifications on current Android; if not, add a boot-time reschedule.
- **Exact alarms (owner's decision, 2026-12-06):** reminders use exact alarms. The app declares `USE_EXACT_ALARM` (auto-granted on Android 13+; the APK is only built locally and sideloaded, so no store policy applies).

## 10. App screens and UX

Visual direction **C: Android-native, playful (Material 3 Expressive)**. The approved mockup is in `.superpowers/brainstorm/*/content/visual-style.html` (column C).

- **Look:** tonal greens from a jade seed (e.g. surface `#F1F7F1`, primary `#1F6B45`, primary container `#BDEDC9`, secondary container `#CFE9D7`), a peach tertiary (`#FFDCC6`) for the shot, and a rounded friendly sans (Rubik in the mockup; **builder's call** on the final font, bundled in the app, not fetched from Google at runtime). Large, varied corner radii; shapes differ by hierarchy.
- **Signature elements:** the scalloped "cookie" countdown badge for the next shot, the wavy progress line from start weight to goal, segmented person switcher, button groups for quick logging, a navigation bar with a pill-shaped active indicator.
- **Motion:** spring-based (Reanimated). The cookie badge morphs into a check mark when the shot is logged; sheets and cards spring open; charts animate when data changes; the wavy line moves gently. All motion respects the system's reduced-motion setting.
- **Dark mode:** follow the system, with a tonal dark palette from the same seed **(builder's call on exact tones)**.

**Screens:**
1. **Onboarding:** server URL → sign in → profile (height, start weight and date, goal) → medication (name, current dose, schedule; can be skipped) → reminders + notification permission.
2. **Today** (home, as mockup C): current weight with the wavy progress line, next shot badge, quick-log buttons (weight, shot, check-in, measurement), latest entries, sync status.
3. **Log sheets** (bottom sheets): weight, measurements (all types in one sheet, fill any), shot (dose and site pre-filled; site picker as a simple body diagram or list, **builder's call**), check-in (mood 1–5, side-effect tags with severity, note).
4. **Timeline:** one chronological feed of all entry types, grouped by day, filterable by type. Edit or delete your own entries from here.
5. **Charts:** weight (raw points + smoothed trend line + goal line + dose-change markers), each measurement over time, side effects over time against dose, comparison with a person who shares with you. Ranges: 1M / 3M / 6M / all. Smoothing method: **builder's call** (e.g. exponential moving average).
6. **You:** profile and goal, medications and dose history, reminders, sharing, export, server and account (server URL, signed-in user, sign out), language (Polish only in the MVP, but the switch exists in code).

**Small reactions (owner's decision):** at real milestones (e.g. every 5 kg lost, goal reached, first month on medication), show a short line and a brief, playful Expressive animation. Never react negatively to a gain, and use no streaks or guilt. Which milestones exactly: **builder's call**.

Empty states invite the first action ("Zapisz pierwszą wagę"), and errors say what happened and how to fix it.

## 11. Language and formatting

- **Polish first.** Every UI string lives in translation JSON files (`apps/mobile/src/i18n/pl.json`), and no hard-coded user-facing text. Adding a language means adding a file.
- Numbers, dates and units are formatted per locale through `Intl` (`92,4 kg`, `6 grudnia`), with Polish plural rules (e.g. "1 dzień / 3 dni / 5 dni").
- Built-in measurement types, side-effect tags and injection sites are stored as **keys** and translated at display time.
- Server error messages are codes that the app translates. The server itself doesn't need i18n.

## 12. Delete account

- **You → Account → Delete my account and all my data** (owner's decision: in the MVP). Requires an explicit confirmation (e.g. typing a confirmation word).
- The server **hard-deletes** all of the user's records and tombstones, revokes all their shares (in both directions), and deletes the `users` row. Recipients' phones purge that user's data at their next sync (the owner disappears from the visibility map).
- The phone then deletes its local database and tokens, and returns to onboarding. The account at the SSO provider is untouched; signing in again creates a fresh, empty account.
- Suggest exporting first (link to Export on the confirmation screen).

## 12a. Export

- **You → Export:** builds a **JSON** file (everything, one document) and a **ZIP of CSVs** (one per entity) from the local database, and opens the Android share sheet. Only the user's own data is included, not shared data.
- Since schema version 2 the export also contains measurement sessions and photos: the JSON has their metadata, the ZIP has `measurement_sessions.csv`, `photos.csv` and the images as `photos/<id>.jpg` (see the [progress photos spec](2026-12-07-progress-photos-design.md)).
- Self-hosters also own the SQLite file. The README explains backups (stop the container or use SQLite's online backup, then copy `/data`).

## 13. Server API surface (indicative)

| Endpoint | Purpose |
|---|---|
| `GET /api/config` | public: OIDC settings, server version, minimum app version |
| `GET /api/health` | public: liveness |
| `GET /api/me` | current user |
| `POST /api/sync/push` | push changes |
| `GET /api/sync/pull?since=` | pull changes + visibility map |
| `GET /api/users/lookup?email=` | check a share recipient exists (returns id + display name only) |
| `PUT /api/photos/:id` | upload a photo JPEG (owner of a live `photos` record only) |
| `GET /api/photos/:id` | download a photo (owner, or recipient of an active share with the `photos` category) |
| `DELETE /api/me` | delete the account and all its data (§12) |
| `POST/PATCH /api/shares` | create, change or revoke shares (shares may also simply sync as records **(builder's call)**) |

All endpoints except `config` and `health` require a valid token. API docs are served by Nest's OpenAPI module.

## 14. Deployment and security

- One Docker image (multi-stage build, non-root user). Volume: `/data`. Env vars: see §7, plus `PORT`, `LOG_LEVEL`.
- `docker-compose.example.yml` and a README section: run behind any HTTPS reverse proxy (Caddy example), set up an OIDC client in your provider (public client, PKCE, redirect URI `weightrecord://auth/callback`).
- Logs never contain health data or tokens.
- Request body size limits, and basic rate limiting on public endpoints.
- No outbound network calls from the server except to the OIDC issuer (discovery, JWKS, userinfo).

## 15. Build and distribution

- Release APK built locally (`expo prebuild` + Gradle, or `eas build --local`), signed with the owner's keystore (kept out of the repo). Sideloaded.
- `EXPO_NO_TELEMETRY=1` in scripts. No `expo-updates`. No Firebase config.
- The app checks the server's `minimum app version` from `/api/config` and asks the user to update if it's too old.

## 16. Repository and docs

- Not yet a git repository. Initialise it as part of the first implementation step, with `.superpowers/`, build outputs, keystores and `.env` files git-ignored.
- `docs/brainstorm.md` stays the running log of decisions. This design doc is the source of truth for the build.

## 17. Left to the builder

Exact library versions; chart library; react-native-paper vs fully custom components; font; dark palette; test tooling; smoothing method for the weight trend; site picker UI; background sync; userinfo fallback for opaque tokens; whether shares sync as records or via dedicated endpoints; pagination sizes; folder structure inside each app; lint/format setup (ESLint + Prettier suggested); CI (none required for the MVP).
