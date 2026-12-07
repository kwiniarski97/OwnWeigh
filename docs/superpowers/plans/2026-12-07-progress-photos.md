# Progress Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Progress photos (camera or gallery, optional pose) that sync and share like other records, with the image bytes on separate authenticated endpoints. Measurements regrouped under a real `measurement_sessions` entity that photos can attach to.

**Architecture:** Photo metadata is an ordinary synced record (`photos`, category `photos`). The JPEG bytes go through `PUT/GET /api/photos/:id` into `DATA_DIR/photos/<ownerId>/<id>.jpg`. On the phone, own files live in `Paths.document/photos/<accountKey>/` and upload from a queue driven by a local-only `file_state` column. Other people's files download on demand into `Paths.cache/photos/<accountKey>/`. A new step at the end of each sync run uploads, downloads and sweeps. Measurement entries point at a `measurement_sessions` record, which holds the time.

**Tech Stack:** Existing stack (see the MVP plan). New: `expo-image-picker` and `expo-image-manipulator` (first-party Expo, SDK 58 versions via `npx expo install`), `express.raw` on the server (already a NestJS dependency through express), fflate's streaming `Zip` (already a dependency).

**Spec:** `docs/superpowers/specs/2026-12-07-progress-photos-design.md` (wins for photos and sessions). Main spec: `docs/superpowers/specs/2026-12-06-weight-record-design.md`. Decisions log: `docs/brainstorm.md`, section "Progress photos (2026-12-07)".

## Global Constraints

- All global constraints of `docs/superpowers/plans/2026-12-06-weight-record-mvp.md` still apply (no telemetry, strict TS, camelCase wire / snake_case columns, epoch ms, UUIDv7, deletes win, logs never carry health data, tokens or **image bytes**).
- All UI text goes through i18n (Polish first): every new string goes in `apps/mobile/src/i18n/pl.json`. ESLint `i18next/no-literal-string` must pass.
- No new third-party services or SDKs. Only `expo-image-picker` and `expo-image-manipulator` are added. `scripts/check-privacy.mjs` must still pass.
- The app must not gain `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_VISUAL_USER_SELECTED` or storage permissions. **Changed in Task 10 (owner decision 2026-12-07):** `expo-image-picker`'s `launchCameraAsync` requires `CAMERA` to be granted, so the app declares `CAMERA` and `android.permission.CAMERA` is in the allow-list in `apps/mobile/scripts/audit-apk.sh`. The app needs Android 10 (minSdk 29, set through `expo-build-properties`), because below it the picker's camera also needs `WRITE_EXTERNAL_STORAGE` (owner decision 2026-12-07). Any other allow-list change: stop and ask the owner.
- Photo files on the phone: only in app-private `Paths.document` / `Paths.cache`. Never the gallery, MediaStore or external storage.
- Re-encode: longest side ≤ 2000 px (never upscale), JPEG quality 0.85, no EXIF.
- Server: `PHOTO_MAX_BYTES` default `10485760` (10 MiB). JPEG check: first bytes `FF D8 FF`, last bytes `FF D9`.
- Photo record bounds: `width`, `height` integers 1–4000; `pose` is `front | side | back | null`.
- New error codes: `PHOTO_NOT_FOUND` (404), `UNSUPPORTED_MEDIA` (415). Over the size limit: existing `PAYLOAD_TOO_LARGE` (413).
- New shares still default to `['weight']`. Nothing ever grants `photos` automatically.
- Work on branch `feat/photos`. Commit after each task. **Never push to `main` without asking: every push there cuts a release.**

## Review Focus

1. **Upload arriving after the photo was deleted elsewhere.** Phone A deletes a photo, and phone B uploads its file after the tombstone reached the server. The server answers 404 and keeps no file. Task 3 pins this with `upload after tombstone is 404 and stores nothing`.
2. **A revoke while the recipient holds cached files.** After the next pull, `purgeInvisible` drops the rows and the sweep deletes the cached JPEGs. Task 8 pins this with `sweep deletes cached files of photos no longer visible`.
3. **Sync while the measurement form is open with photos not yet saved.** Unsaved captures live in the staging folder, and the sweep never touches it. Task 6 pins this with `sweep ignores the staging folder`.
4. **Extreme aspect ratios and tiny images.** A 9000×1000 panorama becomes 2000×222, and a 1×1 image stays 1×1. Both fit the 1–4000 schema. Task 10 pins this with `fitWithin keeps ratio, never upscales, never returns 0`.
5. **A photo the server will never accept (413/415).** It gets `sync_error`, isn't retried forever, and counts in `rejectedCount`, so the status chip shows it. Task 8 pins this with `413 or 415 quarantines the photo`.

---

## File Structure

```
packages/shared/src/constants.ts                 + 'photos' category, 2 entities, PHOTO_POSES
packages/shared/src/schemas/entities.ts          + measurementSessionFields, photoFields; entries: sessionId, no measuredAt
packages/shared/src/schemas/sync-record.ts       + 2 union members
packages/shared/src/protocol/api.ts              + PHOTO_NOT_FOUND, UNSUPPORTED_MEDIA
packages/shared/test/schemas.test.ts             + cases

apps/server/src/config/env.ts                    + PHOTO_MAX_BYTES
apps/server/src/photos/photo-store.ts            NEW: file paths, atomic write, read, remove, removeOwner, sweep
apps/server/src/photos/photos.service.ts         NEW: access rules (owner / photos share), upload, download
apps/server/src/photos/photos.controller.ts      NEW: PUT/GET /api/photos/:id
apps/server/src/app.ts                           raw parser on /api/photos
apps/server/src/app.module.ts                    register controller + providers
apps/server/src/common/errors.ts                 map 415 / new codes
apps/server/src/sync/push.service.ts             delete files of accepted photo tombstones after commit
apps/server/src/users/users.service.ts           remove owner folder after account deletion
apps/server/test/photos.e2e.test.ts              NEW
apps/server/test/photo-deletes.e2e.test.ts       NEW

apps/mobile/src/db/schema.ts                     + measurementSessions, photos (+ fileState); entries: sessionId
apps/mobile/src/db/migrations/                   generated migration
apps/mobile/src/db/mapping.ts                    FIELD_KEYS for new entities
apps/mobile/src/db/repo.ts                       pendingCount(db, me), markAllOwnDirty re-queues photos, insertOwn photo fileState
apps/mobile/src/features/measurements/sessions-repo.ts   NEW (replaces group functions in types-repo.ts)
apps/mobile/src/features/photos/photo-repo.ts    NEW: standalone photo CRUD, queries
apps/mobile/src/features/photos/photo-files.ts   NEW: PhotoFiles interface + paths + sweep
apps/mobile/src/features/photos/photo-files-native.ts NEW: expo-file-system implementation
apps/mobile/src/features/photos/capture.ts       NEW: fitWithin + capturePhoto (injected picker/manipulator)
apps/mobile/src/features/photos/capture-native.ts NEW: expo-image-picker / manipulator wiring
apps/mobile/src/features/photos/ensure-file.ts   NEW: on-demand download, deduped
apps/mobile/src/features/photos/blur-setting.ts  NEW: per-phone setting + hook
apps/mobile/src/features/photos/PhotoThumb.tsx   NEW
apps/mobile/src/features/photos/PhotoPicker.tsx  NEW: "Dodaj zdjęcie" + pose chips list (used by sheet and form)
apps/mobile/src/features/photos/PhotoSheet.tsx   NEW: standalone add/edit
apps/mobile/src/features/photos/PhotoViewer.tsx  NEW
apps/mobile/app/log/photo.tsx, app/photo/[id].tsx, app/you/photos.tsx   NEW routes
apps/mobile/src/sync/photo-sync.ts               NEW: upload / download / sweep step
apps/mobile/src/sync/engine.ts                   call the photo step after pull
apps/mobile/src/api/client.ts                    uploadPhoto, downloadPhoto
apps/mobile/src/privacy/purge.ts, device-traces.ts   purge photo folders + staging
apps/mobile/src/export/build.ts, share.ts        schemaVersion 2, streaming ZIP with images
apps/mobile/src/features/timeline/*              photo kind, session cards, filter, delete/edit
apps/mobile/src/features/log/MeasurementsSheet.tsx   sessions + photos section
apps/mobile/src/features/today/*, charts/*       read time through sessions; 5th quick-log button
apps/mobile/src/features/sharing/CategoryChecks.tsx  + Zdjęcia
apps/mobile/app.config.ts                        image-picker plugin config, blocked permissions
```

---

### Task 1: Shared schemas, categories and error codes

**Files:**
- Modify: `packages/shared/src/constants.ts`, `packages/shared/src/schemas/entities.ts`, `packages/shared/src/schemas/sync-record.ts`, `packages/shared/src/protocol/api.ts`, `packages/shared/src/index.ts` (exports)
- Test: `packages/shared/test/schemas.test.ts`, `packages/shared/test/merge.test.ts`

**Interfaces:**
- Produces:
  - `CATEGORIES = ['weight','measurements','medication','notes','photos']`
  - `ENTITIES` gains `'measurement_sessions'` (after `measurement_types`) and `'photos'` (before `reminder_rules`)
  - `CATEGORY_OF.measurement_sessions = 'measurements'`, `CATEGORY_OF.photos = 'photos'`
  - `PHOTO_POSES = ['front','side','back'] as const`, `type PhotoPose`
  - `measurementSessionFields = { measuredAt: epochMs }`
  - `measurementEntryFields = { sessionId: uuid, typeId: uuid, valueCm }`. `measuredAt` is removed.
  - `photoFields = { takenAt: epochMs, pose: z.enum(PHOTO_POSES).nullable(), sessionId: uuid.nullable(), width: z.int().min(1).max(4000), height: z.int().min(1).max(4000) }`
  - Schemas `measurementSessionSchema` and `photoSchema`; types `MeasurementSession` and `Photo`; both in `ENTITY_SCHEMAS`
  - `ErrorCode` gains `'PHOTO_NOT_FOUND'` and `'UNSUPPORTED_MEDIA'`

- [x] **Step 1: Write the failing tests**

In `schemas.test.ts`:
- `photo record: valid with pose null and sessionId null`
- `photo record: rejects width 0, height 4001, pose 'top', non-integer width`
- `photo tombstone: accepted with no health fields; rejected with takenAt present` (strict object)
- `measurement session record: valid; measurement entry requires sessionId and rejects measuredAt` (strict? if base objects aren't strict, assert `measuredAt` is stripped by parsing, i.e. `'measuredAt' in parsed === false`)
- `CATEGORY_OF maps measurement_sessions to measurements and photos to photos`
- `ErrorCode accepts PHOTO_NOT_FOUND and UNSUPPORTED_MEDIA`

In `merge.test.ts`:
- `isVisibleTo: photo visible only with photos category` (visibility `[{ownerId: o, categories: ['measurements']}]` → false; with `['photos']` → true)

- [x] **Step 2: Run them and confirm they fail**

Run: `pnpm --filter @ow/shared test`
Expected: FAIL. The new names are undefined.

- [x] **Step 3: Implement the interfaces above**

Add the two `liveRecordBase` union members. The tombstone schema needs no change (`z.enum(ENTITIES)`). Fix any type errors the `measuredAt` removal causes inside `packages/shared` only. The server and mobile follow in later tasks.

- [x] **Step 4: Run the tests and confirm they pass**

Run: `pnpm --filter @ow/shared test && pnpm --filter @ow/shared typecheck`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -am "feat(shared): photos and measurement sessions entities"
```

---

### Task 2: Server photo storage and endpoints

**Files:**
- Create: `apps/server/src/photos/photo-store.ts`, `photos.service.ts`, `photos.controller.ts`
- Modify: `apps/server/src/config/env.ts`, `apps/server/src/app.ts`, `apps/server/src/app.module.ts`, `apps/server/src/common/errors.ts`, `apps/server/src/sync/record-codec.test.ts` (entries now carry `sessionId`)
- Test: `apps/server/test/photos.e2e.test.ts`, `apps/server/src/config/env.test.ts`

**Interfaces:**
- Consumes: the Task 1 schemas; `records`, `shares` and `shareCategories` tables.
- Produces:
  - `Env.PHOTO_MAX_BYTES: number` (`z.coerce.number().int().min(1).default(10485760)`)
  - `class PhotoStore` (Nest provider, built from `env.DATA_DIR`):
    - `path(ownerId, id): string`
    - `write(ownerId, id, bytes: Buffer): Promise<void>`: writes `<id>.jpg.tmp-<random>` in the same directory, then `rename`
    - `read(ownerId, id): Promise<Buffer | null>`
    - `remove(ownerId, id): Promise<void>`: ENOENT is fine
    - `removeOwner(ownerId): Promise<void>`
    - `sweep(isLive: (ownerId, id) => boolean, ownerExists: (ownerId) => boolean): Promise<void>`
    - Creates `DATA_DIR/photos` in `onModuleInit`
  - `class PhotosService`:
    - `upload(user, id, bytes: Buffer): Promise<void>`
    - `download(user, id): Promise<Buffer>`
    - Throws `HttpException` carrying `{ code }` the way existing services do
  - `isJpeg(bytes: Buffer): boolean`, exported from `photos.service.ts`
- Rules (spec §4.2):
  - **Upload:** owner plus a live `photos` record → else 404 `PHOTO_NOT_FOUND`. `isJpeg` false → 415 `UNSUPPORTED_MEDIA`. A `content-type` other than `image/jpeg` → 415. Over the limit → 413 `PAYLOAD_TOO_LARGE`. Returns 204.
  - **Download:** allowed for the owner, or for a recipient of a share with `revokedAt IS NULL` whose `share_categories` include `photos`. The record must be live and the file present. Every other case → 404 `PHOTO_NOT_FOUND`. Headers: `content-type: image/jpeg` and `cache-control: private, no-store`.
- In `createApp`: `app.use('/api/photos', express.raw({ type: () => true, limit: env.PHOTO_MAX_BYTES }))`, mounted **before** the JSON parser and only on that path. `ErrorFilter` maps body-parser `entity.too.large` to 413 `PAYLOAD_TOO_LARGE` (check whether it already does for JSON, and reuse that).

- [x] **Step 1: Write the failing e2e tests** (follow the helpers in `delete-me.e2e.test.ts`: `login`, `push`, `share` with categories)

```ts
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7), Buffer.from([0xff, 0xd9])]);
const photo = (ownerId: string, over = {}) => ({ entity: 'photos', id: newId(), ownerId, createdAt: 1000, updatedAt: 2000, deletedAt: null,
  takenAt: 1500, pose: 'front', sessionId: null, width: 3, height: 4, ...over });
const put = (who: Who, id: string, body: Buffer, type = 'image/jpeg') =>
  t.http.put(`/api/photos/${id}`).set(auth(who.token)).set('content-type', type).send(body);
```

Tests:
- `owner uploads then downloads the same bytes` → PUT 204, then GET 200 with body equal to `JPEG`, `cache-control` equal to `private, no-store`, and the file on disk at `join(t.dataDir, 'photos', a.id, id + '.jpg')`
- `upload is idempotent` → two PUTs with different JPEG bytes → 204 both times; GET returns the second
- `upload without a record is 404 PHOTO_NOT_FOUND`
- `upload by another user is 404 PHOTO_NOT_FOUND` (b PUTs a's id)
- `upload of non-JPEG bytes is 415 UNSUPPORTED_MEDIA` (PNG header `89 50 4E 47…`; also a JPEG missing its `FF D9` tail)
- `upload with content-type image/png is 415`
- `upload over PHOTO_MAX_BYTES is 413 PAYLOAD_TOO_LARGE` (createTestApp with `env: { PHOTO_MAX_BYTES: '1000' }`)
- `JSON endpoints keep their own body limit` (a push still works after the raw parser is added)
- `recipient with photos category downloads; without it gets 404` (share `['weight']` → 404; update the share to `['weight','photos']` → 200)
- `after revoke the recipient gets 404`
- `download of a photo not yet uploaded is 404`
- `401 without a token` for both verbs

In `env.test.ts`: `PHOTO_MAX_BYTES defaults to 10485760`.

- [x] **Step 2: Run them and confirm they fail**

Run: `pnpm --filter server test -- photos env`
Expected: FAIL (404 route not found / undefined env key)

- [x] **Step 3: Implement `PhotoStore`, `PhotosService`, `PhotosController` and the wiring above**

Also update `record-codec.test.ts` fixtures from `measuredAt` to `sessionId` so the server suite compiles.

- [x] **Step 4: Run the tests and confirm they pass**

Run: `pnpm --filter server test && pnpm --filter server typecheck`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/server && git commit -m "feat(server): photo upload and download endpoints"
```

---

### Task 3: Server photo deletes and startup sweep

**Files:**
- Modify: `apps/server/src/sync/push.service.ts`, `apps/server/src/users/users.service.ts`, `apps/server/src/photos/photos.service.ts` (implements `OnApplicationBootstrap`)
- Test: `apps/server/test/photo-deletes.e2e.test.ts`, `apps/server/test/logging.e2e.test.ts`

**Interfaces:**
- Consumes: `PhotoStore` from Task 2.
- Produces:
  - `PushService.push` stays synchronous for the DB part. It returns `PushResponse` as before, then calls `void photoStore.remove(...)` for each **accepted** tombstone with `entity === 'photos'`, after the transaction commits. Make `push` `async` and await the removals if the controller allows it.
  - `UsersService.deleteAccount` calls `photoStore.removeOwner(userId)` after its transaction.
  - `PhotosService.onApplicationBootstrap()` runs `photoStore.sweep(...)`. A file is kept only if its owner row exists and a live `photos` record with that id and owner exists. It also deletes leftover `*.tmp-*` files.

- [x] **Step 1: Write the failing tests**

- `photo tombstone accepted by push deletes the file` → upload, push the tombstone, file gone, GET 404
- `upload after tombstone is 404 and stores nothing` (Review Focus 1) → push the record, push the tombstone, PUT → 404, the owner directory holds no `<id>.jpg`
- `a rejected or ignored tombstone keeps the file` (a tombstone with a different ownerId → NOT_OWNER; the file is still there)
- `DELETE /api/me removes the photos folder` → `existsSync(join(dataDir,'photos',a.id)) === false`
- `startup sweep removes orphans and temp files` → create a test app with a fixed `dataDir`, upload one photo, close. Write `photos/<a.id>/<newId()>.jpg`, `photos/<unknownUserId>/x.jpg` and `photos/<a.id>/y.jpg.tmp-1`. Reopen with the same `dataDir`: only the uploaded photo remains.
- In `logging.e2e.test.ts`: `photo upload logs no image bytes` → upload a JPEG whose middle bytes spell a marker string (e.g. `Buffer.from('SECRETPIXELS')`), even with `LOG_LEVEL: 'debug'`, and assert the captured logs never contain `SECRETPIXELS`. Reuse that file's log capture.

- [x] **Step 2: Run them and confirm they fail**

Run: `pnpm --filter server test -- photo-deletes logging`
Expected: FAIL (files remain)

- [x] **Step 3: Implement the behaviour above**

- [x] **Step 4: Run the tests and confirm they pass**

Run: `pnpm --filter server test`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/server && git commit -m "feat(server): delete photo files with tombstones, accounts and orphans"
```

---

### Task 4: Mobile schema, migration, mapping and repo bookkeeping

**Files:**
- Modify: `apps/mobile/src/db/schema.ts`, `apps/mobile/src/db/mapping.ts`, `apps/mobile/src/db/repo.ts`, and the callers of `pendingCount` (`src/sync/engine.ts`, `src/auth/sign-out.ts`, any others `grep` finds)
- Create: the migration via `cd apps/mobile && pnpm drizzle-kit generate` (then regenerate `migrations.js` the way the existing one is built)
- Test: `apps/mobile/test/db.test.ts`, `apps/mobile/test/db-roundtrip.test.ts`, `apps/mobile/test/db-migrate.test.ts`

**Interfaces:**
- Consumes: Task 1 `measurementSessionFields`, `photoFields`.
- Produces:
  - Table `measurementSessions` (`measurement_sessions`): base columns plus `measuredAt`, index `(ownerId, measuredAt)`
  - `measurementEntries`: `sessionId: text().notNull()` with index `(sessionId)`. The `measuredAt` column and its index are dropped.
  - Table `photos`: base columns plus `takenAt`, `pose: text()` (nullable), `sessionId: text()` (nullable), `width`, `height`, `fileState: text().notNull().default('remote')` (local-only). Indexes `(ownerId, takenAt)` and `(sessionId)`.
  - `type FileState = 'pending' | 'synced' | 'remote'`, exported from `schema.ts`
  - `TABLES` / `schema` / `FIELD_KEYS` gain both entities. `fileState` isn't in `FIELD_KEYS`, so `toSyncRecord` never sends it.
  - `insertOwn(tx, 'photos', …)` stores `fileState: 'pending'`. `applyIncoming` keeps the column default (`'remote'`) on insert, and leaves `fileState` alone on update, because `fromSyncRecord`'s row has no `fileState` key.
  - `pendingCount(db: AppDb, me: string): number` = dirty rows plus my live photos whose `fileState` is `pending` or `remote`
  - `rejectedCount` already covers `photos` through `ENTITIES`
  - `markAllOwnDirty(db, me)` additionally sets `fileState = 'pending'` on my live photos with `fileState = 'synced'`

- [x] **Step 1: Write the failing tests**

- `photos round-trip without file_state` → `toSyncRecord('photos', row)` has no `fileState` key; `fromSyncRecord` of a photo has none either
- `own photo insert is pending; incoming photo is remote; incoming update keeps file_state` (insertOwn, then `applyIncoming` of a newer version of a `synced` row → still `synced`)
- `pendingCount counts my pending and remote photos, not other people's` (other owner's `remote` row → 0)
- `markAllOwnDirty re-queues my synced photos, not remote ones`
- `db-migrate`: the migrations apply on an empty DB, and the tables `measurement_sessions` and `photos` exist

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/db.test.ts test/db-roundtrip.test.ts test/db-migrate.test.ts`
Expected: FAIL

- [x] **Step 3: Implement the schema, generate the migration, then update mapping and repo**

Type errors from `measuredAt` on entries are expected in feature code at this point. Fix them in Task 5; leave `pnpm typecheck` red only until then.

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile/src/db apps/mobile/test && git commit -m "feat(mobile): measurement_sessions and photos tables"
```

---

### Task 5: Measurement sessions repository and readers

**Files:**
- Create: `apps/mobile/src/features/measurements/sessions-repo.ts`
- Create: `apps/mobile/src/features/photos/photo-repo.ts` (only the functions listed below that sessions need)
- Modify: `apps/mobile/src/features/measurements/types-repo.ts` (remove `saveMeasurements`, `getOwnMeasurementGroup`, `deleteMeasurementGroup`, `updateMeasurementGroup` and `MeasurementEdit`; move the type checks into sessions-repo), `src/features/log/MeasurementsSheet.tsx` (call the new functions; the photo UI comes in Task 14), `src/features/timeline/delete-item.ts`, `src/features/timeline/use-timeline.ts`, `src/features/timeline/items.ts` (measurement grouping by `sessionId`), `src/features/today/use-today.ts`, `src/features/charts/chart-data.ts`, `src/features/charts/ChartSections.tsx`, `src/features/charts/dev-seed.ts`, `src/export/build.ts` (entries CSV column `sessionId` instead of `measuredAt`; the full export change is Task 17)
- Test: `apps/mobile/test/sessions-repo.test.ts` (new; move the relevant cases from `types-repo.test.ts`), `timeline-items.test.ts`, `timeline-delete.test.ts`, `chart-data.test.ts`, `today-model.test.ts`, `dev-seed.test.ts`, `export.test.ts`

**Interfaces:**
- Consumes: Task 4 tables.
- Produces (`sessions-repo.ts`):
  - `type NewPhoto = { id: string; pose: PhotoPose | null; width: number; height: number }`. The id is generated before capture, so the file name matches.
  - `type SessionEdit = { values: { typeId: string; valueCm: number | null }[]; measuredAt: number; addPhotos: NewPhoto[]; removePhotoIds: string[] }`
  - `saveMeasurementSession(db, me, values: MeasurementValue[], measuredAt: number, photos: NewPhoto[], now): string` → the session id. Throws `'no values'` if `values` is empty. Photos are inserted with `sessionId` and `takenAt = measuredAt`.
  - `getOwnSession(db, me, sessionId): { session, entries, photos } | null` (live only)
  - `updateMeasurementSession(db, me, sessionId, edit: SessionEdit, now): { removedPhotoIds: string[] }`. Changing the time updates the session and every attached photo's `takenAt`. A null value soft-deletes that entry. Throws `'no values'` if no live entry would remain.
  - `deleteMeasurementSession(db, me, sessionId, now): { removedPhotoIds: string[] }`: soft-deletes the session, its entries and its photos
  - `countSessionPhotos(db, me, sessionId): number`
- Produces (`photo-repo.ts`, first part): `listSessionPhotos(db, sessionId)` (live, any owner)
- `TimelineItem` for a measurement: `key: 'measurement:<sessionId>'`, `entity: 'measurement_sessions'`, `id: sessionId`, `at: session.measuredAt`, `summary.values` as before. A session with no live entries, or an entry whose session is missing, produces no item.
- Charts, Today and dev-seed join entries to sessions for the time (`innerJoin(measurementSessions, eq(measurementEntries.sessionId, measurementSessions.id))`, live on both sides). `chart-data.ts` input keeps the shape `{ typeId, measuredAt, valueCm }`, built from the join.

- [x] **Step 1: Write the failing tests**

`sessions-repo.test.ts`:
- `save creates one session, one entry per value and attached photos at measuredAt` (photos are `pending`, `sessionId` set, `takenAt === measuredAt`)
- `save with no values throws`
- `editing the time moves the session and its photos, and leaves entries untouched` (entries `updatedAt` unchanged; session and photos dirty)
- `edit adds and removes photos; removedPhotoIds lists them`
- `clearing every value throws 'no values'`
- `delete takes entries and photos with it` (all soft-deleted, dirty; `removedPhotoIds` returned)
- `other people's sessions are not editable` (another owner's `getOwnSession` → null; update throws)

`timeline-items.test.ts`: replace the measuredAt-grouping cases with `entries group by sessionId at the session's time`, `entry without a visible session is skipped`.
`timeline-delete.test.ts`: `deleting a measurement item deletes the session, entries and photos`.
`chart-data` / `today-model` / `dev-seed`: update fixtures to sessions. Add `today reads the latest measurement time from its session`.

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run`
Expected: FAIL in the files above

- [x] **Step 3: Implement sessions-repo and update the readers and the sheet to the interfaces above**

`MeasurementsSheet` in edit mode receives a `sessionId` (route param rename from the entry id). It passes `addPhotos: []` and `removePhotoIds: []` until Task 14.

- [x] **Step 4: Run all mobile checks and confirm they pass**

Run: `cd apps/mobile && pnpm vitest run && pnpm typecheck`
Expected: PASS (typecheck is green again)

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): measurement sessions replace measuredAt grouping"
```

---

### Task 6: Photo files on the phone

**Files:**
- Create: `apps/mobile/src/features/photos/photo-files.ts`, `photo-files-native.ts`
- Test: `apps/mobile/test/photo-files.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type PhotoFolder = 'own' | 'shared' | 'staging';
  /** Minimal file system used by photo code; native impl uses expo-file-system File/Directory/Paths. */
  export type PhotoFs = {
    exists(folder: PhotoFolder, id: string): boolean;
    uri(folder: PhotoFolder, id: string): string;
    write(folder: PhotoFolder, id: string, bytes: Uint8Array): void;
    read(folder: PhotoFolder, id: string): Uint8Array;
    /** Moves a file between folders (staging → own). */
    move(from: PhotoFolder, to: PhotoFolder, id: string): void;
    remove(folder: PhotoFolder, id: string): void;   // missing is fine
    list(folder: PhotoFolder): string[];             // ids (file names without .jpg)
    removeAll(): void;                               // all three folders for this account
  };
  export function sweepPhotoFiles(fs: PhotoFs, liveOwnIds: ReadonlySet<string>, liveSharedIds: ReadonlySet<string>): void;
  export function createNativePhotoFs(accountKey: string): PhotoFs;   // photo-files-native.ts
  ```
- Native folders:
  - `own`: `Paths.document/photos/<accountKey>/`
  - `shared`: `Paths.cache/photos/<accountKey>/`
  - `staging`: `Paths.cache/photo-staging/<accountKey>/`
  - Files are named `<id>.jpg`. Folders are created lazily. Only the sync, non-async File API is used, so that `move` followed by a DB transaction runs in one JS tick (sweep cannot interleave).
- `sweepPhotoFiles` deletes `own` files not in `liveOwnIds`, and `shared` files not in `liveSharedIds`. It **never** touches `staging`.

- [x] **Step 1: Write the failing tests** (using an in-memory `PhotoFs` fake defined in `test/helpers/photo-fs.ts`, which later tasks reuse)

- `sweep deletes own files without a live row and keeps the rest`
- `sweep deletes cached files of photos no longer visible`
- `sweep ignores the staging folder` (Review Focus 3)

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/photo-files.test.ts`
Expected: FAIL

- [x] **Step 3: Implement `sweepPhotoFiles`, the fake and `createNativePhotoFs`**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): photo file storage and sweep"
```

---

### Task 7: API client photo calls

**Files:**
- Modify: `apps/mobile/src/api/client.ts`
- Test: `apps/mobile/test/api-client.test.ts`

**Interfaces:**
- Produces on `ApiClient`:
  - `uploadPhoto(id: string, bytes: Uint8Array): Promise<void>`: `PUT /api/photos/:id` with `content-type: image/jpeg`. Errors go through the existing `raise`, so `ApiError` carries `status` and `code`.
  - `downloadPhoto(id: string): Promise<Uint8Array | null>`: `GET`. Returns `null` on 404 `PHOTO_NOT_FOUND`, and the body bytes via `arrayBuffer()` on 200.
- Both reuse the token refresh / 401 retry path of `send` and the 20 s timeout. Add a binary variant of `send` rather than duplicating the auth logic. Network failure → `OfflineError`.
- Production wiring: if React Native's global `fetch` can't send a `Uint8Array` body or read `arrayBuffer()`, pass `fetch` from `expo/fetch` as `fetchFn` where the client is created (`src/auth/session.ts`). Check this on the device in Task 18.

- [x] **Step 1: Write the failing tests** (the fake `fetchFn` pattern already in `api-client.test.ts`)

- `uploadPhoto sends PUT with jpeg content-type and the bytes`
- `uploadPhoto maps 415 to ApiError code UNSUPPORTED_MEDIA`
- `downloadPhoto returns bytes on 200 and null on 404`
- `photo calls retry once after a token refresh on 401`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/api-client.test.ts`
Expected: FAIL

- [x] **Step 3: Implement both calls**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -am "feat(mobile): photo upload and download in the API client"
```

---

### Task 8: Photo step in the sync engine

**Files:**
- Create: `apps/mobile/src/sync/photo-sync.ts`
- Modify: `apps/mobile/src/sync/engine.ts`, `apps/mobile/src/auth/session.ts` (wiring)
- Test: `apps/mobile/test/photo-sync.test.ts`, `apps/mobile/test/sync-engine.test.ts`

**Interfaces:**
- Consumes: `PhotoFs` (Task 6), `ApiClient.uploadPhoto/downloadPhoto` (Task 7), the `photos` table (Task 4).
- Produces:
  - `createPhotoSync(deps: { db: AppDb; api: ApiClient; me: string; fs: PhotoFs }): { run(): Promise<void> }`
  - `SyncEngineDeps.photos?: { run(): Promise<void> }`, called after `pullAll()` (and after the re-push on restore), before `lastSyncedAt` is written. Errors propagate like push and pull errors.
- `run()` order (spec §5.3):
  1. **Upload:** my live photos with `fileState='pending'`, `dirty=0`, `syncError IS NULL`, and `fs.exists('own', id)`. On success → `synced`. `ApiError` 404 → leave as is. 413/415 → `syncError = code`. Any other error is rethrown.
  2. **Download:** my live photos with `fileState='remote'`, one at a time. Bytes → `fs.write('own', id, …)`, then `synced`. `null` or any error → skip, and stop the remaining downloads if it was an `OfflineError`.
  3. **Sweep:** `sweepPhotoFiles(fs, liveOwnIds, liveSharedIds)`, where both sets come from the live `photos` rows split by owner.
- The engine's `refresh` picks up the new `pendingCount(db, me)`.

- [x] **Step 1: Write the failing tests**

`photo-sync.test.ts` (in-memory DB plus the fake fs plus a fake api):
- `uploads pending photos whose record is pushed, then marks synced`
- `does not upload while the record is dirty or quarantined`
- `404 leaves the photo pending for the next run`
- `413 or 415 quarantines the photo` (Review Focus 5) → `syncError` set; `rejectedCount` +1; no upload attempt on a second `run()`
- `downloads my remote photos into the own folder and marks synced`
- `a failed download leaves the photo remote`
- `sweep deletes cached files of photos no longer visible` (Review Focus 2) → shared file present, `purgeInvisible` drops the row, `run()` deletes the file
- `deleted own photo row → file swept`

`sync-engine.test.ts`:
- `runs the photo step after pull`
- `photo step offline error yields offline outcome`
- `instance change re-queues synced photos and uploads them again` (with `photos` wired)

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/photo-sync.test.ts test/sync-engine.test.ts`
Expected: FAIL

- [x] **Step 3: Implement `createPhotoSync` and the engine hook, and wire them in `session.ts` with `createNativePhotoFs(key)`**

Also in `session.ts`: when an account is activated (cold start or sign-in), delete everything in `staging`, because no form is open yet. This clears leftovers from a crash while a form was open.

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): photo upload, download and sweep in the sync run"
```

---

### Task 9: Sign-out purges photo folders

**Files:**
- Modify: `apps/mobile/src/privacy/purge.ts`, `apps/mobile/src/privacy/device-traces.ts`, `apps/mobile/src/auth/sign-out.ts` (if the account key isn't already passed)
- Test: `apps/mobile/test/purge-traces.test.ts`

**Interfaces:**
- Produces: `PurgeDeps.removePhotoFolders: () => void`. The native implementation deletes `Paths.document/photos/`, `Paths.cache/photos/` and `Paths.cache/photo-staging/` entirely. Removing every account's folder is correct, because the purge runs at sign-out and when the app starts signed out, and only one account is ever signed in.
- `purgeDeviceTraces` runs it as one more independent `step`, before the database is deleted (keep the existing order in `performSignOut`).

- [x] **Step 1: Write the failing tests**

- `purge removes photo folders even when an earlier step fails`
- `purge still rethrows the first failure after removing photos`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/purge-traces.test.ts`
Expected: FAIL

- [x] **Step 3: Implement the new step**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -am "feat(mobile): sign-out purges photo files"
```

---

### Task 10: Capture pipeline and permissions

**Files:**
- Modify: `apps/mobile/package.json` (`npx expo install expo-image-picker expo-image-manipulator`), `apps/mobile/app.config.ts`
- Create: `apps/mobile/src/features/photos/capture.ts`, `capture-native.ts`
- Test: `apps/mobile/test/capture.test.ts`, `apps/mobile/test/app-config.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const MAX_SIDE = 2000;
  export const JPEG_QUALITY = 0.85;
  export function fitWithin(w: number, h: number, max = MAX_SIDE): { width: number; height: number };
  export type PickedImage = { uri: string; width: number; height: number };
  export type CaptureDeps = {
    pick(source: 'camera' | 'gallery'): Promise<PickedImage[]>;           // [] when cancelled
    encode(uri: string, size: { width: number; height: number }): Promise<{ uri: string; width: number; height: number }>;
    readBytes(uri: string): Uint8Array;
    deleteTemp(uri: string): void;
  };
  /** Picks, re-encodes, writes each image to staging under a new UUIDv7 id; returns NewPhoto (pose null). */
  export function capturePhotos(deps: CaptureDeps, fs: PhotoFs, source: 'camera' | 'gallery'): Promise<NewPhoto[]>;
  ```
- `capture-native.ts`:
  - **Camera:** `launchCameraAsync({ exif: false, allowsEditing: false, quality: 1 })`.
  - **Gallery:** `launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, exif: false })`.
  - **Encode:** `ImageManipulator.manipulate(uri).resize(size).renderAsync()`, then `saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY })`.
  - Temp files are deleted in a `finally`, even on failure.
- `app.config.ts`:
  - Plugin `['expo-image-picker', { microphonePermission: false, photosPermission: false }]`. (Owner decision 2026-12-07: `CAMERA` is declared in `permissions` and allowed in `audit-apk.sh`, because `launchCameraAsync` refuses to open without it.)
  - `blockedPermissions` gains `android.permission.RECORD_AUDIO`, `android.permission.READ_MEDIA_IMAGES`, `android.permission.READ_MEDIA_VIDEO` and `android.permission.READ_MEDIA_VISUAL_USER_SELECTED`.

- [x] **Step 1: Write the failing tests**

```ts
it('fitWithin keeps ratio, never upscales, never returns 0', () => {
  expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
  expect(fitWithin(3000, 4000)).toEqual({ width: 1500, height: 2000 });
  expect(fitWithin(9000, 1000)).toEqual({ width: 2000, height: 222 });
  expect(fitWithin(1, 1)).toEqual({ width: 1, height: 1 });
  expect(fitWithin(100000, 1)).toEqual({ width: 2000, height: 1 });
});
```
- `capturePhotos writes each encoded image to staging and deletes temp files`
- `capturePhotos returns [] when the picker is cancelled`
- `capturePhotos deletes temp files when encoding fails, and rethrows`
- `app-config`: `blocks microphone and media permissions, not the camera` and `registers expo-image-picker with microphone and photos permissions disabled`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/capture.test.ts test/app-config.test.ts`
Expected: FAIL

- [x] **Step 3: Install the modules and implement**

Then run `node scripts/check-privacy.mjs` from the repo root and expect it to pass.

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile pnpm-lock.yaml && git commit -m "feat(mobile): photo capture and re-encode; camera permission, no media permissions"
```

---

### Task 11: Blur setting

**Files:**
- Create: `apps/mobile/src/features/photos/blur-setting.ts`, `apps/mobile/app/you/photos.tsx`, `apps/mobile/src/features/you/PhotosSettingsScreen.tsx`
- Modify: `apps/mobile/src/features/you/YouScreen.tsx` (row `photos`, icon `image-outline`), `pl.json`
- Test: `apps/mobile/test/blur-setting.test.ts`, `apps/mobile/src/features/you/PhotosSettingsScreen.rntest.tsx`

**Interfaces:**
- Produces:
  - `BLUR_KEY = 'ow.photoBlur'`
  - `loadBlur(storage: KeyValueStorage): Promise<boolean>`: anything other than `'0'` means true
  - `saveBlur(storage, on: boolean): Promise<void>`
  - `useBlurSetting(): [boolean, (on: boolean) => void]`: module-level state, loaded once from `secureStorage`, shared by every subscriber
- Stored in `secureStorage`, which is per phone and outside the account DB. Sign-out doesn't delete it (the purge only removes token keys; check this).
- Strings: `you.list.photos` "Zdjęcia", `photos.settings.blur` "Rozmywaj zdjęcia", `photos.settings.blurHint` "Zdjęcia są rozmyte, dopóki ich nie dotkniesz. Dotyczy też zdjęć udostępnionych Ci przez innych."

- [x] **Step 1: Write the failing tests**

- `blur defaults to on; '0' turns it off; anything unreadable is on`
- rntest: `toggling the switch saves the setting` (mock `secureStorage`)

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/blur-setting.test.ts && pnpm jest PhotosSettingsScreen`
Expected: FAIL

- [x] **Step 3: Implement the setting, the screen and the You row**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same commands as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): per-phone photo blur setting"
```

---

### Task 12: Thumbnails, on-demand download and the viewer

**Files:**
- Create: `apps/mobile/src/features/photos/ensure-file.ts`, `PhotoThumb.tsx`, `PhotoViewer.tsx`, `apps/mobile/app/photo/[id].tsx`
- Modify: `pl.json`; the session wiring, to expose `PhotoFs` and `ApiClient` through the existing session context
- Test: `apps/mobile/test/ensure-file.test.ts`, `apps/mobile/src/features/photos/PhotoThumb.rntest.tsx`

**Interfaces:**
- Produces:
  - `type PhotoFileStatus = { state: 'ready'; uri: string } | { state: 'loading' } | { state: 'offline' } | { state: 'unavailable' }`
  - `ensurePhotoFile(deps: { db; api; me; fs }, photo: { id; ownerId; fileState? }): Promise<PhotoFileStatus>`:
    - **Own photo:** uses the `own` folder. Downloads if the state is `remote`, and sets `synced` on success.
    - **Other owner's photo:** uses the `shared` folder.
    - Concurrent calls for one id share a single in-flight promise (a module `Map`).
    - Results: 404/`null` → `unavailable`; `OfflineError` → `offline`.
  - `usePhotoFile(photo): PhotoFileStatus`: a hook that calls `ensurePhotoFile` on mount
  - `<PhotoThumb photo={{ id, ownerId, width, height, pose }} size={number} onPress? />`:
    - Uses the record's aspect ratio for the placeholder.
    - With blur on: `blurRadius={20}` plus an `eye-off-outline` icon. A first tap reveals the photo (local state, which resets when the screen unmounts). Once revealed, a tap calls `onPress`.
    - Placeholder text: `offline` → `photos.placeholder.offline` "Zdjęcie dostępne po połączeniu z serwerem"; `unavailable` → `photos.placeholder.unavailable` "Zdjęcie jeszcze niedostępne".
    - The accessibility label includes the pose label.
  - `PhotoViewer`: full screen, shows the pose, the date (`format.ts` helpers) and the person's name for shared photos. For my own photos, a Delete button with confirm calls `deletePhoto` (Task 13) and goes back.
- Strings: `photos.pose.front` "Przód", `photos.pose.side` "Bok", `photos.pose.back` "Tył", `photos.pose.none` "Brak", `photos.reveal` "Pokaż zdjęcie", `photos.viewer.delete` "Usuń zdjęcie", `photos.viewer.deleteConfirm` "Usunąć to zdjęcie?"

- [x] **Step 1: Write the failing tests**

- `ensure: own cached file is ready without a request`
- `ensure: other owner's photo downloads into shared folder once for concurrent calls` (two calls → `downloadPhoto` called once)
- `ensure: 404 → unavailable, offline → offline`
- `ensure: own remote photo downloads into own folder and becomes synced`
- rntest `PhotoThumb`: `blurred until tapped, then onPress on second tap` and `shows plain image when blur is off`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/ensure-file.test.ts && pnpm jest PhotoThumb`
Expected: FAIL

- [x] **Step 3: Implement**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same commands as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): photo thumbnails, on-demand download and viewer"
```

---

### Task 13: Standalone photo sheet and Today button

**Files:**
- Modify: `apps/mobile/src/features/photos/photo-repo.ts`, `src/features/today/TodayScreen.tsx`, `pl.json`
- Create: `apps/mobile/src/features/photos/PhotoPicker.tsx`, `PhotoSheet.tsx`, `apps/mobile/app/log/photo.tsx`
- Test: `apps/mobile/test/photo-repo.test.ts`, `apps/mobile/src/features/photos/PhotoSheet.rntest.tsx`

**Interfaces:**
- Consumes: `capturePhotos` (Task 10), `PhotoFs` (Task 6), `NewPhoto` (Task 5).
- Produces (`photo-repo.ts`):
  - `savePhotos(db, me, photos: NewPhoto[], takenAt, now): void`: standalone (`sessionId` null). Throws if `photos` is empty.
  - `getOwnPhotoGroup(db, me, photoId): { takenAt; photos } | null`: my live standalone photos with the same `takenAt` as that photo
  - `updatePhotoGroup(db, me, photoId, edit: { takenAt: number; poses: Record<string, PhotoPose | null>; removePhotoIds: string[]; addPhotos: NewPhoto[] }, now): { removedPhotoIds: string[] }`. Throws if no photo would remain.
  - `deletePhotoGroup(db, me, photoId, now): { removedPhotoIds: string[] }`
  - `deletePhoto(db, me, photoId, now): void`: a single photo, standalone or attached
  - `commitStagedPhotos(fs, ids: string[]): void`: `fs.move('staging','own',id)` for each id
  - `discardStagedPhotos(fs, ids): void`
- Save flow in the sheet: `commitStagedPhotos`, then `savePhotos` in the same synchronous block. If the DB write throws, move the files back to staging and show the error. After each delete, the caller runs `fs.remove('own', id)` for each removed id.
- `<PhotoPicker value: (NewPhoto & { uri })[] onChange />`:
  - Buttons "Aparat" (`photos.add.camera`) and "Galeria" (`photos.add.gallery`), plus the heading "Dodaj zdjęcie" (`photos.add.title`).
  - Each photo shows a thumbnail, a pose chip row (Przód/Bok/Tył/Brak, default Brak) and a remove button (`photos.remove` "Usuń").
- `PhotoSheet`:
  - Uses `LogSheetFrame` and the date/time field pattern from `WeightSheet`.
  - Save is disabled with no photos.
  - Cancel or back runs `discardStagedPhotos` for photos not yet saved.
  - Edit mode (route param `id`) loads the group.
- `TodayScreen`: a fifth quick-log button with label `today.quick.photo` "Zdjęcie" and icon `camera-outline`, linking to `/log/photo`.
- Strings: `photos.sheet.title` "Zdjęcia", `photos.sheet.editTitle` "Edytuj zdjęcia", `photos.sheet.saved` "Zapisano zdjęcia".

- [x] **Step 1: Write the failing tests**

`photo-repo.test.ts`:
- `savePhotos inserts pending standalone photos sharing takenAt`
- `group edit changes poses and time, adds and removes`
- `group edit removing every photo throws`
- `deletePhotoGroup soft-deletes all and returns ids`
- `commitStagedPhotos moves files from staging to own`
- `other people's photos are not editable or deletable`

rntest `PhotoSheet` (mock `capturePhotos` to return two photos):
- `save is disabled until a photo is added`
- `choosing Bok sets pose side and save calls savePhotos with one takenAt`
- `cancel discards staged files`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/photo-repo.test.ts && pnpm jest PhotoSheet`
Expected: FAIL

- [x] **Step 3: Implement**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same commands as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): standalone photo sheet and Today quick-log button"
```

---

### Task 14: Photos in the measurement form

**Files:**
- Modify: `apps/mobile/src/features/log/MeasurementsSheet.tsx`, `pl.json`
- Test: `apps/mobile/src/features/log/MeasurementsSheet.rntest.tsx` (new)

**Interfaces:**
- Consumes: `PhotoPicker`, `commitStagedPhotos` and `discardStagedPhotos` (Task 13); `saveMeasurementSession` and `updateMeasurementSession` (Task 5).
- Behaviour:
  - A "Zdjęcia" section (`measurements.photos.title`) uses `PhotoPicker`.
  - New photos stay in staging until save. On save, `commitStagedPhotos`, then the session call, in one synchronous block, then `fs.remove('own', id)` for each `removedPhotoIds`. Cancel discards staged photos.
  - In edit mode, existing photos come from `getOwnSession`. Removing one adds it to `removePhotoIds`; it is deleted only on save.

- [x] **Step 1: Write the failing tests**

- `new session saves values and attached photos together`
- `editing removes a photo only on save`
- `cancel discards staged photos and writes nothing`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm jest MeasurementsSheet`
Expected: FAIL

- [x] **Step 3: Implement**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): attach photos to measurement sessions"
```

---

### Task 15: Timeline photos, filter, edit and delete

**Files:**
- Modify: `apps/mobile/src/features/timeline/items.ts`, `use-timeline.ts`, `TimelineScreen.tsx`, `delete-item.ts`, `pl.json`
- Test: `apps/mobile/test/timeline-items.test.ts`, `apps/mobile/test/timeline-delete.test.ts`

**Interfaces:**
- Consumes: the `photos` and `measurementSessions` tables; `PhotoThumb` (Task 12); `deletePhotoGroup` (Task 13); `deleteMeasurementSession` and `countSessionPhotos` (Task 5).
- Produces:
  - `TimelineItem.kind` gains `'photo'`
  - `ItemRows` gains `sessions: (Row & { measuredAt: number })[]` and `photos: (Row & { takenAt; pose; sessionId; width; height })[]`. `measurements` rows carry `sessionId` (no `measuredAt`).
  - Measurement item: `summary.photos: PhotoSummary[]` for the session's live photos, sorted by pose (front, side, back, none), then id. `type PhotoSummary = { id; ownerId; pose; width; height }`.
  - Photo item:
    - Standalone photos, plus fallback photos whose `sessionId` session produces no item.
    - Grouped by `ownerId` and `takenAt`: `key: 'photo:<ownerId>:<takenAt>'`, `entity: 'photos'`, `id` = the first photo's id, `summary.photos: PhotoSummary[]`.
  - `buildTimeline(rows, filter)`: a `photo` item shows iff the filter has `'photo'`; a measurement item shows iff the filter has `'measurement'`. Measurement items keep their photos whatever the filter.
  - `KINDS` in `TimelineScreen` gains `'photo'` (last). Filter label `timeline.filter.photo` "Zdjęcia"; icon `camera-outline`.
  - Long-press on my own photo item offers Edit (`/log/photo?id=`) and Delete (`deletePhotoGroup`, then remove the files). Tapping a thumbnail opens `/photo/<id>`.
  - Measurement delete confirm: when `countSessionPhotos > 0`, append `timeline.delete.withPhotos` with i18next plural keys `_one` / `_few` / `_many` ("Usuniesz też {{count}} zdjęcie." / "… zdjęcia." / "… zdjęć.").
- `use-timeline.ts` queries sessions and photos with the same visibility rules as the other entities. Today's latest-entries view, if it uses `buildItems`, gets photos automatically. Check, and pass the new rows.

- [x] **Step 1: Write the failing tests**

`timeline-items.test.ts`:
- `standalone photos with same owner and takenAt form one item`
- `attached photos appear in their session card, sorted by pose`
- `photo whose session is not visible falls back to a standalone item at takenAt`
- `deleted photos are skipped`
- `filter: photo off hides standalone photo items but keeps photos in measurement cards`
- `filter: only photo on hides measurement cards`

`timeline-delete.test.ts`:
- `deleting a photo item deletes the whole group and returns ids`

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/timeline-items.test.ts test/timeline-delete.test.ts`
Expected: FAIL

- [x] **Step 3: Implement**

`deleteOwnItem` returns `{ removedPhotoIds: string[] }` (empty for other kinds). `TimelineScreen` removes the files after it returns.

- [x] **Step 4: Run the tests and confirm they pass**

Run: `cd apps/mobile && pnpm vitest run && pnpm typecheck`
Expected: PASS

- [x] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): photos on the Timeline with filter, edit and delete"
```

---

### Task 16: Sharing category

**Files:**
- Modify: `apps/mobile/src/features/sharing/CategoryChecks.tsx`, `pl.json`
- Test: `apps/mobile/test/sharing-flow.test.ts`

**Interfaces:**
- `CategoryChecks` lists all five `CATEGORIES`. The label key is `sharing.category.photos` "Zdjęcia", with the hint `sharing.category.photosHint` "Także zdjęcia dołączone do pomiarów". Follow the existing key pattern in `CategoryChecks`.
- `AddShareDialog` keeps its default `['weight']`.

- [x] **Step 1: Write the failing tests**

- `new share defaults to weight only; photos is not preselected`
- `every category has a Polish label` (iterate `CATEGORIES` against `pl.json`)

- [x] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/sharing-flow.test.ts test/i18n.test.ts`
Expected: FAIL on the missing label

- [x] **Step 3: Implement**

- [x] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [x] **Step 5: Commit**

```bash
git commit -am "feat(mobile): photos sharing category"
```

---

### Task 17: Export with sessions and images

**Files:**
- Modify: `apps/mobile/src/export/build.ts`, `apps/mobile/src/export/share.ts`, `apps/mobile/src/features/you/ExportScreen.tsx`, `pl.json`
- Test: `apps/mobile/test/export.test.ts`

**Interfaces:**
- Produces:
  - `ExportDocument.schemaVersion: 2`. The new arrays `measurementSessions` and `photos` hold metadata only, with ISO timestamps as for the other entities. Measurement entries export `sessionId`.
  - `CSV_COLUMNS.measurement_sessions = ['id','measuredAt','createdAt','updatedAt']`
  - `CSV_COLUMNS.photos = ['id','takenAt','pose','sessionId','width','height','file','createdAt','updatedAt']`, where `file` is `photos/<id>.jpg`, or empty when the image is missing
  - `writeExportZip(doc: ExportDocument, images: { id: string; read: () => Uint8Array }[], sink: (chunk: Uint8Array, final: boolean) => void): void`:
    - Streams with fflate `Zip`.
    - `export.json` and the CSVs go through `ZipDeflate`. Images use `ZipPassThrough` (stored), written as `photos/<id>.jpg`, one at a time.
    - `buildExportZip` is removed.
  - `missingOwnPhotoCount(db, me): number`: my live photos whose own file is absent
  - `shareExport(db, me, kind, deps: { fs: PhotoFs; ensureOwn: () => Promise<void> })`:
    - **ZIP:** runs `ensureOwn` first (the download half of the photo step, best-effort), then writes through `File.open()` with `writeBytes` per chunk.
    - **JSON:** carries metadata only, with no images.
- `ExportScreen`: before a ZIP export, if `missingOwnPhotoCount > 0` after `ensureOwn`, show a dialog `export.photosMissing` (plural: "{{count}} zdjęcie nie jest jeszcze na tym telefonie" / "zdjęcia nie są…" / "zdjęć nie ma…") with the actions `export.withoutMissing` "Eksportuj bez nich" and Cancel.

- [ ] **Step 1: Write the failing tests**

- `json export has schemaVersion 2, measurementSessions and photos metadata`
- `zip contains measurement_sessions.csv, photos.csv and each image under photos/` → collect the chunks, `unzipSync`, compare the image bytes
- `images are stored uncompressed` (the central directory method for `photos/*.jpg` is 0; read it via fflate `unzip` filter info, or check that the compressed size equals the original)
- `missing image: photos.csv file column empty and no zip entry`
- `only my own photos are exported`

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd apps/mobile && pnpm vitest run test/export.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run the tests and confirm they pass**

Run: the same command as Step 2
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/mobile && git commit -m "feat(mobile): export measurement sessions and photo images"
```

---

### Task 18: Docs, full verification and device check

**Files:**
- Modify:
  - `docs/superpowers/specs/2026-12-06-weight-record-design.md`: §5 entities and category, the photos note replaced by a pointer to the photos spec; §8 categories; §12a export; §13 endpoints
  - `README.md`: backups copy `/data/photos`; files are only renamed into place, so copying them while the server runs is safe; phones re-upload after a restore; the `PHOTO_MAX_BYTES` env var
  - `apps/server/scripts/backup.cjs`: only if it copies data files. If it backs up the DB alone, document the photo copy in the README instead.
  - `PRODUCT.md`: move progress photos out of "Not in the MVP"
  - `docs/brainstorm.md`: any decisions made during implementation (e.g. the `expo/fetch` choice, the outcome of the camera permission check)

- [ ] **Step 1: Update the docs above and commit**

```bash
git commit -am "docs: progress photos in spec, README and product notes"
```

- [ ] **Step 2: Run the full checks**

Run: `pnpm lint && pnpm typecheck && pnpm test && node scripts/check-privacy.mjs`
Expected: all PASS

- [ ] **Step 3: Build the release APK and audit it**

Run: `cd apps/mobile && pnpm build:apk && ./scripts/audit-apk.sh android/app/build/outputs/apk/release/app-release.apk` (use whatever argument form the script expects)
Expected: the audit passes (allow-list as changed in Task 10: `CAMERA` added), and `aapt dump permissions` shows `CAMERA` but no `READ_MEDIA_*` or `RECORD_AUDIO`. **If the build needs any other new permission, stop and ask the owner.**

- [ ] **Step 4: Manual device check** (dev server from `docker-compose.dev.yml`, two accounts)

Record each result in `docs/brainstorm.md`:
1. Camera: a photo taken in portrait shows upright on the Timeline and in the viewer. Gallery: picking several photos works.
2. `exiftool` on the server file `/data/photos/<owner>/<id>.jpg`: no GPS, no camera make or model, no orientation tag. Longest side ≤ 2000.
3. The photo isn't in the phone's gallery, and `adb shell ls /sdcard/Pictures /sdcard/DCIM` shows nothing new.
4. Blur on: thumbnails are blurred and a tap reveals them. Blur off: plain.
5. Sharing: B sees A's photo only after A adds the Zdjęcia category. After a revoke, B's cache folder is empty (`adb shell run-as <pkg> ls cache/photos/<key>`).
6. Delete on A: the server file disappears after sync. Sign-out: both photo folders are gone.
7. ZIP export opens on a computer with images in `photos/`.

- [ ] **Step 5: Final commit and hand-off**

Commit any fixes. **Don't push to `main`.** Ask the owner whether to push `feat/photos` and open a PR.
