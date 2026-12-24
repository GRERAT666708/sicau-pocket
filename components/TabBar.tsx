import { Ionicons } from '@expo/vector-icons';
import { triggerHaptic } from '@/lib/haptics';
import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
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
import { DUR, useMotionProfile } from '@/components/motion';
import type { MotionProfile } from '@/lib/motionProfile';
import { useLayout } from '@/hooks/useLayout';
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
  profile,
}: {
  name: keyof typeof Ionicons.glyphMap;
  label: string;
  focused: boolean;
  primary: string;
  inactive: string;
  pillW: number;
  profile: MotionProfile;
}) {
  const reduced = profile.disabled;
  const focusScale = profile.preset === 'lively' ? 1.15 : profile.preset === 'calm' ? 1.04 : 1.08;
  const iconScale = useSharedValue(focused ? focusScale : 1);
  const labelProgress = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      iconScale.value = focused ? 1.04 : 1;
      labelProgress.value = focused ? 1 : 0;
      return;
    }
    iconScale.value = focused
      ? withSpring(focusScale, profile.springLight)
      : withTiming(1, { duration: Math.max(80, Math.round(DUR.fast * profile.durationScale)), easing: Easing.out(Easing.quad) });
    labelProgress.value = withTiming(focused ? 1 : 0, {
      duration: Math.max(90, Math.round((focused ? DUR.base : DUR.fast) * profile.durationScale)),
      easing: Easing.out(Easing.cubic),
    });
  }, [focusScale, focused, iconScale, labelProgress, profile.durationScale, profile.springLight, reduced]);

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
  const layout = useLayout();
  const profile = useMotionProfile();
  const reduced = profile.disabled;
  const insets = useSafeAreaInsets();

  const [innerWidth, setInnerWidth] = useState(0);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const count = Math.max(state.routes.length, 1);
  const segW = innerWidth > 0 ? innerWidth / count : 0;
  const maxPillW = layout.isFloatingBarCompact ? 96 : 86;
  const pillW = segW > 0 ? Math.min(maxPillW, Math.max(56, Math.floor(segW * 0.94))) : DEFAULT_PILL_W;
  const isDark = t.scheme === 'dark';
  const glassBar = Platform.OS === 'ios' && isLiquidGlassAvailable();
  // 外层高度：paddingVertical(8*2) + TabItemContent(42) + item paddingVertical(4*2) = 66pt → 胶囊圆角 33pt
  // 滑块高度：66 - top(5) - bottom(5) = 56pt → 胶囊圆角 28pt（精确匹配原生 UIGlassEffect 折射边缘）
  const dockRadius = 33;
  const sliderRadius = 28;

  const indicatorX = useSharedValue(0);
  const pillScale = useSharedValue(1);
  const pillStretch = useSharedValue(0);
  const dragGlow = useSharedValue(0);
  const didMeasure = useRef(false);
  const lastSegWRef = useRef(0);
  const pendingTargetRef = useRef<number | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    };
  }, []);

  // 最新值存入 ref，确保 PanResponder 闭包不读到陈旧状态
  const layoutRef = useRef({ segW: 0, pillW: DEFAULT_PILL_W, count, activeIndex: state.index, reduced, profile });
  layoutRef.current = { segW, pillW, count, activeIndex: state.index, reduced, profile };

  const navRef = useRef({ routes: state.routes, emitter, navigateToTab, navigation });
  navRef.current = { routes: state.routes, emitter, navigateToTab, navigation };

  const dragStartRef = useRef({ grantX: 0, startPillX: 0, lastHover: state.index, didDrag: false });

  useEffect(() => {
    if (pendingTargetRef.current !== null) {
      if (state.index === pendingTargetRef.current) {
        pendingTargetRef.current = null;
        if (pendingTimerRef.current) {
          clearTimeout(pendingTimerRef.current);
          pendingTimerRef.current = null;
        }
      } else {
        return;
      }
    }
    if (segW <= 0 || draggingIndex !== null) return;
    const target = state.index * segW + (segW - pillW) / 2;
    const resized = lastSegWRef.current > 0 && Math.abs(lastSegWRef.current - segW) > 1;
    lastSegWRef.current = segW;
    if (!didMeasure.current || reduced || resized) {
      didMeasure.current = true;
      indicatorX.value = target;
      return;
    }
    indicatorX.value = withSpring(target, profile.springLight);
  }, [draggingIndex, indicatorX, pillW, profile.springLight, reduced, segW, state.index]);

  const commitIndex = (targetIdx: number) => {
    const { routes, emitter: em, navigateToTab: navFn, navigation: nav } = navRef.current;
    const route = routes[targetIdx];
    if (!route) return;
    const isSame = targetIdx === layoutRef.current.activeIndex;
    const event = em?.emit?.({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (isSame || event?.defaultPrevented) return;
    triggerHaptic('selection');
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
            triggerHaptic('light');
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
            triggerHaptic('selection');
          }
        },
        onPanResponderRelease: (_evt, gestureState) => {
          const { segW: sw, pillW: pw, count: cnt, reduced: red, profile: prof } = layoutRef.current;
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
          pendingTargetRef.current = targetIdx;
          if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
          pendingTimerRef.current = setTimeout(() => {
            pendingTargetRef.current = null;
            pendingTimerRef.current = null;
          }, 260);
          setDraggingIndex(null);

          if (red) {
            indicatorX.value = snapX;
            pillScale.value = 1;
            pillStretch.value = 0;
            dragGlow.value = 0;
          } else {
            indicatorX.value = withSpring(snapX, prof.springLight);
            pillScale.value = withSpring(1, prof.springNormal);
            pillStretch.value = withSpring(0, prof.springLight);
            dragGlow.value = withTiming(0, { duration: Math.round(180 * prof.durationScale) });
          }

          commitIndex(targetIdx);
        },
        onPanResponderTerminate: () => {
          const { segW: sw, pillW: pw, activeIndex, reduced: red, profile: prof } = layoutRef.current;
          setDraggingIndex(null);
          if (sw <= 0) return;
          const snapX = activeIndex * sw + (sw - pw) / 2;
          if (red) {
            indicatorX.value = snapX;
            pillScale.value = 1;
            pillStretch.value = 0;
            dragGlow.value = 0;
          } else {
            indicatorX.value = withSpring(snapX, prof.springLight);
            pillScale.value = withSpring(1, prof.springLight);
            pillStretch.value = withSpring(0, prof.springLight);
            dragGlow.value = withTiming(0, { duration: Math.round(180 * prof.durationScale) });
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
          borderRadius: sliderRadius,
          shadowColor: isDark ? '#000000' : '#0B3A26',
          shadowOpacity: glassBar ? (isDark ? 0.24 : 0.08) : isDark ? 0.36 : 0.14,
          shadowRadius: glassBar ? 10 : 12,
          shadowOffset: { width: 0, height: 3 },
          elevation: glassBar ? 0 : 6,
        },
        indicatorStyle,
      ]}
    >
      {glassBar ? (
        <GlassView
          glassEffectStyle="clear"
          tintColor={isDark ? 'rgba(110, 209, 174, 0.16)' : 'rgba(38, 122, 96, 0.08)'}
          colorScheme={t.scheme}
          isInteractive
          style={{
            flex: 1,
            borderRadius: sliderRadius,
          }}
        />
      ) : (
        <View
          style={{
            flex: 1,
            borderRadius: sliderRadius,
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
              profile={profile}
            />
          </View>
        );
      })}
    </View>
  );

  const outerWrapStyle = {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    bottom: Math.max(insets.bottom, 10),
    paddingHorizontal: layout.isFloatingBarCompact ? 20 : 14,
    alignItems: 'center' as const,
  };

  const shellStyle = {
    width: '100%' as const,
    maxWidth: layout.tabBarMaxWidth,
    borderRadius: dockRadius,
    shadowColor: '#07200F',
    shadowOpacity: glassBar ? (isDark ? 0.34 : 0.11) : isDark ? 0.48 : 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  };

  return (
    <View pointerEvents="box-none" style={outerWrapStyle}>
    <View pointerEvents="box-none" style={shellStyle}>
      {/* iOS 26 原生 UIGlassContainerEffect：外层 regular 底座与 clear 液态滑块同一光学合成域，不加 overflow/border 遮挡折射边缘 */}
      {glassBar ? (
        <GlassContainer spacing={8} style={StyleSheet.absoluteFill} pointerEvents="none">
          <GlassView
            glassEffectStyle="regular"
            colorScheme={t.scheme}
            isInteractive
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: dockRadius,
              },
            ]}
          />
          {sliderInner}
        </GlassContainer>
      ) : (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: dockRadius,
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

      {/* 交互内容与非 iOS 26 降级滑块层 */}
      <View
        style={{
          flexDirection: 'row',
          paddingVertical: 8,
          paddingHorizontal: 8,
        }}
      >
        {!glassBar ? sliderInner : null}
        {itemsLayer}
      </View>
    </View>
    </View>
  );
}
