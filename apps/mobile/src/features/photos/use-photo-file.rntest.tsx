import { act, useSyncExternalStore as mockUseSyncExternalStore } from 'react';
import { Text } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { applyIncoming, insertOwn } from '../../db/repo';
import { makeTestDb } from '../../../test/helpers/test-db';
import { makeMemoryPhotoFs, makeMemoryViewStore } from '../../../test/helpers/photo-fs';
import { OfflineError } from '../../api/errors';
import type { LockStatus } from '../../lock/controller';
import { createEncryptedPhotoFs } from './encrypted-photo-fs';
import { nobleAes } from './photo-cipher';
import type { PhotoRef } from './ensure-file';
import { usePhotoFile } from './use-photo-file';

const mockMe = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const OTHER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
const mockListeners = new Set<() => void>();
const mockDownload = jest.fn<Promise<Uint8Array | null>, [string]>();
const mockSession: { current: Record<string, unknown> } = { current: {} };
jest.mock('../../auth/session', () => ({ useSession: () => mockSession.current }));
const mockLock = { status: 'off' as LockStatus, viewsEpoch: 0, listeners: new Set<() => void>() };
jest.mock('../../lock/LockProvider', () => {
  const subscribe = (l: () => void) => {
    mockLock.listeners.add(l);
    return () => mockLock.listeners.delete(l);
  };
  return {
    useLock: () => ({
      status: mockUseSyncExternalStore(subscribe, () => mockLock.status),
      viewsEpoch: mockUseSyncExternalStore(subscribe, () => mockLock.viewsEpoch),
    }),
  };
});

const KEY = new Uint8Array(32).fill(7);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xd9]);

/**
 * The encrypting fs over memory stores, keyed by the mocked lock status. Each purge (as on lock) bumps
 * the view uri, so a stale uri from before the lock is told apart from a fresh one.
 */
function makeLockedFs() {
  const store = makeMemoryViewStore();
  let generation = 0;
  const views = {
    ...store,
    uri: (name: string) => `${store.uri(name)}#${generation}`,
    clear: () => {
      store.clear();
      generation++;
    },
  };
  const fs = createEncryptedPhotoFs({
    inner: makeMemoryPhotoFs(),
    mode: () => (mockLock.status === 'unlocked' ? { kind: 'key', key: KEY } : { kind: 'locked' }),
    aes: nobleAes,
    randomBytes: (n) => new Uint8Array(n).fill(3),
    views,
  });
  /** Locks (purging the view files, as LockProvider does) or unlocks. */
  const setLock = (status: LockStatus) => {
    if (status === 'locked') views.clear();
    mockLock.status = status;
    act(() => {
      for (const l of [...mockLock.listeners]) l();
    });
  };
  /** A purge while unlocked (the app went to the background), published on return as a new epoch. */
  const purgeViews = () => {
    views.clear();
    mockLock.viewsEpoch++;
    act(() => {
      for (const l of [...mockLock.listeners]) l();
    });
  };
  return { fs, setLock, purgeViews };
}

function UriProbe({ photo }: { photo: PhotoRef }) {
  const s = usePhotoFile(photo);
  return <Text testID="status">{s.state === 'ready' ? `ready ${s.uri}` : s.state}</Text>;
}

function Probe({ photo }: { photo: PhotoRef }) {
  const s = usePhotoFile(photo);
  return <Text testID="status">{s.state}</Text>;
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('usePhotoFile', () => {
  it('an offline placeholder retries after the next sync', async () => {
    const db = makeTestDb();
    const rec = insertOwn(
      makeTestDb(),
      'photos',
      {
        ownerId: OTHER,
        takenAt: 1000,
        pose: null,
        sessionId: null,
        width: 100,
        height: 100,
      },
      10,
    );
    applyIncoming(db, [rec]);
    mockSession.current = {
      db,
      api: { downloadPhoto: mockDownload },
      account: { userId: mockMe },
      photoFs: makeMemoryPhotoFs(),
      engine: {
        onSynced: (l: () => void) => {
          mockListeners.add(l);
          return () => mockListeners.delete(l);
        },
      },
    };
    mockDownload.mockRejectedValueOnce(new OfflineError());
    mockDownload.mockResolvedValueOnce(new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xd9]));
    const root: Root = createRoot();
    act(() => root.render(<Probe photo={{ id: rec.id, ownerId: OTHER }} />));
    await flush();
    const status = (): unknown =>
      root.container.queryAll((n) => n.props.testID === 'status')[0]?.props.children;
    expect(status()).toBe('offline');
    act(() => {
      for (const l of [...mockListeners]) l();
    });
    await flush();
    expect(status()).toBe('ready');
    expect(mockDownload).toHaveBeenCalledTimes(2);
    act(() => root.unmount());
    expect(mockListeners.size).toBe(0);
  });

  function renderOwnSealed() {
    mockLock.status = 'unlocked';
    const db = makeTestDb();
    const rec = insertOwn(
      db,
      'photos',
      { ownerId: mockMe, takenAt: 1000, pose: null, sessionId: null, width: 100, height: 100 },
      10,
    );
    const { fs, setLock, purgeViews } = makeLockedFs();
    fs.write('own', rec.id, JPEG);
    mockSession.current = {
      db,
      api: { downloadPhoto: mockDownload },
      account: { userId: mockMe },
      photoFs: fs,
      engine: { onSynced: () => () => undefined },
    };
    const root: Root = createRoot();
    act(() =>
      root.render(<UriProbe photo={{ id: rec.id, ownerId: mockMe, fileState: 'synced' }} />),
    );
    const status = (): unknown =>
      root.container.queryAll((n) => n.props.testID === 'status')[0]?.props.children;
    return { root, status, setLock, purgeViews };
  }

  it('a views purge while unlocked (new views epoch) re-resolves to a fresh uri', async () => {
    const { root, status, purgeViews } = renderOwnSealed();
    await flush();
    expect(status()).toMatch(/^ready .*#0$/);
    purgeViews();
    expect(status()).not.toMatch(/#0$/); // never the deleted file
    await flush();
    expect(status()).toMatch(/^ready .*#1$/);
    act(() => root.unmount());
  });

  it('after lock and unlock the hook returns a fresh uri', async () => {
    const { root, status, setLock } = renderOwnSealed();
    await flush();
    const before = status();
    expect(before).toMatch(/^ready .*#0$/);
    setLock('locked');
    await flush();
    setLock('unlocked');
    await flush();
    expect(status()).toMatch(/^ready .*#1$/);
    act(() => root.unmount());
  });

  it('while locked the status is unavailable, not a stale ready', async () => {
    const { root, status, setLock } = renderOwnSealed();
    await flush();
    expect(status()).toMatch(/^ready /);
    setLock('locked');
    expect(status()).not.toMatch(/^ready /);
    await flush();
    expect(status()).toBe('unavailable');
    act(() => root.unmount());
  });
});
