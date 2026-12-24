import { AppState, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import { reloadWidgets, widgetGroupPath, writeGroupWidgetJson } from '@/modules/widget-bridge';

import { fmtHM, shanghaiDateParts, shanghaiNowMinutes, WEEKDAY_FULL } from '@/lib/date';
import { coursePalette } from '@/constants/theme';
import { formatExamUrgency, getExams, getUpcomingExams, parseExamWindow, subscribeExams } from '@/lib/exams';
import { periodEnd, periodStart } from '@/lib/periods';
import { statusNow } from '@/lib/schedule';
import { buildCourseColorMap } from '@/lib/scheduleVisual';
import { currentWeek, getState, subscribe, todayCourses } from '@/lib/store';

/**
 * 桌面小组件的数据源。
 *
 * Android 小组件（AppWidget）跑在系统进程里，读不到 AsyncStorage；
 * 所以 App 每次数据变化时，把「今天要显示的课 + 考试」序列化成 widget.json 写到应用私有目录，
 * 小组件读这个文件渲染（见 plugins/withScheduleWidget.js）。
 */

export type WidgetCourse = {
  time: string;
  name: string;
  room: string;
  color: string;
  kind?: 'course' | 'exam';
  seat?: string;
};

export type WidgetHighlight = {
  time: string;
  name: string;
  room: string;
  color: string;
  state: 'class' | 'next';
  kind?: 'course' | 'exam';
  seat?: string;
};

/** 小尺寸小组件要显示的那一两门日程：正在上 / 下一节 / 再后面（含考试） */
export type WidgetFocus = {
  time: string;
  name: string;
  room: string;
  color: string;
  state: 'class' | 'next' | 'later';
  kind?: 'course' | 'exam';
  seat?: string;
};

export type WidgetUpcomingExam = {
  name: string;
  dateLabel: string;
  time: string;
  location: string;
  seat: string;
  daysLeft: number;
  urgencyLabel?: string;
};

export type WidgetPayload = {
  /**
   * 数据格式版本。保持 1 并在扩展字段上全可选，确保老版本小组件也能安全解码。
   */
  payloadVersion: number;
  week: number;
  day: string;
  /** 「周日 11月8日」这种日期标签，小组件顶部用 */
  dateLabel: string;
  courses: WidgetCourse[];
  /** 超过小组件 6 行的部分，显示「还有 N 门」 */
  more: number;
  /** 小尺寸小组件用：正在上 / 下一节课（或考试） */
  highlight?: WidgetHighlight;
  /** 小尺寸小组件最多显示两门，按「现在最相关」排序 */
  focus?: WidgetFocus[];
  /** 当天无考试、且未来 14 天内有考试时的倒计时摘要 */
  upcomingExam?: WidgetUpcomingExam;
  /** 今天的日程全部结束了 */
  done?: boolean;
  doneText?: string;
  emptyText?: string;
  updatedAt: string;
};

const EXAM_COLOR = '#D9483B';
const UPCOMING_WINDOW_DAYS = 30;

const FILE = `${FileSystem.documentDirectory ?? ''}widget.json`;

/**
 * iOS 小组件（WidgetKit）读的是 App Group 容器里的同一份 JSON：
 * Android 写沙盒文件就够了，iOS 得额外写一份到共享目录。
 */
function iosGroupFile(): string | null {
  if (Platform.OS !== 'ios') return null;
  const dir = widgetGroupPath();
  return dir ? `${dir}/widget.json` : null;
}

function pad2(n: number) {
  return `${n}`.padStart(2, '0');
}

export function buildWidgetPayload(now = new Date()): WidgetPayload {
  const state = getState();
  const week = currentWeek(state.settings, now);
  const shanghai = shanghaiDateParts(now);
  const day = WEEKDAY_FULL[shanghai.weekday - 1];
  const entries = todayCourses(state.courses, shanghai.weekday, week);
  const nowMin = shanghaiNowMinutes(now);

  const colorMap = buildCourseColorMap(state.courses, coursePalette.length);
  const colorOf = (course: { id: string; colorIndex: number }) =>
    coursePalette[Math.abs(colorMap.get(course.id) ?? course.colorIndex) % coursePalette.length].fg;

  const courseItems: { startMin: number; endMin: number; item: WidgetCourse }[] = entries.map((e) => ({
    startMin: periodStart(e.slot.start),
    endMin: periodEnd(e.slot.end),
    item: {
      time: `${fmtHM(periodStart(e.slot.start))}-${fmtHM(periodEnd(e.slot.end))}`,
      name: e.course.name,
      room: e.slot.room ?? e.course.room ?? '',
      color: colorOf(e.course),
      kind: 'course',
    },
  }));

  const allExams = getExams().items ?? [];
  const todayExamItems: { startMin: number; endMin: number; item: WidgetCourse }[] = [];
  for (const exam of allExams) {
    const win = parseExamWindow(exam.time);
    if (!win || win.dateISO !== shanghai.iso) continue;
    const loc = [exam.location, exam.seat ? `座${exam.seat}` : ''].filter(Boolean).join(' · ');
    todayExamItems.push({
      startMin: win.startMinutes,
      endMin: win.endMinutes,
      item: {
        time: `${fmtHM(win.startMinutes)}-${fmtHM(win.endMinutes)}`,
        name: exam.course,
        room: loc,
        color: EXAM_COLOR,
        kind: 'exam',
        seat: exam.seat || undefined,
      },
    });
  }

  // 当天考试优先置顶展示，同组按开始时间升序
  todayExamItems.sort((a, b) => a.startMin - b.startMin);
  courseItems.sort((a, b) => a.startMin - b.startMin);
  const combined = [...todayExamItems, ...courseItems];
  const courses: WidgetCourse[] = combined.map((x) => x.item);

  const hasTodayExam = todayExamItems.length > 0;
  let upcomingExam: WidgetUpcomingExam | undefined;
  if (!hasTodayExam) {
    const next = getUpcomingExams(allExams, now.getTime(), UPCOMING_WINDOW_DAYS).find((u) => u.daysLeft > 0);
    if (next) {
      const [, mo, dd] = next.window.dateISO.split('-').map(Number);
      upcomingExam = {
        name: next.exam.course,
        dateLabel: `${mo}月${dd}日`,
        time: `${fmtHM(next.window.startMinutes)}-${fmtHM(next.window.endMinutes)}`,
        location: next.exam.location,
        seat: next.exam.seat,
        daysLeft: next.daysLeft,
        urgencyLabel: formatExamUrgency(next.window, next.daysLeft, now.getTime()).replace(/\s+/g, ''),
      };
    }
  }

  const status = statusNow(entries, nowMin);
  const activeExam = todayExamItems.find((e) => nowMin >= e.startMin && nowMin <= e.endMin);
  const nextExam = todayExamItems.find((e) => nowMin < e.startMin);

  let emptyText = '今天没课，好好休息';
  if (activeExam) {
    emptyText = `正在考试：${activeExam.item.name}`;
  } else if (nextExam) {
    emptyText = `今天有考试 ${fmtHM(nextExam.startMin)} 开始`;
  } else if (status.kind === 'class') {
    emptyText = `正在上：${status.entry.course.name}`;
  } else if (status.kind === 'break') {
    emptyText = `下一节 ${fmtHM(periodStart(status.next.slot.start))} 开始`;
  }

  // 今天最后一项日程结束时间
  const lastEnd = combined.reduce((m, x) => Math.max(m, x.endMin), 0);
  const done = combined.length > 0 && nowMin > lastEnd;

  // 小尺寸要显示的那两项：当天考试优先，其次正在上/下一节
  const remaining = combined.filter((x) => x.endMin >= nowMin);
  const focus: WidgetFocus[] = done
    ? []
    : remaining.slice(0, 2).map((x, idx) => ({
        ...x.item,
        state:
          idx === 0
            ? nowMin >= x.startMin && nowMin <= x.endMin
              ? 'class'
              : 'next'
            : 'later',
      }));

  const highlightSource = focus[0];
  const highlight: WidgetHighlight | undefined =
    highlightSource && (highlightSource.state === 'class' || highlightSource.state === 'next')
      ? {
          time: highlightSource.time,
          name: highlightSource.name,
          room: highlightSource.room,
          color: highlightSource.color,
          state: highlightSource.state,
          kind: highlightSource.kind,
          seat: highlightSource.seat,
        }
      : undefined;

  return {
    payloadVersion: 1,
    week,
    day,
    dateLabel: `${day} ${shanghai.month}月${shanghai.day}日`,
    courses,
    more: Math.max(0, courses.length - 6),
    highlight,
    focus,
    upcomingExam,
    done,
    doneText: done ? (hasTodayExam ? '今日考试与课程已结束' : '今日课程已经上完了') : undefined,
    emptyText,
    updatedAt: fmtHM(nowMin),
  };
}

let lastWritten = '';
let writeChain: Promise<void> = Promise.resolve();

/** 把当前课表与考试写进小组件数据文件；内容没变就不写盘（串行写入防竞态） */
export function syncWidget(force = false): Promise<void> {
  const task = writeChain
    .catch(() => {})
    .then(async () => {
      try {
        if (!FileSystem.documentDirectory) return;
        const text = JSON.stringify(buildWidgetPayload());
        if (!force && text === lastWritten) return;
        await FileSystem.writeAsStringAsync(FILE, text);
        // iOS 小组件读的是 App Group 容器：优先走原生写（expo-file-system 写不进共享容器）
        if (await writeGroupWidgetJson(text)) {
          reloadWidgets();
        } else {
          const groupFile = iosGroupFile();
          if (groupFile) {
            try {
              await FileSystem.writeAsStringAsync(`file://${groupFile}`, text);
              reloadWidgets();
            } catch (e) {
              if (__DEV__) console.warn('[sicau] group widget write failed', e);
            }
          }
        }
        lastWritten = text;
      } catch (e) {
        // 小组件是附加功能，写失败不影响主流程
        if (__DEV__) console.warn('[sicau] syncWidget failed', e);
      }
    });
  writeChain = task;
  return task;
}

/** 订阅 store 与 exams，课表/考试/设置一变就（防抖 800ms）刷新一次小组件数据 */
export function startWidgetSync(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void syncWidget();
    }, 800);
  };
  void syncWidget(true);
  const unsubscribeStore = subscribe(schedule);
  const unsubscribeExams = subscribeExams(schedule);
  const appStateSub = AppState.addEventListener('change', (next) => {
    if (next === 'active') void syncWidget(false);
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsubscribeStore();
    unsubscribeExams();
    appStateSub.remove();
  };
}
