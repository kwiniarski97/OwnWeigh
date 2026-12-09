import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { YouScreen } from './YouScreen';

const mockStore = new Map<string, string>();
jest.mock('../../auth/secure-storage', () => ({
  secureStorage: {
    getItem: (k: string) => Promise.resolve(mockStore.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void mockStore.set(k, v)),
    deleteItem: (k: string) => Promise.resolve(void mockStore.delete(k)),
  },
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('../../auth/session', () => ({
  useSession: () => ({ account: null, db: null, api: null, appTooOld: false }),
}));
jest.mock('../../lock/LockProvider', () => ({ useLock: () => ({ status: 'off' }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

let root: Root;

function byTestId(id: string): TestInstance {
  const found = root.container.queryAll((n) => n.props.testID === id)[0];
  if (!found) throw new Error(`no element with testID ${id}`);
  return found;
}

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

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('YouScreen', () => {
  it('groups the rows and hides Język while only one language exists', async () => {
    root = createRoot();
    act(() => {
      root.render(
        <PaperProvider>
          <YouScreen />
        </PaperProvider>,
      );
    });
    await flush();
    const texts = root.container.queryAll((n) => typeof n.props.children === 'string');
    const all = texts.map((n) => n.props.children as string);
    for (const k of ['groupCare', 'groupPrivacy', 'groupApp', 'profile', 'account', 'photos'])
      expect(all).toContain(`you.list.${k}`);
    expect(all).not.toContain('you.list.language');
    act(() => root.unmount());
  });

  it('the inline photos switch saves the blur setting', async () => {
    root = createRoot();
    act(() => {
      root.render(
        <PaperProvider>
          <YouScreen />
        </PaperProvider>,
      );
    });
    await flush();
    expect(prop(byTestId('photos-blur'), 'value')).toBe(true);
    act(() => {
      (prop(byTestId('photos-blur'), 'onValueChange') as (v: boolean) => void)(false);
    });
    await flush();
    expect(mockStore.get('ow.photoBlur')).toBe('0');
    expect(prop(byTestId('photos-blur'), 'value')).toBe(false);
    act(() => {
      (prop(byTestId('photos-blur'), 'onValueChange') as (v: boolean) => void)(true);
    });
    await flush();
    expect(mockStore.get('ow.photoBlur')).toBe('1');
    act(() => root.unmount());
  });
});
