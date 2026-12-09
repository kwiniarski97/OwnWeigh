import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { DateInputField, DateRow, TimeRow } from './PickerField';

let mockPickerChange: ((e: { type: string }, d?: Date) => void) | undefined;
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: (p: { mode: string; onChange: (e: { type: string }, d?: Date) => void }) => {
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    mockPickerChange = p.onChange;
    return <View testID="native-picker" {...({ mode: p.mode } as object)} />;
  },
}));
jest.mock('react-native-paper', () => {
  const actual = jest.requireActual<typeof import('react-native-paper')>('react-native-paper');
  const { View: V } = jest.requireActual<typeof import('react-native')>('react-native');
  const TextInput = Object.assign(
    (p: { error?: boolean; label: string }) => (
      <V testID="field-input" {...({ error: p.error, label: p.label } as object)} />
    ),
    { Icon: () => null },
  );
  return { ...actual, TextInput };
});

let root: Root;
const onChange = jest.fn();

function find(id: string): TestInstance | undefined {
  return root.container.queryAll((n) => n.props.testID === id)[0];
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

function render(ui: React.ReactElement) {
  root = createRoot();
  act(() => {
    root.render(<PaperProvider>{ui}</PaperProvider>);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPickerChange = undefined;
});
afterEach(() => act(() => root.unmount()));

describe('TimeRow', () => {
  it('shows "label · time" and opens the time picker on press', () => {
    render(<TimeRow testID="t" label="Godzina" value="07:30" onChange={onChange} />);
    expect(find('native-picker')).toBeUndefined();
    expect(find('t')?.props.accessibilityRole).toBe('button');
    act(() => (prop(find('t')!, 'onPress') as () => void)());
    expect(find('native-picker')?.props.mode).toBe('time');
  });

  it('writes the picked time as HH:mm and ignores a dismissed picker', () => {
    render(<TimeRow testID="t" label="Godzina" value="07:30" onChange={onChange} />);
    act(() => (prop(find('t')!, 'onPress') as () => void)());
    act(() => mockPickerChange!({ type: 'dismissed' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(find('native-picker')).toBeUndefined();
    act(() => (prop(find('t')!, 'onPress') as () => void)());
    act(() => mockPickerChange!({ type: 'set' }, new Date(2026, 0, 1, 9, 5)));
    expect(onChange).toHaveBeenCalledWith('09:05');
  });
});

describe('DateRow', () => {
  it('writes the picked date as YYYY-MM-DD', () => {
    render(<DateRow testID="d" label="Pierwszy dzień" value="2026-06-15" onChange={onChange} />);
    act(() => (prop(find('d')!, 'onPress') as () => void)());
    expect(find('native-picker')?.props.mode).toBe('date');
    act(() => mockPickerChange!({ type: 'set' }, new Date(2026, 5, 20)));
    expect(onChange).toHaveBeenCalledWith('2026-06-20');
  });
});

describe('DateInputField', () => {
  it('opens the date picker on press and hides the inner field from accessibility', () => {
    render(<DateInputField testID="f" label="Start" value="2026-01-01" onChange={onChange} />);
    const press = find('f')!;
    expect(press.props.accessibilityRole).toBe('button');
    expect(press.props.accessibilityLabel).toContain('Start');
    expect(
      root.container.queryAll((n) => n.props.importantForAccessibility === 'no-hide-descendants'),
    ).toHaveLength(1);
    act(() => (prop(press, 'onPress') as () => void)());
    expect(find('native-picker')?.props.mode).toBe('date');
  });

  it('passes the error state to the field', () => {
    render(<DateInputField label="Start" value="2026-01-01" onChange={onChange} error />);
    expect(find('field-input')?.props.error).toBe(true);
    act(() => root.unmount());
    render(<DateInputField label="Start" value="2026-01-01" onChange={onChange} />);
    expect(find('field-input')?.props.error).toBeUndefined();
  });
});
