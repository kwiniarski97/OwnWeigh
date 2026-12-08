import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { LockGate } from './LockGate';

const mockLock = {
  status: 'locked',
  bio: 'off',
  bioAvailable: true,
  autoLockMs: 30_000,
  unlockWithPin: jest.fn(),
  unlockWithBiometrics: jest.fn(),
  reset: jest.fn(),
};
const mockSession = { account: null as object | null, signOut: jest.fn() };
jest.mock('./LockProvider', () => ({ useLock: () => mockLock }));
jest.mock('../auth/session', () => ({ useSession: () => mockSession }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k) }),
}));

let root: Root;
const find = (id: string): TestInstance | undefined =>
  root.container.queryAll((n) => n.props.testID === id)[0];
const texts = () =>
  root.container
    .queryAll(() => true)
    .flatMap((n) => (typeof n.props.children === 'string' ? [n.props.children] : []));

/** Walks up the fiber tree from a host node to the nearest component that handles `prop`. */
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
async function pressAsync(id: string) {
  await act(() => {
    (prop(find(id)!, 'onPress') as () => void)();
    return Promise.resolve();
  });
}
async function enter(pin: string) {
  for (const d of pin) await pressAsync(`pin-key-${d}`);
}

async function mount() {
  if (root) await act(() => Promise.resolve(root.unmount()));
  root = createRoot();
  await act(() => {
    root.render(
      <PaperProvider>
        <LockGate />
      </PaperProvider>,
    );
    return Promise.resolve();
  });
}

afterEach(async () => {
  await act(async () => {
    root?.unmount();
    await new Promise((r) => setTimeout(r, 20));
  });
});

beforeEach(() => {
  mockLock.status = 'locked';
  mockLock.bio = 'off';
  mockLock.unlockWithPin.mockReset();
  mockLock.unlockWithBiometrics.mockReset();
  mockLock.reset.mockReset().mockResolvedValue(undefined);
  mockSession.account = null;
  mockSession.signOut.mockReset().mockResolvedValue('done');
});

describe('LockGate', () => {
  it('renders nothing visible when the status is off or unlocked', async () => {
    for (const s of ['off', 'unlocked']) {
      mockLock.status = s;
      await mount();
      expect(find('lock-gate')).toBeUndefined();
      expect(find('pin-key-1')).toBeUndefined();
    }
  });

  it('entering six digits calls unlockWithPin once with the digits as a string', async () => {
    mockLock.unlockWithPin.mockResolvedValue({ ok: true, key: new Uint8Array(32) });
    await mount();
    await enter('000123');
    expect(mockLock.unlockWithPin).toHaveBeenCalledTimes(1);
    expect(mockLock.unlockWithPin).toHaveBeenCalledWith('000123');
  });

  it('a wrong_pin result shows lock.wrongPin and the pad clears', async () => {
    mockLock.unlockWithPin.mockResolvedValue({ ok: false, reason: 'wrong_pin', retryAfterMs: 0 });
    await mount();
    await enter('111111');
    expect(texts()).toContain('lock.wrongPin');
    mockLock.unlockWithPin.mockClear();
    await enter('22222');
    expect(mockLock.unlockWithPin).not.toHaveBeenCalled();
  });

  it('a locked_out result with retryAfterMs 30000 shows lock.tryAgainIn and disables the keys', async () => {
    mockLock.unlockWithPin.mockResolvedValue({
      ok: false,
      reason: 'locked_out',
      retryAfterMs: 30_000,
    });
    await mount();
    await enter('111111');
    expect(texts().some((t) => t.startsWith('lock.tryAgainIn') && t.includes('30'))).toBe(true);
    expect(prop(find('pin-key-1')!, 'disabled')).toBe(true);
    mockLock.unlockWithPin.mockClear();
    await pressAsync('pin-key-1');
    expect(mockLock.unlockWithPin).not.toHaveBeenCalled();
  });

  it('the fingerprint button shows only when bio is on, and calls unlockWithBiometrics', async () => {
    mockLock.unlockWithBiometrics.mockResolvedValue({ ok: false, reason: 'cancelled' });
    await mount();
    expect(find('lock-bio')).toBeUndefined();
    mockLock.bio = 'on';
    await mount();
    expect(find('lock-bio')).toBeDefined();
    mockLock.unlockWithBiometrics.mockClear();
    await pressAsync('lock-bio');
    expect(mockLock.unlockWithBiometrics).toHaveBeenCalledTimes(1);
  });

  it('forgot PIN confirm calls signOut({force:true}) then reset; with no account it only calls reset', async () => {
    mockSession.account = { userId: 'u' };
    await mount();
    await pressAsync('lock-forgot');
    await pressAsync('lock-forgot-confirm');
    expect(mockSession.signOut).toHaveBeenCalledWith({ force: true });
    expect(mockLock.reset).toHaveBeenCalledTimes(1);
    expect(mockSession.signOut.mock.invocationCallOrder[0]).toBeLessThan(
      mockLock.reset.mock.invocationCallOrder[0],
    );

    mockSession.signOut.mockClear();
    mockLock.reset.mockClear();
    mockSession.account = null;
    await mount();
    await pressAsync('lock-forgot');
    await pressAsync('lock-forgot-confirm');
    expect(mockSession.signOut).not.toHaveBeenCalled();
    expect(mockLock.reset).toHaveBeenCalledTimes(1);
  });

  it('a PIN check that throws shows lock.checkFailed and frees the keys', async () => {
    mockLock.unlockWithPin.mockRejectedValue(new Error('store unreadable'));
    await mount();
    await enter('111111');
    expect(texts()).toContain('lock.checkFailed');
    expect(prop(find('pin-key-1')!, 'disabled')).toBeFalsy();
  });

  it('forgot PIN still resets the lock when the sign-out throws', async () => {
    mockSession.account = { userId: 'u' };
    mockSession.signOut.mockRejectedValue(new Error('could not delete a database file'));
    await mount();
    await pressAsync('lock-forgot');
    await pressAsync('lock-forgot-confirm');
    expect(mockLock.reset).toHaveBeenCalledTimes(1);
  });

  it('keeps the keys disabled while a PIN check is running', async () => {
    let finish: (v: unknown) => void = () => undefined;
    mockLock.unlockWithPin.mockReturnValue(new Promise((r) => (finish = r)));
    await mount();
    await enter('111111');
    expect(prop(find('pin-key-1')!, 'disabled')).toBe(true);
    await act(() => Promise.resolve(finish({ ok: false, reason: 'wrong_pin', retryAfterMs: 0 })));
    expect(prop(find('pin-key-1')!, 'disabled')).toBeFalsy();
  });
});
