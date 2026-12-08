# OwnWeigh

A self-hosted, privacy-first weight and medication tracker: an Android app (Expo) and a small NestJS server you run yourself, with no telemetry and no third-party cloud services.

See [docs/](docs/) for the product notes, design and plan.

## Self-hosting

The server is a single Docker image (Node 24, SQLite in `/data`, runs as the non-root `node` user). Build it from the repository root:

```sh
docker build -f apps/server/Dockerfile -t ownweigh-server .
```

Or pull the image CI publishes to GitHub Container Registry (amd64 and arm64) and use `image: ghcr.io/<owner>/ownweigh-server:latest` (or a pinned `:1.2.3`) in the compose file. Pushes to `main` publish `:main`; a `v1.2.3` tag publishes `:1.2.3`, `:1.2` and `:latest` (see [`.github/workflows/server-image.yml`](.github/workflows/server-image.yml)). If the package is private, log in once on the server with a GitHub token that has `read:packages`: `docker login ghcr.io -u <user>`.

Then copy [`.env.example`](.env.example) to `.env` (`cp .env.example .env`) and fill it in, adapt [`docker-compose.example.yml`](docker-compose.example.yml) (it loads `.env` via `env_file`) and run it behind an HTTPS reverse proxy.

### Configuration

| Variable              | Required | Default    | Meaning                                                                                                                                                                                                                  |
| --------------------- | -------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OIDC_ISSUER`         | yes      |            | Issuer URL of your OIDC provider (discovery is `<issuer>/.well-known/openid-configuration`).                                                                                                                             |
| `OIDC_CLIENT_ID`      | yes      |            | Client ID of the public client the app uses.                                                                                                                                                                             |
| `OIDC_AUDIENCE`       | no       |            | If set, the access token's `aud` must contain it. (Without it, `azp` or `aud` must match `OIDC_CLIENT_ID`.)                                                                                                              |
| `OIDC_REQUIRED_GROUP` | no       |            | If set, only users whose groups claim contains this value may use the server.                                                                                                                                            |
| `OIDC_GROUPS_CLAIM`   | no       | `groups`   | Name of the claim that lists the user's groups.                                                                                                                                                                          |
| `PUBLIC_URL`          | yes      |            | The public HTTPS URL users enter in the app. Also listed as the server in the Swagger document at `/api/docs`.                                                                                                           |
| `PORT`                | no       | `3000`     | Port the server listens on.                                                                                                                                                                                              |
| `LOG_LEVEL`           | no       | `log`      | `error`, `warn`, `log` or `debug`. Logs never contain tokens or health data.                                                                                                                                             |
| `DATA_DIR`            | no       | `/data`    | Where the SQLite database and the `photos/` folder live (the image declares `/data` as a volume).                                                                                                                        |
| `PHOTO_MAX_BYTES`     | no       | `10485760` | Largest progress photo the server accepts, in bytes (10 MiB). Larger uploads get 413.                                                                                                                                    |
| `MIN_APP_VERSION`     | no       | `0.1.0`    | Oldest app version allowed; older apps are asked to update.                                                                                                                                                              |
| `BODY_LIMIT`          | no       | `2mb`      | Maximum request body size.                                                                                                                                                                                               |
| `TRUST_PROXY`         | no       | unset      | Express `trust proxy`: `true`/`false`, a hop count (`1`) or a preset (`loopback`). Set it behind a reverse proxy so per-IP rate limiting sees the real client address. Leave unset if clients reach the server directly. |

### JWT access tokens are required

The server verifies the access token locally against the provider's JWKS, so the provider must issue **JWT access tokens** (not opaque ones). It checks signature, `iss`, `exp`, the audience (`aud` or `azp`) and the optional group.

- **Keycloak:** JWT by default. Add a "Group Membership" mapper (claim `groups`, full path off) to the client's access token if you use `OIDC_REQUIRED_GROUP`.
- **Authentik:** JWT by default. Add the `groups` scope mapping to the provider if you use `OIDC_REQUIRED_GROUP`.
- **Zitadel:** set the application's auth token type to "JWT" (the default is Bearer/opaque for some app types).
- **Pocket ID:** JWT by default.
- **Authelia:** configure the client with `access_token_signed_response_alg: RS256` (or another signing algorithm) so it issues JWT access tokens.

### OIDC client setup

Create a **public** client (no secret) with authorization-code flow and **PKCE `S256`**, and register the redirect URI `ownweigh://auth/callback`. The app requests the scopes `openid profile email offline_access` (plus `groups` when you set `OIDC_REQUIRED_GROUP`), so allow refresh tokens / offline access. Set `OIDC_ISSUER` and `OIDC_CLIENT_ID` to match.

### Reverse proxy (Caddy)

```caddyfile
weight.example.com {
	reverse_proxy server:3000
}
```

Caddy obtains the certificate automatically. When the proxy sits in front of the server, set `TRUST_PROXY=1`.

### Sharing and email addresses

Sharing looks people up by email address, so it relies on your OIDC provider verifying email addresses. The server ignores an `email` claim that the provider marks as unverified (`email_verified: false`).

### Backups

Data is one SQLite database in `/data` (`ownweigh.db`) plus the progress photos in `/data/photos`. **Back up both.** `scripts/backup.cjs` copies only the database, so also copy the photo folder (for example `docker cp <container>:/data/photos .`). Photo files are only ever renamed into place, so copying them while the server runs is safe. After a restore, phones re-upload the photos they still hold.

Take a consistent online copy of the database with the bundled script (replace `<container>` with your container name; the copy lands in the volume and is safe to take while the server runs):

```sh
docker exec <container> node scripts/backup.cjs
```

Then copy `backup.db` out of the volume (`docker cp <container>:/data/backup.db .`) to wherever your backups live, and delete it from the volume. (Adjust the paths if you changed `DATA_DIR`; the script also accepts `<src.db> <dest.db>`.)

To restore, stop the server, put the backup file in place as `/data/ownweigh.db`, and start it again. The script gives every backup a fresh instance id, so phones notice that the database changed and resync automatically. A raw file or volume copy made any other way keeps the old id, so phones that are ahead of it would not resync. After restoring such a copy, and with the server stopped, run `node scripts/backup.cjs --rotate-only /data/ownweigh.db` (for example with `docker run --rm -v <volume>:/data <image> node scripts/backup.cjs --rotate-only /data/ownweigh.db`).

## Development

Requirements: Docker, Node 24, pnpm 12, `curl` and `jq`.

```sh
pnpm install
mkdir -p data    # bind-mounted into the server; must be writable by uid 1000
docker compose -f docker-compose.dev.yml up -d --build
```

This starts a dev Keycloak (realm `ownweigh`, imported from `dev/keycloak/`) on `127.0.0.1:8080` and the server on `localhost:3000` (host networking, so it reaches Keycloak at `localhost:8080`; this also means the dev server on port 3000 is reachable from your LAN, so do not run it on an untrusted network). Dev users `alice`, `bob` (in group `ow-users`) and `carol` (not in the group), all with password `dev-password`; admin console login `admin` / `admin`. The Keycloak realm is not persisted, but the dev users have fixed IDs, so the server's `./data` stays consistent across restarts.

For the Android emulator, forward both ports so `localhost` works inside it:

```sh
adb reverse tcp:3000 tcp:3000
adb reverse tcp:8080 tcp:8080
```

In the app, use `http://localhost:3000` as the server URL.

Smoke test (stack must be up): `./scripts/smoke.sh` pushes a weight entry, shares it between two users, revokes the share and checks the group restriction. It prints `SMOKE OK` on success. `./scripts/dev-token.sh alice` prints an access token for manual `curl` calls.

Checks: `pnpm typecheck && pnpm lint && pnpm test`.

## Building the APK

> ⚠️ **The app id** (`pl.ownweigh.app`, set in `apps/mobile/app.config.ts`) must not change once a release APK with real data is installed. Android treats a new id as a new app, and local data and reminders stay with the old one.

The development variant (`APP_VARIANT=development`, the default) uses the id `<appId>.dev` and allows plain HTTP. The production variant (`APP_VARIANT=production`) requires HTTPS.

## Building and installing

Needs the Android SDK (`ANDROID_HOME`, with build-tools and `apksigner`), a JDK and `adb`.

### 1. Make a keystore (once, outside the repo)

```sh
keytool -genkeypair -v -storetype PKCS12 -keystore ~/ownweigh-release.keystore \
  -alias ownweigh -keyalg RSA -keysize 4096 -validity 36500
```

Keep it somewhere that is not a git checkout. `*.keystore` and `*.jks` are gitignored as a safety net only.

> **Back up the keystore file and its password** (for example in a password manager). Android only accepts an update signed with the same key. If you lose it, the only way forward is to uninstall the app, which **wipes the local data** on the phone.

### 2. Tell Gradle where it is

Add four keys to `~/.gradle/gradle.properties` (not to the repo), then `chmod 600 ~/.gradle/gradle.properties`:

```properties
OW_KEYSTORE_PATH=/absolute/path/to/ownweigh-release.keystore
OW_KEYSTORE_PASSWORD=...
OW_KEY_ALIAS=ownweigh
OW_KEY_PASSWORD=...
```

Environment variables with the same names work too. Debug builds and the development variant need none of them. A release build with a missing key fails with a message listing the missing names.

### 3. Build, audit, install

```sh
pnpm --filter mobile build:apk
apps/mobile/scripts/audit-apk.sh apps/mobile/android/app/build/outputs/apk/release/app-release.apk
adb install -r apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

`build:apk` regenerates the gitignored `apps/mobile/android` from scratch (`expo prebuild --clean`) in the production variant. The audit prints `AUDIT OK` for the release APK. It fails if any class of Firebase, Sentry, expo-updates or the Google ads SDK is defined in a dex file (judged with `dexdump`, so dangling references do not count), if the string `clients3.google.com` appears, if cleartext traffic is not explicitly off or a network security config is set, if the APK requests a permission outside the allow-list, if it is signed with the debug certificate, or if the embedded app config is not the production variant. Unparseable tool output fails the audit rather than passing it.

The production build refuses `http://` server URLs, so point it at an HTTPS server (your real one, or a dev server behind Caddy with internal TLS).

### Releases from CI (Obtainium)

[`.github/workflows/mobile-apk.yml`](.github/workflows/mobile-apk.yml) does the same build, audit and signing on GitHub. Push a tag (`git tag v1.2.3 && git push origin v1.2.3`) and it attaches `ownweigh-1.2.3.apk` (and its SHA-256) to a GitHub Release. The tag sets `versionName` 1.2.3 and `versionCode` 1002003 (`major*1000000 + minor*1000 + patch`), so every newer tag installs as an update; keep minor and patch below 1000. A manual run of the workflow builds a test APK as a workflow artifact, with no release.

It needs four repository secrets, from the same keystore as local builds (an APK signed with another key cannot update the installed app): `OW_KEYSTORE_BASE64` (`base64 -w0 ~/ownweigh-release.keystore`), `OW_KEYSTORE_PASSWORD`, `OW_KEY_ALIAS` and `OW_KEY_PASSWORD`.

In Obtainium, add the repository URL as a GitHub source. For a private repository, give Obtainium a GitHub token with read access to its contents.

### What the app lock encrypts

While the app lock is on, the photo files and the local database (weights, measurements, medications, photo metadata) on the phone are encrypted with a key protected by the PIN: photos with AES-256-GCM, the database with SQLCipher. The database is closed while the app is locked. Decrypted copies used for display, and cached export files, are deleted when the app locks, when it starts and at sign-out. Not encrypted: the server's copies of everything. Turning the lock on or off rewrites the files; the old copies are deleted, but flash storage may keep deleted bytes until they are overwritten. While the app is unlocked, the database key also sits in the app's memory as text, which cannot be wiped. The picker's and camera's own originals sit in the app cache in plaintext until the app has re-encoded and deleted them, which takes seconds; a crash in that window can leave one behind.

### What is stripped from the release APK

- **Firebase**: `expo-notifications` depends on Firebase Cloud Messaging, but the app only schedules local notifications. `plugins/withNoFirebase.js` (both variants) excludes `com.google.firebase` and `play-services-cloud-messaging` from Gradle, removes the FCM service, receiver and provider from the manifest, and adds narrow R8 `-dontwarn` rules. No `google-services.json` is used.
- **Unused permissions** (production only, `blockedPermissions` in `apps/mobile/app.config.ts`): Wi-Fi state, biometrics and fingerprint, the install-referrer service, and the launcher-badge permissions pulled in by libraries. If a feature needs one later (for example fingerprint unlock), remove its entry from `blockedPermissions` and add it to the allow-list in `apps/mobile/scripts/audit-apk.sh`.
