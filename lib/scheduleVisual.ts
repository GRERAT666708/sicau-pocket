/**
 * 课表视觉渲染相关的纯函数（无 RN 依赖，方便单元测试直接校验）。
 */

export type SlotSpanLike = {
  day: number;
  start: number;
  end: number;
};

/** 判断两个闭区间 [aStart, aEnd] 与 [bStart, bEnd] 是否重叠 */
export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** 限制学期总周数到安全范围 1..30（防止脏缓存引发 FlatList 越界） */
export function clampTotalWeeks(value: unknown, fallback = 18): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(30, Math.round(n));
}

/** 判断某个课程节次块是否「正在上课」 */
export function isSlotOngoing(
  params: {
    isCurrentWeek: boolean;
    slotDay: number;
    todayDay: number;
    startMin: number;
    endMin: number;
    nowMin: number;
  },
): boolean {
  if (!params.isCurrentWeek) return false;
  if (params.slotDay !== params.todayDay) return false;
  return params.nowMin >= params.startMin && params.nowMin <= params.endMin;
}

/**
 * 考试优先过滤规则：
 *  - 若 `opts.showOffWeek === false`，始终隐藏全部「非本周」虚线卡；
 *  - 当周有考试且无本周正常课程（纯考试周）时，隐藏全部「非本周」虚线卡；
 *  - 否则，隐藏与任一场考试在同日且节次重叠的「非本周」卡和普通课程卡。
 */
export function filterScheduleForExams<
  TBlock extends { slot: SlotSpanLike },
  TOff extends { slot: SlotSpanLike },
  TExam extends SlotSpanLike,
>(
  blocks: TBlock[],
  offWeek: TOff[],
  exams: TExam[],
  opts?: { showOffWeek?: boolean },
): { visibleBlocks: TBlock[]; visibleOffWeek: TOff[]; isPureExamWeek: boolean } {
  const showOffWeek = opts?.showOffWeek !== false;
  const isPureExamWeek = exams.length > 0 && blocks.length === 0;
  if (exams.length === 0) {
    return {
      visibleBlocks: blocks,
      visibleOffWeek: showOffWeek ? offWeek : [],
      isPureExamWeek: false,
    };
  }
  const overlapsAnyExam = (s: SlotSpanLike) =>
    exams.some((ex) => ex.day === s.day && rangesOverlap(s.start, s.end, ex.start, ex.end));

  return {
    visibleBlocks: blocks.filter((b) => !overlapsAnyExam(b.slot)),
    visibleOffWeek: !showOffWeek || isPureExamWeek ? [] : offWeek.filter((o) => !overlapsAnyExam(o.slot)),
    isPureExamWeek,
  };
}

/**
 * 精简教室名用于窄列课表展示：
 * 仅去掉末尾紧跟数字/字母/房号的孤字「室」（如 `4-B608室` → `4-B608`、`操场14室` → `操场14`），
 * 保留「活动室」「自习室」「办公室」等词义完整的名称。
 */
export function formatRoomLabel(raw: string | undefined | null): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  return s.replace(/([A-Za-z0-9\-])室$/g, '$1');
}
