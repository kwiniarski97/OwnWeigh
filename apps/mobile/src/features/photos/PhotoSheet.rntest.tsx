import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { photos, type AppDb } from '../../db/schema';
import { makeTestDb } from '../../../test/helpers/test-db';
import { makeMemoryPhotoFs } from '../../../test/helpers/photo-fs';
import type { PhotoFs } from './photo-files';
import { savePhotos } from './photo-repo';
import { PhotoSheet } from './PhotoSheet';

const mockMe = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const mockBack = jest.fn();
const mockDb: { current: AppDb } = { current: undefined as unknown as AppDb };
const mockFs: { current: PhotoFs & ReturnType<typeof makeMemoryPhotoFs> } = {
  current: undefined as unknown as ReturnType<typeof makeMemoryPhotoFs>,
};
let mockSeq = 0;
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('../../auth/session', () => ({
  useSession: () => ({ account: { userId: mockMe }, db: mockDb.current, photoFs: mockFs.current }),
}));
jest.mock('./blur-setting', () => ({ useBlurSetting: () => [false, jest.fn()] }));
jest.mock('./capture-native', () => ({ nativeCaptureDeps: {} }));
jest.mock('./capture', () => {
  const actual = jest.requireActual<typeof import('./capture')>('./capture');
  return {
    ...actual,
    // Two photos per pick, written to staging like the real capture.
    capturePhotos: jest.fn((_deps: unknown, fs: PhotoFs) => {
      const out = [0, 1].map(() => {
        mockSeq += 1;
        const id = `0190a1b2-c3d4-7e5f-8a6b-00000000000${mockSeq}`;
        fs.write('staging', id, new Uint8Array([mockSeq]));
        return { id, pose: null, width: 1500, height: 2000 };
      });
      return Promise.resolve(out);
    }),
  };
});
jest.mock('./photo-repo', () => {
  const actual = jest.requireActual<typeof import('./photo-repo')>('./photo-repo');
  return { ...actual, savePhotos: jest.fn(actual.savePhotos) };
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

let root: Root;

function byTestId(id: string): TestInstance {
  const found = root.container.queryAll((n) => n.props.testID === id)[0];
  if (!found) throw new Error(`no element with testID ${id}`);
  return found;
}

/** Walks up the fiber tree from a host node to the nearest component that handles `prop`. */
function handler(node: TestInstance, prop: string): ((...a: unknown[]) => unknown) | undefined {
  let fiber = node.unstable_fiber as {
    memoizedProps?: Record<string, unknown>;
    return?: unknown;
  } | null;
  while (fiber) {
    const fn = fiber.memoizedProps?.[prop];
    if (typeof fn === 'function') return fn as (...a: unknown[]) => unknown;
    fiber = fiber.return as typeof fiber;
  }
  return undefined;
}

function isDisabled(id: string): boolean {
  const state = byTestId(id).props.accessibilityState as { disabled?: boolean } | undefined;
  return state?.disabled === true;
}

function press(id: string) {
  if (isDisabled(id)) return;
  const node = byTestId(id);
  act(() => {
    handler(node, 'onPress')?.();
  });
}

async function addFromCamera() {
  const node = byTestId('photo-add-camera');
  await act(async () => {
    await handler(node, 'onPress')?.();
  });
}

function renderSheet(editId?: string) {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <PhotoSheet editId={editId} />
      </PaperProvider>,
    );
  });
}

const savedCall = () => (savePhotos as jest.Mock<unknown, unknown[]>).mock.calls[0];

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.current = makeTestDb();
  mockFs.current = makeMemoryPhotoFs();
});

describe('PhotoSheet', () => {
  it('save is disabled until a photo is added', async () => {
    renderSheet();
    expect(isDisabled('log-save')).toBe(true);
    await addFromCamera();
    expect(isDisabled('log-save')).toBe(false);
    act(() => root.unmount());
  });

  it('choosing Bok sets pose side and save calls savePhotos with one takenAt', async () => {
    renderSheet();
    await addFromCamera();
    const ids = [...mockFs.current.files.staging.keys()];
    const [first, second] = ids;
    press(`photo-pose-${String(first)}-side`);
    press('log-save');
    expect(savePhotos).toHaveBeenCalledTimes(1);
    const list = savedCall()?.[2] as { id: string; pose: string | null }[];
    expect(list.map((p) => [p.id, p.pose])).toEqual([
      [first, 'side'],
      [second, null],
    ]);
    const rows = mockDb.current.select().from(photos).all();
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.takenAt)).size).toBe(1);
    expect([...mockFs.current.files.own.keys()].sort()).toEqual([...ids].sort());
    expect(mockFs.current.files.staging.size).toBe(0);
    expect(mockBack).toHaveBeenCalled();
    act(() => root.unmount());
    expect(mockFs.current.files.own.size).toBe(2);
  });

  it('cancel discards staged files', async () => {
    renderSheet();
    await addFromCamera();
    expect(mockFs.current.files.staging.size).toBe(2);
    act(() => root.unmount());
    expect(mockFs.current.files.staging.size).toBe(0);
    expect(mockFs.current.files.own.size).toBe(0);
    expect(mockDb.current.select().from(photos).all()).toHaveLength(0);
  });
});
