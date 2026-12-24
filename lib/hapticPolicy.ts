import type { HapticPreset } from './types';

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'warning' | 'error';

export type MappedHapticAction =
  | { type: 'none' }
  | { type: 'selection' }
  | { type: 'impact'; style: 'soft' | 'light' | 'medium' | 'heavy' }
  | { type: 'notification'; kind: 'success' | 'warning' | 'error' };

export const HAPTIC_PRESET_OPTIONS: { key: HapticPreset; label: string; hint: string }[] = [
  { key: 'off', label: '关闭', hint: '静默无震动' },
  { key: 'soft', label: '轻柔', hint: '仅轻微点触感，安静克制' },
  { key: 'standard', label: '标准', hint: '贴合 iOS / Android 原生手感' },
  { key: 'crisp', label: '清脆', hint: '回弹更有力，反馈清晰利落' },
];

/** 纯函数：根据用户预设把语义事件映射到具体触感动作（零原生依赖，便于单元测试） */
export function mapHapticAction(
  kind: HapticKind,
  preset: HapticPreset | undefined = 'standard',
): MappedHapticAction {
  const effective: HapticPreset = preset ?? 'standard';
  if (effective === 'off') return { type: 'none' };

  if (effective === 'soft') {
    if (kind === 'selection' || kind === 'light') return { type: 'selection' };
    return { type: 'impact', style: 'light' };
  }

  if (effective === 'crisp') {
    switch (kind) {
      case 'selection':
        return { type: 'impact', style: 'soft' };
      case 'light':
        return { type: 'impact', style: 'medium' };
      case 'medium':
        return { type: 'impact', style: 'heavy' };
      case 'success':
      case 'warning':
      case 'error':
        return { type: 'notification', kind };
    }
  }

  switch (kind) {
    case 'selection':
      return { type: 'selection' };
    case 'light':
      return { type: 'impact', style: 'light' };
    case 'medium':
      return { type: 'impact', style: 'medium' };
    case 'success':
    case 'warning':
    case 'error':
      return { type: 'notification', kind };
  }
}
