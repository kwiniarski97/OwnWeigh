import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { weightEntries, type AppDb } from '../../db/schema';
import { makeTestDb } from '../../../test/helpers/test-db';
import { WeightSheet } from './WeightSheet';
import { insertOwn, updateOwn } from '../../db/repo';
import { SheetContext, type SheetApi } from '../../ui/sheet-context';

const mockMe = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const OTHER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
const mockBack = jest.fn();
const mockDb: { current: AppDb } = { current: undefined as unknown as AppDb };
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('../../auth/session', () => ({
  useSession: () => ({ account: { userId: mockMe }, db: mockDb.current }),
}));
jest.mock('../../db/repo', () => {
  const actual = jest.requireActual<typeof import('../../db/repo')>('../../db/repo');
  return {
    ...actual,
    insertOwn: jest.fn(actual.insertOwn),
    updateOwn: jest.fn(actual.updateOwn),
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
function handler(node: TestInstance, prop: string): ((...a: unknown[]) => void) | undefined {
  let fiber = node.unstable_fiber as {
    memoizedProps?: Record<string, unknown>;
    return?: unknown;
  } | null;
  while (fiber) {
    const fn = fiber.memoizedProps?.[prop];
    if (typeof fn === 'function') return fn as (...a: unknown[]) => void;
    fiber = fiber.return as typeof fiber;
  }
  return undefined;
}

function changeText(id: string, text: string) {
  act(() => {
    handler(byTestId(id), 'onChangeText')?.(text);
  });
}

function press(id: string) {
  if (isDisabled(id)) return;
  const node = byTestId(id);
  act(() => {
    handler(node, 'onPress')?.();
  });
}

function isDisabled(id: string): boolean {
  const state = byTestId(id).props.accessibilityState as { disabled?: boolean } | undefined;
  return state?.disabled === true;
}

const insertCall = () => (insertOwn as jest.Mock<unknown, unknown[]>).mock.calls[0];
const updateCall = () => (updateOwn as jest.Mock<unknown, unknown[]>).mock.calls[0];

const calls: string[] = [];
const sheet: SheetApi = {
  setDirty: (d) => calls.push(`dirty:${d}`),
  allowClose: () => calls.push('allowClose'),
};

function renderSheet(editId?: string) {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <SheetContext.Provider value={sheet}>
          <WeightSheet editId={editId} />
        </SheetContext.Provider>
      </PaperProvider>,
    );
  });
}

function seed(ownerId: string, weightKg: number, measuredAt: number, note: string | null = null) {
  return jest
    .requireActual<typeof import('../../db/repo')>('../../db/repo')
    .insertOwn(mockDb.current, 'weight_entries', { ownerId, weightKg, measuredAt, note }, 1);
}

beforeEach(() => {
  jest.clearAllMocks();
  calls.length = 0;
  mockBack.mockImplementation(() => calls.push('back'));
  mockDb.current = makeTestDb();
});

describe('WeightSheet', () => {
  it('prefills the last weight, saves an edited value with insertOwn and closes', () => {
    seed(mockMe, 92.4, 2000);
    seed(OTHER, 70, 3000);
    renderSheet();
    expect(byTestId('weight-input').props.value).toBe('92,4');
    changeText('weight-input', '91,8');
    press('log-save');
    expect(insertOwn).toHaveBeenCalledTimes(1);
    expect(insertCall()[1]).toBe('weight_entries');
    expect(insertCall()[2]).toMatchObject({
      ownerId: mockMe,
      weightKg: 91.8,
    });
    expect(mockBack).toHaveBeenCalled();
  });

  it('tells the sheet when the form has changes, and that a save may close it', () => {
    seed(mockMe, 92.4, 2000);
    renderSheet();
    expect(calls.at(-1)).toBe('dirty:false');
    changeText('weight-input', '91,8');
    expect(calls.at(-1)).toBe('dirty:true');
    changeText('weight-input', '92,4');
    expect(calls.at(-1)).toBe('dirty:false');
    changeText('weight-input', '91,8');
    press('log-save');
    expect(calls.slice(-2)).toEqual(['allowClose', 'back']);
  });

  it('disables save for junk input', () => {
    seed(mockMe, 92.4, 2000);
    renderSheet();
    changeText('weight-input', 'abc');
    press('log-save');
    expect(isDisabled('log-save')).toBe(true);
    expect(insertOwn).not.toHaveBeenCalled();
  });

  it('starts empty and disabled when there is no earlier weight', () => {
    renderSheet();
    expect(byTestId('weight-input').props.value).toBe('');
    expect(isDisabled('log-save')).toBe(true);
  });

  it('edit mode prefills from the row and saves with updateOwn', () => {
    seed(mockMe, 88.5, new Date(2026, 11, 1, 7, 30).getTime(), 'rano');
    const id = (mockDb.current.select().from(weightEntries).all()[0] as { id: string }).id;
    renderSheet(id);
    expect(byTestId('weight-input').props.value).toBe('88,5');
    changeText('weight-input', '88,0');
    press('log-save');
    expect(updateOwn).toHaveBeenCalledTimes(1);
    expect(updateCall()[2]).toBe(id);
    expect(updateCall()[3]).toMatchObject({ weightKg: 88, note: 'rano' });
    expect(insertOwn).not.toHaveBeenCalled();
  });
});
