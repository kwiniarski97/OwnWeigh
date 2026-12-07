import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

const base = {
  OIDC_ISSUER: 'http://localhost:8080/realms/ownweigh',
  OIDC_CLIENT_ID: 'x',
  PUBLIC_URL: 'http://localhost:3000',
};

describe('parseEnv', () => {
  it('throws and names the missing keys', () => {
    expect(() => parseEnv({})).toThrow(/OIDC_ISSUER/);
  });

  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({
      OIDC_GROUPS_CLAIM: 'groups',
      PORT: 3000,
      LOG_LEVEL: 'log',
      DATA_DIR: '/data',
      MIN_APP_VERSION: '0.1.0',
      BODY_LIMIT: '2mb',
      PHOTO_MAX_BYTES: 10485760,
    });
    expect(env.OIDC_AUDIENCE).toBeUndefined();
    expect(env.OIDC_REQUIRED_GROUP).toBeUndefined();
    expect(env.TRUST_PROXY).toBeUndefined();
  });

  it('coerces PORT and keeps optional values', () => {
    const env = parseEnv({ ...base, PORT: '8081', OIDC_REQUIRED_GROUP: 'ow' });
    expect(env.PORT).toBe(8081);
    expect(env.OIDC_REQUIRED_GROUP).toBe('ow');
  });

  it('keeps TRUST_PROXY as a string and treats empty as unset', () => {
    expect(parseEnv({ ...base, TRUST_PROXY: 'loopback' }).TRUST_PROXY).toBe('loopback');
    expect(parseEnv({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe('1');
    expect(parseEnv({ ...base, TRUST_PROXY: '' }).TRUST_PROXY).toBeUndefined();
  });

  it('rejects a bad MIN_APP_VERSION and never prints values', () => {
    let message = '';
    try {
      parseEnv({ ...base, MIN_APP_VERSION: 'secret-not-semver', LOG_LEVEL: 'shouty' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/MIN_APP_VERSION/);
    expect(message).toMatch(/LOG_LEVEL/);
    expect(message).not.toContain('secret-not-semver');
    expect(message).not.toContain('shouty');
  });
});
