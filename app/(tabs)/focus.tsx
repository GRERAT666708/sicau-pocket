import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { AppBackground } from '@/components/AppBackground';
import { FocusDeskClock } from '@/components/FocusDeskClock';
import { GuideCard } from '@/components/GuideCard';
import { AnimatedProgressBar, DUR, PressScale, Reveal, SPRING, useReducedMotion } from '@/components/motion';
import { Card, Chip, EmptyState, SectionTitle } from '@/components/UIKit';
import { Heatmap } from '@/components/Heatmap';
import { radius, spacing } from '@/constants/theme';
import { dayIndex, fmtClock, fmtTime } from '@/lib/date';
import { focusTodoActions, hydrateFocusTodos, useFocusTodos } from '@/lib/focusTodos';
import { focusSummary, heatmap, last7DaysSeries, todaySessions } from '@/lib/stats';
import { timerActions, useTimer } from '@/lib/timer';
import { actions, currentWeek, todayCourses, useAppState } from '@/lib/store';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/hooks/useTheme';

const DURATIONS = [15, 25, 45, 60];
const GOAL_PRESETS = [30, 60, 90, 120];
const BASE_TAGS = ['学习', '阅读', '写作业', '复习', '其他'];

const STROKE = 10;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** 独立计时器区域：把高频 useTimer() 订阅隔离在子组件，避免每秒重绘下方热力图、待办和记录列表 */
function FocusTimerSection({
  ringSize,
  ringRadius,
  ringCirc,
  isWide,
  allTags,
  sessionsLength,
  lastSessionCompleted,
  deskOpen,
  onCloseDesk,
}: {
  ringSize: number;
  ringRadius: number;
  ringCirc: number;
  isWide: boolean;
  allTags: string[];
  sessionsLength: number;
  lastSessionCompleted: boolean;
  deskOpen: boolean;
  onCloseDesk: () => void;
}) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const [isFocused, setIsFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, []),
  );
  const [appActive, setAppActive] = useState(() => AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const { state, remaining, progress } = useTimer();

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setAppActive(next === 'active');
    });
    return () => sub.remove();
  }, []);

  const running = state.phase === 'running';
  const idle = state.phase === 'idle';
  const paused = state.phase === 'paused';
  const display = idle ? state.durationMin * 60 : remaining;

  const ringProgress = useSharedValue(progress);
  const ringScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0);
  const pulseScale = useSharedValue(1);
  const prevSessionsLenRef = useRef(sessionsLength);

  useEffect(() => {
    const clamped = Math.min(Math.max(progress, 0), 1);
    if (reduced) {
      ringProgress.value = clamped;
      return;
    }
    ringProgress.value = withTiming(clamped, {
      duration: clamped === 0 ? DUR.base : 450,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress, reduced, ringProgress]);

  useEffect(() => {
    const shouldAnimatePulse = !reduced && running && isFocused && appActive;
    if (!shouldAnimatePulse) {
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
      ringScale.value = reduced ? 1 : withSpring(running ? 1.015 : 1, SPRING.normal);
      pulseOpacity.value = reduced ? 0 : withTiming(0, { duration: DUR.fast });
      pulseScale.value = reduced ? 1 : withTiming(1, { duration: DUR.fast });
      return;
    }
    ringScale.value = withSequence(
      withSpring(1.035, SPRING.press),
      withSpring(1.015, SPRING.normal),
    );
    pulseScale.value = 1;
    pulseOpacity.value = 0.34;
    pulseScale.value = withRepeat(
      withTiming(1.13, { duration: 1800, easing: Easing.out(Easing.cubic) }),
      -1,
      false,
    );
    pulseOpacity.value = withRepeat(
      withTiming(0, { duration: 1800, easing: Easing.out(Easing.cubic) }),
      -1,
      false,
    );
    return () => {
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
    };
  }, [appActive, isFocused, pulseOpacity, pulseScale, reduced, ringScale, running, state.phase]);

  // 专注完成瞬间：读取最新追加的最后一条记录（addSession 是 push 追加）
  useEffect(() => {
    if (sessionsLength > prevSessionsLenRef.current) {
      if (lastSessionCompleted && !reduced) {
        pulseScale.value = 1;
        pulseOpacity.value = 0.55;
        pulseScale.value = withTiming(1.22, { duration: 680, easing: Easing.out(Easing.cubic) });
        pulseOpacity.value = withTiming(0, { duration: 680, easing: Easing.out(Easing.cubic) });
      }
    }
    prevSessionsLenRef.current = sessionsLength;
  }, [lastSessionCompleted, pulseOpacity, pulseScale, reduced, sessionsLength]);

  const animatedCircleProps = useAnimatedProps(() => ({
    strokeDashoffset: ringCirc * (1 - ringProgress.value),
  }));

  const ringWrapStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ringScale.value }],
  }));

  const pulseHaloStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.value,
    transform: [{ scale: pulseScale.value }],
  }));

  return (
    <>
      {state.lastCompleted ? (
        <Reveal index={0}>
          <Card
            style={{
              marginTop: isWide ? 4 : 16,
              marginBottom: isWide ? 10 : 0,
              paddingVertical: 14,
              paddingHorizontal: 14,
              backgroundColor: t.primarySoft,
              borderColor: `${t.primary}38`,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                <Ionicons
                  name={state.lastCompleted.isBreak ? 'cafe-outline' : 'checkmark-circle'}
                  size={18}
                  color={t.primary}
                />
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text, flex: 1 }} numberOfLines={1}>
                  {state.lastCompleted.isBreak
                    ? '休息结束，准备开始下一轮？'
                    : `已完成 ${state.lastCompleted.minutes} 分钟 · ${state.lastCompleted.tag}`}
                </Text>
              </View>
              <Pressable onPress={() => timerActions.dismissCompleted()} hitSlop={10}>
                <Ionicons name="close" size={18} color={t.textSecondary} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {!state.lastCompleted.isBreak ? (
                <Pressable
                  onPress={() => timerActions.startBreak(5)}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: radius.pill,
                    backgroundColor: t.primary,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.onPrimary }}>休息 5 分钟</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => timerActions.start(state.durationMin, state.tag)}
                style={{
                  flex: 1,
                  paddingVertical: 9,
                  borderRadius: radius.pill,
                  backgroundColor: state.lastCompleted.isBreak ? t.primary : t.surface,
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: '700',
                    color: state.lastCompleted.isBreak ? t.onPrimary : t.primary,
                  }}
                >
                  再来一轮
                </Text>
              </Pressable>
            </View>
          </Card>
        </Reveal>
      ) : null}
      <Reveal index={1}>
        <View style={{ alignItems: 'center', marginTop: isWide ? 10 : 26 }}>
          <Animated.View style={[{ width: ringSize, height: ringSize, alignItems: 'center', justifyContent: 'center' }, ringWrapStyle]}>
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  position: 'absolute',
                  width: ringSize,
                  height: ringSize,
                  borderRadius: ringSize / 2,
                  borderWidth: 2,
                  borderColor: state.isBreak ? t.accent : t.primary,
                },
                pulseHaloStyle,
              ]}
            />
            <Svg width={ringSize} height={ringSize} style={{ position: 'absolute' }}>
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                stroke={state.isBreak ? t.accentSoft : t.primarySoft}
                strokeWidth={STROKE}
                fill="none"
              />
              <AnimatedCircle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                stroke={state.isBreak ? t.accent : t.primary}
                strokeWidth={STROKE}
                fill="none"
                strokeDasharray={`${ringCirc}`}
                animatedProps={animatedCircleProps}
                strokeLinecap="round"
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </Svg>
            <Text style={{ fontSize: 46, fontWeight: '300', color: t.text, letterSpacing: 1, fontVariant: ['tabular-nums'] }}>
              {fmtClock(display)}
            </Text>
            <Text style={{ fontSize: 12.5, color: state.isBreak ? t.accent : t.textTertiary, marginTop: 8 }}>
              {idle ? '准备开始' : paused ? '已暂停' : state.isBreak ? '短休息中' : `专注 · ${state.tag}`}
            </Text>
            {!idle ? (
              <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 4 }}>
                计划 {state.durationMin} 分钟
              </Text>
            ) : null}
          </Animated.View>
        </View>
      </Reveal>

      <Reveal index={2}>
        {idle ? (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 18 }}>
              {DURATIONS.map((d) => (
                <Chip key={d} label={`${d} 分钟`} active={state.durationMin === d} onPress={() => timerActions.setDuration(d)} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {allTags.map((tag) => (
                <Chip key={tag} label={tag} active={state.tag === tag} tone="primary" onPress={() => timerActions.setTag(tag)} />
              ))}
            </View>
          </>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 24 }}>
          {idle ? (
            <PressScale
              haptic
              onPress={() => timerActions.start(state.durationMin, state.tag)}
              style={{ flex: 1 }}
              contentStyle={{
                backgroundColor: t.primary,
                borderRadius: 18,
                paddingVertical: 16,
                alignItems: 'center',
                flexDirection: 'row',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Ionicons name="play" size={18} color={t.onPrimary} />
              <Text style={{ color: t.onPrimary, fontSize: 16, fontWeight: '700' }}>开始专注</Text>
            </PressScale>
          ) : (
            <>
              <PressScale
                haptic
                onPress={() => (running ? timerActions.pause() : timerActions.resume())}
                style={{ flex: 1.4 }}
                contentStyle={{
                  backgroundColor: state.isBreak ? t.accent : t.primary,
                  borderRadius: 18,
                  paddingVertical: 16,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Ionicons name={running ? 'pause' : 'play'} size={18} color={t.onPrimary} />
                <Text style={{ color: t.onPrimary, fontSize: 16, fontWeight: '700' }}>{running ? '暂停' : '继续'}</Text>
              </PressScale>
              <PressScale
                haptic
                onPress={() => timerActions.cancel()}
                style={{ flex: 1 }}
                contentStyle={{
                  backgroundColor: t.surfaceAlt,
                  borderRadius: 18,
                  paddingVertical: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: t.textSecondary, fontSize: 15, fontWeight: '600' }}>
                  {state.isBreak ? '跳过休息' : '结束'}
                </Text>
              </PressScale>
            </>
          )}
        </View>
      </Reveal>

      {deskOpen ? (
        <FocusDeskClock
          visible
          phase={state.phase}
          displaySec={display}
          progress={progress}
          durationMin={state.durationMin}
          tag={state.tag}
          isBreak={state.isBreak}
          onClose={onCloseDesk}
        />
      ) : null}
    </>
  );
}

export default function FocusScreen() {
  const t = useTheme();
  const layout = useLayout();
  const isWide = layout.isWide;
  const ringSize = isWide ? 304 : 262;
  const ringRadius = (ringSize - STROKE) / 2;
  const ringCirc = 2 * Math.PI * ringRadius;
  const insets = useSafeAreaInsets();
  const { sessions, courses, settings } = useAppState();
  const todos = useFocusTodos();
  const [todoDraft, setTodoDraft] = useState('');
  const [deskOpen, setDeskOpen] = useState(false);

  useEffect(() => {
    void hydrateFocusTodos().catch(() => {});
  }, []);

  const completedTodoCount = useMemo(() => todos.filter((x) => x.done).length, [todos]);
  const handleAddTodo = () => {
    if (focusTodoActions.add(todoDraft)) setTodoDraft('');
  };

  const stats = useMemo(() => focusSummary(sessions), [sessions]);
  const today = useMemo(() => todaySessions(sessions), [sessions]);
  const cells = useMemo(() => heatmap(sessions, 17), [sessions]);
  const weekBars = useMemo(() => last7DaysSeries(sessions), [sessions]);
  const barMax = Math.max(25, ...weekBars.map((b) => b.minutes));

  const dailyGoal = settings.focusDailyGoal && settings.focusDailyGoal >= 15 ? settings.focusDailyGoal : 60;
  const goalProgress = Math.min(1, stats.todayMinutes / dailyGoal);

  // 自动提取今天课程名作为快捷专注标签（最多 3 个）
  const courseTags = useMemo(() => {
    const now = new Date();
    const entries = todayCourses(courses, dayIndex(now), currentWeek(settings, now));
    const uniq = Array.from(new Set(entries.map((e) => e.course.name.trim()).filter(Boolean)));
    return uniq.slice(0, 3);
  }, [courses, settings]);
  const allTags = useMemo(() => [...courseTags, ...BASE_TAGS.filter((tag) => !courseTags.includes(tag))], [courseTags]);
  const lastSessionCompleted = sessions.length > 0 && Boolean(sessions[sessions.length - 1]?.completed);

  return (
    <AppBackground>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingHorizontal: isWide ? layout.pagePadding : spacing.lg,
          paddingBottom: 130,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ width: '100%', maxWidth: layout.dashboardMaxWidth, alignSelf: 'center' }}>
        <Reveal index={0}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>专注</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <PressScale
                scaleTo={0.95}
                onPress={() => setDeskOpen(true)}
                contentStyle={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: 99,
                  backgroundColor: t.primarySoft,
                }}
              >
                <Ionicons name="expand-outline" size={13} color={t.primary} />
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.primary }}>桌面时钟</Text>
              </PressScale>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99, backgroundColor: t.surfaceAlt }}>
                <Ionicons name="leaf-outline" size={12} color={t.primary} />
                <Text style={{ fontSize: 11.5, color: t.textSecondary }}>番茄工作法</Text>
              </View>
            </View>
          </View>
        </Reveal>

        <GuideCard
          id="focus"
          icon="timer-outline"
          title="番茄钟怎么用"
          points={[
            '选时长和科目，点「开始专注」，中途可以暂停或提前结束',
            '结束后自动记一笔，下面的热力图能看出最近几周的节奏',
            '切到后台计时不会停，但别在系统里把 App 从后台划掉',
          ]}
        />
        <View style={isWide ? { flexDirection: 'row', alignItems: 'flex-start', gap: 28, marginTop: 12 } : undefined}>
        <View style={isWide ? { flex: 0.95 } : undefined}>
        <FocusTimerSection
          ringSize={ringSize}
          ringRadius={ringRadius}
          ringCirc={ringCirc}
          isWide={isWide}
          allTags={allTags}
          sessionsLength={sessions.length}
          lastSessionCompleted={lastSessionCompleted}
          deskOpen={deskOpen}
          onCloseDesk={() => setDeskOpen(false)}
        />

        {/* 左栏补充今日目标 + 三卡，拉平左右两栏视觉高度 */}
        <Reveal index={3}>
          <Card style={{ marginTop: spacing.xl, gap: 10, paddingVertical: 14, paddingHorizontal: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="flag-outline" size={14} color={t.primary} />
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>今日目标</Text>
              </View>
              <Text style={{ fontSize: 12, color: t.textSecondary, fontVariant: ['tabular-nums'] }}>
                {stats.todayMinutes} / {dailyGoal} 分钟
              </Text>
            </View>
            <AnimatedProgressBar
              progress={goalProgress}
              height={7}
              trackColor={t.surfaceAlt}
              fillColor={t.primary}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text style={{ fontSize: 11, color: t.textTertiary, marginRight: 2 }}>目标档位</Text>
              {GOAL_PRESETS.map((g) => (
                <Pressable
                  key={g}
                  onPress={() => actions.updateSettings({ focusDailyGoal: g })}
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                    borderRadius: radius.pill,
                    backgroundColor: dailyGoal === g ? t.primarySoft : t.surfaceAlt,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: dailyGoal === g ? '700' : '500',
                      color: dailyGoal === g ? t.primary : t.textSecondary,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {g}m
                  </Text>
                </Pressable>
              ))}
            </View>
          </Card>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: spacing.md }}>
            {[
              { label: '今日', value: stats.todayMinutes },
              { label: '本周', value: stats.weekMinutes },
              { label: '累计', value: stats.totalMinutes },
            ].map((s) => (
              <Card key={s.label} style={{ flex: 1, paddingVertical: 14, paddingHorizontal: 12 }}>
                <Text style={{ fontSize: 11, color: t.textTertiary }}>{s.label}</Text>
                <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 4, fontVariant: ['tabular-nums'] }}>
                  {s.value}
                  <Text style={{ fontSize: 10.5, fontWeight: '400', color: t.textTertiary }}> 分钟</Text>
                </Text>
              </Card>
            ))}
          </View>
        </Reveal>

        </View>

        <View style={isWide ? { flex: 1.05 } : undefined}>
        <Reveal index={4}>
          <View style={{ marginTop: isWide ? 8 : spacing.xl }}>
            <SectionTitle title="近 7 天" action={`共 ${weekBars.reduce((s, b) => s + b.minutes, 0)} 分钟`} />
            <Card style={{ paddingVertical: 14, paddingHorizontal: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 96, gap: 8 }}>
                {weekBars.map((b) => {
                  const pct = b.minutes > 0 ? Math.max(10, Math.round((b.minutes / barMax) * 100)) : 5;
                  return (
                    <View key={b.iso} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 5 }}>
                      <Text style={{ fontSize: 9.5, color: b.minutes > 0 ? t.textSecondary : 'transparent', fontVariant: ['tabular-nums'] }}>
                        {b.minutes}
                      </Text>
                      <View
                        style={{
                          width: '100%',
                          maxWidth: 28,
                          height: `${Math.round(pct * 0.62)}%`,
                          minHeight: 5,
                          borderRadius: 6,
                          backgroundColor: b.minutes > 0 ? (b.isToday ? t.primary : `${t.primary}88`) : t.surfaceAlt,
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: b.isToday ? '700' : '400',
                          color: b.isToday ? t.primary : t.textTertiary,
                        }}
                      >
                        {b.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </Card>
          </View>
        </Reveal>

        {/* 轻量本地「专注待办」小清单 */}
        <Reveal index={4}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle
              title="专注待办"
              action={completedTodoCount > 0 ? `清除已完成（${completedTodoCount}）` : undefined}
              onAction={completedTodoCount > 0 ? () => focusTodoActions.clearCompleted() : undefined}
            />
            <Card style={{ gap: 10, paddingVertical: 14, paddingHorizontal: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TextInput
                  value={todoDraft}
                  onChangeText={setTodoDraft}
                  onSubmitEditing={handleAddTodo}
                  returnKeyType="done"
                  placeholder="记一件本次要完成的事…"
                  placeholderTextColor={t.textTertiary}
                  maxLength={60}
                  style={{
                    flex: 1,
                    height: 36,
                    borderRadius: radius.sm,
                    paddingHorizontal: 10,
                    fontSize: 13,
                    color: t.text,
                    backgroundColor: t.surfaceAlt,
                  }}
                />
                <Pressable
                  onPress={handleAddTodo}
                  style={{
                    height: 36,
                    paddingHorizontal: 12,
                    borderRadius: radius.sm,
                    backgroundColor: todoDraft.trim() ? t.primary : t.surfaceAlt,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: todoDraft.trim() ? t.onPrimary : t.textTertiary }}>
                    添加
                  </Text>
                </Pressable>
              </View>
              {todos.length === 0 ? (
                <Text style={{ fontSize: 12, color: t.textTertiary, paddingVertical: 6 }}>
                  比如：写完实验报告、背 30 个单词（仅存在本机）
                </Text>
              ) : (
                <View>
                  {todos.map((item, idx) => (
                    <View
                      key={item.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        paddingVertical: 9,
                        borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                        borderTopColor: t.border,
                      }}
                    >
                      <Pressable
                        onPress={() => focusTodoActions.toggle(item.id)}
                        hitSlop={8}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}
                      >
                        <Ionicons
                          name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
                          size={19}
                          color={item.done ? t.primary : t.textTertiary}
                        />
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 13.5,
                            color: item.done ? t.textTertiary : t.text,
                            textDecorationLine: item.done ? 'line-through' : 'none',
                          }}
                          numberOfLines={2}
                        >
                          {item.text}
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => focusTodoActions.remove(item.id)} hitSlop={10}>
                        <Ionicons name="close-outline" size={18} color={t.textTertiary} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </Card>
          </View>
        </Reveal>

        <Reveal index={4}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle title="今日记录" action={today.length ? `${today.length} 次` : undefined} />
            {today.length === 0 ? (
              <Card>
                <EmptyState icon="timer-outline" title="还没有专注记录" desc="选一个时长，开始今天的第一个番茄" />
              </Card>
            ) : (
              <Card style={{ paddingVertical: 4 }}>
                {today.map((s, i) => (
                  <View
                    key={s.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 11,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: t.border,
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 4,
                        backgroundColor: s.completed ? t.primary : t.accent,
                      }}
                    />
                    <Text style={{ flex: 1, fontSize: 13.5, color: t.text }}>{s.tag}</Text>
                    <Text style={{ fontSize: 12, color: t.textTertiary }}>
                      {fmtTime(s.startedAt)} – {fmtTime(s.endedAt)}
                    </Text>
                    <View style={{ minWidth: 54, alignItems: 'flex-end' }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }}>{s.minutes} 分钟</Text>
                      <Text style={{ fontSize: 10, color: s.completed ? t.primary : t.accent }}>
                        {s.completed ? '已完成' : '提前结束'}
                      </Text>
                    </View>
                  </View>
                ))}
              </Card>
            )}
          </View>
        </Reveal>

        <Reveal index={5}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle title="专注热力图" />
            <Card>
              <Heatmap cells={cells} cellSize={isWide ? 16 : 12} gap={isWide ? 5 : 3} />
            </Card>
          </View>

          <View style={{ marginTop: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="flame-outline" size={13} color={t.accent} />
            <Text style={{ fontSize: 11.5, color: t.textTertiary }}>已连续专注 {stats.streak} 天，继续保持</Text>
          </View>
        </Reveal>
        </View>
        </View>
        </View>
      </ScrollView>
    </AppBackground>
  );
}
