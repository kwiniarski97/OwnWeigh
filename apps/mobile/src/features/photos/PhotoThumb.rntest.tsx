import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { PhotoThumb } from './PhotoThumb';

const mockBlur = { on: true };
jest.mock('./blur-setting', () => ({ useBlurSetting: () => [mockBlur.on, jest.fn()] }));
jest.mock('./use-photo-file', () => ({
  usePhotoFile: () => ({ state: 'ready', uri: 'file:///photo.jpg' }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, string>) => (o ? `${k}:${JSON.stringify(o)}` : k),
  }),
}));

const photo = { id: 'p1', ownerId: 'me', width: 1500, height: 2000, pose: 'side' as const };
let root: Root;

function all(pred: (n: TestInstance) => boolean): TestInstance[] {
  return root.container.queryAll(pred);
}
function byTestId(id: string): TestInstance {
  const found = all((n) => n.props.testID === id)[0];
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
function press(id: string) {
  act(() => {
    handler(byTestId(id), 'onPress')?.();
  });
}
const blurRadius = (): unknown => byTestId('photo-thumb-p1-image').props.blurRadius;

function render(onPress: () => void) {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <PhotoThumb photo={photo} size={96} onPress={onPress} />
      </PaperProvider>,
    );
  });
}

afterEach(() => {
  act(() => root.unmount());
});

describe('PhotoThumb', () => {
  it('blurred until tapped, then onPress on second tap', () => {
    mockBlur.on = true;
    const onPress = jest.fn();
    render(onPress);
    expect(blurRadius()).toBe(20);
    expect(all((n) => n.props.testID === 'photo-thumb-p1-blurred')).toHaveLength(1);
    expect(byTestId('photo-thumb-p1').props.accessibilityLabel).toContain('photos.pose.side');
    press('photo-thumb-p1');
    expect(onPress).not.toHaveBeenCalled();
    expect(blurRadius() ?? 0).toBe(0);
    expect(all((n) => n.props.testID === 'photo-thumb-p1-blurred')).toHaveLength(0);
    press('photo-thumb-p1');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('long press blurs a revealed photo again', () => {
    mockBlur.on = true;
    const onPress = jest.fn();
    render(onPress);
    press('photo-thumb-p1');
    expect(blurRadius() ?? 0).toBe(0);
    act(() => {
      handler(byTestId('photo-thumb-p1'), 'onLongPress')?.();
    });
    expect(blurRadius()).toBe(20);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('keeps onLongPress attached after re-blurring so releasing the finger does not fire onPress', () => {
    mockBlur.on = true;
    render(jest.fn());
    press('photo-thumb-p1');
    act(() => {
      handler(byTestId('photo-thumb-p1'), 'onLongPress')?.();
    });
    expect(blurRadius()).toBe(20);
    // Pressability only suppresses onPress on release when onLongPress is still set.
    const again = handler(byTestId('photo-thumb-p1'), 'onLongPress');
    expect(again).toBeDefined();
    act(() => {
      again?.();
    });
    expect(blurRadius()).toBe(20);
  });

  it('shows plain image when blur is off', () => {
    mockBlur.on = false;
    const onPress = jest.fn();
    render(onPress);
    expect(blurRadius() ?? 0).toBe(0);
    expect(all((n) => n.props.testID === 'photo-thumb-p1-blurred')).toHaveLength(0);
    press('photo-thumb-p1');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the record aspect ratio within size', () => {
    mockBlur.on = false;
    render(jest.fn());
    const style = byTestId('photo-thumb-p1').props.style as { width: number; height: number };
    expect(style.width).toBe(72);
    expect(style.height).toBe(96);
  });
});
