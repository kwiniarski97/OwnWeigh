import { act, useSyncExternalStore as mockUseSyncExternalStore } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { makeMemoryPhotoFs, makeMemoryViewStore } from '../../../test/helpers/photo-fs';
import type { LockStatus } from '../../lock/controller';
import { createEncryptedPhotoFs } from './encrypted-photo-fs';
import { nobleAes } from './photo-cipher';
import { PhotoPicker, type PickerPhoto } from './PhotoPicker';

const mockLock = {
  status: 'unlocked' as LockStatus,
  viewsEpoch: 0,
  listeners: new Set<() => void>(),
  holdWhile: jest.fn(<T,>(p: Promise<T>) => p),
};
jest.mock('../../lock/LockProvider', () => {
  const subscribe = (l: () => void) => {
    mockLock.listeners.add(l);
    return () => mockLock.listeners.delete(l);
  };
  return {
    useLock: () => ({
      status: mockUseSyncExternalStore(subscribe, () => mockLock.status),
      viewsEpoch: mockUseSyncExternalStore(subscribe, () => mockLock.viewsEpoch),
      holdWhile: mockLock.holdWhile,
    }),
  };
});
jest.mock('./blur-setting', () => ({ useBlurSetting: () => [false, jest.fn()] }));
// saved photos only (PhotoThumb); this test is about staged captures
jest.mock('./use-photo-file', () => ({ usePhotoFile: () => ({ state: 'loading' }) }));
const mockPick = jest.fn(() => Promise.resolve([]));
jest.mock('./capture-native', () => ({
  nativeCaptureDeps: { pick: () => mockPick() },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, string>) => (o ? `${k}:${JSON.stringify(o)}` : k),
  }),
}));

const KEY = new Uint8Array(32).fill(7);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xd9]);
const ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';

/** The encrypting fs keyed by the mocked lock; each purge bumps the view uri, so a stale uri shows. */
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
  const setLock = (status: LockStatus) => {
    if (status === 'locked') views.clear(); // LockProvider purges the view files on lock
    mockLock.status = status;
    act(() => {
      for (const l of [...mockLock.listeners]) l();
    });
  };
  const purgeViews = () => {
    views.clear();
    mockLock.viewsEpoch++;
    act(() => {
      for (const l of [...mockLock.listeners]) l();
    });
  };
  return { fs, setLock, purgeViews };
}

let root: Root;
afterEach(() => {
  act(() => root.unmount());
});

describe('PhotoPicker', () => {
  it('the camera pick runs inside the lock hold', async () => {
    mockLock.holdWhile.mockClear();
    const { fs } = makeLockedFs();
    root = createRoot();
    act(() =>
      root.render(
        <PaperProvider>
          <PhotoPicker fs={fs} value={[]} onChange={() => undefined} />
        </PaperProvider>,
      ),
    );
    const camera = root.container.queryAll((n) => n.props.testID === 'photo-add-camera')[0];
    // walk up from the host node to the component that handles the press
    let fiber = camera.unstable_fiber as {
      memoizedProps?: Record<string, unknown>;
      return?: unknown;
    } | null;
    while (fiber && typeof fiber.memoizedProps?.onPress !== 'function')
      fiber = fiber.return as typeof fiber;
    await act(async () => {
      (fiber!.memoizedProps!.onPress as () => void)();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(mockPick).toHaveBeenCalledTimes(1);
    expect(mockLock.holdWhile).toHaveBeenCalledTimes(1);
    expect(mockLock.holdWhile.mock.calls[0][0]).toBeInstanceOf(Promise);
  });

  it('staged thumbnails re-resolve their uri after a views purge while unlocked', () => {
    mockLock.status = 'unlocked';
    const { fs, purgeViews } = makeLockedFs();
    fs.write('staging', ID, JPEG);
    const value: PickerPhoto[] = [{ id: ID, pose: null, width: 100, height: 100 }];
    root = createRoot();
    act(() =>
      root.render(
        <PaperProvider>
          <PhotoPicker fs={fs} value={value} onChange={() => undefined} />
        </PaperProvider>,
      ),
    );
    const source = (): unknown =>
      root.container.queryAll((n) => n.props.testID === `photo-picked-${ID}-image`)[0]?.props
        .source;
    expect(source()).toEqual({ uri: expect.stringMatching(/#0$/) as unknown });
    purgeViews();
    expect(source()).toEqual({ uri: expect.stringMatching(/#1$/) as unknown });
  });

  it('staged thumbnails re-resolve their uri after unlock', () => {
    mockLock.status = 'unlocked';
    const { fs, setLock } = makeLockedFs();
    fs.write('staging', ID, JPEG);
    const value: PickerPhoto[] = [{ id: ID, pose: null, width: 100, height: 100 }];
    root = createRoot();
    act(() =>
      root.render(
        <PaperProvider>
          <PhotoPicker fs={fs} value={value} onChange={() => undefined} />
        </PaperProvider>,
      ),
    );
    const image = () =>
      root.container.queryAll((n) => n.props.testID === `photo-picked-${ID}-image`)[0];
    const source = (): unknown => image()?.props.source;
    expect(source()).toEqual({ uri: expect.stringMatching(/#0$/) as unknown });
    setLock('locked');
    // while locked the view file is gone: no image with the stale uri
    expect(image()).toBeUndefined();
    setLock('unlocked');
    expect(source()).toEqual({ uri: expect.stringMatching(/#1$/) as unknown });
  });
});
