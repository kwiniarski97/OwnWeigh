import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { WeekdayRow } from './ScheduleEditor';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => {
      const catalog = jest.requireActual<object>('../../i18n/pl.json');
      return k
        .split('.')
        .reduce<unknown>((o, p) => (o as Record<string, unknown>)?.[p], catalog) as string;
    },
  }),
}));

let root: Root;
const onChange = jest.fn();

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

function render(weekday: number) {
  root = createRoot();
  act(() => {
    root.render(
      <PaperProvider>
        <WeekdayRow weekday={weekday} onChange={onChange} />
      </PaperProvider>,
    );
  });
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => act(() => root.unmount()));

describe('WeekdayRow', () => {
  it('marks exactly the chosen day as selected', () => {
    render(3);
    for (const d of [1, 2, 3, 4, 5, 6, 7]) {
      const state = byTestId(`weekday-${d}`).props.accessibilityState as {
        selected: boolean;
        checked: boolean;
      };
      expect(state).toEqual({ selected: d === 3, checked: d === 3 });
    }
  });

  it('reports the pressed day', () => {
    render(7);
    act(() => (prop(byTestId('weekday-2'), 'onPress') as () => void)());
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it('shows the short name but speaks the full one', () => {
    render(1);
    expect(byTestId('weekday-1').props.accessibilityLabel).toBe('Poniedziałek');
    expect(byTestId('weekday-7').props.accessibilityLabel).toBe('Niedziela');
    const texts = root.container
      .queryAll((n) => typeof n.props.children === 'string')
      .map((n) => n.props.children as string);
    expect(texts).toEqual(['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']);
  });
});
