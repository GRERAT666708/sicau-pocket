/**
 * 四川农业大学 WebVPN + 川农e认证（auth.sicau.edu.cn）统一认证客户端。
 *
 * 特性：
 *  - 支持账号密码 + 图形验证码、短信验证码、微信扫码 3 种登录方式；
 *  - 手动处理重定向（强制 HTTPS），自动将 jiaowu / auth 重定向映射回 WebVPN 代理；
 *  - 请求超时与响应体大小上限；
 *  - `sessionGeneration` 代际隔离：退出登录或换号后，在途请求与迟到响应/错误一律丢弃；
 *  - 冷启动恢复会话离线安全：仅在服务端明确拒绝（401/403/登录页）时清除本地会话；
 *  - 敏感信息（密码、Cookie 值、验证码文本）绝不写入日志。
 */

import { CookieJar, readSetCookieHeaders } from './cookieJar';
import { diagLog } from './diagLog';
import { decodeGb2312 } from './gb2312';
import { isAuthenticationPage } from './html';
import { cleanPersonName } from './person';
import {
  clearSavedCredentials,
  deletePersistedSession,
  loadPersistedSession,
  loadSavedCredentials,
  saveCredentials,
  savePersistedSession,
  type AuthUserProfile,
  type SavedCredentials,
  type WebVPNState,
} from './secureSession';
import {
  decryptAuthResponse,
  parseCaptchaPayload,
  type CaptchaChallenge,
  type JsonValue,
} from './sicauCrypto';

export type { AuthUserProfile, CaptchaChallenge, SavedCredentials };

export const SICAU_ENDPOINTS = {
  webvpnOrigin: 'https://webvpn.sicau.edu.cn',
  authProxyPrefix:
    'https://webvpn.sicau.edu.cn/https/77726476706e69737468656265737421f1e25594692361537f1dc7a99c406d36ef',
  defaultJiaowuRedirect:
    '/https/77726476706e69737468656265737421fafe409330252643770b88b9d65027203418e0/',
  webvpnAppId: 'aea49a21-6b26-4e8f-bcfc-80e3de591c93',
  jiaowuAppId: 'b54a2f27-f7ba-4b91-bbf0-3b2b12244d14',
  jiaowuCasService: 'https://jiaowu.sicau.edu.cn/jiaoshi/aspsso/caslogin.asp',
  authMarker: 'vpn-12-o2-auth.sicau.edu.cn',
  jiaowuVerifyPath: '/xuesheng/kao/kao/xuesheng.asp?title_id1=01',
} as const;

export type WechatLoginStatus = 'pending' | 'scanned' | 'bindRequired' | 'expired' | 'success';

export type WechatLoginState = {
  state: string;
  url: string;
  status: WechatLoginStatus;
  message: string;
  expiresAt: number;
  user?: AuthUserProfile | null;
};

export type SicauAuthErrorCode =
  | 'cancelled'
  | 'auth_expired'
  | 'invalid_captcha'
  | 'invalid_credentials'
  | 'validation'
  | 'timeout'
  | 'network'
  | 'invalid_response'
  | 'upstream';

export class SicauAuthError extends Error {
  readonly code: SicauAuthErrorCode;
  constructor(code: SicauAuthErrorCode, message: string) {
    super(message);
    this.name = 'SicauAuthError';
    this.code = code;
  }
}

export type HttpResponseSnapshot = {
  status: number;
  headers: Record<string, string>;
  setCookieHeaders: string[];
  bodyBytes: Uint8Array;
};

export type HttpExecutor = (init: {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}) => Promise<HttpResponseSnapshot>;

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 10;

const defaultExecutor: HttpExecutor = async ({ url, method, headers, body, signal }) => {
  const res = await fetch(url, {
    method,
    headers,
    body,
    redirect: 'manual',
    // 禁用系统原生 Cookie 共享，确保所有请求完全由自维护 CookieJar 控制
    credentials: 'omit',
    signal,
  });
  const headerMap: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    headerMap[k.toLowerCase()] = v;
  });
  const declaredLen = Number(headerMap['content-length']);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_RESPONSE_BYTES) {
    throw new SicauAuthError('invalid_response', '学校系统响应过大，已中止');
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_RESPONSE_BYTES) {
    throw new SicauAuthError('invalid_response', '学校系统响应过大，已中止');
  }
  return {
    status: res.status,
    headers: headerMap,
    setCookieHeaders: readSetCookieHeaders(res),
    bodyBytes: new Uint8Array(buf),
  };
};

function decodeUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      // fall through
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const c = bytes[i];
    if (c < 0x80) out += String.fromCharCode(c);
    else if (c < 0xe0) {
      out += String.fromCharCode(((c & 0x1f) << 6) | (bytes[++i] & 0x3f));
    } else if (c < 0xf0) {
      out += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[++i] & 0x3f) << 6) | (bytes[++i] & 0x3f));
    } else {
      const code =
        ((c & 0x07) << 18) |
        ((bytes[++i] & 0x3f) << 12) |
        ((bytes[++i] & 0x3f) << 6) |
        (bytes[++i] & 0x3f);
      const cp = code - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function firstValue(root: JsonValue, path: string[]): JsonValue | undefined {
  let cur: JsonValue | undefined = root;
  for (const part of path) {
    if (cur && typeof cur === 'object') {
      if (Array.isArray(cur)) {
        const idx = Number(part);
        cur = Number.isInteger(idx) && idx >= 0 && idx < cur.length ? cur[idx] : undefined;
      } else {
        cur = cur[part];
      }
    } else {
      return undefined;
    }
  }
  return cur;
}

function firstString(root: JsonValue, paths: string[][]): string | null {
  for (const path of paths) {
    const val = firstValue(root, path);
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    if (typeof val === 'boolean') return val ? 'true' : 'false';
  }
  return null;
}

const DISPLAY_NAME_PATHS = [
  ['name'],
  ['realName'],
  ['realname'],
  ['real_name'],
  ['displayName'],
  ['fullName'],
  ['trueName'],
  ['nickName'],
  ['nick_name'],
  ['xm'],
  ['cn'],
  ['userInfo', 'name'],
  ['userInfo', 'realName'],
  ['data', 'name'],
  ['data', 'realName'],
  ['data', 'realname'],
  ['data', 'real_name'],
  ['data', 'displayName'],
  ['data', 'fullName'],
  ['data', 'trueName'],
  ['data', 'nickName'],
  ['data', 'nick_name'],
  ['data', 'xm'],
  ['data', 'cn'],
  ['data', 'user', 'name'],
  ['data', 'user', 'realName'],
  ['data', 'userInfo', 'name'],
];

function extractDisplayName(info: JsonValue, username: string): string | undefined {
  for (const path of DISPLAY_NAME_PATHS) {
    const val = firstValue(info, path);
    if (typeof val !== 'string') continue;
    if (val.trim() === username.trim()) continue;
    const cleaned = cleanPersonName(val);
    if (cleaned) return cleaned;
  }
  // 已确认 WebVPN /user/info 不含姓名字段，保留安静降级
  return undefined;
}

function isFailurePayload(payload: JsonValue): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return true;
  const code = firstString(payload, [['code'], ['status'], ['errcode'], ['errorCode']]);
  if (code && code !== '200' && code.toLowerCase() !== 'success') return true;
  if (payload.success === false || payload.ok === false) return true;
  const type = (firstString(payload, [['type'], ['result']]) ?? '').toLowerCase();
  return ['error', 'fail', 'failed', 'false'].includes(type);
}

function authMessage(payload: JsonValue, fallback: string): string {
  const msg =
    firstString(payload, [
      ['msg'],
      ['message'],
      ['error'],
      ['error_description'],
      ['reason'],
      ['detail'],
      ['data'],
      ['data', 'msg'],
      ['data', 'message'],
      ['data', 'error'],
      ['data', 'error_description'],
      ['data', 'reason'],
      ['data', 'detail'],
      ['data', 'tips'],
      ['data', 'desc'],
    ])
      ?.replace(/\s+/g, ' ')
      .trim() || fallback;

  if (/验证码|captcha|verify\s*code|code\s*(?:error|invalid|expired)|校验码/i.test(msg)) {
    if (/过期|expired|timeout|超时/i.test(msg)) return '验证码已过期，请刷新验证码后重试';
    if (/错误|不正确|invalid|error/i.test(msg)) return '验证码错误，请刷新验证码后重试';
  }
  return msg;
}

function mapAuthError(err: unknown): SicauAuthError {
  if (err instanceof SicauAuthError && (err.code === 'cancelled' || err.code === 'timeout' || err.code === 'network')) {
    return err;
  }
  const msg = err instanceof Error ? err.message : '认证失败';
  if (/验证码|captcha|校验码/i.test(msg)) return new SicauAuthError('invalid_captcha', msg);
  if (/密码|口令|password|账号|账户|用户名|number|credentials/i.test(msg)) {
    return new SicauAuthError('invalid_credentials', msg.startsWith('账号或密码错误') ? msg : `账号或密码错误：${msg}`);
  }
  return err instanceof SicauAuthError ? err : new SicauAuthError('upstream', msg || '认证服务暂不可用');
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length === 11 && digits.startsWith('1') ? digits : '';
}

/** 归一化图形验证码输入：去除首尾及中间空白，将全角数字/字母转换为半角 */
export function normalizeCaptchaInput(raw: string): string {
  return raw
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, '');
}

export function normalizeJiaowuPath(value: string): string {
  const source = value.replace(/&amp;/g, '&').trim();
  if (/^https?:\/\//i.test(source)) {
    try {
      const url = new URL(source);
      const q = url.search;
      if (url.hostname.toLowerCase() === 'jiaowu.sicau.edu.cn') {
        return `${url.pathname}${q}`;
      }
      if (url.hostname.toLowerCase() === 'webvpn.sicau.edu.cn' && url.pathname.startsWith('/https/')) {
        const parts = url.pathname.split('/');
        if (parts.length >= 4) {
          return `/${parts.slice(3).join('/')}${q}`;
        }
      }
      return `${url.pathname}${q}`;
    } catch {
      // fall through
    }
  }
  if (source.startsWith('/https/')) {
    const parts = source.split('/');
    if (parts.length >= 4) return `/${parts.slice(3).join('/')}`;
  }
  return source.startsWith('/') ? source : `/${source}`;
}

export function resolveJiaowuHref(basePath: string, href: string): string {
  const source = href.replace(/&amp;/g, '&').trim();
  if (!source) return normalizeJiaowuPath(basePath);
  if (/^(https?:)?\/\//i.test(source) || source.startsWith('/')) {
    return normalizeJiaowuPath(source);
  }
  if (/^(javascript|mailto):/i.test(source)) return normalizeJiaowuPath(basePath);

  const baseNoQuery = normalizeJiaowuPath(basePath).split('?')[0] || '/';
  if (source.startsWith('?')) return `${baseNoQuery}${source}`;
  const baseDir = baseNoQuery.endsWith('/')
    ? baseNoQuery
    : `${baseNoQuery.slice(0, baseNoQuery.lastIndexOf('/') + 1)}`;

  const parts: string[] = [];
  for (const seg of `${baseDir}${source}`.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return `/${parts.join('/')}`;
}

function flattenPortalItems(root: JsonValue): Record<string, JsonValue>[] {
  const out: Record<string, JsonValue>[] = [];
  const visit = (node: JsonValue | undefined) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node === 'object') {
      out.push(node);
      for (const key of ['data', 'groups', 'children', 'resources', 'items', 'list']) {
        if (node[key]) visit(node[key]);
      }
    }
  };
  visit(root);
  return out;
}

const USER_ID_PATHS = [
  ['data', 'userId'],
  ['data', 'users', '0', 'id'],
  ['data', 'user', 'id'],
  ['userId'],
  ['users', '0', 'id'],
  ['user', 'id'],
];

const TICKET_PATHS = [['data', 'st'], ['data', 'ticket'], ['st'], ['ticket']];

export type SicauAuthClientOptions = {
  executor?: HttpExecutor;
  timeoutMs?: number;
  persist?: boolean;
};

export class SicauAuthClient {
  private readonly executor: HttpExecutor;
  private readonly timeoutMs: number;
  private readonly persistEnabled: boolean;

  private generation = 1;
  private cookieJar = new CookieJar();
  private user: AuthUserProfile | null = null;
  private webvpn: WebVPNState = { redirect: '', lastJiaowuPath: '/web/web/web/index.asp', jiaowuReady: false };
  private currentCaptchaUuid = '';
  private captchaInFlight: Promise<CaptchaChallenge> | null = null;
  private captchaSeq = 0;
  private webvpnPrimed = false;
  private currentWechatState: WechatLoginState | null = null;
  private smsPhone = '';
  private listeners = new Set<() => void>();

  constructor(opts: SicauAuthClientOptions = {}) {
    this.executor = opts.executor ?? defaultExecutor;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.persistEnabled = opts.persist ?? true;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  getGeneration(): number {
    return this.generation;
  }

  getCurrentUser(): AuthUserProfile | null {
    return this.user;
  }

  isLoggedIn(): boolean {
    return this.user !== null;
  }

  private checkGeneration(expected: number, signal?: AbortSignal): void {
    if (signal?.aborted || this.generation !== expected) {
      throw new SicauAuthError('cancelled', '请求已取消');
    }
  }

  private clearInMemorySession(): void {
    if (this.persistDebounceTimer) {
      clearTimeout(this.persistDebounceTimer);
      this.persistDebounceTimer = null;
    }
    this.generation += 1;
    this.cookieJar.clear();
    this.user = null;
    this.webvpn = { redirect: '', lastJiaowuPath: '/web/web/web/index.asp', jiaowuReady: false };
    this.currentCaptchaUuid = '';
    this.captchaInFlight = null;
    this.captchaSeq += 1;
    this.webvpnPrimed = false;
    this.currentWechatState = null;
    this.smsPhone = '';
    this.emit();
  }

  private persistChain: Promise<void> = Promise.resolve();
  private persistDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private schedulePersistSession(): void {
    if (!this.persistEnabled || !this.user) return;
    if (this.persistDebounceTimer) clearTimeout(this.persistDebounceTimer);
    this.persistDebounceTimer = setTimeout(() => {
      this.persistDebounceTimer = null;
      void this.persistSessionQuietly();
    }, 600);
  }

  private persistSessionQuietly(): Promise<void> {
    if (this.persistDebounceTimer) {
      clearTimeout(this.persistDebounceTimer);
      this.persistDebounceTimer = null;
    }
    if (!this.persistEnabled || !this.user) return Promise.resolve();
    const expectedGen = this.generation;
    const task = this.persistChain
      .catch(() => {})
      .then(async () => {
        if (!this.persistEnabled || !this.user || this.generation !== expectedGen) return;
        try {
          await savePersistedSession({
            version: 1,
            savedAt: Date.now(),
            cookies: this.cookieJar.getPersistedCookies(),
            user: this.user,
            webvpn: this.webvpn,
          });
        } catch (err) {
          diagLog('notice', 'storage', err instanceof Error ? `会话落盘失败：${err.message}` : '会话落盘失败');
        }
      });
    this.persistChain = task;
    return task;
  }

  invalidateJiaowuSession(): void {
    this.webvpn.jiaowuReady = false;
  }

  private buildWebvpnUrl(path: string, redirect = this.webvpn.redirect): string {
    const baseRedirect = redirect || SICAU_ENDPOINTS.defaultJiaowuRedirect;
    const prefix = baseRedirect.endsWith('/') ? baseRedirect : `${baseRedirect}/`;
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    const full = `${SICAU_ENDPOINTS.webvpnOrigin}${prefix}${cleanPath}`;
    if (!full.startsWith('https://')) throw new SicauAuthError('validation', '请求地址无效');
    return full;
  }

  private mapRedirect(location: string, currentUrl: string): string {
    const resolved = new URL(location, currentUrl);
    const host = resolved.hostname.toLowerCase();
    if (host === 'jiaowu.sicau.edu.cn') {
      return this.buildWebvpnUrl(`${resolved.pathname}${resolved.search}`);
    }
    if (host === 'auth.sicau.edu.cn') {
      let query = resolved.search;
      if (!query.includes(SICAU_ENDPOINTS.authMarker)) {
        query += query ? `&${SICAU_ENDPOINTS.authMarker}` : `?${SICAU_ENDPOINTS.authMarker}`;
      }
      return `${SICAU_ENDPOINTS.authProxyPrefix}${resolved.pathname}${query}`;
    }
    if (resolved.protocol !== 'https:') {
      throw new SicauAuthError('upstream', '上游重定向必须使用 HTTPS');
    }
    return resolved.toString();
  }

  private async perform(init: {
    url: string;
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    followRedirects?: boolean;
    signal?: AbortSignal;
    expectedGeneration?: number;
  }): Promise<HttpResponseSnapshot> {
    const expected = init.expectedGeneration ?? this.generation;
    let currentUrl = init.url;
    let method: 'GET' | 'POST' = init.method ?? 'GET';
    let body = init.body;
    let headers: Record<string, string> = { ...(init.headers ?? {}) };

    for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
      this.checkGeneration(expected, init.signal);
      if (!currentUrl.startsWith('https://')) {
        throw new SicauAuthError('validation', '仅允许 HTTPS 请求');
      }

      const reqHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 SICAU-Pocket/1.0',
        ...headers,
      };
      const cookie = this.cookieJar.headerFor(currentUrl);
      if (cookie) reqHeaders.Cookie = cookie;

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.timeoutMs);
      const onExternalAbort = () => controller.abort();
      init.signal?.addEventListener('abort', onExternalAbort, { once: true });

      let res: HttpResponseSnapshot;
      try {
        res = await this.executor({ url: currentUrl, method, headers: reqHeaders, body, signal: controller.signal });
      } catch (err) {
        if (timedOut) throw new SicauAuthError('timeout', '连接学校系统超时，请稍后重试');
        if (init.signal?.aborted) throw new SicauAuthError('cancelled', '请求已取消');
        throw new SicauAuthError('network', err instanceof Error ? `网络异常：${err.message}` : '网络异常，请检查网络');
      } finally {
        clearTimeout(timer);
        init.signal?.removeEventListener('abort', onExternalAbort);
      }

      // 若在途期间发生了登出/换号，丢弃 Cookie 与结果
      this.checkGeneration(expected, init.signal);
      if (res.setCookieHeaders.length > 0) {
        this.cookieJar.setFromHeaders(res.setCookieHeaders, currentUrl);
        if (this.user) this.schedulePersistSession();
      }

      const loc = res.headers.location;
      if (init.followRedirects && [301, 302, 303, 307, 308].includes(res.status) && loc) {
        if (i === MAX_REDIRECTS) throw new SicauAuthError('upstream', '上游重定向次数过多');
        const prevOrigin = new URL(currentUrl).origin;
        currentUrl = this.mapRedirect(loc, currentUrl);
        const nextOrigin = new URL(currentUrl).origin;
        if (prevOrigin !== nextOrigin) {
          delete headers.Authorization;
          delete headers.authorization;
          delete headers.Referer;
          delete headers.referer;
        }
        if (method === 'POST' && (res.status === 301 || res.status === 302 || res.status === 303)) {
          method = 'GET';
          body = undefined;
          delete headers['Content-Type'];
          delete headers['content-type'];
        }
        continue;
      }
      return res;
    }
    throw new SicauAuthError('upstream', '上游重定向次数过多');
  }

  private async performJson(
    url: string,
    payload: Record<string, string>,
    expectedGeneration?: number,
    signal?: AbortSignal,
  ): Promise<HttpResponseSnapshot> {
    return this.perform({
      url,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=utf-8',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      expectedGeneration,
      signal,
    });
  }

  private parsePlainJson(res: HttpResponseSnapshot, label: string): JsonValue {
    const text = decodeUtf8(res.bodyBytes);
    try {
      return JSON.parse(text) as JsonValue;
    } catch {
      throw new SicauAuthError('invalid_response', `${label}响应不是有效 JSON（HTTP ${res.status}）`);
    }
  }

  private parseAuthJson(res: HttpResponseSnapshot, label: string): JsonValue {
    const plain = this.parsePlainJson(res, label);
    try {
      return decryptAuthResponse(plain);
    } catch (err) {
      if (res.status >= 400 || isFailurePayload(plain)) return plain;
      throw new SicauAuthError('invalid_response', err instanceof Error ? err.message : `${label}解密失败`);
    }
  }

  private requireSuccess(payload: JsonValue, status: number, fallback: string): void {
    if (status >= 400 || isFailurePayload(payload)) {
      throw new SicauAuthError('invalid_response', authMessage(payload, fallback));
    }
  }

  private async primeWebvpn(expected: number, signal?: AbortSignal, force = false): Promise<void> {
    if (this.webvpnPrimed && !force) return;
    try {
      await this.perform({
        url: SICAU_ENDPOINTS.webvpnOrigin,
        followRedirects: true,
        expectedGeneration: expected,
        signal,
      });
      this.webvpnPrimed = true;
    } catch (err) {
      if (err instanceof SicauAuthError && err.code === 'cancelled') throw err;
    }
  }

  async fetchCaptcha(signal?: AbortSignal, opts?: { force?: boolean }): Promise<CaptchaChallenge> {
    const withCallerSignal = async (promise: Promise<CaptchaChallenge>): Promise<CaptchaChallenge> => {
      if (!signal) return promise;
      if (signal.aborted) throw new SicauAuthError('cancelled', '请求已取消');
      return new Promise<CaptchaChallenge>((resolve, reject) => {
        const onAbort = () => reject(new SicauAuthError('cancelled', '请求已取消'));
        signal.addEventListener('abort', onAbort, { once: true });
        promise.then(
          (val) => {
            signal.removeEventListener('abort', onAbort);
            resolve(val);
          },
          (err) => {
            signal.removeEventListener('abort', onAbort);
            reject(err);
          },
        );
      });
    };

    if (!opts?.force && this.captchaInFlight) {
      return withCallerSignal(this.captchaInFlight);
    }
    const expected = this.generation;
    const seq = (this.captchaSeq += 1);
    const task = (async () => {
      await this.primeWebvpn(expected, undefined, false);
      this.checkGeneration(expected);

      const res = await this.perform({
        url: `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/captcha?${SICAU_ENDPOINTS.authMarker}`,
        headers: { Accept: 'application/json' },
        expectedGeneration: expected,
      });
      const payload = this.parseAuthJson(res, '验证码');
      this.requireSuccess(payload, res.status, '验证码加载失败');
      const challenge = parseCaptchaPayload(payload);
      this.checkGeneration(expected);
      if (seq === this.captchaSeq) {
        this.currentCaptchaUuid = challenge.uuid;
        diagLog('info', 'auth', `图形验证码获取成功（${challenge.byteLength} 字节，id=${challenge.uuid.slice(0, 4)}…）`);
        return challenge;
      }
      diagLog('debug', 'auth', '丢弃过期并发验证码响应');
      throw new SicauAuthError('cancelled', '验证码已刷新，请稍候');
    })();

    this.captchaInFlight = task;
    try {
      return await withCallerSignal(task);
    } finally {
      if (this.captchaInFlight === task) {
        this.captchaInFlight = null;
      }
    }
  }

  async loginWithPassword(input: {
    username: string;
    password: string;
    captcha: string;
    uuid: string;
    rememberPassword: boolean;
    signal?: AbortSignal;
  }): Promise<AuthUserProfile> {
    const expected = this.generation;
    const username = input.username.trim();
    const captcha = normalizeCaptchaInput(input.captcha);
    if (!username || !input.password) {
      throw new SicauAuthError('validation', '请输入账号和密码');
    }
    if (!captcha) {
      throw new SicauAuthError('invalid_captcha', '请输入图形验证码');
    }
    if (!input.uuid || input.uuid !== this.currentCaptchaUuid) {
      throw new SicauAuthError('invalid_captcha', '验证码已过期，请刷新验证码后重试');
    }

    const res = await this.performJson(
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/cas/login?${SICAU_ENDPOINTS.authMarker}`,
      {
        appid: SICAU_ENDPOINTS.webvpnAppId,
        number: username,
        password: input.password,
        code: captcha,
        uuid: input.uuid,
      },
      expected,
      input.signal,
    );
    const payload = this.parseAuthJson(res, '统一认证登录');
    try {
      this.requireSuccess(payload, res.status, '统一认证登录失败');
    } catch (err) {
      throw mapAuthError(err);
    }

    const profile = await this.finishWebvpnLogin(payload, username, expected, input.signal);
    if (this.persistEnabled) {
      if (input.rememberPassword) {
        await saveCredentials({ username, password: input.password });
      } else {
        await clearSavedCredentials();
      }
    }
    diagLog('notice', 'auth', '密码登录成功：{username}', { username });
    return profile;
  }

  async sendSmsCode(input: {
    phone: string;
    captcha: string;
    uuid: string;
    signal?: AbortSignal;
  }): Promise<{ cooldownUntil: number }> {
    const expected = this.generation;
    const phone = normalizePhone(input.phone);
    if (!phone) throw new SicauAuthError('validation', '请输入正确的手机号码');
    const captcha = normalizeCaptchaInput(input.captcha);
    if (!captcha) throw new SicauAuthError('invalid_captcha', '请输入图形验证码');
    if (!input.uuid || input.uuid !== this.currentCaptchaUuid) {
      throw new SicauAuthError('invalid_captcha', '验证码已过期，请刷新验证码后重试');
    }

    const res = await this.performJson(
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/sms/send?${SICAU_ENDPOINTS.authMarker}`,
      {
        uuid: input.uuid,
        code: captcha,
        type: 'login',
        phone,
      },
      expected,
      input.signal,
    );
    const payload = this.parseAuthJson(res, '短信验证码');
    try {
      this.requireSuccess(payload, res.status, '短信验证码发送失败');
    } catch (err) {
      throw mapAuthError(err);
    }
    this.smsPhone = phone;
    diagLog('info', 'auth', '短信验证码已发送：{phone}', { phone });
    return { cooldownUntil: Date.now() + 60_000 };
  }

  async loginWithSms(input: { phone: string; code: string; signal?: AbortSignal }): Promise<AuthUserProfile> {
    const expected = this.generation;
    const phone = normalizePhone(input.phone);
    const code = input.code.trim();
    if (!phone) throw new SicauAuthError('validation', '请输入正确的手机号码');
    if (!code) throw new SicauAuthError('validation', '请输入短信验证码');
    if (this.smsPhone && this.smsPhone !== phone) {
      throw new SicauAuthError('validation', '请使用接收验证码的手机号码登录');
    }

    const res = await this.performJson(
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/cas/loginByPhone?${SICAU_ENDPOINTS.authMarker}`,
      {
        appid: SICAU_ENDPOINTS.webvpnAppId,
        phone,
        code,
      },
      expected,
      input.signal,
    );
    const payload = this.parseAuthJson(res, '短信验证码登录');
    try {
      this.requireSuccess(payload, res.status, '短信验证码登录失败');
    } catch (err) {
      throw mapAuthError(err);
    }
    const profile = await this.finishWebvpnLogin(payload, phone, expected, input.signal);
    diagLog('notice', 'auth', '短信登录成功：{phone}', { phone });
    return profile;
  }

  async startWechatLogin(signal?: AbortSignal): Promise<WechatLoginState> {
    const expected = this.generation;
    await this.primeWebvpn(expected, signal);
    this.checkGeneration(expected, signal);

    const res = await this.performJson(
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/cas/getLoginQr?${SICAU_ENDPOINTS.authMarker}`,
      {
        appid: SICAU_ENDPOINTS.webvpnAppId,
        cascallback: 'wxlogined',
      },
      expected,
      signal,
    );
    const payload = this.parseAuthJson(res, '微信扫码登录');
    this.requireSuccess(payload, res.status, '微信扫码登录初始化失败');

    const state = firstString(payload, [['data', 'state'], ['state']]);
    const url = firstString(payload, [['data', 'url'], ['url']]);
    if (!state || !url) {
      throw new SicauAuthError('invalid_response', '微信扫码登录响应缺少二维码信息');
    }
    const next: WechatLoginState = {
      state,
      url,
      status: 'pending',
      message: '等待微信扫码确认',
      expiresAt: Date.now() + 5 * 60_000,
      user: null,
    };
    this.currentWechatState = next;
    diagLog('info', 'auth', '微信登录二维码已生成');
    return next;
  }

  async pollWechatLogin(requested: WechatLoginState, signal?: AbortSignal): Promise<WechatLoginState> {
    const expected = this.generation;
    const active = this.currentWechatState;
    if (!active || active.state !== requested.state) {
      throw new SicauAuthError('cancelled', '微信扫码状态已失效，请刷新二维码');
    }
    if (active.expiresAt <= Date.now()) {
      const expired: WechatLoginState = { ...active, status: 'expired', message: '二维码已过期，请刷新' };
      this.currentWechatState = expired;
      return expired;
    }

    const res = await this.performJson(
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/cas/getCasLoginQrRes?${SICAU_ENDPOINTS.authMarker}`,
      { state: active.state },
      expected,
      signal,
    );
    const payload = this.parseAuthJson(res, '微信扫码登录结果');
    const message = authMessage(payload, '等待微信扫码确认');

    if (firstString(payload, TICKET_PATHS)) {
      this.requireSuccess(payload, res.status, '微信扫码登录失败');
      const profile = await this.finishWebvpnLogin(payload, '微信扫码用户', expected, signal);
      this.currentWechatState = null;
      diagLog('notice', 'auth', '微信登录成功：{username}', { username: profile.username });
      return {
        ...active,
        status: 'success',
        message: '登录成功',
        user: profile,
      };
    }

    let status: WechatLoginStatus = 'pending';
    let display = message;
    if (
      firstValue(payload, ['data', 'uuid']) !== undefined ||
      firstValue(payload, ['uuid']) !== undefined ||
      /record not found|未绑定|绑定|激活/i.test(message)
    ) {
      status = 'bindRequired';
      display = message.toLowerCase() === 'record not found'
        ? '该微信暂未绑定统一认证账号，请先完成账号绑定或激活'
        : message;
    } else if (firstValue(payload, ['data', 'user']) !== undefined || firstValue(payload, ['user']) !== undefined) {
      status = 'scanned';
      display = '已扫码，请在手机端确认登录';
    } else if (res.status >= 400 || isFailurePayload(payload)) {
      throw mapAuthError(new SicauAuthError('invalid_response', message));
    }

    const next: WechatLoginState = { ...active, status, message: display, user: null };
    this.currentWechatState = next;
    return next;
  }

  stopWechatLogin(): void {
    this.currentWechatState = null;
  }

  async restoreSession(): Promise<AuthUserProfile | null> {
    if (!this.persistEnabled) return null;
    const expected = this.generation;
    const restored = await loadPersistedSession();
    if (!restored) {
      diagLog('info', 'session', '无已保存会话');
      return null;
    }
    this.checkGeneration(expected);
    this.cookieJar = new CookieJar(restored.cookies);
    this.user = restored.user;
    this.webvpn = { ...restored.webvpn, jiaowuReady: false };

    try {
      const info = await this.getWebvpnUserInfo(expected);
      const username =
        firstString(info, [['username'], ['userName'], ['number'], ['account'], ['data', 'username'], ['data', 'number']]) ??
        restored.user.username;
      const userType =
        firstString(info, [['userType'], ['type'], ['data', 'userType'], ['data', 'type']]) ?? restored.user.userType;
      const displayName =
        extractDisplayName(info, username) ?? cleanPersonName(restored.user.displayName);
      this.checkGeneration(expected);
      this.user = {
        username,
        userType,
        loggedInAt: restored.user.loggedInAt,
        ...(displayName ? { displayName } : {}),
      };
      if (!this.webvpn.redirect) {
        this.webvpn.redirect = await this.getJiaowuRedirect(expected);
      }
      diagLog('info', 'session', '会话恢复成功：{username}', { username });
    } catch (err) {
      if (err instanceof SicauAuthError && err.code === 'cancelled') return null;
      if (err instanceof SicauAuthError && err.code === 'auth_expired') {
        diagLog('notice', 'session', '上游明确拒绝已保存会话，清除本地登录状态');
        this.clearInMemorySession();
        const delTask = this.persistChain
          .catch(() => {})
          .then(async () => {
            try {
              await deletePersistedSession();
            } catch {
              // 忽略清除异常
            }
          });
        this.persistChain = delTask;
        await delTask;
        return null;
      }
      // 离线或学校上游抖动：保留本地会话，不摧毁登录态
      diagLog('notice', 'session', '网络不可用，离线保留本地会话');
      if (!this.webvpn.redirect) this.webvpn.redirect = SICAU_ENDPOINTS.defaultJiaowuRedirect;
    }

    await this.persistSessionQuietly();
    this.emit();
    return this.user;
  }

  async getSavedCredentials(): Promise<SavedCredentials | null> {
    return this.persistEnabled ? loadSavedCredentials() : null;
  }

  async clearSavedCredentials(): Promise<void> {
    if (this.persistEnabled) await clearSavedCredentials();
    diagLog('info', 'session', '已清除本地保存的账号密码');
  }

  async logout(): Promise<void> {
    diagLog('info', 'session', '退出登录并清理会话数据');
    this.clearInMemorySession();
    if (this.persistEnabled) {
      const task = this.persistChain
        .catch(() => {})
        .then(async () => {
          await deletePersistedSession();
        });
      this.persistChain = task;
      await task;
    }
  }

  private async finishWebvpnLogin(
    payload: JsonValue,
    fallbackUsername: string,
    expected: number,
    signal?: AbortSignal,
  ): Promise<AuthUserProfile> {
    const ticket = firstString(payload, TICKET_PATHS);
    const userId = firstString(payload, USER_ID_PATHS);
    if (!ticket || !userId) {
      throw new SicauAuthError('invalid_response', authMessage(payload, '登录响应缺少 ST 或 userId'));
    }

    const cbUrl = `${SICAU_ENDPOINTS.webvpnOrigin}/login?cas_login=true&ticket=${encodeURIComponent(
      `${ticket}:${userId}`,
    )}&userId=${encodeURIComponent(userId)}`;
    await this.perform({ url: cbUrl, followRedirects: true, expectedGeneration: expected, signal });

    const info = await this.getWebvpnUserInfo(expected, signal);
    const redirect = await this.getJiaowuRedirect(expected, signal);
    const resolvedUsername =
      firstString(info, [['username'], ['userName'], ['number'], ['account'], ['data', 'username'], ['data', 'number']]) ??
      fallbackUsername;
    const displayName = extractDisplayName(info, resolvedUsername);
    const profile: AuthUserProfile = {
      username: resolvedUsername,
      userType:
        firstString(info, [['userType'], ['type'], ['data', 'userType'], ['data', 'type']]) ?? '',
      loggedInAt: Date.now(),
      ...(displayName ? { displayName } : {}),
    };
    this.checkGeneration(expected, signal);
    this.user = profile;
    this.webvpn = { redirect, lastJiaowuPath: '/web/web/web/index.asp', jiaowuReady: false };

    try {
      await this.loginJiaowuCas(expected, signal);
    } catch (err) {
      if (err instanceof SicauAuthError && err.code === 'cancelled') throw err;
      this.webvpn.jiaowuReady = false;
    }
    this.checkGeneration(expected, signal);
    await this.persistSessionQuietly();
    this.emit();
    return profile;
  }

  private async getWebvpnUserInfo(expected: number, signal?: AbortSignal): Promise<JsonValue> {
    const res = await this.perform({
      url: `${SICAU_ENDPOINTS.webvpnOrigin}/user/info?_t=${Date.now()}`,
      headers: { Accept: 'application/json' },
      expectedGeneration: expected,
      signal,
    });
    if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) {
      throw new SicauAuthError('auth_expired', '登录状态已失效，请重新登录');
    }
    const contentType = res.headers['content-type'] ?? '';
    if (res.status >= 200 && res.status < 300 && contentType.toLowerCase().includes('text/html')) {
      const html = decodeUtf8(res.bodyBytes);
      if (/(?:href|action)\s*=\s*['"][^'"]*\/login\b|用户登录|统一认证|账号登录/i.test(html)) {
        throw new SicauAuthError('auth_expired', '登录状态已失效，请重新登录');
      }
    }
    if (res.status >= 400) {
      throw new SicauAuthError('upstream', '用户信息读取失败');
    }
    const info = this.parsePlainJson(res, '用户信息');
    const name = firstString(info, [
      ['username'],
      ['userName'],
      ['number'],
      ['account'],
      ['data', 'username'],
      ['data', 'number'],
    ]);
    if (!name) throw new SicauAuthError('auth_expired', '登录状态已失效，请重新登录');
    return info;
  }

  private async getJiaowuRedirect(expected: number, signal?: AbortSignal): Promise<string> {
    const res = await this.perform({
      url: `${SICAU_ENDPOINTS.webvpnOrigin}/user/portal_groups?_t=${Date.now()}`,
      headers: { Accept: 'application/json' },
      expectedGeneration: expected,
      signal,
    });
    if (res.status >= 400) throw new SicauAuthError('upstream', '门户列表读取失败');
    const payload = this.parsePlainJson(res, '门户列表');
    const items = flattenPortalItems(payload);
    const match = items.find((item) => {
      const detail = String(item.detail ?? item.url ?? '');
      const name = String(item.name ?? '');
      return detail.toLowerCase().includes('jiaowu.sicau.edu.cn') || name.includes('教务');
    });
    const redirect = match && typeof match.redirect === 'string' ? match.redirect : '';
    return redirect || SICAU_ENDPOINTS.defaultJiaowuRedirect;
  }

  private async loginJiaowuCas(expected: number, signal?: AbortSignal): Promise<void> {
    if (!this.webvpn.redirect) throw new SicauAuthError('auth_expired', '登录状态已失效，请重新登录');
    const urls = [
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/cas/login?appid=${SICAU_ENDPOINTS.jiaowuAppId}&${SICAU_ENDPOINTS.authMarker}`,
      `${SICAU_ENDPOINTS.authProxyPrefix}/api/v1/cas/login?${SICAU_ENDPOINTS.authMarker}&appid=${SICAU_ENDPOINTS.jiaowuAppId}`,
    ];
    let lastErr: unknown = new SicauAuthError('upstream', '教务 CAS ready-login 失败');
    for (const url of urls) {
      try {
        const res = await this.perform({
          url,
          headers: { Accept: 'application/json' },
          followRedirects: true,
          expectedGeneration: expected,
          signal,
        });
        const payload = this.parseAuthJson(res, '教务 CAS ready-login');
        this.requireSuccess(payload, res.status, '教务 CAS ready-login 失败');
        const ticket = firstString(payload, TICKET_PATHS);
        const userId = firstString(payload, USER_ID_PATHS);
        if (!ticket || !userId) {
          throw new SicauAuthError('invalid_response', '教务 CAS 未返回 ST 或 userId');
        }
        const callbackRaw =
          firstString(payload, [['data', 'callbackUrl'], ['callbackUrl']]) ?? SICAU_ENDPOINTS.jiaowuCasService;
        const cb = new URL(callbackRaw);
        cb.searchParams.set('ticket', `${ticket}:${userId}`);
        cb.searchParams.set('userId', userId);
        await this.perform({
          url: this.buildWebvpnUrl(`${cb.pathname}${cb.search}`),
          headers: { Referer: this.buildWebvpnUrl('/web/web/web/index.asp') },
          followRedirects: true,
          expectedGeneration: expected,
          signal,
        });
        return;
      } catch (err) {
        if (err instanceof SicauAuthError && err.code === 'cancelled') throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  }

  private async verifyJiaowuSession(expected: number, signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await this.requestJiaowuRaw(SICAU_ENDPOINTS.jiaowuVerifyPath, { expected, signal });
      const text = decodeGb2312(res.bodyBytes);
      return res.status < 400 && !isAuthenticationPage(text);
    } catch (err) {
      if (err instanceof SicauAuthError && (err.code === 'cancelled' || err.code === 'timeout')) throw err;
      return false;
    }
  }

  async ensureJiaowuSession(expected = this.generation, signal?: AbortSignal): Promise<void> {
    if (this.webvpn.jiaowuReady) return;
    if (!this.user || !this.webvpn.redirect) {
      throw new SicauAuthError('auth_expired', '请先登录川农统一认证');
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (await this.verifyJiaowuSession(expected, signal)) {
        this.checkGeneration(expected, signal);
        this.webvpn.jiaowuReady = true;
        void this.persistSessionQuietly();
        return;
      }
      diagLog('debug', 'session', `教务会话校验失败，尝试 CAS 建链（第 ${attempt + 1} 次）`);
      try {
        await this.loginJiaowuCas(expected, signal);
      } catch (err) {
        if (err instanceof SicauAuthError && err.code === 'cancelled') throw err;
      }
      if (await this.verifyJiaowuSession(expected, signal)) {
        this.checkGeneration(expected, signal);
        this.webvpn.jiaowuReady = true;
        void this.persistSessionQuietly();
        return;
      }
      try {
        await this.requestJiaowuRaw('/jiaoshi/aspsso/caslogin.asp', { expected, signal });
      } catch (err) {
        if (err instanceof SicauAuthError && err.code === 'cancelled') throw err;
      }
      if (await this.verifyJiaowuSession(expected, signal)) {
        this.checkGeneration(expected, signal);
        this.webvpn.jiaowuReady = true;
        void this.persistSessionQuietly();
        return;
      }
    }

    this.webvpn.jiaowuReady = false;
    throw new SicauAuthError('auth_expired', '教务会话已过期，请重新登录');
  }

  private async requestJiaowuRaw(
    path: string,
    opts: {
      method?: 'GET' | 'POST';
      body?: string;
      headers?: Record<string, string>;
      expected?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<HttpResponseSnapshot> {
    if (!this.webvpn.redirect) throw new SicauAuthError('auth_expired', '请先登录川农统一认证');
    const normalized = normalizeJiaowuPath(path);
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'referer')) {
      headers.Referer = this.buildWebvpnUrl(this.webvpn.lastJiaowuPath);
    }
    const res = await this.perform({
      url: this.buildWebvpnUrl(normalized),
      method: opts.method ?? 'GET',
      body: opts.body,
      headers,
      followRedirects: true,
      expectedGeneration: opts.expected,
      signal: opts.signal,
    });
    this.webvpn.lastJiaowuPath = normalized;
    return res;
  }

  async requestJiaowuText(
    path: string,
    opts: {
      method?: 'GET' | 'POST';
      body?: string;
      headers?: Record<string, string>;
      expectedGeneration?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<string> {
    const res = await this.requestJiaowuRaw(path, {
      method: opts.method,
      body: opts.body,
      headers: opts.headers,
      expected: opts.expectedGeneration,
      signal: opts.signal,
    });
    if (res.status >= 400) {
      if (res.status === 401 || res.status === 403) {
        this.webvpn.jiaowuReady = false;
        throw new SicauAuthError('auth_expired', '教务登录状态已失效，请重新登录');
      }
      throw new SicauAuthError('upstream', `教务请求失败（HTTP ${res.status}）`);
    }
    return decodeGb2312(res.bodyBytes);
  }
}

export const sicauAuth = new SicauAuthClient();
