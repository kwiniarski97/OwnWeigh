import { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { applyIncoming, insertOwn } from '../../db/repo';
import { makeTestDb } from '../../../test/helpers/test-db';
import { makeMemoryPhotoFs } from '../../../test/helpers/photo-fs';
import { OfflineError } from '../../api/errors';
import type { PhotoRef } from './ensure-file';
import { usePhotoFile } from './use-photo-file';

const mockMe = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const OTHER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
const mockListeners = new Set<() => void>();
const mockDownload = jest.fn<Promise<Uint8Array | null>, [string]>();
const mockSession: { current: Record<string, unknown> } = { current: {} };
jest.mock('../../auth/session', () => ({ useSession: () => mockSession.current }));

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
});
