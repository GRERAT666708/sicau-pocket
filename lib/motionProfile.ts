import type { MotionPreset } from './types';

export type MotionProfile = {
  preset: MotionPreset;
  /** 系统「减少动态效果」或用户选择关闭 */
  disabled: boolean;
  /** 时长倍率（0 表示瞬切） */
  durationScale: number;
  /** 位移倍率（0 表示无位移） */
  offsetScale: number;
  /** 弹窗弹出起始缩放比例（越小弹跳感越强） */
  modalStartScale: number;
  springLight: { damping: number; stiffness: number; mass: number };
  springNormal: { damping: number; stiffness: number; mass: number };
  springPress: { damping: number; stiffness: number; mass: number };
};

export const MOTION_PRESET_OPTIONS: { key: MotionPreset; label: string; hint: string }[] = [
  { key: 'lively', label: '灵动', hint: 'Q 弹过冲明显，切换轻快有层次' },
  { key: 'standard', label: '标准', hint: '均衡顺滑，默认推荐' },
  { key: 'calm', label: '克制', hint: '稳重收敛，几乎无回弹' },
  { key: 'off', label: '关闭', hint: '页面与弹窗瞬切，零动画开销' },
];

export function computeMotionProfile(
  preset: MotionPreset | undefined,
  systemReduced: boolean,
): MotionProfile {
  const effective: MotionPreset = preset ?? 'standard';
  if (systemReduced || effective === 'off') {
    return {
      preset: effective,
      disabled: true,
      durationScale: 0,
      offsetScale: 0,
      modalStartScale: 1,
      springLight: { damping: 32, stiffness: 520, mass: 0.5 },
      springNormal: { damping: 32, stiffness: 520, mass: 0.5 },
      springPress: { damping: 32, stiffness: 520, mass: 0.5 },
    };
  }
  if (effective === 'lively') {
    return {
      preset: effective,
      disabled: false,
      durationScale: 1.12,
      offsetScale: 1.65,
      modalStartScale: 0.86,
      springLight: { damping: 11, stiffness: 260, mass: 0.62 },
      springNormal: { damping: 11, stiffness: 250, mass: 0.62 },
      springPress: { damping: 12, stiffness: 360, mass: 0.58 },
    };
  }
  if (effective === 'calm') {
    return {
      preset: effective,
      disabled: false,
      durationScale: 0.7,
      offsetScale: 0.4,
      modalStartScale: 0.98,
      springLight: { damping: 28, stiffness: 310, mass: 0.66 },
      springNormal: { damping: 28, stiffness: 310, mass: 0.72 },
      springPress: { damping: 30, stiffness: 400, mass: 0.7 },
    };
  }
  return {
    preset: 'standard',
    disabled: false,
    durationScale: 1,
    offsetScale: 1,
    modalStartScale: 0.94,
    springLight: { damping: 18, stiffness: 265, mass: 0.68 },
    springNormal: { damping: 18, stiffness: 265, mass: 0.78 },
    springPress: { damping: 20, stiffness: 360, mass: 0.68 },
  };
}
