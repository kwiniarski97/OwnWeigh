import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { ScreenHeader } from './ScreenHeader';

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => mockCanGoBack }),
}));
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

function render() {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <ScreenHeader title="Język" />
      </PaperProvider>,
    );
  });
}

describe('ScreenHeader', () => {
  beforeEach(() => {
    mockBack.mockClear();
    mockReplace.mockClear();
    mockCanGoBack = true;
  });

  it('labels the back arrow and goes back through the router', () => {
    render();
    const back = byTestId('screen-header-back');
    expect(back.props.accessibilityLabel).toBe('common.back');
    act(() => (prop(back, 'onPress') as () => void)());
    expect(mockBack).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
  });

  it('falls back to the You tab when there is no history', () => {
    mockCanGoBack = false;
    render();
    act(() => (prop(byTestId('screen-header-back'), 'onPress') as () => void)());
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/you');
    act(() => root.unmount());
  });
});
