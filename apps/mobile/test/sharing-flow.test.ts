import { describe, expect, it, vi } from 'vitest';
import { CATEGORIES, newId, type ShareDto } from '@ow/shared';
import { ApiError, OfflineError } from '../src/api/errors';
import {
  addShareFlow,
  countLiveRowsByOwner,
  DEFAULT_SHARE_CATEGORIES,
} from '../src/features/sharing/share-flow';
import { makeTestDb } from './helpers/test-db';
import { seedWeights } from '../src/features/charts/dev-seed';
import { eq } from 'drizzle-orm';
import { weightEntries } from '../src/db/schema';
import pl from '../src/i18n/pl.json';

const BOB = '0190a000-0000-7000-8000-000000000001';
const share: ShareDto = {
  id: '0190a000-0000-7000-8000-0000000000aa',
  recipientId: BOB,
  recipientDisplayName: 'Bob',
  categories: ['weight'],
  createdAt: 1,
  updatedAt: 1,
};

function fakeApi(over: Record<string, unknown> = {}) {
  return {
    lookupUser: vi.fn(async () => ({ id: BOB, displayName: 'Bob' })),
    createShare: vi.fn(async () => share),
    ...over,
  } as never;
}

describe('addShareFlow', () => {
  it('returns the share on success, with a normalised email', async () => {
    const api = fakeApi();
    const r = await addShareFlow(api, '  Bob@Example.COM ', ['weight']);
    expect(r).toEqual({ ok: true, share });
    expect((api as { lookupUser: ReturnType<typeof vi.fn> }).lookupUser).toHaveBeenCalledWith(
      'bob@example.com',
    );
    expect((api as { createShare: ReturnType<typeof vi.fn> }).createShare).toHaveBeenCalledWith({
      recipientId: BOB,
      categories: ['weight'],
    });
  });
  it('passes through USER_NOT_FOUND and does not create', async () => {
    const api = fakeApi({
      lookupUser: async () => {
        throw new ApiError('USER_NOT_FOUND', 404);
      },
    });
    expect(await addShareFlow(api, 'x@y.z', ['weight'])).toEqual({
      ok: false,
      code: 'USER_NOT_FOUND',
    });
    expect((api as { createShare: ReturnType<typeof vi.fn> }).createShare).not.toHaveBeenCalled();
  });
  it('passes through CANNOT_SHARE_WITH_SELF from the server', async () => {
    const api = fakeApi({
      createShare: async () => {
        throw new ApiError('CANNOT_SHARE_WITH_SELF', 400);
      },
    });
    expect(await addShareFlow(api, 'me@y.z', ['weight'])).toEqual({
      ok: false,
      code: 'CANNOT_SHARE_WITH_SELF',
    });
  });
  it('maps OfflineError to offline', async () => {
    const api = fakeApi({
      lookupUser: async () => {
        throw new OfflineError();
      },
    });
    expect(await addShareFlow(api, 'x@y.z', ['weight'])).toEqual({ ok: false, code: 'offline' });
  });
  it('rethrows unknown errors', async () => {
    const api = fakeApi({
      lookupUser: async () => {
        throw new Error('boom');
      },
    });
    await expect(addShareFlow(api, 'x@y.z', ['weight'])).rejects.toThrow('boom');
  });
});

describe('countLiveRowsByOwner', () => {
  it('counts live rows per owner, ignoring tombstones', () => {
    const db = makeTestDb();
    const me = newId();
    const alice = newId();
    seedWeights(db, me, Date.UTC(2026, 11, 7));
    seedWeights(db, alice, Date.UTC(2026, 11, 7));
    db.update(weightEntries).set({ deletedAt: 5 }).where(eq(weightEntries.ownerId, alice)).run();
    const counts = countLiveRowsByOwner(db);
    expect(counts).toEqual([{ ownerId: me, rows: 30 }]);
  });
});

describe('share categories', () => {
  it('new share defaults to weight only; photos is not preselected', () => {
    expect(DEFAULT_SHARE_CATEGORIES).toEqual(['weight']);
    expect(CATEGORIES).toContain('photos');
  });

  it('every category has a Polish label, and photos has a hint', () => {
    for (const c of CATEGORIES) {
      expect(pl.sharing.categories[c]).toEqual(expect.any(String));
      expect(pl.sharing.categories[c]).not.toBe('');
    }
    expect(pl.sharing.categories.photosHint).toEqual(expect.any(String));
  });
});
