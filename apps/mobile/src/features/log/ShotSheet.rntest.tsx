import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { type AppDb } from '../../db/schema';
import { makeTestDb } from '../../../test/helpers/test-db';
import { ShotSheet } from './ShotSheet';
import { createMedication } from '../medication/medication-repo';
import { insertOwn } from '../../db/repo';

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

const insertCall = () => (insertOwn as jest.Mock<unknown, unknown[]>).mock.calls.at(-1)!;

function renderSheet() {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <ShotSheet />
      </PaperProvider>,
    );
  });
}

const schedule = { type: 'weekly', weekday: 7, time: '18:00' } as const;

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.current = makeTestDb();
});

describe('ShotSheet', () => {
  it('shows the empty state and no save without an active medication of mine', () => {
    createMedication(
      mockDb.current,
      OTHER,
      { name: 'X', schedule, startedOn: '2026-11-01', doseMg: 0.25 },
      1,
    );
    renderSheet();
    expect(root.container.queryAll((n) => n.props.testID === 'log-save')).toHaveLength(0);
  });

  it('prefills dose, marks the suggested site and saves a shot', () => {
    createMedication(
      mockDb.current,
      mockMe,
      { name: 'Ozempic', schedule, startedOn: '2026-11-01', doseMg: 0.25 },
      1,
    );
    renderSheet();
    expect(byTestId('dose-input').props.value).toBe('0,25');
    changeText('dose-input', '0,5');
    press('site-arm_right');
    press('log-save');
    expect(insertCall()[1]).toBe('shots');
    expect(insertCall()[2]).toMatchObject({ ownerId: mockMe, doseMg: 0.5, site: 'arm_right' });
    expect(mockBack).toHaveBeenCalled();
  });

  it('disables save for a junk dose', () => {
    createMedication(
      mockDb.current,
      mockMe,
      { name: 'Ozempic', schedule, startedOn: '2026-11-01', doseMg: 0.25 },
      1,
    );
    renderSheet();
    changeText('dose-input', 'abc');
    expect(isDisabled('log-save')).toBe(true);
  });
});
