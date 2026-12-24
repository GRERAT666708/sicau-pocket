/**
 * 考试安排解析、学期推测、持久化与订阅（正考 + 缓补考）。
 *
 * 设计要点：
 *  - 保留上游 `term` 字段；若缺失才把基于日期推测的结果放进 `inferredTerm` 并显式标注；
 *  - 无法可靠归属学期的考试归入「学期待确认」，绝不静默丢弃；
 *  - 稳定业务 ID 去重，不依赖随机 UUID 或表格行号。
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { DEFAULT_TERM_START_DATES, isValidISODate, shanghaiDateParts, teachingMonday, weekNumber } from './date';
import { extractTables, isAuthenticationPage, parseTable, stripTags, type HtmlCell } from './html';
import { PERIODS, toMinutes } from './periods';

export const EXAMS_KEY = '@sicau-pocket/exams/v1';

export type ExamSource = 'primary' | 'makeup';

export type ExamItem = {
  id: string;
  course: string;
  time: string;
  location: string;
  seat: string;
  teacher: string;
  type: string;
  term: string;
  inferredTerm?: string;
  isResit: boolean;
  note: string;
  source: ExamSource;
};

export type ExamSnapshot = {
  items: ExamItem[];
  at: number | null;
};

const EXAM_KEYS = {
  course: ['课程', '课程名称', '考试课程', '科目'],
  time: ['考试时间', '补考时间', '时间', '日期'],
  location: ['考试地点', '考试教室', '地点', '教室'],
  seat: ['座位号', '座位'],
  teacher: ['教师', '任课教师'],
  type: ['考试性质', '考核方式', '类型', '考试类型'],
  term: ['学期', '学年学期'],
  note: ['备注', '说明', '发布'],
};

function isNavText(text: string): boolean {
  return /退出|注销|返回首页|修改密码|帮助/.test(text);
}

function isExamHeaderRow(row: HtmlCell[]): boolean {
  const fields = new Set(row.map((c) => c.text.trim()).filter(Boolean));
  const hasCourse = fields.has('课程') || fields.has('课程名称') || fields.has('考试课程') || fields.has('科目');
  const hasExamCol = ['考试时间', '补考时间', '考试地点', '考试教室', '座位号', '考试性质', '时间', '地点'].some((k) =>
    fields.has(k),
  );
  return hasCourse && hasExamCol;
}

function pickCol(header: HtmlCell[], names: string[]): number {
  for (const name of names) {
    const idx = header.findIndex((c) => c.text.trim() === name);
    if (idx >= 0) return idx;
  }
  for (const name of names) {
    const idx = header.findIndex((c) => c.text.replace(/\s/g, '').includes(name));
    if (idx >= 0) return idx;
  }
  return -1;
}

function stableExamId(item: Omit<ExamItem, 'id'>): string {
  const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  return [
    norm(item.term),
    item.source,
    norm(item.type),
    norm(item.course),
    norm(item.time),
    norm(item.location),
    norm(item.seat),
  ].join('|');
}

function isValidExamItem(item: Omit<ExamItem, 'id'>): boolean {
  const name = item.course.trim();
  if (!name || name.length > 60) return false;
  if (/^(合计|总计|小计|序号|课程|课程名称|考试课程|备注|说明)$/.test(name)) return false;
  if (isNavText(name)) return false;
  return Boolean(item.time || item.location || item.seat || item.type);
}

export function isConfirmedExamPage(html: string, items: ExamItem[]): boolean {
  if (isAuthenticationPage(html)) return false;
  if (items.length > 0) return true;
  for (const table of extractTables(html)) {
    const grid = parseTable(table);
    if (grid.some(isExamHeaderRow)) return true;
  }
  const text = stripTags(html);
  return /(?:暂无|没有|未安排|未查询到).{0,12}(?:考试|补考)|(?:考试|补考).{0,12}(?:暂无|未安排|无记录)/.test(text);
}

export function parseExams(html: string, source: ExamSource = 'primary'): ExamItem[] {
  const tables = extractTables(html);
  const out: ExamItem[] = [];
  const seen = new Set<string>();

  for (const table of tables) {
    const grid = parseTable(table);
    const headerIdx = grid.findIndex(isExamHeaderRow);
    if (headerIdx < 0) continue;

    const header = grid[headerIdx];
    const colCourse = pickCol(header, EXAM_KEYS.course);
    if (colCourse < 0) continue;
    const colTime = pickCol(header, EXAM_KEYS.time);
    const colLocation = pickCol(header, EXAM_KEYS.location);
    const colSeat = pickCol(header, EXAM_KEYS.seat);
    const colTeacher = pickCol(header, EXAM_KEYS.teacher);
    const colType = pickCol(header, EXAM_KEYS.type);
    const colTerm = pickCol(header, EXAM_KEYS.term);
    const colNote = pickCol(header, EXAM_KEYS.note);

    for (let r = headerIdx + 1; r < grid.length; r += 1) {
      const row = grid[r];
      const cell = (idx: number) => (idx >= 0 ? (row[idx]?.text ?? '').trim() : '');
      const course = cell(colCourse);
      let type = cell(colType);
      const isResit = source === 'makeup' || /补考|缓考|重修考/.test(type);
      if (source === 'makeup' && !/缓补考|补考|缓考/.test(type)) {
        type = type ? `缓补考 · ${type}` : '缓补考';
      }
      const raw: Omit<ExamItem, 'id'> = {
        course,
        time: cell(colTime),
        location: cell(colLocation),
        seat: cell(colSeat),
        teacher: cell(colTeacher),
        type,
        term: cell(colTerm),
        isResit,
        note: cell(colNote),
        source,
      };
      if (!isValidExamItem(raw)) continue;
      const id = stableExamId(raw);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ ...raw, id });
    }
  }

  return out;
}

export function mergeExams(primary: ExamItem[], makeup: ExamItem[]): ExamItem[] {
  const seen = new Set<string>();
  const out: ExamItem[] = [];
  for (const item of [...primary, ...makeup]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/** 从考试时间文本里提取 YYYY-MM-DD（支持 2026-06-18、2026/6/18、2026年6月18日） */
export function extractExamDateISO(timeText: string): string | null {
  const m = timeText.match(/(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})/);
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}

export type ExamWindow = {
  dateISO: string;
  startMinutes: number;
  endMinutes: number;
  /** 上海时区 UTC+8 对应的毫秒时间戳 */
  startAt: number;
  endAt: number;
};

function shanghaiTimestamp(dateISO: string, minutesFromMidnight: number): number {
  const [y, m, d] = dateISO.split('-').map(Number);
  const h = Math.floor(minutesFromMidnight / 60);
  const min = minutesFromMidnight % 60;
  return Date.UTC(y, m - 1, d, h - 8, min, 0, 0);
}

const EXAM_WINDOW_CACHE_MAX = 200;
const examWindowCache = new Map<string, ExamWindow | null>();

/**
 * 解析考试时间区间（如 `2026-06-20 09:00-11:00`、`2026年6月20日 14:30~16:30`、`2026-06-20 09:00`）。
 * 无法解析（如空串 /「待定」）时返回 null。带容量上限缓存，避免列表/课表反复跑正则。
 */
export function parseExamWindow(timeText: string): ExamWindow | null {
  if (examWindowCache.has(timeText)) {
    return examWindowCache.get(timeText) ?? null;
  }

  const dateISO = extractExamDateISO(timeText);
  let result: ExamWindow | null = null;
  if (dateISO) {
    const normalized = timeText.replace(/：/g, ':');
    const rangeMatch = normalized.match(
      /(\d{1,2}):(\d{2})\s*(?:[-~–—～至])\s*(\d{1,2}):(\d{2})/,
    );
    let startMinutes: number | null = null;
    let endMinutes = 0;

    if (rangeMatch) {
      startMinutes = Number(rangeMatch[1]) * 60 + Number(rangeMatch[2]);
      endMinutes = Number(rangeMatch[3]) * 60 + Number(rangeMatch[4]);
      if (endMinutes <= startMinutes) endMinutes = Math.min(24 * 60, startMinutes + 120);
    } else {
      const singleMatch = normalized.match(/(\d{1,2}):(\d{2})/);
      if (singleMatch) {
        startMinutes = Number(singleMatch[1]) * 60 + Number(singleMatch[2]);
        endMinutes = Math.min(24 * 60, startMinutes + 120);
      }
    }

    if (startMinutes !== null && startMinutes >= 0 && startMinutes < 24 * 60) {
      result = {
        dateISO,
        startMinutes,
        endMinutes,
        startAt: shanghaiTimestamp(dateISO, startMinutes),
        endAt: shanghaiTimestamp(dateISO, endMinutes),
      };
    }
  }

  if (examWindowCache.size >= EXAM_WINDOW_CACHE_MAX) {
    const oldest = examWindowCache.keys().next().value;
    if (oldest !== undefined) examWindowCache.delete(oldest);
  }
  examWindowCache.set(timeText, result);
  return result;
}

/** 把考试时间窗映射到课表 1–10 节次区间（供网格叠加渲染） */
export function mapExamToPeriodSpan(win: ExamWindow): { start: number; end: number } {
  const overlapping: number[] = [];
  for (const p of PERIODS) {
    const ps = toMinutes(p.start);
    const pe = toMinutes(p.end);
    if (win.startMinutes < pe && win.endMinutes > ps) {
      overlapping.push(p.index);
    }
  }
  if (overlapping.length > 0) {
    return { start: overlapping[0], end: overlapping[overlapping.length - 1] };
  }
  // 落在课间或早于/晚于作息时，取最近的两节
  let best = 1;
  let bestDist = Infinity;
  for (const p of PERIODS) {
    const dist = Math.abs(toMinutes(p.start) - win.startMinutes);
    if (dist < bestDist) {
      bestDist = dist;
      best = p.index;
    }
  }
  return { start: best, end: Math.min(PERIODS.length, best + 1) };
}

export type UpcomingExam = {
  exam: ExamItem;
  window: ExamWindow;
  /** 按上海自然日计算：0=今天，1=明天，2=后天… */
  daysLeft: number;
};

export function examDaysLeft(dateISO: string, now = new Date()): number {
  const todayISO = shanghaiDateParts(now).iso;
  const [ty, tm, td] = todayISO.split('-').map(Number);
  const [ey, em, ed] = dateISO.split('-').map(Number);
  const tUtc = Date.UTC(ty, tm - 1, td);
  const eUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((eUtc - tUtc) / (24 * 60 * 60 * 1000));
}

export function formatExamCountdown(daysLeft: number): string {
  if (daysLeft <= 0) return '今天';
  if (daysLeft === 1) return '明天';
  if (daysLeft === 2) return '后天';
  return `${daysLeft} 天后`;
}

/** 临近（今天/明天）显示精确小时倒计时，更直观；其余显示自然日 */
export function formatExamUrgency(win: ExamWindow, daysLeft: number, nowMs = Date.now()): string {
  const diffMs = win.startAt - nowMs;
  if (diffMs <= 0) return '进行中';
  if (daysLeft <= 1) {
    const hours = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
    return `还剩 ${hours} 小时`;
  }
  return formatExamCountdown(daysLeft);
}

/** 计算给定学期开学日下的考试周次范围（1–30） */
export function examWeekRange(
  items: ExamItem[],
  termStart: string,
): { minWeek: number; maxWeek: number } | null {
  let minWeek = Infinity;
  let maxWeek = -Infinity;
  for (const item of items) {
    const win = parseExamWindow(item.time);
    if (!win) continue;
    const wk = weekNumber(termStart, new Date(win.startAt));
    if (wk < 1 || wk > 30) continue;
    if (wk < minWeek) minWeek = wk;
    if (wk > maxWeek) maxWeek = wk;
  }
  if (!Number.isFinite(minWeek) || !Number.isFinite(maxWeek)) return null;
  return { minWeek, maxWeek };
}

/** 找出尚未结束（且在可选天数窗口内）的考试，按开考时间升序排列 */
export function getUpcomingExams(
  items: ExamItem[],
  nowMs = Date.now(),
  withinDays?: number,
): UpcomingExam[] {
  const nowDate = new Date(nowMs);
  const list: UpcomingExam[] = [];
  for (const exam of items) {
    const window = parseExamWindow(exam.time);
    if (!window) continue;
    if (window.endAt < nowMs) continue;
    const daysLeft = examDaysLeft(window.dateISO, nowDate);
    if (daysLeft < 0) continue;
    if (withinDays !== undefined && daysLeft > withinDays) continue;
    list.push({ exam, window, daysLeft });
  }
  return list.sort((a, b) => a.window.startAt - b.window.startAt);
}

/** 仅用于展示辅助：保留上游 term，缺失时才按开学日期推测并写到 inferredTerm */
export function annotateExamTerms(
  items: ExamItem[],
  termStartDates: Record<string, string> = DEFAULT_TERM_START_DATES,
): ExamItem[] {
  const entries = Object.entries(termStartDates)
    .filter(([, d]) => isValidISODate(d))
    .map(([term, d]) => ({ term, start: teachingMonday(d) }))
    .sort((a, b) => a.start.localeCompare(b.start));

  return items.map((item) => {
    if (item.term) return item;
    const dateISO = extractExamDateISO(item.time);
    if (!dateISO || entries.length === 0) return { ...item, inferredTerm: undefined };

    let chosen: string | undefined;
    for (const entry of entries) {
      if (dateISO >= entry.start) chosen = entry.term;
    }
    return { ...item, inferredTerm: chosen };
  });
}

// ---- 本地缓存 + 订阅 ----

let snapshot: ExamSnapshot = { items: [], at: null };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function subscribeExams(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getExams(): ExamSnapshot {
  return snapshot;
}

export function useExams(): ExamSnapshot {
  return useSyncExternalStore(subscribeExams, getExams, getExams);
}

export async function hydrateExams(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(EXAMS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as ExamSnapshot;
    if (Array.isArray(parsed?.items)) {
      snapshot = { items: parsed.items, at: parsed.at ?? null };
      emit();
    }
  } catch {
    // 忽略损坏缓存
  }
}

export async function saveExams(items: ExamItem[], at = Date.now()): Promise<void> {
  snapshot = { items, at };
  emit();
  await AsyncStorage.setItem(EXAMS_KEY, JSON.stringify(snapshot));
}

export async function clearExams(): Promise<void> {
  snapshot = { items: [], at: null };
  emit();
  await AsyncStorage.removeItem(EXAMS_KEY);
}
