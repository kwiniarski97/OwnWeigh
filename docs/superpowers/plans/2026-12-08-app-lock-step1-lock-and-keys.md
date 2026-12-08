# App Lock, Step 1: Lock Screen and Keys Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An optional app lock (6-digit PIN, biometrics as a shortcut, auto-lock, wrong-PIN delays) and the wrapped data key that steps 2 (photos) and 3 (database) will encrypt with.

**Architecture:** Pure, vitest-tested modules in `src/lock/` (key wrapping, lockout and auto-lock rules, a `vault` that owns everything persisted, a `controller` that owns the lock state and has no React in it). A thin `LockProvider` exposes the controller to React. A full-screen `Modal` (`LockGate`) covers the whole app, formSheets included, while the state is `loading` or `locked`. Sync is gated by the controller's `isLocked()`.

**Tech Stack:** TypeScript, Expo SDK 58 / React Native 0.88, `expo-secure-store` (Keystore, `requireAuthentication`), `expo-crypto` (random bytes), new: `@noble/hashes` (scrypt), `@noble/ciphers` (AES-GCM), `expo-screen-capture` (FLAG_SECURE), react-native-paper, react-i18next (Polish only), vitest + jest-expo rntests.

**Spec:** `docs/superpowers/specs/2026-12-08-app-lock-design.md`. This plan is step 1 only. Plans for step 2 (encrypted photos) and step 3 (SQLCipher) are written after step 1 ships, because they depend on what the device benchmark in Task 2 shows.

## Global Constraints

- PIN: 6 digits, set twice to confirm. Kept as a string (leading zeros matter).
- Wrong PIN: escalating delay after 5 wrong tries (30 s, then doubling). The counter survives app restarts.
- Auto-lock choices: immediately, 30 s (default), 1 min, 5 min. A cold start is always locked.
- Recents thumbnail is hidden while the lock is on (FLAG_SECURE).
- While locked: sync paused, reminders keep firing, tapping a reminder shows the lock screen first.
- "Forgot PIN" = sign-out with wipe of local data, with a warning that unsynced changes are lost.
- Turning the lock off requires the PIN or biometrics. Sign-out and delete-account never need the PIN.
- If biometrics change or are removed, the biometric copy is unusable and the PIN is the way in.
- No PIN, derived key or data key is ever logged or sent anywhere.
- In step 1 nothing is encrypted yet: no screen or string may claim the data is encrypted.
- Release builds strip biometric permissions today: `UNUSED_LIBRARY_PERMISSIONS` in `app.config.ts` and the allow-list in `scripts/audit-apk.sh` change together.
- UI strings are Polish only, in `apps/mobile/src/i18n/pl.json`. All commands run from `apps/mobile`. Format with `npx prettier --write <files>`.

## Decisions this plan makes (spec is silent; check them)

- The PIN wrap, the biometric wrap, the config and the attempt counter all live in `expo-secure-store`, i.e. under the device's Keystore. Someone who copies the app's files off the phone gets ciphertext only; the scrypt cost then protects only against an attacker who can run code inside the app.
- Delay cap: 1 hour. Delays are counted from `lockedUntil`; a clock set far back cannot lengthen them beyond the cap.
- The database is **not** closed while locked in step 1 (nothing needs the key yet). Step 3 closes it. Step 1's gate is the overlay plus the paused sync.
- FLAG_SECURE also blocks screenshots while the lock is on. Say so in the Security screen hint.
- scrypt starts at `N=2^14, r=8, p=1`; Task 2 tunes it on a real phone to about one second.

## Review Focus

- Lockout survives a restart, and a clock set back does not lock the user out for more than the 1 h cap (Task 3, Task 4).
- PIN `"000123"` is not the same as `"123"`; non-digit or wrong-length input is rejected without counting as a failure (Task 4).
- App returns from background with a clock that went backwards: it locks (Task 3).
- New fingerprint enrolled, so the biometric copy is dead: PIN still unlocks, biometric state becomes `broken`, the screen offers to re-enable it (Task 4, Task 7).
- Lock on while signed out (no account), and Forgot PIN with no account: the lock still shows on cold start and Forgot PIN still clears it (Task 5, Task 8).

---

### Task 1: Dependencies and biometric permissions

**Files:**
- Modify: `package.json` (via `pnpm add`), `app.config.ts:8-12,106`, `scripts/audit-apk.sh:70`, `test/app-config.test.ts:84-89`

**Interfaces:**
- Produces: packages `@noble/hashes`, `@noble/ciphers`, `expo-screen-capture` installed; the production manifest allows `USE_BIOMETRIC` and `USE_FINGERPRINT`.

- [ ] **Step 1: Change the test.** In `test/app-config.test.ts`, remove the two biometric names from the `expected` list in "production blocks permissions merged from libraries…", and add a test `production does not block the biometric permissions` asserting `blockedPermissions` contains neither `android.permission.USE_BIOMETRIC` nor `android.permission.USE_FINGERPRINT`.
- [ ] **Step 2:** Run `npx vitest run test/app-config.test.ts`. Expected: the new test FAILS.
- [ ] **Step 3: Install.** `pnpm add @noble/hashes @noble/ciphers` and `npx expo install expo-screen-capture`.
- [ ] **Step 4: Edit config.** Delete the two biometric entries and their comment from `UNUSED_LIBRARY_PERMISSIONS`; update the example in the comment at `app.config.ts:106` (it names USE_BIOMETRIC as a future need, now done). Add ` android.permission.USE_BIOMETRIC android.permission.USE_FINGERPRINT` to `allowed` in `scripts/audit-apk.sh`.
- [ ] **Step 5:** Run `npx vitest run test/app-config.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git add package.json ../../pnpm-lock.yaml app.config.ts scripts/audit-apk.sh test/app-config.test.ts && git commit -m "feat(mobile): allow biometric permissions and add lock dependencies"`

---

### Task 2: Key wrapping

**Files:**
- Create: `src/lock/crypto.ts`, `test/lock-crypto.test.ts`

**Interfaces:**
- Produces (all in `src/lock/crypto.ts`):
  - `type KdfParams = { N: number; r: number; p: number }`; `const DEFAULT_KDF: KdfParams`
  - `type RandomBytes = (n: number) => Uint8Array`
  - `generateDataKey(randomBytes: RandomBytes): Uint8Array` (32 bytes)
  - `wrapWithPin(dataKey: Uint8Array, pin: string, randomBytes: RandomBytes, kdf?: KdfParams): Promise<string>`: a JSON string `{v:1, kdf, salt, blob}` (salt and blob base64; blob = 12-byte nonce + AES-256-GCM ciphertext and tag; key = scrypt(pin, salt, kdf), 32 bytes)
  - `unwrapWithPin(wrapped: string, pin: string): Promise<Uint8Array | null>`: `null` on a wrong PIN or malformed input, never throws
  - `toBase64(b: Uint8Array): string`, `fromBase64(s: string): Uint8Array`

- [ ] **Step 1: Write the failing tests** in `test/lock-crypto.test.ts`, using `kdf = { N: 16, r: 8, p: 1 }` and a seeded `randomBytes` so they run fast:
  - `round trips the data key with the right PIN` (`unwrapWithPin(wrap, '123456')` equals the key)
  - `returns null for a wrong PIN`
  - `treats 000123 and 123 as different PINs` (wrap with `'000123'`; unwrap with `'123'` is null)
  - `two wraps of the same key and PIN differ` (fresh salt and nonce)
  - `returns null for garbage and for a truncated blob` (`'x'`, `'{}'`, a valid wrap with the blob cut short)
  - `generateDataKey is 32 bytes and not all zero`
  - `base64 round trips every byte value`
- [ ] **Step 2:** Run `npx vitest run test/lock-crypto.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with `scryptAsync` from `@noble/hashes/scrypt` (with `asyncTick`, so the UI thread breathes during the derivation) and `gcm` from `@noble/ciphers/aes`. Base64 through `btoa`/`atob` over a binary string (Hermes and Node both have them).
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Benchmark on a real phone** (a mid-range one if available). Temporarily log `Date.now()` around one `wrapWithPin` with `DEFAULT_KDF` from a dev build, then remove the log. Set `DEFAULT_KDF.N` to the largest power of two that stays near 1 s on that phone (never below `2**13`), and write the measured time and device in the comment above `DEFAULT_KDF`.
- [ ] **Step 6: Commit.** `git add src/lock/crypto.ts test/lock-crypto.test.ts && git commit -m "feat(mobile): wrap the data key with a PIN-derived key"`

---

### Task 3: Lockout and auto-lock rules

**Files:**
- Create: `src/lock/lockout.ts`, `src/lock/auto-lock.ts`, `test/lock-rules.test.ts`

**Interfaces:**
- Produces in `lockout.ts`:
  - `type Attempts = { failures: number; lockedUntil: number }`; `const NO_ATTEMPTS: Attempts`
  - `FREE_ATTEMPTS = 5`, `BASE_DELAY_MS = 30_000`, `MAX_DELAY_MS = 3_600_000`
  - `recordFailure(a: Attempts, now: number): Attempts`: failure number `n >= 5` sets `lockedUntil = now + min(30 s * 2^(n-5), 1 h)`; earlier failures leave `lockedUntil` alone
  - `retryAfterMs(a: Attempts, now: number): number`: `0` when free, otherwise `min(lockedUntil - now, MAX_DELAY_MS)`
  - `parseAttempts(raw: string | null): Attempts`: tolerant, returns `NO_ATTEMPTS` for null or junk
- Produces in `auto-lock.ts`:
  - `AUTO_LOCK_CHOICES_MS = [0, 30_000, 60_000, 300_000] as const`, `DEFAULT_AUTO_LOCK_MS = 30_000`
  - `locksOnBackground(delayMs: number): boolean` (true only for `0`)
  - `shouldLockOnReturn(backgroundedAt: number, now: number, delayMs: number): boolean`: true when `now - backgroundedAt >= delayMs`, and also true when that difference is negative (clock went back)

- [ ] **Step 1: Write the failing tests** in `test/lock-rules.test.ts`: four failures leave no delay; the 5th gives 30 s; 6th 60 s; 7th 120 s; the 20th is capped at 1 h; `retryAfterMs` is `0` after `lockedUntil` passes; with `lockedUntil` set 10 h ahead (clock moved back) it returns exactly 1 h; `parseAttempts(null)` and `parseAttempts('{bad')` give `NO_ATTEMPTS`; `shouldLockOnReturn(1000, 31_000, 30_000)` is true, `(1000, 30_999, 30_000)` is false, `(5000, 1000, 30_000)` is true; `locksOnBackground(0)` true, `(30_000)` false.
- [ ] **Step 2:** Run `npx vitest run test/lock-rules.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** both modules to the signatures above.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5: Commit.** `git add src/lock/lockout.ts src/lock/auto-lock.ts test/lock-rules.test.ts && git commit -m "feat(mobile): wrong-PIN delays and auto-lock rules"`

---

### Task 4: Vault

**Files:**
- Create: `src/lock/vault.ts`, `test/lock-vault.test.ts`

**Interfaces:**
- Consumes: `crypto.ts` (Task 2), `lockout.ts` and `auto-lock.ts` (Task 3), `KeyValueStorage` from `src/auth/token-store.ts`.
- Produces in `vault.ts`:
  - `type BiometricStore = { available(): Promise<boolean>; save(valueB64: string): Promise<void>; read(): Promise<{ ok: true; value: string } | { ok: false; reason: 'cancelled' | 'unavailable' }>; remove(): Promise<void> }`
  - `type VaultDeps = { store: KeyValueStorage; bio: BiometricStore; randomBytes: RandomBytes; now: () => number; kdf?: KdfParams }`
  - `type PinResult = { ok: true; key: Uint8Array } | { ok: false; reason: 'wrong_pin' | 'locked_out' | 'invalid_pin'; retryAfterMs: number }`
  - `type BioResult = { ok: true; key: Uint8Array } | { ok: false; reason: 'cancelled' | 'unavailable' }`
  - `type BioState = 'off' | 'on' | 'broken'`
  - `createVault(deps: VaultDeps): Vault` with:
    `isEnabled(): Promise<boolean>`, `enable(pin: string): Promise<Uint8Array>`, `unlockWithPin(pin: string): Promise<PinResult>`, `unlockWithBiometrics(): Promise<BioResult>`, `changePin(oldPin: string, newPin: string): Promise<PinResult>`, `disable(pin: string): Promise<PinResult>`, `reset(): Promise<void>`, `bioState(): Promise<BioState>`, `bioAvailable(): Promise<boolean>`, `enableBiometrics(key: Uint8Array): Promise<boolean>`, `disableBiometrics(): Promise<void>`, `getAutoLockMs(): Promise<number>`, `setAutoLockMs(ms: number): Promise<void>`
- Storage layout (keys match `[A-Za-z0-9._-]`): `ow.lock.config` = one JSON `{v:1, autoLockMs, pinWrap, bio}` (written in a single `setItem`, so a kill mid-enable cannot leave half a lock); `ow.lock.attempts` = JSON `Attempts`.
- Rules: PIN must match `/^\d{6}$/` or the result is `invalid_pin` (not counted). Every PIN check, including `changePin` and `disable`, first returns `locked_out` while `retryAfterMs > 0`, records a failure on a wrong PIN (persisted before returning) and clears the counter on success. `unlockWithBiometrics` never touches the counter; when the biometric store reports `unavailable` it sets `bio` to `'broken'` in the config. `enableBiometrics` returns false (and leaves `bio` as is) when `bio.available()` is false or `save` throws. `disable` and `reset` remove the config, the attempts and the biometric copy; `reset` needs no PIN.

- [ ] **Step 1: Write the failing tests** in `test/lock-vault.test.ts`, with in-memory fakes for `store` and `bio`, a fake clock, and `kdf = { N: 16, r: 8, p: 1 }`:
  - `enable then unlockWithPin returns the same key`
  - `isEnabled is false before enable and after disable`
  - `five wrong PINs then the sixth attempt is locked_out with retryAfterMs 30000`, and the correct PIN during the delay is also `locked_out`
  - `after the delay the right PIN unlocks and resets the counter`
  - `the counter survives a new vault on the same storage` (restart)
  - `a clock set 10 hours back reports at most 1 hour`
  - `invalid_pin for '12345', '1234567', 'abcdef' and does not count`
  - `000123 does not unlock a vault enabled with 123000`
  - `changePin keeps the data key; the old PIN stops working`
  - `disable needs the right PIN and clears config, attempts and the biometric copy`
  - `reset clears everything without a PIN`
  - `enableBiometrics saves the key; unlockWithBiometrics returns it`
  - `a dead biometric copy: unlockWithBiometrics is unavailable, bioState is broken, PIN still unlocks`
  - `enableBiometrics returns false when biometrics are not available`
  - `setAutoLockMs rejects values outside AUTO_LOCK_CHOICES_MS`; the default is 30 s
- [ ] **Step 2:** Run `npx vitest run test/lock-vault.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `createVault` to the contract above.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5: Commit.** `git add src/lock/vault.ts test/lock-vault.test.ts && git commit -m "feat(mobile): lock vault for the wrapped data key"`

---

### Task 5: Lock controller

**Files:**
- Create: `src/lock/controller.ts`, `test/lock-controller.test.ts`

**Interfaces:**
- Consumes: `Vault` (Task 4), `shouldLockOnReturn`, `locksOnBackground` (Task 3).
- Produces in `controller.ts`:
  - `type LockStatus = 'loading' | 'off' | 'locked' | 'unlocked'`
  - `type LockState = { status: LockStatus; bio: BioState; bioAvailable: boolean; autoLockMs: number }`
  - `type AppStateSource = (onChange: (s: 'active' | 'background') => void) => () => void`
  - `createLockController(deps: { vault: Vault; appState: AppStateSource; now: () => number }): LockController`
  - `LockController`: `getState(): LockState`, `subscribe(l: () => void): () => void`, `init(): Promise<void>` (reads the vault: enabled means `locked`, else `off`; starts listening to app state), `dispose(): void`, `isLocked(): boolean` (true for `loading` and `locked`), `getDataKey(): Uint8Array | null`, `lockNow(): void` (zero-fills the key, then `locked`), `unlockWithPin(pin): Promise<PinResult>`, `unlockWithBiometrics(): Promise<BioResult>`, `enable(pin): Promise<void>` (ends `unlocked`), `disable(pin): Promise<PinResult>` (ends `off`), `changePin(oldPin, newPin): Promise<PinResult>`, `enableBiometrics(): Promise<boolean>`, `disableBiometrics(): Promise<void>`, `setAutoLockMs(ms): Promise<void>`, `reset(): Promise<void>` (vault reset, key zeroed, ends `off`)
- Rules: on `'background'` record `now()`; if `locksOnBackground(autoLockMs)` lock right away. On `'active'` lock when `shouldLockOnReturn(backgroundedAt, now(), autoLockMs)`. Both events only act when the status is `unlocked`. `enableBiometrics` uses the in-memory key and returns false when locked. After a `broken` biometric read the state's `bio` is `'broken'`.

- [ ] **Step 1: Write the failing tests** in `test/lock-controller.test.ts` with a real vault over in-memory fakes and a manual `appState` source:
  - `init with no lock gives off; with a lock gives locked (cold start is locked)`
  - `isLocked is true while loading and locked, false when off or unlocked`
  - `unlockWithPin success gives unlocked and a data key; wrong PIN stays locked`
  - `background for 31 s with the 30 s default locks on return; 29 s does not`
  - `immediate locks on the background event itself`
  - `a clock that went backwards locks on return`
  - `lockNow zero-fills the key bytes that were handed out`
  - `lock enabled while signed out: init still gives locked` (the controller knows nothing about accounts)
  - `reset from locked ends off with no key, without a PIN`
  - `disable with the wrong PIN keeps the lock; with the right PIN ends off`
  - `app state events are ignored while off`
  - `subscribe is notified on each transition and unsubscribes`
- [ ] **Step 2:** Run `npx vitest run test/lock-controller.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the controller. Keep React and `react-native` out of the file.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5: Commit.** `git add src/lock/controller.ts test/lock-controller.test.ts && git commit -m "feat(mobile): lock controller with auto-lock"`

---

### Task 6: Native wiring, provider, sync gate

**Files:**
- Create: `src/lock/vault-native.ts`, `src/lock/LockProvider.tsx`, `src/lock/screen-capture.ts`
- Modify: `app/_layout.tsx`, `src/auth/session.ts` (the `shouldSync` callback and one new `useLock()` read), `src/sync/native-sources.ts` (add `subscribeAppStateChange`)

**Interfaces:**
- Consumes: `createVault`, `createLockController` (Tasks 4, 5), `secureStorage` (`src/auth/secure-storage.ts`).
- Produces:
  - `vault-native.ts`: `nativeVault: Vault` built from `secureStorage`, `getRandomBytes` from `expo-crypto`, `Date.now`, and a `BiometricStore` over `expo-secure-store` using `requireAuthentication: true` and `authenticationPrompt` (Polish copy, key `lock.biometricPrompt`); `available()` is `SecureStore.canUseBiometricAuthentication()`; a read that throws because the user cancelled maps to `'cancelled'`, any other throw to `'unavailable'`
  - `native-sources.ts`: `subscribeAppStateChange: AppStateSource` (maps `AppState` `'active'` to `'active'`, `'background'` to `'background'`, ignores `'inactive'`)
  - `LockProvider.tsx`: `LockProvider({ children })` creates the controller once, calls `init()`, disposes on unmount; `useLock(): LockApi` where `LockApi = LockState & Omit<LockController, 'getState' | 'subscribe' | 'init' | 'dispose'>`, rerendering through `useSyncExternalStore`. Throws outside the provider like `useSession`.
  - `screen-capture.ts`: `setSecureWindow(on: boolean): void` (`preventScreenCaptureAsync` / `allowScreenCaptureAsync` with the key `'ow-lock'`, errors swallowed). `LockProvider` calls it with `status !== 'off'` whenever the status changes.
- Wiring: in `app/_layout.tsx`, `LockProvider` wraps `SessionProvider`. In `session.ts`, `SessionProvider` reads `const lock = useLock()` and `shouldSync` becomes `() => !tooOldRef.current && !lockRef.current.isLocked()` (keep a ref to the latest `lock` so the callback does not go stale). A new `SyncOnUnlock` component in `_layout.tsx` calls `engine?.syncNow()` when the status changes to `unlocked` and an engine exists.

- [ ] **Step 1: Write a failing rntest** `src/lock/LockProvider.rntest.tsx`: with `vault-native` mocked to a vault over a memory store, render a probe inside `LockProvider`; assert it shows `loading` first and `locked` after init when a lock is stored, and `off` when none is. Mock `./screen-capture` and assert `setSecureWindow(true)` was called for the locked case and `false` for off.
- [ ] **Step 2:** Run `npx jest src/lock/LockProvider.rntest.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the files and edits above.
- [ ] **Step 4:** Run `npx jest src/lock && npx vitest run && npm run typecheck`. Expected: all PASS, no type errors (`session.test.ts` must still pass: it does not render `SessionProvider`).
- [ ] **Step 5: Commit.** `git add src/lock src/sync/native-sources.ts src/auth/session.ts app/_layout.tsx && git commit -m "feat(mobile): lock provider, secure window and sync pause while locked"`

---

### Task 7: Lock screen and PIN pad

**Files:**
- Create: `src/lock/PinPad.tsx`, `src/lock/LockGate.tsx`, `src/lock/LockGate.rntest.tsx`
- Modify: `app/_layout.tsx` (render `<LockGate />` inside `SessionProvider`, after `NotificationTapHandler`), `src/i18n/pl.json`

**Interfaces:**
- Consumes: `useLock()` (Task 6), `useSession().signOut` (existing).
- Produces:
  - `PinPad({ onComplete, disabled, error, testID }: { onComplete: (pin: string) => void; disabled?: boolean; error?: string | null; testID?: string })`: six dots, a 0-9 keypad and a backspace key. Calls `onComplete` once when the sixth digit is entered, then clears itself. Each key has `testID` `pin-key-<digit>`, `pin-key-back`.
  - `LockGate()`: a RN `Modal` (`visible` while the status is `loading` or `locked`, `animationType="none"`, `statusBarTranslucent`, `onRequestClose` does nothing so Back cannot dismiss it) with the theme background. `loading` shows a blank cover. `locked` shows the title, `PinPad`, a "Use fingerprint" button (only when `bio === 'on'`; it also fires once automatically when the gate appears), the delay message while `retryAfterMs > 0` (a one-second countdown; the keypad is disabled meanwhile), and a "Forgot PIN" text button.
  - Forgot PIN: a `Dialog` with the warning and two buttons. Confirm runs `await signOut({ force: true })` (if there is an account; `useSession().account !== null`), then `await lock.reset()`. Cancel closes it.
- Strings to add to `pl.json` under a new top-level `lock` object: `title` "Odblokuj OwnWeigh"; `biometricPrompt` "Odblokuj OwnWeigh"; `useBiometrics` "Użyj odcisku palca lub twarzy"; `wrongPin` "Nieprawidłowy PIN"; `tryAgainIn` "Spróbuj ponownie za {{seconds}} s"; `forgot` "Nie pamiętam PIN-u"; `forgotTitle` "Zresetować blokadę?"; `forgotBody` "Nie ma sposobu na odzyskanie PIN-u. Wylogujemy Cię i usuniemy dane z tego telefonu, w tym zdjęcia. Zmiany, które nie zostały jeszcze wysłane na serwer, przepadną. Po zalogowaniu pobierzemy wszystko z serwera."; `forgotConfirm` "Wyloguj i usuń dane"; `cancel` "Anuluj".

- [ ] **Step 1: Write failing rntests** in `LockGate.rntest.tsx` (mock `./LockProvider`'s `useLock` and `../auth/session`'s `useSession`, as `PhotosSettingsScreen.rntest.tsx` mocks its dependencies):
  - `renders nothing visible when the status is off or unlocked`
  - `entering six digits calls unlockWithPin once with the digits as a string` (including `'000123'`)
  - `a wrong_pin result shows lock.wrongPin and the pad clears`
  - `a locked_out result with retryAfterMs 30000 shows lock.tryAgainIn and disables the keys`
  - `the fingerprint button shows only when bio is on, and calls unlockWithBiometrics`
  - `forgot PIN confirm calls signOut({force:true}) then reset; with no account it only calls reset`
- [ ] **Step 2:** Run `npx jest src/lock/LockGate.rntest.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `PinPad`, `LockGate`, the strings and the layout edit. Reuse `Dialog` from `src/ui/Dialog.tsx` and `useAppTheme`.
- [ ] **Step 4:** Run `npx jest src/lock && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.** `git add src/lock src/i18n/pl.json app/_layout.tsx && git commit -m "feat(mobile): lock screen with PIN pad, biometrics and forgot PIN"`

---

### Task 8: Security screen

**Files:**
- Create: `src/features/you/SecurityScreen.tsx`, `src/features/you/SecurityScreen.rntest.tsx`, `app/you/security.tsx`
- Modify: `src/features/you/YouScreen.tsx` (new row `{ key: 'security', icon: 'lock-outline', href: '/you/security', hint: 'securityHint' }`, placed before `account`), `src/i18n/pl.json`

**Interfaces:**
- Consumes: `useLock()` (Task 6), `PinPad` (Task 7), `Dialog`.
- Produces: `SecurityScreen()` with these states and actions:
  - Lock off: a "Włącz blokadę" button. Opens a PIN setup dialog: enter a new PIN, then enter it again; a mismatch shows `you.security.pinMismatch` and restarts. On match calls `lock.enable(pin)`, then offers biometrics if `bioAvailable`.
  - Lock on: rows for "Odcisk palca / twarz" (switch; on calls `lock.enableBiometrics()`, off calls `lock.disableBiometrics()`; when `bio === 'broken'` the row shows `you.security.bioBroken` and the switch re-enables), "Automatyczna blokada" (a `PickerField`-style choice of the four delays; `lock.setAutoLockMs`), "Zmień PIN" (old PIN, new PIN twice; `lock.changePin`; a `wrong_pin` or `locked_out` result shows the message and the delay), "Wyłącz blokadę" (asks for the PIN, `lock.disable(pin)`, with the same error handling).
  - A hint line that is **truthful for step 1**: that the lock hides the app, that screenshots and the app switcher preview are off while it is on, and nothing about encryption.
- Strings under `you.list`: `security` "Blokada aplikacji", `securityHint` "PIN i odcisk palca". Under a new `you.security` object: `title` "Blokada aplikacji"; `hint` "Blokada zasłania aplikację przed osobami, które mają Twój odblokowany telefon. Gdy jest włączona, zrzuty ekranu i podgląd w ostatnich aplikacjach są wyłączone."; `enable` "Włącz blokadę"; `newPin` "Wpisz nowy PIN (6 cyfr)"; `repeatPin` "Powtórz PIN"; `pinMismatch` "PIN-y się różnią. Spróbuj jeszcze raz."; `biometrics` "Odcisk palca lub twarz"; `bioBroken` "Dane biometryczne telefonu się zmieniły. Włącz ponownie, aby ich używać."; `autoLock` "Automatyczna blokada"; `autoLockImmediately` "Od razu"; `autoLock30` "Po 30 sekundach"; `autoLock60` "Po minucie"; `autoLock300` "Po 5 minutach"; `changePin` "Zmień PIN"; `currentPin` "Wpisz obecny PIN"; `disable` "Wyłącz blokadę"; `disableBody` "Wpisz PIN, aby wyłączyć blokadę."; `wrongPin` "Nieprawidłowy PIN"; `tryAgainIn` "Spróbuj ponownie za {{seconds}} s".

- [ ] **Step 1: Write failing rntests** in `SecurityScreen.rntest.tsx` (mock `useLock`): lock off shows only the enable button; setting a PIN with matching entries calls `enable` with the digits; mismatched entries call nothing and show `you.security.pinMismatch`; lock on shows the four rows; the biometric switch calls `enableBiometrics` / `disableBiometrics`; with `bio: 'broken'` the broken hint shows; choosing "Od razu" calls `setAutoLockMs(0)`; disabling with a wrong PIN shows `you.security.wrongPin` and does not call anything else; no rendered string contains the word "szyfr" (no encryption claim in step 1).
- [ ] **Step 2:** Run `npx jest src/features/you/SecurityScreen.rntest.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the screen, the route file (`export default function SecurityRoute() { return <SecurityScreen />; }`), the You row and the strings. Follow `LanguageScreen.tsx` for layout.
- [ ] **Step 4:** Run `npx jest && npx vitest run && npm run typecheck && npx prettier --check src app test`. Expected: all PASS.
- [ ] **Step 5: Commit.** `git add src app && git commit -m "feat(mobile): security screen for the app lock"`

---

### Task 9: Device check and notes

**Files:**
- Modify: `docs/brainstorm.md` (a line under the 2026-12-08 app-lock row: step 1 done, with the measured scrypt time and device from Task 2), `docs/superpowers/specs/2026-12-08-app-lock-design.md` (status: approved; add the decisions from this plan's "Decisions" list)

- [ ] **Step 1:** Build and install a dev build on a real phone: `npm run android`. Check each item and write down any failure:
  - Turn the lock on with a PIN; lock screen appears on the next cold start, before any data is visible.
  - Right PIN unlocks; 5 wrong PINs give a 30 s wait; force-stopping the app during the wait keeps it.
  - Fingerprint unlocks; enrolling a new fingerprint makes it fall back to the PIN and the Security screen shows the broken hint; re-enabling works.
  - Auto-lock at 30 s: home out and back after 10 s stays open, after 40 s locks. "Od razu" locks as soon as the app leaves.
  - The app switcher shows no preview; a screenshot is refused.
  - With a log sheet open (weight form), lock and unlock: the lock screen covers the sheet, and the sheet is still there after unlocking.
  - With "Od razu", take a progress photo with the camera and finish saving it: note what happens (Review Focus: the app is backgrounded by the camera).
  - Locked: a due reminder still fires; tapping it shows the lock screen, then the target screen. Sync does not run while locked (no status change) and runs right after unlock.
  - Forgot PIN: warns, signs out, wipes, and the lock is off afterwards. Signed out with the lock on: the lock still shows; Forgot PIN clears it.
  - Turn the lock off with the PIN.
- [ ] **Step 2:** Run `bash scripts/audit-apk.sh` on a production build (`npm run build:apk`) if the Android SDK is available. Expected: no complaint about the biometric permissions.
- [ ] **Step 3: Commit.** `git add ../../docs && git commit -m "docs: app lock step 1 done"`

---

## Self-review

- **Spec coverage:** PIN, set twice (Task 8); biometrics and the "broken" fallback (Tasks 4, 6, 8); delays that survive restarts (Tasks 3, 4); four auto-lock choices, default 30 s, cold start locked (Tasks 3, 5); recents hidden (Task 6); sync paused, reminders untouched, tap shows the lock first (Tasks 6, 7, 9); Forgot PIN (Task 7); disable needs PIN (Tasks 4, 8); sign-out and delete-account untouched (no task changes them); permissions and audit script (Task 1); no encryption claims (Task 8). The spec's "database closed while locked" is deferred to step 3, noted in Decisions.
- **Types:** `PinResult`, `BioResult`, `BioState`, `Vault`, `LockController`, `LockState`, `AppStateSource` are defined once (Tasks 4, 5) and used by name in Tasks 6 to 8.
- **Proportion:** nine tasks, one module per task, signatures and test names rather than bodies.
