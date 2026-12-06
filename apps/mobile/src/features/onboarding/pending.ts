import type { ConfigResponse } from '@wr/shared';

export type PendingServer = { url: string; config: ConfigResponse };

let pending: PendingServer | null = null;

// Task 18 folds this into the session context.
export function setPendingServer(value: PendingServer | null): void {
  pending = value;
}

export function getPendingServer(): PendingServer | null {
  return pending;
}
