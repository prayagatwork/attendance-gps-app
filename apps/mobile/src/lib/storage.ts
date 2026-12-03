import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MobileBootstrap } from "@fieldmark/shared";
import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "fieldmark.auth-session.v2";
const LEGACY_TOKEN_KEY = "fieldmark.auth-token.v1";
const LEGACY_USER_ID_KEY = "fieldmark.auth-user-id.v1";
const CONSENT_PREFIX = "fieldmark.location-consent.v1";
const BOOTSTRAP_PREFIX = "fieldmark.bootstrap.v1";

export interface AuthSession {
  accessToken: string;
  refreshToken: string | null;
  userId: string | null;
}

let authMutation: Promise<void> = Promise.resolve();

function withAuthMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = authMutation.catch(() => undefined).then(operation);
  authMutation = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function parseAuthSession(value: string | null): AuthSession | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<AuthSession>;
    if (
      typeof parsed.accessToken !== "string" ||
      !parsed.accessToken ||
      typeof parsed.refreshToken !== "string" ||
      !parsed.refreshToken ||
      typeof parsed.userId !== "string" ||
      !parsed.userId
    ) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      userId: parsed.userId,
    };
  } catch {
    return null;
  }
}

async function readAuthSession(): Promise<AuthSession | null> {
  const current = parseAuthSession(await SecureStore.getItemAsync(SESSION_KEY));
  if (current) return current;

  // A legacy access token remains usable until its first expiry, but cannot be
  // refreshed. The next successful login replaces it with a complete session.
  const [accessToken, userId] = await Promise.all([
    SecureStore.getItemAsync(LEGACY_TOKEN_KEY),
    SecureStore.getItemAsync(LEGACY_USER_ID_KEY),
  ]);
  if (!accessToken) return null;
  return { accessToken, refreshToken: null, userId };
}

function sameSession(first: AuthSession, second: AuthSession): boolean {
  return (
    first.accessToken === second.accessToken &&
    first.refreshToken === second.refreshToken &&
    first.userId === second.userId
  );
}

async function writeAuthSession(session: AuthSession): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
  await Promise.all([
    SecureStore.deleteItemAsync(LEGACY_TOKEN_KEY),
    SecureStore.deleteItemAsync(LEGACY_USER_ID_KEY),
  ]);
}

export function getAuthSession(): Promise<AuthSession | null> {
  return withAuthMutation(readAuthSession);
}

export function setAuthSession(session: {
  accessToken: string;
  refreshToken: string;
  userId: string;
}): Promise<void> {
  return withAuthMutation(() => writeAuthSession(session));
}

export function replaceAuthTokens(
  expected: AuthSession,
  next: { accessToken: string; refreshToken: string },
): Promise<AuthSession | null> {
  return withAuthMutation(async () => {
    const current = await readAuthSession();
    if (!current || !sameSession(current, expected)) return null;
    const updated: AuthSession = {
      accessToken: next.accessToken,
      refreshToken: next.refreshToken,
      userId: current.userId,
    };
    await writeAuthSession(updated);
    return updated;
  });
}

export function clearAuthSession(expected?: AuthSession): Promise<boolean> {
  return withAuthMutation(async () => {
    if (expected) {
      const current = await readAuthSession();
      if (!current || !sameSession(current, expected)) return false;
    }
    await Promise.all([
      SecureStore.deleteItemAsync(SESSION_KEY),
      SecureStore.deleteItemAsync(LEGACY_TOKEN_KEY),
      SecureStore.deleteItemAsync(LEGACY_USER_ID_KEY),
    ]);
    return true;
  });
}

export async function hasLocationConsent(userId: string): Promise<boolean> {
  return (
    (await AsyncStorage.getItem(`${CONSENT_PREFIX}:${userId}`)) === "accepted"
  );
}

export async function acceptLocationConsent(userId: string): Promise<void> {
  await AsyncStorage.setItem(`${CONSENT_PREFIX}:${userId}`, "accepted");
}

export async function cacheBootstrap(
  bootstrap: MobileBootstrap,
): Promise<void> {
  await AsyncStorage.setItem(
    `${BOOTSTRAP_PREFIX}:${bootstrap.user.id}`,
    JSON.stringify(bootstrap),
  );
}

export async function getCachedBootstrap(
  userId: string,
): Promise<MobileBootstrap | null> {
  const value = await AsyncStorage.getItem(`${BOOTSTRAP_PREFIX}:${userId}`);
  if (!value) return null;
  try {
    return JSON.parse(value) as MobileBootstrap;
  } catch {
    await AsyncStorage.removeItem(`${BOOTSTRAP_PREFIX}:${userId}`);
    return null;
  }
}
