export class InsecureEndpointError extends Error {
  constructor() {
    super('insecure identity provider endpoint');
    this.name = 'InsecureEndpointError';
  }
}

/** Authorization and token endpoints must be https (http only in the dev variant). */
export function assertSecureEndpoints(
  doc: { authorizationEndpoint?: string; tokenEndpoint?: string },
  opts: { allowHttp: boolean },
): void {
  for (const url of [doc.authorizationEndpoint, doc.tokenEndpoint]) {
    if (!url) throw new InsecureEndpointError();
    const lower = url.toLowerCase();
    const ok = lower.startsWith('https://') || (opts.allowHttp && lower.startsWith('http://'));
    if (!ok) throw new InsecureEndpointError();
  }
}
