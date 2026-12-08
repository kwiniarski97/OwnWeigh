import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { measurementEntries, measurementSessions, photos, type AppDb } from '../../db/schema';
import { capturePhotos } from '../photos/capture';
import { makeTestDb } from '../../../test/helpers/test-db';
import { makeMemoryPhotoFs } from '../../../test/helpers/photo-fs';
import { saveMeasurementSession } from '../measurements/sessions-repo';
import { addCustomType } from '../measurements/types-repo';
import type { PhotoFs } from '../photos/photo-files';
import { MeasurementsSheet } from './MeasurementsSheet';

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
// useLiveQuery needs expo-sqlite; the same query, read once, is enough here.
jest.mock('../measurements/use-measurement-types', () => {
  const repo = jest.requireActual<typeof import('../measurements/types-repo')>(
    '../measurements/types-repo',
  );
  return {
    useActiveMeasurementTypes: (db: AppDb, me: string) => ({
      types: repo.listActiveTypes(db, me),
      loaded: true,
    }),
  };
});
jest.mock('../photos/blur-setting', () => ({ useBlurSetting: () => [false, jest.fn()] }));
jest.mock('../../lock/LockProvider', () => ({
  useLock: () => ({ status: 'off', viewsEpoch: 0, holdWhile: <T,>(p: Promise<T>) => p }),
}));
jest.mock('../photos/use-photo-file', () => ({
  usePhotoFile: () => ({ state: 'ready', uri: 'file:///photo.jpg' }),
}));
jest.mock('../photos/capture-native', () => ({ nativeCaptureDeps: {} }));
jest.mock('../photos/capture', () => {
  const actual = jest.requireActual<typeof import('../photos/capture')>('../photos/capture');
  return {
    ...actual,
    // Two photos per pick, written to staging like the real capture.
    capturePhotos: jest.fn((_deps: unknown, fs: PhotoFs) => {
      const out = [0, 1].map(() => {
        mockSeq += 1;
        const id = `0190a1b2-c3d4-7e5f-8a6b-1${String(mockSeq).padStart(11, '0')}`;
        fs.write('staging', id, new Uint8Array([mockSeq]));
        return { id, pose: null, width: 1500, height: 2000 };
      });
      return Promise.resolve(out);
    }),
  };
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
  const node = byTestId(id);
  act(() => {
    handler(node, 'onPress')?.();
  });
}

function changeText(id: string, text: string) {
  act(() => {
    handler(byTestId(id), 'onChangeText')?.(text);
  });
}

async function addFromCamera() {
  const node = byTestId('photo-add-camera');
  await act(async () => {
    await handler(node, 'onPress')?.();
  });
}

function renderSheet(sessionId?: string) {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <MeasurementsSheet sessionId={sessionId} />
      </PaperProvider>,
    );
  });
}

let typeId: string;

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.current = makeTestDb();
  mockFs.current = makeMemoryPhotoFs();
  typeId = addCustomType(mockDb.current, mockMe, 'Talia', 1);
});

describe('MeasurementsSheet photos', () => {
  it('new session saves values and attached photos together', async () => {
    renderSheet();
    changeText(`measurement-input-${typeId}`, '80,5');
    await addFromCamera();
    const ids = [...mockFs.current.files.staging.keys()];
    press(`photo-pose-${String(ids[0])}-front`);
    press('log-save');
    const db = mockDb.current;
    const session = db.select().from(measurementSessions).get();
    expect(session).toBeDefined();
    expect(db.select().from(measurementEntries).all()).toMatchObject([
      { sessionId: session?.id, valueCm: 80.5 },
    ]);
    const rows = db.select().from(photos).all();
    expect(rows.map((r) => [r.id, r.sessionId, r.takenAt, r.pose]).sort()).toEqual(
      [
        [ids[0], session?.id, session?.measuredAt, 'front'],
        [ids[1], session?.id, session?.measuredAt, null],
      ].sort(),
    );
    expect([...mockFs.current.files.own.keys()].sort()).toEqual([...ids].sort());
    expect(mockFs.current.files.staging.size).toBe(0);
    expect(mockBack).toHaveBeenCalled();
    act(() => root.unmount());
    expect(mockFs.current.files.own.size).toBe(2);
  });

  it('editing removes a photo only on save', () => {
    const a = { id: '0190a1b2-c3d4-7e5f-8a6b-2000000000a1', pose: null, width: 10, height: 10 };
    const b = { id: '0190a1b2-c3d4-7e5f-8a6b-2000000000b1', pose: null, width: 10, height: 10 };
    const sessionId = saveMeasurementSession(
      mockDb.current,
      mockMe,
      [{ typeId, valueCm: 80 }],
      5000,
      [a, b],
      2,
    );
    mockFs.current.write('own', a.id, new Uint8Array([1]));
    mockFs.current.write('own', b.id, new Uint8Array([2]));
    renderSheet(sessionId);
    const live = () =>
      mockDb.current
        .select()
        .from(photos)
        .all()
        .filter((r) => r.deletedAt === null)
        .map((r) => r.id)
        .sort();
    expect(live()).toEqual([a.id, b.id]);
    press(`photo-remove-${a.id}`);
    expect(live()).toEqual([a.id, b.id]);
    expect(mockFs.current.exists('own', a.id)).toBe(true);
    press('log-save');
    expect(live()).toEqual([b.id]);
    expect(mockFs.current.exists('own', a.id)).toBe(false);
    expect(mockFs.current.exists('own', b.id)).toBe(true);
    act(() => root.unmount());
  });

  it('cancel discards staged photos and writes nothing', async () => {
    renderSheet();
    changeText(`measurement-input-${typeId}`, '80,5');
    await addFromCamera();
    expect(mockFs.current.files.staging.size).toBe(2);
    act(() => root.unmount());
    expect(mockFs.current.files.staging.size).toBe(0);
    expect(mockFs.current.files.own.size).toBe(0);
    expect(mockDb.current.select().from(measurementSessions).all()).toHaveLength(0);
    expect(mockDb.current.select().from(photos).all()).toHaveLength(0);
  });

  it('save waits while a capture is still processing', async () => {
    renderSheet();
    changeText(`measurement-input-${typeId}`, '80,5');
    expect(isDisabled('log-save')).toBe(false);
    let finish: (v: unknown[]) => void = () => undefined;
    (capturePhotos as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const node = byTestId('photo-add-gallery');
    act(() => {
      handler(node, 'onPress')?.();
      handler(node, 'onPress')?.();
    });
    expect(capturePhotos).toHaveBeenCalledTimes(1);
    expect(isDisabled('log-save')).toBe(true);
    await act(async () => {
      finish([]);
      await Promise.resolve();
    });
    expect(isDisabled('log-save')).toBe(false);
    act(() => root.unmount());
  });

  it('a file removal error after a successful save still closes the sheet', () => {
    const a = { id: '0190a1b2-c3d4-7e5f-8a6b-3000000000a1', pose: null, width: 10, height: 10 };
    const sessionId = saveMeasurementSession(
      mockDb.current,
      mockMe,
      [{ typeId, valueCm: 80 }],
      5000,
      [a],
      2,
    );
    mockFs.current.remove = () => {
      throw new Error('disk');
    };
    renderSheet(sessionId);
    press(`photo-remove-${a.id}`);
    press('log-save');
    expect(mockBack).toHaveBeenCalled();
    act(() => root.unmount());
  });
});
