import { describe, expect, it } from 'vitest';
import { classifyBioError } from '../src/lock/bio-error';

describe('classifyBioError', () => {
  it('treats a missing enrolment as unavailable', () => {
    expect(
      classifyBioError('Could not authenticate the user: No biometrics are currently enrolled'),
    ).toBe('unavailable');
  });
  it('treats an invalidated key as unavailable', () => {
    expect(classifyBioError('Key permanently invalidated')).toBe('unavailable');
  });
  it.each([
    'User canceled the authentication',
    'Unknown error (code: 5). Operacja anulowana',
    'Timeout. Upłynął limit czasu',
    'Lockout',
    'Authentication is already in progress',
  ])('treats %s as a temporary failure', (m) => {
    expect(classifyBioError(m)).toBe('cancelled');
  });
});
