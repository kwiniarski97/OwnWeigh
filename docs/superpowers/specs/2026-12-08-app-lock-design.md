# App lock and local encryption: design

_2026-12-08. Status: approved; step 1 built; step 2 built, device check pending; step 3 built, device check pending._

## Intent and why

OwnWeigh holds medical data and progress photos, some of them nude. The owner wants two things:

1. **Privacy from people with access to an unlocked phone** (the partner, a friend): opening the app asks for a PIN or biometrics.
2. **Protection if the phone's contents are extracted** (rooted or imaged phone, adb on an unlocked phone, a stolen phone whose screen lock is known): the local database and photos are encrypted with a key that is not available without the app PIN or a biometric.

Android already encrypts app storage with the screen lock and hides it from other apps. This feature adds a second, app-specific secret on top of it.

## Goals

- Optional app lock, off by default, turned on in You → Security.
- Unlock with a 6-digit PIN or with biometrics (fingerprint/face). The PIN always works; biometrics are a convenience on top.
- When the lock is on, the SQLite database and all photo files on the device are encrypted at rest.
- Locking removes the key from memory and removes any decrypted temporary files.
- Delivered in three independently shippable steps (below).

## Non-goals

- Server-side or end-to-end encryption. Data on the server is unchanged.
- PIN recovery. There is no backdoor and no server-held copy of any key.
- Hiding the content of reminder notifications on the lock screen (existing behaviour, can be revisited).
- iOS.

## Anti-goals (a failure even if it technically works)

- Plaintext copies left behind: thumbnails, cache files, the staging folder, the `shared` photo cache, an old unencrypted database file after migration.
- Any PIN, derived key or data key leaving the device, or written to logs.
- Losing data during enable/disable migration.

## Constraints from the existing app

- Expo/React Native, Android only, no Google services. Release builds strip biometric permissions (`USE_BIOMETRIC`, `USE_FINGERPRINT` in `UNUSED_LIBRARY_PERMISSIONS`, `app.config.ts`); the comment there and the allow-list in `scripts/audit-apk.sh` must be updated together.
- Only `src/db/open.ts` imports `expo-sqlite`; only `src/auth/session.ts` calls `openAccountDb`. Photos go through the `PhotoFs` interface (`photo-files-native.ts`) and are shown by file URI. Both are good seams.
- Reminders are scheduled local notifications. Nothing reads the database in the background, so a locked app needs no key to keep reminders working.
- Sync is triggered by app state and network (`sync/triggers.ts`) and needs the database, so it pauses while locked and resumes on unlock.
- One database and one photo folder per account (`ow_<key>.db`, `photos/<accountKey>`). Sign-out and delete-account purges must keep working, locked or not.

## Approaches considered

- **A. Lock screen only.** No encryption. Rejected: does not meet goal 2.
- **B. Lock screen plus encrypted photos.** Database stays readable. Kept as the fallback if SQLCipher proves too costly.
- **C. Lock screen plus encrypted photos and database (SQLCipher).** **Chosen by the owner**, built in three steps.

## Design (decided by the owner: approach C, three steps)

### Key model

- One random 256-bit **data key** per device, created when the lock is turned on. It encrypts photos and the database.
- It is stored only in wrapped form, twice:
  - **PIN wrap:** encrypted with a key derived from the PIN by a slow password-hashing function (scrypt or Argon2-class; the builder picks a library that runs acceptably on a mid-range phone).
  - **Biometric wrap:** a copy in Keystore-backed storage that requires biometric authentication (`expo-secure-store` with `requireAuthentication`, or equivalent). If biometrics change or are removed, this copy becomes unusable and the PIN is the way in.
- Unlocking decrypts the data key into memory. Locking discards it.

### Steps

1. **Lock and keys.** Security settings, PIN setup and change, biometric toggle, lock screen, auto-lock, wrong-PIN delays, the key model above. Without steps 2 and 3 this is only a gate, and the screen should not claim the data is encrypted.
2. **Encrypted photos.** `PhotoFs` encrypts on write and decrypts on read for the `own`, `shared` and `staging` folders. Turning the lock on encrypts existing photos; turning it off decrypts them. Display of a photo must not leave plaintext on disk after the app locks or restarts.
3. **Encrypted database.** SQLCipher through the `expo-sqlite` config plugin, keyed by the data key. Turning the lock on migrates each existing account database into an encrypted file and deletes the plaintext one; turning it off reverses it. Migration is all-or-nothing: the old file is removed only after the new one opens and passes a check.

### Behaviour

| Topic | Decision |
|---|---|
| PIN | 6 digits, set twice to confirm. |
| Wrong PIN | Escalating delay after repeated failures (for example 5 wrong tries, then 30 s, doubling). The counter survives app restarts. |
| Auto-lock | Locks when the app goes to the background after a chosen delay: immediately, 30 s (default), 1 min, 5 min. A cold start always starts locked. |
| Recents / screenshots | While the lock is on, the app's recents thumbnail is hidden (secure window flag). |
| Locked state | Database closed, sync paused, reminders keep firing. Tapping a reminder opens the lock screen first, then the target screen. |
| Forgot PIN | "Forgot PIN" offers sign-out and wipe of local data, with a warning that unsynced changes are lost. Signing in again restores everything from the server. |
| Turning the lock off | Requires the PIN (or biometrics) and decrypts everything. |
| Export / share | Needs an unlocked app, so it works as today. |
| Sign-out, delete account | Purge everything as today, whether or not the lock is on. They do not need the PIN. |

## Decisions that are mine, not the owner's (please check)

- 6-digit PIN, not alphanumeric.
- Auto-lock default of 30 s, with the four choices above.
- **One device-wide PIN and data key**, shared by all accounts on the phone, not one per account.
- Turning the lock off is supported and decrypts the data.
- Hiding the recents thumbnail while the lock is on.
- Wrong-PIN delays instead of wiping the data after N tries (a wipe would be harsh for a partner prodding the phone, though the server copy would restore it).

## Decisions made while planning step 1

- The PIN wrap, the biometric wrap, the lock config and the wrong-PIN counter all live in `expo-secure-store` (Keystore). Copied app files give only ciphertext.
- Wrong-PIN delays stop growing at 1 hour, so a clock set back cannot lock the user out for longer.
- In step 1 the database stays open while locked (nothing needs the key yet). Step 3 closes it. Step 1's gate is a full-screen lock over everything, including sheets, plus paused sync.
- Hiding the recents thumbnail (FLAG_SECURE) also blocks screenshots while the lock is on.
- scrypt runs natively (`react-native-quick-crypto`; the pure-JS one took 30 s at N=2^14 on the owner's RMX3851). N=2^16, r=8, p=1 (64 MiB), measured 171 ms there; 2^17 would exceed the 128 MiB limit.

## Decisions made while planning step 2

- Sealed photo file: `OWP1` (4 bytes), nonce (12), AES-256-GCM ciphertext and tag, with the photo id as additional authenticated data. Native AES via `react-native-quick-crypto`.
- Photo files in `own`, `shared` and `staging` are sealed while the lock is on. The database, photo metadata and the server's copies are not encrypted.
- Reads accept sealed or plaintext files in any mode, so a crash mid-migration is harmless. A persisted flag resumes the migration on the next unlock.
- Display uses decrypted view files in `cache/photo-view`, deleted on lock, cold start and sign-out. Cached export files are deleted on lock too.
- Turning the lock off decrypts every photo first, then deletes the PIN wrap.
- Known limit: the picker's and camera's own originals sit in the cache in plaintext until capture deletes them.

## Decisions made while planning and building step 3

- SQLCipher via `expo-sqlite`'s `useSQLCipher`. The database key is HKDF-SHA256 of the data key (info `ownweigh-db-v1`), used as a raw key, so no PBKDF2 runs per open.
- Plain file `ow_<k>.db`, encrypted file `ow_<k>.sdb`. A copy is written to a `.tmp`, opened and checked (integrity, `user_version`, row count of every table), then renamed into place; the old file is deleted only after that. When both exist the lock mode decides which one is kept.
- Turning the lock off decrypts the database after the photos and before the PIN wrap is deleted, and keeps the encrypted file until the plain one is opened with the lock off, so a failed disable needs no re-encrypt.
- While an enable or a disable runs, the database stays closed. A failed encrypt at unlock opens the plain file and retries at the next unlock.
- All account databases on the phone are migrated, not only the active one.
- While locked the session has no database: an open form loses unsaved input on lock, and a sign-out without force answers "has unsynced changes" (Forgot PIN forces, so it is unaffected).

## Left to the builder

- Choice of KDF library and cost parameters; AES-GCM implementation for photos (native performance matters for large JPEGs).
- How photos are displayed without lasting plaintext (in-memory, or short-lived temp files removed on lock and on start).
- Exact biometric API and how "biometrics changed" is detected and shown to the user.
- Test strategy: unit tests for the key wrapping and the lockout rules, migration tests with fixtures, and a real-device check of reminders, sync and photo display while locked and unlocked.
- Splitting each step into tasks in the plan.
