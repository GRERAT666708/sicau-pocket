import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DUR, SPRING, useReducedMotion } from '@/components/motion';
import { useTheme } from '@/hooks/useTheme';

// 选中态滑块与每个 tab 的内容框共用同一个宽度，保证滑块永远正好包住内容且居中
const PILL_W = 78;

const ICONS: Record<string, { on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap; label: string }> = {
  index: { on: 'sunny', off: 'sunny-outline', label: '今天' },
  schedule: { on: 'calendar', off: 'calendar-outline', label: '课表' },
  focus: { on: 'timer', off: 'timer-outline', label: '专注' },
  me: { on: 'person', off: 'person-outline', label: '我的' },
};

function TabItemContent({
  name,
  label,
  focused,
  primary,
  inactive,
  reduced,
}: {
  name: keyof typeof Ionicons.glyphMap;
  label: string;
  focused: boolean;
  primary: string;
  inactive: string;
  reduced: boolean;
}) {
  // 图标缩放 + 未选中时居中、选中时轻微左移并带出文字
  const iconScale = useSharedValue(focused ? 1.1 : 1);
  const labelProgress = useSharedValue(focused ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      iconScale.value = focused ? 1.05 : 1;
      labelProgress.value = focused ? 1 : 0;
      return;
    }
    iconScale.value = focused
      ? withSpring(1.1, SPRING.light)
      : withTiming(1, { duration: DUR.fast, easing: Easing.out(Easing.quad) });
    labelProgress.value = withTiming(focused ? 1 : 0, {
      duration: focused ? DUR.base : DUR.fast,
      easing: Easing.out(Easing.cubic),
    });
  }, [focused, iconScale, labelProgress, reduced]);

  // 未选中时图标严格居中在 PILL_W 内；选中时图标和文字组成紧凑整体居中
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
        width: PILL_W,
        height: 40,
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
            left: 39,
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

export function TabBar({ state, descriptors, navigation, emitter, navigateToTab }: any) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [innerWidth, setInnerWidth] = React.useState(0);
  const count = Math.max(state.routes.length, 1);
  const segW = innerWidth / count;
  const indicatorX = useSharedValue(0);
  const didMeasure = React.useRef(false);
  // iOS 26 起系统提供 Liquid Glass 材质；低版本与安卓继续用自绘的半透明玻璃
  const glassBar = Platform.OS === 'ios' && isLiquidGlassAvailable();

  useEffect(() => {
    if (segW <= 0) return;
    const target = state.index * segW + (segW - PILL_W) / 2;
    if (!didMeasure.current || reduced) {
      didMeasure.current = true;
      indicatorX.value = target;
      return;
    }
    indicatorX.value = withSpring(target, SPRING.light);
  }, [indicatorX, reduced, state.index, segW]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    opacity: segW > 0 ? 1 : 0,
  }));

  const barContent = (
    <>
      {glassBar ? null : (
        <LinearGradient
          colors={[t.glassHighlight, 'rgba(255,255,255,0)']}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 0.7 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}
      {/* 滑块：跟着当前 tab 弹簧滑动，比每个 tab 各自染色更连贯 */}
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 8, right: 8 }} pointerEvents="none">
        <Animated.View style={[{ position: 'absolute', top: 6, bottom: 6, width: PILL_W }, indicatorStyle]}>
          <View
            style={{
              flex: 1,
              borderRadius: 999,
              backgroundColor: t.primarySoft,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: t.glassBorder,
            }}
          />
        </Animated.View>
      </View>
      <View style={{ flex: 1, flexDirection: 'row' }} onLayout={(e) => setInnerWidth(e.nativeEvent.layout.width)}>
        {state.routes.map((route: any, index: number) => {
          const focused = state.index === index;
          const meta = ICONS[route.name] ?? { on: 'ellipse', off: 'ellipse-outline', label: route.name };
          const onPress = () => {
            const event = emitter?.emit?.({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (focused || event?.defaultPrevented) return;
            void Haptics.selectionAsync().catch(() => {});
            if (typeof navigateToTab === 'function') navigateToTab(route.key);
            else navigation?.navigate(route.name);
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 }}
            >
              <TabItemContent
                name={focused ? meta.on : meta.off}
                label={meta.label}
                focused={focused}
                primary={t.primary}
                inactive={t.scheme === 'dark' ? t.textSecondary : t.textTertiary}
                reduced={reduced}
              />
            </Pressable>
          );
        })}
      </View>
    </>
  );

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 14,
        right: 14,
        bottom: Math.max(insets.bottom, 10),
      }}
    >
      {glassBar ? (
        <GlassView
          glassEffectStyle="regular"
          colorScheme={t.scheme}
          style={{
            flexDirection: 'row',
            borderRadius: 30,
            paddingVertical: 8,
            paddingHorizontal: 8,
            overflow: 'hidden',
            shadowColor: '#07200F',
            shadowOpacity: t.scheme === 'dark' ? 0.45 : 0.16,
            shadowRadius: 22,
            shadowOffset: { width: 0, height: 10 },
          }}
        >
          {barContent}
        </GlassView>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            borderRadius: 30,
            paddingVertical: 8,
            paddingHorizontal: 8,
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: t.glassBorder,
            backgroundColor: t.glassStrong,
            shadowColor: '#07200F',
            shadowOpacity: t.scheme === 'dark' ? 0.45 : 0.16,
            shadowRadius: 22,
            shadowOffset: { width: 0, height: 10 },
            elevation: 12,
          }}
        >
          {barContent}
        </View>
      )}
    </View>
  );
}
