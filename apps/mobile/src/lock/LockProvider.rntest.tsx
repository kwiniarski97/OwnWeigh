import { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { LockProvider, useLock } from './LockProvider';
import { setSecureWindow } from './screen-capture';
import { purgeDecryptedTempsNative } from './decrypted-temps';

const mockStore = new Map<string, string>();
jest.mock('./vault-native', () => {
  const { createVault } = require('./vault');
  return {
    nativeVault: createVault({
      store: {
        getItem: (k: string) => Promise.resolve(mockStore.get(k) ?? null),
        setItem: (k: string, v: string) => Promise.resolve(void mockStore.set(k, v)),
        deleteItem: (k: string) => Promise.resolve(void mockStore.delete(k)),
      },
      bio: {
        available: async () => false,
        save: async () => undefined,
        read: async () => ({ ok: false, reason: 'unavailable' }),
        remove: async () => undefined,
      },
      randomBytes: (n: number) => new Uint8Array(n).fill(7),
      now: Date.now,
      kdf: { N: 16, r: 8, p: 1 },
    }),
  };
});
jest.mock('./decrypted-temps', () => ({ purgeDecryptedTempsNative: jest.fn() }));
jest.mock('./screen-capture', () => ({ setSecureWindow: jest.fn() }));
jest.mock('../sync/native-sources', () => ({ subscribeAppStateChange: () => () => undefined }));

let lockRef: ReturnType<typeof useLock>;
function Probe() {
  const lock = useLock();
  lockRef = lock;
  return <Text testID="status">{lock.status}</Text>;
}

let root: Root;
const status = () => root.container.queryAll((n) => n.props.testID === 'status')[0]?.props.children;

async function mount() {
  root = createRoot();
  act(() => {
    root.render(
      <LockProvider>
        <Probe />
      </LockProvider>,
    );
  });
}
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

beforeEach(() => {
  mockStore.clear();
  (setSecureWindow as jest.Mock).mockClear();
  (purgeDecryptedTempsNative as jest.Mock).mockClear();
});

describe('LockProvider', () => {
  it('shows loading first and locked after init when a lock is stored', async () => {
    const { nativeVault } = require('./vault-native');
    await nativeVault.enable('123456');
    await mount();
    expect(status()).toBe('loading');
    await flush();
    expect(status()).toBe('locked');
    expect(setSecureWindow).toHaveBeenLastCalledWith(true);
  });

  it('shows off when no lock is stored and lets the window be captured', async () => {
    await mount();
    await flush();
    expect(status()).toBe('off');
    expect(setSecureWindow).toHaveBeenLastCalledWith(false);
  });

  it('purges decrypted temps when the status becomes locked, when it becomes off, and once at start', async () => {
    const purge = purgeDecryptedTempsNative as jest.Mock;
    const { nativeVault } = require('./vault-native');
    await nativeVault.enable('123456');
    await mount();
    expect(purge).toHaveBeenCalledTimes(1); // at start
    await flush();
    expect(status()).toBe('locked');
    expect(purge).toHaveBeenCalledTimes(2);
    await flush();
    expect(purge).toHaveBeenCalledTimes(2); // same status: no repeat
  });

  it('purges once at start and once when off is reached', async () => {
    await mount();
    await flush();
    expect(status()).toBe('off');
    expect(purgeDecryptedTempsNative).toHaveBeenCalledTimes(2);
  });

  it('does not purge while unlocked', async () => {
    const { nativeVault } = require('./vault-native');
    await nativeVault.enable('123456');
    await mount();
    await flush();
    const purge = purgeDecryptedTempsNative as jest.Mock;
    purge.mockClear();
    await act(async () => {
      await lockRef.unlockWithPin('123456');
    });
    expect(status()).toBe('unlocked');
    expect(purge).not.toHaveBeenCalled();
  });
});
