import { act } from 'react';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaperProvider } from 'react-native-paper';
import pl from '../i18n/pl.json';
import { MigrationProgress } from './MigrationProgress';

const mockLock = {
  progress: null as { kind: 'encrypt' | 'decrypt'; done: number; total: number } | null,
};
jest.mock('./LockProvider', () => ({ useLock: () => mockLock }));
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

async function mount() {
  if (root) await act(() => Promise.resolve(root.unmount()));
  root = createRoot();
  await act(() => {
    root.render(
      <PaperProvider>
        <MigrationProgress />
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

describe('MigrationProgress', () => {
  it('shows nothing without progress', async () => {
    mockLock.progress = null;
    await mount();
    expect(find('migration-progress')).toBeUndefined();
  });

  it('shows the encrypt title, the count and a bar at done/total', async () => {
    mockLock.progress = { kind: 'encrypt', done: 3, total: 12 };
    await mount();
    expect(find('migration-progress')).toBeDefined();
    expect(texts()).toContain('photos.migration.encryptTitle');
    expect(texts()).toContain('photos.migration.count {"done":3,"total":12}');
    expect(texts()).toContain('photos.migration.hint');
    expect(find('migration-bar')!.props.accessibilityValue).toMatchObject({ now: 25 });
  });

  it('shows the decrypt title when decrypting', async () => {
    mockLock.progress = { kind: 'decrypt', done: 0, total: 4 };
    await mount();
    expect(texts()).toContain('photos.migration.decryptTitle');
  });

  it('every string exists in pl.json', () => {
    const m = pl.photos.migration as Record<string, string>;
    for (const k of ['encryptTitle', 'decryptTitle', 'count', 'hint']) expect(m[k]).toBeTruthy();
    expect(m.count).toContain('{{done}}');
    expect(m.count).toContain('{{total}}');
  });
});
