import type { GradeItem, GradeRanking } from './grades';

/**
 * 成绩页纯计算与展示清洗工具（无 React / RN 依赖，可直接单测）。
 */

export type NormalizedRanking = {
  title: string;
  score: string | null;
  scoreValue: number | null;
  scoreLabel: string;
  rank: string | null;
  rankValue: number | null;
  total: string | null;
  gpa: string | null;
  major: string | null;
  grade: string | null;
};

const NOISE_VALUE_RE = /成绩单|在读情况|实时数据|折算成绩|【|】|\(系别\)/;

function parseFirstNumber(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = String(s).match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function isCleanNumberToken(s: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(s.trim());
}

function isCleanRankToken(s: string): boolean {
  return /^\d+(?:\s*[/／]\s*\d+)?$/.test(s.trim());
}

/**
 * 将新旧两版缓存的 GradeRanking 清洗成干净的结构化展示对象。
 * 绝不提取或暴露学号、姓名等个人敏感字段。
 */
export function normalizeRankingDisplay(ranking: GradeRanking | null | undefined): NormalizedRanking | null {
  if (!ranking) return null;

  let score: string | null = null;
  let scoreLabel = '加权成绩';
  let rank: string | null = null;
  let total: string | null = null;
  let gpa: string | null = null;
  let major: string | null = null;
  let grade: string | null = null;

  const isRequired = /必修/.test(ranking.title);
  if (isRequired) scoreLabel = '初修必修加权';
  else if (/全部|综合/.test(ranking.title)) scoreLabel = '全部加权分';

  for (const m of ranking.metrics ?? []) {
    const label = (m.label ?? '').trim();
    const val = (m.value ?? '').trim();
    if (!label || !val) continue;
    // 严格忽略个人敏感字段
    if (/学号|姓名|身份证|手机|电话|邮箱/.test(label)) continue;

    if (!major && label === '专业' && !NOISE_VALUE_RE.test(val) && val.length <= 24) {
      major = val;
      continue;
    }
    if (!grade && label === '年级' && /^\d{4}$/.test(val)) {
      grade = val;
      continue;
    }
    if (!major && /系别|专业/.test(val)) {
      const mm = val.match(/\(专业\)\s*([^\s(（;；]+)/);
      if (mm?.[1]) major = mm[1].trim();
      const gm = val.match(/\(年级\)\s*(\d{4})/);
      if (gm?.[1] && !grade) grade = gm[1];
      continue;
    }

    if (NOISE_VALUE_RE.test(val) || /创新创业折算|个人成绩单/.test(label)) continue;

    if (!gpa && /绩点/.test(label) && isCleanNumberToken(val)) {
      gpa = val;
      continue;
    }
    if (!total && /人数/.test(label) && /^\d+$/.test(val)) {
      total = val;
      continue;
    }
    if (!rank && /排名|名次|位次/.test(label) && isCleanRankToken(val)) {
      rank = val.replace(/\s+/g, '').replace('／', '/');
      continue;
    }
    if (!score && /加权|平均成绩|平均分/.test(label) && isCleanNumberToken(val)) {
      score = val;
      continue;
    }
  }

  // 从 summary 正则兜底（兼容旧版已缓存的脏快照）
  const sum = ranking.summary ?? '';
  if (!score) {
    const m = sum.match(/(?:初修必修加权成绩|加权平均成绩|加权平均分|加权成绩|平均成绩)\s*[：:为]\s*(\d+(?:\.\d+)?)/);
    if (m?.[1]) score = m[1];
  }
  if (!rank) {
    const m = sum.match(/(?:初修必修加权排名|全部成绩加权排名|专业排名|年级排名|排名|名次|位次)\s*[：:为]\s*(\d+(?:\s*[/／]\s*\d+)?)/);
    if (m?.[1]) rank = m[1].replace(/\s+/g, '').replace('／', '/');
  }
  if (!gpa) {
    const m = sum.match(/平均绩点\s*[：:为]\s*(\d+(?:\.\d+)?)/);
    if (m?.[1]) gpa = m[1];
  }
  if (!total) {
    const m = sum.match(/(?:年级总人数|专业总人数|总人数|专业人数|年级人数)\s*[：:]\s*(\d+)/);
    if (m?.[1]) total = m[1];
  }
  if (!major) {
    const m = sum.match(/\(专业\)\s*([^\s(（;；]+)/);
    if (m?.[1]) major = m[1].trim();
  }
  if (!grade) {
    const m = sum.match(/\(年级\)\s*(\d{4})/);
    if (m?.[1]) grade = m[1];
  }

  // 如果 rank 本身形如 "5/120"，拆分出 rankValue 与 total
  let rankValue: number | null = null;
  if (rank) {
    const slash = rank.split('/');
    if (slash.length === 2 && /^\d+$/.test(slash[0]) && /^\d+$/.test(slash[1])) {
      rankValue = Number(slash[0]);
      if (!total) total = slash[1];
      rank = slash[0];
    } else {
      rankValue = parseFirstNumber(rank);
    }
  }

  if (!score && !rank && !gpa) return null;

  return {
    title: ranking.title,
    score,
    scoreValue: parseFirstNumber(score),
    scoreLabel,
    rank,
    rankValue,
    total,
    gpa,
    major,
    grade,
  };
}

export type ScoreTier = 'excellent' | 'good' | 'mid' | 'pass' | 'fail' | 'neutral';

export function scoreTier(score: string, numeric: number | null): ScoreTier {
  const s = (score ?? '').trim();
  if (numeric !== null && Number.isFinite(numeric)) {
    if (numeric >= 90) return 'excellent';
    if (numeric >= 80) return 'good';
    if (numeric >= 70) return 'mid';
    if (numeric >= 60) return 'pass';
    return 'fail';
  }
  if (/优|满分|优秀/.test(s)) return 'excellent';
  if (/良|良好/.test(s)) return 'good';
  if (/中|中等/.test(s)) return 'mid';
  if (/及格|合格|通过/.test(s)) return 'pass';
  if (/不及格|不合格|未通过|缺考|旷考|舞弊/.test(s)) return 'fail';
  return 'neutral';
}

export type ScoreDistributionBucket = {
  tier: Exclude<ScoreTier, 'neutral'>;
  label: string;
  count: number;
  ratio: number;
};

export function computeScoreDistribution(items: GradeItem[]): ScoreDistributionBucket[] {
  const counts: Record<Exclude<ScoreTier, 'neutral'>, number> = {
    excellent: 0,
    good: 0,
    mid: 0,
    pass: 0,
    fail: 0,
  };
  let total = 0;
  for (const it of items) {
    const tier = scoreTier(it.score, it.numeric);
    if (tier === 'neutral') continue;
    counts[tier] += 1;
    total += 1;
  }
  const defs: { tier: Exclude<ScoreTier, 'neutral'>; label: string }[] = [
    { tier: 'excellent', label: '90+' },
    { tier: 'good', label: '80-89' },
    { tier: 'mid', label: '70-79' },
    { tier: 'pass', label: '60-69' },
    { tier: 'fail', label: '<60' },
  ];
  return defs.map((d) => ({
    ...d,
    count: counts[d.tier],
    ratio: total > 0 ? counts[d.tier] / total : 0,
  }));
}

export type TermTrendPoint = {
  term: string;
  shortLabel: string;
  average: number | null;
  gpa: number | null;
  totalCredit: number;
  count: number;
};

export function formatShortTermLabel(term: string): string {
  const m = term.match(/(\d{4})-(\d{4})-(\d+)/);
  if (m) return `${m[1].slice(2)}-${m[2].slice(2)}·${m[3]}`;
  return term.length > 8 ? term.slice(-7) : term;
}

export function computeTermTrends(items: GradeItem[]): TermTrendPoint[] {
  const map = new Map<string, GradeItem[]>();
  for (const it of items) {
    const key = (it.term ?? '').trim();
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(it);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([term, list]) => {
      const scored = list.filter((it) => it.numeric !== null);
      const totalCredit = list.reduce((s, it) => s + (it.credit ?? 0), 0);
      const creditScore = scored.reduce((s, it) => s + (it.credit ?? 0), 0);
      const weighted = scored.reduce((s, it) => s + (it.numeric ?? 0) * (it.credit ?? 0), 0);
      const gpas = list.filter((it) => typeof it.gpa === 'number');
      const creditGpa = gpas.reduce((s, it) => s + (it.credit ?? 0), 0);
      const weightedGpa = gpas.reduce((s, it) => s + (it.gpa ?? 0) * (it.credit ?? 0), 0);
      return {
        term,
        shortLabel: formatShortTermLabel(term),
        average: creditScore > 0 ? Math.round((weighted / creditScore) * 100) / 100 : null,
        gpa: creditGpa > 0 ? Math.round((weightedGpa / creditGpa) * 100) / 100 : null,
        totalCredit: Math.round(totalCredit * 10) / 10,
        count: list.length,
      };
    });
}

export type GradeSortMode = 'default' | 'scoreDesc' | 'creditDesc';

export function sortAndFilterGrades(
  items: GradeItem[],
  opts: { term: string; query: string; sort: GradeSortMode },
): GradeItem[] {
  const q = opts.query.trim().toLowerCase();
  const filtered = items.filter((it) => {
    const termKey = it.term || '未标明学期';
    if (opts.term !== 'all' && termKey !== opts.term) return false;
    if (!q) return true;
    const hay = `${it.course} ${it.courseCode ?? ''} ${it.nature ?? ''} ${it.kind ?? ''}`.toLowerCase();
    return hay.includes(q);
  });

  if (opts.sort === 'default') return filtered;

  return [...filtered].sort((a, b) => {
    if (opts.sort === 'scoreDesc') {
      const sa = a.numeric ?? -1;
      const sb = b.numeric ?? -1;
      if (sb !== sa) return sb - sa;
      return (b.gpa ?? -1) - (a.gpa ?? -1);
    }
    const ca = a.credit ?? -1;
    const cb = b.credit ?? -1;
    if (cb !== ca) return cb - ca;
    return (b.numeric ?? -1) - (a.numeric ?? -1);
  });
}

/** 粗略的 5 分制绩点换算（仅用于 GPA 模拟器中未手填绩点的假设课程） */
export function estimateGpaFromScore(score: number): number {
  if (!Number.isFinite(score) || score < 60) return 0;
  return Math.min(5, Math.max(1, Math.round((1 + (score - 60) / 10) * 10) / 10));
}

export type HypotheticalCourse = {
  id: string;
  name: string;
  credit: number;
  score: number;
  gpa?: number;
};

export function simulateGpaWithHypotheticals(
  baseItems: GradeItem[],
  excludedIds: Set<string>,
  extras: HypotheticalCourse[],
) {
  const calc = (rows: { credit: number; score: number | null; gpa?: number }[]) => {
    let wScore = 0;
    let cScore = 0;
    let wGpa = 0;
    let cGpa = 0;
    for (const r of rows) {
      if (r.credit <= 0) continue;
      if (r.score !== null && Number.isFinite(r.score)) {
        wScore += r.score * r.credit;
        cScore += r.credit;
      }
      if (typeof r.gpa === 'number' && Number.isFinite(r.gpa)) {
        wGpa += r.gpa * r.credit;
        cGpa += r.credit;
      }
    }
    return {
      average: cScore > 0 ? Math.round((wScore / cScore) * 100) / 100 : null,
      gpa: cGpa > 0 ? Math.round((wGpa / cGpa) * 100) / 100 : null,
      totalCredit: Math.round(Math.max(cScore, cGpa) * 10) / 10,
    };
  };

  const base = calc(
    baseItems.map((it) => ({ credit: it.credit ?? 0, score: it.numeric, gpa: it.gpa })),
  );
  const next = calc([
    ...baseItems
      .filter((it) => !excludedIds.has(it.id))
      .map((it) => ({ credit: it.credit ?? 0, score: it.numeric, gpa: it.gpa })),
    ...extras.map((ex) => ({
      credit: ex.credit,
      score: ex.score,
      gpa: typeof ex.gpa === 'number' ? ex.gpa : estimateGpaFromScore(ex.score),
    })),
  ]);

  return {
    base,
    next,
    deltaAverage:
      base.average !== null && next.average !== null
        ? Math.round((next.average - base.average) * 100) / 100
        : null,
    deltaGpa:
      base.gpa !== null && next.gpa !== null
        ? Math.round((next.gpa - base.gpa) * 100) / 100
        : null,
  };
}
