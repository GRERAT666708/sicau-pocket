import * as Haptics from 'expo-haptics';
import {
  HAPTIC_PRESET_OPTIONS,
  mapHapticAction,
  type HapticKind,
  type MappedHapticAction,
} from './hapticPolicy';
import { getState } from './store';
import type { HapticPreset } from './types';

export { HAPTIC_PRESET_OPTIONS, mapHapticAction, type HapticKind, type MappedHapticAction };

const IMPACT_STYLE_MAP = {
  soft: Haptics.ImpactFeedbackStyle.Soft,
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
} as const;

const NOTIFY_TYPE_MAP = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
} as const;

/**
 * 统一触感反馈入口：自动读取设置页「震动反馈」预设，所有异常安静吞掉。
 * `presetOverride` 仅用于设置页切换档位时立即预览试震。
 */
export function triggerHaptic(kind: HapticKind, presetOverride?: HapticPreset): void {
  let preset: HapticPreset | undefined = presetOverride;
  if (!preset) {
    try {
      preset = getState().settings.hapticPreset ?? 'standard';
    } catch {
      preset = 'standard';
    }
  }
  const action = mapHapticAction(kind, preset);
  if (action.type === 'none') return;
  try {
    if (action.type === 'selection') {
      void Haptics.selectionAsync().catch(() => {});
    } else if (action.type === 'impact') {
      void Haptics.impactAsync(IMPACT_STYLE_MAP[action.style]).catch(() => {});
    } else {
      void Haptics.notificationAsync(NOTIFY_TYPE_MAP[action.kind]).catch(() => {});
    }
  } catch {
    // 模拟器 / Web / 无马达设备安全降级
  }
}
