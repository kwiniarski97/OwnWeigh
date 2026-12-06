import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import type { AppDb } from '../../db/schema';
import { makeTestDb } from '../../../test/helpers/test-db';
import { getRule } from '../../reminders/rules-repo';
import { RemindersStep } from './RemindersStep';

const mockMe = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const mockReplace = jest.fn();
const mockRequest = jest.fn(() => Promise.resolve('granted'));
const mockDb: { current: AppDb } = { current: undefined as unknown as AppDb };
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, canDismiss: () => false, dismissAll: jest.fn() }),
  Redirect: () => null,
}));
jest.mock('../../auth/session', () => ({
  useSession: () => ({ account: { userId: mockMe }, db: mockDb.current }),
}));
jest.mock('../../reminders/permissions', () => ({
  requestNotificationPermission: () => mockRequest(),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

let root: Root;

function byTestId(id: string): TestInstance {
  const found = root.container.queryAll((n) => n.props.testID === id)[0];
  if (!found) throw new Error(`no element with testID ${id}`);
  return found;
}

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

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.current = makeTestDb();
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <RemindersStep />
      </PaperProvider>,
    );
  });
});

describe('RemindersStep', () => {
  it('saves only the rules turned on, asks for permission, then opens the app', async () => {
    act(() => {
      handler(byTestId('rule-weigh_in'), 'onValueChange')?.(true);
    });
    await act(() => {
      handler(byTestId('continue'), 'onPress')?.();
      return Promise.resolve();
    });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(getRule(mockDb.current, mockMe, 'weigh_in')).toMatchObject({ enabled: true });
    expect(getRule(mockDb.current, mockMe, 'measurement')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });

  it('skip saves nothing', () => {
    act(() => {
      handler(byTestId('skip'), 'onPress')?.();
    });
    expect(getRule(mockDb.current, mockMe, 'weigh_in')).toBeNull();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });

  it('asks for notification permission', async () => {
    await act(() => {
      handler(byTestId('allow-notifications'), 'onPress')?.();
      return Promise.resolve();
    });
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});
