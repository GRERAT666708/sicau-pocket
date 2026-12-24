/**
 * 川农统一认证（CAS）响应解密与验证码校验工具。
 *
 * 加密格式：
 *  - 当 JSON 顶层含 `requestId` 且 `data` 为 Base64 密文（非 `data:image/*`）时：
 *    key = MD5(`${requestId}:sicau-cas`)（16 字节原始二进制）
 *    iv  = raw[0..15]
 *    ct  = raw[16..]
 *    明文 = AES-128-CBC(PKCS7) 解密 ct，再按 UTF-8 解析为 JSON
 */

import CryptoJS from 'crypto-js/core';
import 'crypto-js/md5';
import 'crypto-js/aes';
import 'crypto-js/pad-pkcs7';
import 'crypto-js/enc-utf8';

export type JsonValue =
  | { [key: string]: JsonValue }
  | JsonValue[]
  | string
  | number
  | boolean
  | null;

export type CaptchaChallenge = {
  uuid: string;
  dataUri: string;
  byteLength: number;
};

const MAX_CAPTCHA_BYTES = 4 * 1024 * 1024;
const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function flexibleBase64ToBytes(input: string, maxBytes?: number): Uint8Array | null {
  let normalized = input
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  if (!normalized) return null;

  let suppliedPadding = 0;
  while (normalized.endsWith('=')) {
    normalized = normalized.slice(0, -1);
    suppliedPadding += 1;
  }
  if (suppliedPadding > 2 || normalized.includes('=')) return null;
  if (!/^[A-Za-z0-9+/]+$/.test(normalized)) return null;

  const remainder = normalized.length % 4;
  if (remainder === 1) return null;
  if (remainder > 0) normalized += '='.repeat(4 - remainder);

  const estimatedBytes = Math.floor((normalized.length * 3) / 4) - (normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0);
  if (maxBytes !== undefined && estimatedBytes > maxBytes) return null;

  // 纯 JS 解码，不依赖 Node Buffer 或 RN atob polyfill
  const out = new Uint8Array(estimatedBytes);
  let outIndex = 0;
  for (let i = 0; i < normalized.length; i += 4) {
    const a = BASE64_CHARS.indexOf(normalized[i]);
    const b = BASE64_CHARS.indexOf(normalized[i + 1]);
    const c = normalized[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(normalized[i + 2]);
    const d = normalized[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(normalized[i + 3]);
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (outIndex < estimatedBytes) out[outIndex++] = (triple >> 16) & 0xff;
    if (normalized[i + 2] !== '=' && outIndex < estimatedBytes) out[outIndex++] = (triple >> 8) & 0xff;
    if (normalized[i + 3] !== '=' && outIndex < estimatedBytes) out[outIndex++] = triple & 0xff;
  }
  return out;
}

function bytesToWordArray(bytes: Uint8Array): CryptoJS.lib.WordArray {
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    words.push(
      ((bytes[i] ?? 0) << 24) |
        ((bytes[i + 1] ?? 0) << 16) |
        ((bytes[i + 2] ?? 0) << 8) |
        (bytes[i + 3] ?? 0),
    );
  }
  return CryptoJS.lib.WordArray.create(words, bytes.length);
}

/** 供测试和加密使用：生成 MD5(requestId + ":sicau-cas") 16 字节 WordArray */
export function deriveCasKey(requestId: string): CryptoJS.lib.WordArray {
  return CryptoJS.MD5(CryptoJS.enc.Utf8.parse(`${requestId}:sicau-cas`));
}

/** 解密统一认证返回的 JSON 载荷；非加密响应原样返回 */
export function decryptAuthResponse(response: JsonValue): JsonValue {
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    return response;
  }
  const encoded = typeof response.data === 'string' ? response.data : null;
  const requestId = typeof response.requestId === 'string' ? response.requestId : null;
  if (!encoded || !requestId) return response;

  const compact = encoded.replace(/\s+/g, '');
  if (compact.toLowerCase().startsWith('data:image/')) return response;

  const raw = flexibleBase64ToBytes(compact);
  if (!raw || raw.length <= 16 || (raw.length - 16) % 16 !== 0) {
    throw new Error('认证响应加密数据无效');
  }

  const key = deriveCasKey(requestId);
  const iv = bytesToWordArray(raw.subarray(0, 16));
  const ciphertext = bytesToWordArray(raw.subarray(16));

  const decrypted = CryptoJS.AES.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext }),
    key,
    { iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 },
  );
  const plaintext = decrypted.toString(CryptoJS.enc.Utf8);
  if (!plaintext) {
    throw new Error('认证响应解密失败');
  }

  let parsed: JsonValue;
  try {
    parsed = JSON.parse(plaintext) as JsonValue;
  } catch {
    throw new Error('认证响应解密结果不是有效 JSON');
  }
  return { ...response, data: parsed };
}

function firstJsonString(root: JsonValue, paths: string[][]): string | null {
  for (const path of paths) {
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
        cur = undefined;
        break;
      }
    }
    if (typeof cur === 'string' && cur.trim()) return cur.trim();
    if (typeof cur === 'number' && Number.isFinite(cur)) return String(cur);
  }
  return null;
}

function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  // JPEG
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  // WebP
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return 'image/webp';
  }
  // SVG (rare fallback)
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(32, bytes.length))).trim().toLowerCase();
  if (head.startsWith('<svg') || head.startsWith('<?xml')) return 'image/svg+xml';
  return null;
}

/** 校验并解析图形验证码 JSON 响应 */
export function parseCaptchaPayload(payload: JsonValue): CaptchaChallenge {
  const imageString =
    firstJsonString(payload, [['data'], ['data', 'image'], ['data', 'captcha'], ['data', 'img']]) ?? '';
  const uuid = firstJsonString(payload, [['id'], ['uuid'], ['data', 'uuid']]) ?? '';

  if (!uuid) throw new Error('验证码响应缺少标识');
  if (!imageString) throw new Error('验证码响应缺少图片数据');

  let encoded = imageString;
  let declaredMime: string | null = null;
  if (imageString.toLowerCase().startsWith('data:')) {
    const comma = imageString.indexOf(',');
    if (comma < 0) throw new Error('验证码响应图片格式无效');
    const meta = imageString.slice(0, comma).toLowerCase();
    const parts = meta.split(';').map((s) => s.trim());
    if (!meta.startsWith('data:image/') || !parts.includes('base64')) {
      throw new Error('验证码响应图片格式无效');
    }
    declaredMime = parts[0].slice('data:'.length);
    encoded = imageString.slice(comma + 1);
  }

  const bytes = flexibleBase64ToBytes(encoded, MAX_CAPTCHA_BYTES);
  if (!bytes || bytes.length === 0) {
    throw new Error('验证码响应图片格式无效');
  }
  const detectedMime = detectImageMime(bytes);
  if (!detectedMime) {
    throw new Error('验证码图片内容无效');
  }
  const mime = declaredMime ?? detectedMime;
  const compact = encoded.replace(/\s+/g, '');
  return {
    uuid,
    dataUri: `data:${mime};base64,${compact}`,
    byteLength: bytes.length,
  };
}
