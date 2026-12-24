/**
 * 域名 / 路径 / 过期时间感知的 CookieJar（可序列化进 SecureStore）。
 *
 * 相比旧版 `Map<string, string>`：
 *  - 正确拆分多个 `Set-Cookie`（忽略 `Expires=Wed, 01 Jan ...` 内的逗号）；
 *  - 按 domain、path、secure、expires 严格匹配；
 *  - 过期或 Max-Age<=0 自动剔除；
 *  - 持久化前过滤已过期条目，避免撑爆 Keychain/Keystore 单值上限。
 */

export type StoredCookie = {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  /** 毫秒时间戳，未设置表示会话 Cookie */
  expiresAt?: number;
};

/** 安全拆分逗号拼接的 Set-Cookie 头 */
export function splitSetCookieHeader(header: string): string[] {
  const result: string[] = [];
  let start = 0;
  let inExpires = false;
  for (let i = 0; i < header.length; i += 1) {
    const ch = header[i];
    if (ch === ',') {
      if (inExpires) {
        inExpires = false;
        continue;
      }
      // 如果逗号后面看起来像新 cookie (name=value)，在此切分
      const rest = header.slice(i + 1).trimStart();
      if (/^[^=;,\s]+=/.test(rest)) {
        const piece = header.slice(start, i).trim();
        if (piece) result.push(piece);
        start = i + 1;
      }
    } else if (ch === ';') {
      const lookahead = header.slice(i + 1).trimStart().toLowerCase();
      inExpires = lookahead.startsWith('expires=');
    }
  }
  const tail = header.slice(start).trim();
  if (tail) result.push(tail);
  return result;
}

/** 从 Fetch Response 提取 Set-Cookie 数组（兼容 RN/Hermes/Node） */
export function readSetCookieHeaders(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') {
    const list = headers.getSetCookie();
    if (Array.isArray(list) && list.length > 0) return list;
  }
  const combined = headers.get('set-cookie');
  return combined ? splitSetCookieHeader(combined) : [];
}

function defaultPath(urlPath: string): string {
  if (!urlPath || !urlPath.startsWith('/')) return '/';
  const lastSlash = urlPath.lastIndexOf('/');
  return lastSlash <= 0 ? '/' : urlPath.slice(0, lastSlash);
}

function domainMatches(host: string, cookie: StoredCookie): boolean {
  const h = host.toLowerCase();
  const d = cookie.domain.toLowerCase();
  if (cookie.hostOnly) return h === d;
  return h === d || h.endsWith(`.${d}`);
}

function pathMatches(urlPath: string, cookiePath: string): boolean {
  const p = urlPath || '/';
  if (p === cookiePath) return true;
  if (p.startsWith(cookiePath)) {
    return cookiePath.endsWith('/') || p[cookiePath.length] === '/';
  }
  return false;
}

function parseUrlParts(rawUrl: string): { host: string; path: string; isHttps: boolean } | null {
  try {
    const parsed = new URL(rawUrl);
    return {
      host: parsed.hostname.toLowerCase(),
      path: parsed.pathname || '/',
      isHttps: parsed.protocol === 'https:',
    };
  } catch {
    return null;
  }
}

export class CookieJar {
  private entries: StoredCookie[] = [];

  constructor(initial: StoredCookie[] = []) {
    this.entries = initial.map((c) => ({ ...c }));
  }

  private key(c: Pick<StoredCookie, 'name' | 'domain' | 'path'>): string {
    return `${c.domain.toLowerCase()}|${c.path}|${c.name}`;
  }

  setFromHeaders(headers: string[], requestUrl: string, now = Date.now()): void {
    const url = parseUrlParts(requestUrl);
    if (!url) return;

    for (const rawHeader of headers) {
      const segments = rawHeader.split(';').map((s) => s.trim()).filter(Boolean);
      if (segments.length === 0) continue;

      const pair = segments[0];
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!name) continue;

      let domain = url.host;
      let hostOnly = true;
      let path = defaultPath(url.path);
      let secure = false;
      let httpOnly = false;
      let expiresAt: number | undefined;
      let maxAgeMs: number | undefined;

      for (const attr of segments.slice(1)) {
        const attrEq = attr.indexOf('=');
        const attrName = (attrEq >= 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
        const attrVal = attrEq >= 0 ? attr.slice(attrEq + 1).trim() : '';
        if (attrName === 'domain' && attrVal) {
          const normalized = attrVal.replace(/^\.+/, '').toLowerCase();
          // 拒绝跨站设置 Cookie
          if (url.host === normalized || url.host.endsWith(`.${normalized}`)) {
            domain = normalized;
            hostOnly = false;
          }
        } else if (attrName === 'path' && attrVal.startsWith('/')) {
          path = attrVal;
        } else if (attrName === 'secure') {
          secure = true;
        } else if (attrName === 'httponly') {
          httpOnly = true;
        } else if (attrName === 'max-age') {
          if (/^-?\d+$/.test(attrVal)) {
            const seconds = Number(attrVal);
            if (Number.isFinite(seconds)) {
              maxAgeMs = seconds * 1000;
            }
          }
        } else if (attrName === 'expires' && attrVal) {
          const ts = Date.parse(attrVal);
          if (Number.isFinite(ts)) expiresAt = ts;
        }
      }

      if (maxAgeMs !== undefined) {
        expiresAt = now + maxAgeMs;
      }

      const targetKey = this.key({ name, domain, path });
      this.entries = this.entries.filter((c) => this.key(c) !== targetKey);

      if (expiresAt !== undefined && expiresAt <= now) {
        continue;
      }

      this.entries.push({ name, value, domain, hostOnly, path, secure, httpOnly, expiresAt });
    }
  }

  headerFor(requestUrl: string, now = Date.now()): string {
    const url = parseUrlParts(requestUrl);
    if (!url) return '';
    this.pruneExpired(now);

    const matched = this.entries
      .filter((c) => {
        if (c.secure && !url.isHttps) return false;
        return domainMatches(url.host, c) && pathMatches(url.path, c.path);
      })
      .sort((a, b) => b.path.length - a.path.length);

    return matched.map((c) => `${c.name}=${c.value}`).join('; ');
  }

  pruneExpired(now = Date.now()): void {
    this.entries = this.entries.filter((c) => c.expiresAt === undefined || c.expiresAt > now);
  }

  getPersistedCookies(now = Date.now()): StoredCookie[] {
    this.pruneExpired(now);
    return this.entries.map((c) => ({ ...c }));
  }

  clear(): void {
    this.entries = [];
  }
}
