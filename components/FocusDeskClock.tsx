import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StatusBar, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { PressScale, useReducedMotion } from '@/components/motion';
import { useTheme } from '@/hooks/useTheme';
import { fmtClock } from '@/lib/date';
import { timerActions, type TimerPhase } from '@/lib/timer';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

type KeepAwakeModule = {
  activateKeepAwakeAsync?: (tag?: string) => Promise<void>;
  deactivateKeepAwake?: (tag?: string) => void | Promise<void>;
};

function getKeepAwake(): KeepAwakeModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('expo-keep-awake') as KeepAwakeModule;
  } catch {
    return null;
  }
}

/**
 * 极简呼吸全屏桌面时钟（iPad Air M4 支架 / iPhone 床头 StandBy 风格）。
 * - 默认随主题自适应，也可一键切「夜间护眼深黑」（OLED 友好、防刺眼）；
 * - 轻微防烧屏呼吸漂移；
 * - 自动尝试保持屏幕常亮（缺模块时静默降级）。
 */
export function FocusDeskClock({
  visible,
  phase,
  displaySec,
  progress,
  durationMin,
  tag,
  isBreak = false,
  onClose,
}: {
  visible: boolean;
  phase: TimerPhase;
  displaySec: number;
  progress: number;
  durationMin: number;
  tag: string;
  isBreak?: boolean;
  onClose: () => void;
}) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [nightMode, setNightMode] = useState(true);

  const running = phase === 'running';
  const paused = phase === 'paused';
  const idle = phase === 'idle';

  const bg = nightMode ? '#050807' : t.bg;
  const ink = nightMode ? '#E4F0EB' : t.text;
  const sub = nightMode ? 'rgba(196, 224, 212, 0.62)' : t.textSecondary;
  const accent = nightMode ? '#6ED1AE' : t.primary;
  const track = nightMode ? 'rgba(110, 209, 174, 0.14)' : t.primarySoft;
  const pillBg = nightMode ? 'rgba(255,255,255,0.08)' : t.surfaceAlt;

  const minSide = Math.min(width, height);
  const ringSize = Math.min(Math.max(minSide * 0.68, 250), 460);
  const stroke = minSide >= 600 ? 6 : 5;
  const r = (ringSize - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clockFontSize = Math.round(Math.min(Math.max(ringSize * 0.25, 58), 116));

  const ringProgress = useSharedValue(progress);
  const breath = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    const ka = getKeepAwake();
    void ka?.activateKeepAwakeAsync?.('sicau-focus-desk')?.catch?.(() => {});
    return () => {
      try {
        void ka?.deactivateKeepAwake?.('sicau-focus-desk');
      } catch {
        // 忽略释放失败
      }
    };
  }, [visible]);

  useEffect(() => {
    const clamped = Math.min(Math.max(progress, 0), 1);
    ringProgress.value = reduced
      ? clamped
      : withTiming(clamped, { duration: 420, easing: Easing.out(Easing.cubic) });
  }, [progress, reduced, ringProgress]);

  useEffect(() => {
    if (!visible || reduced || !running) {
      cancelAnimation(breath);
      breath.value = withTiming(0, { duration: 300 });
      return;
    }
    breath.value = withRepeat(
      withTiming(1, { duration: 3400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => {
      cancelAnimation(breath);
    };
  }, [breath, reduced, running, visible]);

  const circleProps = useAnimatedProps(() => ({
    strokeDashoffset: circ * (1 - ringProgress.value),
  }));

  const floatStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: reduced ? 0 : -4 * breath.value },
      { scale: reduced ? 1 : 1 + 0.015 * breath.value },
    ],
  }));

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <StatusBar barStyle={nightMode || t.scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View
        style={{
          flex: 1,
          backgroundColor: bg,
          paddingTop: insets.top + 14,
          paddingBottom: Math.max(insets.bottom + 20, 28),
          paddingHorizontal: 24,
          justifyContent: 'space-between',
        }}
      >
        {/* 顶栏：夜间护眼切换 + 关闭 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 999,
              backgroundColor: pillBg,
            }}
          >
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: running ? accent : sub }} />
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: sub }}>
              {idle ? `准备 · ${tag}` : paused ? `已暂停 · ${tag}` : isBreak ? '短休息中' : `专注中 · ${tag}`}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable
              onPress={() => setNightMode((v) => !v)}
              hitSlop={10}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 999,
                backgroundColor: pillBg,
              }}
            >
              <Ionicons name={nightMode ? 'moon' : 'sunny-outline'} size={15} color={accent} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: sub }}>
                {nightMode ? '护眼' : '跟随'}
              </Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: pillBg,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="contract-outline" size={18} color={ink} />
            </Pressable>
          </View>
        </View>

        {/* 中央呼吸大时钟 */}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={[{ width: ringSize, height: ringSize, alignItems: 'center', justifyContent: 'center' }, floatStyle]}>
            <Svg width={ringSize} height={ringSize} style={{ position: 'absolute' }}>
              <Circle cx={ringSize / 2} cy={ringSize / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
              <AnimatedCircle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={r}
                stroke={accent}
                strokeWidth={stroke}
                fill="none"
                strokeDasharray={`${circ}`}
                animatedProps={circleProps}
                strokeLinecap="round"
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </Svg>
            <Text
              allowFontScaling={false}
              style={{
                fontSize: clockFontSize,
                fontWeight: '200',
                color: ink,
                letterSpacing: 2,
                fontVariant: ['tabular-nums'],
              }}
            >
              {fmtClock(displaySec)}
            </Text>
            <Text style={{ fontSize: minSide >= 600 ? 15 : 13, color: sub, marginTop: 10 }}>
              {idle ? `计划 ${durationMin} 分钟` : paused ? '轻触下方继续' : isBreak ? `休息 ${durationMin} 分钟 · 放松一下` : `${durationMin} 分钟番茄 · 屏幕常亮`}
            </Text>
          </Animated.View>
        </View>

        {/* 底部极简控制栏 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          {idle ? (
            <PressScale
              haptic
              onPress={() => timerActions.start(durationMin, tag)}
              contentStyle={{
                paddingHorizontal: 38,
                paddingVertical: 15,
                borderRadius: 999,
                backgroundColor: accent,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Ionicons name="play" size={18} color={nightMode ? '#052016' : t.onPrimary} />
              <Text style={{ fontSize: 16, fontWeight: '700', color: nightMode ? '#052016' : t.onPrimary }}>
                开始专注
              </Text>
            </PressScale>
          ) : (
            <>
              <PressScale
                haptic
                onPress={() => (running ? timerActions.pause() : timerActions.resume())}
                contentStyle={{
                  paddingHorizontal: 32,
                  paddingVertical: 14,
                  borderRadius: 999,
                  backgroundColor: accent,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Ionicons
                  name={running ? 'pause' : 'play'}
                  size={18}
                  color={nightMode ? '#052016' : t.onPrimary}
                />
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: nightMode ? '#052016' : t.onPrimary }}>
                  {running ? '暂停' : '继续'}
                </Text>
              </PressScale>
              <PressScale
                haptic
                onPress={() => timerActions.cancel()}
                contentStyle={{
                  paddingHorizontal: 24,
                  paddingVertical: 14,
                  borderRadius: 999,
                  backgroundColor: pillBg,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: '600', color: sub }}>
                  {isBreak ? '跳过休息' : '结束'}
                </Text>
              </PressScale>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
