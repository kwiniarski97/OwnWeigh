import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { ProfileEditScreen } from './ProfileEditScreen';

const mockBack = jest.fn();
const mockRepeat = jest.fn();
const mockDisable = jest.fn();
let mockGuard: { prevent: boolean; cb?: (o: { repeat: () => void }) => void } = { prevent: false };
jest.mock('expo-router', () => ({
  Redirect: () => null,
  useRouter: () => ({ back: mockBack }),
  usePreventRemove: (prevent: boolean, cb: (o: { repeat: () => void }) => void) => {
    mockGuard = { prevent, cb };
    return mockDisable;
  },
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('../../auth/session', () => ({
  useSession: () => ({ account: { userId: 'u1' }, db: {} }),
}));
jest.mock('../profile/use-profile', () => ({
  useProfile: (): unknown => ({
    loaded: true,
    profile: { heightCm: 180, startWeightKg: 90, startDate: '2026-01-01', goalWeightKg: 80 },
  }),
}));
const mockSave = jest.fn();
jest.mock('../profile/profile-repo', () => ({
  saveProfile: (...a: unknown[]): unknown => mockSave(...a),
  validateProfileForm: (f: unknown): unknown => ({ ok: true, value: f }),
}));
const mockToast = jest.fn();
jest.mock('../../ui/toast', () => ({ showToast: (m: string): unknown => mockToast(m) }));
jest.mock('../../ui/PickerField', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    DateInputField: (p: { testID?: string; onChange: (v: string) => void }) => (
      <View testID={p.testID} {...({ onChange: p.onChange } as object)} />
    ),
  };
});

let root: Root;
const find = (pred: (n: TestInstance) => boolean) => root.container.queryAll(pred)[0];
function prop(node: TestInstance, name: string): unknown {
  let fiber = node.unstable_fiber as {
    memoizedProps?: Record<string, unknown>;
    return?: unknown;
  } | null;
  while (fiber) {
    if (fiber.memoizedProps && name in fiber.memoizedProps) return fiber.memoizedProps[name];
    fiber = fiber.return as typeof fiber;
  }
  return undefined;
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockGuard = { prevent: false };
  root = createRoot();
  await act(() => {
    root.render(
      <PaperProvider>
        <ProfileEditScreen />
      </PaperProvider>,
    );
    return Promise.resolve();
  });
});

async function type(value: string) {
  const input = find((n) => n.props.testID === 'profile-heightCm');
  await act(() => {
    (prop(input, 'onChangeText') as (v: string) => void)(value);
    return Promise.resolve();
  });
}
const pressText = async (text: string) => {
  const btn = find((n) => n.props.children === text);
  await act(() => {
    (prop(btn, 'onPress') as () => void)();
    return Promise.resolve();
  });
};

describe('ProfileEditScreen unsaved-changes guard', () => {
  it('is off while the form matches the loaded values', () => {
    expect(mockGuard.prevent).toBe(false);
  });

  it('turns on after an edit and off again when the edit is reverted', async () => {
    await type('181');
    expect(mockGuard.prevent).toBe(true);
    await type('180');
    expect(mockGuard.prevent).toBe(false);
  });

  it('treats a changed start date as unsaved and reverting it as clean', async () => {
    const date = () => find((n) => n.props.testID === 'profile-startDate');
    await act(() => {
      (prop(date(), 'onChange') as (v: string) => void)('2026-02-02');
      return Promise.resolve();
    });
    expect(mockGuard.prevent).toBe(true);
    await act(() => {
      (prop(date(), 'onChange') as (v: string) => void)('2026-01-01');
      return Promise.resolve();
    });
    expect(mockGuard.prevent).toBe(false);
  });

  it('asks before leaving, and Odrzuć lets the navigation repeat', async () => {
    await type('181');
    await act(() => {
      mockGuard.cb!({ repeat: mockRepeat });
      return Promise.resolve();
    });
    expect(find((n) => n.props.children === 'you.profile.discard.title')).toBeDefined();
    await pressText('you.profile.discard.confirm');
    expect(mockDisable).toHaveBeenCalled();
    expect(mockRepeat).toHaveBeenCalledTimes(1);
  });

  it('Anuluj keeps the user on the screen', async () => {
    await type('181');
    await act(() => {
      mockGuard.cb!({ repeat: mockRepeat });
      return Promise.resolve();
    });
    await pressText('common.cancel');
    expect(mockRepeat).not.toHaveBeenCalled();
  });

  it('saving switches the guard off first, shows the toast and goes back', async () => {
    await type('181');
    await pressText('you.profile.save');
    expect(mockSave).toHaveBeenCalled();
    expect(mockDisable).toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith('you.profile.saved');
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockDisable.mock.invocationCallOrder[0]).toBeLessThan(
      mockBack.mock.invocationCallOrder[0],
    );
  });
});
