import { describe, expect, it, vi } from 'vitest';
import { memoryStorage, type KeyValueStorage } from '../src/auth/token-store';
// The hook's native storage is not used by these tests.
vi.mock('../src/auth/secure-storage', () => ({ secureStorage: {} }));
import { BLUR_KEY, loadBlur, saveBlur } from '../src/features/photos/blur-setting';

describe('blur setting', () => {
  it("blur defaults to on; '0' turns it off; anything unreadable is on", async () => {
    const storage = memoryStorage();
    expect(await loadBlur(storage)).toBe(true);
    await storage.setItem(BLUR_KEY, '0');
    expect(await loadBlur(storage)).toBe(false);
    await storage.setItem(BLUR_KEY, 'garbage');
    expect(await loadBlur(storage)).toBe(true);
    const broken: KeyValueStorage = {
      getItem: () => Promise.reject(new Error('keystore')),
      setItem: () => Promise.resolve(),
      deleteItem: () => Promise.resolve(),
    };
    expect(await loadBlur(broken)).toBe(true);
  });

  it('saveBlur stores 1 or 0 under ow.photoBlur', async () => {
    const storage = memoryStorage();
    await saveBlur(storage, false);
    expect(BLUR_KEY).toBe('ow.photoBlur');
    expect(await storage.getItem('ow.photoBlur')).toBe('0');
    expect(await loadBlur(storage)).toBe(false);
    await saveBlur(storage, true);
    expect(await storage.getItem('ow.photoBlur')).toBe('1');
  });
});
