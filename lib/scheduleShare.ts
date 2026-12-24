import { isValidISODate } from './date';
import type { Course, CourseSlot } from './types';

/**
 * 同学间离线课表分享编解码（零自有服务器 · 白名单隐私隔离）。
 *
 * 编码格式：`SICAU1:<base64url(JSON)>`
 *  - 永久排除：姓名、学号、专业、校区、考试安排、成绩排名、专注记录、电费/一卡通、Cookie/ticket；
 *  - 可选隐私开关：`includeTeacher`（默认 true）、`includeNote`（默认 false）；
 *  - 周次压缩：`[1..16]` → `"1-16"`，单周 → `"1-15o"`，双周 → `"2-16e"`，不规则周 → `"1-4,6,8-12"`；
 *  - 接收端严格校验版本、长度上限、字段边界与控制字符，防止畸形输入污染本地课表。
 */

export const SHARE_PREFIX = 'SICAU1:';
export const SHARE_VERSION = 1;
/** 二维码可读性上限（超过后建议改用口令文字发微信/QQ） */
export const SHARE_QR_MAX_CHARS = 900;

/** 严格判定是否适合渲染二维码（防止口令为空串 0 字符时误判为可展示二维码） */
export function shouldShowShareQr(courseCount: number, encodedLength: number): boolean {
  return courseCount > 0 && encodedLength > 0 && encodedLength <= SHARE_QR_MAX_CHARS;
}
const MAX_PAYLOAD_CHARS = 64 * 1024;
const MAX_COURSES = 80;
const MAX_SLOTS_PER_COURSE = 30;
const MAX_WEEK = 30;

export type ShareEncodeOptions = {
  termName: string;
  termStart: string;
  totalWeeks: number;
  courses: Course[];
  includeTeacher?: boolean;
  includeNote?: boolean;
};

export type SharedScheduleBundle = {
  version: number;
  termName: string;
  termStart: string;
  totalWeeks: number;
  courses: Course[];
  totalSlots: number;
  hasTeacher: boolean;
  hasNote: boolean;
};

type WireSlot = [number, number, number, string, string];
type WireCourse = [string, number, string, string, WireSlot[]];
type WirePayload = {
  v: number;
  t: string;
  s: string;
  w: number;
  c: WireCourse[];
};

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 纯 JS 严格 UTF-8 编码（Hermes 未内置 TextEncoder polyfill） */
export function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let cp = input.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else if (cp <= 0x7ff) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

/** 纯 JS 严格 UTF-8 解码（拒绝截断、非最短编码、代理项、越界码点） */
export function decodeUtf8Strict(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 <= 0x7f) {
      out += String.fromCharCode(b0);
      continue;
    }
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i >= bytes.length) throw new Error('truncated utf-8');
      const b1 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80) throw new Error('invalid utf-8 continuation');
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      continue;
    }
    if (b0 >= 0xe0 && b0 <= 0xef) {
      if (i + 1 >= bytes.length) throw new Error('truncated utf-8');
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) throw new Error('invalid utf-8 continuation');
      if (b0 === 0xe0 && b1 < 0xa0) throw new Error('overlong utf-8');
      if (b0 === 0xed && b1 >= 0xa0) throw new Error('surrogate utf-8');
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      out += String.fromCharCode(cp);
      continue;
    }
    if (b0 >= 0xf0 && b0 <= 0xf4) {
      if (i + 2 >= bytes.length) throw new Error('truncated utf-8');
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        throw new Error('invalid utf-8 continuation');
      }
      if (b0 === 0xf0 && b1 < 0x90) throw new Error('overlong utf-8');
      if (b0 === 0xf4 && b1 > 0x8f) throw new Error('utf-8 out of range');
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
      continue;
    }
    throw new Error('invalid utf-8 lead byte');
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += B64_ALPHABET[(triplet >> 18) & 63];
    out += B64_ALPHABET[(triplet >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_ALPHABET[(triplet >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_ALPHABET[triplet & 63];
  }
  return out;
}

function base64UrlToBytes(input: string): Uint8Array | null {
  const clean = input.replace(/=+$/g, '');
  if (!clean || !/^[A-Za-z0-9_-]+$/.test(clean)) return null;
  const rem = clean.length % 4;
  if (rem === 1) return null;
  const outLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let pos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_ALPHABET.indexOf(clean[i]);
    const c2 = B64_ALPHABET.indexOf(clean[i + 1]);
    const c3 = i + 2 < clean.length ? B64_ALPHABET.indexOf(clean[i + 2]) : -1;
    const c4 = i + 3 < clean.length ? B64_ALPHABET.indexOf(clean[i + 3]) : -1;
    if (c1 < 0 || c2 < 0 || (i + 2 < clean.length && c3 < 0) || (i + 3 < clean.length && c4 < 0)) {
      return null;
    }
    const triple = (c1 << 18) | (c2 << 12) | ((c3 < 0 ? 0 : c3) << 6) | (c4 < 0 ? 0 : c4);
    if (pos < outLen) out[pos++] = (triple >> 16) & 255;
    if (c3 >= 0 && pos < outLen) out[pos++] = (triple >> 8) & 255;
    if (c4 >= 0 && pos < outLen) out[pos++] = triple & 255;
  }
  return out;
}

let shareIdSeq = 0;
function nextShareId(prefix: string, stamp: string): string {
  shareIdSeq = (shareIdSeq + 1) % 0xffffff;
  return `${prefix}-${stamp}-${shareIdSeq.toString(36)}`;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim();
  const cps = Array.from(cleaned);
  return cps.length > maxLen ? cps.slice(0, maxLen).join('') : cleaned;
}

/** 把有序周次压缩成紧凑表达（如 1-16 / 1-15o / 2-16e / 1-4,6,8-12） */
export function compressWeeks(weeks: number[]): string {
  const sorted = [...new Set(weeks)]
    .map((w) => Math.trunc(w))
    .filter((w) => Number.isFinite(w) && w >= 1 && w <= MAX_WEEK)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return `${sorted[0]}`;

  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i];
    if (i + 2 < sorted.length) {
      const step = sorted[i + 1] - start;
      if (step === 1 || step === 2) {
        let j = i + 1;
        while (j + 1 < sorted.length && sorted[j + 1] - sorted[j] === step) j += 1;
        if (step === 1) {
          parts.push(`${start}-${sorted[j]}`);
          i = j + 1;
          continue;
        }
        if (j - i >= 2) {
          parts.push(`${start}-${sorted[j]}${start % 2 === 1 ? 'o' : 'e'}`);
          i = j + 1;
          continue;
        }
      }
    }
    if (i + 1 < sorted.length && sorted[i + 1] - start === 1) {
      let j = i + 1;
      while (j + 1 < sorted.length && sorted[j + 1] - sorted[j] === 1) j += 1;
      parts.push(`${start}-${sorted[j]}`);
      i = j + 1;
      continue;
    }
    parts.push(`${start}`);
    i += 1;
  }
  return parts.join(',');
}

export function expandWeeks(expr: unknown): number[] {
  if (typeof expr !== 'string') return [];
  const trimmed = expr.trim();
  if (!trimmed || trimmed.length > 160) return [];
  const out = new Set<number>();
  for (const part of trimmed.split(',')) {
    const seg = part.trim();
    if (!seg) return [];
    const m = /^(\d{1,2})(?:-(\d{1,2})([oe])?)?$/.exec(seg);
    if (!m) return [];
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    const parity = m[3];
    if (a < 1 || b > MAX_WEEK || a > b) return [];
    const step = parity ? 2 : 1;
    let cur = a;
    if (parity === 'o' && cur % 2 === 0) cur += 1;
    if (parity === 'e' && cur % 2 === 1) cur += 1;
    for (; cur <= b; cur += step) out.add(cur);
  }
  return Array.from(out).sort((x, y) => x - y);
}

/** 生成零隐私泄露的紧凑课表分享口令（`SICAU1:...`） */
export function encodeScheduleShare(opts: ShareEncodeOptions): string {
  const includeTeacher = opts.includeTeacher ?? true;
  const includeNote = opts.includeNote ?? false;
  const wireCourses: WireCourse[] = [];

  for (const c of opts.courses.slice(0, MAX_COURSES)) {
    const name = sanitizeText(c.name, 48);
    if (!name) continue;
    const baseRoom = sanitizeText(c.room, 40);
    const wireSlots: WireSlot[] = [];
    for (const s of c.slots.slice(0, MAX_SLOTS_PER_COURSE)) {
      const day = Math.trunc(s.day);
      const start = Math.trunc(s.start);
      const end = Math.trunc(s.end);
      const weekExpr = compressWeeks(s.weeks);
      if (day < 1 || day > 7 || start < 1 || end < start || end > 12 || !weekExpr) continue;
      const slotRoom = sanitizeText(s.room, 40) || baseRoom;
      // 始终写入教室信息（SICAU1 WireCourse 无顶层 room 字段，留空会导致教室丢失）
      wireSlots.push([day, start, end, weekExpr, slotRoom]);
    }
    if (wireSlots.length === 0) continue;
    const teacher = includeTeacher ? sanitizeText(c.teacher, 28) : '';
    const note = includeNote ? sanitizeText(c.note, 120) : '';
    const colorIdx = Number.isFinite(c.colorIndex) ? Math.max(0, Math.min(20, Math.trunc(c.colorIndex))) : 0;
    wireCourses.push([name, colorIdx, teacher, note, wireSlots]);
  }

  const trimmedStart = opts.termStart.trim();
  const termStart = isValidISODate(trimmedStart) ? trimmedStart : '';
  const totalWeeks = Math.max(1, Math.min(MAX_WEEK, Math.trunc(opts.totalWeeks) || 18));
  const payload: WirePayload = {
    v: SHARE_VERSION,
    t: sanitizeText(opts.termName, 40),
    s: termStart,
    w: totalWeeks,
    c: wireCourses,
  };
  const json = JSON.stringify(payload);
  const bytes = encodeUtf8(json);
  return `${SHARE_PREFIX}${bytesToBase64Url(bytes)}`;
}

/** 从任意粘贴文本（含微信/QQ 转发说明）中提取并严格校验课表口令 */
export function decodeScheduleShare(rawInput: string):
  | { ok: true; bundle: SharedScheduleBundle }
  | { ok: false; error: string } {
  if (!rawInput || !rawInput.trim()) {
    return { ok: false, error: '请先粘贴同学发来的课表分享口令' };
  }
  const match = /SICAU1:([A-Za-z0-9_-]+)/.exec(rawInput);
  if (!match) {
    return { ok: false, error: '未识别到有效的泥龙课表口令（应以 SICAU1: 开头）' };
  }
  const encoded = match[1];
  if (encoded.length > MAX_PAYLOAD_CHARS) {
    return { ok: false, error: '口令内容过长，可能已损坏或被截断' };
  }
  const bytes = base64UrlToBytes(encoded);
  if (!bytes) {
    return { ok: false, error: '口令编码已损坏，请让同学重新发送' };
  }

  let parsed: unknown;
  try {
    const json = decodeUtf8Strict(bytes);
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: '口令内容无法解析，请确认复制完整' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '口令格式无效' };
  }
  const obj = parsed as Partial<WirePayload>;
  if (obj.v !== SHARE_VERSION) {
    return { ok: false, error: '分享口令版本暂不支持，请更新 App 后再导入' };
  }
  if (!Array.isArray(obj.c) || obj.c.length === 0) {
    return { ok: false, error: '口令里没有可用的课程数据' };
  }

  const stamp = Date.now().toString(36);
  const courses: Course[] = [];
  let totalSlots = 0;
  let hasTeacher = false;
  let hasNote = false;

  for (let ci = 0; ci < Math.min(obj.c.length, MAX_COURSES); ci += 1) {
    const row = obj.c[ci];
    if (!Array.isArray(row) || row.length < 5) continue;
    const name = sanitizeText(row[0], 48);
    if (!name) continue;
    const colorIndex = Number.isFinite(Number(row[1])) ? Math.max(0, Math.min(20, Math.trunc(Number(row[1])))) : ci % 8;
    const teacher = sanitizeText(row[2], 28);
    const note = sanitizeText(row[3], 120);
    const rawSlots = Array.isArray(row[4]) ? row[4] : [];
    const slots: CourseSlot[] = [];

    for (let si = 0; si < Math.min(rawSlots.length, MAX_SLOTS_PER_COURSE); si += 1) {
      const sr = rawSlots[si];
      if (!Array.isArray(sr) || sr.length < 4) continue;
      if (typeof sr[0] !== 'number' || typeof sr[1] !== 'number' || typeof sr[2] !== 'number') continue;
      const day = Math.trunc(sr[0]);
      const start = Math.trunc(sr[1]);
      const end = Math.trunc(sr[2]);
      const weeks = expandWeeks(sr[3]);
      if (
        !Number.isFinite(day) || day < 1 || day > 7 ||
        !Number.isFinite(start) || !Number.isFinite(end) ||
        start < 1 || end < start || end > 12 ||
        weeks.length === 0
      ) {
        continue;
      }
      const room = sanitizeText(sr[4], 40);
      slots.push({
        id: nextShareId('shs', stamp),
        day,
        start,
        end,
        weeks,
        ...(room ? { room } : {}),
      });
    }
    if (slots.length === 0) continue;
    if (teacher) hasTeacher = true;
    if (note) hasNote = true;
    totalSlots += slots.length;
    courses.push({
      id: nextShareId('shc', stamp),
      name,
      colorIndex,
      ...(teacher ? { teacher } : {}),
      ...(note ? { note } : {}),
      slots,
    });
  }

  if (courses.length === 0) {
    return { ok: false, error: '口令里的课程数据无效或为空' };
  }

  const termStart =
    typeof obj.s === 'string' && isValidISODate(obj.s.trim()) ? obj.s.trim() : '';
  const totalWeeks = Number.isFinite(Number(obj.w))
    ? Math.max(1, Math.min(MAX_WEEK, Math.trunc(Number(obj.w))))
    : 18;

  return {
    ok: true,
    bundle: {
      version: SHARE_VERSION,
      termName: sanitizeText(obj.t, 40) || '同学分享课表',
      termStart,
      totalWeeks,
      courses,
      totalSlots,
      hasTeacher,
      hasNote,
    },
  };
}

function slotSignature(courseName: string, s: CourseSlot, fallbackRoom?: string): string {
  const wk = [...new Set(s.weeks)].sort((a, b) => a - b).join(',');
  const room = (s.room ?? fallbackRoom ?? '').replace(/\s+/g, '').toLowerCase();
  return `${courseName.trim()}|${s.day}|${s.start}|${s.end}|${wk}|${room}`;
}

/** 合并追加同学课表（按 课名 + 星期 + 节次 + 周次 + 教室 自动去重） */
export function mergeSharedCourses(
  existing: Course[],
  incoming: Course[],
): { merged: Course[]; addedCourses: number; addedSlots: number } {
  const seen = new Set<string>();
  for (const c of existing) {
    for (const s of c.slots) seen.add(slotSignature(c.name, s, c.room));
  }
  const toAdd: Course[] = [];
  let addedSlots = 0;
  const stamp = Date.now().toString(36);

  for (let i = 0; i < incoming.length; i += 1) {
    const c = incoming[i];
    const freshSlots: CourseSlot[] = [];
    for (let j = 0; j < c.slots.length; j += 1) {
      const s = c.slots[j];
      const sig = slotSignature(c.name, s, c.room);
      if (seen.has(sig)) continue;
      seen.add(sig);
      freshSlots.push({ ...s, id: nextShareId('mrg', stamp) });
    }
    if (freshSlots.length === 0) continue;
    addedSlots += freshSlots.length;
    toAdd.push({ ...c, id: nextShareId('mrgc', stamp), slots: freshSlots });
  }

  return {
    merged: [...existing, ...toAdd],
    addedCourses: toAdd.length,
    addedSlots,
  };
}

/** 生成适合发到微信/QQ 的可读课表分享文案（显式声明不含隐私数据） */
export function formatScheduleShareText(opts: {
  code: string;
  termName: string;
  courseCount: number;
  includeTeacher: boolean;
  includeNote: boolean;
}): string {
  const privacyTag = [
    '已隐藏姓名、学号、考试、成绩与电费',
    opts.includeTeacher ? null : '不含教师',
    opts.includeNote ? null : '不含备注',
  ]
    .filter(Boolean)
    .join(' · ');

  return [
    `【泥龙课表】${opts.termName}（共 ${opts.courseCount} 门课）`,
    privacyTag,
    '复制整段打开「泥龙课表 → 导入课表 → 粘贴同学课表」即可一键预览导入。',
    'App 下载：https://sicau-pocket.com/download.html',
    opts.code,
  ].join('\n');
}
