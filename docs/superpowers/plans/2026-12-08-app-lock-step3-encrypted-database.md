# App Lock, Step 3: Encrypted Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With the app lock on, every account database on the phone is a SQLCipher file keyed from the data key; it is closed while locked, turning the lock on migrates the plaintext file into an encrypted one, turning it off reverses it, and a plaintext file is deleted only after the encrypted one opens and passes a check.

**Architecture:** `expo-sqlite` is rebuilt with `useSQLCipher: true`. A pure state machine (`db-files.ts`) decides, from which files exist and the lock mode, what to export, check, rename and delete; native ops (`cipher-native.ts`) do it with `ATTACH … KEY` + `sqlcipher_export`. The session splits into an account part (tokens, api, photo fs; lives while signed in) and a data part (db, photo sync, engine, triggers; open only while the lock is off or unlocked), driven by one serialised holder (`account-data.ts`) that reacts to the controller's `dbMode()`. The controller calls a registered `DbMigrator` in `enable`/`disable`, in the same places as the photo migrator.

**Tech Stack:** TypeScript, `expo-sqlite` ~58 with SQLCipher (vendored, OpenSSL), `@noble/hashes` (HKDF, already a dependency), vitest + jest-expo rntests.

**Spec:** `docs/superpowers/specs/2026-12-08-app-lock-design.md` (step 3, behaviour table "Locked state", anti-goals). Earlier plans: `2026-12-08-app-lock-step1-lock-and-keys.md`, `2026-12-08-app-lock-step2-encrypted-photos.md`.

## Global Constraints

- Encrypted in this step: every account database file (`ow_<accountKey>.*`). The server's data is unchanged.
- One device-wide data key (step 1). No new secret; no PIN, data key or DB key logged, sent, or kept in an error message.
- Migration is all-or-nothing: the old file is deleted only after the new one opens with its key and passes the check. No data loss on a crash, disk-full or failure at any point.
- Locked state: database closed, sync paused, reminders keep firing, a reminder tap opens the lock screen and then its target.
- Sign-out and delete-account purge everything (both file kinds, temps, sidecars) without the PIN, locked or not.
- `expo-sqlite` is imported only from `src/db/open.ts` and `src/db/cipher-native.ts` (update the comment in `open.ts`).
- UI strings are Polish only, in `apps/mobile/src/i18n/pl.json`. All commands run from `apps/mobile`. Format with `npx prettier --write <files>`.

## Decisions this plan makes (spec is silent; check them)

- **DB key = HKDF-SHA256(data key, salt empty, info `"ownweigh-db-v1"`, 32 bytes)**, passed as a raw key `PRAGMA key = "x'<64 hex>'"`. Raw keys skip SQLCipher's PBKDF2 (256k iterations per open); the data key is already random. Separate from the photo key so one cipher never sees the other's key.
- **File names:** plaintext `ow_<k>.db`, sealed `ow_<k>.sdb`, in-progress exports `ow_<k>.db.tmp` / `ow_<k>.sdb.tmp`. A `.tmp` is never trusted: it is deleted and redone. A non-tmp file exists only after it passed the check (rename is the commit).
- **Which file wins when both exist:** the lock mode decides. Lock on → `.sdb` wins, `.db` is deleted. Lock off → `.db` wins, `.sdb` is deleted. Enable deletes `.db` right after the rename; disable keeps `.sdb` until the wrap is gone, so a failed disable needs no re-encrypt.
- **Lock on, only `.db` present** (enable crashed or failed): the open path migrates first. If the migration fails, the app opens the plaintext file anyway and retries at the next unlock (as step 2 does for photos), rather than leaving the user without data.
- **Lock off, only `.sdb` present** (should be impossible: disable decrypts before deleting the wrap): the key is gone, so the file is deleted and an empty plaintext DB is created; the next sync restores from the server. Logged in `__DEV__` only.
- **Check** = open with the key, `PRAGMA cipher_integrity_check` (sealed only) returns no rows, `PRAGMA quick_check` = `ok`, same `user_version` and the same `count(*)` for every table in `sqlite_master` as the source.
- **All accounts' files are migrated**, not only the active one: the migrator walks every `ow_[0-9a-f]{16}.(db|sdb)` in `defaultDatabaseDirectory`.
- **Data closed while locked means `session.db` is `null`.** Every screen already renders `null` without a db, so an open form loses its unsaved input on lock. Accepted: the camera/gallery hold from step 2 already prevents the common case.
- **Non-forced sign-out while the data is closed returns `'has_pending'`** (the counts cannot be read). Forgot-PIN uses `force: true`, so it is unaffected.
- The DB key's hex string lives in a JS string (cannot be zeroed). Accepted; noted in the README.

## Review Focus

- Kill or crash at every point of enable and disable (tmp half written, renamed but old not deleted, wrap deleted but `.sdb` not): the next start opens the right file with every row, and no plaintext file is left while the lock is on (Task 2).
- Lock while a sync run or a reminder plan read is in flight: closing the DB causes no crash or unhandled rejection; the run ends, and the next one after unlock syncs (Task 4, Task 6).
- An `expo-sqlite` error raised by a statement that contains the key (wrong key, disk full on ATTACH): the error that escapes carries no key text (Task 3).
- Disk full during export: the tmp is removed, the original stays and opens, the user sees "could not encrypt/decrypt" and can retry (Task 2, Task 5).
- Sign-out or "Forgot PIN" while locked: `.db`, `.sdb`, both `.tmp` and all sidecars are gone afterwards (Task 3).

---

### Task 1: SQLCipher build, DB key, and the on-device gate

**Files:**
- Modify: `app.config.ts` (plugin `['expo-sqlite', { useSQLCipher: true }]`), `test/app-config.test.ts`
- Create: `src/db/db-key.ts`
- Test: `test/db-key.test.ts`

**Interfaces:**
- Produces: `deriveDbKey(dataKey: Uint8Array): Uint8Array` (throws unless 32 bytes in); `keyPragmaValue(dbKey: Uint8Array): string` returning `x'<64 lowercase hex>'` wrapped in double quotes, i.e. `"x'…'"`.

- [ ] **Step 1: Failing tests.** `db-key.test.ts`: `the same data key gives the same db key`; `the db key differs from the data key and from the key for another info string`; `a 16-byte data key throws`; `keyPragmaValue matches /^"x'[0-9a-f]{64}'"$/`; `a known vector` (fix one data key of 32×`0x01`, record the HKDF output once from `node:crypto.hkdfSync` and assert it, so the format cannot drift). `app-config.test.ts`: `expo-sqlite plugin is configured with useSQLCipher`.
- [ ] **Step 2:** `npx vitest run test/db-key.test.ts test/app-config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with `hkdf` and `sha256` from `@noble/hashes` (`/hkdf.js`, `/sha2.js`), `bytesToHex` from `@noble/hashes/utils.js`.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Device gate** (the owner's RMX3851, dev build rebuilt with the new plugin): from a temporary dev-only button, open a scratch DB, `PRAGMA key`, `PRAGMA cipher_version` (must be non-empty: SQLCipher is really compiled in), insert 10 000 rows, close, reopen with the key, time open + one `SELECT count(*)`; reopen with a wrong key must throw. Expected: open+query under 100 ms. Record numbers and the APK size change in `docs/brainstorm.md`, then remove the button. If `cipher_version` is empty or the time is far off, stop and ask the owner (fallback is the spec's approach B).
- [ ] **Step 6: Commit** `feat(mobile): build sqlite with SQLCipher; derive the database key`.

### Task 2: The file state machine (pure)

**Files:**
- Create: `src/db/db-files.ts`
- Test: `test/db-files.test.ts`

**Interfaces:**
- Consumes: nothing native.
- Produces:
  - `type DbName = { plain: string; sealed: string; plainTmp: string; sealedTmp: string }` and `dbNames(accountKey: string): DbName` (names as in "Decisions").
  - `type DbCheck = { userVersion: number; counts: Record<string, number> }`
  - `type DbFileOps = { exists(name: string): boolean; remove(name: string): void /* file + -journal/-wal/-shm */; rename(from: string, to: string): void; exportTo(from: string, fromKey: Uint8Array | null, to: string, toKey: Uint8Array | null): void; check(name: string, key: Uint8Array | null): DbCheck /* throws DbCheckError */; listAccountKeys(): string[] }`
  - `class DbCheckError extends Error` (`name = 'DbCheckError'`), `class DbMigrationError extends Error` (`name = 'DbMigrationError'`; carries no key material).
  - `sealDbFiles(ops: DbFileOps, accountKey: string, dbKey: Uint8Array): void` — `.sdb` exists → delete `.db`, done. Else delete `.sdb.tmp`; no `.db` → done. Else export `.db` → `.sdb.tmp`, check both, compare (`userVersion` and `counts` equal, else `DbMigrationError`), rename tmp → `.sdb`, delete `.db`. Any failure deletes the tmp and throws `DbMigrationError`; `.db` is untouched.
  - `unsealDbFiles(ops, accountKey, dbKey): void` — mirror image, but **keeps `.sdb`** after the rename.
  - `prepareOpen(ops, accountKey, mode: 'plain' | 'sealed'): 'plain' | 'sealed' | 'new'` — deletes both tmps, deletes the losing file when both exist (rule in "Decisions"), and says which file to open; `'new'` when none exists. Lock off with only `.sdb` deletes it and returns `'new'`. Lock on with only `.db` returns `'plain'` (the caller tried `sealDbFiles` first).

- [ ] **Step 1: Failing tests** with an in-memory fake `DbFileOps` (a `Map<name, { key: string | null; userVersion: number; counts: Record<string, number> }>`; `exportTo` copies the entry under the new key; injectable failures). One test per bullet, plus: `seal leaves no plaintext file`; `seal run twice is a no-op`; `a crash after the rename (both files present) is finished by the next seal`; `a stale .sdb.tmp is deleted and redone`; `export throwing (disk full) leaves .db and no tmp, throws DbMigrationError`; `a count mismatch in the check aborts and keeps .db`; `unseal keeps .sdb until prepareOpen('plain')`; `prepareOpen('sealed') with both files deletes .db`; `prepareOpen('plain') with both files deletes .sdb`; `prepareOpen('plain') with only .sdb deletes it and returns new`; `no error message contains the key bytes in hex` (fake ops throw errors whose message includes the hex key; assert the thrown `DbMigrationError.message` does not).
- [ ] **Step 2:** `npx vitest run test/db-files.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep it synchronous; the caller serialises.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): crash-safe database encryption state machine`.

### Task 3: Native file ops and keyed open

**Files:**
- Create: `src/db/cipher-native.ts`, `src/db/cipher-sql.ts` (pure SQL builders)
- Modify: `src/db/open.ts`
- Test: `test/cipher-sql.test.ts`; extend `test/db.test.ts` only if it already covers `deleteAccountDb` naming

**Interfaces:**
- Consumes: `DbFileOps`, `dbNames`, `prepareOpen`, `keyPragmaValue`, `deriveDbKey`.
- Produces:
  - `cipher-sql.ts`: `attachSql(path: string, key: Uint8Array | null): string` (`ATTACH DATABASE '<path, ' doubled>' AS dst KEY "x'…'"`, or `KEY ''` for plaintext); `EXPORT_SQL = "SELECT sqlcipher_export('dst')"`; `copyUserVersionSql(v: number): string`; `DETACH_SQL`.
  - `cipher-native.ts`: `nativeDbFileOps: DbFileOps` (opens with `openDatabaseSync(name, {}, defaultDatabaseDirectory)`, `PRAGMA key` as the first statement when keyed, then `SELECT count(*) FROM sqlite_master` to prove the key; `remove` = `deleteDatabaseSync`; `rename` = `File.move` from `expo-file-system`, after deleting the target's sidecars; every caught error is rethrown as a new `Error` with a fixed message, never the original text).
  - `open.ts`: `openAccountDb(accountKey: string, dataKey: Uint8Array | null): AppDb` — `dataKey` null opens plain; else derives the DB key, runs `sealDbFiles` (catching: on failure falls back to the plain file, see "Decisions"), `prepareOpen`, opens with `PRAGMA key` before `migrateSync`, zeroes the derived key. `closeAccountDb(accountKey: string): void` (idempotent). `deleteAccountDb(accountKey)` closes and removes all four names. `unsealAccountDbs(dataKey: Uint8Array): void` and `sealAccountDbs(dataKey: Uint8Array): void` walk `listAccountKeys()` (the caller has closed them first).

- [ ] **Step 1: Failing tests** `cipher-sql.test.ts`: `attachSql quotes a path containing an apostrophe`; `attachSql with a key matches the pragma format`; `attachSql with null uses KEY ''`; `copyUserVersionSql rejects non-integers`.
- [ ] **Step 2:** `npx vitest run test/cipher-sql.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files and the `open.ts` changes. The cache in `open.ts` keeps one entry per account; opening with a different key mode while cached closes first.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit`. Expected: PASS (native code is exercised in Task 7's device check).
- [ ] **Step 5: Commit** `feat(mobile): open, seal and unseal account databases with SQLCipher`.

### Task 4: Account data holder (pure)

**Files:**
- Create: `src/auth/account-data.ts`
- Test: `test/account-data.test.ts`

**Interfaces:**
- Consumes: `PhotoKeyMode` from `src/features/photos/encrypted-photo-fs.ts` (re-exported as `KeyMode`).
- Produces: `createAccountDataHolder<T>(deps: { open(dataKey: Uint8Array | null): T; close(t: T): void; seal(dataKey: Uint8Array): void; unseal(dataKey: Uint8Array): void; onChange(t: T | null): void }): AccountDataHolder<T>` with
  - `reconcile(mode: KeyMode): Promise<void>` — `off` → open plain, `key` → open keyed, `locked` → close. No change when already in that state.
  - `migrate(dir: 'seal' | 'unseal', dataKey: Uint8Array): Promise<void>` — closes, runs `seal`/`unseal`, stays closed; the next `reconcile` reopens. Rethrows the failure.
  - `close(): Promise<void>`; `current(): T | null`.
  - Every call runs on one promise chain, in order. `open` throwing leaves it closed and calls `onChange(null)`; the error is swallowed (the next reconcile retries).

- [ ] **Step 1: Failing tests:** `locked closes and calls onChange(null)`; `off then key closes the plain data before opening keyed`; `the same mode twice opens once`; `migrate closes first and stays closed until reconcile`; `calls are serialised: a reconcile during a slow migrate runs after it`; `open throwing leaves current() null and a later reconcile retries`; `close during an open finishes closed`.
- [ ] **Step 2:** `npx vitest run test/account-data.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): account data holder that opens and closes the database with the lock`.

### Task 5: Controller: db mode and the database migrator

**Files:**
- Modify: `src/lock/controller.ts`, `src/lock/vault.ts` (`PinResult` reason), `src/features/you/SecurityScreen.tsx` and `src/i18n/pl.json` (message for `reason: 'database'`)
- Test: extend `test/lock-controller.test.ts`

**Interfaces:**
- Consumes: `KeyMode`.
- Produces:
  - `type DbMigrator = { seal(key: Uint8Array): Promise<void>; unseal(key: Uint8Array): Promise<void> }`
  - Controller: `dbMode(): KeyMode` (`off` when status `off`, `key` when `unlocked` with a key, else `locked`); `setDbMigrator(m: DbMigrator | null): void`.
  - `enable(pin)`: after photos are sealed, `await dbMigrator?.seal(key)`; a throw is swallowed (the next keyed open seals).
  - `disable(pin)`: after `decryptAll` and before `vault.reset()`, `await dbMigrator?.unseal(r.key)`. A throw there re-seals photos (existing path) and returns `{ ok: false, reason: 'database', retryAfterMs: 0 }`; the wrap is kept; `.sdb` was never deleted.
  - `PinResult`'s reason union gains `'database'` (in `src/lock/vault.ts`).

- [ ] **Step 1: Failing tests:** `enable seals the database after the photos` (call order); `enable with a throwing db seal still enables`; `disable unseals the database before vault.reset` (order: decryptAll, unseal, reset); `disable with a throwing unseal returns reason database, keeps the wrap and re-seals the photos`; `a wrong PIN on disable touches no database`; `dbMode follows status and never exposes a key while locked`; `disable with no db migrator (signed out) still turns the lock off`.
- [ ] **Step 2:** `npx vitest run test/lock-controller.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** SecurityScreen shows `lock.disableDbFailed` for `reason: 'database'` (Polish: "Nie udało się odszyfrować danych. Spróbuj ponownie.").
- [ ] **Step 4:** `npx vitest run test/lock-controller.test.ts && npx jest src/features/you`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): lock enable/disable migrate the database`.

### Task 6: Session: open the data only while unlocked

**Files:**
- Modify: `src/auth/session.ts` (`Active` split: account part keeps `account, key, api, tokens, photoFs, releasePhotos`; `AccountData = { db, engine, startTriggers, stopTriggers, triggersStarted }`), `src/db/open.ts` comment
- Test: `test/session-data.test.ts` (new, vitest, drives the holder + sign-out deps with fakes); extend `test/session.test.ts` for sign-out

**Interfaces:**
- Consumes: `createAccountDataHolder`, `openAccountDb(key, dataKey)`, `closeAccountDb`, `sealAccountDbs`, `unsealAccountDbs`, controller `dbMode()` / `setDbMigrator()` / `subscribe()`.
- Produces: `session.db` and `session.engine` are `null` while locked; the controller's db migrator is registered on activate and cleared in `deactivate` and sign-out.

- [ ] **Step 1: Failing tests:** `session-data.test.ts`: `the data opens when the lock becomes unlocked and closes when it locks`; `closing disposes the engine and stops the triggers before the db is closed`; `cold-start checks settled before the unlock: triggers start when the data opens`; `an unlock after a lock runs one syncNow` (moves the existing effect's behaviour); `the db migrator seals through the holder`. `session.test.ts`: `non-forced sign-out with closed data returns has_pending`; `forced sign-out with closed data deletes the db`.
- [ ] **Step 2:** `npx vitest run test/session-data.test.ts test/session.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `activate` no longer opens the db; it creates the holder with `open: (k) => { const db = openAccountDb(key, k); build photo sync + engine + triggers }` and `close: (d) => { d.stopTriggers(); d.engine.dispose(); closeAccountDb(key) }`, subscribes to the controller and calls `holder.reconcile(lock.dbMode())` on each change (and once at activate, after status leaves `loading`). `onChange` commits a new session value. The cold-start "checks settled" flag stays on the account part; `startTriggers` of each new data part runs only once it is set. `deleteDb` in sign-out awaits `holder.close()` then `deleteAccountDb(key)`.
- [ ] **Step 4:** Full suite: `npx vitest run && npx jest && npx tsc --noEmit && pnpm lint`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(mobile): database closed while the app is locked`.

### Task 7: Copy, docs and the device check

**Files:**
- Modify: `src/i18n/pl.json` (Security hint), `docs/superpowers/specs/2026-12-08-app-lock-design.md` (status line; "Decisions made while planning step 3"), `docs/brainstorm.md`, `README.md` (security note: database and photos encrypted while the lock is on; deleted plaintext may persist on flash until overwritten; key hex in JS memory while unlocked)
- Test: extend `src/features/you/SecurityScreen.rntest.tsx`

- [ ] **Step 1: Failing test:** `the security hint says the data and photos are encrypted` (and the step-2 test asserting the database is *not* mentioned is removed).
- [ ] **Step 2:** `npx jest src/features/you/SecurityScreen.rntest.tsx`. Expected: FAIL.
- [ ] **Step 3:** Update the hint (Polish: while the lock is on, the data and photos on this phone are encrypted), the spec, the brainstorm log (Task 1 numbers, any call made while building) and the README.
- [ ] **Step 4:** Full checks: `npx vitest run && npx jest && npx tsc --noEmit && pnpm lint`; release build and `scripts/audit-apk.sh` must say AUDIT OK (no new permissions expected; note the APK size).
- [ ] **Step 5: Device check on the owner's phone** (record in `docs/brainstorm.md`):
  1. Lock off, with data: `run-as <package> head -c 16 databases/ow_<k>.db` prints `SQLite format 3`. Turn the lock on: only `ow_<k>.sdb` remains (no `.db`, no `.tmp`, no `-wal`), its first 16 bytes are not `SQLite format 3`; all screens show the same data.
  2. Lock the app: `session.db` is closed (dev log), reminders still fire; tap one: lock screen, then the target screen after the PIN.
  3. Unlock: data shows, a sync runs; add a weight, sync it, check it on the server.
  4. Force-stop while unlocked, relaunch: the lock screen shows; after the PIN everything is there.
  5. Kill the app during enable with a large DB (`dev-seed`): relaunch, unlock: only `.sdb`, row counts as before.
  6. Turn the lock off: only `.db`, readable with `sqlite3` after `adb pull` (debug build), same counts.
  7. "Forgot PIN" while locked: no `ow_*` file left in `databases/`.
  8. Lock with "Od razu" while a sync is running (airplane mode toggled mid-sync): no crash; next unlock syncs.
- [ ] **Step 6: Commit** `docs: app lock step 3 built, device check pending`.
