import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { DUR, SPRING, useReducedMotion } from '@/components/motion';
import { radius } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';

function withAlpha(color: string, alpha: number): string {
  const trimmed = color.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (hex) {
    const n = parseInt(hex[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  return color;
}

/**
 * 轻量化毛玻璃材质：外层负责阴影（不裁切），内层负责高通透染色 + 镜面高光 + 亮边。
 *
 * 已彻底移除普通卡片内的 expo-blur 实时模糊，消除离屏重模糊掉帧并减少原生模块依赖；
 * 底部导航栏 TabBar 保留原生 iOS 26 液态玻璃折射。
 */
export function GlassSurface({
  children,
  style,
  radiusValue = radius.lg,
  strong = false,
  highlight = true,
  toneColor,
  borderColor,
  contentStyle,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radiusValue?: number;
  /** 兼容旧调用方（已不再触发实时模糊） */
  intensity?: number;
  /** 更高不透明度（浮层、按钮用） */
  strong?: boolean;
  highlight?: boolean;
  /** 语义底色（dangerSoft / accentSoft / primarySoft 等），以高通透染色叠加 */
  toneColor?: string;
  /** 覆盖默认玻璃边框色 */
  borderColor?: string;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const isDark = t.scheme === 'dark';
  const defaultTint = strong
    ? isDark
      ? 'rgba(22, 34, 30, 0.96)'
      : 'rgba(255, 255, 255, 0.96)'
    : isDark
      ? 'rgba(24, 38, 33, 0.9)'
      : 'rgba(255, 255, 255, 0.88)';
  const tint = toneColor ? withAlpha(toneColor, isDark ? 0.92 : 0.96) : defaultTint;
  const effectiveBorder = borderColor ?? t.glassBorder;
  const outerShadowBg = toneColor
    ? withAlpha(toneColor, isDark ? 0.9 : 0.96)
    : isDark
      ? 'rgba(22, 34, 30, 0.92)'
      : 'rgba(255, 255, 255, 0.92)';

  return (
    <View
      style={[
        {
          borderRadius: radiusValue,
          backgroundColor: outerShadowBg,
          shadowColor: '#08251A',
          shadowOpacity: isDark ? 0.42 : 0.08,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 5 },
          elevation: 3,
        },
        style,
      ]}
    >
      <View
        style={{
          borderRadius: radiusValue,
          overflow: 'hidden',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: effectiveBorder,
        }}
      >
        <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
        {highlight ? (
          <LinearGradient
            colors={[
              toneColor
                ? isDark
                  ? 'rgba(255,255,255,0.08)'
                  : 'rgba(255,255,255,0.34)'
                : isDark
                  ? 'rgba(255,255,255,0.09)'
                  : 'rgba(255,255,255,0.52)',
              'rgba(255,255,255,0)',
            ]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 0.55 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  );
}

/**
 * 可点的玻璃卡片：纯 Reanimated 4 UI 线程驱动。
 *
 * 按下时轻微缩放（弹性回弹）+ 顶部高光柔亮一层；
 * 零 setState、零 SVG 渐变重建，快速连点依然保持 60/120Hz 丝滑。
 */
export function GlassPressable({
  children,
  onPress,
  style,
  radiusValue = radius.lg,
  intensity = 28,
  strong = false,
  toneColor,
  borderColor,
  contentStyle,
  disabled,
}: {
  children?: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  radiusValue?: number;
  intensity?: number;
  strong?: boolean;
  toneColor?: string;
  borderColor?: string;
  contentStyle?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const dark = t.scheme === 'dark';

  const scale = useSharedValue(1);
  const glow = useSharedValue(0);

  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glow.value,
  }));

  const pressIn = () => {
    if (disabled) return;
    if (!reduced) scale.value = withSpring(0.968, SPRING.press);
    glow.value = withTiming(1, { duration: 110 });
  };

  const pressOut = () => {
    if (!reduced) scale.value = withSpring(1, SPRING.normal);
    glow.value = withTiming(0, { duration: DUR.base });
  };

  return (
    <Animated.View style={[scaleStyle, style]}>
      <Pressable onPress={onPress} onPressIn={pressIn} onPressOut={pressOut} disabled={disabled}>
        <GlassSurface radiusValue={radiusValue} intensity={intensity} strong={strong} toneColor={toneColor} borderColor={borderColor}>
          <View style={contentStyle}>{children}</View>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, glowStyle]}>
            <LinearGradient
              colors={
                dark
                  ? ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.03)', 'rgba(255,255,255,0)']
                  : ['rgba(255,255,255,0.34)', 'rgba(255,255,255,0.05)', 'rgba(255,255,255,0)']
              }
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </GlassSurface>
      </Pressable>
    </Animated.View>
  );
}
