import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export const FOCUS_TODOS_KEY = '@sicau-pocket/focusTodos/v1';

export type FocusTodo = {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
};

/** 清理待办文本：去首尾空白、折叠换行与连续空格、限 60 字 */
export function sanitizeTodoText(raw: string): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  return normalized.slice(0, 60);
}

let todos: FocusTodo[] = [];
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function persist() {
  void AsyncStorage.setItem(FOCUS_TODOS_KEY, JSON.stringify(todos)).catch(() => {});
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function hydrateFocusTodos(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(FOCUS_TODOS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    todos = parsed
      .filter((x): x is FocusTodo => Boolean(x && typeof x.id === 'string' && typeof x.text === 'string'))
      .map((x) => ({
        id: x.id,
        text: sanitizeTodoText(x.text),
        done: Boolean(x.done),
        createdAt: typeof x.createdAt === 'number' ? x.createdAt : Date.now(),
      }))
      .filter((x) => x.text.length > 0);
    emit();
  } catch {
    // 忽略损坏缓存
  }
}

export const focusTodoActions = {
  add(rawText: string): boolean {
    const text = sanitizeTodoText(rawText);
    if (!text) return false;
    const next: FocusTodo = {
      id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      done: false,
      createdAt: Date.now(),
    };
    todos = [next, ...todos];
    emit();
    persist();
    return true;
  },
  toggle(id: string) {
    todos = todos.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
    emit();
    persist();
  },
  remove(id: string) {
    todos = todos.filter((item) => item.id !== id);
    emit();
    persist();
  },
  clearCompleted() {
    if (!todos.some((x) => x.done)) return;
    todos = todos.filter((item) => !item.done);
    emit();
    persist();
  },
};

export function useFocusTodos(): FocusTodo[] {
  return useSyncExternalStore(
    subscribe,
    () => todos,
    () => todos,
  );
}
