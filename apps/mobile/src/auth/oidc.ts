import {
  AuthRequest,
  exchangeCodeAsync,
  fetchDiscoveryAsync,
  makeRedirectUri,
  refreshAsync,
  type DiscoveryDocument,
  type TokenResponse,
} from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import type { ConfigResponse } from '@wr/shared';
import { OfflineError } from '../api/errors';
import { isDevBuild } from '../config';
import { assertSecureEndpoints } from './discovery';
import { withTimeout } from './timeout';
import type { Tokens } from './token-store';

// Completes a pending auth session if the app was reopened through the redirect.
WebBrowser.maybeCompleteAuthSession();

/** The user closed the browser or denied access. */
export class SignInCancelledError extends Error {
  constructor() {
    super('sign-in cancelled');
    this.name = 'SignInCancelledError';
  }
}

/** The identity provider returned an error. Never carries token material. */
export class SignInFailedError extends Error {
  constructor() {
    super('sign-in failed');
    this.name = 'SignInFailedError';
  }
}

const DEFAULT_LIFETIME_S = 300;

function toTokens(res: TokenResponse): Tokens {
  return {
    accessToken: res.accessToken,
    refreshToken: res.refreshToken ?? null,
    expiresAt: Date.now() + (res.expiresIn ?? DEFAULT_LIFETIME_S) * 1000,
  };
}

const discoveryCache = new Map<string, DiscoveryDocument>();

async function discover(issuer: string): Promise<DiscoveryDocument> {
  const cached = discoveryCache.get(issuer);
  if (cached) return cached;
  let doc: DiscoveryDocument;
  try {
    doc = await withTimeout(fetchDiscoveryAsync(issuer));
  } catch {
    throw new OfflineError();
  }
  assertSecureEndpoints(doc, { allowHttp: isDevBuild() });
  discoveryCache.set(issuer, doc);
  return doc;
}

export async function signIn(config: ConfigResponse, scheme: string): Promise<Tokens> {
  const discovery = await discover(config.issuer);
  const redirectUri = makeRedirectUri({ scheme, path: 'auth/callback' });
  const request = new AuthRequest({
    clientId: config.clientId,
    redirectUri,
    scopes: config.scopes,
    usePKCE: true,
  });
  const result = await request.promptAsync(discovery);
  if (result.type === 'cancel' || result.type === 'dismiss' || result.type === 'locked') {
    throw new SignInCancelledError();
  }
  if (result.type !== 'success') throw new SignInFailedError();
  const code = result.params.code;
  if (!code || !request.codeVerifier) throw new SignInFailedError();
  try {
    const token = await withTimeout(
      exchangeCodeAsync(
        {
          clientId: config.clientId,
          code,
          redirectUri,
          extraParams: { code_verifier: request.codeVerifier },
        },
        discovery,
      ),
    );
    return toTokens(token);
  } catch (e) {
    if (e instanceof OfflineError || e instanceof TypeError) throw new OfflineError();
    throw new SignInFailedError();
  }
}

export async function refresh(config: ConfigResponse, refreshToken: string): Promise<Tokens> {
  const discovery = await discover(config.issuer);
  const token = await withTimeout(
    refreshAsync({ clientId: config.clientId, refreshToken, scopes: config.scopes }, discovery),
  );
  return toTokens(token);
}
