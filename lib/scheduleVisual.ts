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
 * 精简教室名用于窄列课表与考试卡片展示：
 * 1) 去掉冗长的校区前缀（如 `成都校区:4-B406室` → `4-B406`），避免挤截断座位号；
 * 2) 仅去掉末尾紧跟数字/字母/房号的孤字「室」，保留「活动室」「自习室」「办公室」等词义完整的名称。
 */
export function formatRoomLabel(raw: string | undefined | null): string {
  let s = (raw ?? '').trim();
  if (!s) return '';
  s = s.replace(/^(?:雅安|成都|都江堰)校区\s*[:：\-·]?\s*/, '');
  return s.replace(/([A-Za-z0-9\-])室$/g, '$1');
}

/**
 * 合并同一天、节次重叠的「非本周」课程块，避免两段文字叠画在一起。
 * 保留跨度更大的一条作为主展示，其余计入 extraCount（UI 上显示 +N）。
 */
export function dedupeOffWeekSlots<T extends { slot: SlotSpanLike }>(
  items: T[],
): { item: T; extraCount: number }[] {
  const sorted = [...items].sort((a, b) => {
    if (a.slot.day !== b.slot.day) return a.slot.day - b.slot.day;
    const spanA = a.slot.end - a.slot.start;
    const spanB = b.slot.end - b.slot.start;
    if (spanB !== spanA) return spanB - spanA;
    return a.slot.start - b.slot.start;
  });

  const groups: { item: T; extraCount: number }[] = [];
  for (const entry of sorted) {
    const match = groups.find(
      (g) =>
        g.item.slot.day === entry.slot.day &&
        rangesOverlap(g.item.slot.start, g.item.slot.end, entry.slot.start, entry.slot.end),
    );
    if (match) {
      match.extraCount += 1;
    } else {
      groups.push({ item: entry, extraCount: 0 });
    }
  }
  return groups;
}

function weeksIntersect(a: number[], b: number[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const setA = new Set(a);
  return b.some((w) => setA.has(w));
}

function slotsAre4Neighbors(
  a: { day: number; start: number; end: number; weeks: number[] },
  b: { day: number; start: number; end: number; weeks: number[] },
): boolean {
  if (!weeksIntersect(a.weeks, b.weeks)) return false;
  // 上下邻接（含节次重叠或紧挨，如 1-4 节与 5-6 节、5-6 节与 7-8 节）
  if (a.day === b.day) {
    return a.start <= b.end + 1 && b.start <= a.end + 1;
  }
  // 左右邻接（相邻两天且节次存在横向重叠）
  if (Math.abs(a.day - b.day) === 1) {
    return a.start <= b.end && b.start <= a.end;
  }
  return false;
}

/**
 * 全学期统一求解、展示层生效的四邻接（上下左右）防撞色图着色算法。
 *
 * - 按课程名称分组，保证同一门课在不同时段 / 今天 / 课表 / 详情 / 小组件颜色一致；
 * - 不修改本地存储的 course.colorIndex，老课表无需重导立即生效；
 * - 优先保留课程原本偏好色；若有冲突则选择与邻居零冲突且全局使用次数最少的色号。
 */
export function buildCourseColorMap(
  courses: { id: string; name: string; colorIndex: number; slots: { day: number; start: number; end: number; weeks: number[] }[] }[],
  paletteSize: number,
): Map<string, number> {
  const result = new Map<string, number>();
  if (courses.length === 0 || paletteSize <= 0) return result;

  type Group = {
    key: string;
    preferred: number;
    courseIds: string[];
    slots: { day: number; start: number; end: number; weeks: number[] }[];
    neighbors: Set<string>;
  };

  const groupsMap = new Map<string, Group>();
  for (const c of courses) {
    const key = c.name.trim() || c.id;
    const pref = ((Math.trunc(c.colorIndex) % paletteSize) + paletteSize) % paletteSize;
    const existing = groupsMap.get(key);
    if (existing) {
      existing.courseIds.push(c.id);
      existing.slots.push(...c.slots);
    } else {
      groupsMap.set(key, {
        key,
        preferred: pref,
        courseIds: [c.id],
        slots: [...c.slots],
        neighbors: new Set(),
      });
    }
  }

  const groups = Array.from(groupsMap.values());
  for (let i = 0; i < groups.length; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      const a = groups[i];
      const b = groups[j];
      let adjacent = false;
      for (const sa of a.slots) {
        if (adjacent) break;
        for (const sb of b.slots) {
          if (slotsAre4Neighbors(sa, sb)) {
            adjacent = true;
            break;
          }
        }
      }
      if (adjacent) {
        a.neighbors.add(b.key);
        b.neighbors.add(a.key);
      }
    }
  }

  // 度数高的课程（如连上 4 节且多日相邻）优先取色，确定性按 key 兜底避免闪烁
  const ordered = [...groups].sort(
    (a, b) => b.neighbors.size - a.neighbors.size || a.key.localeCompare(b.key),
  );
  const assigned = new Map<string, number>();
  const usage = new Array<number>(paletteSize).fill(0);

  for (const g of ordered) {
    const neighborColors = new Map<number, number>();
    for (const nk of g.neighbors) {
      const nc = assigned.get(nk);
      if (nc !== undefined) neighborColors.set(nc, (neighborColors.get(nc) ?? 0) + 1);
    }

    let chosen = g.preferred;
    if ((neighborColors.get(chosen) ?? 0) > 0) {
      let bestColor = chosen;
      let bestConflicts = Infinity;
      let bestUsage = Infinity;
      let bestDist = Infinity;
      for (let offset = 0; offset < paletteSize; offset += 1) {
        const candidate = (g.preferred + offset) % paletteSize;
        const conflicts = neighborColors.get(candidate) ?? 0;
        const used = usage[candidate];
        if (
          conflicts < bestConflicts ||
          (conflicts === bestConflicts && used < bestUsage) ||
          (conflicts === bestConflicts && used === bestUsage && offset < bestDist)
        ) {
          bestColor = candidate;
          bestConflicts = conflicts;
          bestUsage = used;
          bestDist = offset;
        }
      }
      chosen = bestColor;
    }

    assigned.set(g.key, chosen);
    usage[chosen] += 1;
    for (const id of g.courseIds) result.set(id, chosen);
  }

  return result;
}
