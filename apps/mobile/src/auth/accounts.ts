import * as Crypto from 'expo-crypto';
import { configResponseSchema, type ConfigResponse } from '@ow/shared';
import { secureStorage } from './secure-storage';

export type AccountRecord = {
  serverUrl: string;
  userId: string;
  displayName: string;
  config: ConfigResponse;
};

const CURRENT_ACCOUNT_KEY = 'currentAccount';

/** First 16 hex characters of SHA-256(serverUrl + '|' + userId). Names per-account storage. */
export async function accountKey(serverUrl: string, userId: string): Promise<string> {
  const hex = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${serverUrl}|${userId}`,
  );
  return hex.slice(0, 16);
}

export async function getCurrentAccount(): Promise<AccountRecord | null> {
  const raw = await secureStorage.getItem(CURRENT_ACCOUNT_KEY);
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<AccountRecord>;
    const config = configResponseSchema.safeParse(v.config);
    if (
      typeof v.serverUrl !== 'string' ||
      typeof v.userId !== 'string' ||
      typeof v.displayName !== 'string' ||
      !config.success
    ) {
      return null;
    }
    return {
      serverUrl: v.serverUrl,
      userId: v.userId,
      displayName: v.displayName,
      config: config.data,
    };
  } catch {
    return null;
  }
}

export async function setCurrentAccount(account: AccountRecord): Promise<void> {
  await secureStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(account));
}

export async function clearCurrentAccount(): Promise<void> {
  await secureStorage.deleteItem(CURRENT_ACCOUNT_KEY);
}

export function tokenStorageKey(key: string): string {
  return `tokens.${key}`;
}
