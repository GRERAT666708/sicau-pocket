import { AppState, Platform } from 'react-native';
import { useSyncExternalStore } from 'react';
import { triggerHaptic } from './haptics';
import { actions, uid } from './store';

export type TimerPhase = 'idle' | 'running' | 'paused';

export type CompletedFocusInfo = {
  tag: string;
  minutes: number;
  isBreak: boolean;
  at: number;
};

type TimerState = {
  phase: TimerPhase;
  durationMin: number;
  tag: string;
  /** 当前计时段开始时间 */
  startedAt: number;
  /** 之前累计的秒数 */
  accumulated: number;
  /** 是否处于短休息模式（不计入学习专注记录） */
  isBreak: boolean;
  /** 刚完成的一轮专注/休息，供页面展示结算与一键休息卡片 */
  lastCompleted: CompletedFocusInfo | null;
};

let timer: TimerState = {
  phase: 'idle',
  durationMin: 25,
  tag: '学习',
  startedAt: 0,
  accumulated: 0,
  isBreak: false,
  lastCompleted: null,
};

const listeners = new Set<() => void>();
let interval: ReturnType<typeof setInterval> | null = null;
let appStateActive = true;
let appStateBound = false;

function bindAppState() {
  if (appStateBound) return;
  appStateBound = true;
  try {
    appStateActive = AppState.currentState ? AppState.currentState === 'active' : true;
    AppState.addEventListener('change', (next) => {
      const active = next === 'active';
      appStateActive = active;
      if (!active) {
        stopTick();
        return;
      }
      if (timer.phase === 'running') {
        const total = timer.durationMin * 60;
        if (elapsedOf(timer) >= total) {
          complete();
          return;
        }
        bump();
        ensureTick();
      }
    });
  } catch {
    /* 非 RN 测试环境忽略 */
  }
}

function emit() {
  for (const l of listeners) l();
}

/**
 * useSyncExternalStore 用 Object.is 比较快照。倒计时过程中 timer 对象本身不变
 * （只有时间流逝），所以每次通知都要生成新对象，否则 React 会跳过重渲染。
 */
let snapshot: TimerState = timer;

function bump() {
  snapshot = { ...timer };
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function elapsedOf(s: TimerState): number {
  if (s.phase === 'running') return s.accumulated + (Date.now() - s.startedAt) / 1000;
  return s.accumulated;
}

function ensureTick() {
  bindAppState();
  if (interval || !appStateActive) return;
  interval = setInterval(() => {
    const total = timer.durationMin * 60;
    if (elapsedOf(timer) >= total) {
      complete();
      return;
    }
    bump();
  }, 1000);
}

function stopTick() {
  if (interval) {
    clearInterval(interval);
    interval = null;
  }
}

function reset(keepCompleted?: CompletedFocusInfo | null) {
  stopTick();
  timer = {
    ...timer,
    phase: 'idle',
    startedAt: 0,
    accumulated: 0,
    isBreak: false,
    lastCompleted: keepCompleted === undefined ? timer.lastCompleted : keepCompleted,
  };
  bump();
}

function complete() {
  const total = timer.durationMin * 60;
  const now = Date.now();
  const completedInfo: CompletedFocusInfo = {
    tag: timer.tag,
    minutes: timer.durationMin,
    isBreak: timer.isBreak,
    at: now,
  };
  if (!timer.isBreak) {
    actions.addSession({
      id: uid('focus'),
      tag: timer.tag,
      startedAt: now - total * 1000,
      endedAt: now,
      plannedMinutes: timer.durationMin,
      minutes: timer.durationMin,
      completed: true,
    });
  }
  if (Platform.OS !== 'web') {
    triggerHaptic('success');
  }
  reset(completedInfo);
}

export const timerActions = {
  start(minutes: number, tag: string) {
    timer = {
      phase: 'running',
      durationMin: minutes,
      tag,
      startedAt: Date.now(),
      accumulated: 0,
      isBreak: false,
      lastCompleted: null,
    };
    ensureTick();
    bump();
    if (Platform.OS !== 'web') {
      triggerHaptic('light');
    }
  },
  startBreak(minutes = 5) {
    timer = {
      phase: 'running',
      durationMin: minutes,
      tag: '短休息',
      startedAt: Date.now(),
      accumulated: 0,
      isBreak: true,
      lastCompleted: null,
    };
    ensureTick();
    bump();
    if (Platform.OS !== 'web') {
      triggerHaptic('light');
    }
  },
  dismissCompleted() {
    if (!timer.lastCompleted) return;
    timer = { ...timer, lastCompleted: null };
    bump();
  },
  pause() {
    if (timer.phase !== 'running') return;
    timer = { ...timer, phase: 'paused', accumulated: elapsedOf(timer), startedAt: 0 };
    stopTick();
    bump();
  },
  resume() {
    if (timer.phase !== 'paused') return;
    timer = { ...timer, phase: 'running', startedAt: Date.now() };
    ensureTick();
    bump();
  },
  cancel() {
    if (timer.phase === 'idle') return;
    if (!timer.isBreak) {
      const minutes = Math.round(elapsedOf(timer) / 60);
      if (minutes >= 1) {
        actions.addSession({
          id: uid('focus'),
          tag: timer.tag,
          startedAt: Date.now() - elapsedOf(timer) * 1000,
          endedAt: Date.now(),
          plannedMinutes: timer.durationMin,
          minutes,
          completed: false,
        });
      }
    }
    reset(null);
  },
  setDuration(minutes: number) {
    if (timer.phase !== 'idle') return;
    timer = { ...timer, durationMin: minutes };
    bump();
  },
  setTag(tag: string) {
    if (timer.phase !== 'idle') return;
    timer = { ...timer, tag };
    bump();
  },
};

export function useTimer() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const elapsed = elapsedOf(state);
  const total = state.durationMin * 60;
  const remaining = Math.max(0, total - elapsed);
  const progress = total > 0 ? Math.min(1, elapsed / total) : 0;
  return { state, elapsed, remaining, progress, total };
}
