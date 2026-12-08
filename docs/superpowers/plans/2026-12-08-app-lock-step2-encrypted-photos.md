# App Lock, Step 2: Encrypted Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With the app lock on, every photo file on the phone (`own`, `shared`, `staging`) is AES-256-GCM encrypted with the data key from step 1; turning the lock on encrypts existing photos, turning it off decrypts them, and no decrypted copy survives a lock or a restart.

**Architecture:** An encrypting `PhotoFs` decorator (`createEncryptedPhotoFs`) wraps the native one, so every caller (capture, sync, export, viewer) is unchanged except for `uri()`. Display needs a file URI, so `uri()` of a sealed photo returns a decrypted *view file* in `cache/photo-view/`, which a single purge function deletes on lock, on cold start, on sign-out and when the lock is turned off. The lock controller exposes the photo key mode and runs enable/disable migrations with a persisted "migration in progress" flag so a crash is resumed on the next unlock.

**Tech Stack:** TypeScript, `react-native-quick-crypto` (native AES-GCM, already installed for scrypt), `@noble/ciphers` (reference implementation and tests), `expo-file-system` sync API, vitest + jest-expo rntests.

**Spec:** `docs/superpowers/specs/2026-12-08-app-lock-design.md` (step 2 section, anti-goals, "Left to the builder"). Step 1 plan: `docs/superpowers/plans/2026-12-08-app-lock-step1-lock-and-keys.md`.

## Global Constraints

- Encrypted: photo files in `own`, `shared` and `staging`. Not encrypted in this step: the database (step 3), photo metadata, the server's copies.
- One device-wide 256-bit data key (step 1). No new key, no PIN or key logged or sent anywhere.
- Turning the lock on encrypts existing photos; turning it off (PIN or biometrics) decrypts them. No data loss: the PIN wrap is deleted only after every photo is decrypted.
- Locking removes the key from memory **and** every decrypted temp file (photo view files and cached export files).
- Sign-out and delete-account purge everything without the PIN, locked or not.
- Photo ids stay UUIDv7; file names stay `<id>.jpg`. All photo `PhotoFs` calls stay synchronous.
- UI strings are Polish only, in `apps/mobile/src/i18n/pl.json`. All commands run from `apps/mobile`. Format with `npx prettier --write <files>`.
- Do not claim the database is encrypted anywhere in the UI. Photos may be claimed.

## Decisions this plan makes (spec is silent; check them)

- **File format:** `"OWP1"` (4 bytes) ‖ nonce (12) ‖ AES-256-GCM ciphertext+tag, with the photo id (UTF-8) as additional authenticated data, so a file renamed to another id fails to open. A JPEG starts `FF D8 FF`, so the magic never collides with plaintext. Whole-file GCM: photos are re-encoded to at most 2000 px, so they are a few MB.
- **Mixed folders are legal:** a read accepts plaintext or sealed files whatever the mode. This is what makes a crash mid-migration harmless.
- **Display = decrypted view files** in `cache/photo-view/<accountKey>/<folder>-<id>.jpg` (the spec allows short-lived temp files). In-memory display would need a data URI of the whole JPEG per thumbnail.
- **Cipher is native** (`quick-crypto`); noble's pure-JS AES-GCM is the reference only. The pure-JS scrypt took 30 s where the native one took 171 ms, so the same is assumed for AES and checked in Task 2.
- **Disable order:** verify PIN → decrypt all photos → only then delete the wrap. `vault.disable` (verify and delete in one) is no longer used by the controller.
- **Exported ZIP/JSON files in the cache count as decrypted temp files** and are deleted on lock too.
- Known limit, not fixed: the picker's and camera's own originals in the cache exist in plaintext until `capturePhotos` deletes them (milliseconds to seconds); a crash in that window leaves one. Mention it in the README security note.

## Review Focus

- Crash or kill mid-migration (half the photos sealed): every photo still displays, and the next unlock finishes the job (Task 5).
- Lock while a view file is on screen: after unlock the thumbnail shows again, not a broken image (Task 6).
- Lock while a sync upload or download is running: the photo is not marked rejected, no plaintext is written, the next run retries (Task 6).
- Wrong key or tampered/truncated file: read fails with an error and never returns garbage; the viewer shows "not available" (Task 1, Task 3).
- Disable fails halfway (disk full): the lock stays on, the wrap is kept, the user sees an error and can retry (Task 5).

---

### Task 1: Photo file format (pure)

**Files:**
- Create: `src/features/photos/photo-cipher.ts`
- Test: `test/photo-cipher.test.ts`

**Interfaces:**
- Produces:
  - `type Aes = { seal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Uint8Array; open(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array }` (`seal` returns ciphertext‖tag; `open` throws on a bad tag).
  - `const nobleAes: Aes`
  - `isSealed(bytes: Uint8Array): boolean`
  - `sealPhoto(aes: Aes, key: Uint8Array, id: string, plain: Uint8Array, randomBytes: RandomBytes): Uint8Array`
  - `openPhoto(aes: Aes, key: Uint8Array, id: string, data: Uint8Array): Uint8Array` throws `PhotoCryptoError` (exported class, `name = 'PhotoCryptoError'`) for a wrong key, wrong id, tampering or truncation.
  - `RandomBytes` is imported from `src/lock/crypto.ts`.

- [ ] **Step 1: Write the failing tests** in `test/photo-cipher.test.ts`: `round trip returns the original bytes`; `sealed output starts with OWP1 and isSealed is true, a JPEG header (FF D8 FF E0) is not sealed`; `a different key throws PhotoCryptoError`; `a different id throws PhotoCryptoError` (binding); `one flipped byte anywhere throws`; `input shorter than magic+nonce+tag throws`; `two seals of the same photo differ` (fresh nonce, using a counting `randomBytes`).
- [ ] **Step 2:** `npx vitest run test/photo-cipher.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `photo-cipher.ts` with the layout from "Decisions". `nobleAes` uses `gcm` from `@noble/ciphers/aes.js` (as `src/lock/crypto.ts` does); `openPhoto` wraps every failure in `PhotoCryptoError`.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): sealed photo file format (AES-GCM, id-bound)`.

### Task 2: Native AES-GCM and the wire-format pin

**Files:**
- Create: `src/features/photos/aes-native.ts`
- Test: `test/photo-cipher-compat.test.ts`

**Interfaces:**
- Consumes: `Aes` from Task 1.
- Produces: `nativeAes: Aes` (quick-crypto `createCipheriv('aes-256-gcm', key, nonce)`, `setAAD`, `getAuthTag`; same ciphertext‖tag layout as noble).

- [ ] **Step 1: Write the failing test** `photo-cipher-compat.test.ts`: an `Aes` built on `node:crypto` (standing in for the native OpenSSL) and `nobleAes` each open what the other sealed, for 0 bytes, 1 byte and a 3 MB random buffer, through `sealPhoto`/`openPhoto`. This pins that the native implementation and the reference share one format.
- [ ] **Step 2:** Run it. Expected: PASS once Task 1 exists (it tests the format, not `aes-native.ts`). To see it can fail, flip the AAD on one side once, watch it fail, then revert.
- [ ] **Step 3: Implement `nativeAes`** in `aes-native.ts` (not importable under vitest, like `scrypt-native.ts`). `open` throws when the tag check fails.
- [ ] **Step 4: Device benchmark** (needs the owner's RMX3851; record the result in `docs/brainstorm.md`): temporarily call `sealPhoto`+`openPhoto` with `nativeAes` on a 3 MB buffer from the Security screen's dev build and log the time. Expected: under 150 ms each. If it is not, stop and ask the owner before choosing another approach.
- [ ] **Step 5: Commit** `feat(mobile): native AES-GCM for photos`.

### Task 3: The encrypting PhotoFs and the view cache

**Files:**
- Create: `src/features/photos/encrypted-photo-fs.ts`, `src/features/photos/view-store.ts` (interface + native implementation)
- Modify: `test/helpers/photo-fs.ts` (add `makeMemoryViewStore`)
- Test: `test/encrypted-photo-fs.test.ts`

**Interfaces:**
- Consumes: `PhotoFs`/`PhotoFolder` (`photo-files.ts`), `Aes`, `sealPhoto`, `openPhoto`, `isSealed` (Task 1).
- Produces:
  - `type PhotoKeyMode = { kind: 'off' } | { kind: 'locked' } | { kind: 'key'; key: Uint8Array }`
  - `class PhotoLockedError extends Error` (`name = 'PhotoLockedError'`)
  - `type ViewStore = { exists(name: string): boolean; uri(name: string): string; write(name: string, bytes: Uint8Array): void; remove(name: string): void; clear(): void }` (`name` is `<folder>-<id>.jpg`; native: a directory `cache/photo-view/<accountKey>`).
  - `createEncryptedPhotoFs(deps: { inner: PhotoFs; mode: () => PhotoKeyMode; aes: Aes; randomBytes: RandomBytes; views: ViewStore }): PhotoFs`
  - `createNativeViewStore(accountKey: string): ViewStore` in `view-store.ts`.

Behaviour (each is a test in Step 1):
- `write`: mode `key` → store `sealPhoto(...)`; `off` → plaintext; `locked` → throw `PhotoLockedError`, writes nothing.
- `read`: sealed → decrypt (mode `locked` throws `PhotoLockedError`; a wrong key throws `PhotoCryptoError`); plaintext → returned as is, whatever the mode.
- `uri`: plaintext file → `inner.uri`; sealed → write a view once (reuse an existing one) and return `views.uri(name)`; `locked` throws `PhotoLockedError`.
- `move` moves the raw bytes (the id is the same, so the binding holds) and drops both folders' view files; `write`, `remove` and `removeAll` drop the id's view files (`removeAll` clears the store).
- `exists`, `list`, `remove` never need the key.

- [ ] **Step 1: Write the failing tests** `test/encrypted-photo-fs.test.ts` using `makeMemoryPhotoFs` and `makeMemoryViewStore`, one test per bullet above, plus `a sealed file read in mode off throws PhotoLockedError` (the key is gone), and `a stored file is not the plaintext` (assert the inner bytes differ from the JPEG and start with OWP1).
- [ ] **Step 2:** `npx vitest run test/encrypted-photo-fs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `createEncryptedPhotoFs` and `createNativeViewStore` (`Directory`/`File` from `expo-file-system`, sync calls only, as `photo-files-native.ts`).
- [ ] **Step 4:** Same command. Expected: PASS. Also `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat(mobile): encrypting PhotoFs with decrypted view files`.

### Task 4: One purge for every decrypted temp file

**Files:**
- Create: `src/lock/decrypted-temps.ts`
- Modify: `src/features/photos/photo-files-native.ts` (`removeAllPhotoFolders` also deletes `cache/photo-view`), `src/lock/LockProvider.tsx`
- Test: `test/decrypted-temps.test.ts`; extend `src/lock/LockProvider.rntest.tsx`; extend `test/photo-files-native.test.ts`

**Interfaces:**
- Consumes: `EXPORT_PREFIX` from `src/privacy/purge.ts`.
- Produces: `purgeDecryptedTemps(deps: { clearViews(): void; listCacheFiles(): { name: string; delete(): void }[] }): void` — clears the photo-view folder (all accounts) and deletes cache files starting with `EXPORT_PREFIX`; every step runs even if one throws, the first failure is rethrown. `purgeDecryptedTempsNative(): void` is the production wiring.

- [ ] **Step 1: Write the failing tests:** `deletes export files and clears views`; `a throwing clearViews still deletes the export files and rethrows`; `leaves other cache files alone`. In `LockProvider.rntest.tsx`: `purges decrypted temps when the status becomes locked, when it becomes off, and once at start` and `does not purge while unlocked`. In `photo-files-native.test.ts`: `removeAllPhotoFolders also removes the photo-view folder`.
- [ ] **Step 2:** `npx vitest run test/decrypted-temps.test.ts test/photo-files-native.test.ts` and `npx jest src/lock/LockProvider.rntest.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `LockProvider`, call `purgeDecryptedTempsNative()` in the existing mount effect (cold start, before the first unlock can happen) and whenever the status effect sees anything other than `'unlocked'` after `'loading'`. A failing purge must not break the lock: catch and ignore (the next lock or start retries).
- [ ] **Step 4:** Same commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): delete decrypted temp files on lock and at start`.

### Task 5: Key mode, migrations and crash resume

**Files:**
- Create: `src/features/photos/photo-migration.ts`
- Modify: `src/lock/controller.ts`, `src/lock/vault.ts` (migration flag), `src/lock/vault-native.ts` only if the store type needs it
- Test: `test/photo-migration.test.ts`; extend `test/lock-controller.test.ts`, `test/lock-vault.test.ts`

**Interfaces:**
- Consumes: `PhotoFs`, `PhotoKeyMode`, `Aes`, `sealPhoto`, `openPhoto`, `isSealed`.
- Produces:
  - `type PhotoMigrator = { encryptAll(key: Uint8Array): void; decryptAll(key: Uint8Array): void }` and `createPhotoMigrator(deps: { inner: PhotoFs; aes: Aes; randomBytes: RandomBytes; views: ViewStore }): PhotoMigrator`. Both walk `own`, `shared`, `staging`; a file already in the target form is skipped (idempotent, so a resume is just a re-run); each file is converted by writing the new bytes next to the old one and moving over it (never delete-then-write); view files are cleared at the end; a failure rethrows after the other files were tried.
  - Vault: `getMigration(): Promise<'encrypting' | 'decrypting' | null>` and `setMigration(m: 'encrypting' | 'decrypting' | null): Promise<void>` (secure-store key `ow.lock.migration`); `reset()` clears it.
  - Controller: `photoMode(): PhotoKeyMode` (`off` when status is `off`, `key` when `unlocked`, otherwise `locked`); `setPhotoMigrator(m: PhotoMigrator | null): void`; `enable(pin)` and `unlockWith*` call `resumeMigration()`; `disable(pin: string): Promise<PinResult>` now = `vault.unlockWithPin` → `setMigration('decrypting')` → `migrator.decryptAll(key)` → `vault.setMigration(null)` → `vault.reset()` → drop key, status `off`. Any thrown step returns `{ ok: false, reason: 'error', retryAfterMs: 0 }` and leaves the lock on.
  - `enable(pin)`: after the wrap is saved and the key is in memory, `setMigration('encrypting')` → `encryptAll` → `setMigration(null)`. If `encryptAll` throws, `enable` still resolves (the lock is on, reads tolerate mixed files) and the flag stays set; the next unlock resumes.
  - `resumeMigration()` (private, run once after each unlock when a migrator is set and the flag is set): `encrypting` → `encryptAll`, `decrypting` → `decryptAll`, then clear the flag. A throw is swallowed (retried at the next unlock).

- [ ] **Step 1: Write the failing tests.** `photo-migration.test.ts` (memory fs): `encryptAll seals every file in all three folders and leaves them readable through the wrapper`; `decryptAll restores the original bytes`; `running encryptAll twice changes nothing the second time`; `a half-sealed folder (some files already sealed) ends fully sealed`; `a failing file does not stop the others and the error is rethrown`; `the old bytes stay until the new ones are written` (fs whose `move` throws once: the original file is still readable). `lock-controller.test.ts`: `enable runs encryptAll with the data key and clears the flag`; `enable with a throwing encryptAll still enables and keeps the flag`; `the next unlock resumes a pending migration`; `disable decrypts before the wrap is deleted` (assert call order: decryptAll, then vault.reset); `disable with a throwing decryptAll returns reason error, status stays unlocked, wrap kept`; `a wrong PIN on disable decrypts nothing`; `photoMode follows status (off, locked, key)`; `locked controller never exposes a key in photoMode`. `lock-vault.test.ts`: `migration flag round-trips and reset clears it`.
- [ ] **Step 2:** `npx vitest run test/photo-migration.test.ts test/lock-controller.test.ts test/lock-vault.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Conversion order inside the migrator: read old bytes → build new bytes → `inner.write(folder, tmpId)` is **not** allowed (tmp ids would show up in `list`), so add `replace(folder: PhotoFolder, id: string, bytes: Uint8Array): void` to `PhotoFs` (native: write `<id>.jpg.tmp`, then `moveSync` over `<id>.jpg` with `overwrite: true`; memory helper: plain set) and use it. Also make the native `list` ignore and delete stray `*.tmp` files.
- [ ] **Step 4:** Same command plus `npx vitest run test/photo-files-native.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): photo migration on lock enable/disable with crash resume`.

### Task 6: Wire it into the session and the photo screens

**Files:**
- Modify: `src/auth/session.ts` (`activate`, lock gating), `src/features/photos/use-photo-file.ts`, `src/features/photos/PhotoPicker.tsx`, `src/sync/photo-sync.ts` (only if a test below fails)
- Test: extend `src/features/photos/use-photo-file.rntest.tsx`, `test/photo-sync.test.ts`; new `test/session-photo-fs.test.ts` if `activate` is not reachable from an existing test

**Interfaces:**
- Consumes: `createEncryptedPhotoFs`, `createNativeViewStore`, `createPhotoMigrator`, `nativeAes`, controller `photoMode()` / `setPhotoMigrator()`.
- Produces: `Active.photoFs` is the encrypting decorator; the controller's migrator is set when an account is activated and set to `null` in `deactivate`.

- [ ] **Step 1: Write the failing tests:**
  - `use-photo-file.rntest.tsx`: `after lock and unlock the hook returns a fresh uri` (the fake fs's `uri` changes after a status change; the hook must re-ask) and `while locked the status is unavailable, not a stale ready`.
  - `photo-sync.test.ts`: `an upload that hits PhotoLockedError is not quarantined (syncError stays null) and the run rejects`; `a download finished while locked writes nothing`.
  - PhotoPicker rntest: `staged thumbnails re-resolve their uri after unlock`.
  - Session-level (existing session test or new): `activating an account registers a migrator and signing out unregisters it`.
- [ ] **Step 2:** `npx jest src/features/photos src/auth` and `npx vitest run test/photo-sync.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `activate`, wrap `createNativePhotoFs(key)` with `createEncryptedPhotoFs({ inner, mode: lock.photoMode, aes: nativeAes, randomBytes: expo-crypto bytes (same source as step 1), views: createNativeViewStore(key) })`, pass the wrapper to `createPhotoSync`; `clearStaging` stays (it only lists and removes). `usePhotoFile` and `PhotoPicker` read `useLock().status` and include it in their effect/render dependencies. `ensurePhotoFile` already turns any throw into `unavailable`; leave it.
- [ ] **Step 4:** Same commands, then the whole suite: `npx vitest run && npx jest && npx tsc --noEmit && pnpm lint`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(mobile): photos encrypted at rest while the app lock is on`.

### Task 7: Copy, docs and the device check

**Files:**
- Modify: `src/i18n/pl.json` (Security screen hint), `src/features/you/SecurityScreen.tsx` only if the hint text lives there, `docs/superpowers/specs/2026-12-08-app-lock-design.md` (status line, decisions of step 2), `docs/brainstorm.md`, `README.md` (security note: what is and is not encrypted, the picker-original limit)
- Test: extend `src/features/you/SecurityScreen.rntest.tsx`

- [ ] **Step 1: Failing test:** `the security hint says photos are encrypted and does not mention the database`.
- [ ] **Step 2:** `npx jest src/features/you/SecurityScreen.rntest.tsx`. Expected: FAIL.
- [ ] **Step 3:** Update the hint (Polish: photos on the phone are encrypted while the lock is on; the data in the database is not yet), the spec status line (step 2 built, device check pending), the brainstorm log (one entry, with the Task 2 benchmark number and any call made while building), and the README note.
- [ ] **Step 4:** Full checks: `npx vitest run && npx jest && npx tsc --noEmit && pnpm lint`; release build and `scripts/audit-apk.sh` must still say AUDIT OK (no new permissions expected).
- [ ] **Step 5: Device check on the owner's phone** (record in `docs/brainstorm.md`, as step 1 did):
  1. With 5+ photos and the lock off, turn the lock on. All photos still show. With `adb shell run-as <package>` (debug build) `head -c 4 files/photos/<account>/<id>.jpg` prints `OWP1` for each; `cache/photo-view` exists only while unlocked.
  2. Lock (background with "immediately"): `cache/photo-view` and `cache/ownweigh-export-*` are gone. Unlock: thumbnails and the viewer show again, no broken images.
  3. Take a photo with the camera and one from the gallery while locked-on: the file in `photo-staging` starts with `OWP1`; save the form; it is in `photos/` sealed; sync uploads it (open it on another phone or the server copy, it is a normal JPEG).
  4. Force-stop the app while unlocked; relaunch: `cache/photo-view` is empty before the PIN is entered.
  5. Turn the lock off with the PIN: every file starts `FF D8 FF`, the lock config is gone, photos show.
  6. Kill the app during step 1 above with a large library (many photos): relaunch, unlock, all photos show and `head -c 4` ends up `OWP1` for all.
  7. Export a ZIP with the lock on: it opens and the images are valid JPEGs; lock the app: the export file is deleted from the cache.
  8. Reminders still fire while locked; sync resumes after unlock.
- [ ] **Step 6: Commit** `docs: app lock step 2 built, device check pending`.
