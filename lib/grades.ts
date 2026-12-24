import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { extractTables, isAuthenticationPage, parseTable, stripTags, type HtmlCell } from './html';

/**
 * 成绩单解析 + 专业排名解析 + 本地缓存。
 *
 * 教务系统有好几套（老版正方 xscjcx.asp、有效学分成绩 sear_ch_xf.asp、排名 zytong_*.asp），
 * 表格列的顺序和标题都不一样，所以按表头文字定位列，并用严格的表头守卫防误判。
 */

export const GRADES_KEY = '@sicau-pocket/grades/v1';

export type RankingMetric = {
  label: string;
  value: string;
};

export type GradeRanking = {
  title: string;
  summary: string;
  metrics: RankingMetric[];
};

export type GradeRankings = {
  initialRequired: GradeRanking | null;
  all: GradeRanking | null;
};

export type GradeItem = {
  id: string;
  course: string;
  courseCode?: string;
  score: string;
  credit?: number;
  gpa?: number;
  term?: string;
  nature?: string;
  kind?: string;
  valid?: string;
  note?: string;
  /** 百分制数字成绩，用于算加权平均；非数字（优/良/通过）为 null */
  numeric: number | null;
};

export type GradeSnapshot = {
  items: GradeItem[];
  at: number | null;
  rankings?: GradeRankings;
  warnings?: string[];
};

const HEADER_HINTS = ['课程', '成绩'];

/** 表头里可能出现的同义列名，按优先级 */
const COLS = {
  course: ['课程名称', '课程名', '科目名称', '科目', '课程'],
  courseCode: ['课程编号', '课程代码', '课程号', '课号'],
  score: ['总成绩', '综合成绩', '最终成绩', '成绩'],
  credit: ['学分'],
  gpa: ['绩点', '平均绩点', '课程绩点'],
  term: ['学期', '学年学期', '开课学期'],
  nature: ['课程性质', '性质', '课程属性'],
  kind: ['考核方式', '考试性质', '修读方式', '课程类别'],
  valid: ['有效', '成绩来源'],
  note: ['备注', '成绩说明', '说明'],
};

function pickHeaderIndex(header: HtmlCell[], names: string[]): number {
  for (const name of names) {
    const idx = header.findIndex((c) => c.text.replace(/\s/g, '') === name);
    if (idx >= 0) return idx;
  }
  for (const name of names) {
    const idx = header.findIndex((c) => c.text.replace(/\s/g, '').includes(name));
    if (idx >= 0) return idx;
  }
  return -1;
}

function toNumber(input: string): number | null {
  const m = input.replace(/\s/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function parseNumericScore(score: string): number | null {
  const clean = score.replace(/\s/g, '');
  if (!clean || /缓考|缺考|作弊|违纪|旷考|免修|第\d+次|取消/.test(clean)) return null;
  const m = clean.match(/^(-?\d+(?:\.\d+)?)(?:分)?$/);
  return m ? Number(m[1]) : null;
}

/** 严格识别成绩表头：排除纯考试表 */
function isHeaderRow(row: HtmlCell[]): boolean {
  const fields = new Set(row.map((c) => c.text.replace(/\s/g, '')).filter(Boolean));
  const text = row.map((c) => c.text).join('|');
  const hasCourse = HEADER_HINTS.every((hint) => text.includes(hint)) || (
    (fields.has('课程') || fields.has('课程名称')) &&
    ['成绩', '绩点', '成绩来源', '有效', '记分'].some((k) => fields.has(k))
  );
  if (!hasCourse) return false;
  const hasExamShape = ['考试时间', '补考时间', '考试教室', '考试地点', '座位号'].some((k) => fields.has(k));
  const hasGradeEvidence = ['绩点', '学期', '学分', '成绩来源', '有效', '记分'].some((k) => fields.has(k));
  return !hasExamShape || hasGradeEvidence;
}

export function isConfirmedGradePage(html: string, items: GradeItem[]): boolean {
  if (isAuthenticationPage(html)) return false;
  if (items.length > 0) return true;
  const text = stripTags(html);
  const hasContext = /成绩|绩点|学分成绩|成绩查询/.test(text);
  const isEmpty = /暂无(?:相关)?成绩|无成绩记录|没有查询到[^。；]{0,20}成绩|\(?\s*0\s*条\s*\)?|记录数\s*[:：]?\s*0/.test(text);
  return hasContext && isEmpty;
}

function stableGradeId(item: Omit<GradeItem, 'id'>): string {
  const norm = (s: string | undefined) => (s ?? '').replace(/\s+/g, '').toLowerCase();
  return [
    norm(item.term),
    norm(item.courseCode),
    norm(item.course),
    norm(item.score),
    item.credit ?? '',
  ].join('|');
}

export function filterEffectiveGrades(items: GradeItem[]): GradeItem[] {
  return items.filter((item) => {
    const marker = [item.valid, item.note].filter(Boolean).join(' ');
    return !/(^|[^\u4e00-\u9fa5])否($|[^\u4e00-\u9fa5])|无效/.test(marker);
  });
}

export type ParseGradesResult =
  | { ok: true; items: GradeItem[]; tableIndex: number }
  | { ok: false; message: string; tables: number };

export function parseGrades(html: string): ParseGradesResult {
  const tables = extractTables(html);
  for (let t = 0; t < tables.length; t += 1) {
    const grid = parseTable(tables[t]);
    const headerRowIndex = grid.findIndex(isHeaderRow);
    if (headerRowIndex < 0) continue;

    const header = grid[headerRowIndex];
    const colCourse = pickHeaderIndex(header, COLS.course);
    const colScore = pickHeaderIndex(header, COLS.score);
    if (colCourse < 0 || colScore < 0) continue;

    const colCode = pickHeaderIndex(header, COLS.courseCode);
    const colCredit = pickHeaderIndex(header, COLS.credit);
    const colGpa = pickHeaderIndex(header, COLS.gpa);
    const colTerm = pickHeaderIndex(header, COLS.term);
    const colNature = pickHeaderIndex(header, COLS.nature);
    const colKind = pickHeaderIndex(header, COLS.kind);
    const colValid = pickHeaderIndex(header, COLS.valid);
    const colNote = pickHeaderIndex(header, COLS.note);

    const items: GradeItem[] = [];
    const seen = new Set<string>();
    for (let r = headerRowIndex + 1; r < grid.length; r += 1) {
      const row = grid[r];
      const course = (row[colCourse]?.text ?? '').trim();
      const score = (row[colScore]?.text ?? '').trim();
      if (!course || !score) continue;
      if (/^(合计|总计|小计|课程|课程名称)$/.test(course)) continue;
      const creditText = colCredit >= 0 ? (row[colCredit]?.text ?? '') : '';
      const gpaText = colGpa >= 0 ? (row[colGpa]?.text ?? '') : '';
      const raw: Omit<GradeItem, 'id'> = {
        course,
        courseCode: colCode >= 0 ? (row[colCode]?.text ?? '').trim() || undefined : undefined,
        score,
        credit: toNumber(creditText) ?? undefined,
        gpa: toNumber(gpaText) ?? undefined,
        term: colTerm >= 0 ? (row[colTerm]?.text ?? '').trim() || undefined : undefined,
        nature: colNature >= 0 ? (row[colNature]?.text ?? '').trim() || undefined : undefined,
        kind: colKind >= 0 ? (row[colKind]?.text ?? '').trim() || undefined : undefined,
        valid: colValid >= 0 ? (row[colValid]?.text ?? '').trim() || undefined : undefined,
        note: colNote >= 0 ? (row[colNote]?.text ?? '').trim() || undefined : undefined,
        numeric: parseNumericScore(score),
      };
      const id = stableGradeId(raw);
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({ ...raw, id });
    }

    if (items.length > 0) return { ok: true, items, tableIndex: t };
  }

  return {
    ok: false,
    message:
      tables.length === 0
        ? '这个页面里没有表格，应该不是成绩页'
        : '页面里有表格，但没找到「课程 + 成绩」这类表头——确认你停在成绩查询页，并且成绩已经加载出来',
    tables: tables.length,
  };
}

// ---- 专业排名解析 ----

function cleanMetricLabel(s: string): string {
  return s.replace(/[:：\s]+$/g, '').replace(/\s+/g, '').trim();
}

function cleanMetricValue(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function isNavText(s: string): boolean {
  return /退出|注销|返回首页|修改密码|下载|点击|查询|javascript:/i.test(s);
}

const RANKING_NOISE_RE = /成绩单|创新创业折算|实时数据|在读情况|系别|课程|说明|备注|地址|链接|ref|【|】/i;
const IDENTITY_LABEL_RE = /^(学号|姓名|班级|年级|专业)$/;

function isRankingLabel(s: string): boolean {
  const text = cleanMetricLabel(s);
  if (!text || text.length > 20 || isNavText(text)) return false;
  if (RANKING_NOISE_RE.test(text)) return false;
  return /排名|名次|位次|加权|平均|绩点|人数|学分|专业|年级|班级/.test(text);
}

function isUsefulRankingMetric(m: RankingMetric): boolean {
  if (!m.value || isNavText(m.value)) return false;
  if (RANKING_NOISE_RE.test(m.label) || RANKING_NOISE_RE.test(m.value)) return false;
  if (/^\(?\d+条\)?$/.test(m.value.replace(/\s/g, ''))) return false;
  if (/^\(系别\)|^\(专业\)/.test(m.value)) return false;
  if (IDENTITY_LABEL_RE.test(m.label) && !/^(专业|年级)$/.test(m.label)) return false;
  if (/排名|名次|位次/.test(m.label) && !/\d/.test(m.value)) return false;
  return true;
}

export function parseGradeRanking(
  html: string,
  fallbackTitle: string,
  expectedStudentId?: string,
): GradeRanking {
  const targetId = expectedStudentId?.trim();
  const collected: RankingMetric[] = [];
  for (const table of extractTables(html)) {
    const grid = parseTable(table).map((row) => row.map((c) => c.text.trim()));
    // 1) 表头 + 数据行（多学生表格优先按学号精确匹配）
    for (let r = 0; r < grid.length; r += 1) {
      const row = grid[r];
      if (row.filter(isRankingLabel).length < 2) continue;
      const idCol = row.findIndex((cell) => /^(?:学号|学生编号)$/.test(cleanMetricLabel(cell)));
      const candidateRows = grid.slice(r + 1).filter((dr) => dr.some(Boolean) && dr.length >= 2);
      if (candidateRows.length === 0) continue;
      let dataRow: string[] | undefined;
      if (idCol >= 0 && targetId) {
        dataRow = candidateRows.find((dr) => dr[idCol]?.replace(/\s+/g, '') === targetId);
        if (!dataRow && candidateRows.length > 1) continue;
        if (!dataRow && candidateRows[0][idCol] && candidateRows[0][idCol].replace(/\s+/g, '') !== targetId) continue;
      } else if (idCol >= 0 && candidateRows.length > 1) {
        continue;
      } else {
        dataRow = candidateRows[0];
      }
      if (!dataRow) continue;
      for (let c = 0; c < row.length; c += 1) {
        if (!isRankingLabel(row[c]) || c >= dataRow.length) continue;
        const val = cleanMetricValue(dataRow[c]);
        if (val && val !== row[c]) collected.push({ label: cleanMetricLabel(row[c]), value: val });
      }
    }
    // 2) 成对 key-value 行
    for (const row of grid) {
      for (let c = 0; c + 1 < row.length; c += 1) {
        const label = cleanMetricLabel(row[c]);
        const value = cleanMetricValue(row[c + 1]);
        if (isRankingLabel(label) && value && value !== label && !isRankingLabel(value)) {
          collected.push({ label, value });
        }
      }
    }
  }

  // 3) 正文正则兜底
  const text = stripTags(html);
  const patterns: RegExp[] = [
    /(初修必修加权排名|全部成绩加权排名|有效必修加权排名|专业排名|班级排名|年级排名|排名|名次|位次|加权平均成绩|加权成绩|平均绩点|平均成绩|年级总人数|专业总人数|总人数|年级人数|专业人数|人数)\s*[:：]\s*([^\n；;，, ]+)/g,
    /(加权平均成绩|加权成绩|平均绩点|平均成绩)\s*为\s*([0-9.]+)/g,
    /(排名|名次|位次)\s*为\s*([0-9/／\-.]+)/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      collected.push({ label: cleanMetricLabel(m[1]), value: cleanMetricValue(m[2]) });
    }
  }

  const seen = new Set<string>();
  const metrics = collected.filter((m) => {
    if (!isUsefulRankingMetric(m)) return false;
    const key = `${m.label}\t${m.value}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const display = metrics.filter((m) => /排名|名次|位次|加权|平均|绩点|人数|学分/.test(m.label));
  const summary = (display.length > 0 ? display : metrics)
    .slice(0, 5)
    .map((m) => `${m.label}：${m.value}`)
    .join('；');

  return { title: fallbackTitle, summary, metrics };
}

export function isConfirmedRankingPage(html: string, ranking: GradeRanking): boolean {
  if (isAuthenticationPage(html)) return false;
  if (ranking.metrics.some((m) => /排名|名次|位次|加权/.test(m.label))) return true;
  const text = stripTags(html);
  return /排名|名次|位次|加权/.test(text) && /暂无|无排名|没有查询到|\(?\s*0\s*条\s*\)?/.test(text);
}

export function gradeSummary(items: GradeItem[]) {
  const scored = items.filter((it) => it.numeric !== null);
  const totalCredit = items.reduce((sum, it) => sum + (it.credit ?? 0), 0);
  const weighted = scored.reduce((sum, it) => sum + (it.numeric ?? 0) * (it.credit ?? 0), 0);
  const creditWithScore = scored.reduce((sum, it) => sum + (it.credit ?? 0), 0);
  const gpas = items.filter((it) => typeof it.gpa === 'number');
  const creditWithGpa = gpas.reduce((sum, it) => sum + (it.credit ?? 0), 0);
  const gpaWeighted = gpas.reduce((sum, it) => sum + (it.gpa ?? 0) * (it.credit ?? 0), 0);
  const failed = scored.filter((it) => (it.numeric ?? 100) < 60).length;
  return {
    count: items.length,
    totalCredit: Math.round(totalCredit * 10) / 10,
    average: creditWithScore > 0 ? Math.round((weighted / creditWithScore) * 100) / 100 : null,
    gpa: creditWithGpa > 0 ? Math.round((gpaWeighted / creditWithGpa) * 100) / 100 : null,
    failed,
  };
}

// ---- 本地缓存 + 订阅 ----

let snapshot: GradeSnapshot = { items: [], at: null };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

function setSnapshot(next: GradeSnapshot) {
  snapshot = next;
  emit();
}

export function subscribeGrades(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getGrades(): GradeSnapshot {
  return snapshot;
}

export function useGrades(): GradeSnapshot {
  return useSyncExternalStore(subscribeGrades, getGrades, getGrades);
}

export async function hydrateGrades(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(GRADES_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as GradeSnapshot;
    if (Array.isArray(parsed.items)) {
      setSnapshot({
        items: parsed.items,
        at: parsed.at ?? null,
        rankings: parsed.rankings,
        warnings: Array.isArray(parsed.warnings) ? parsed.warnings : undefined,
      });
    }
  } catch {
    // 坏数据直接忽略，保持空状态
  }
}

export async function saveGrades(
  items: GradeItem[],
  at = Date.now(),
  extra?: { rankings?: GradeRankings; warnings?: string[] },
): Promise<void> {
  const next: GradeSnapshot = {
    items,
    at,
    rankings: extra?.rankings,
    warnings: extra?.warnings,
  };
  setSnapshot(next);
  await AsyncStorage.setItem(GRADES_KEY, JSON.stringify(next));
}

export async function clearGrades(): Promise<void> {
  setSnapshot({ items: [], at: null, rankings: undefined, warnings: undefined });
  await AsyncStorage.removeItem(GRADES_KEY);
}
