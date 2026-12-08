import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import pl from '../../i18n/pl.json';
import { SecurityScreen } from './SecurityScreen';

const mockLock = {
  status: 'unlocked',
  bio: 'off',
  bioAvailable: true,
  autoLockMs: 30_000,
  enable: jest.fn(),
  disable: jest.fn(),
  changePin: jest.fn(),
  enableBiometrics: jest.fn(),
  disableBiometrics: jest.fn(),
  setAutoLockMs: jest.fn(),
};
jest.mock('../../lock/LockProvider', () => ({ useLock: () => mockLock }));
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
async function press(id: string) {
  await act(() => {
    (prop(find(id)!, 'onPress') as () => void)();
    return Promise.resolve();
  });
}
async function enter(pin: string) {
  for (const d of pin) await press(`pin-key-${d}`);
}
async function mount() {
  if (root) await act(() => Promise.resolve(root.unmount()));
  root = createRoot();
  await act(() => {
    root.render(
      <PaperProvider>
        <SecurityScreen />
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
  mockLock.status = 'unlocked';
  mockLock.bio = 'off';
  mockLock.bioAvailable = true;
  for (const f of [
    mockLock.enable,
    mockLock.disable,
    mockLock.changePin,
    mockLock.enableBiometrics,
    mockLock.disableBiometrics,
    mockLock.setAutoLockMs,
  ]) {
    f.mockReset();
  }
  mockLock.enable.mockResolvedValue(undefined);
  mockLock.enableBiometrics.mockResolvedValue(true);
  mockLock.setAutoLockMs.mockResolvedValue(undefined);
  mockLock.disableBiometrics.mockResolvedValue(undefined);
});

describe('SecurityScreen', () => {
  it('lock off shows only the enable button', async () => {
    mockLock.status = 'off';
    await mount();
    expect(find('sec-enable')).toBeDefined();
    for (const id of ['sec-bio', 'sec-autolock', 'sec-change', 'sec-disable'])
      expect(find(id)).toBeUndefined();
  });

  it('a PIN set twice calls enable with the digits, then offers biometrics', async () => {
    mockLock.status = 'off';
    await mount();
    await press('sec-enable');
    await enter('000123');
    await enter('000123');
    expect(mockLock.enable).toHaveBeenCalledWith('000123');
    expect(texts()).toContain('you.security.bioOfferTitle');
    await press('sec-bio-offer-yes');
    expect(mockLock.enableBiometrics).toHaveBeenCalledTimes(1);
  });

  it('an enable that throws shows you.security.failed and frees the pad', async () => {
    mockLock.status = 'off';
    mockLock.enable.mockRejectedValue(new Error('keystore'));
    await mount();
    await press('sec-enable');
    await enter('000123');
    await enter('000123');
    expect(texts()).toContain('you.security.failed');
    expect(texts()).not.toContain('you.security.bioOfferTitle');
    expect(prop(find('pin-key-1')!, 'disabled')).toBeFalsy();
  });

  it('a disable that throws shows you.security.failed and frees the pad', async () => {
    mockLock.disable.mockRejectedValue(new Error('store unreadable'));
    await mount();
    await press('sec-disable');
    await enter('111111');
    expect(texts()).toContain('you.security.failed');
    expect(prop(find('pin-key-1')!, 'disabled')).toBeFalsy();
  });

  it('the biometric switch can still be turned off when the sensor is unavailable', async () => {
    mockLock.bio = 'on';
    mockLock.bioAvailable = false;
    await mount();
    expect(prop(find('sec-bio')!, 'disabled')).toBe(false);
    mockLock.bio = 'off';
    await mount();
    expect(prop(find('sec-bio')!, 'disabled')).toBe(true);
  });

  it('mismatched entries call nothing and show you.security.pinMismatch', async () => {
    mockLock.status = 'off';
    await mount();
    await press('sec-enable');
    await enter('123456');
    await enter('654321');
    expect(mockLock.enable).not.toHaveBeenCalled();
    expect(texts()).toContain('you.security.pinMismatch');
  });

  it('lock on shows the four rows', async () => {
    await mount();
    for (const id of ['sec-bio', 'sec-autolock', 'sec-change', 'sec-disable'])
      expect(find(id)).toBeDefined();
    expect(find('sec-enable')).toBeUndefined();
  });

  it('the biometric switch calls enableBiometrics / disableBiometrics', async () => {
    await mount();
    await act(() =>
      Promise.resolve((prop(find('sec-bio')!, 'onValueChange') as (v: boolean) => void)(true)),
    );
    expect(mockLock.enableBiometrics).toHaveBeenCalledTimes(1);
    await act(() =>
      Promise.resolve((prop(find('sec-bio')!, 'onValueChange') as (v: boolean) => void)(false)),
    );
    expect(mockLock.disableBiometrics).toHaveBeenCalledTimes(1);
  });

  it('with bio broken the broken hint shows', async () => {
    mockLock.bio = 'broken';
    await mount();
    expect(texts()).toContain('you.security.bioBroken');
  });

  it('choosing "Od razu" calls setAutoLockMs(0)', async () => {
    await mount();
    await press('sec-autolock');
    await press('sec-autolock-0');
    expect(mockLock.setAutoLockMs).toHaveBeenCalledWith(0);
  });

  it('disabling with a wrong PIN shows you.security.wrongPin and does nothing else', async () => {
    mockLock.disable.mockResolvedValue({ ok: false, reason: 'wrong_pin', retryAfterMs: 0 });
    await mount();
    await press('sec-disable');
    await enter('111111');
    expect(mockLock.disable).toHaveBeenCalledWith('111111');
    expect(texts()).toContain('you.security.wrongPin');
    expect(mockLock.setAutoLockMs).not.toHaveBeenCalled();
    expect(mockLock.disableBiometrics).not.toHaveBeenCalled();
  });

  it('a disable that fails on the photos shows you.security.disableFailed, not a PIN message', async () => {
    mockLock.disable.mockResolvedValue({ ok: false, reason: 'photos', retryAfterMs: 0 });
    await mount();
    await press('sec-disable');
    await enter('111111');
    expect(texts()).toContain('you.security.disableFailed');
    expect(texts()).not.toContain('you.security.checkFailed');
    expect(texts()).not.toContain('you.security.wrongPin');
  });

  it('a disable that fails on the database shows you.security.disableDbFailed', async () => {
    mockLock.disable.mockResolvedValue({ ok: false, reason: 'database', retryAfterMs: 0 });
    await mount();
    await press('sec-disable');
    await enter('111111');
    expect(texts()).toContain('you.security.disableDbFailed');
    expect(texts()).not.toContain('you.security.wrongPin');
    expect(pl.you.security.disableDbFailed).toMatch(/danych/);
  });

  it('the disable failure is about photos only, never the database', () => {
    const msg = pl.you.security.disableFailed.toLowerCase();
    expect(msg).toContain('zdjęć');
    expect(msg).not.toMatch(/baz|danych|wszystk/);
  });

  it('changePin sends old then new, and a locked_out result shows the delay', async () => {
    mockLock.changePin.mockResolvedValue({ ok: false, reason: 'locked_out', retryAfterMs: 30_000 });
    await mount();
    await press('sec-change');
    await enter('111111');
    await enter('222222');
    await enter('222222');
    expect(mockLock.changePin).toHaveBeenCalledWith('111111', '222222');
    expect(texts().some((t) => t.startsWith('you.security.tryAgainIn') && t.includes('30'))).toBe(
      true,
    );
  });

  it('the security hint says the data and photos are encrypted', () => {
    const hint = pl.you.security.hint.toLowerCase();
    expect(hint).toContain('dane');
    expect(hint).toContain('zdjęcia');
    expect(hint).toContain('szyfrowane');
    expect(hint).not.toContain('tylko zdjęcia');
  });

  it('no other string of the lock claims encryption', () => {
    const rest: Record<string, string> = { ...pl.you.security };
    delete rest.hint;
    delete rest.disableFailed; // photos only, checked above
    delete rest.disableDbFailed; // the database is encrypted since step 3
    const all = JSON.stringify({ lock: pl.lock, security: rest, list: pl.you.list });
    expect(all.toLowerCase()).not.toContain('szyfr');
  });
});
