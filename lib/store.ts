import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { useSyncExternalStore } from 'react';
import { campusOfMajor } from './major';
import { DEMO_COURSES } from './demo';
import { isoDate, weekNumber } from './date';
import type { AppSettings, Course, CourseSlot, FocusSession, SemesterArchive, User } from './types';

const STORAGE_KEY = '@sicau-pocket/state/v1';

export const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function mondayOnOrAfter(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const wd = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - wd);
  return x;
}

export function guessTerm(now = new Date()): { termStart: string; termName: string } {
  const y = now.getFullYear();
  const aug = new Date(y, 7, 25);
  const feb = new Date(y, 1, 20);
  let start: Date;
  if (now >= aug) start = mondayOnOrAfter(aug);
  else if (now >= feb) start = mondayOnOrAfter(feb);
  else start = mondayOnOrAfter(new Date(y - 1, 7, 25));
  const fall = start.getMonth() >= 6;
  const termName = fall
    ? `${start.getFullYear()}-${start.getFullYear() + 1} 学年第一学期`
    : `${start.getFullYear() - 1}-${start.getFullYear()} 学年第二学期`;
  return { termStart: isoDate(start), termName };
}

/** 川农 2026-2027 学年第一学期按教务处校历 9 月 7 日（周一）开学 */
export const TERM_START_2026 = '2026-09-07';
export const TERM_NAME_2026 = '2026-2027 学年第一学期';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  hapticPreset: 'standard',
  motionPreset: 'standard',
  termStart: TERM_START_2026,
  totalWeeks: 18,
  termName: TERM_NAME_2026,
  demoSeeded: false,
  campus: '雅安',
  campusSource: undefined,
};

export type State = {
  hydrated: boolean;
  settings: AppSettings;
  courses: Course[];
  /** 归档的历史学期（当前学期不在这里） */
  semesters: SemesterArchive[];
  sessions: FocusSession[];
  user: User | null;
};

let state: State = {
  hydrated: false,
  settings: DEFAULT_SETTINGS,
  courses: [],
  semesters: [],
  sessions: [],
  user: null,
};

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getState() {
  return state;
}

export function useAppState(): State {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** 轻量选择器：仅在 theme 变更时触发重渲染，避免无关数据刷新带动 60+ 使用 useTheme() 的组件 */
export function useThemeSetting(): AppSettings['theme'] {
  return useSyncExternalStore(
    subscribe,
    () => state.settings.theme,
    () => 'system',
  );
}

/** 轻量选择器：仅在 motionPreset 变更时触发重渲染，避免无关数据刷新带动 30+ 动效组件 */
export function useMotionPreset(): NonNullable<AppSettings['motionPreset']> {
  return useSyncExternalStore(
    subscribe,
    () => state.settings.motionPreset ?? 'standard',
    () => 'standard',
  );
}

/** 轻量选择器：仅在 hapticPreset 变更时触发重渲染 */
export function useHapticPreset(): NonNullable<AppSettings['hapticPreset']> {
  return useSyncExternalStore(
    subscribe,
    () => state.settings.hapticPreset ?? 'standard',
    () => 'standard',
  );
}

let mutationVersion = 0;

function set(patch: Partial<State>) {
  mutationVersion += 1;
  state = { ...state, ...patch };
  emit();
  void persist();
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let appStateFlushBound = false;

function writeStorageNow() {
  AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      settings: state.settings,
      courses: state.courses,
      semesters: state.semesters,
      sessions: state.sessions,
      user: state.user,
    }),
  ).catch(() => {
    /* 存储失败不阻塞交互 */
  });
}

function flushPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
    writeStorageNow();
  }
}

function bindAppStateFlush() {
  if (appStateFlushBound) return;
  appStateFlushBound = true;
  try {
    AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') flushPersist();
    });
  } catch {
    /* 非 RN 环境忽略 */
  }
}

function persist() {
  bindAppStateFlush();
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    writeStorageNow();
  }, 150);
}

function isValidSlot(s: unknown): s is CourseSlot {
  if (!s || typeof s !== 'object') return false;
  const x = s as Record<string, unknown>;
  return (
    typeof x.id === 'string' &&
    typeof x.day === 'number' &&
    Number.isFinite(x.day) &&
    x.day >= 1 &&
    x.day <= 7 &&
    typeof x.start === 'number' &&
    Number.isFinite(x.start) &&
    typeof x.end === 'number' &&
    Number.isFinite(x.end) &&
    Array.isArray(x.weeks)
  );
}

let inFlightHydrate: Promise<void> | null = null;

export function hydrate(): Promise<void> {
  bindAppStateFlush();
  // 若前台内存已有待落盘改动，避免后台任务用旧 AsyncStorage 覆盖内存态
  if (state.hydrated && persistTimer) {
    flushPersist();
    return Promise.resolve();
  }
  if (inFlightHydrate) return inFlightHydrate;
  const startVer = mutationVersion;
  const task = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      // 读盘期间如果用户已修改了内存状态，绝不用旧磁盘快照覆盖新状态
      if (mutationVersion !== startVer) {
        if (!state.hydrated) {
          state = { ...state, hydrated: true };
          emit();
        }
        return;
      }
      if (!raw) {
        const courses = DEMO_COURSES;
        state = {
          hydrated: true,
          settings: { ...DEFAULT_SETTINGS, demoSeeded: true },
          courses,
          semesters: [],
          sessions: [],
          user: null,
        };
        emit();
        void persist();
        return;
      }
      const data = JSON.parse(raw) as Partial<State>;
      const rawSettings = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
      const parsedWeeks = Number(rawSettings.totalWeeks);
      const totalWeeks =
        Number.isFinite(parsedWeeks) && parsedWeeks >= 1
          ? Math.min(30, Math.round(parsedWeeks))
          : DEFAULT_SETTINGS.totalWeeks;
      const settings: AppSettings = { ...rawSettings, totalWeeks };
      let campusCorrected = false;
      // 老数据里校区可能写死成雅安，专业能推断出来就校正一次（手动设置的不动）
      if (settings.campusSource !== 'manual' && settings.major) {
        const byMajor = campusOfMajor(settings.major);
        if (byMajor && byMajor !== settings.campus) {
          settings.campus = byMajor;
          settings.campusSource = 'major';
          campusCorrected = true;
        }
      }
      const safeCourses = Array.isArray(data.courses)
        ? data.courses
            .filter(
              (c): c is Course =>
                Boolean(
                  c &&
                    typeof c === 'object' &&
                    typeof c.id === 'string' &&
                    typeof c.name === 'string' &&
                    Array.isArray(c.slots),
                ),
            )
            .map((c) => ({
              ...c,
              slots: c.slots.filter(isValidSlot),
            }))
        : [];
      const safeSemesters = Array.isArray(data.semesters)
        ? data.semesters.filter(
            (s): s is SemesterArchive =>
              Boolean(s && typeof s === 'object' && typeof s.id === 'string' && Array.isArray(s.courses)),
          )
        : [];
      const safeSessions = Array.isArray(data.sessions)
        ? data.sessions.filter(
            (s): s is FocusSession =>
              Boolean(s && typeof s === 'object' && typeof s.id === 'string' && typeof s.minutes === 'number'),
          )
        : [];
      state = {
        hydrated: true,
        settings,
        courses: safeCourses,
        semesters: safeSemesters,
        sessions: safeSessions,
        user: data.user ?? null,
      };
      emit();
      if (campusCorrected) persist();
    } catch {
      if (mutationVersion === startVer) {
        state = { ...state, hydrated: true };
        emit();
      }
    } finally {
      inFlightHydrate = null;
    }
  })();
  inFlightHydrate = task;
  return task;
}

/* ------------------------------ actions ------------------------------ */

export const actions = {
  updateSettings(patch: Partial<AppSettings>) {
    set({ settings: { ...state.settings, ...patch } });
  },
  /** 自动补全姓名 / 专业 / 推断校区（绝不覆盖用户手动填写的昵称、专业或手动校区） */
  backfillProfile(info: { name?: string; major?: string }): boolean {
    const patch: Partial<AppSettings> = {};
    const nextName = info.name?.trim();
    if (nextName && !state.settings.userName?.trim()) {
      patch.userName = nextName;
    }
    const nextMajor = info.major?.trim();
    if (nextMajor && !state.settings.major?.trim()) {
      patch.major = nextMajor;
      const inferredCampus = campusOfMajor(nextMajor);
      if (inferredCampus && state.settings.campusSource !== 'manual') {
        patch.campus = inferredCampus;
        patch.campusSource = 'major';
      }
    }
    if (Object.keys(patch).length === 0) return false;
    set({ settings: { ...state.settings, ...patch } });
    return true;
  },
  addCourse(course: Course) {
    set({ courses: [...state.courses, course] });
  },
  updateCourse(course: Course) {
    set({ courses: state.courses.map((c) => (c.id === course.id ? course : c)) });
  },
  removeCourse(id: string) {
    set({ courses: state.courses.filter((c) => c.id !== id) });
  },
  clearCourses() {
    set({ courses: [], settings: { ...state.settings, demoSeeded: false } });
  },
  replaceCourses(courses: Course[]) {
    set({ courses, settings: { ...state.settings, demoSeeded: false } });
  },
  loadDemoCourses() {
    set({ courses: DEMO_COURSES, settings: { ...state.settings, demoSeeded: true } });
  },
  addSession(session: FocusSession) {
    set({ sessions: [...state.sessions, session] });
  },
  removeSession(id: string) {
    set({ sessions: state.sessions.filter((s) => s.id !== id) });
  },
  clearSessions() {
    set({ sessions: [] });
  },
  setUser(user: User | null) {
    set({ user });
  },
  /** 把当前学期存成归档，返回归档 id（当前课程为空就不存） */
  archiveCurrent(patch?: Partial<AppSettings>): string | null {
    if (state.courses.length === 0) return null;
    const settings = { ...state.settings, ...(patch ?? {}) };
    const item: SemesterArchive = {
      id: uid('sem'),
      termName: settings.termName,
      termStart: settings.termStart,
      totalWeeks: settings.totalWeeks,
      courses: state.courses,
      archivedAt: Date.now(),
    };
    set({ semesters: [item, ...state.semesters] });
    return item.id;
  },
  /** 新建一个空学期（默认先把当前学期归档） */
  startNewSemester(term: { termName: string; termStart: string; totalWeeks: number }, archive = true) {
    const archived: SemesterArchive | null =
      archive && state.courses.length > 0
        ? {
            id: uid('sem'),
            termName: state.settings.termName,
            termStart: state.settings.termStart,
            totalWeeks: state.settings.totalWeeks,
            courses: state.courses,
            archivedAt: Date.now(),
          }
        : null;
    set({
      courses: [],
      semesters: archived ? [archived, ...state.semesters] : state.semesters,
      settings: { ...state.settings, ...term, demoSeeded: false },
    });
  },
  /** 切到某个归档学期：当前学期先归档，再载入选中的 */
  switchSemester(id: string) {
    const target = state.semesters.find((s) => s.id === id);
    if (!target) return;
    const rest = state.semesters.filter((s) => s.id !== id);
    const keep: SemesterArchive | null =
      state.courses.length > 0
        ? {
            id: uid('sem'),
            termName: state.settings.termName,
            termStart: state.settings.termStart,
            totalWeeks: state.settings.totalWeeks,
            courses: state.courses,
            archivedAt: Date.now(),
          }
        : null;
    set({
      courses: target.courses,
      semesters: keep ? [keep, ...rest] : rest,
      settings: {
        ...state.settings,
        termName: target.termName,
        termStart: target.termStart,
        totalWeeks: target.totalWeeks,
        demoSeeded: false,
      },
    });
  },
  removeSemester(id: string) {
    set({ semesters: state.semesters.filter((s) => s.id !== id) });
  },
  renameSemester(id: string, termName: string) {
    set({ semesters: state.semesters.map((s) => (s.id === id ? { ...s, termName } : s)) });
  },
  async resetAll() {
    mutationVersion += 1;
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    state = {
      hydrated: true,
      settings: { ...DEFAULT_SETTINGS },
      courses: [],
      semesters: [],
      sessions: [],
      user: null,
    };
    emit();
    await AsyncStorage.removeItem(STORAGE_KEY);
  },
};

export function todayCourses(courses: Course[], dayIdx: number, week: number) {
  return courses
    .flatMap((c) => c.slots.filter((s) => s.day === dayIdx && s.weeks.includes(week)).map((s) => ({ course: c, slot: s })))
    .sort((a, b) => a.slot.start - b.slot.start);
}

export function currentWeek(settings: AppSettings, d = new Date()): number {
  return weekNumber(settings.termStart, d);
}
