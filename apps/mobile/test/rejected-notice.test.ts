import { describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../src/auth/token-store';
// The hook's native storage is not used by these tests.
vi.mock('../src/auth/secure-storage', () => ({ secureStorage: {} }));
import {
  REJECTED_DISMISSED_KEY,
  loadDismissedAt,
  nextDismissedAt,
  rejectedNoticeVisible,
  saveDismissedAt,
} from '../src/sync/rejected-notice';

describe('rejected changes notice', () => {
  it('shows only while more changes are rejected than when it was hidden', () => {
    expect(rejectedNoticeVisible(0, 0)).toBe(false);
    expect(rejectedNoticeVisible(2, 0)).toBe(true);
    expect(rejectedNoticeVisible(2, 2)).toBe(false);
    expect(rejectedNoticeVisible(3, 2)).toBe(true);
  });

  it('lets the mark follow the count down so the next rejection shows it again', () => {
    expect(nextDismissedAt(1, 3)).toBe(1);
    expect(nextDismissedAt(0, 3)).toBe(0);
    expect(nextDismissedAt(5, 3)).toBe(3);
    expect(rejectedNoticeVisible(2, nextDismissedAt(1, 3))).toBe(true);
  });

  it('stores the mark, clears it at zero, and reads junk as zero', async () => {
    const s = memoryStorage();
    expect(await loadDismissedAt(s)).toBe(0);
    await saveDismissedAt(s, 4);
    expect(await loadDismissedAt(s)).toBe(4);
    await saveDismissedAt(s, 0);
    expect(await s.getItem(REJECTED_DISMISSED_KEY)).toBeNull();
    await s.setItem(REJECTED_DISMISSED_KEY, 'x');
    expect(await loadDismissedAt(s)).toBe(0);
  });
});
