import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey, SignJWT } from 'jose';

export const TEST_ISSUER = 'https://issuer.test/realms/wr';
export const TEST_CLIENT_ID = 'weight-record-app';

export type TestIssuer = {
  jwks: JWTVerifyGetKey;
  sign(claims: Partial<JWTPayload> & { sub: string; [k: string]: unknown }, opts?: { expiresIn?: string; alg?: string }): Promise<string>;
};

export async function makeIssuer(): Promise<TestIssuer> {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  return {
    jwks: createLocalJWKSet({ keys: [jwk] }),
    sign(claims, opts = {}) {
      const alg = opts.alg ?? 'RS256';
      return new SignJWT({ azp: TEST_CLIENT_ID, ...claims })
        .setProtectedHeader({ alg, kid: 'k1' })
        .setIssuer(claims.iss ?? TEST_ISSUER)
        .setIssuedAt()
        .setExpirationTime(opts.expiresIn ?? '5m')
        .sign(privateKey);
    },
  };
}
