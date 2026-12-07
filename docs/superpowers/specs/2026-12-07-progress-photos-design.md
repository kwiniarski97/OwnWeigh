# Progress Photos: Design

_Date: 2026-12-07. Status: draft for approval. Requirements: `docs/brainstorm.md`, section "Progress photos (2026-12-07)". This doc extends `2026-12-06-weight-record-design.md` (the main spec); where they differ, this doc wins for photos and measurement sessions, and the main spec is updated to match during implementation._

Items marked **(builder's call)** are left to whoever implements. Everything else was agreed with the owner.

---

## 1. Scope

**In:**
- Progress photos from the camera or the gallery, each with an optional pose: front (Przód), side (Bok), back (Tył) or none.
- Photos on the Timeline as their own entries, with a "Zdjęcia" filter chip.
- Photos attached to a measurement session: added and removed in the measurement form, shown inside that session's Timeline card.
- A new `measurement_sessions` record (§3), replacing "measurements grouped by identical `measuredAt`".
- A `photos` sharing category: unchecked by default, never granted to existing shares automatically. Attached photos are `photos` too.
- A per-phone setting in You: photos blurred until tapped (default) or shown plainly. It applies to shared people's photos too.
- Privacy: EXIF is stripped and the image re-encoded to JPEG (longest side about 2000 px) on the phone. Files live only in app-private storage. The server rejects anything that isn't a JPEG, and anything over 10 MB.
- Lifecycle: deleting a photo deletes the server file, deleting the account deletes all files, and a revoke or sign-out purges recipients' cached copies. The export ZIP includes the images.

**Out (this round):** comparison screen, photos on Charts, cropping or editing, thumbnails generated as separate files, background sync while the app is closed.

**No data exists anywhere yet** (the app isn't live), so schemas change freely with no data conversion. Ordinary new migrations are still generated on both sides.

## 2. Approach

| Option | Outcome |
|---|---|
| **Photo metadata syncs as a normal record; image bytes go through separate authenticated endpoints into `/data/photos`.** Own photos are kept on the phone and upload from a queue; shared people's photos download on demand into a purgeable cache. | **Chosen** (owner's starting point). |
| Image inside the sync record (base64) | Rejected: one photo is about 0.5–1.5 MB against a 2 MB body limit and 500-record batches; it would bloat both databases. |
| Images as BLOBs in the server's SQLite | Rejected: bloats the database file. The README backup section covers `/data/photos` instead. |
| Re-encoding on the server | Rejected: it needs a native image library; the phone already does it. The server only checks the JPEG markers and the size. |

**Measurement link:** a real `measurement_sessions` entity (owner's choice), chosen over storing the group's time on the photo, or pointing at one measurement entry. A session is easier to extend later.

**Capture and processing:** `expo-image-picker` (the system camera app or the Android photo picker) and `expo-image-manipulator` (resize, re-encode to JPEG). Both are first-party Expo modules that run on the phone only, with no network and no service. Rejected: `react-native-vision-camera` (third-party, needs the camera permission) and a custom Kotlin module (maintenance burden).

## 3. Data model

### 3.1 `measurement_sessions` (new, category `measurements`)

| Field | Notes |
|---|---|
| `measuredAt` | epoch ms; the single source of truth for the session's time |

### 3.2 `measurement_entries` (changed)

| Field | Notes |
|---|---|
| `sessionId` | uuid of the session (new) |
| `typeId`, `valueCm` | unchanged |
| ~~`measuredAt`~~ | removed: the time comes from the session |

- **Saving the measurement form** creates one session plus one entry per filled value, plus the attached photos, in one transaction.
- **Editing the time** updates only the session, plus the `takenAt` of its attached photos (§3.3).
- **Clearing every value** while editing is not allowed: saving needs at least one value, as today. Deleting the whole session goes through Delete.
- **Deleting a session** soft-deletes the session, all its entries and **all its attached photos** (owner's decision). The confirmation dialog says how many photos go with it, e.g. "Usuniesz też 2 zdjęcia."
- Timeline, Today, Charts and Export read the time through the session. An entry whose session isn't present locally (e.g. sync in progress) is skipped by those views.
- The server doesn't check references between records (same as `checkinId` today).

### 3.3 `photos` (new, category `photos`)

| Field | Notes |
|---|---|
| `takenAt` | epoch ms. Standalone photo: the time the user chose. Attached photo: always equal to the session's `measuredAt`; the owner's device updates it in the same transaction when the session time changes, so the fallback display (§6.3) shows the right time. |
| `pose` | `front` \| `side` \| `back` \| null |
| `sessionId` | uuid \| null: the measurement session it is attached to |
| `width`, `height` | integers, pixels after re-encoding, 1–4000. Lets the UI lay out a placeholder before the file is there. |

- The usual base columns apply (`id` UUIDv7, `ownerId`, timestamps, `deletedAt`), plus the existing rule that a tombstone carries no health fields.
- `CATEGORIES` gains `photos` and `ENTITIES` gains `measurement_sessions` and `photos`.
- The phone's local `photos` table has one local-only column, `file_state`, which never syncs:
  - `pending`: the file is on this phone and not yet uploaded.
  - `synced`: the file is on this phone and on the server.
  - `remote`: the record arrived from another of my devices and the file isn't downloaded yet.
  - Other people's photos don't use it (§5.4).

## 4. Server

### 4.1 Storage

- Files are stored at `DATA_DIR/photos/<ownerId>/<photoId>.jpg`, and the directory is created on startup.
- Writes go to a temporary file in the same directory and are then renamed into place, so a reader never sees a half-written file.
- Config: `PHOTO_MAX_BYTES` (default 10 MiB).

### 4.2 Endpoints

| Endpoint | Rules |
|---|---|
| `PUT /api/photos/:id` | Body: raw `image/jpeg`, at most `PHOTO_MAX_BYTES`, else 413 `PAYLOAD_TOO_LARGE`. The caller must own a **live** `photos` record with that id, else 404 `PHOTO_NOT_FOUND`. The body must start with `FF D8 FF` and end with `FF D9`, else 415 `UNSUPPORTED_MEDIA`. Idempotent: a repeat upload replaces the file. 204 on success. |
| `GET /api/photos/:id` | Allowed for the owner, or for a recipient of an active share whose categories include `photos`; the record must be live. Answers `image/jpeg` with `Cache-Control: private, no-store`. If the caller may not see the photo, or the file isn't uploaded yet, the answer is the same 404 `PHOTO_NOT_FOUND`, which reveals nothing. |

- A raw-body parser is mounted on `PUT /api/photos/*` only, so the JSON body limit elsewhere is unchanged.
- New error codes: `PHOTO_NOT_FOUND` and `UNSUPPORTED_MEDIA`.
- Logs never contain image bytes.

### 4.3 Deletes

- **Photo tombstone accepted by push:** after the transaction commits, the file is deleted. A missing file is fine.
- **Account deletion:** after the database transaction, `photos/<ownerId>/` is removed recursively.
- **Startup sweep:** removes files whose owner directory doesn't belong to a user, or whose record is missing or a tombstone. It catches leftovers from a crash or a race (e.g. an upload arriving just after the tombstone).

### 4.4 Sharing

- `photos` is a share category like the others. Pull already delivers records by category, including the "newly granted → send everything" rule.
- New shares default to `weight` only, as today.
- No migration grants `photos` to existing shares (there are none, and none will be).

## 5. Phone

### 5.1 Capture

1. Choose the source: camera (`launchCameraAsync`) or gallery (`launchImageLibraryAsync`, the Android Photo Picker, so no storage permission is needed). The camera runs with `exif: false`; the gallery asks for EXIF only to read `DateTimeOriginal` (earliest of a multi-pick), which preselects the date and time of a *new* photo group until the user edits either field. Nothing but that timestamp is kept. Neither source allows in-picker editing.
2. Process the image with `expo-image-manipulator`: resize so the longest side is at most 2000 px (never upscale), then save as JPEG at quality about 0.85 **(builder's call)**. The re-encode drops all EXIF, GPS included.
3. **Verify on a device** that the EXIF rotation is applied to the pixels before the metadata is lost, so portrait photos aren't saved sideways. If the manipulator doesn't do it, rotate explicitly using the orientation the picker reports.
4. Write the result to the photo's private file (§5.2) and delete the picker's and manipulator's temporary files right away.

**Permissions:** the app must not gain the `READ_MEDIA_*` or storage permissions.
- **Changed 2026-12-07 (owner decision):** `expo-image-picker`'s `launchCameraAsync` refuses to open the system camera unless `CAMERA` is granted, so the app declares `CAMERA` and asks for it the first time the user picks the camera. The app never uses the camera itself; the photo is still taken by the system camera app. `android.permission.CAMERA` is in the audit allow-list.
- **Changed 2026-12-07 (owner decision):** the app needs Android 10 (minSdk 29). Below that, `expo-image-picker`'s camera also needs `WRITE_EXTERNAL_STORAGE`, which stays blocked.
- Configure the picker plugin with no microphone or media-library permissions, and list `RECORD_AUDIO` and `READ_MEDIA_*` in `blockedPermissions`.
- The release APK audit must pass.

### 5.2 Files

| Whose | Where | Lifetime |
|---|---|---|
| Mine | `Paths.document/photos/<accountKey>/<id>.jpg` | Until the photo is deleted or I sign out. Covered by the existing no-backup rules (`allowBackup=false`, data-extraction rules exclude the `file` domain). Never written to the gallery or MediaStore. |
| Shared with me | `Paths.cache/photos/<accountKey>/<id>.jpg` | Downloaded on demand. Purged on revoke, on the owner's delete and on sign-out. The OS may also evict it, and it is downloaded again when viewed. |

### 5.3 The photo step of a sync run

The sync engine run becomes: push → pull → **photos** → done. The photos step:

1. **Uploads** my photos that are `pending`, whose record has been accepted by the server (`dirty = 0`, no `sync_error`) and whose file exists. Each success sets `synced`.
   - 404 means the record isn't live there; the photo is left pending and retried next run.
   - 413 or 415 sets `sync_error` on the row, which is quarantined like a rejected record.
2. **Downloads** my photos that are `remote` (taken on my other phone) into my own folder, then sets `synced`. Sequential and best-effort; a failure leaves them for the next run.
3. **Sweeps** both folders: a file with no live photo row is deleted. This one rule covers my deletes, incoming tombstones, a revoke or a narrowed share (`purgeInvisible` has already dropped those rows), and an owner deleting their account.

Other effects of the photo step:
- **Pending count** includes `pending` and `remote` photos, so the sync status chip and the sign-out warning ("niewysłane zmiany") cover them. A `remote` file isn't lost if I sign out, but this phone can't export it yet; it is counted the same way for simplicity **(builder's call to split it)**.
- **Server restore** (the instance id changes): `markAllOwnDirty` also sets my photos whose file is on this phone back to `pending`, so the files upload again.
- **Deleting a photo** soft-deletes the row (so the tombstone syncs) and deletes the local file immediately.
- **Sign-out** deletes `photos/<accountKey>` in both folders as part of the existing device-trace purge, before the database is deleted.

### 5.4 Viewing shared photos

- A shared person's photo is shown from the cache if it's there; otherwise it is downloaded when the thumbnail mounts.
- While it downloads, a placeholder with the record's aspect ratio is shown. With no connection, the placeholder says "Zdjęcie dostępne po połączeniu z serwerem".
- A 404 means not uploaded yet, or no longer shared. The placeholder says "Zdjęcie jeszcze niedostępne", and the next pull sorts out which.

### 5.5 Blur setting

- **You → Zdjęcia → "Rozmywaj zdjęcia"**, on by default.
- Stored per phone, outside the account database, so it survives sign-out and never syncs **(builder's call: secure storage or a small file)**.
- When on, every thumbnail and the viewer render with `blurRadius` and an eye icon. Tapping reveals that one photo until the screen is left. When off, photos show plainly.

## 6. UI

### 6.1 Entry points

- **Today:** a fifth quick-log button, "Zdjęcie", opens the photo sheet.
- **Measurement form:** a "Zdjęcia" section with "Dodaj zdjęcie", thumbnails of attached photos with their pose, and remove buttons.
  - Photos taken while filling the form are written only when the form is saved; cancelling deletes their files.
  - Editing a session can add and remove photos.

### 6.2 Photo sheet (standalone photos)

- Add one or more photos, each with a pose chip row: Przód / Bok / Tył / Brak (default Brak).
- Date and time default to now; all photos in one save share that `takenAt`.
- Save needs at least one photo.

### 6.3 Timeline and Today's latest entries

- New kind `photo`, with icon `camera-outline` and a filter chip "Zdjęcia".
- **Standalone photos** with the same owner and `takenAt` form one entry: a row of thumbnails with pose labels.
- **Attached photos** appear inside their session's measurement card, below the values.
- **Fallback:** a photo whose `sessionId` points to a session not visible here (e.g. a recipient who has `photos` but not `measurements`) is shown as a standalone photo entry at its `takenAt`.
- The filter applies to standalone photo entries only; measurement cards keep their photos when the "Zdjęcia" filter is off. With only "Zdjęcia" on, measurement cards are hidden **(builder's call if a better rule shows up in use)**.
- Long-press on my own photo entry offers Edit (pose, time) and Delete. Attached photos are edited through the measurement form.
- Tapping a thumbnail opens a full-screen viewer (`app/photo/[id].tsx`) showing the pose, date and person. The viewer has Delete for my own photos.

### 6.4 Sharing

`CategoryChecks` gains "Zdjęcia". The add-share dialog still preselects only `weight`.

### 6.5 Text

All new strings go in `pl.json`, including pose labels, filter, sheet, viewer, blur setting, placeholders, the confirmation text with Polish plurals, the export note and the new error codes.

## 7. Export

- **JSON** gains `measurementSessions` and `photos` (metadata). `schemaVersion` becomes 2.
- **ZIP** gains `measurement_sessions.csv`, `photos.csv`, and the images as `photos/<id>.jpg`. `photos.csv` lists each file name.
- The ZIP is **streamed to the file** (fflate's streaming `Zip`, images stored uncompressed), so memory stays flat with hundreds of photos.
- Before building, the export tries to download my `remote` photos. If some are still missing (offline), the export screen says "N zdjęć nie ma jeszcze na tym telefonie" and offers to export without them.
- Only my own data is exported, as today.

## 8. Tests (test-first)

- **Shared:**
  - Schemas for sessions and photos, including tombstones.
  - `CATEGORY_OF` for the new entities.
  - `isVisibleTo` with the `photos` category.
- **Server (e2e):**
  - Upload: owner only, live record only, 413 / 415, idempotent.
  - Download: owner, recipient with `photos`, recipient without `photos` (404), after revoke (404), after delete (404).
  - The tombstone deletes the file; account deletion deletes the folder; the startup sweep.
  - Logs carry no image bytes.
- **Phone (vitest, with injected file and API dependencies):**
  - The session repository: create, edit time moves attached photos, delete takes the photos with it.
  - Timeline items: session cards, standalone grouping, fallback, filter.
  - The photo step: upload rules, remote download, sweep, restore re-queue.
  - Pending count; sign-out purge of the photo folders.
  - Export: JSON and ZIP contents, plus missing files.
  - Charts and Today reading the time through the session.
- **Phone (jest RN tests):** the photo sheet and the blur toggle.
- **Release:**
  - `pnpm lint`, `pnpm typecheck` and `pnpm test` pass.
  - A release APK is built, and `apps/mobile/scripts/audit-apk.sh` passes with the allow-list unchanged.
  - A manual device check: camera and gallery, orientation, EXIF gone (checked with `exiftool` on the uploaded file), blur, and sharing between two accounts.

## 9. Docs to update during implementation

- **Main spec:**
  - §5: entities `measurement_sessions` and `photos`, the `photos` category, and the photos note replaced by a pointer here.
  - §8: the category list.
  - §12a: export contents.
  - §13: the photo endpoints.
- **README:** backups must copy `/data/photos` along with the database. Files are only ever renamed into place, so copying them while the server runs is safe. After a restore, phones re-upload the photos they still hold.
- **`PRODUCT.md`:** move progress photos out of "Not in the MVP".
