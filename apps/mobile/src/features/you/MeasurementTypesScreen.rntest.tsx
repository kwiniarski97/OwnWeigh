import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import { MeasurementTypesScreen } from './MeasurementTypesScreen';

jest.mock('expo-router', () => ({ Redirect: () => null }));
jest.mock('../../auth/session', () => ({
  useSession: () => ({ account: { userId: 'u1' }, db: {} }),
}));
jest.mock('../measurements/use-measurement-types', () => ({
  useOwnMeasurementTypes: () => ({ types: [] }),
}));
const mockAdd = jest.fn();
jest.mock('../measurements/types-repo', () => ({
  addCustomType: (...a: unknown[]): unknown => mockAdd(...a),
  archiveType: jest.fn(),
  restoreType: jest.fn(),
}));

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
  root = createRoot();
  await act(() => {
    root.render(
      <PaperProvider>
        <MeasurementTypesScreen />
      </PaperProvider>,
    );
    return Promise.resolve();
  });
});

async function typeName(value: string) {
  const input = find((n) => n.props.testID === 'types-name');
  await act(() => {
    (prop(input, 'onChangeText') as (v: string) => void)(value);
    return Promise.resolve();
  });
}
async function pressAdd() {
  const btn = find((n) => n.props.testID === 'types-add');
  await act(() => {
    (prop(btn, 'onPress') as () => void)();
    return Promise.resolve();
  });
}

describe('MeasurementTypesScreen add', () => {
  it('adds a valid name', async () => {
    await typeName('Nadgarstek');
    await pressAdd();
    expect(mockAdd).toHaveBeenCalledWith({}, 'u1', 'Nadgarstek', expect.any(Number));
  });

  it('rejects an empty name', async () => {
    await pressAdd();
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('submits on enter', async () => {
    await typeName('Łydka');
    const input = find((n) => n.props.testID === 'types-name');
    await act(() => {
      (prop(input, 'onSubmitEditing') as () => void)();
      return Promise.resolve();
    });
    expect(mockAdd).toHaveBeenCalledTimes(1);
  });
});
