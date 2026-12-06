import Constants from 'expo-constants';
import { compareVersions, configResponseSchema, type ConfigResponse } from '@wr/shared';

export type ValidateResult =
  { ok: true; url: string } | { ok: false; error: 'invalid' | 'https_required' };

export type FetchConfigResult =
  | { ok: true; config: ConfigResponse }
  | { ok: false; error: 'unreachable' | 'not_weight_record' | 'app_too_old' | 'issuer_not_https' };

const FETCH_TIMEOUT_MS = 10_000;

export function validateServerUrl(input: string, opts: { allowHttp: boolean }): ValidateResult {
  const trimmed = input.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return { ok: false, error: 'invalid' };
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(trimmed);
  const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : 'https';
  if (scheme !== 'http' && scheme !== 'https') return { ok: false, error: 'invalid' };
  const rest = schemeMatch ? trimmed.slice(schemeMatch[0].length) : trimmed;
  if (rest.includes('://')) return { ok: false, error: 'invalid' };

  const slash = rest.indexOf('/');
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  let path = slash === -1 ? '' : rest.slice(slash);
  if (authority === '' || /[@?#\\]/.test(authority) || /[?#]/.test(path))
    return { ok: false, error: 'invalid' };
  const hostPort = /^(\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9._-]+)(?::(\d{1,5}))?$/.exec(authority);
  if (!hostPort) return { ok: false, error: 'invalid' };
  if (hostPort[2] !== undefined && (Number(hostPort[2]) < 1 || Number(hostPort[2]) > 65535)) {
    return { ok: false, error: 'invalid' };
  }

  path = path.replace(/\/+$/, '');
  if (path.toLowerCase() === '/api') path = '';

  if (scheme === 'http' && !opts.allowHttp) return { ok: false, error: 'https_required' };
  return { ok: true, url: `${scheme}://${authority.toLowerCase()}${path}` };
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export async function fetchServerConfig(
  url: string,
  fetchFn: FetchFn = fetch,
  appVersion: string = Constants.expoConfig?.version ?? '0.0.0',
  opts: { allowHttp: boolean } = { allowHttp: false },
): Promise<FetchConfigResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  let body: unknown;
  try {
    res = await fetchFn(`${url}/api/config`, { signal: controller.signal });
    if (!res.ok) return { ok: false, error: 'not_weight_record' };
    try {
      body = await res.json();
    } catch {
      return { ok: false, error: controller.signal.aborted ? 'unreachable' : 'not_weight_record' };
    }
  } catch {
    return { ok: false, error: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
  const parsed = configResponseSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: 'not_weight_record' };
  // The issuer must be https too (dev variant may use http), or tokens would travel in clear.
  if (!opts.allowHttp && !parsed.data.issuer.toLowerCase().startsWith('https://'))
    return { ok: false, error: 'issuer_not_https' };
  if (compareVersions(appVersion, parsed.data.minAppVersion) < 0)
    return { ok: false, error: 'app_too_old' };
  return { ok: true, config: parsed.data };
}
