import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { triggerHaptic } from '@/lib/haptics';
import { computeMotionProfile, type MotionProfile } from '@/lib/motionProfile';
import { useMotionPreset } from '@/lib/store';
import type { MotionPreset } from '@/lib/types';

/**
 * 动效基线（轻量统一 · Reanimated 4 UI 线程驱动）
 *
 * - 全局单例同步缓存系统「减少动态效果」状态，消除首帧等 Promise 时的微闪；
 * - 统一读取 settings.motionPreset（灵动 / 标准 / 克制 / 关闭），与系统开关协同；
 * - 所有按压反馈经由 lib/haptics.ts，遵循用户「震动反馈」预设。
 */
export const DUR = {
  fast: 140,
  base: 220,
  slow: 280,
} as const;

export const SPRING = {
  light: { damping: 20, stiffness: 260, mass: 0.6 },
  normal: { damping: 18, stiffness: 220, mass: 0.8 },
  press: { damping: 22, stiffness: 360, mass: 0.7 },
} as const;

/* ---------------- 单例同步缓存系统「减少动态效果」 ---------------- */

let cachedReducedMotion = false;
let reducedMotionInitialized = false;
const reducedListeners = new Set<(val: boolean) => void>();

function ensureReducedMotionListener() {
  if (reducedMotionInitialized) return;
  reducedMotionInitialized = true;
  void AccessibilityInfo.isReduceMotionEnabled()
    .catch(() => false)
    .then((enabled) => {
      cachedReducedMotion = Boolean(enabled);
      reducedListeners.forEach((fn) => fn(cachedReducedMotion));
    });
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
    cachedReducedMotion = Boolean(enabled);
    reducedListeners.forEach((fn) => fn(cachedReducedMotion));
  });
}

export function useSystemReducedMotion(): boolean {
  ensureReducedMotionListener();
  const [reduced, setReduced] = useState(cachedReducedMotion);
  useEffect(() => {
    setReduced(cachedReducedMotion);
    reducedListeners.add(setReduced);
    return () => {
      reducedListeners.delete(setReduced);
    };
  }, []);
  return reduced;
}

/** 综合用户「动效风格」预设与系统「减少动态效果」开关的生效配置（轻量订阅，不牵连无关更新） */
export function useMotionProfile(): MotionProfile {
  const preset = useMotionPreset();
  const systemReduced = useSystemReducedMotion();
  return useMemo(() => computeMotionProfile(preset, systemReduced), [preset, systemReduced]);
}

/** 兼容现有调用方：用户选择关闭动效或系统开启减少动态效果时均为 true */
export function useReducedMotion(): boolean {
  return useMotionProfile().disabled;
}

/* ---------------- 入场动画 Reveal（零首帧等待闪烁） ---------------- */

type RevealProps = {
  children: React.ReactNode;
  index?: number;
  offsetY?: number;
  offsetX?: number;
  style?: StyleProp<ViewStyle>;
};

export function Reveal({ children, index = 0, offsetY = 12, offsetX = 0, style }: RevealProps) {
  const profile = useMotionProfile();
  const progress = useSharedValue(profile.disabled ? 1 : 0);

  useEffect(() => {
    if (profile.disabled) {
      progress.value = 1;
      return;
    }
    const delay = Math.min(index, 8) * Math.round(42 * profile.durationScale);
    const dur = Math.max(120, Math.round(DUR.base * profile.durationScale));
    progress.value = withDelay(delay, withTiming(1, { duration: dur, easing: Easing.out(Easing.cubic) }));
  }, [index, profile.disabled, profile.durationScale, progress]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: (1 - progress.value) * offsetY * profile.offsetScale },
      { translateX: (1 - progress.value) * offsetX * profile.offsetScale },
    ],
  }));

  return <Animated.View style={[animated, style]}>{children}</Animated.View>;
}

/* ---------------- 弹性按压 PressScale ---------------- */

type PressScaleProps = {
  children: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  scaleTo?: number;
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
};

export function PressScale({
  children,
  onPress,
  disabled,
  scaleTo = 0.965,
  haptic = false,
  style,
  contentStyle,
}: PressScaleProps) {
  const profile = useMotionProfile();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handlePressIn = () => {
    if (disabled) return;
    if (!profile.disabled) scale.value = withSpring(scaleTo, profile.springPress);
    opacity.value = withTiming(0.88, { duration: Math.max(80, Math.round(DUR.fast * (profile.disabled ? 0.6 : profile.durationScale))) });
  };

  const handlePressOut = () => {
    if (!profile.disabled) scale.value = withSpring(1, profile.springNormal);
    opacity.value = withTiming(1, { duration: Math.max(80, Math.round(DUR.fast * (profile.disabled ? 0.6 : profile.durationScale))) });
  };

  const handlePress = () => {
    if (disabled) return;
    if (haptic) triggerHaptic('selection');
    onPress?.();
  };

  return (
    <Animated.View style={[animatedStyle, style]}>
      <Pressable
        disabled={disabled}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={contentStyle}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/* ---------------- 平滑进度条 AnimatedProgressBar ---------------- */

export function AnimatedProgressBar({
  progress,
  height = 6,
  trackColor,
  fillColor,
  radiusValue,
  style,
}: {
  progress: number;
  height?: number;
  trackColor: string;
  fillColor: string;
  radiusValue?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const profile = useMotionProfile();
  const clamped = Math.min(Math.max(progress, 0), 1);
  const ratio = useSharedValue(profile.disabled ? clamped : 0);

  useEffect(() => {
    if (profile.disabled) {
      ratio.value = clamped;
      return;
    }
    const dur = Math.max(120, Math.round(DUR.slow * profile.durationScale));
    ratio.value = withTiming(clamped, { duration: dur, easing: Easing.out(Easing.cubic) });
  }, [clamped, profile.disabled, profile.durationScale, ratio]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.round(ratio.value * 1000) / 10}%`,
  }));

  const r = radiusValue ?? height / 2;

  return (
    <View style={[{ height, borderRadius: r, backgroundColor: trackColor, overflow: 'hidden' }, style]}>
      <Animated.View style={[{ height, borderRadius: r, backgroundColor: fillColor }, fillStyle]} />
    </View>
  );
}

/* ---------------- 退场内容冻结 Hook useFrozenValue ---------------- */

/**
 * 弹窗开始关闭后（active=false / value=null），AnimatedModalSheet 会继续保留子内容渲染 ~150ms 完成退场动画。
 * 使用本 Hook 冻结最后一次有效数据，避免关窗瞬间出现内容清空、高度塌陷或条件分支反转闪烁。
 */
export function useFrozenValue<T>(value: T, active: boolean): T {
  const ref = useRef<T>(value);
  if (active && value !== null && value !== undefined) {
    ref.current = value;
  }
  return active ? value : ref.current;
}

/* ---------------- 统一弹性弹窗容器 AnimatedModalSheet ---------------- */

/**
 * 注意：退场动画期间子组件会保持挂载 ~150ms。
 * 若内容依赖会被置空的状态（如 selectedItem / encoded），请配合 useFrozenValue() 冻结最后有效值。
 */

export function AnimatedModalSheet({
  visible,
  onClose,
  placement = 'center',
  backdropColor = 'rgba(8, 18, 14, 0.52)',
  maxWidth = 460,
  keyboardAvoiding = false,
  backdropStyle,
  cardStyle,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  placement?: 'center' | 'bottom';
  backdropColor?: string;
  maxWidth?: number;
  keyboardAvoiding?: boolean;
  backdropStyle?: StyleProp<ViewStyle>;
  cardStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const profile = useMotionProfile();
  const [rendered, setRendered] = useState(visible);
  const anim = useSharedValue(visible ? 1 : 0);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasVisibleRef = useRef(visible);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  useEffect(() => {
    const prevVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (prevVisible === visible) return;

    if (exitTimer.current) {
      clearTimeout(exitTimer.current);
      exitTimer.current = null;
    }
    const p = profileRef.current;
    if (visible) {
      setRendered(true);
      if (p.disabled) {
        anim.value = 1;
      } else {
        anim.value = 0;
        anim.value = withSpring(1, p.springNormal);
      }
    } else {
      if (p.disabled) {
        anim.value = 0;
        setRendered(false);
      } else {
        const outDur = Math.max(110, Math.round(150 * p.durationScale));
        anim.value = withTiming(0, { duration: outDur, easing: Easing.in(Easing.cubic) });
        exitTimer.current = setTimeout(() => {
          setRendered(false);
          exitTimer.current = null;
        }, outDur + 20);
      }
    }
  }, [anim, visible]);

  useEffect(() => {
    return () => {
      if (exitTimer.current) {
        clearTimeout(exitTimer.current);
        exitTimer.current = null;
      }
    };
  }, []);

  const bgStyle = useAnimatedStyle(() => ({
    opacity: anim.value,
  }));

  const contentStyle = useAnimatedStyle(() => {
    const startY = placement === 'bottom' ? 28 : 18;
    const startScale = profile.modalStartScale;
    return {
      opacity: profile.disabled ? anim.value : Math.min(1, anim.value * 1.4),
      transform: [
        { translateY: (1 - anim.value) * startY * profile.offsetScale },
        { scale: profile.disabled ? 1 : startScale + (1 - startScale) * anim.value },
      ],
    };
  });

  if (!rendered) return null;

  const inner = (
    <View
      style={[
        {
          flex: 1,
          justifyContent: placement === 'bottom' ? 'flex-end' : 'center',
          alignItems: placement === 'bottom' ? 'stretch' : 'center',
        },
        backdropStyle,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor }, bgStyle]}
      />
      <Pressable onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View
        style={[
          placement === 'center'
            ? { width: '100%', maxWidth }
            : { width: '100%', maxWidth: maxWidth < 900 ? maxWidth : undefined, alignSelf: 'center' },
          cardStyle,
          contentStyle,
        ]}
      >
        <Pressable onPress={(e) => e.stopPropagation()} style={{ flexShrink: 1, maxHeight: '100%' }}>
          {children}
        </Pressable>
      </Animated.View>
    </View>
  );

  return (
    <Modal visible={rendered} transparent animationType="none" onRequestClose={onClose}>
      {keyboardAvoiding ? (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          {inner}
        </KeyboardAvoidingView>
      ) : (
        inner
      )}
    </Modal>
  );
}

/* ---------------- 轻量数字/标题切换过渡 SwapText ---------------- */

export function SwapText({
  watchKey,
  direction = 1,
  style,
  children,
}: {
  watchKey: string | number;
  /** +1 从右/下微滑进入，-1 从左/上微滑进入 */
  direction?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const profile = useMotionProfile();
  const prevKey = useRef(watchKey);
  const anim = useSharedValue(1);

  useEffect(() => {
    if (prevKey.current === watchKey) return;
    prevKey.current = watchKey;
    if (profile.disabled) {
      anim.value = 1;
      return;
    }
    anim.value = 0;
    if (profile.preset === 'lively') {
      anim.value = withSpring(1, profile.springLight);
    } else {
      anim.value = withTiming(1, {
        duration: Math.max(110, Math.round(170 * profile.durationScale)),
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [anim, profile.disabled, profile.durationScale, profile.preset, profile.springLight, watchKey]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, 0.2 + 0.8 * anim.value),
    transform: [
      { translateX: (1 - anim.value) * (direction >= 0 ? 10 : -10) * profile.offsetScale },
    ],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}

/** 根据动效预设生成导航栈转场配置（iOS 回归原生视差弹簧曲线） */
export function stackTransitionFor(preset: MotionPreset | undefined, systemReduced: boolean) {
  if (systemReduced || preset === 'off') {
    return { animation: 'none' as const };
  }
  if (Platform.OS === 'android') {
    const dur = preset === 'calm' ? 160 : preset === 'lively' ? 240 : DUR.base;
    return { animation: 'slide_from_right' as const, animationDuration: dur };
  }
  return { animation: 'default' as const };
}

export const stackTransition = Platform.select({
  android: { animation: 'slide_from_right' as const, animationDuration: DUR.base },
  default: { animation: 'default' as const },
});
