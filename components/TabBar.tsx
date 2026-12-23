import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DUR, SPRING, useReducedMotion } from '@/components/motion';
import { useTheme } from '@/hooks/useTheme';

const DEFAULT_PILL_W = 78;

const ICONS: Record<string, { on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap; label: string }> = {
  index: { on: 'sunny', off: 'sunny-outline', label: '今天' },
  schedule: { on: 'calendar', off: 'calendar-outline', label: '课表' },
  focus: { on: 'timer', off: 'timer-outline', label: '专注' },
  me: { on: 'person', off: 'person-outline', label: '我的' },
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

function rubberBand(value: number, min: number, max: number, factor = 0.2): number {
  if (value < min) return min + (value - min) * factor;
  if (value > max) return max + (value - max) * factor;
  return value;
}

function TabItemContent({
  name,
  label,
  focused,
  primary,
  inactive,
  pillW,
  reduced,
}: {
  name: keyof typeof Ionicons.glyphMap;
  label: string;
  focused: boolean;
  primary: string;
  inactive: string;
  pillW: number;
  reduced: boolean;
}) {
  const iconScale = useSharedValue(focused ? 1.08 : 1);
  const labelProgress = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      iconScale.value = focused ? 1.04 : 1;
      labelProgress.value = focused ? 1 : 0;
      return;
    }
    iconScale.value = focused
      ? withSpring(1.08, SPRING.light)
      : withTiming(1, { duration: DUR.fast, easing: Easing.out(Easing.quad) });
    labelProgress.value = withTiming(focused ? 1 : 0, {
      duration: focused ? DUR.base : DUR.fast,
      easing: Easing.out(Easing.cubic),
    });
  }, [focused, iconScale, labelProgress, reduced]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -14 * labelProgress.value }, { scale: iconScale.value }],
  }));

  const labelStyle = useAnimatedStyle(() => ({
    opacity: labelProgress.value,
    transform: [{ translateX: 6 * (1 - labelProgress.value) }],
  }));

  return (
    <View
      style={{
        width: pillW,
        height: 42,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Animated.View style={iconStyle}>
        <Ionicons name={name} size={19} color={focused ? primary : inactive} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            left: Math.round(pillW * 0.5),
            right: 4,
            alignItems: 'flex-start',
            justifyContent: 'center',
          },
          labelStyle,
        ]}
      >
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={{
            fontSize: 12,
            fontWeight: '700',
            color: primary,
          }}
        >
          {label}
        </Text>
      </Animated.View>
    </View>
  );
}

/**
 * 底部浮动液态玻璃导航栏（支持自由按住拖动滑块 + 轻点直达 + 跨 tab 触觉吸附）。
 *
 * - iOS 26 起使用原生 GlassView（外层 regular、滑块 clear 折射胶囊）并叠加镜面高光；
 * - 低版本 iOS 与 Android 使用高通透渐变玻璃胶囊降级，保持同一套手势与弹性物理。
 */
export function TabBar({ state, navigation, emitter, navigateToTab }: any) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();

  const [innerWidth, setInnerWidth] = useState(0);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const count = Math.max(state.routes.length, 1);
  const segW = innerWidth > 0 ? innerWidth / count : 0;
  const pillW = segW > 0 ? Math.min(86, Math.max(70, Math.floor(segW * 0.94))) : DEFAULT_PILL_W;
  const isDark = t.scheme === 'dark';
  const glassBar = Platform.OS === 'ios' && isLiquidGlassAvailable();

  const indicatorX = useSharedValue(0);
  const pillScale = useSharedValue(1);
  const pillStretch = useSharedValue(0);
  const dragGlow = useSharedValue(0);
  const didMeasure = useRef(false);

  // 最新值存入 ref，确保 PanResponder 闭包不读到陈旧状态
  const layoutRef = useRef({ segW: 0, pillW: DEFAULT_PILL_W, count, activeIndex: state.index, reduced });
  layoutRef.current = { segW, pillW, count, activeIndex: state.index, reduced };

  const navRef = useRef({ routes: state.routes, emitter, navigateToTab, navigation });
  navRef.current = { routes: state.routes, emitter, navigateToTab, navigation };

  const dragStartRef = useRef({ grantX: 0, startPillX: 0, lastHover: state.index, didDrag: false });

  useEffect(() => {
    if (segW <= 0 || draggingIndex !== null) return;
    const target = state.index * segW + (segW - pillW) / 2;
    if (!didMeasure.current || reduced) {
      didMeasure.current = true;
      indicatorX.value = target;
      return;
    }
    indicatorX.value = withSpring(target, { damping: 18, stiffness: 260, mass: 0.72 });
  }, [draggingIndex, indicatorX, pillW, reduced, segW, state.index]);

  const commitIndex = (targetIdx: number) => {
    const { routes, emitter: em, navigateToTab: navFn, navigation: nav } = navRef.current;
    const route = routes[targetIdx];
    if (!route) return;
    const isSame = targetIdx === layoutRef.current.activeIndex;
    const event = em?.emit?.({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (isSame || event?.defaultPrevented) return;
    void Haptics.selectionAsync().catch(() => {});
    if (typeof navFn === 'function') navFn(route.key);
    else nav?.navigate(route.name);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const { segW: sw, pillW: pw, count: cnt, activeIndex, reduced: red } = layoutRef.current;
          if (sw <= 0) return;
          const locX = evt.nativeEvent.locationX;
          const pressedIdx = clamp(Math.floor(locX / sw), 0, cnt - 1);
          const startX = indicatorX.value;

          dragStartRef.current = {
            grantX: locX,
            startPillX: startX,
            lastHover: activeIndex,
            didDrag: false,
          };

          if (!red) {
            pillScale.value = withSpring(1.06, { damping: 16, stiffness: 320, mass: 0.55 });
            dragGlow.value = withTiming(1, { duration: 120 });
          }

          // 按住的不是当前滑块时，轻微向按住位置准备，若直接抬手则视为轻点
          if (pressedIdx !== activeIndex) {
            dragStartRef.current.lastHover = pressedIdx;
          }
        },
        onPanResponderMove: (_evt, gestureState) => {
          const { segW: sw, pillW: pw, count: cnt, reduced: red } = layoutRef.current;
          if (sw <= 0) return;

          if (!dragStartRef.current.didDrag && Math.abs(gestureState.dx) > 6) {
            dragStartRef.current.didDrag = true;
            setDraggingIndex(dragStartRef.current.lastHover);
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            if (!red) {
              pillScale.value = withSpring(1.13, { damping: 15, stiffness: 280, mass: 0.6 });
            }
          }

          if (!dragStartRef.current.didDrag) return;

          const minX = (sw - pw) / 2;
          const maxX = (cnt - 1) * sw + (sw - pw) / 2;
          // 滑块中心跟随手指当前位置（比相对位移更跟手）
          const targetRaw = dragStartRef.current.grantX + gestureState.dx - pw / 2;
          indicatorX.value = red ? clamp(targetRaw, minX, maxX) : rubberBand(targetRaw, minX, maxX, 0.22);

          if (!red) {
            const stretch = clamp(Math.abs(gestureState.vx) * 0.045, 0, 0.09);
            pillStretch.value = withTiming(stretch, { duration: 70 });
          }

          const center = clamp(dragStartRef.current.grantX + gestureState.dx, 0, sw * cnt - 1);
          const hoverIdx = clamp(Math.floor(center / sw), 0, cnt - 1);
          if (hoverIdx !== dragStartRef.current.lastHover) {
            dragStartRef.current.lastHover = hoverIdx;
            setDraggingIndex(hoverIdx);
            void Haptics.selectionAsync().catch(() => {});
          }
        },
        onPanResponderRelease: (_evt, gestureState) => {
          const { segW: sw, pillW: pw, count: cnt, reduced: red } = layoutRef.current;
          if (sw <= 0) return;

          let targetIdx: number;
          if (!dragStartRef.current.didDrag) {
            targetIdx = clamp(Math.floor(dragStartRef.current.grantX / sw), 0, cnt - 1);
          } else {
            const projectedCenter =
              dragStartRef.current.grantX + gestureState.dx + clamp(gestureState.vx * 36, -sw * 0.45, sw * 0.45);
            targetIdx = clamp(Math.floor(projectedCenter / sw), 0, cnt - 1);
          }

          const snapX = targetIdx * sw + (sw - pw) / 2;
          setDraggingIndex(null);

          if (red) {
            indicatorX.value = snapX;
            pillScale.value = 1;
            pillStretch.value = 0;
            dragGlow.value = 0;
          } else {
            indicatorX.value = withSpring(snapX, { damping: 18, stiffness: 280, mass: 0.72 });
            pillScale.value = withSpring(1, { damping: 16, stiffness: 260, mass: 0.7 });
            pillStretch.value = withSpring(0, { damping: 18, stiffness: 280 });
            dragGlow.value = withTiming(0, { duration: 180 });
          }

          commitIndex(targetIdx);
        },
        onPanResponderTerminate: () => {
          const { segW: sw, pillW: pw, activeIndex, reduced: red } = layoutRef.current;
          setDraggingIndex(null);
          if (sw <= 0) return;
          const snapX = activeIndex * sw + (sw - pw) / 2;
          if (red) {
            indicatorX.value = snapX;
            pillScale.value = 1;
            pillStretch.value = 0;
            dragGlow.value = 0;
          } else {
            indicatorX.value = withSpring(snapX, SPRING.light);
            pillScale.value = withSpring(1, SPRING.light);
            pillStretch.value = withSpring(0, SPRING.light);
            dragGlow.value = withTiming(0, { duration: 180 });
          }
        },
      }),
    [dragGlow, indicatorX, pillScale, pillStretch],
  );

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: indicatorX.value },
      { scaleX: pillScale.value + pillStretch.value },
      { scaleY: pillScale.value - pillStretch.value * 0.28 },
    ],
    opacity: segW > 0 ? 1 : 0,
  }));

  const highlightStyle = useAnimatedStyle(() => ({
    opacity: 0.5 + 0.5 * dragGlow.value,
  }));

  const visualFocusedIndex = draggingIndex ?? state.index;

  const sliderInner = (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          top: 5,
          bottom: 5,
          left: 8,
          width: pillW,
          borderRadius: 999,
          shadowColor: isDark ? '#000000' : '#0B3A26',
          shadowOpacity: isDark ? 0.36 : 0.14,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        },
        indicatorStyle,
      ]}
    >
      {glassBar ? (
        <GlassView
          glassEffectStyle="clear"
          tintColor={isDark ? 'rgba(110, 209, 174, 0.24)' : 'rgba(38, 122, 96, 0.13)'}
          colorScheme={t.scheme}
          isInteractive
          style={{
            flex: 1,
            borderRadius: 999,
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: isDark ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.94)',
          }}
        >
          <Animated.View style={[StyleSheet.absoluteFill, highlightStyle]}>
            <LinearGradient
              colors={
                isDark
                  ? ['rgba(255,255,255,0.2)', 'rgba(255,255,255,0.02)', 'rgba(110,209,174,0.08)']
                  : ['rgba(255,255,255,0.78)', 'rgba(255,255,255,0.12)', 'rgba(38,122,96,0.06)']
              }
              start={{ x: 0.2, y: 0 }}
              end={{ x: 0.8, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </GlassView>
      ) : (
        <View
          style={{
            flex: 1,
            borderRadius: 999,
            overflow: 'hidden',
            backgroundColor: isDark ? 'rgba(110, 209, 174, 0.22)' : 'rgba(226, 240, 235, 0.88)',
            borderWidth: 1,
            borderColor: isDark ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.92)',
          }}
        >
          <Animated.View style={[StyleSheet.absoluteFill, highlightStyle]}>
            <LinearGradient
              colors={
                isDark
                  ? ['rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']
                  : ['rgba(255,255,255,0.85)', 'rgba(255,255,255,0.05)']
              }
              start={{ x: 0.2, y: 0 }}
              end={{ x: 0.8, y: 0.9 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
      )}
    </Animated.View>
  );

  const itemsLayer = (
    <View
      style={{ flex: 1, flexDirection: 'row', zIndex: 2 }}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 0 && Math.abs(w - innerWidth) > 1) setInnerWidth(w);
      }}
      {...panResponder.panHandlers}
    >
      {state.routes.map((route: any, index: number) => {
        const focused = visualFocusedIndex === index;
        const meta = ICONS[route.name] ?? { on: 'ellipse', off: 'ellipse-outline', label: route.name };
        return (
          <View
            key={route.key}
            pointerEvents="none"
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 }}
          >
            <TabItemContent
              name={focused ? meta.on : meta.off}
              label={meta.label}
              focused={focused}
              primary={t.primary}
              inactive={isDark ? t.textSecondary : t.textTertiary}
              pillW={pillW}
              reduced={reduced}
            />
          </View>
        );
      })}
    </View>
  );

  const shellStyle = {
    position: 'absolute' as const,
    left: 14,
    right: 14,
    bottom: Math.max(insets.bottom, 10),
    borderRadius: 31,
    shadowColor: '#07200F',
    shadowOpacity: isDark ? 0.48 : 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  };

  return (
    <View pointerEvents="box-none" style={shellStyle}>
      {/* 外层玻璃背景（独立圆角裁剪，保证拖拽放大时滑块可轻微溢出产生液态水滴感） */}
      {glassBar ? (
        <GlassView
          glassEffectStyle="regular"
          colorScheme={t.scheme}
          isInteractive
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: 31,
              overflow: 'hidden',
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.85)',
            },
          ]}
        />
      ) : (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: 31,
              overflow: 'hidden',
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: t.glassBorder,
              backgroundColor: t.glassStrong,
            },
          ]}
        >
          <LinearGradient
            colors={[t.glassHighlight, 'rgba(255,255,255,0)']}
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.9, y: 0.7 }}
            style={StyleSheet.absoluteFill}
          />
        </View>
      )}

      {/* 交互内容与可溢出滑块层 */}
      <View
        style={{
          flexDirection: 'row',
          paddingVertical: 8,
          paddingHorizontal: 8,
        }}
      >
        {sliderInner}
        {itemsLayer}
      </View>
    </View>
  );
}
