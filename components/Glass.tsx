import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { DUR, SPRING, useReducedMotion } from '@/components/motion';
import { radius } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';

/**
 * 半透明玻璃材质：模糊层 + 染色 + 镜面高光 + 亮边。
 *
 * 三层叠出来：模糊层（BlurView）→ 半透明染色层 → 顶部镜面高光 + 1px 亮边。
 * 安卓上 BlurView 是近似的（真实模糊只有 iOS 有），所以染色更实一点保证可读性。
 */
export function GlassSurface({
  children,
  style,
  radiusValue = radius.lg,
  intensity = 28,
  strong = false,
  highlight = true,
  contentStyle,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radiusValue?: number;
  intensity?: number;
  /** 更高不透明度（浮层、按钮用） */
  strong?: boolean;
  highlight?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const tint = strong ? t.glassStrong : t.glassTint;

  return (
    <View
      style={[
        {
          borderRadius: radiusValue,
          overflow: 'hidden',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: t.glassBorder,
          backgroundColor: Platform.OS === 'android' ? tint : 'transparent',
          shadowColor: '#08251A',
          shadowOpacity: t.scheme === 'dark' ? 0.5 : 0.1,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          elevation: 4,
        },
        style,
      ]}
    >
      <BlurView
        intensity={Platform.OS === 'android' ? intensity * 0.55 : intensity}
        tint={t.scheme === 'dark' ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
      />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
      {highlight ? (
        <LinearGradient
          colors={[t.glassHighlight, 'rgba(255,255,255,0)']}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 0.55 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : null}
      <View style={contentStyle}>{children}</View>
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
  contentStyle,
  disabled,
}: {
  children?: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  radiusValue?: number;
  intensity?: number;
  strong?: boolean;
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
        <GlassSurface radiusValue={radiusValue} intensity={intensity} strong={strong}>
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
