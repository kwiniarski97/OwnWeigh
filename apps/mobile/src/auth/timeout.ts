import { OfflineError } from '../api/errors';

export const IDP_TIMEOUT_MS = 20_000;

/** Rejects with OfflineError when `work` takes longer than `ms`. */
export function withTimeout<T>(work: Promise<T>, ms: number = IDP_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new OfflineError()), ms);
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error('failed'));
      },
    );
  });
}
