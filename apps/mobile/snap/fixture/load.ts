/**
 * Loads the snapshot fixture into the ow-snap stack as SNAP_USER, through the same sync API the
 * app uses. Run: pnpm --dir apps/mobile exec tsx snap/fixture/load.ts
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, PUSH_MAX_RECORDS } from '@ow/shared';
import type { MeResponse, PushResponse } from '@ow/shared';
import { buildFixture } from './build-fixture';

const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8080';
const SERVER = process.env.SERVER_URL ?? 'http://localhost:3000';
const USER = process.env.SNAP_USER ?? 'alice';
const PASSWORD = process.env.SNAP_PASSWORD ?? 'dev-password';
/**
 * A second dev user to share with. Only outgoing: a share coming back would add a person switcher
 * to Dziś, Wykresy and Oś czasu and move every shot there.
 */
const OTHER_USER = 'bob';
const NOW = Date.parse(process.env.SNAP_NOW_ISO ?? '2026-06-15T10:00:00+02:00');

async function token(username = USER): Promise<string> {
  const res = await fetch(`${KEYCLOAK}/realms/ownweigh/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'ownweigh-app',
      username,
      password: PASSWORD,
      scope: 'openid profile email groups',
    }),
  });
  if (!res.ok) throw new Error(`token: HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function me(auth: Record<string, string>): Promise<MeResponse> {
  const res = await fetch(`${SERVER}/api/me`, { headers: auth });
  if (!res.ok) throw new Error(`/api/me: HTTP ${res.status}`);
  return (await res.json()) as MeResponse;
}

async function share(
  auth: Record<string, string>,
  recipientId: string,
  categories: readonly string[],
): Promise<void> {
  const res = await fetch(`${SERVER}/api/shares`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ recipientId, categories }),
  });
  if (!res.ok) throw new Error(`share: HTTP ${res.status} ${await res.text()}`);
}

async function main(): Promise<void> {
  const auth = { authorization: `Bearer ${await token()}` };
  const self = await me(auth);

  const { records, photoIds } = buildFixture(self.id, NOW);
  for (let i = 0; i < records.length; i += PUSH_MAX_RECORDS) {
    const batch = records.slice(i, i + PUSH_MAX_RECORDS);
    const res = await fetch(`${SERVER}/api/sync/push`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ records: batch }),
    });
    if (!res.ok) throw new Error(`push: HTTP ${res.status} ${await res.text()}`);
    const { results } = (await res.json()) as PushResponse;
    const bad = results.filter((r) => r.status !== 'accepted');
    if (bad.length > 0) throw new Error(`push: not accepted: ${JSON.stringify(bad.slice(0, 5))}`);
  }

  const jpeg = readFileSync(fileURLToPath(new URL('./placeholder.jpg', import.meta.url)));
  for (const id of photoIds) {
    const res = await fetch(`${SERVER}/api/photos/${id}`, {
      method: 'PUT',
      headers: { ...auth, 'content-type': 'image/jpeg' },
      body: jpeg,
    });
    if (!res.ok) throw new Error(`photo ${id}: HTTP ${res.status} ${await res.text()}`);
  }

  // Every category, so the categories line on Udostępnianie wraps.
  const otherAuth = { authorization: `Bearer ${await token(OTHER_USER)}` };
  const other = await me(otherAuth);
  await share(auth, other.id, CATEGORIES);

  console.log(`fixture: ${records.length} records, ${photoIds.length} photos, 1 share`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
