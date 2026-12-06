# Weight Record MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Weight Record MVP: an offline-first Android app (Expo) that syncs with a self-hosted NestJS + SQLite server, signs users in through their own OIDC provider, and supports view-only, revocable sharing.

**Architecture:** A pnpm monorepo. `packages/shared` holds the zod schemas, the sync protocol and pure domain logic, and both sides use it. `apps/server` is a NestJS API that stores every synced record in one generic SQLite table: typed columns for sync metadata, a JSON column for the health fields. It checks OIDC JWTs against the issuer's JWKS. `apps/mobile` is an Expo app with one local SQLite database per (server, account). The UI only reads and writes that database. A sync engine pushes dirty rows and pulls by cursor.

**Tech Stack:** Node 24, pnpm 12, TypeScript (strict), zod 4, Vitest. Server: NestJS 11, nestjs-zod, @nestjs/swagger, @nestjs/throttler, Drizzle ORM + better-sqlite3, jose. Mobile: latest stable Expo SDK (development builds, no Expo Go), Expo Router, expo-sqlite + Drizzle, react-native-paper (MD3), Reanimated, @shopify/react-native-skia + victory-native (XL), expo-notifications, expo-auth-session, expo-secure-store, expo-network, i18next. Dev OIDC: Keycloak in Docker.

**Spec:** `docs/superpowers/specs/2026-12-06-weight-record-design.md` (wins on any conflict). Context: `PRODUCT.md`, `docs/brainstorm.md`.

## Global Constraints

- No telemetry, analytics, crash-reporting, ads or "phone home" SDKs. No Expo cloud services: no EAS Build (cloud), no `expo-updates`, no Expo push, no Firebase config.
- `EXPO_NO_TELEMETRY=1` is set in every mobile script.
- The only network destinations: the phone talks to the user's server and the OIDC issuer. The server talks only to the OIDC issuer (discovery, JWKS, userinfo).
- Never use `@react-native-community/netinfo`: by default it pings Google for reachability. Use `expo-network`.
- Fonts are bundled at build time and never fetched at runtime.
- Production requires `https://`. Plain `http://` works only in the development variant, both in the URL check and in Android cleartext config.
- Logs never contain health data or tokens. Never log request bodies or `Authorization` headers.
- TypeScript strict everywhere. Wire and TS names are camelCase. DB columns are snake_case (Drizzle `casing: 'snake_case'`).
- Metric only: kg, cm, mg. Timestamps are epoch milliseconds (UTC integers). Calendar dates are `YYYY-MM-DD` strings. Schedule times are local wall-clock `HH:mm`.
- Record ids are UUIDv7 created on the device, with two exceptions: `profile.id === ownerId`, and built-in measurement types use `builtinMeasurementTypeId(ownerId, key)` (UUIDv5). Both are deterministic, so two offline devices never create duplicates.
- Deletes win: a tombstone always beats a live write, on the server and on the phone.
- No hard-coded user-facing text in `apps/mobile`. Every string comes from `apps/mobile/src/i18n/pl.json`, enforced by ESLint `i18next/no-literal-string`.
- Server errors are `{ code: ErrorCode }` from `packages/shared`. The app translates the code.
- All motion respects reduced motion (`useReducedMotion()` from Reanimated).
- Voice: factual with a little warmth. Never react negatively to a gain. No streaks, no guilt.
- Commit after each task. Never commit `.superpowers/`, `.env*`, keystores, `*.db` or build outputs.

## Review Focus

1. **Edit while a push is in flight.** A record edited on the phone after it was read for push, but before the response arrives, must stay dirty and be pushed next time. Task 19 pins this with `keeps row dirty when edited during push`.
2. **Shot reminders across a DST change.** A weekly Sunday 18:00 schedule fires at 18:00 local on both sides of 2026-03-29 and 2026-10-25 (Europe/Warsaw). Task 23 pins this with `weekly slot keeps 18:00 local across DST`.
3. **Narrowed, revoked and re-granted shares.** Removing a category purges it from the recipient. Granting it again later delivers the old records, even though their `rev` is below the recipient's cursor. Task 11 pins this with `re-grant backfills records older than cursor` and `narrowing categories hides them from visibility`.
4. **Grant backfill larger than one page.** When a new grant gives 1,200 records the same visible rev, paging returns each exactly once. Task 11 pins this with `pages through backfill with equal vrev without loss or duplicates`.
5. **Two accounts on one phone never mix.** Signing out as A and in as B (or switching server) shows none of A's data. The sign-out warning appears when changes haven't synced. Tasks 19 and 21 pin this with `databases are isolated per account` and `signOut refuses silently losing dirty rows`.

---

## File Structure

```
weight-record/
  .gitignore  .editorconfig  .prettierrc.json  eslint.config.mjs
  package.json  pnpm-workspace.yaml  tsconfig.base.json  vitest.config.ts (root: scripts tests)
  scripts/check-privacy.mjs           banned-dependency scan of pnpm-lock.yaml
  scripts/check-privacy.test.mjs
  scripts/dev-token.sh                 password-grant token from dev Keycloak (dev realm only)
  scripts/smoke.sh                     end-to-end API smoke test against docker-compose.dev
  docker-compose.dev.yml               keycloak + server (network_mode: host)
  docker-compose.example.yml           production example
  dev/keycloak/weight-record-realm.json
  README.md
  packages/shared/
    src/index.ts
    src/constants.ts                   categories, entities, sites, keys, tags
    src/ids.ts                         newId, builtinMeasurementTypeId
    src/schemas/common.ts              base fields, schedule, date/time formats
    src/schemas/entities.ts            per-entity zod schemas
    src/schemas/sync-record.ts         live/tombstone union, CATEGORY_OF
    src/protocol/api.ts                request/response DTOs, ErrorCode, ConfigResponse
    src/protocol/cursor.ts             encodeCursor/decodeCursor
    src/protocol/merge.ts              shouldServerAccept, resolveIncoming, isVisibleTo
    src/logic/schedule.ts              slot computation
    src/logic/shots.ts                 shotStatus, nextSite, currentDose
    src/logic/trend.ts                 ema trend, relative series, weekly side effects
    src/logic/milestones.ts
    src/logic/version.ts               compareVersions
    test/*.test.ts                     (mirrors src)
  apps/server/
    Dockerfile  drizzle.config.ts  vitest.config.ts  drizzle/ (generated migrations)
    src/main.ts  src/app.module.ts
    src/config/env.ts                  zod-parsed env
    src/common/errors.ts               AppException + global filter → { code }
    src/db/schema.ts  src/db/db.module.ts  src/db/rev.ts
    src/auth/token-verifier.ts  src/auth/auth.guard.ts  src/auth/current-user.ts  src/auth/userinfo.ts
    src/users/users.service.ts  src/users/me.controller.ts  src/users/lookup.controller.ts
    src/sync/push.service.ts  src/sync/pull.service.ts  src/sync/sync.controller.ts
    src/shares/shares.service.ts  src/shares/shares.controller.ts
    src/public/public.controller.ts    /api/config, /api/health
    test/helpers/oidc.ts               local keypair, token minting, fake JWKS
    test/helpers/app.ts                test app factory with temp DB
    test/*.e2e.test.ts  src/**/*.test.ts
  apps/mobile/
    app.config.ts  metro.config.js  babel.config.js  vitest.config.ts  jest.config.js
    plugins/withReleaseSigning.js
    scripts/audit-apk.sh
    app/                               Expo Router routes (thin; import from src/features)
      _layout.tsx  index.tsx
      onboarding/{server,sign-in,profile,medication,reminders}.tsx
      (tabs)/_layout.tsx  (tabs)/index.tsx  (tabs)/timeline.tsx  (tabs)/charts.tsx  (tabs)/you/index.tsx
      you/{profile,medications,reminders,sharing,export,account}.tsx
      log/{weight,measurements,shot,checkin}.tsx        presentation: formSheet
    src/i18n/{index.ts,pl.json,format.ts}
    src/theme/{tokens.ts,theme.ts,motion.ts,fonts.ts}
    src/config/server-url.ts           validateServerUrl, fetchServerConfig
    src/auth/{oidc.ts,token-store.ts,session.ts,accounts.ts}
    src/api/client.ts                  authorized fetch, 401 → refresh once
    src/db/{schema.ts,open.ts,mapping.ts,repo.ts}  src/db/migrations/ (drizzle-kit, driver expo)
    src/sync/{engine.ts,status.ts,triggers.ts}
    src/reminders/{plan.ts,scheduler.ts,permissions.ts}
    src/export/{build.ts,csv.ts,share.ts}
    src/features/{today,log,timeline,charts,you,onboarding,sharing}/...
    src/ui/{CookieBadge,WavyProgress,PersonSwitcher,ButtonGroup,SyncStatusChip,EmptyState}.tsx
    src/ui/shapes.ts                   scallopPath, wavyPath, checkPath (pure)
    test/**  (vitest: pure + db via better-sqlite3)   src/**/*.rntest.tsx (jest-expo)
```

## Decisions This Plan Makes (from the spec's builder's calls)

| Topic | Decision |
|---|---|
| Server storage | One `records` table (`id, entity, owner_id, category, created_at, updated_at, deleted_at, rev, data JSON`). A tombstone keeps `entity` and `category` (not health data) and sets `data = NULL`. The entity fields stay as the spec defines them, checked by the shared zod schemas. |
| Pull cursor | Opaque string `"<vrev>:<id>"`, initially `"0"`. `vrev` = max(record.rev, grant rev of the covering share category). This one rule handles both "rev > since" and "newly granted share". |
| Shares | Dedicated endpoints, not synced as records (they need server-side checks and are only useful online). Recipients learn about shares only from the pull's visibility map. |
| Recipient "hide share" | Not in the MVP. |
| Shot window | A shot counts for slot S if `S − 48h ≤ takenAt < next(S) − 48h`. Follow-up reminder at `S + 4h`. |
| Reminder scheduling | Date triggers for the next 10 occurrences of each rule, plus a follow-up for each shot slot. Idempotent "cancel all, schedule plan" on every reschedule. |
| Trend smoothing | Time-aware EMA, half-life 7 days. |
| Milestones | Every 5 kg lost from start weight; goal reached; 30 days since the first shot. Each is shown once per device. |
| Charts | victory-native (XL, Skia). Goal line and dose markers drawn in Skia inside the chart. |
| Components | react-native-paper MD3 for inputs, lists, dialogs, SegmentedButtons and the nav bar (`BottomNavigation.Bar`). Custom Skia components for the cookie badge, wavy line and button group. |
| Font | Rubik via `@expo-google-fonts/rubik` (TTFs bundled by the expo-font config plugin). |
| Dark palette | Generated from seed `#1F6B45` with `@material/material-color-utilities` (TonalSpot). The light palette uses the spec's exact hex values. |
| Site picker | Six-item list with the suggested site preselected (no body diagram in the MVP). |
| Mobile tests | Vitest for pure logic, the DB and sync (better-sqlite3 runs the same Drizzle schema and migrations). jest-expo + @testing-library/react-native for a few component tests (`*.rntest.tsx`). |
| Dev networking | `adb reverse tcp:3000 tcp:3000` and `adb reverse tcp:8080 tcp:8080`, so the phone and the server both see the issuer as `http://localhost:8080/...`. This avoids the token `iss` mismatch that `10.0.2.2` would cause. |
| Dev variant | App id `<appId>.dev`, scheme `weightrecord-dev`, cleartext allowed. Production: scheme `weightrecord`, redirect `weightrecord://auth/callback`, no cleartext. |
| Background sync | Not in the MVP. |
| Opaque tokens | Not supported. Userinfo is used only to fill a missing email or name at account creation. |

## Inputs Needed From You (and before which task)

1. **Android application id and app display name: placeholder kept for now (owner, 2026-12-06).** Use `pl.weightrecord.app` and "Weight Record". ⚠️ **The application id becomes hard to change once a release APK holding real data is installed on a phone.** Android treats a new id as a different app: the old app and its local data stay behind, and its reminders keep firing until it's uninstalled. Changing it is free until then. The display name can change at any time. Reminders are built into Tasks 14, 33 and 39 (see "App id checkpoint").
2. ~~Before Task 29: exact alarms.~~ **Decided 2026-12-06: exact alarms on.** Declare `USE_EXACT_ALARM`. It is auto-granted on Android 13+, and the APK is only built locally and sideloaded, so no store policy applies. This overrides the spec's "exact timing isn't required".
3. **Before Task 39: release keystore.** You create it with `keytool` outside the repo. The plan reads `WR_KEYSTORE_PATH`, `WR_KEYSTORE_PASSWORD`, `WR_KEY_ALIAS` and `WR_KEY_PASSWORD` from the environment or `~/.gradle/gradle.properties`.
4. **Not blocking, your SSO provider.** Dev and tests use Keycloak. Once you pick a provider, check that it issues JWT access tokens and what its groups claim is called (`OIDC_GROUPS_CLAIM`). The README will list the steps per provider.
5. **Defaults to confirm or change at any time:** shot window (48 h before) and follow-up (+4 h); milestones list; trend half-life (7 days); no "hide share" in the MVP.

---

# Phase 1: Repository

### Task 1: Monorepo skeleton, lint, format, test runner

**Files:**
- Create: `.gitignore`, `.editorconfig`, `.prettierrc.json`, `eslint.config.mjs`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `README.md` (title + one paragraph + "see docs/")

- [ ] **Step 1: `git init -b main`**
- [ ] **Step 2: Write `.gitignore`** with: `.superpowers/`, `node_modules/`, `dist/`, `build/`, `coverage/`, `.expo/`, `apps/mobile/android/`, `apps/mobile/ios/`, `*.apk`, `*.aab`, `*.keystore`, `*.jks`, `.env`, `.env.*` (but `!.env.example`), `*.db`, `*.db-wal`, `*.db-shm`, `data/`, `.idea/`, `*.log`, `.DS_Store`.
- [ ] **Step 3: Workspace config.** `pnpm-workspace.yaml` lists `apps/*` and `packages/*`. It sets `nodeLinker: hoisted` (Metro needs a flat `node_modules`) and allows build scripts only for `better-sqlite3`, `esbuild` and `@swc/core` (use the allow-list setting your pnpm 12 supports). Root `package.json` is `private: true`, `packageManager: pnpm@12.x`, `engines.node: ">=24"`. Scripts: `lint` (`eslint . && node scripts/check-privacy.mjs`), `format`, `typecheck` (`pnpm -r typecheck`), `test` (`pnpm -r test && vitest run`).
- [ ] **Step 4: `tsconfig.base.json`**: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes: false`, `module`/`moduleResolution: "Bundler"`, `target: ES2022`, `skipLibCheck`.
- [ ] **Step 5: `eslint.config.mjs`**: flat config with typescript-eslint `recommendedTypeChecked` and `eslint-config-prettier`. Ignore `dist`, `drizzle`, `src/db/migrations`, `android`.
- [ ] **Step 6: Verify.** Run `pnpm install && pnpm lint && git status --ignored`. Expected: lint passes, and `.superpowers/` and `.idea/` show as ignored.
- [ ] **Step 7: Commit** `chore: initialise pnpm monorepo with lint, format and test setup`

### Task 2: Privacy guard script

**Files:** Create `scripts/check-privacy.mjs`, `scripts/check-privacy.test.mjs`, `scripts/fixtures/lock-clean.yaml`, `scripts/fixtures/lock-dirty.yaml`

**Interfaces:**
- Produces: `findBannedPackages(lockfileText: string): string[]`, exported. The CLI reads `pnpm-lock.yaml` and exits with 1 and the list when anything is found.

- [ ] **Step 1: Failing tests**

```js
test('flags banned packages anywhere in the lockfile', () => {
  expect(findBannedPackages(read('lock-dirty.yaml')).sort())
    .toEqual(['@react-native-community/netinfo', '@sentry/react-native', 'expo-updates', 'firebase']);
});
test('clean lockfile passes', () => expect(findBannedPackages(read('lock-clean.yaml'))).toEqual([]));
```

Banned (exact names or prefixes): `@sentry/`, `sentry-`, `@bugsnag/`, `firebase`, `@react-native-firebase/`, `expo-updates`, `expo-insights`, `expo-application/analytics`, `@react-native-community/netinfo`, `@segment/`, `posthog-`, `mixpanel`, `@amplitude/`, `@datadog/`, `newrelic`, `react-native-google-mobile-ads`, `expo-ads-`.
- [ ] **Step 2:** Run `pnpm vitest run scripts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Match package keys in the lockfile `packages:`/`snapshots:` sections (`/name@version` and `name@version` forms).
- [ ] **Step 4:** Run `pnpm vitest run scripts && pnpm lint`. Expected: PASS.
- [ ] **Step 5: Commit** `chore: add privacy guard for banned dependencies`

---

# Phase 2: Shared package

### Task 3: Shared package scaffold, constants, ids

**Files:** Create `packages/shared/{package.json,tsconfig.json,vitest.config.ts}`, `src/index.ts`, `src/constants.ts`, `src/ids.ts`, `test/ids.test.ts`

**Interfaces — Produces:**
```ts
export const CATEGORIES = ['weight','measurements','medication','notes'] as const; type Category
export const ENTITIES = ['profile','weight_entries','measurement_types','measurement_entries','medications','dose_changes','shots','checkins','side_effects','reminder_rules'] as const; type EntityName
export const CATEGORY_OF: Record<EntityName, Category | null>   // reminder_rules → null (never shared)
export const SITES = ['abdomen_left','abdomen_right','thigh_left','thigh_right','arm_left','arm_right'] as const; type Site  // also the rotation order
export const MEASUREMENT_KEYS = ['waist','hips','chest','neck','upper_arm','thigh'] as const
export const SIDE_EFFECT_TAGS = ['nausea','vomiting','constipation','diarrhea','heartburn','fatigue','headache','dizziness','low_appetite','injection_site_reaction','custom'] as const
export function newId(): string                                   // UUIDv7 (`uuid` v7)
export function builtinMeasurementTypeId(ownerId: string, key: MeasurementKey): string  // UUIDv5, fixed namespace constant in ids.ts
```
`package.json`: `"name": "@wr/shared"`, `"main": "src/index.ts"` (consumed as TS source by Metro, by Vitest, and by the server through its build). Scripts `test`, `typecheck`. The `vitest.config.ts` sets `process.env.TZ = 'Europe/Warsaw'` before tests run.

- [ ] **Step 1: Failing tests.** `newId` matches the UUIDv7 regex `/^[0-9a-f]{8}-[0-9a-f]{4}-7/`, and two calls in a row sort in creation order. `builtinMeasurementTypeId('u1','waist')` is stable across calls, differs for `'hips'`, and is a valid UUID (version 5). `CATEGORY_OF.shots === 'medication'`, `CATEGORY_OF.reminder_rules === null`, `CATEGORY_OF.profile === 'weight'`.
- [ ] **Step 2:** Run `pnpm --filter @wr/shared test`. Expected: FAIL.
- [ ] **Step 3: Implement** as specified.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): constants and id helpers`

### Task 4: Entity schemas and sync records

**Files:** Create `src/schemas/common.ts`, `src/schemas/entities.ts`, `src/schemas/sync-record.ts`, `test/schemas.test.ts`

**Interfaces — Produces** (zod schemas + inferred types, all exported):
- `common.ts`:
  - `uuid`, `epochMs` (int ≥ 0), `localDate` (`/^\d{4}-\d{2}-\d{2}$/`, must be a real date), `hhmm` (`/^([01]\d|2[0-3]):[0-5]\d$/`)
  - `scheduleSchema` = discriminated union on `type`: `{type:'weekly', weekday: int 1–7 (ISO, 1 = Monday), time: hhmm}` | `{type:'every_n_days', n: int 1–365, anchorDate: localDate, time: hhmm}`
  - `baseFields` = `{ id: uuid, ownerId: uuid, createdAt: epochMs, updatedAt: epochMs }`
- `entities.ts`: field shapes. Each entity schema is `baseFields + fields`:

| Entity | Fields |
|---|---|
| profile | `heightCm` 50–260, `startWeightKg` 20–400, `startDate` localDate, `goalWeightKg` 20–400 (refine: `id === ownerId`) |
| weight_entries | `measuredAt` epochMs, `weightKg` 20–400, `note` string ≤ 2000 \| null |
| measurement_types | `key` MeasurementKey \| null, `customName` 1–60 \| null (refine: exactly one is set), `sortOrder` int, `archived` boolean |
| measurement_entries | `typeId` uuid, `measuredAt`, `valueCm` > 0 ≤ 300 |
| medications | `name` 1–80, `schedule` scheduleSchema, `active` boolean, `startedOn` localDate |
| dose_changes | `medicationId` uuid, `doseMg` > 0 ≤ 1000, `effectiveFrom` epochMs |
| shots | `medicationId`, `takenAt`, `doseMg`, `site` Site, `note` \| null |
| checkins | `at`, `mood` int 1–5, `note` \| null |
| side_effects | `checkinId`, `tag` SideEffectTag, `customName` \| null (required iff tag = `custom`), `severity` 1 \| 2 \| 3 |
| reminder_rules | `kind` `'measurement'\|'weigh_in'`, `schedule`, `enabled` boolean |

- `sync-record.ts`:
  - `liveRecordSchema` = `z.discriminatedUnion('entity', [...])`. Each member is an entity schema + `entity: z.literal(name)` + `deletedAt: z.null()`.
  - `tombstoneSchema` = `{ entity: z.enum(ENTITIES), id, ownerId, createdAt, updatedAt, deletedAt: epochMs }`, strict (no health fields allowed).
  - `syncRecordSchema = z.union([liveRecordSchema, tombstoneSchema])`. Types: `LiveRecord`, `Tombstone`, `SyncRecord`, `LiveRecordOf<E>`.
  - `isTombstone(r: SyncRecord): r is Tombstone`
  - `categoryOf(r: SyncRecord): Category | null`

- [ ] **Step 1: Failing tests.** One valid fixture per entity parses. Rejections:
  - profile with `id !== ownerId`
  - `weightKg: 401`
  - `measurement_types` with both `key` and `customName`
  - `side_effects` with `tag:'custom'` and `customName: null`
  - schedule `{type:'weekly', weekday: 0}`
  - `time: '24:00'`
  - `localDate: '2026-02-30'`
  - a tombstone carrying `weightKg` (strict)
  - a live record with `deletedAt: 123`

  Also: `isTombstone` narrows correctly.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the schemas.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then `pnpm -r typecheck`.
- [ ] **Step 5: Commit** `feat(shared): entity and sync record schemas`

### Task 5: Sync protocol DTOs, cursor and merge rules

**Files:** Create `src/protocol/api.ts`, `src/protocol/cursor.ts`, `src/protocol/merge.ts`, `src/logic/version.ts`, `test/protocol.test.ts`, `test/merge.test.ts`

**Interfaces — Produces:**
```ts
// api.ts
export const ErrorCode = z.enum(['UNAUTHENTICATED','FORBIDDEN_GROUP','VALIDATION_FAILED','NOT_OWNER','USER_NOT_FOUND',
  'CANNOT_SHARE_WITH_SELF','SHARE_NOT_FOUND','SHARE_EXISTS','RATE_LIMITED','PAYLOAD_TOO_LARGE','INTERNAL']);
export const errorBodySchema = z.object({ code: ErrorCode });
export const configResponseSchema = z.object({ issuer: z.url(), clientId: z.string(), scopes: z.array(z.string()),
  serverVersion: z.string(), minAppVersion: z.string() });
export const meResponseSchema = z.object({ id: uuid, email: z.string().nullable(), displayName: z.string() });
export const PUSH_MAX_RECORDS = 500; export const PULL_DEFAULT_LIMIT = 500; export const PULL_MAX_LIMIT = 1000;
export const pushRequestSchema = z.object({ records: z.array(syncRecordSchema).max(PUSH_MAX_RECORDS) });
export type PushResult = { id: string; status: 'accepted'; rev: number } | { id: string; status: 'ignored' }
                       | { id: string; status: 'rejected'; code: ErrorCode };
export type PushResponse = { results: PushResult[] };
export const pullQuerySchema = z.object({ since: z.string().default('0'), limit: z.coerce.number().int().min(1).max(PULL_MAX_LIMIT).default(PULL_DEFAULT_LIMIT) });
export type VisibilityEntry = { ownerId: string; displayName: string; categories: Category[] };
export type PullResponse = { records: SyncRecord[]; visibility: VisibilityEntry[]; cursor: string; hasMore: boolean };
export const lookupResponseSchema = z.object({ id: uuid, displayName: z.string() });
export const createShareSchema = z.object({ recipientId: uuid, categories: z.array(z.enum(CATEGORIES)).min(1) });
export const updateShareSchema = z.object({ categories: z.array(z.enum(CATEGORIES)).min(1) });
export type ShareDto = { id: string; recipientId: string; recipientDisplayName: string; categories: Category[]; createdAt: number; updatedAt: number };
// cursor.ts
export type Cursor = { vrev: number; id: string };           // id '' for the initial cursor
export function encodeCursor(c: Cursor): string; export function decodeCursor(s: string): Cursor  // '0' ↔ {vrev:0,id:''}; throws on garbage
export function compareCursor(a: Cursor, b: Cursor): number  // by vrev, then id
// merge.ts
export function shouldServerAccept(stored: { updatedAt: number; deleted: boolean } | null, incoming: SyncRecord): boolean
export function resolveIncoming(local: { updatedAt: number; dirty: boolean; deleted: boolean } | null, incoming: SyncRecord): 'apply' | 'delete' | 'skip'
export function isVisibleTo(record: { ownerId: string; entity: EntityName }, me: string, visibility: VisibilityEntry[]): boolean
// version.ts
export function compareVersions(a: string, b: string): -1 | 0 | 1   // semver major.minor.patch
```

- [ ] **Step 1: Failing tests:**
  - `shouldServerAccept`: null → true. Stored deleted → false (for live and for tombstone). Incoming tombstone over live → true even with an older `updatedAt`. Live over live: incoming newer → true, tie → true, older → false.
  - `resolveIncoming`: incoming tombstone → `'delete'` (also when local is dirty). Local dirty tombstone vs incoming live → `'skip'`. Local dirty with `updatedAt` 200 vs incoming 100 → `'skip'`. Local dirty 100 vs incoming 200 → `'apply'`. Local clean → `'apply'`. Local null and incoming live → `'apply'`. Local null and incoming tombstone → `'delete'` (no-op deletion is fine).
  - `isVisibleTo`: own record → true. Others' `reminder_rules` → false even if every category is shared. `shots` visible only with `medication` in the owner's entry.
  - Cursor round-trips. `decodeCursor('x:y:z')` throws. `compareCursor({vrev:5,id:'b'},{vrev:5,id:'a'}) > 0`.
  - `compareVersions('0.10.0','0.9.9') === 1`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. Export everything from `src/index.ts`.
- [ ] **Step 5: Commit** `feat(shared): sync protocol, cursor and merge rules`

---

# Phase 3: Server

### Task 6: Nest app, env config, public endpoints, error filter

**Files:** Create `apps/server/{package.json,tsconfig.json,tsconfig.build.json,vitest.config.ts,nest-cli.json}`, `src/main.ts`, `src/app.module.ts`, `src/config/env.ts`, `src/common/errors.ts`, `src/public/public.controller.ts`, `test/helpers/app.ts`, `test/public.e2e.test.ts`, `src/config/env.test.ts`

**Interfaces — Produces:**
- `parseEnv(raw: Record<string,string|undefined>): Env` with these keys and defaults:
  - `OIDC_ISSUER` (url, required), `OIDC_CLIENT_ID` (required), `OIDC_AUDIENCE?`, `OIDC_REQUIRED_GROUP?`, `OIDC_GROUPS_CLAIM='groups'`
  - `PUBLIC_URL` (url, required), `PORT=3000`, `LOG_LEVEL='log'` (`error|warn|log|debug`), `DATA_DIR='/data'`
  - `MIN_APP_VERSION='0.1.0'`, `BODY_LIMIT='2mb'`
  - Throws a readable error listing invalid keys, without printing values.
- `AppException(code: ErrorCode, status: number)` and `ErrorFilter`, which maps everything to `{code}`: zod → 400 `VALIDATION_FAILED`, throttler → 429 `RATE_LIMITED`, body too large → 413 `PAYLOAD_TOO_LARGE`, unknown → 500 `INTERNAL` (logs only the error name and stack, never the request body).
- `createTestApp(envOverrides?): Promise<{ app: INestApplication; http: SuperTest; dataDir: string; close(): Promise<void> }>` in `test/helpers/app.ts`.
- `GET /api/health` → `{ status: 'ok' }`. `GET /api/config` → `ConfigResponse`. Scopes: `['openid','profile','email','offline_access']`, plus `'groups'` when `OIDC_REQUIRED_GROUP` is set. `serverVersion` comes from package.json.
- Both public routes are throttled at 60 requests per minute per IP. Swagger is served at `/api/docs`. JSON body limit is `BODY_LIMIT`. Global prefix is `api`.
- Vitest uses `unplugin-swc` so Nest decorator metadata works.

- [ ] **Step 1: Failing tests.**
  - `parseEnv({})` throws, and the message names `OIDC_ISSUER`.
  - Defaults are applied.
  - e2e: health returns 200 `{status:'ok'}`.
  - Config returns the issuer from env and contains `offline_access`, and `groups` only when the group is set.
  - The 61st config request within a minute returns 429 `{code:'RATE_LIMITED'}`.
  - A POST body over the limit returns 413 `{code:'PAYLOAD_TOO_LARGE'}`.
- [ ] **Step 2:** Run `pnpm --filter server test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. Then: `OIDC_ISSUER=http://localhost:8080/realms/weight-record OIDC_CLIENT_ID=x PUBLIC_URL=http://localhost:3000 DATA_DIR=./data pnpm --filter server dev`, then `curl localhost:3000/api/config`.
- [ ] **Step 5: Commit** `feat(server): app skeleton with config, health and error codes`

### Task 7: Database schema, migrations, rev sequence

**Files:** Create `src/db/schema.ts`, `src/db/db.module.ts`, `src/db/rev.ts`, `drizzle.config.ts`, `drizzle/*` (generated), `src/db/db.test.ts`

**Interfaces — Produces:**
- Tables:
  - `users(id pk, oidc_issuer, oidc_subject, email null, display_name, created_at)`, unique `(oidc_issuer, oidc_subject)`, index `email`
  - `records(id pk, entity, owner_id → users.id, category null, created_at, updated_at, deleted_at null, rev, data text null)`, indexes `(owner_id, rev)` and `(owner_id, category)`
  - `shares(id pk, owner_id, recipient_id, created_at, updated_at, revoked_at null)`
  - `share_categories(share_id → shares.id on delete cascade, category, granted_rev, pk(share_id, category))`
  - `meta(key pk, value)`
- `DB` provider token. `openDatabase(dataDir: string): AppDb` opens `${dataDir}/weight-record.db`, sets `journal_mode=WAL`, `foreign_keys=ON` and `busy_timeout=5000`, and runs `migrate()` from `./drizzle` on startup.
- `nextRev(tx: AppDb): number` increments `meta['rev']` and returns the new value. It must be called inside the same transaction as the write.

- [ ] **Step 1: Failing tests.** Open on a temp dir; tables exist; `PRAGMA journal_mode` returns `wal`. Three `nextRev` calls return 1, 2, 3. They keep increasing after reopening the file.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the schema. Run `pnpm --filter server drizzle-kit generate`, then implement `openDatabase` and `nextRev`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): sqlite schema, migrations and rev sequence`

### Task 8: OIDC token verification, guard, just-in-time accounts, GET /api/me

**Files:** Create `src/auth/token-verifier.ts`, `src/auth/auth.guard.ts`, `src/auth/current-user.ts`, `src/auth/userinfo.ts`, `src/users/users.service.ts`, `src/users/me.controller.ts`, `test/helpers/oidc.ts`, `src/auth/token-verifier.test.ts`, `test/me.e2e.test.ts`

**Interfaces:**
- Produces:
  - `TokenVerifier.verify(token: string): Promise<VerifiedClaims>`, where `VerifiedClaims = { iss: string; sub: string; email?: string; name?: string; preferredUsername?: string; groups?: string[] }`. It is built with a `JWTVerifyGetKey` (DI token `JWKS`). In production that's `createRemoteJWKSet(new URL(discovery.jwks_uri))`; discovery is fetched once from `${OIDC_ISSUER}/.well-known/openid-configuration` and cached.
  - Checks:
    - `issuer === OIDC_ISSUER` (exact)
    - `algorithms: ['RS256','PS256','ES256','EdDSA']`
    - `exp` with 30 s clock tolerance
    - audience: if `OIDC_AUDIENCE` is set, `aud` must include it; otherwise `azp === OIDC_CLIENT_ID` or `aud` includes the client id
    - group: if `OIDC_REQUIRED_GROUP` is set, `claims[OIDC_GROUPS_CLAIM]` must be an array that includes it, else `FORBIDDEN_GROUP`
  - Errors are `AppException('UNAUTHENTICATED', 401)` or `AppException('FORBIDDEN_GROUP', 403)`.
  - `AuthGuard` is global. `@Public()` marks config and health. It sets `req.user = User` (DB row).
  - `@CurrentUser()` is the parameter decorator.
  - `UsersService.findOrCreate(claims: VerifiedClaims, accessToken: string): Promise<User>`:
    - creates the user if `(iss, sub)` is new
    - `displayName = name ?? preferredUsername ?? email ?? 'User'`
    - if `email` is missing on creation, calls `fetchUserinfo(accessToken)` once (endpoint from discovery)
    - updates email and display name when they change
  - `GET /api/me` → `MeResponse`.
- Test helper `test/helpers/oidc.ts`: `makeIssuer()` → `{ jwks: JWTVerifyGetKey; sign(claims: Partial<JWTPayload> & {sub:string}, opts?: {expiresIn?: string; alg?: string}): Promise<string> }`, using jose `generateKeyPair('RS256')` and `createLocalJWKSet`. `createTestApp` accepts `{ jwks }`.

- [ ] **Step 1: Failing tests:**
  - A valid token returns claims.
  - Rejections with `UNAUTHENTICATED`: wrong `iss`; expired; wrong `azp` with no matching `aud`; an HS256 token signed with a shared secret; a token signed by a different key.
  - Group set and claim missing → `FORBIDDEN_GROUP`.
  - e2e:
    - `GET /api/me` without a token → 401 `{code:'UNAUTHENTICATED'}`
    - first call with a token for `sub: 'alice'` creates exactly one user; a second call returns the same `id`
    - a different `sub` creates a second user
    - an email change in the claims updates the row
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): oidc jwt guard and just-in-time accounts`

### Task 9: Sync push

**Files:** Create `src/sync/push.service.ts`, `src/sync/sync.controller.ts`, `test/push.e2e.test.ts`, `test/logging.e2e.test.ts`

**Interfaces:**
- Consumes: `syncRecordSchema`, `shouldServerAccept`, `isTombstone`, `categoryOf` (Tasks 4–5); `nextRev` (Task 7).
- Produces: `PushService.push(user: User, records: SyncRecord[]): PushResponse`. One SQLite transaction for the whole batch. For each record:
  1. `ownerId !== user.id` → `rejected NOT_OWNER`.
  2. `profile` with `id !== user.id` → `rejected NOT_OWNER`.
  3. A record with this id stored under a different owner → `rejected NOT_OWNER`.
  4. Otherwise use `shouldServerAccept`. If accepted, write it with a new rev and return `accepted`. If not, return `ignored`.
  - A live record is stored with `data = JSON(entity fields)` (no base fields). A tombstone is stored with `data = NULL`.
  - `POST /api/sync/push`: the body is validated with `pushRequestSchema`. A record that fails validation fails the whole request with 400 `VALIDATION_FAILED`.

- [ ] **Step 1: Failing tests:**
  - push a new weight entry → `accepted` with rev 1
  - push the same id with an older `updatedAt` → `ignored`
  - push a newer one → `accepted`, rev 2
  - push a tombstone → `accepted`; the DB row has `data IS NULL`, `deleted_at` set, `category` = `'weight'`
  - push live over the tombstone → `ignored`
  - push with someone else's `ownerId` → `rejected NOT_OWNER`
  - Bob pushes Alice's existing id with his own `ownerId` → `rejected NOT_OWNER`
  - 501 records → 400
  - **logging test:** capture the Nest logger and stdout during a push of `weightKg: 87.3` with `note: 'SECRET-NOTE'`; assert that neither `87.3`, `SECRET-NOTE` nor the bearer token appears.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): sync push with last-write-wins and tombstones`

### Task 10: Sharing endpoints and user lookup

The pull's visibility depends on shares, so this comes before pull.

**Files:** Create `src/shares/shares.service.ts`, `src/shares/shares.controller.ts`, `src/users/lookup.controller.ts`, `test/shares.e2e.test.ts`

**Interfaces — Produces:**
- `GET /api/users/lookup?email=` → `{id, displayName}`, or 404 `USER_NOT_FOUND`. Case-insensitive exact match. Throttled at 10 per minute per user. Looking up your own email → 400 `CANNOT_SHARE_WITH_SELF`.
- `GET /api/shares` → `{ outgoing: ShareDto[] }` (active only).
- `POST /api/shares` (createShareSchema) → `ShareDto`. Self → `CANNOT_SHARE_WITH_SELF`. Unknown recipient → `USER_NOT_FOUND`. An active share to the same recipient already exists → 409 `SHARE_EXISTS`. Each category row gets `granted_rev = nextRev()`.
- `PATCH /api/shares/:id` (updateShareSchema) → `ShareDto`. Removed categories: delete their rows. Added categories: insert with a new `granted_rev`. Kept categories keep their old `granted_rev`.
- `DELETE /api/shares/:id` → 204. Sets `revoked_at` and deletes the category rows.
- Someone else's share id → 404 `SHARE_NOT_FOUND`.
- `SharesService.visibilityFor(userId: string): { entries: VisibilityEntry[]; grants: Map<ownerId, Map<Category, grantedRev>> }`, consumed by Task 11.

- [ ] **Step 1: Failing tests** (Alice and Bob tokens from `makeIssuer`):
  - lookup finds Bob by `BOB@example.test`; an unknown email → 404
  - create → 201 with the categories; a second create → 409
  - PATCH `['weight']` → `['weight','notes']` keeps weight's `granted_rev` and gives notes a larger one
  - DELETE → Alice's `GET /api/shares` is empty and `visibilityFor(bob)` is empty
  - Bob can't PATCH Alice's share → 404
  - the 11th lookup in a minute → 429
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): per-category shares and user lookup`

### Task 11: Sync pull with visibility, grant backfill and paging

**Files:** Create `src/sync/pull.service.ts`; modify `src/sync/sync.controller.ts`; create `test/pull.e2e.test.ts`

**Interfaces:**
- Consumes: `visibilityFor` (Task 10), `decodeCursor`/`encodeCursor`/`compareCursor` (Task 5).
- Produces: `PullService.pull(user: User, since: string, limit: number): PullResponse`, and `GET /api/sync/pull?since=&limit=`. A bad cursor → 400 `VALIDATION_FAILED`.

Algorithm (exact, since the tests alone don't fix it):
```
c = decodeCursor(since)
candidates =
  own:     records where owner_id = me and rev > c.vrev                      → vrev = rev
  shared:  for each (owner, category, g) in grants:
             records where owner_id = owner and category = category and (rev > c.vrev or g > c.vrev)
             → vrev = max(rev, g); skip if deleted_at is not null and rev <= g   (no backfilled tombstones)
keep those with compareCursor({vrev, id}, c) > 0, sort by (vrev, id), take limit + 1
hasMore = taken > limit; page = first limit
cursor  = page.length ? encodeCursor(last of page) : since
records = rows → SyncRecord (base fields + JSON.parse(data), or tombstone)
visibility = entries (every page)
```

- [ ] **Step 1: Failing tests:**
  - Alice's own records come back from `since=0`. After pushing, they come back from the old cursor. A pull from the latest cursor is empty.
  - Bob sees nothing of Alice's without a share.
  - Alice shares `weight` → Bob pulls profile and weight entries, but not shots. The visibility entry has Alice's display name.
  - `re-grant backfills records older than cursor`: Alice shares, Bob pulls to the end, Alice revokes, Bob pulls, Alice shares again, Bob pulls and gets all of Alice's weight entries again.
  - `narrowing categories hides them from visibility`: PATCH to `['notes']` → Bob's visibility for Alice is `['notes']` only.
  - `pages through backfill with equal vrev without loss or duplicates`: Alice has 1,200 weight entries, then shares with Bob. Bob pulls with `limit=500` until `hasMore=false`. The union of ids is exactly the 1,200, with no duplicates.
  - A tombstone for a shared record created after the grant reaches Bob. A tombstone created before the grant doesn't.
  - `reminder_rules` never reach Bob.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): sync pull with visibility map and grant backfill`

### Task 12: DELETE /api/me

**Files:** Modify `src/users/me.controller.ts`, `src/users/users.service.ts`; create `test/delete-me.e2e.test.ts`

**Interfaces — Produces:** `UsersService.deleteAccount(userId)`. One transaction:
- delete all of the user's `records` (live and tombstones)
- delete `shares` where `owner_id` or `recipient_id` is the user (category rows cascade)
- delete the `users` row

`DELETE /api/me` → 204.

- [ ] **Step 1: Failing tests.**
  - Alice has records and shares with Bob; Bob shares with Alice. After Alice's DELETE:
    - the `records` count for Alice is 0
    - Bob's pull visibility doesn't include Alice
    - Bob's `GET /api/shares` doesn't include the share to Alice
  - Alice's next `GET /api/me` with the same token creates a new user with a different id.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): delete account and all data`

### Task 13: Docker image, dev Keycloak, compose files, smoke test, README

**Files:** Create `apps/server/Dockerfile`, `.dockerignore`, `docker-compose.dev.yml`, `docker-compose.example.yml`, `dev/keycloak/weight-record-realm.json`, `scripts/dev-token.sh`, `scripts/smoke.sh`, `.env.example`; modify `README.md`

**Interfaces — Produces:**
- **Dockerfile:**
  - Multi-stage, based on `node:24-bookworm-slim`. better-sqlite3 needs glibc prebuilds.
  - Build stage: `pnpm install --frozen-lockfile`, `pnpm --filter server build`, then `pnpm deploy --filter server --prod /out`.
  - Runtime: copies `/out` and `drizzle/`, runs as `USER node`, `VOLUME /data`, `EXPOSE 3000`.
  - `HEALTHCHECK` runs `node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1))"`.
- **Realm `weight-record`:**
  - Public client `weight-record-app`, standard flow, PKCE `S256` required.
  - Redirect URIs `weightrecord://auth/callback` and `weightrecord-dev://auth/callback`. `directAccessGrantsEnabled: true` (dev realm only, for scripts).
  - Client scope `groups` with a group-membership mapper (claim `groups`, `full.path: false`, in the access token).
  - Group `wr-users`. Users `alice` / `bob` (`alice@example.test`, `bob@example.test`, password `dev-password`, in `wr-users`) and `carol` (not in the group).
- **docker-compose.dev.yml:**
  - `keycloak` (`quay.io/keycloak/keycloak:26`, `start-dev --import-realm`, `KC_HOSTNAME=http://localhost:8080`, realm mounted into `/opt/keycloak/data/import`).
  - `server` built from the Dockerfile with `network_mode: host`, so `localhost:8080` resolves inside it. Env: `OIDC_ISSUER=http://localhost:8080/realms/weight-record`, `OIDC_CLIENT_ID=weight-record-app`, `OIDC_REQUIRED_GROUP=wr-users`, `PUBLIC_URL=http://localhost:3000`. Volume `./data:/data`.
- **docker-compose.example.yml:** server only, env placeholders, a `/data` volume, and a commented Caddy service.
- `scripts/dev-token.sh <user>` prints an access token (password grant, scope `openid profile email groups`).
- **`scripts/smoke.sh`:** compose must already be up.
  1. Gets Alice's and Bob's tokens.
  2. Alice pushes a weight entry.
  3. Alice looks up Bob and shares `weight`.
  4. Bob pulls and asserts he gets the entry.
  5. Alice revokes; Bob pulls and asserts the visibility is empty.
  6. Carol's `/api/me` returns 403 `FORBIDDEN_GROUP`.

  It exits non-zero on any mismatch (uses `jq`).
- **README:** self-hosting (env vars from spec §7, JWT access-token requirement with notes per provider, OIDC client setup, Caddy example, backups: stop the container or `sqlite3 .backup`, then copy `/data`); development (compose up, `adb reverse`, smoke test).

- [ ] **Step 1:** Write the realm, compose files and scripts.
- [ ] **Step 2:** Verify: `docker compose -f docker-compose.dev.yml up -d --build`, wait for health, then `./scripts/smoke.sh`. Expected: it prints `SMOKE OK`.
- [ ] **Step 3:** Run `docker run --rm --entrypoint id <image>`. Expected: a non-root uid.
- [ ] **Step 4: Commit** `feat(server): docker image, dev keycloak and smoke test`

---

# Phase 4: Mobile foundation

### Task 14: Expo app scaffold, variants, privacy-safe config

**Uses the placeholder app id (input #1). App id checkpoint:** put this comment directly above `APP_ID` in `app.config.ts`:
`// ⚠️ PLACEHOLDER app id. It becomes hard to change once a release APK with real data is installed (Android treats a new id as a new app; local data and reminders stay with the old one). Confirm the final id with the owner before the first release install.`
Also add the same warning under "Building the APK" in the README.

**Files:** Create `apps/mobile/` (from `create-expo-app` with the router template, then trimmed): `app.config.ts`, `metro.config.js`, `babel.config.js`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `jest.config.js`, `app/_layout.tsx`, `app/index.tsx`, `src/polyfills.ts`, `test/app-config.test.ts`; modify `eslint.config.mjs`

**Interfaces — Produces:**
- `app.config.ts` exports `buildConfig(variant: 'development' | 'production'): ExpoConfig`. The default export reads `APP_VARIANT` (default `development`).
  - Production: `android.package = APP_ID`, `scheme: 'weightrecord'`, expo-build-properties `android.usesCleartextTraffic: false`.
  - Development: `APP_ID + '.dev'`, name suffix ` (dev)`, `scheme: 'weightrecord-dev'`, `usesCleartextTraffic: true`.
  - Both: `newArchEnabled`, `userInterfaceStyle: 'automatic'`, no `updates` key, `android.permissions` limited to `INTERNET`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `VIBRATE`, `USE_EXACT_ALARM` (decision #2; on Android 12, where `USE_EXACT_ALARM` doesn't exist yet, also declare `SCHEDULE_EXACT_ALARM` with `android:maxSdkVersion="32"`). `blockedPermissions` includes `com.google.android.gms.permission.AD_ID`.
  - `extra.variant` is exposed to JS as `isDevBuild()`.
- `src/polyfills.ts` imports `react-native-get-random-values`, needed by uuid v7. Imported first in `app/_layout.tsx`.
- Every script in `package.json` is prefixed with `EXPO_NO_TELEMETRY=1`:
  - `android`: `expo run:android`
  - `start`: `expo start --dev-client`
  - `test`: `vitest run && jest`
  - `typecheck`
- `metro.config.js` uses the default monorepo setup (`watchFolders` = repo root), which is enough with the hoisted linker.
- ESLint for `apps/mobile/{app,src}/**/*.tsx`: `eslint-plugin-i18next` rule `no-literal-string` (mode `jsx-text-only`) as an error.

- [ ] **Step 1: Failing test** `test/app-config.test.ts`:
  - production: `usesCleartextTraffic === false`, scheme `weightrecord`, no `updates`, permissions don't include `ACCESS_FINE_LOCATION`
  - development: `usesCleartextTraffic === true`, package ends with `.dev`
- [ ] **Step 2:** Run `pnpm --filter mobile vitest run`. Expected: FAIL.
- [ ] **Step 3: Implement.** Scaffold, add `expo-dev-client` and `expo-build-properties`, write the config.
- [ ] **Step 4:** Run the tests. Expected: PASS. `pnpm lint` passes, including the privacy guard. `pnpm --filter mobile android` installs the dev build on the emulator and shows the placeholder route.
- [ ] **Step 5: Commit** `feat(mobile): expo scaffold with dev and production variants`

### Task 15: i18n and locale formatting

**Files:** Create `src/i18n/index.ts`, `src/i18n/pl.json`, `src/i18n/format.ts`, `test/format.test.ts`, `test/i18n.test.ts`

**Interfaces — Produces:**
- `initI18n(lng?: string): Promise<void>`. i18next + react-i18next, `compatibilityJSON: 'v4'`, `fallbackLng: 'pl'`, `supportedLngs: ['pl']`. Uses `expo-localization` for the detected language. `setLanguage(lng)` exists in code; no UI for it beyond You (Task 33).
- `format.ts`, all taking `lng = 'pl'`:
  - `formatKg(kg: number): string` → one decimal + ` kg`
  - `formatCm(cm)`, `formatMg(mg)` (up to 2 decimals, no trailing zeros)
  - `formatDayMonth(d: Date)` → `'6 grudnia'`
  - `formatDate(d)` → `'6 grudnia 2026'`
  - `formatTime(d)` → `'18:00'`
  - `formatRelativeDays(n)` via i18n plural keys
- `pl.json` starts with namespaces `common`, `onboarding`, `today`, `log`, `timeline`, `charts`, `you`, `sharing`, `sync`, `errors` (one key per `ErrorCode`), `measurement` (one per `MEASUREMENT_KEYS`), `sideEffect` (one per tag), `site` (one per `SITES`), `notification`. Later tasks add keys.

- [ ] **Step 1: Failing tests:**
  - `formatKg(92.4) === '92,4 kg'`; `formatKg(90) === '90,0 kg'`
  - `formatMg(0.25) === '0,25 mg'`
  - `formatDayMonth(new Date(2026,11,6)) === '6 grudnia'`
  - plurals: `t('common.days', {count:1}) === '1 dzień'`, `{count:3}` → `'3 dni'`, `{count:5}` → `'5 dni'`, `{count:22}` → `'22 dni'`
  - completeness: every `ErrorCode`, `MEASUREMENT_KEYS`, `SIDE_EFFECT_TAGS` and `SITES` value has a key in `pl.json`
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, the placeholder renders `t('common.appName')`. Check that the Hermes `Intl.PluralRules` gives the same `'3 dni'` on the device (a temporary log line, removed before commit).
- [ ] **Step 5: Commit** `feat(mobile): polish i18n and locale formatting`

### Task 16: Theme, tokens, font

**Files:** Create `src/theme/tokens.ts`, `src/theme/theme.ts`, `src/theme/fonts.ts`, `src/theme/motion.ts`, `test/theme.test.ts`; modify `app/_layout.tsx`, `app.config.ts` (expo-font plugin with the Rubik 400/500/700 TTFs)

**Interfaces — Produces:**
- `tokens.ts`: `seed = '#1F6B45'`.
  - `light` overrides: `surface '#F1F7F1'`, `primary '#1F6B45'`, `primaryContainer '#BDEDC9'`, `secondaryContainer '#CFE9D7'`, `tertiaryContainer '#FFDCC6'`.
  - `shape` radii: `xs 8, sm 12, md 16, lg 28, xl 36, full 999`.
- `theme.ts`: `lightTheme` and `darkTheme` (react-native-paper `MD3Theme`). Dark comes from `@material/material-color-utilities` `SchemeTonalSpot(Hct.fromInt(seed), true, 0)`, and fonts are configured to Rubik. `useAppTheme()` follows `useColorScheme()`.
- `motion.ts`: `springs = { bouncy: {damping: 12, stiffness: 180, mass: 1}, gentle: {damping: 20, stiffness: 120, mass: 1}, snappy: {damping: 18, stiffness: 260, mass: 0.8} }`. `useMotion()` returns `{ reduced: boolean; spring(name) }`; when reduced, `spring` returns a 0 ms timing config.

- [ ] **Step 1: Failing tests.** `lightTheme.colors.primary === '#1F6B45'` (case-insensitive), `lightTheme.colors.tertiaryContainer === '#FFDCC6'`. Dark `surface` has relative luminance < 0.1. Dark `onSurface` vs `surface` contrast ≥ 7.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Wrap the app in `PaperProvider`.
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, the placeholder renders in Rubik with the airplane-mode network off (proves the font is bundled), in both light and dark.
- [ ] **Step 5: Commit** `feat(mobile): md3 theme, bundled font and motion tokens`

### Task 17: Server address step

**Files:** Create `src/config/server-url.ts`, `test/server-url.test.ts`, `src/features/onboarding/ServerStep.tsx`, `app/onboarding/server.tsx`

**Interfaces — Produces:**
- `validateServerUrl(input: string, opts: { allowHttp: boolean }): { ok: true; url: string } | { ok: false; error: 'invalid' | 'https_required' }`. Trims whitespace, adds `https://` when no scheme is given, strips a trailing `/` and any `/api`.
- `fetchServerConfig(url: string, fetchFn = fetch): Promise<{ ok: true; config: ConfigResponse } | { ok: false; error: 'unreachable' | 'not_weight_record' | 'app_too_old' }>`. 10 s timeout. Validates with `configResponseSchema`. Compares `minAppVersion` with the app version through `compareVersions`.
- The screen: text field, "Dalej" button, errors from `onboarding.serverErrors.*`. On success it stores the pending server URL and config in memory (session context, Task 18) and goes to sign-in.

- [ ] **Step 1: Failing tests:**
  - `'wr.example.com'` → `https://wr.example.com`
  - `'https://wr.example.com/api/'` → `https://wr.example.com`
  - `'http://x'` with `allowHttp:false` → `https_required`, with `true` → ok
  - `'ftp://x'` and `'not a url'` → `invalid`
  - fetch: network throw → `unreachable`; 200 with a non-config body → `not_weight_record`; `minAppVersion: '99.0.0'` → `app_too_old`
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator with `adb reverse` and compose up: `http://localhost:3000` passes and moves to the sign-in placeholder; `https://localhost:3000` shows the "unreachable" message in Polish.
- [ ] **Step 5: Commit** `feat(mobile): server address onboarding step`

### Task 18: OIDC PKCE login, token storage, accounts

**Files:** Create `src/auth/oidc.ts`, `src/auth/token-store.ts`, `src/auth/accounts.ts`, `src/auth/session.ts` (React context), `src/api/client.ts`, `test/token-store.test.ts`, `test/api-client.test.ts`, `src/features/onboarding/SignInStep.tsx`, `app/onboarding/sign-in.tsx`

**Interfaces — Produces:**
- `oidc.ts`:
  - `signIn(config: ConfigResponse, scheme: string): Promise<Tokens>`. Runs expo-auth-session `fetchDiscoveryAsync(issuer)`, then an `AuthRequest` with `usePKCE: true`, `redirectUri: makeRedirectUri({ scheme, path: 'auth/callback' })`, scopes from config, then `exchangeCodeAsync`.
  - `refresh(config, refreshToken): Promise<Tokens>` via `refreshAsync`.
  - `Tokens = { accessToken: string; refreshToken: string | null; expiresAt: number }`.
- `token-store.ts`: `TokenStore` over expo-secure-store, keyed by `accountKey`. Methods `get`, `set`, `clear`. `getValidAccessToken(now)`: if the token expires within 60 s, refresh first; concurrent callers share a single refresh. Refresh failure → throws `SignedOutError`.
- `accounts.ts`:
  - `accountKey(serverUrl, userId): string` = the first 16 hex characters of SHA-256 of `serverUrl + '|' + userId` (expo-crypto).
  - `AccountRecord = { serverUrl; userId; displayName; config: ConfigResponse }`, persisted as JSON in secure-store under `currentAccount`.
  - `getCurrentAccount()`, `setCurrentAccount()`, `clearCurrentAccount()`.
- `api/client.ts`: `createApiClient({ baseUrl, tokens, fetchFn }): ApiClient` with typed `getMe`, `push`, `pull`, `lookupUser`, `listShares`, `createShare`, `updateShare`, `revokeShare`, `deleteMe`.
  - Adds the bearer token. On 401, refreshes once and retries once, then throws `SignedOutError`.
  - Non-2xx with an error body → throws `ApiError(code: ErrorCode, status)`. Network failure → `OfflineError`. 20 s timeout.
- After sign-in: `getMe` → `setCurrentAccount` → route `/onboarding/profile`. If the profile already exists after the first sync (a returning user), route to the tabs instead.

- [ ] **Step 1: Failing tests** (TokenStore with an in-memory secure-store fake, ApiClient with a fake fetch):
  - an expiring token triggers exactly one refresh for 3 concurrent `getValidAccessToken` calls
  - refresh failure → `SignedOutError`
  - a 401 then 200 sequence → one retry, success
  - 401 twice → `SignedOutError`
  - a 404 `{code:'USER_NOT_FOUND'}` → `ApiError` with that code
  - fetch throws `TypeError` → `OfflineError`
  - `accountKey` is stable and differs per server URL
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, sign in as `alice` / `dev-password` through a Keycloak Custom Tab. The app lands on the profile placeholder, which shows Alice's display name from `/api/me`. Signing in as `carol` shows the translated `FORBIDDEN_GROUP` message.
- [ ] **Step 5: Commit** `feat(mobile): oidc pkce sign-in and token handling`

### Task 19: Local database per account

**Files:** Create `src/db/schema.ts`, `src/db/open.ts`, `src/db/mapping.ts`, `src/db/repo.ts`, `src/db/migrations/*` (drizzle-kit, `driver: 'expo'`), `apps/mobile/drizzle.config.ts`, `test/helpers/test-db.ts`, `test/db.test.ts`

**Interfaces — Produces:**
- `schema.ts`:
  - One Drizzle sqlite table per `EntityName`, with typed snake_case columns for the entity fields (`schedule` as JSON text, booleans as integer mode `boolean`).
  - Every table also has `owner_id`, `created_at`, `updated_at`, `deleted_at` (null), `dirty` (int 0/1, default 0), `sync_error` (text null).
  - Index `(owner_id)` on each table, and `(owner_id, measured_at)`, `(owner_id, taken_at)` or `(owner_id, at)` where relevant.
  - Plus `kv(key pk, value text)` for `cursor`, `lastSyncedAt` and `seenMilestones`.
  - `AppDb = BaseSQLiteDatabase<'sync', unknown, typeof schema>`.
- `open.ts`:
  - `openAccountDb(key: string): AppDb` opens `wr_${key}.db` with expo-sqlite `openDatabaseSync(..., { enableChangeListener: true })` and runs `useMigrations`-equivalent `migrate()` synchronously at open.
  - `deleteAccountDb(key)` closes it, then calls `deleteDatabaseSync`.
- `mapping.ts`: `toSyncRecord(entity, row): SyncRecord` (a tombstone when `deleted_at` is set) and `fromSyncRecord(rec): { entity; row }`.
- `repo.ts`, generic over the entity:
  - `insertOwn(db, entity, fields, now)`: sets `id` (newId, unless deterministic), `ownerId`, `createdAt`, `updatedAt`, `dirty=1`; validates with the shared schema before writing.
  - `updateOwn(db, entity, id, patch, now)`: validates, bumps `updatedAt`, `dirty=1`.
  - `softDeleteOwn(db, entity, id, now)`: `deletedAt=now`, `updatedAt=now`, `dirty=1`.
  - `listDirty(db): SyncRecord[]`
  - `markPushed(db, results, sentRecords)`:
    - `accepted`/`ignored` + live: `UPDATE … SET dirty=0 WHERE id=? AND updated_at=<sent updatedAt>`
    - `accepted`/`ignored` + tombstone: `DELETE WHERE id=? AND deleted_at IS NOT NULL`
    - `rejected`: `dirty=0, sync_error=code`
  - `applyIncoming(db, records)` uses `resolveIncoming` (`apply` → upsert with `dirty=0`; `delete` → hard delete).
  - `purgeInvisible(db, me, visibility)`: deletes rows from every table where `owner_id != me` and `!isVisibleTo`.
  - `pendingCount(db)`
  - `getKv` / `setKv`
- Test helper `makeTestDb(): AppDb`: better-sqlite3 in memory + Drizzle + `migrate()` from `src/db/migrations`.

- [ ] **Step 1: Failing tests:**
  - insert → `listDirty` has 1; an invalid weight throws a zod error
  - `keeps row dirty when edited during push`: list dirty, `updateOwn` the row (new `updatedAt`), `markPushed` with `accepted` for the old version → row still `dirty=1`
  - a pushed tombstone is hard-deleted
  - an incoming tombstone deletes a dirty local row
  - an incoming older version doesn't overwrite a dirty newer local row
  - `purgeInvisible` removes Alice's shots from Bob's DB when visibility is `[{ownerId: alice, categories:['weight']}]`, keeps her weight entries, and keeps all of Bob's own rows
  - `databases are isolated per account`: two `makeTestDb()` instances (stand-ins for two keys) share no rows
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Generate the migrations with drizzle-kit.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): per-account local database and sync-aware repo`

### Task 20: Sync engine

**Files:** Create `src/sync/engine.ts`, `src/sync/status.ts`, `test/sync-engine.test.ts`

**Interfaces:**
- Consumes: the repo functions (Task 19), `ApiClient` (Task 18).
- Produces:
  - `createSyncEngine({ db, api, me, now }): SyncEngine`
  - `syncNow(): Promise<SyncOutcome>`:
    - single-flight: a call during a run returns the same promise and schedules exactly one follow-up run
    - push dirty rows in batches of `PUSH_MAX_RECORDS`
    - pull pages until `!hasMore`, applying each page and saving the cursor after each page
    - `purgeInvisible` after the last page
    - set `lastSyncedAt`
    - `SyncOutcome = { ok: true } | { ok: false; reason: 'offline' | 'signed_out' | 'unreachable' | 'app_too_old' | 'error' }`
  - `status.ts`: a tiny external store (`useSyncExternalStore`): `SyncStatus = { state: 'idle'|'syncing'|'offline'|'unreachable'|'signed_out'|'error'; lastSyncedAt: number|null; pending: number; rejected: number; visibility: VisibilityEntry[] }`. Exports `useSyncStatus()` and `useVisibility()`.
  - `onSynced(listener)` hook point, used by reminders (Task 29).

- [ ] **Step 1: Failing tests** (fake API backed by an in-memory map that runs the shared merge rules):
  - push then pull round-trips; after sync, `pendingCount` is 0 and the cursor is stored
  - two `syncNow()` calls at once → the API's push is called once for the first run and once for the follow-up
  - a pull with 3 pages applies all of them, and the cursor equals the last page's
  - an `OfflineError` from push → `{ok:false, reason:'offline'}`, the rows stay dirty, and status is `offline`
  - `SignedOutError` → `signed_out`
  - the visibility from the pull is stored in status, and a purge runs
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): sync engine with paging, purge and status`

### Task 21: Sync triggers, session lifecycle, sign-out

**Files:** Create `src/sync/triggers.ts`, `src/features/sync/SyncStatusChip.tsx` (in `src/ui/`), `test/session.test.ts`; modify `src/auth/session.ts`, `app/_layout.tsx`, `app/index.tsx` (redirects: no account → onboarding/server; account → tabs)

**Interfaces — Produces:**
- `startSyncTriggers(engine): () => void`. Syncs:
  - on start
  - when `AppState` becomes `active`
  - when expo-network `addNetworkStateListener` reports connected after being disconnected
  - 2 s (debounced) after a local write: the repo emits `onLocalWrite`, an event emitter added to `repo.ts`
  - on pull-to-refresh, which calls `engine.syncNow()` directly
- `signOut({ force }: { force: boolean }): Promise<'done' | 'has_pending'>`. With pending > 0 and `!force` it returns `'has_pending'` (the UI offers "sync now" or "sign out and lose changes"). Otherwise it stops the triggers, calls `deleteAccountDb`, clears tokens and the current account, and cancels all notifications (Task 29 hooks into this).
- `SyncStatusChip` shows, from `sync.*` keys: "Zsynchronizowano 5 min temu", "N zmian czeka", "Offline", "Serwer niedostępny", or "Zaloguj się ponownie" (tap → sign-in for the same account, keeping the local DB).

- [ ] **Step 1: Failing tests.** `signOut refuses silently losing dirty rows`: with one dirty row, `signOut({force:false})` returns `'has_pending'` and the DB still exists. With `force:true`, the delete fn and token clear are called. The debounce coalesces 5 writes within 2 s into 1 sync (fake timers).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** For now the tabs placeholder shows the chip and a count of local rows per table.
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, sign in as Alice and run `scripts/smoke.sh`, which pushes Alice's entry. Pull-to-refresh shows the weight-entry count rise. With airplane mode on, the chip shows "Offline".
- [ ] **Step 5: Commit** `feat(mobile): sync triggers, status chip and safe sign-out`

---

# Phase 5: Mobile features

### Task 22: Onboarding profile and built-in measurement types

**Files:** Create `src/features/onboarding/ProfileStep.tsx`, `app/onboarding/profile.tsx`, `src/features/profile/profile-repo.ts`, `test/profile-repo.test.ts`

**Interfaces — Produces:**
- `saveProfile(db, me, input: { heightCm; startWeightKg; startDate; goalWeightKg }, now)`: upserts the profile with `id = me`. The first time, it also inserts the six built-in `measurement_types` (`builtinMeasurementTypeId(me, key)`, `sortOrder` = index in `MEASUREMENT_KEYS`, `archived=false`) and a `weight_entries` row for the start weight at `startDate` 08:00 local. Returns void.
- `useProfile(ownerId)`: a live query (Drizzle `useLiveQuery`).
- Form: four numeric inputs with Polish decimal comma accepted (`parseDecimal('92,4') === 92.4`, in `src/i18n/format.ts`, with a test). Errors come from zod issues mapped to i18n keys.

- [ ] **Step 1: Failing tests.**
  - `saveProfile` twice → exactly one profile, 6 measurement types and 1 start weight entry. The second call updates the goal and doesn't duplicate.
  - `parseDecimal('92,4') === 92.4`, `parseDecimal('abc')` is null.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. Complete the profile on the emulator; after sync, `curl` the pull as Alice and see the profile and 6 types.
- [ ] **Step 5: Commit** `feat(mobile): onboarding profile with built-in measurement types`

### Task 23: Schedule and shot logic (shared)

**Files:** Create `packages/shared/src/logic/schedule.ts`, `src/logic/shots.ts`, `test/schedule.test.ts`, `test/shots.test.ts`

**Interfaces — Produces:**
```ts
export function slotAtOrAfter(schedule: Schedule, from: Date): Date   // in the runtime's local time zone
export function slotBefore(schedule: Schedule, at: Date): Date | null  // latest slot strictly before `at`
export function nextSlots(schedule: Schedule, from: Date, count: number): Date[]
export const SHOT_EARLY_WINDOW_MS = 48 * 3600_000; export const FOLLOW_UP_DELAY_MS = 4 * 3600_000;
export function slotSatisfied(schedule: Schedule, slot: Date, shots: { takenAt: number }[]): boolean
  // some shot with slot − 48h ≤ takenAt < nextSlotAfter(slot) − 48h
export type ShotStatus = { state: 'upcoming'; slot: Date } | { state: 'overdue'; slot: Date } | { state: 'none' };
export function shotStatus(med: { schedule: Schedule; startedOn: string; active: boolean }, shots: { takenAt: number }[], now: Date): ShotStatus
  // inactive → none; L = latest slot ≤ now and ≥ startedOn 00:00:
  // overdue if L unsatisfied and now < next(L) − 48h; else upcoming = first slot > now (from startedOn) not satisfied
export function nextSite(last: Site | null): Site            // rotation in SITES order, wraps
export function currentDose(changes: { doseMg: number; effectiveFrom: number; deletedAt?: number | null }[], now: number): number | null
```
Slots are built from local calendar fields (`new Date(y, m, d, hh, mm)`), so DST keeps wall-clock time. `every_n_days` slots are `anchorDate + k·n` calendar days, k ∈ ℤ.

- [ ] **Step 1: Failing tests** (TZ = Europe/Warsaw):
  - `weekly slot keeps 18:00 local across DST`: weekly Sunday (7) 18:00 from Fri 2026-03-27 → 2026-03-29 18:00 local, then 2026-04-05 18:00 (`getHours() === 18` for both); same across 2026-10-25.
  - `slotAtOrAfter` exactly at the slot returns that slot.
  - `every_n_days` n = 10 with anchor 2026-12-01 09:00, from 2026-12-06 → 2026-12-11 09:00; from 2026-11-25 → 2026-12-01 (k may be negative).
  - status, weekly Sun 18:00 schedule:
    - a shot on Sat 2026-12-12 10:00 satisfies Sun 12-13
    - with no shot, at Sun 12-13 19:00 → overdue for 12-13
    - at Thu 12-17 10:00 (still before Fri 18:00 = next − 48h) → overdue
    - at Fri 12-18 18:00 → upcoming 12-20
    - a shot Mon 12-14 10:00 (late) satisfies 12-13, then upcoming 12-20
  - `startedOn` after the last slot → no overdue.
  - `nextSite(null) === 'abdomen_left'`, `nextSite('arm_right') === 'abdomen_left'`.
  - `currentDose` picks the latest `effectiveFrom` ≤ now, ignores future and deleted ones, and returns null when there are none.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): calendar-fixed shot schedule logic`

### Task 24: Medication onboarding and schedule editor

**Files:** Create `src/features/medication/medication-repo.ts`, `src/features/medication/ScheduleEditor.tsx`, `src/features/onboarding/MedicationStep.tsx`, `app/onboarding/medication.tsx`, `test/medication-repo.test.ts`

**Interfaces — Produces:**
- `createMedication(db, me, { name, schedule, startedOn, doseMg }, now)` inserts a medication (`active=true`) and an initial `dose_changes` row (`effectiveFrom` = `startedOn` 00:00 local). Returns the id.
- `changeDose(db, me, medicationId, doseMg, effectiveFrom, now)`.
- `updateMedication(db, me, id, patch, now)`.
- `useMedications(ownerId)`, `useDoseChanges(medicationId)`.
- `ScheduleEditor` value/onChange `Schedule`. Type: SegmentedButtons "Co tydzień" / "Co N dni". Weekday chips Pn–Nd (i18n). Time via the native time picker (`@react-native-community/datetimepicker`). For `every_n_days`: n input + anchor date.
- "Pomiń" (skip) goes to reminders with no medication.

- [ ] **Step 1: Failing tests.** `createMedication` → one medication and one dose change; `currentDose` (Task 23) on it returns the dose. `changeDose` with a future `effectiveFrom` doesn't change today's `currentDose`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, add "Ozempic", 0,25 mg, Sunday 18:00; the data appears in a pull after sync.
- [ ] **Step 5: Commit** `feat(mobile): medication setup with schedule editor`

### Task 25: Today screen and tab shell

**Files:** Create `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `src/features/today/TodayScreen.tsx`, `src/features/today/today-model.ts`, `src/ui/{CookieBadge,WavyProgress,PersonSwitcher,ButtonGroup,EmptyState}.tsx`, `src/ui/shapes.ts`, `test/today-model.test.ts`, `test/shapes.test.ts`

**Interfaces — Produces:**
- `buildTodayModel({ profile, latestWeight, medications, shotsByMed, doseChanges, entries, now }): TodayModel`:
  - `weight: { currentKg; lostKg; progress0to1 } | null`. `progress = clamp((start − current) / (start − goal), 0, 1)`; when start ≤ goal, progress = 0.
  - `shot: { medicationId; name; status: ShotStatus; doseMg; site: Site } | null`, using the active medication with the earliest upcoming or overdue slot.
  - `latest: TimelineItem[]` (5 items; `TimelineItem` is defined in Task 30's interfaces; this task creates the type in `src/features/timeline/items.ts`).
- `shapes.ts`, pure path strings:
  - `scallopPath(cx, cy, rOuter, rInner, lobes): string`
  - `wavyPath(width, height, amplitude, wavelength, phase, progress): string`
  - `checkPath(cx, cy, size): string`
- `CookieBadge` (static for now): the days or hours until the slot, or the overdue state, from the `today.shot.*` keys.
- `WavyProgress` (static for now).
- `PersonSwitcher`: SegmentedButtons "Ja" + the visibility owners; hidden when visibility is empty. The selected person lives in a `ViewingPersonContext`, consumed by Today, Timeline and Charts.
- `ButtonGroup`: quick log (Waga, Zastrzyk, Samopoczucie, Pomiary) → `router.push('/log/…')`. Hidden when viewing someone else.
- Tabs use react-native-paper `BottomNavigation.Bar` as the `tabBar` (pill indicator): Dziś, Oś czasu, Wykresy, Ty.
- Empty state: "Zapisz pierwszą wagę" → weight sheet.

- [ ] **Step 1: Failing tests.**
  - Model: start 100, goal 80, current 92.4 → `lostKg 7.6`, `progress 0.38`. A gain above start → `progress 0`, `lostKg` negative (shown neutrally). No profile → `weight: null`. Overdue status passes through.
  - Shapes: `scallopPath(…, lobes 9)` has 9 outer arc segments. `wavyPath` at `progress 0` has no length beyond the start point.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, Today shows the weight, progress, shot badge, quick-log buttons and sync chip, and compares visually with mockup C (`.superpowers/brainstorm/*/content/visual-style.html`, column C).
- [ ] **Step 5: Commit** `feat(mobile): today screen and navigation shell`

### Task 26: Log weight sheet

**Files:** Create `app/log/weight.tsx`, `src/features/log/WeightSheet.tsx`, `src/features/log/LogSheetFrame.tsx`, `src/features/log/WeightSheet.rntest.tsx`; modify `app/_layout.tsx` (Stack screens `log/*` with `presentation: 'formSheet'`, `sheetAllowedDetents: 'fitToContents'`)

**Interfaces — Produces:**
- `LogSheetFrame({ title, onSave, saveDisabled, children })`: a shared sheet layout with the save button.
- `WeightSheet({ editId?: string })`:
  - defaults: last weight value and now
  - fields: weight (decimal comma), date and time, note
  - saves via `insertOwn` / `updateOwn`
  - closes and triggers the debounced sync

- [ ] **Step 1: Failing component test.** The input is prefilled with `'92,4'` from the last entry. Entering `'91,8'` and saving calls `insertOwn` with `weightKg: 91.8`. Entering `'abc'` disables save.
- [ ] **Step 2:** Run `pnpm --filter mobile jest`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, log a weight offline, see Today update instantly, go online, and the chip returns to "Zsynchronizowano".
- [ ] **Step 5: Commit** `feat(mobile): weight log sheet`

### Task 27: Log measurements sheet and custom types

**Files:** Create `app/log/measurements.tsx`, `src/features/log/MeasurementsSheet.tsx`, `src/features/measurements/types-repo.ts`, `test/types-repo.test.ts`

**Interfaces — Produces:**
- `listActiveTypes(db, me)`: sorted by `sortOrder`, not archived.
- `addCustomType(db, me, name, now)`: `sortOrder` = max + 1.
- `archiveType(db, me, id, now)`.
- The sheet shows one row per active type (label = `t('measurement.'+key)` or `customName`) and saves only the filled rows, all with the same `measuredAt`. A "Dodaj własny pomiar" button adds a custom type inline.

- [ ] **Step 1: Failing tests.** `addCustomType` puts it last. Archived types are excluded. Saving 2 of 6 filled values creates exactly 2 `measurement_entries` with the same `measuredAt`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, log the waist and a custom "Łydka".
- [ ] **Step 5: Commit** `feat(mobile): measurements sheet with custom types`

### Task 28: Log shot sheet and check-in sheet

**Files:** Create `app/log/shot.tsx`, `app/log/checkin.tsx`, `src/features/log/ShotSheet.tsx`, `src/features/log/CheckinSheet.tsx`, `src/features/log/shot-defaults.ts`, `src/features/log/checkin-repo.ts`, `test/shot-defaults.test.ts`, `test/checkin-repo.test.ts`

**Interfaces — Produces:**
- `shotDefaults(db, me, medicationId, now): { doseMg: number | null; site: Site; takenAt: number }`, using `currentDose` and `nextSite(last shot's site)`.
- The shot sheet takes route params `medicationId?` (default: the only active medication, otherwise a medication picker). Fields: dose (prefilled), site list (six options, suggested one preselected and marked "sugerowane"), time, note.
- `saveCheckin(db, me, { at, mood, note, sideEffects: { tag; customName?; severity }[] }, now)` inserts the check-in and its side effects. `updateCheckin` replaces the side-effect set: removed ones get soft-deleted, new ones inserted.
- The check-in sheet: mood 1–5 as a button group with icons; side-effect tag chips, where a selected chip shows a 3-step severity selector (łagodne / umiarkowane / silne); "Inne" with a text field; note.

- [ ] **Step 1: Failing tests.**
  - With last site `thigh_right` and dose changes [0.25 from Nov, 0.5 from Dec 1], `shotDefaults` on Dec 6 gives `{doseMg: 0.5, site: 'arm_left'}`.
  - Check-in with 2 side effects → 3 rows, all dirty. Updating to 1 side effect soft-deletes the other.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator: log a shot and the Today badge switches to the next slot; log a check-in with nausea at "umiarkowane".
- [ ] **Step 5: Commit** `feat(mobile): shot and check-in sheets with smart defaults`

### Task 29: Reminders

**Files:** Create `src/reminders/plan.ts`, `src/reminders/scheduler.ts`, `src/reminders/permissions.ts`, `src/features/onboarding/RemindersStep.tsx`, `app/onboarding/reminders.tsx`, `app/you/reminders.tsx`, `src/features/reminders/RulesEditor.tsx`, `test/reminder-plan.test.ts`; modify `app.config.ts` (expo-notifications plugin; exact-alarm permissions from Task 14), `app/_layout.tsx` (notification response → route), `src/auth/session.ts` (cancel on sign-out)

**Interfaces — Produces:**
- `PlannedNotification = { id: string; at: Date; kind: 'shot' | 'shot_follow_up' | 'measurement' | 'weigh_in'; url: string; params: Record<string,string> }`
- `buildReminderPlan({ medications, shotsByMed, rules, now, perRule = 10 }): PlannedNotification[]`:
  - For each active own medication, take the next `perRule` slots from `max(now, startedOn)` and skip slots already satisfied. Each slot gets a `shot` notification at the slot and a `shot_follow_up` at slot + 4 h. A follow-up is only added if `at > now`. If the current status is overdue and its follow-up is still in the future, include it.
  - Enabled `reminder_rules` each give `perRule` occurrences.
  - `id` = `${kind}:${sourceId}:${at.getTime()}`.
  - `url`: `/log/shot?medicationId=…` for shots, `/log/measurements`, `/log/weight`.
- `rescheduleAll(plan)`: `cancelAllScheduledNotificationsAsync`, then `scheduleNotificationAsync` for each item with a `DATE` trigger, `channelId: 'reminders'`, title and body from the `notification.*` keys (with the medication name and dose).
- Channel `reminders` is created at start with HIGH importance.
- `requestNotificationPermission(): Promise<'granted' | 'denied'>`.
- `canScheduleExact(): Promise<boolean>`. If false (e.g. the user revoked it on Android 12), the reminders screen shows a banner linking to the system "Alarms & reminders" setting. Reminders still get scheduled inexactly.
- Rescheduled on app start, after `onSynced`, and after any write to medications, shots or reminder rules. On sign-out: cancel all.
- Tapping a notification calls `router.push(url)`.
- The onboarding step explains why notifications are needed (`onboarding.reminders.why`), asks for permission, and offers measurement and weigh-in rules (both off by default) using `ScheduleEditor`.

- [ ] **Step 1: Failing tests** (TZ = Europe/Warsaw):
  - Weekly Sunday 18:00 medication at Wed 2026-12-09 → the first item is `shot` at 12-13 18:00, then `shot_follow_up` at 12-13 22:00. 10 shot items in total.
  - After a shot logged Sat 12-12, the 12-13 items are gone.
  - At Sun 12-13 19:00 with no shot → the follow-up at 22:00 is included.
  - An inactive medication and others' medications → no items.
  - A disabled rule → no items.
  - Ids are unique.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator (API 34+):
  - **(a)** Set a schedule 2 minutes ahead. The notification arrives, and tapping it opens the shot sheet with the dose and site prefilled.
  - **(b) Reboot check:** schedule for +5 min, run `adb reboot`, wait. The notification must still arrive. If it doesn't: add a boot reschedule. Use a config plugin that registers a `BOOT_COMPLETED` receiver, which starts a headless JS task running `buildReminderPlan` from the last-opened account DB. Record the result in `docs/brainstorm.md`.
  - **(c) Exact alarms:** `adb shell dumpsys alarm | grep -A3 <package>`. The alarms must be exact (`setExactAndAllowWhileIdle`, or the equivalent flags in the dump). If expo-notifications schedules them inexactly even with the permission, **stop and report**. The fallback is a small local Expo module in Kotlin (`apps/mobile/modules/exact-alarms`) that schedules through `AlarmManager.setExactAndAllowWhileIdle` and posts the notification itself. That's extra scope, so confirm it with the owner first. Record the result in `docs/brainstorm.md`.
  - **(d)** Notification permission is denied → the You → Przypomnienia screen shows a banner linking to system settings.
- [ ] **Step 5: Commit** `feat(mobile): local reminders for shots, measurements and weigh-ins`

### Task 30: Timeline

**Files:** Create `src/features/timeline/items.ts`, `src/features/timeline/TimelineScreen.tsx`, `app/(tabs)/timeline.tsx`, `test/timeline-items.test.ts`

**Interfaces — Produces:**
- `TimelineItem = { key: string; kind: 'weight'|'measurement'|'shot'|'checkin'|'dose_change'; at: number; ownerId: string; entity: EntityName; id: string; summary: Record<string, unknown> }`. Measurements logged at the same `measuredAt` merge into one item.
- `buildTimeline(rows, filter: Set<TimelineItem['kind']>): { day: string; items: TimelineItem[] }[]`, grouped by local day (newest first).
- The screen: FlashList (or FlatList) with sticky day headers (`formatDate`), filter chips, and pull-to-refresh → `syncNow`. On your own items, a long-press menu offers "Edytuj" (opens the matching sheet with `editId`) and "Usuń" (confirm dialog → `softDeleteOwn`; for a check-in, its side effects are soft-deleted too). Shows the person selected in `PersonSwitcher`; others' items have no menu.

- [ ] **Step 1: Failing tests.** 3 measurement entries at the same time → 1 item. Items at 23:30 and 00:30 local fall into different days. Filtering to `shot` returns only shots. Sorting is newest first.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator: edit a weight, delete a check-in. After sync, a pull from the server shows a tombstone with no data (check in the server DB: `data IS NULL`).
- [ ] **Step 5: Commit** `feat(mobile): timeline with filters, edit and delete`

### Task 31: Chart logic (shared) and the weight chart

**Files:** Create `packages/shared/src/logic/trend.ts`, `packages/shared/test/trend.test.ts`, `apps/mobile/src/features/charts/{ChartsScreen.tsx,WeightChart.tsx,ranges.ts}`, `app/(tabs)/charts.tsx`, `apps/mobile/test/ranges.test.ts`

**Interfaces — Produces:**
```ts
export type Point = { t: number; v: number };
export function emaTrend(points: Point[], halfLifeDays = 7): Point[]
  // sorted by t; trend[0] = v0; for i>0: a = 1 − 2^(−Δdays/halfLife); trend_i = trend_{i−1} + a·(v_i − trend_{i−1})
export function relativeSeries(points: Point[], startKg: number, mode: 'kg' | 'pct'): Point[]  // kg: startKg − v; pct: (startKg − v)/startKg·100
export function doseSteps(changes: { doseMg: number; effectiveFrom: number }[], from: number, to: number): Point[]
export function sideEffectsByWeek(items: { at: number; severity: 1|2|3 }[]): { weekStart: number; count: number; maxSeverity: number }[] // ISO weeks, local
```
- `ranges.ts`: `RANGES = ['1M','3M','6M','ALL']` and `rangeStart(range, now): number | null`, using calendar months.
- `WeightChart`: victory-native `CartesianChart`. Raw points as scatter, the EMA as a line, the goal as a dashed horizontal line, dose-change markers as vertical ticks with the dose label. The chart animates on data change (a spring from `motion.ts`, or none when motion is reduced).

- [ ] **Step 1: Failing tests:**
  - `emaTrend([{t:0,v:100},{t:7d,v:98}])[1].v === 99` (a = 0.5).
  - `emaTrend` with Δ = 0 duplicates keeps the previous trend.
  - `relativeSeries([{v:90}],100,'pct')[0].v === 10`.
  - `sideEffectsByWeek` groups Mon–Sun local.
  - `rangeStart('1M', 2026-03-31)` → 2026-02-28 (clamped to the month's end).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, with ~30 seeded entries (a dev-only seed button gated by `isDevBuild()`), the chart shows points, trend, goal and markers, and switching the range animates.
- [ ] **Step 5: Commit** `feat: weight trend logic and weight chart`

### Task 32: Measurement, side-effect and comparison charts

**Files:** Create `apps/mobile/src/features/charts/{MeasurementChart.tsx,SideEffectsChart.tsx,ComparisonChart.tsx}`; modify `ChartsScreen.tsx`

**Interfaces:**
- Consumes: `relativeSeries`, `doseSteps`, `sideEffectsByWeek` (Task 31); `useVisibility` (Task 20).
- Produces:
  - Charts screen sections: Waga, Pomiary (type picker), Skutki uboczne a dawka (weekly bars of max severity plus a dose step line on a secondary axis), Porównanie.
  - Porównanie is shown only when the visibility map has an owner with `weight`. Toggle kg / %. Both series start at the later of the two start dates.

- [ ] **Step 1: Verify by running.** The logic is already tested in Task 31, and this task is rendering only.
- [ ] **Step 2:** On the emulator, with Bob sharing `weight` and `notes` with Alice (via `scripts/smoke.sh`-style curl or the Task 34 UI), Alice's comparison shows two lines. The side-effects chart shows bars against the dose line.
- [ ] **Step 3: Commit** `feat(mobile): measurement, side-effect and comparison charts`

### Task 33: You: profile, medications, account

**Files:** Create `app/(tabs)/you/index.tsx`, `app/you/profile.tsx`, `app/you/medications.tsx`, `app/you/account.tsx`, `src/features/you/*`

**Interfaces — Produces:**
- The You list: Profil i cel, Leki i dawki, Przypomnienia (Task 29), Udostępnianie (Task 34), Eksport (Task 35), Serwer i konto, Język.
- Medications: list, edit name and schedule (reuses `ScheduleEditor`), mark inactive, dose history list, "Zmień dawkę" (`changeDose`). Any change triggers a reminder reschedule.
- Account: shows the server URL, display name and sync status. "Wyloguj" uses `signOut` with the pending-changes dialog (Task 21). "Zmień serwer" = sign out, then onboarding. The delete entry is wired in Task 36.
- Language: a list with one option (Polski) that calls `setLanguage`.
- App id checkpoint: the Account screen shows the app version and application id (from `expo-application`) in small text, so a placeholder id is visible on the device.

- [ ] **Step 1:** Run on the emulator: edit the goal → Today's progress updates. Change the dose with effect from today → the next shot prefill uses the new dose. Sign out with a pending change while offline → the dialog shows. Choosing "Synchronizuj teraz" while offline shows the offline error, and the user stays signed in.
- [ ] **Step 2: Commit** `feat(mobile): you section with profile, medications and account`

### Task 34: Sharing UI and viewing shared data

**Files:** Create `app/you/sharing.tsx`, `src/features/sharing/{SharingScreen.tsx,AddShareDialog.tsx,EditShareDialog.tsx}`, `test/sharing-flow.test.ts`

**Interfaces:**
- Consumes: the `ApiClient` share methods (Task 18), `useVisibility` (Task 20), `ViewingPersonContext` (Task 25).
- Produces:
  - `addShareFlow(api, email, categories): Promise<{ ok: true; share: ShareDto } | { ok: false; code: ErrorCode | 'offline' }>`: lookup, then create.
  - The screen has an "Udostępniasz" list (outgoing; edit categories, revoke with confirmation) and a "Udostępniają Tobie" list (from visibility, read-only, with category labels).
  - Sharing needs a connection: offline shows `sharing.needsConnection`.
  - When viewing another person: Today shows their weight and progress (if `weight`) and their shot badge (if `medication`), with no quick-log. Timeline and Charts show their data. No reminders, since `buildReminderPlan` only uses own medications.
  - After any share change, call `syncNow()`.

- [ ] **Step 1: Failing tests** (fake API): unknown email → `{ok:false, code:'USER_NOT_FOUND'}`. Own email → `CANNOT_SHARE_WITH_SELF`. `OfflineError` → `'offline'`. Success returns the share.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On two emulators (or one emulator plus sign-out/in), Alice shares `weight` with Bob. Bob's switcher shows Alice, and her chart and Today are visible. Alice revokes; after Bob's next sync, Alice is gone from the switcher and Bob's local DB has no rows with Alice's `owner_id` (check through the dev-only row counts).
- [ ] **Step 5: Commit** `feat(mobile): sharing management and person switcher`

### Task 35: Export

**Files:** Create `src/export/build.ts`, `src/export/csv.ts`, `src/export/share.ts`, `app/you/export.tsx`, `test/export.test.ts`

**Interfaces — Produces:**
- `buildExportJson(db, me, now): ExportDocument`, where `ExportDocument = { app: 'weight-record'; schemaVersion: 1; exportedAt: string (ISO); profile; weightEntries; measurementTypes; measurementEntries; medications; doseChanges; shots; checkins; sideEffects; reminderRules }`. Own rows only, deleted rows excluded, timestamps as ISO strings plus the original epoch ms.
- `toCsv(rows: Record<string, unknown>[], columns: string[]): string`:
  - RFC 4180 quoting, `\r\n` line endings, UTF-8 BOM
  - cells starting with `=`, `+`, `-` or `@` are prefixed with `'` when they aren't numbers (spreadsheet formula injection)
  - `schedule` is serialised as JSON
- `buildExportZip(doc): Uint8Array`: fflate `zipSync` with one CSV per entity plus `export.json`.
- `shareExport(kind: 'json' | 'zip')`: writes `weight-record-export-YYYY-MM-DD.{json,zip}` to the cache dir (expo-file-system) and opens `expo-sharing`.

- [ ] **Step 1: Failing tests:**
  - Bob's shared rows in Alice's DB aren't in Alice's export.
  - Soft-deleted rows are excluded.
  - `toCsv` quotes `a,"b"` as `"a,""b"""`.
  - A note `=HYPERLINK(...)` becomes `'=HYPERLINK(...)`; `-1.5` as a number stays `-1.5`.
  - The zip unzips (fflate `unzipSync`) to 11 files.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, export the ZIP and share it to Files; the CSVs open as text.
- [ ] **Step 5: Commit** `feat(mobile): json and csv export`

### Task 36: Delete account

**Files:** Create `src/features/you/DeleteAccountScreen.tsx`, `app/you/delete-account.tsx`, `test/delete-account.test.ts`; modify `app/you/account.tsx`

**Interfaces — Produces:**
- `deleteAccount({ api, signOut }): Promise<'done' | 'offline' | 'error'>`: `api.deleteMe()`, then `signOut({ force: true })`.
- The screen explains what gets deleted (`you.delete.explain`) and links to Export. The confirm button is enabled only when the typed text equals `t('you.delete.confirmWord')` ("USUŃ"), compared case-insensitively after trimming. On `'done'` it routes to `/onboarding/server`.

- [ ] **Step 1: Failing tests:**
  - `deleteMe` succeeds → `signOut` called with `force:true`, result `'done'`.
  - `OfflineError` → `'offline'` and `signOut` isn't called.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, delete Bob (who shares with Alice): Bob lands on onboarding. After Alice's next sync, Bob disappears from her switcher. Bob signs in again and gets an empty account.
- [ ] **Step 5: Commit** `feat(mobile): delete account and all data`

---

# Phase 6: Polish (direction C)

### Task 37: Motion pass

**Files:** Modify `src/ui/CookieBadge.tsx`, `src/ui/WavyProgress.tsx`, `src/features/log/LogSheetFrame.tsx`, `src/features/today/TodayScreen.tsx`; create `src/ui/morph.ts`, `test/morph.test.ts`

**Interfaces — Produces:**
- `morph.ts`: `resampleToCommonPath(a: string, b: string, samples = 64): [SkPathLike, SkPathLike]` (same verb count, so Skia `interpolate` works).
- `CookieBadge`:
  - morphs scallop → check with `springs.bouncy` when the current slot becomes satisfied, then morphs back to the next countdown after 1.2 s
  - its lobes rotate slowly (one turn per 20 s) only while upcoming; when overdue it is still, using the peach tertiary
- `WavyProgress`: the phase animates gently (a 6 s loop); the progress change springs.
- Cards and sheets enter with `springs.gentle`. Quick-log buttons scale to 0.96 on press.
- With reduced motion, every animation becomes an instant state change (via `useMotion`).

- [ ] **Step 1: Failing test.** `resampleToCommonPath(scallopPath(...), checkPath(...))` returns two paths with an equal point count.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator: log a shot → the badge morphs to a check, then the countdown. With Settings → Accessibility → Remove animations on, there's no motion and the states are still correct. Profile with the Perf Monitor: 60 fps on Today.
- [ ] **Step 5: Commit** `feat(mobile): expressive motion with reduced-motion support`

### Task 38: Milestone reactions

**Files:** Create `packages/shared/src/logic/milestones.ts`, `packages/shared/test/milestones.test.ts`, `apps/mobile/src/features/today/MilestoneReaction.tsx`; modify `TodayScreen.tsx`, `pl.json`

**Interfaces — Produces:**
```ts
export type Milestone = { id: string; kind: 'kg_lost'; kg: number } | { id: 'goal_reached'; kind: 'goal_reached' } | { id: 'first_month'; kind: 'first_month' };
export function reachedMilestones(input: { startWeightKg: number; goalWeightKg: number; currentKg: number | null; firstShotAt: number | null; now: number }): Milestone[]
  // kg_lost for each 5-kg multiple ≤ (start − current), id `kg_lost:${kg}`; goal_reached when current ≤ goal (and goal < start); first_month when now − firstShotAt ≥ 30 days
export function newMilestones(reached: Milestone[], seen: string[]): Milestone[]
```
- `MilestoneReaction` shows one short line (`milestone.*` keys, e.g. "5 kg mniej niż na starcie.") with a small scallop pop, 2.5 s, dismissable. The ids are stored in `kv.seenMilestones`. Only the newest unseen milestone is shown. Never shown for other people's data.

- [ ] **Step 1: Failing tests:**
  - start 100, current 89.6 → `kg_lost:5` and `kg_lost:10`
  - current 101 → none
  - goal 80, current 80 → includes `goal_reached`
  - `firstShotAt` 29 days ago → no `first_month`
  - `newMilestones` filters out the seen ones
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the tests. Expected: PASS. On the emulator, logging a weight that crosses −5 kg shows the reaction once; logging again doesn't.
- [ ] **Step 5: Commit** `feat: milestone reactions`

### Task 39: Release APK, signing, audit

**Needs input #3 (keystore).**

**Files:** Create `apps/mobile/plugins/withReleaseSigning.js`, `apps/mobile/scripts/audit-apk.sh`; modify `app.config.ts` (add the plugin in production), `apps/mobile/package.json` (`build:apk`), `README.md` (building and installing)

**Interfaces — Produces:**
- `withReleaseSigning`: a config plugin that adds a `release` signingConfig to `android/app/build.gradle`, read from Gradle properties or env `WR_KEYSTORE_PATH`, `WR_KEYSTORE_PASSWORD`, `WR_KEY_ALIAS`, `WR_KEY_PASSWORD`. It fails the build with a clear message when they're missing.
- `build:apk`: `EXPO_NO_TELEMETRY=1 APP_VARIANT=production expo prebuild --clean -p android && cd android && ./gradlew assembleRelease`.
- `audit-apk.sh <apk>` fails if:
  - the dex strings contain `com.google.firebase`, `io.sentry`, `expo.modules.updates`, `com.google.android.gms.ads` or `clients3.google.com`
  - `aapt2 dump xmltree` of the manifest shows `usesCleartextTraffic="true"`
  - the permission list has anything beyond the allow-list from Task 14 (including the exact-alarm permissions)

- [ ] **Step 1:** Run `pnpm --filter mobile build:apk && apps/mobile/scripts/audit-apk.sh apps/mobile/android/app/build/outputs/apk/release/app-release.apk`. Expected: `AUDIT OK`.
- [ ] **Step 2: App id checkpoint.** If `APP_ID` in `app.config.ts` is still the placeholder `pl.weightrecord.app`, **stop and ask the owner** to confirm or replace it before installing a release build on a phone that will hold real data. After that, changing it means reinstalling and re-syncing.
- [ ] **Step 3:** Run `adb install` on a real phone.
  - The production build refuses `http://` server URLs.
  - Against a dev server behind HTTPS (e.g. a Caddy with internal TLS, or your real server), sign-in, logging, sync and reminders work.
- [ ] **Step 4:** Final check: `pnpm lint && pnpm typecheck && pnpm test` all pass.
- [ ] **Step 5: Commit** `build(mobile): signed release apk and privacy audit`

---

## Spec coverage map

§1 goals → Tasks 22–36. §2 constraints → 13, 14, 17, 39. §4 architecture → 1, 3, 6, 14, 19. §5 data model → 4, 7, 19, 22–24. §6 sync → 5, 9, 11, 19–21. §7 auth → 8, 13, 18. §8 sharing → 10, 11, 34. §9 reminders → 23, 29. §10 screens and UX → 16, 25–34, 37, 38. §11 language → 15. §12 delete → 12, 36. §12a export → 35. §13 API → 6, 8–12. §14 deployment → 6, 9, 13. §15 build → 14, 39. §16 repo → 1.
