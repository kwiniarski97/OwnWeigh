import { describe, expect, it } from 'vitest';
import { resolveViewing } from '../src/features/viewing/viewing';

const vis = [{ ownerId: 'bob', displayName: 'Bob', categories: [] }];

describe('resolveViewing', () => {
  it('defaults to me', () => {
    expect(resolveViewing('me', null, vis)).toBe('me');
  });
  it('keeps a selected owner who still shares', () => {
    expect(resolveViewing('me', 'bob', vis)).toBe('bob');
  });
  it('falls back to me when the owner disappears', () => {
    expect(resolveViewing('me', 'bob', [])).toBe('me');
  });
});
