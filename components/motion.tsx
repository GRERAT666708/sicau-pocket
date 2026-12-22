import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/**
 * 动效基线（轻量统一 · Reanimated 4 UI 线程驱动）
 *
 * 设计原则：
 * - 只做「入场 / 反馈」两类，不做无意义循环动画，不遮挡内容；
 * - 一律尊重系统「减少动态效果」开关（iOS 辅助功能 / 安卓无障碍）；
 * - 时长控制在 140–280ms，延迟按阶梯排，最多叠 8 层，避免长列表拖沓。
 */
export const DUR = {
  fast: 140,
  base: 220,
  slow: 280,
} as const;

export const SPRING = {
  /** 轻：用在指示器、图标这类小元素 */
  light: { damping: 20, stiffness: 260, mass: 0.6 },
  /** 常规：卡片、按钮 */
  normal: { damping: 18, stiffness: 220, mass: 0.8 },
  /** 按压回弹：干脆、不拖泥带水 */
  press: { damping: 22, stiffness: 360, mass: 0.7 },
} as const;

/**
 * 读取并监听系统「减少动态效果」开关。
 * 所有自定义动效组件共享这一个 Hook，确保无障碍体验一致。
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((enabled) => {
        if (alive) setReduced(enabled);
      });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      if (alive) setReduced(enabled);
    });
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}

type RevealProps = {
  children: React.ReactNode;
  /** 第几个出场，用于错峰；超过 8 之后不再叠加延迟 */
  index?: number;
  /** 入场位移方向，默认从下方 12px 浮起 */
  offsetY?: number;
  offsetX?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * 入场动画容器：透明度 + 位移，挂载时播放一次。
 * 只在首帧后播放，避免与导航转场叠在一起显得乱。
 */
export function Reveal({ children, index = 0, offsetY = 12, offsetX = 0, style }: RevealProps) {
  const progress = useSharedValue(0);

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((isReduced) => {
        if (!alive) return;
        if (isReduced) {
          progress.value = 1;
          return;
        }
        const delay = Math.min(index, 8) * 45;
        progress.value = withDelay(delay, withTiming(1, { duration: DUR.base, easing: Easing.out(Easing.cubic) }));
      });
    return () => {
      alive = false;
    };
  }, [index, progress]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * offsetY }, { translateX: (1 - progress.value) * offsetX }],
  }));

  return <Animated.View style={[animated, style]}>{children}</Animated.View>;
}

type PressScaleProps = {
  children: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  /** 按下时的缩放比例，默认 0.965 */
  scaleTo?: number;
  /** 按下时是否触发轻触震动 */
  haptic?: boolean;
  /** 外层容器样式（如 flex: 1） */
  style?: StyleProp<ViewStyle>;
  /** 内部按钮外观样式 */
  contentStyle?: StyleProp<ViewStyle>;
};

/**
 * 通用弹性按压按钮：纯 Reanimated UI 线程驱动，零 setState 开销。
 * 开启系统「减少动态效果」时只保留轻微透明度变化，不做缩放位移。
 */
export function PressScale({
  children,
  onPress,
  disabled,
  scaleTo = 0.965,
  haptic = false,
  style,
  contentStyle,
}: PressScaleProps) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handlePressIn = () => {
    if (disabled) return;
    if (!reduced) scale.value = withSpring(scaleTo, SPRING.press);
    opacity.value = withTiming(0.9, { duration: DUR.fast });
  };

  const handlePressOut = () => {
    if (!reduced) scale.value = withSpring(1, SPRING.normal);
    opacity.value = withTiming(1, { duration: DUR.fast });
  };

  const handlePress = () => {
    if (disabled) return;
    if (haptic) void Haptics.selectionAsync().catch(() => {});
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

/**
 * 平滑进度条：首次挂载从 0 展开，后续 progress 更新时丝滑过渡。
 * 用在「今天」页的「正在上课」进度条等需要柔和反馈的指标上。
 */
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
  const reduced = useReducedMotion();
  const clamped = Math.min(Math.max(progress, 0), 1);
  const ratio = useSharedValue(reduced ? clamped : 0);

  useEffect(() => {
    if (reduced) {
      ratio.value = clamped;
      return;
    }
    ratio.value = withTiming(clamped, { duration: DUR.slow, easing: Easing.out(Easing.cubic) });
  }, [clamped, ratio, reduced]);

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

/**
 * 给导航栈用的统一转场时长（Android 上系统默认偏慢，iOS 偏快，这里对齐到 220ms 左右）。
 * 仅作用于 expo-router 的 Stack options。
 */
export const stackTransition = Platform.select({
  android: { animation: 'slide_from_right' as const, animationDuration: DUR.base },
  default: { animation: 'slide_from_right' as const },
});
