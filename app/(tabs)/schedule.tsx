import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { GuideCard } from '@/components/GuideCard';
import { Card, PrimaryButton } from '@/components/UIKit';
import { courseColors, radius, spacing } from '@/constants/theme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { dayIndex, fmtHM, formatMD, inferCurrentTerm, isoDate, nowMinutes, weekDates, weekNumber } from '@/lib/date';
import {
  examWeekRange,
  getUpcomingExams,
  mapExamToPeriodSpan,
  parseExamWindow,
  useExams,
  type ExamItem,
  type ExamWindow,
} from '@/lib/exams';
import { PERIODS, PERIOD_GROUPS, toMinutes } from '@/lib/periods';
import { mergeEntries, slotSpan } from '@/lib/schedule';
import { sicauAcademic } from '@/lib/sicauAcademic';
import { actions, currentWeek, useAppState } from '@/lib/store';
import { groupParsedSlots, toCourses } from '@/lib/timetable';
import type { Course } from '@/lib/types';
import { useTheme } from '@/hooks/useTheme';

const COL_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const TIME_COL = 32;
const GROUP_COL = 12;
const HEADER_H = 48;
const ROW_H = 70;

/** 把当天分钟数线性映射到课表网格的 Y 像素坐标（含课间插值） */
function currentTimeY(minutes: number): number | null {
  const firstStart = toMinutes(PERIODS[0].start);
  const lastEnd = toMinutes(PERIODS[PERIODS.length - 1].end);
  if (minutes < firstStart - 20 || minutes > lastEnd + 20) return null;
  if (minutes <= firstStart) return 2;
  if (minutes >= lastEnd) return PERIODS.length * ROW_H - 2;

  for (let i = 0; i < PERIODS.length; i += 1) {
    const ps = toMinutes(PERIODS[i].start);
    const pe = toMinutes(PERIODS[i].end);
    if (minutes >= ps && minutes <= pe) {
      return i * ROW_H + ((minutes - ps) / Math.max(1, pe - ps)) * ROW_H;
    }
    if (i + 1 < PERIODS.length) {
      const nextStart = toMinutes(PERIODS[i + 1].start);
      if (minutes > pe && minutes < nextStart) {
        return (i + 1) * ROW_H;
      }
    }
  }
  return null;
}

type PlacedExam = { exam: ExamItem; window: ExamWindow; day: number; start: number; end: number };

export default function ScheduleScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();

  const { settings, courses } = useAppState();
  const { items: examItems } = useExams();
  const authUser = useSicauAuthUser();
  const [syncing, setSyncing] = useState(false);
  const [syncHint, setSyncHint] = useState<string | null>(null);

  const [now, setNow] = useState(() => new Date());
  const refreshNow = useCallback(() => setNow(new Date()), []);
  useFocusEffect(
    useCallback(() => {
      refreshNow();
    }, [refreshNow]),
  );
  useEffect(() => {
    const id = setInterval(refreshNow, 30_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refreshNow();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [refreshNow]);

  const examRange = useMemo(() => examWeekRange(examItems, settings.termStart), [examItems, settings.termStart]);
  const maxWeek = Math.max(settings.totalWeeks, Math.min(30, examRange?.maxWeek ?? settings.totalWeeks));
  const weekList = useMemo(() => Array.from({ length: maxWeek }, (_, i) => i + 1), [maxWeek]);

  const rawWeek = currentWeek(settings, now);
  const thisWeek = Math.min(Math.max(rawWeek, 1), maxWeek);
  const [week, setWeek] = useState(thisWeek);

  const pagerRef = useRef<FlatList<number>>(null);
  const [pagerW, setPagerW] = useState(() => Math.max(200, winW - TIME_COL - GROUP_COL));
  const colW = pagerW / 7;
  const scrollX = useSharedValue((thisWeek - 1) * pagerW);

  const headerShiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -scrollX.value }],
  }));

  const goWeek = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(next, 1), maxWeek);
      void Haptics.selectionAsync().catch(() => {});
      setWeek(clamped);
      pagerRef.current?.scrollToIndex({ index: clamped - 1, animated: true });
    },
    [maxWeek],
  );

  // 换学期或首次拿到布局宽度时对齐当前周
  useEffect(() => {
    setWeek(thisWeek);
    scrollX.value = (thisWeek - 1) * pagerW;
    const id = requestAnimationFrame(() => {
      pagerRef.current?.scrollToIndex({ index: thisWeek - 1, animated: false });
    });
    return () => cancelAnimationFrame(id);
  }, [settings.termStart, thisWeek, pagerW, scrollX]);

  const handlePagerScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollX.value = e.nativeEvent.contentOffset.x;
    },
    [scrollX],
  );

  const handlePagerMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (pagerW <= 0) return;
      const idx = Math.round(e.nativeEvent.contentOffset.x / pagerW);
      const next = Math.min(Math.max(idx + 1, 1), maxWeek);
      if (next !== week) {
        void Haptics.selectionAsync().catch(() => {});
        setWeek(next);
      }
    },
    [maxWeek, pagerW, week],
  );

  // 预先按周索引考试（O(exams)）
  const { examsByWeek, unplacedExams } = useMemo(() => {
    const byWeek = new Map<number, PlacedExam[]>();
    const unplaced: ExamItem[] = [];
    for (const exam of examItems) {
      const win = parseExamWindow(exam.time);
      if (!win) {
        unplaced.push(exam);
        continue;
      }
      const wk = weekNumber(settings.termStart, new Date(win.startAt));
      if (wk < 1 || wk > maxWeek) continue;
      const d = new Date(win.startAt);
      const day = dayIndex(d);
      const span = mapExamToPeriodSpan(win);
      const list = byWeek.get(wk) ?? [];
      list.push({ exam, window: win, day, start: span.start, end: span.end });
      byWeek.set(wk, list);
    }
    return { examsByWeek: byWeek, unplacedExams: unplaced };
  }, [examItems, maxWeek, settings.termStart]);

  const nextExamWeek = useMemo(() => {
    const next = getUpcomingExams(examItems, now.getTime())[0];
    if (!next) return null;
    const wk = weekNumber(settings.termStart, new Date(next.window.startAt));
    return wk >= 1 && wk <= maxWeek ? wk : null;
  }, [examItems, maxWeek, now, settings.termStart]);

  const currentDates = useMemo(() => weekDates(settings.termStart, week), [settings.termStart, week]);
  const currentTotal = useMemo(
    () =>
      courses.reduce(
        (sum, c) =>
          sum +
          c.slots
            .filter((s) => s.weeks.includes(week))
            .reduce((n, s) => n + (s.end - s.start + 1), 0),
        0,
      ),
    [courses, week],
  );
  const currentWeekHasExams = (examsByWeek.get(week)?.length ?? 0) > 0;
  const today = dayIndex(now);
  const todayIso = isoDate(now);
  const nowLineY = currentTimeY(nowMinutes(now));

  const handleLongPressCourse = useCallback(
    (course: Course) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      Alert.alert(course.name, [course.teacher, course.room].filter(Boolean).join(' · ') || '课程操作', [
        { text: '编辑课程', onPress: () => router.push({ pathname: '/course/edit', params: { id: course.id } }) },
        {
          text: '删除课程',
          style: 'destructive',
          onPress: () => {
            Alert.alert('确认删除', `确定删除「${course.name}」吗？`, [
              { text: '取消', style: 'cancel' },
              { text: '删除', style: 'destructive', onPress: () => actions.removeCourse(course.id) },
            ]);
          },
        },
        { text: '取消', style: 'cancel' },
      ]);
    },
    [router],
  );

  const handleQuickSync = async () => {
    if (!authUser) {
      router.push('/auth-login' as never);
      return;
    }
    if (syncing) return;
    setSyncing(true);
    setSyncHint(null);
    try {
      const targetTerm = inferCurrentTerm(now);
      const res = await sicauAcademic.fetchSchedule({ term: targetTerm, forceRefresh: true });
      const validSlots = res.slots.filter((s) => !s.booking);
      const synced = toCourses(groupParsedSlots(validSlots), (i) => `sync-${Date.now()}-${i}`);
      actions.replaceCourses(synced);
      setSyncHint(`已同步 ${res.term || targetTerm}（${synced.length} 门）`);
    } catch (err) {
      setSyncHint(err instanceof Error ? err.message : '同步失败，请稍后重试');
    } finally {
      setSyncing(false);
    }
  };

  const renderWeekPage = useCallback(
    ({ item: w }: { item: number }) => {
      const weekEntries = courses.flatMap((c) =>
        c.slots.filter((s) => s.weeks.includes(w)).map((s) => ({ course: c, slot: s })),
      );
      const blocks = mergeEntries(weekEntries);
      const offWeek = courses.flatMap((c) =>
        c.slots.filter((s) => !s.weeks.includes(w)).map((s) => ({ course: c, slot: s })),
      );
      const weekExams = examsByWeek.get(w) ?? [];
      const showTodayHighlight = w === thisWeek;

      return (
        <View style={{ width: pagerW, height: PERIODS.length * ROW_H, position: 'relative' }}>
          {PERIODS.map((p, i) => (
            <View
              key={p.index}
              style={{
                position: 'absolute',
                top: i * ROW_H,
                left: 0,
                right: 0,
                height: ROW_H,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: i % 4 === 0 ? t.border : `${t.border}99`,
              }}
            />
          ))}
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' }}>
            {Array.from({ length: 7 }).map((_, i) => (
              <View
                key={i}
                style={{
                  width: colW,
                  borderLeftWidth: StyleSheet.hairlineWidth,
                  borderLeftColor: i === 0 ? 'transparent' : `${t.border}80`,
                  backgroundColor: showTodayHighlight && i + 1 === today ? `${t.primary}08` : 'transparent',
                }}
              />
            ))}
          </View>

          {offWeek.map(({ course, slot }) => {
            const { top, span } = slotSpan(slot.start, slot.end);
            return (
              <View
                key={`off-${slot.id}`}
                style={{
                  position: 'absolute',
                  top: top * ROW_H + 3,
                  height: span * ROW_H - 6,
                  left: (slot.day - 1) * colW + 2,
                  width: colW - 4,
                  borderRadius: 10,
                  paddingHorizontal: 4,
                  paddingVertical: 5,
                  overflow: 'hidden',
                  backgroundColor: `${t.surfaceAlt}CC`,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: t.border,
                }}
              >
                <Text style={{ fontSize: 9, fontWeight: '700', color: t.textTertiary }}>非本周</Text>
                <Text
                  style={{ fontSize: 9.5, lineHeight: 12.5, color: t.textTertiary, marginTop: 3 }}
                  numberOfLines={span > 1 ? 6 : 1}
                >
                  {course.name}
                </Text>
              </View>
            );
          })}

          {blocks.map(({ course, slot }) => {
            const { top, span } = slotSpan(slot.start, slot.end);
            const c = courseColors(course.colorIndex, t.scheme);
            const roomText = (slot.room ?? course.room ?? '').trim();
            const teacherText = (course.teacher ?? '').trim();
            return (
              <Pressable
                key={slot.id}
                onPress={() => router.push(`/course/${course.id}`)}
                onLongPress={() => handleLongPressCourse(course)}
                delayLongPress={280}
                style={({ pressed }) => ({
                  position: 'absolute',
                  top: top * ROW_H + 3,
                  height: span * ROW_H - 6,
                  left: (slot.day - 1) * colW + 3,
                  width: colW - 6,
                  backgroundColor: c.bg,
                  borderRadius: 10,
                  paddingHorizontal: 4,
                  paddingVertical: 5,
                  overflow: 'hidden',
                  opacity: pressed ? 0.75 : 1,
                  borderLeftWidth: 2,
                  borderLeftColor: c.fg,
                })}
              >
                <Text style={{ fontSize: 11, lineHeight: 14, fontWeight: '700', color: c.fg }} numberOfLines={span > 1 ? 3 : 1}>
                  {course.name}
                </Text>
                {roomText ? (
                  <Text
                    style={{ fontSize: 8.5, lineHeight: 11, color: c.fg, opacity: 0.82, marginTop: 2 }}
                    numberOfLines={span > 1 ? 2 : 1}
                  >
                    {roomText}
                  </Text>
                ) : null}
                {teacherText ? (
                  <Text style={{ fontSize: 8.5, lineHeight: 11, color: c.fg, opacity: 0.74, marginTop: 1 }} numberOfLines={1}>
                    {teacherText}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}

          {weekExams.map(({ exam, window: win, day, start, end }) => {
            const { top, span } = slotSpan(start, end);
            const isDark = t.scheme === 'dark';
            const bg = isDark ? 'rgba(217,72,59,0.22)' : '#FCECEB';
            const fg = isDark ? '#FF8F84' : '#B02A20';
            const timeText = `${fmtHM(win.startMinutes)}-${fmtHM(win.endMinutes)}`;
            return (
              <Pressable
                key={`exam-${exam.id}`}
                onPress={() => router.push('/exams' as never)}
                style={({ pressed }) => ({
                  position: 'absolute',
                  zIndex: 10,
                  top: top * ROW_H + 3,
                  height: span * ROW_H - 6,
                  left: (day - 1) * colW + 2,
                  width: colW - 4,
                  backgroundColor: bg,
                  borderRadius: 10,
                  paddingHorizontal: 4,
                  paddingVertical: 5,
                  overflow: 'hidden',
                  opacity: pressed ? 0.8 : 1,
                  borderWidth: 1,
                  borderColor: '#D9483B',
                  borderLeftWidth: 3,
                  borderLeftColor: '#D9483B',
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                  <View style={{ backgroundColor: '#D9483B', borderRadius: 3, paddingHorizontal: 3, paddingVertical: 1 }}>
                    <Text style={{ fontSize: 8, fontWeight: '700', color: '#FFFFFF' }}>考</Text>
                  </View>
                  {exam.isResit ? (
                    <Text style={{ fontSize: 8.5, fontWeight: '700', color: fg }}>补</Text>
                  ) : null}
                </View>
                <Text style={{ fontSize: 10.5, lineHeight: 13.5, fontWeight: '700', color: fg, marginTop: 2 }} numberOfLines={span > 1 ? 2 : 1}>
                  {exam.course}
                </Text>
                <Text style={{ fontSize: 8, lineHeight: 10.5, color: fg, opacity: 0.9, marginTop: 1 }} numberOfLines={1}>
                  {timeText}
                </Text>
                {exam.location || exam.seat ? (
                  <Text style={{ fontSize: 8, lineHeight: 10.5, color: fg, opacity: 0.82 }} numberOfLines={span > 1 ? 2 : 1}>
                    {[exam.location, exam.seat ? `座${exam.seat}` : ''].filter(Boolean).join('·')}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}

          {/* 实时当前时间红线 */}
          {showTodayHighlight && nowLineY !== null ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                zIndex: 20,
                top: nowLineY - 1,
                left: (today - 1) * colW,
                width: colW,
                flexDirection: 'row',
                alignItems: 'center',
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#D9483B', marginLeft: -3 }} />
              <View style={{ flex: 1, height: 2, backgroundColor: '#D9483B' }} />
            </View>
          ) : null}
        </View>
      );
    },
    [colW, courses, examsByWeek, handleLongPressCourse, nowLineY, pagerW, router, t, thisWeek, today],
  );

  return (
    <AppBackground>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>课表</Text>
            <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 3 }}>{settings.termName}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable
              onPress={() => void handleQuickSync()}
              style={{
                height: 36,
                paddingHorizontal: 10,
                borderRadius: 12,
                backgroundColor: t.primarySoft,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Ionicons name="sync-outline" size={15} color={t.primary} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: t.primary }}>
                {syncing ? '同步中' : authUser ? '同步' : '登录'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/settings')}
              style={{
                width: 36,
                height: 36,
                borderRadius: 12,
                backgroundColor: t.surfaceAlt,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="options-outline" size={18} color={t.textSecondary} />
            </Pressable>
          </View>
        </View>
        {syncHint ? <Text style={{ fontSize: 11.5, color: t.primaryDark, marginTop: 6 }}>{syncHint}</Text> : null}

        {settings.demoSeeded ? (
          <Pressable
            onPress={() => router.push('/import')}
            style={{
              marginTop: spacing.md,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingVertical: 11,
              paddingHorizontal: 12,
              borderRadius: radius.md,
              backgroundColor: t.primarySoft,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: t.border,
            }}
          >
            <Ionicons name="sparkles-outline" size={16} color={t.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.text }}>当前是演示课表</Text>
              <Text style={{ fontSize: 10.5, color: t.textSecondary, marginTop: 2 }}>
                这几门课是示例，导入你自己的课表后会自动替换
              </Text>
            </View>
            <Text style={{ fontSize: 12, fontWeight: '700', color: t.primary }}>去导入</Text>
            <Ionicons name="chevron-forward" size={14} color={t.primary} />
          </Pressable>
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            marginTop: spacing.sm + 2,
            backgroundColor: t.surface,
            borderRadius: radius.pill,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: t.border,
            paddingHorizontal: 4,
            paddingVertical: 3,
          }}
        >
          <Pressable onPress={() => goWeek(week - 1)} style={navBtnSmall} hitSlop={8}>
            <Ionicons name="chevron-back" size={16} color={t.textSecondary} />
          </Pressable>
          <Pressable
            onPress={() => goWeek(thisWeek)}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>第 {week} 周</Text>
            {week > settings.totalWeeks || currentWeekHasExams ? (
              <View style={{ backgroundColor: '#D9483B18', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#D9483B' }}>考试周</Text>
              </View>
            ) : null}
            <Text style={{ fontSize: 11, color: t.textTertiary }} numberOfLines={1}>
              {formatMD(currentDates[0])} ~ {formatMD(currentDates[6])} · {currentTotal} 节
            </Text>
          </Pressable>
          <Pressable onPress={() => goWeek(week + 1)} style={navBtnSmall} hitSlop={8}>
            <Ionicons name="chevron-forward" size={16} color={t.textSecondary} />
          </Pressable>
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          {week !== thisWeek ? (
            <Pressable
              onPress={() => goWeek(thisWeek)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: radius.pill,
                backgroundColor: t.primarySoft,
              }}
            >
              <Ionicons name="today-outline" size={12} color={t.primary} />
              <Text style={{ fontSize: 11, fontWeight: '600', color: t.primary }}>回到本周</Text>
            </Pressable>
          ) : null}
          {nextExamWeek && nextExamWeek !== week ? (
            <Pressable
              onPress={() => goWeek(nextExamWeek)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: radius.pill,
                backgroundColor: '#D9483B14',
              }}
            >
              <Ionicons name="document-text-outline" size={12} color="#D9483B" />
              <Text style={{ fontSize: 11, fontWeight: '600', color: '#D9483B' }}>
                跳到最近考试周（第 {nextExamWeek} 周）
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* 吸顶星期与日期表头（跟随手指横向 1:1 滑动，竖向滚到晚上也不跑掉） */}
      <View style={{ flexDirection: 'row', marginTop: 4, height: HEADER_H }}>
        <View style={{ width: GROUP_COL + TIME_COL }} />
        <View
          style={{ flex: 1, overflow: 'hidden' }}
          onLayout={(e) => {
            const w = Math.floor(e.nativeEvent.layout.width);
            if (w > 0 && Math.abs(w - pagerW) > 1) setPagerW(w);
          }}
        >
          <Animated.View style={[{ flexDirection: 'row', height: HEADER_H }, headerShiftStyle]}>
            {weekList.map((w) => {
              const dates = weekDates(settings.termStart, w);
              return (
                <View key={w} style={{ width: pagerW, flexDirection: 'row', paddingBottom: 6, alignItems: 'flex-end' }}>
                  {dates.map((d, i) => {
                    const isToday = isoDate(d) === todayIso;
                    return (
                      <View key={i} style={{ width: colW, alignItems: 'center', justifyContent: 'flex-end' }}>
                        <Text style={{ fontSize: 9.5, color: isToday ? t.primary : t.textTertiary }}>
                          {COL_LABELS[i] ?? ''}
                        </Text>
                        <View
                          style={{
                            marginTop: 3,
                            minWidth: 20,
                            height: 20,
                            paddingHorizontal: 3,
                            borderRadius: 8,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: isToday ? t.primary : 'transparent',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10.5,
                              fontWeight: isToday ? '700' : '500',
                              color: isToday ? t.onPrimary : t.textSecondary,
                            }}
                          >
                            {d.getDate()}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </Animated.View>
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 130 }} showsVerticalScrollIndicator={false}>
        <GuideCard
          id="schedule"
          icon="calendar-outline"
          title="看课表前先知道三件事"
          points={[
            '左右跟随手指平滑翻周，点「回到本周」一键弹回当前教学周',
            '红线指示当前时刻；长按课程卡片可快速编辑或删除',
            '第 19/20 周等考试周会自动扩展，红色「考」卡片点开看详情',
          ]}
        />

        <View style={{ flexDirection: 'row' }}>
          {/* 左侧固定分组 + 节次时间栏 */}
          <View style={{ width: GROUP_COL }}>
            {PERIOD_GROUPS.map((g) => (
              <View
                key={g.label}
                style={{
                  height: (g.to - g.from + 1) * ROW_H,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderTopWidth: g.from === 1 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: t.border,
                }}
              >
                <Text style={{ fontSize: 9, color: t.textTertiary, lineHeight: 11, textAlign: 'center' }}>
                  {g.label.split('').join('\n')}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ width: TIME_COL }}>
            {PERIODS.map((p) => (
              <View key={p.index} style={{ height: ROW_H, alignItems: 'center', paddingTop: 3 }}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: t.textTertiary }}>{p.index}</Text>
                <Text style={{ fontSize: 7.5, color: t.textTertiary, marginTop: 3 }}>{p.start}</Text>
                <Text style={{ fontSize: 7.5, color: t.textTertiary, marginTop: 1 }}>{p.end}</Text>
              </View>
            ))}
          </View>

          {/* 右侧原生横向 pagingEnabled 跟随手指翻页 */}
          <FlatList
            ref={pagerRef}
            data={weekList}
            keyExtractor={(w) => String(w)}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            bounces={false}
            scrollEventThrottle={16}
            onScroll={handlePagerScroll}
            onMomentumScrollEnd={handlePagerMomentumEnd}
            initialScrollIndex={thisWeek - 1}
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            windowSize={3}
            getItemLayout={(_data, index) => ({
              length: pagerW,
              offset: pagerW * index,
              index,
            })}
            onScrollToIndexFailed={() => {}}
            renderItem={renderWeekPage}
            style={{ flex: 1 }}
          />
        </View>

        {unplacedExams.length > 0 ? (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.md }}>
            <Card onPress={() => router.push('/exams' as never)} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ backgroundColor: '#D9483B', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#FFFFFF' }}>考</Text>
                </View>
                <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
                  时间待定的考试（{unplacedExams.length} 场）
                </Text>
              </View>
              {unplacedExams.slice(0, 3).map((e) => (
                <Text key={e.id} style={{ fontSize: 12, color: t.textSecondary }} numberOfLines={1}>
                  {e.course} · {e.time || '时间待定'}
                  {e.location ? ` · ${e.location}` : ''}
                </Text>
              ))}
            </Card>
          </View>
        ) : null}

        {courses.length === 0 ? (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.xl }}>
            <Card>
              <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>课表还是空的</Text>
              <Text style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 6, lineHeight: 19 }}>
                可以手动添加课程，也可以先导入一份示例课表（动物医学专业大一课表）看看效果。
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                <PrimaryButton label="添加课程" icon="add" onPress={() => router.push('/course/edit')} style={{ flex: 1 }} />
                <Pressable
                  onPress={() => router.push('/settings')}
                  style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: t.surfaceAlt }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>导入示例</Text>
                </Pressable>
              </View>
            </Card>
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="information-circle-outline" size={13} color={t.textTertiary} />
              <Text style={{ fontSize: 11.5, color: t.textTertiary }}>
                长按课程快速编辑或删除；左右滑跟随手指切换周次
              </Text>
            </View>
          </View>
        )}
      </ScrollView>

      <Pressable
        onPress={() => router.push('/course/edit')}
        style={({ pressed }) => ({
          position: 'absolute',
          right: 18,
          bottom: 100,
          width: 52,
          height: 52,
          borderRadius: 20,
          backgroundColor: t.primary,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: '#04301B',
          shadowOpacity: 0.25,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Ionicons name="add" size={26} color={t.onPrimary} />
      </Pressable>
    </AppBackground>
  );
}

const navBtnSmall = {
  width: 30,
  height: 30,
  borderRadius: radius.pill,
  alignItems: 'center',
  justifyContent: 'center',
} as const;
