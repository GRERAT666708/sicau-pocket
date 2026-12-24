/**
 * 安全凭据与统一认证会话持久化（基于 expo-secure-store：iOS Keychain / Android Keystore）。
 *
 * 隐私原则：
 *  - 会话 Cookie 默认加密存于系统安全存储，不包含密码；
 *  - 只有用户显式打开「记住密码」时才写入 `sicau.credentials.v1`；
 *  - Web 等不支持 SecureStore 的环境退回内存态，不写明文 localStorage。
 */

import type { StoredCookie } from './cookieJar';
import { diagLog } from './diagLog';

type SecureStoreModule = typeof import('expo-secure-store');

let secureStoreMod: SecureStoreModule | null | undefined;

function getSecureStore(): SecureStoreModule | null {
  if (secureStoreMod !== undefined) return secureStoreMod;
  try {
    // 按需懒加载，避免原生模块缺失或初始化异常在 JS Bundle 顶层直接导致闪退
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    secureStoreMod = require('expo-secure-store') as SecureStoreModule;
  } catch (err) {
    secureStoreMod = null;
    diagLog('error', 'storage', `SecureStore 模块加载失败: ${err instanceof Error ? err.message : 'unknown'}`);
  }
  return secureStoreMod;
}

export const SESSION_KEY = 'sicau.session.v1';
export const CREDENTIALS_KEY = 'sicau.credentials.v1';

export type AuthUserProfile = {
  username: string;
  userType: string;
  loggedInAt: number;
  /** 统一认证 /user/info 返回的真实姓名（若上游提供，仅存本机） */
  displayName?: string;
};

export type WebVPNState = {
  redirect: string;
  lastJiaowuPath: string;
  jiaowuReady: boolean;
};

export type PersistedAuthSession = {
  version: 1;
  savedAt: number;
  cookies: StoredCookie[];
  user: AuthUserProfile;
  webvpn: WebVPNState;
};

export type SavedCredentials = {
  username: string;
  password: string;
};

const memoryFallback = new Map<string, string>();
let secureAvailableCache: boolean | null = null;

async function isSecureAvailable(): Promise<boolean> {
  if (secureAvailableCache !== null) return secureAvailableCache;
  const mod = getSecureStore();
  if (!mod) {
    secureAvailableCache = false;
    return false;
  }
  try {
    const avail = await mod.isAvailableAsync();
    secureAvailableCache = avail;
    return avail;
  } catch {
    // 瞬时异常不永久缓存为不可用，下次重试
    return false;
  }
}

async function readSecret(key: string): Promise<string | null> {
  if (await isSecureAvailable()) {
    const mod = getSecureStore();
    if (mod) {
      try {
        return await mod.getItemAsync(key);
      } catch (err) {
        diagLog('error', 'storage', `SecureStore 读取失败: ${err instanceof Error ? err.message : 'unknown'}`);
        return memoryFallback.get(key) ?? null;
      }
    }
  }
  return memoryFallback.get(key) ?? null;
}

async function writeSecret(key: string, value: string): Promise<void> {
  if (await isSecureAvailable()) {
    const mod = getSecureStore();
    if (mod) {
      try {
        await mod.setItemAsync(key, value);
        return;
      } catch (err) {
        diagLog('error', 'storage', `SecureStore 写入失败: ${err instanceof Error ? err.message : 'unknown'}`);
      }
    }
  }
  memoryFallback.set(key, value);
}

async function deleteSecret(key: string): Promise<void> {
  memoryFallback.delete(key);
  if (await isSecureAvailable()) {
    const mod = getSecureStore();
    if (mod) {
      try {
        await mod.deleteItemAsync(key);
      } catch (err) {
        diagLog('error', 'storage', `SecureStore 删除失败: ${err instanceof Error ? err.message : 'unknown'}`);
      }
    }
  }
}

export async function loadPersistedSession(): Promise<PersistedAuthSession | null> {
  try {
    const raw = await readSecret(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedAuthSession;
    if (
      !parsed ||
      parsed.version !== 1 ||
      !parsed.user?.username ||
      !Array.isArray(parsed.cookies) ||
      !parsed.webvpn ||
      typeof parsed.webvpn !== 'object'
    ) {
      await deleteSecret(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch (err) {
    diagLog('error', 'storage', `读取安全会话失败: ${err instanceof Error ? err.message : 'unknown'}`);
    return null;
  }
}

export async function savePersistedSession(session: PersistedAuthSession): Promise<void> {
  try {
    const payload = JSON.stringify(session);
    await writeSecret(SESSION_KEY, payload);
  } catch (err) {
    diagLog('error', 'storage', `保存安全会话失败: ${err instanceof Error ? err.message : 'unknown'}`);
  }
}

export async function deletePersistedSession(): Promise<void> {
  try {
    await deleteSecret(SESSION_KEY);
  } catch (err) {
    diagLog('error', 'storage', `删除安全会话失败: ${err instanceof Error ? err.message : 'unknown'}`);
  }
}

export async function loadSavedCredentials(): Promise<SavedCredentials | null> {
  try {
    const raw = await readSecret(CREDENTIALS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedCredentials;
    if (!parsed?.username || !parsed?.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveCredentials(creds: SavedCredentials): Promise<void> {
  try {
    await writeSecret(CREDENTIALS_KEY, JSON.stringify(creds));
  } catch (err) {
    diagLog('error', 'storage', `保存凭据失败: ${err instanceof Error ? err.message : 'unknown'}`);
  }
}

export async function clearSavedCredentials(): Promise<void> {
  try {
    await deleteSecret(CREDENTIALS_KEY);
  } catch (err) {
    diagLog('error', 'storage', `清除已保存凭据失败: ${err instanceof Error ? err.message : 'unknown'}`);
  }
}
