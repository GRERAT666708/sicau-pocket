import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { GlassSurface } from '@/components/Glass';
import { GuideCard } from '@/components/GuideCard';
import { AnimatedModalSheet, SwapText, useFrozenValue, useReducedMotion } from '@/components/motion';
import { ScheduleShareModal } from '@/components/ScheduleShareModal';
import { Badge, Card, GhostButton, PrimaryButton } from '@/components/UIKit';
import { courseColors, coursePalette, radius, spacing } from '@/constants/theme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { triggerHaptic } from '@/lib/haptics';
import { dayIndex, fmtHM, formatMD, inferCurrentTerm, isoDate, nowMinutes, weekDates, weekNumber } from '@/lib/date';
import {
  examDaysLeft,
  examWeekRange,
  formatExamUrgency,
  getUpcomingExams,
  mapExamToPeriodSpan,
  parseExamWindow,
  useExams,
  type ExamItem,
  type ExamWindow,
} from '@/lib/exams';
import { shareSingleExamIcs } from '@/lib/ics';
import { PERIODS, PERIOD_GROUPS, periodEnd, periodStart, toMinutes } from '@/lib/periods';
import { mergeEntries, slotSpan } from '@/lib/schedule';
import {
  buildCourseColorMap,
  clampTotalWeeks,
  dedupeOffWeekSlots,
  filterScheduleForExams,
  formatRoomLabel,
  isSlotOngoing,
} from '@/lib/scheduleVisual';
import { sicauAcademic } from '@/lib/sicauAcademic';
import { actions, currentWeek, getState, useAppState } from '@/lib/store';
import { groupParsedSlots, toCourses } from '@/lib/timetable';
import type { Course } from '@/lib/types';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/hooks/useTheme';

const COL_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 把当天分钟数线性映射到课表网格的 Y 像素坐标（含课间插值） */
function currentTimeY(minutes: number, rowH: number): number | null {
  const firstStart = toMinutes(PERIODS[0].start);
  const lastEnd = toMinutes(PERIODS[PERIODS.length - 1].end);
  if (minutes < firstStart - 20 || minutes > lastEnd + 20) return null;
  if (minutes <= firstStart) return 2;
  if (minutes >= lastEnd) return PERIODS.length * rowH - 2;

  for (let i = 0; i < PERIODS.length; i += 1) {
    const ps = toMinutes(PERIODS[i].start);
    const pe = toMinutes(PERIODS[i].end);
    if (minutes >= ps && minutes <= pe) {
      return i * rowH + ((minutes - ps) / Math.max(1, pe - ps)) * rowH;
    }
    if (i + 1 < PERIODS.length) {
      const nextStart = toMinutes(PERIODS[i + 1].start);
      if (minutes > pe && minutes < nextStart) {
        return (i + 1) * rowH;
      }
    }
  }
  return null;
}

type PlacedExam = { exam: ExamItem; window: ExamWindow; day: number; start: number; end: number };

export default function ScheduleScreen() {
  const t = useTheme();
  const layout = useLayout();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();

  const isWide = layout.isWide;
  const isLandscapeWide = layout.isLandscapeWide;
  const timeCol = isWide ? 48 : 32;
  const groupCol = isWide ? 22 : 12;
  const headerH = isWide ? (isLandscapeWide ? 46 : 48) : 48;
  const rowH = isLandscapeWide ? 64 : isWide ? 74 : 70;
  const gridPadX = isWide ? 14 : 0;

  const { settings, courses } = useAppState();
  const colorMap = useMemo(() => buildCourseColorMap(courses, coursePalette.length), [courses]);
  const { items: examItems } = useExams();
  const authUser = useSicauAuthUser();
  const reduced = useReducedMotion();
  const [syncing, setSyncing] = useState(false);
  const [syncHint, setSyncHint] = useState<string | null>(null);
  const [selectedExam, setSelectedExam] = useState<{ exam: ExamItem; window: ExamWindow } | null>(null);
  const displayExam = useFrozenValue(selectedExam, Boolean(selectedExam));
  const [exportingExamIcs, setExportingExamIcs] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const [isFocused, setIsFocused] = useState(true);
  const [appActive, setAppActive] = useState(() => AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const [now, setNow] = useState(() => new Date());
  const refreshNow = useCallback(() => {
    setNow((prev) => {
      const next = new Date();
      return isoDate(next) === isoDate(prev) && nowMinutes(next) === nowMinutes(prev) ? prev : next;
    });
  }, []);
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      refreshNow();
      return () => setIsFocused(false);
    }, [refreshNow]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      const active = s === 'active';
      setAppActive(active);
      if (active) refreshNow();
    });
    return () => sub.remove();
  }, [refreshNow]);
  useEffect(() => {
    if (!isFocused || !appActive) return;
    refreshNow();
    const id = setInterval(refreshNow, 30_000);
    return () => clearInterval(id);
  }, [appActive, isFocused, refreshNow]);

  const safeTotalWeeks = clampTotalWeeks(settings.totalWeeks);
  const examRange = useMemo(() => examWeekRange(examItems, settings.termStart), [examItems, settings.termStart]);
  const maxWeek = Math.max(safeTotalWeeks, Math.min(30, examRange?.maxWeek ?? safeTotalWeeks));
  const weekList = useMemo(() => Array.from({ length: maxWeek }, (_, i) => i + 1), [maxWeek]);

  const rawWeek = currentWeek(settings, now);
  const thisWeek = Math.min(Math.max(rawWeek, 1), maxWeek);
  const [week, setWeek] = useState(thisWeek);
  const [weekDir, setWeekDir] = useState(1);
  const weekRef = useRef(week);
  weekRef.current = week;

  const pagerRef = useRef<FlatList<number>>(null);
  const [pagerW, setPagerW] = useState(() => Math.max(200, winW - timeCol - groupCol - gridPadX * 2));
  const colW = pagerW / 7;
  const scrollX = useSharedValue((thisWeek - 1) * pagerW);

  const headerShiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -scrollX.value }],
  }));

  const goWeek = useCallback(
    (next: number) => {
      const clamped = Math.min(Math.max(next, 1), maxWeek);
      if (clamped !== weekRef.current) setWeekDir(clamped > weekRef.current ? 1 : -1);
      triggerHaptic('selection');
      setWeek(clamped);
      pagerRef.current?.scrollToIndex({ index: clamped - 1, animated: true });
    },
    [maxWeek],
  );

  // 仅在切换学期时回到当前教学周，并重置标题切换方向
  useEffect(() => {
    setWeek(thisWeek);
    setWeekDir(1);
    weekRef.current = thisWeek;
    scrollX.value = (thisWeek - 1) * pagerW;
    const id = requestAnimationFrame(() => {
      pagerRef.current?.scrollToIndex({ index: thisWeek - 1, animated: false });
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.termStart]);

  // 旋转屏幕或分屏缩放改变宽度时，保持停留在用户当前浏览的周次（不跳回本周）
  useEffect(() => {
    const keepWeek = Math.min(Math.max(weekRef.current, 1), maxWeek);
    scrollX.value = (keepWeek - 1) * pagerW;
    const id = requestAnimationFrame(() => {
      pagerRef.current?.scrollToIndex({ index: keepWeek - 1, animated: false });
    });
    return () => cancelAnimationFrame(id);
  }, [maxWeek, pagerW, scrollX]);

  const handlePagerScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
    },
  });

  const getItemLayout = useCallback(
    (_data: ArrayLike<number> | null | undefined, index: number) => ({
      length: pagerW,
      offset: pagerW * index,
      index,
    }),
    [pagerW],
  );

  const handlePagerMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (pagerW <= 0) return;
      const idx = Math.round(e.nativeEvent.contentOffset.x / pagerW);
      const next = Math.min(Math.max(idx + 1, 1), maxWeek);
      if (next !== week) {
        setWeekDir(next > week ? 1 : -1);
        triggerHaptic('selection');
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
  const nowMin = nowMinutes(now);
  const nowLineY = currentTimeY(nowMin, rowH);

  // 预计算每周的课表块、非本周虚线块和表头日期，避免滑动/分钟更新时反复计算
  const headerWeeks = useMemo(
    () =>
      weekList.map((w) => ({
        week: w,
        dates: weekDates(settings.termStart, w).map((d) => ({
          dayNum: d.getDate(),
          isToday: isoDate(d) === todayIso,
        })),
      })),
    [settings.termStart, todayIso, weekList],
  );

  const weekDataByWeek = useMemo(() => {
    const map = new Map<
      number,
      {
        visibleBlocks: ReturnType<typeof mergeEntries>;
        dedupedOffWeek: Array<{ item: { course: Course; slot: Course['slots'][number] }; extraCount: number }>;
        weekExams: PlacedExam[];
      }
    >();
    const showOffWeek = settings.showOffWeek !== false;
    for (const w of weekList) {
      const weekEntries = courses.flatMap((c) =>
        c.slots.filter((s) => s.weeks.includes(w)).map((s) => ({ course: c, slot: s })),
      );
      const blocks = mergeEntries(weekEntries);
      const offWeek = courses.flatMap((c) =>
        c.slots.filter((s) => !s.weeks.includes(w)).map((s) => ({ course: c, slot: s })),
      );
      const weekExams = examsByWeek.get(w) ?? [];
      const { visibleBlocks, visibleOffWeek } = filterScheduleForExams(blocks, offWeek, weekExams, {
        showOffWeek,
      });
      map.set(w, {
        visibleBlocks,
        dedupedOffWeek: dedupeOffWeekSlots(visibleOffWeek),
        weekExams,
      });
    }
    return map;
  }, [courses, examsByWeek, settings.showOffWeek, weekList]);

  const handleLongPressCourse = useCallback(
    (course: Course) => {
      triggerHaptic('medium');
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
      actions.backfillProfile({
        name: res.detectedName ?? authUser.displayName,
        major: res.detectedMajor,
      });
      const latestCount = getState().courses.length;
      if (synced.length === 0 && latestCount > 0) {
        Alert.alert(
          '同步结果为空',
          `教务系统返回的 ${res.term || targetTerm} 学期没有课程。为避免误删，已保留你当前的 ${latestCount} 门课程。`,
          [
            { text: '保留现有课表', style: 'cancel' },
            {
              text: '仍然清空',
              style: 'destructive',
              onPress: () => {
                actions.replaceCourses([]);
                setSyncHint(`已清空（${res.term || targetTerm} 无课程）`);
              },
            },
          ],
        );
        return;
      }
      actions.replaceCourses(synced);
      setSyncHint(`已同步 ${res.term || targetTerm}（${synced.length} 门）`);
    } catch (err) {
      setSyncHint(err instanceof Error ? err.message : '同步失败，请稍后重试');
    } finally {
      setSyncing(false);
    }
  };

  const handleSelectExam = useCallback((exam: ExamItem, win: ExamWindow) => {
    triggerHaptic('selection');
    setSelectedExam({ exam, window: win });
  }, []);

  const handleOpenCourse = useCallback(
    (courseId: string) => {
      router.push(`/course/${courseId}`);
    },
    [router],
  );

  const isDark = t.scheme === 'dark';
  const gridActive = isFocused && appActive;

  const renderWeekPage = useCallback(
    ({ item: w }: { item: number }) => {
      const data = weekDataByWeek.get(w);
      if (!data) return null;
      return (
        <WeekPage
          w={w}
          visibleBlocks={data.visibleBlocks}
          dedupedOffWeek={data.dedupedOffWeek}
          weekExams={data.weekExams}
          isCurrentWeek={w === thisWeek}
          nowMin={w === thisWeek ? nowMin : -1}
          isActive={w === thisWeek && gridActive}
          today={today}
          pagerW={pagerW}
          colW={colW}
          rowH={rowH}
          isWide={isWide}
          isDark={isDark}
          reduced={reduced}
          colorMap={colorMap}
          scheme={t.scheme}
          borderColor={t.border}
          primaryColor={t.primary}
          textTertiary={t.textTertiary}
          examBg={t.examBg}
          examBorder={t.examBorder}
          examBadgeBg={t.examBadgeBg}
          examBadgeFg={t.examBadgeFg}
          examFg={t.examFg}
          onOpenCourse={handleOpenCourse}
          onLongPressCourse={handleLongPressCourse}
          onSelectExam={handleSelectExam}
        />
      );
    },
    [colW, colorMap, gridActive, handleLongPressCourse, handleOpenCourse, handleSelectExam, isDark, isWide, nowMin, pagerW, reduced, rowH, t.border, t.examBadgeBg, t.examBadgeFg, t.examBg, t.examBorder, t.examFg, t.primary, t.scheme, t.textTertiary, thisWeek, today, weekDataByWeek],
  );

  return (
    <AppBackground>
      <View style={{ paddingTop: insets.top + (isLandscapeWide ? 4 : 8), paddingHorizontal: isWide ? layout.pagePadding : spacing.lg }}>
        {isLandscapeWide ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 2 }}>
            <View style={{ flexShrink: 1 }}>
              <Text style={{ fontSize: 22, fontWeight: '700', color: t.text }}>课表</Text>
              <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 1 }} numberOfLines={1}>
                {settings.termName}
              </Text>
            </View>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                width: 390,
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
                <SwapText watchKey={week} direction={weekDir}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>第 {week} 周</Text>
                </SwapText>
                {week > safeTotalWeeks || currentWeekHasExams ? (
                  <View style={{ backgroundColor: t.dangerSoft, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '700', color: t.danger }}>考试周</Text>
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

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {week !== thisWeek ? (
                <Pressable
                  onPress={() => goWeek(thisWeek)}
                  style={{
                    height: 34,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 10,
                    borderRadius: radius.pill,
                    backgroundColor: t.primarySoft,
                  }}
                >
                  <Ionicons name="today-outline" size={13} color={t.primary} />
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.primary }}>本周</Text>
                </Pressable>
              ) : null}
              {nextExamWeek && nextExamWeek !== week ? (
                <Pressable
                  onPress={() => goWeek(nextExamWeek)}
                  style={{
                    height: 34,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 10,
                    borderRadius: radius.pill,
                    backgroundColor: t.dangerSoft,
                  }}
                >
                  <Ionicons name="document-text-outline" size={13} color={t.danger} />
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.danger }}>
                    考试周（{nextExamWeek}）
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void handleQuickSync()}
                style={{
                  height: 34,
                  paddingHorizontal: 11,
                  borderRadius: 12,
                  backgroundColor: t.primarySoft,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Ionicons name="sync-outline" size={15} color={t.primary} />
                {authUser ? (
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.primary }} />
                ) : null}
                <Text style={{ fontSize: 12, fontWeight: '600', color: t.primary }}>
                  {syncing ? '同步中' : authUser ? '同步' : '登录'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setShareModalOpen(true)}
                accessibilityLabel="分享或导入同学课表"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 12,
                  backgroundColor: t.surfaceAlt,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="share-outline" size={17} color={t.textSecondary} />
              </Pressable>
              <Pressable
                onPress={() => router.push('/settings')}
                style={{
                  width: 34,
                  height: 34,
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
        ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>课表</Text>
            <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>{settings.termName}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {isWide && week !== thisWeek ? (
              <Pressable
                onPress={() => goWeek(thisWeek)}
                style={{
                  height: 36,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 10,
                  borderRadius: radius.pill,
                  backgroundColor: t.primarySoft,
                }}
              >
                <Ionicons name="today-outline" size={13} color={t.primary} />
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.primary }}>回到本周</Text>
              </Pressable>
            ) : null}
            {isWide && nextExamWeek && nextExamWeek !== week ? (
              <Pressable
                onPress={() => goWeek(nextExamWeek)}
                style={{
                  height: 36,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 10,
                  borderRadius: radius.pill,
                  backgroundColor: t.dangerSoft,
                }}
              >
                <Ionicons name="document-text-outline" size={13} color={t.danger} />
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: t.danger }}>
                  跳到考试周（{nextExamWeek}）
                </Text>
              </Pressable>
            ) : null}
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
              {authUser ? (
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.primary }} />
              ) : null}
              <Text style={{ fontSize: 12, fontWeight: '600', color: t.primary }}>
                {syncing ? '同步中' : authUser ? '同步' : '登录'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setShareModalOpen(true)}
              accessibilityLabel="分享或导入同学课表"
              style={{
                width: 36,
                height: 36,
                borderRadius: 12,
                backgroundColor: t.surfaceAlt,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="share-outline" size={17} color={t.textSecondary} />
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
        )}
        {syncHint ? <Text style={{ fontSize: 11.5, color: t.primary, marginTop: 6 }}>{syncHint}</Text> : null}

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

        {!isLandscapeWide ? (
        <>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: isWide ? 'center' : 'stretch',
            width: isWide ? '100%' : undefined,
            maxWidth: isWide ? 520 : undefined,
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
            <SwapText watchKey={week} direction={weekDir}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>第 {week} 周</Text>
            </SwapText>
            {week > safeTotalWeeks || currentWeekHasExams ? (
              <View style={{ backgroundColor: t.dangerSoft, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                <Text style={{ fontSize: 9.5, fontWeight: '700', color: t.danger }}>考试周</Text>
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

        {!isWide ? (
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
                backgroundColor: t.dangerSoft,
              }}
            >
              <Ionicons name="document-text-outline" size={12} color={t.danger} />
              <Text style={{ fontSize: 11, fontWeight: '600', color: t.danger }}>
                跳到最近考试周（第 {nextExamWeek} 周）
              </Text>
            </Pressable>
          ) : null}
        </View>
        ) : null}
        </>
        ) : null}
      </View>

      {/* 吸顶星期与日期表头（跟随手指横向 1:1 滑动，竖向滚到晚上也不跑掉） */}
      <View
        style={{
          flexDirection: 'row',
          marginTop: isLandscapeWide ? 2 : 4,
          height: headerH,
          paddingHorizontal: gridPadX,
          borderBottomWidth: isWide ? StyleSheet.hairlineWidth : 0,
          borderBottomColor: t.border,
        }}
      >
        <View style={{ width: groupCol + timeCol }} />
        <View
          style={{ flex: 1, overflow: 'hidden' }}
          onLayout={(e) => {
            const w = Math.floor(e.nativeEvent.layout.width);
            if (w > 0 && Math.abs(w - pagerW) > 1) setPagerW(w);
          }}
        >
          <Animated.View style={[{ flexDirection: 'row', height: headerH }, headerShiftStyle]}>
            {headerWeeks.map(({ week: w, dates }) => (
              <View key={w} style={{ width: pagerW, flexDirection: 'row', paddingBottom: 6, alignItems: 'flex-end' }}>
                {dates.map((d, i) => {
                  const isToday = d.isToday;
                  return (
                    <View key={i} style={{ width: colW, alignItems: 'center', justifyContent: 'flex-end' }}>
                      <Text style={{ fontSize: isWide ? 11.5 : 9.5, color: isToday ? t.primary : t.textTertiary, fontWeight: isWide ? '600' : '400' }}>
                        {COL_LABELS[i] ?? ''}
                      </Text>
                      <View
                        style={{
                          marginTop: 3,
                          minWidth: isWide ? 24 : 20,
                          height: isWide ? 24 : 20,
                          paddingHorizontal: 4,
                          borderRadius: isWide ? 10 : 8,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isToday ? t.primary : 'transparent',
                        }}
                      >
                        <Text
                          style={{
                            fontSize: isWide ? 12 : 10.5,
                            fontWeight: isToday ? '700' : '500',
                            color: isToday ? t.onPrimary : t.textSecondary,
                          }}
                        >
                          {d.dayNum}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}
          </Animated.View>
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 130 }} showsVerticalScrollIndicator={false}>
        <View style={{ paddingHorizontal: gridPadX }}>
          <GuideCard
            id="schedule"
            icon="calendar-outline"
            title="看课表前先知道三件事"
            points={[
              '左右跟随手指平滑翻周，点「回到本周」一键弹回当前教学周',
              '正在上课的课程方块会以流动极光描边与轻柔缩放高亮，左侧圆点标示当前时刻',
              '第 19/20 周等考试周会自动扩展，纯考试周隐藏「非本周」虚线卡',
            ]}
          />
        </View>

        <View style={{ flexDirection: 'row', paddingHorizontal: gridPadX }}>
          {/* 左侧固定分组 + 节次时间栏 */}
          <View style={{ width: groupCol }}>
            {PERIOD_GROUPS.map((g) => (
              <View
                key={g.label}
                style={{
                  height: (g.to - g.from + 1) * rowH,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderTopWidth: g.from === 1 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: t.border,
                }}
              >
                <Text style={{ fontSize: isWide ? 10.5 : 9, color: t.textTertiary, lineHeight: isWide ? 13.5 : 11, textAlign: 'center' }}>
                  {g.label.split('').join('\n')}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ width: timeCol, position: 'relative' }}>
            {PERIODS.map((p) => (
              <View key={p.index} style={{ height: rowH, alignItems: 'center', paddingTop: 4 }}>
                <Text style={{ fontSize: isWide ? 12 : 10, fontWeight: '700', color: t.textTertiary }}>{p.index}</Text>
                <Text style={{ fontSize: isWide ? 9.5 : 7.5, color: t.textTertiary, marginTop: 3 }}>{p.start}</Text>
                <Text style={{ fontSize: isWide ? 9.5 : 7.5, color: t.textTertiary, marginTop: 1 }}>{p.end}</Text>
              </View>
            ))}
            {week === thisWeek && nowLineY !== null ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  right: 1,
                  top: nowLineY - 3,
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: t.primary,
                }}
              />
            ) : null}
          </View>

          {/* 右侧原生横向 pagingEnabled + UI 线程滚动同步表头 */}
          <Animated.FlatList
            ref={pagerRef as any}
            data={weekList}
            keyExtractor={(w) => String(w)}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            bounces={false}
            removeClippedSubviews={Platform.OS === 'android'}
            scrollEventThrottle={16}
            onScroll={handlePagerScroll}
            onMomentumScrollEnd={handlePagerMomentumEnd}
            initialScrollIndex={thisWeek - 1}
            initialNumToRender={3}
            maxToRenderPerBatch={3}
            windowSize={3}
            getItemLayout={getItemLayout}
            onScrollToIndexFailed={() => {}}
            renderItem={renderWeekPage}
            style={{ flex: 1 }}
          />
        </View>

        {unplacedExams.length > 0 ? (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.md }}>
            <Card onPress={() => router.push('/exams' as never)} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ backgroundColor: t.examBadgeBg, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: t.examBadgeFg }}>考</Text>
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

      {/* 底部柔和轻量渐变遮罩：保留足够透明度让课表色彩穿过液态玻璃底栏产生真实折射 */}
      <LinearGradient
        pointerEvents="none"
        colors={[`${t.bgGradient[2]}00`, `${t.bgGradient[2]}40`, `${t.bgGradient[2]}78`]}
        locations={[0, 0.6, 1]}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: insets.bottom + 72,
        }}
      />

      <Pressable
        onPress={() => router.push('/course/edit')}
        style={({ pressed }) => ({
          position: 'absolute',
          right: isWide ? 28 : 18,
          bottom: isWide ? Math.max(insets.bottom + 14, 24) : 100,
          width: isWide ? 56 : 52,
          height: isWide ? 56 : 52,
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

      <AnimatedModalSheet
        visible={Boolean(selectedExam)}
        onClose={() => setSelectedExam(null)}
        placement={isWide ? 'center' : 'bottom'}
        maxWidth={460}
        backdropColor="rgba(6, 14, 11, 0.52)"
        backdropStyle={{
          paddingHorizontal: isWide ? 24 : spacing.md,
          paddingBottom: isWide ? 0 : Math.max(insets.bottom, spacing.lg),
        }}
      >
            {displayExam ? (
              <GlassSurface strong radiusValue={radius.xl} contentStyle={{ padding: spacing.lg, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ backgroundColor: t.examBadgeBg, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: t.examBadgeFg }}>
                      {displayExam.exam.isResit ? '缓补考' : '正考'}
                    </Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: t.text }} numberOfLines={2}>
                    {displayExam.exam.course}
                  </Text>
                  <Badge
                    text={formatExamUrgency(
                      displayExam.window,
                      examDaysLeft(displayExam.window.dateISO, now),
                      now.getTime(),
                    )}
                    tone={examDaysLeft(displayExam.window.dateISO, now) <= 2 ? 'warn' : 'primary'}
                  />
                </View>

                <View style={{ gap: 6, paddingVertical: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="time-outline" size={15} color={t.textSecondary} />
                    <Text style={{ fontSize: 13.5, color: t.text }}>
                      {displayExam.exam.time || `${displayExam.window.dateISO} ${fmtHM(displayExam.window.startMinutes)}-${fmtHM(displayExam.window.endMinutes)}`}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="location-outline" size={15} color={t.textSecondary} />
                    <Text style={{ fontSize: 13.5, color: t.text }}>
                      {[displayExam.exam.location || '地点待定', displayExam.exam.seat ? `座位号 ${displayExam.exam.seat}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {displayExam.exam.teacher ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="person-outline" size={15} color={t.textSecondary} />
                      <Text style={{ fontSize: 13, color: t.textSecondary }}>教师：{displayExam.exam.teacher}</Text>
                    </View>
                  ) : null}
                  {displayExam.exam.note ? (
                    <Text style={{ fontSize: 12, color: t.textTertiary, lineHeight: 18 }}>备注：{displayExam.exam.note}</Text>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton
                      label={exportingExamIcs ? '导出中…' : '加入日历'}
                      icon="calendar-outline"
                      disabled={exportingExamIcs}
                      onPress={() => {
                        const target = displayExam.exam;
                        setExportingExamIcs(true);
                        void shareSingleExamIcs(target).finally(() => setExportingExamIcs(false));
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <GhostButton
                      label="全部考试"
                      icon="list-outline"
                      onPress={() => {
                        setSelectedExam(null);
                        router.push('/exams' as never);
                      }}
                    />
                  </View>
                </View>
              </GlassSurface>
            ) : null}
      </AnimatedModalSheet>

      <ScheduleShareModal
        visible={shareModalOpen}
        initialTab="share"
        onClose={() => setShareModalOpen(false)}
        onImported={(msg) => setSyncHint(msg)}
      />
    </AppBackground>
  );
}

const WeekPage = React.memo(function WeekPageInner({
  visibleBlocks,
  dedupedOffWeek,
  weekExams,
  isCurrentWeek,
  nowMin,
  isActive,
  today,
  pagerW,
  colW,
  rowH,
  isWide,
  isDark,
  reduced,
  colorMap,
  scheme,
  borderColor,
  primaryColor,
  textTertiary,
  examBg,
  examBorder,
  examBadgeBg,
  examBadgeFg,
  examFg,
  onOpenCourse,
  onLongPressCourse,
  onSelectExam,
}: {
  w: number;
  visibleBlocks: ReturnType<typeof mergeEntries>;
  dedupedOffWeek: Array<{ item: { course: Course; slot: Course['slots'][number] }; extraCount: number }>;
  weekExams: PlacedExam[];
  isCurrentWeek: boolean;
  nowMin: number;
  isActive: boolean;
  today: number;
  pagerW: number;
  colW: number;
  rowH: number;
  isWide: boolean;
  isDark: boolean;
  reduced: boolean;
  colorMap: Map<string, number>;
  scheme: 'light' | 'dark';
  borderColor: string;
  primaryColor: string;
  textTertiary: string;
  examBg: string;
  examBorder: string;
  examBadgeBg: string;
  examBadgeFg: string;
  examFg: string;
  onOpenCourse: (courseId: string) => void;
  onLongPressCourse: (course: Course) => void;
  onSelectExam: (exam: ExamItem, win: ExamWindow) => void;
}) {
  return (
    <View style={{ width: pagerW, height: PERIODS.length * rowH, position: 'relative' }}>
      {PERIODS.map((p, i) => (
        <View
          key={p.index}
          style={{
            position: 'absolute',
            top: i * rowH,
            left: 0,
            right: 0,
            height: rowH,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: i % 4 === 0 ? borderColor : `${borderColor}99`,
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
              borderLeftColor: i === 0 ? 'transparent' : `${borderColor}80`,
              backgroundColor: isCurrentWeek && i + 1 === today ? `${primaryColor}0D` : 'transparent',
            }}
          />
        ))}
      </View>

      {dedupedOffWeek.map(({ item: { course, slot }, extraCount }) => {
        const { top, span } = slotSpan(slot.start, slot.end);
        return (
          <View
            key={`off-${slot.id}`}
            style={{
              position: 'absolute',
              top: top * rowH + 3,
              height: span * rowH - 6,
              left: (slot.day - 1) * colW + (isWide ? 4 : 2),
              width: colW - (isWide ? 8 : 4),
              borderRadius: isWide ? 12 : 10,
              paddingHorizontal: isWide ? 10 : 3.5,
              paddingVertical: isWide ? 8 : 5,
              overflow: 'hidden',
              backgroundColor: isDark ? 'rgba(22,34,30,0.48)' : 'rgba(235,241,238,0.58)',
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: `${borderColor}99`,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
              <Text style={{ fontSize: isWide ? 10 : 8.5, fontWeight: '600', color: textTertiary, opacity: 0.85 }}>
                非本周
              </Text>
              {extraCount > 0 ? (
                <Text style={{ fontSize: isWide ? 9.5 : 8, fontWeight: '700', color: textTertiary, opacity: 0.78 }}>
                  +{extraCount}
                </Text>
              ) : null}
            </View>
            <Text
              style={{
                fontSize: isWide ? 12 : 9.5,
                lineHeight: isWide ? 16 : 12.5,
                color: textTertiary,
                opacity: 0.85,
                marginTop: isWide ? 4 : 3,
              }}
              numberOfLines={span > 1 ? 4 : 1}
            >
              {course.name}
            </Text>
          </View>
        );
      })}

      {visibleBlocks.map(({ course, slot }) => {
        const { top, span } = slotSpan(slot.start, slot.end);
        const c = courseColors(colorMap.get(course.id) ?? course.colorIndex, scheme);
        const roomText = formatRoomLabel(slot.room ?? course.room);
        const teacherText = (course.teacher ?? '').trim();
        const timeRange = `${fmtHM(periodStart(slot.start))}–${fmtHM(periodEnd(slot.end))}`;
        const ongoing =
          nowMin >= 0 &&
          isSlotOngoing({
            isCurrentWeek,
            slotDay: slot.day,
            todayDay: today,
            startMin: periodStart(slot.start),
            endMin: periodEnd(slot.end),
            nowMin,
          });
        if (ongoing) {
          return (
            <OngoingCourseBlock
              key={slot.id}
              top={top * rowH + 3}
              height={span * rowH - 6}
              left={(slot.day - 1) * colW + (isWide ? 4 : 3)}
              width={colW - (isWide ? 8 : 6)}
              bg={c.bg}
              fg={c.fg}
              isDark={isDark}
              isWide={isWide}
              isActive={isActive}
              name={course.name}
              roomText={roomText}
              teacherText={teacherText}
              timeRange={timeRange}
              span={span}
              reduced={reduced}
              onPress={() => onOpenCourse(course.id)}
              onLongPress={() => onLongPressCourse(course)}
            />
          );
        }
        if (isWide) {
          return (
            <Pressable
              key={slot.id}
              onPress={() => onOpenCourse(course.id)}
              onLongPress={() => onLongPressCourse(course)}
              delayLongPress={280}
              style={({ pressed }) => ({
                position: 'absolute',
                zIndex: 1,
                top: top * rowH + 3,
                height: span * rowH - 6,
                left: (slot.day - 1) * colW + 4,
                width: colW - 8,
                backgroundColor: c.bg,
                borderRadius: 12,
                paddingLeft: 15,
                paddingRight: 9,
                paddingVertical: 8,
                overflow: 'hidden',
                opacity: pressed ? 0.85 : 1,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: `${c.fg}2E`,
                justifyContent: span > 1 ? 'space-between' : 'flex-start',
                transform: [{ scale: pressed ? 0.975 : 1 }],
              })}
            >
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 6,
                  top: 9,
                  bottom: 9,
                  width: 3.5,
                  borderRadius: 2,
                  backgroundColor: c.fg,
                }}
              />
              <Text
                style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: c.fg }}
                numberOfLines={span > 1 ? 3 : 1}
              >
                {course.name}
              </Text>
              {span > 1 ? (
                <View style={{ gap: 2.5 }}>
                  {roomText ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                      <Ionicons name="location-outline" size={11.5} color={c.fg} style={{ opacity: 0.78 }} />
                      <Text style={{ fontSize: 11.5, lineHeight: 14.5, color: c.fg, opacity: 0.88, flex: 1 }} numberOfLines={1}>
                        {roomText}
                      </Text>
                    </View>
                  ) : null}
                  {teacherText ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                      <Ionicons name="person-outline" size={11.5} color={c.fg} style={{ opacity: 0.74 }} />
                      <Text style={{ fontSize: 11, lineHeight: 14, color: c.fg, opacity: 0.8, flex: 1 }} numberOfLines={1}>
                        {teacherText}
                      </Text>
                    </View>
                  ) : null}
                  <Text style={{ fontSize: 10.5, lineHeight: 13, color: c.fg, opacity: 0.65, fontVariant: ['tabular-nums'], marginTop: 1 }} numberOfLines={1}>
                    {timeRange}
                  </Text>
                </View>
              ) : roomText ? (
                <Text style={{ fontSize: 10.5, lineHeight: 13.5, color: c.fg, opacity: 0.84, marginTop: 2 }} numberOfLines={1}>
                  {roomText}
                </Text>
              ) : null}
            </Pressable>
          );
        }
        return (
          <Pressable
            key={slot.id}
            onPress={() => onOpenCourse(course.id)}
            onLongPress={() => onLongPressCourse(course)}
            delayLongPress={280}
            style={({ pressed }) => ({
              position: 'absolute',
              zIndex: 1,
              top: top * rowH + 3,
              height: span * rowH - 6,
              left: (slot.day - 1) * colW + 3,
              width: colW - 6,
              backgroundColor: c.bg,
              borderRadius: 10,
              paddingHorizontal: 3.5,
              paddingVertical: 5,
              overflow: 'hidden',
              opacity: pressed ? 0.85 : 1,
              borderLeftWidth: 2,
              borderLeftColor: c.fg,
              transform: [{ scale: pressed ? 0.965 : 1 }],
            })}
          >
            <Text
              style={{ fontSize: 10.5, lineHeight: 13.5, fontWeight: '700', color: c.fg }}
              numberOfLines={span > 1 ? 3 : 1}
            >
              {course.name}
            </Text>
            {roomText ? (
              <Text
                style={{ fontSize: 8.5, lineHeight: 11, color: c.fg, opacity: 0.86, marginTop: 2 }}
                numberOfLines={span > 1 ? 2 : 1}
              >
                {roomText}
              </Text>
            ) : null}
            {teacherText ? (
              <Text
                style={{ fontSize: 8.5, lineHeight: 11, color: c.fg, opacity: 0.78, marginTop: 1 }}
                numberOfLines={1}
              >
                {teacherText}
              </Text>
            ) : null}
          </Pressable>
        );
      })}

      {weekExams.map(({ exam, window: win, day, start, end }) => {
        const { top, span } = slotSpan(start, end);
        const timeText = `${fmtHM(win.startMinutes)}-${fmtHM(win.endMinutes)}`;
        const locText = [formatRoomLabel(exam.location), exam.seat ? `座${exam.seat}` : ''].filter(Boolean).join('·');
        return (
          <View
            key={`exam-${exam.id}`}
            style={{
              position: 'absolute',
              zIndex: 10,
              top: top * rowH + 3,
              height: span * rowH - 6,
              left: (day - 1) * colW + (isWide ? 4 : 2),
              width: colW - (isWide ? 8 : 4),
              borderRadius: isWide ? 12 : 10,
              backgroundColor: examBg,
              shadowColor: isDark ? '#000000' : examBorder,
              shadowOpacity: isDark ? 0.42 : 0.16,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
              elevation: 3,
            }}
          >
            <Pressable
              onPress={() => onSelectExam(exam, win)}
              style={({ pressed }) => ({
                flex: 1,
                backgroundColor: examBg,
                borderRadius: isWide ? 12 : 10,
                paddingLeft: isWide ? 15 : 3.5,
                paddingRight: isWide ? 9 : 3.5,
                paddingVertical: isWide ? 8 : 5,
                overflow: 'hidden',
                opacity: pressed ? 0.84 : 1,
                borderWidth: isWide ? StyleSheet.hairlineWidth : 1,
                borderColor: examBorder,
                borderLeftWidth: isWide ? StyleSheet.hairlineWidth : 3,
                borderLeftColor: examBorder,
                justifyContent: isWide && span > 1 ? 'space-between' : 'flex-start',
              })}
            >
              {isWide ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: 6,
                    top: 9,
                    bottom: 9,
                    width: 3.5,
                    borderRadius: 2,
                    backgroundColor: examBorder,
                  }}
                />
              ) : null}
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <View style={{ backgroundColor: examBadgeBg, borderRadius: 4, paddingHorizontal: isWide ? 5 : 3, paddingVertical: 1 }}>
                    <Text style={{ fontSize: isWide ? 9.5 : 8, fontWeight: '700', color: examBadgeFg }}>考</Text>
                  </View>
                  {exam.isResit ? (
                    <Text style={{ fontSize: isWide ? 9.5 : 8.5, fontWeight: '700', color: examFg }}>补</Text>
                  ) : null}
                </View>
                <Text
                  style={{ fontSize: isWide ? 13 : 10, lineHeight: isWide ? 17 : 13, fontWeight: '700', color: examFg, marginTop: isWide ? 5 : 2.5 }}
                  numberOfLines={span > 1 ? 3 : 1}
                >
                  {exam.course}
                </Text>
              </View>
              <View style={{ gap: 1.5 }}>
                <Text style={{ fontSize: isWide ? 10.5 : 8, lineHeight: isWide ? 13.5 : 10.5, color: examFg, opacity: 0.9, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                  {timeText}
                </Text>
                {locText ? (
                  <Text style={{ fontSize: isWide ? 10.5 : 8, lineHeight: isWide ? 13.5 : 10.5, color: examFg, opacity: 0.84 }} numberOfLines={span > 1 ? 2 : 1}>
                    {locText}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
});

const AURORA_DARK = ['#38BDF8', '#6366F1', '#C084FC', '#F472B6', '#FB923C', '#2DD4BF', '#38BDF8'] as const;
const AURORA_LIGHT = ['#0EA5E9', '#6366F1', '#A855F7', '#EC4899', '#F59E0B', '#14B8A6', '#0EA5E9'] as const;

function OngoingCourseBlock({
  top,
  height,
  left,
  width,
  bg,
  fg,
  isDark,
  isWide,
  isActive,
  name,
  roomText,
  teacherText,
  timeRange,
  span,
  reduced,
  onPress,
  onLongPress,
}: {
  top: number;
  height: number;
  left: number;
  width: number;
  bg: string;
  fg: string;
  isDark: boolean;
  isWide: boolean;
  isActive: boolean;
  name: string;
  roomText: string;
  teacherText: string;
  timeRange: string;
  span: number;
  reduced: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const spin = useSharedValue(0);
  const breath = useSharedValue(0);

  useEffect(() => {
    if (reduced || !isActive) {
      cancelAnimation(spin);
      cancelAnimation(breath);
      if (reduced) {
        spin.value = 0;
        breath.value = 0;
      }
      return;
    }
    spin.value = withRepeat(
      withTiming(1, { duration: 3800, easing: Easing.linear }),
      -1,
      false,
    );
    breath.value = withRepeat(
      withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => {
      cancelAnimation(spin);
      cancelAnimation(breath);
    };
  }, [breath, isActive, reduced, spin]);

  const diag = Math.ceil(Math.hypot(width, height)) + 8;
  const auroraColors = isDark ? AURORA_DARK : AURORA_LIGHT;
  const borderPad = 2.4;

  // 仅驱动 GPU transform，不逐帧动画化 shadowOpacity，显著降低离屏阴影重绘功耗
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1.04 : 1.04 + 0.03 * breath.value }],
  }));

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value * 360}deg` }],
  }));

  const dotStyle = useAnimatedStyle(() => ({
    opacity: reduced ? 1 : 0.55 + 0.45 * breath.value,
    transform: [{ scale: reduced ? 1 : 0.85 + 0.3 * breath.value }],
  }));

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          zIndex: 8,
          top,
          height,
          left,
          width,
          borderRadius: 11,
          shadowColor: isDark ? '#8B5CF6' : '#6366F1',
          shadowOpacity: isDark ? 0.46 : 0.22,
          shadowRadius: isDark ? 12 : 9,
          shadowOffset: { width: 0, height: 2 },
          elevation: 8,
        },
        animStyle,
      ]}
    >
      <View
        style={{
          flex: 1,
          borderRadius: 11,
          padding: borderPad,
          overflow: 'hidden',
          backgroundColor: isDark ? '#312E81' : '#818CF8',
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              width: diag,
              height: diag,
              left: (width - diag) / 2,
              top: (height - diag) / 2,
            },
            spinStyle,
          ]}
        >
          <LinearGradient
            colors={auroraColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ width: diag, height: diag }}
          />
        </Animated.View>

        <Pressable
          onPress={onPress}
          onLongPress={onLongPress}
          delayLongPress={280}
          style={({ pressed }) => ({
            flex: 1,
            backgroundColor: bg,
            borderRadius: isWide ? 10 : 8.6,
            paddingHorizontal: isWide ? 10 : 3.5,
            paddingVertical: isWide ? 7 : 4.5,
            justifyContent: isWide && span > 1 ? 'space-between' : 'flex-start',
            overflow: 'hidden',
            opacity: pressed ? 0.9 : 1,
          })}
        >
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: isWide ? 4 : 3, marginBottom: isWide ? 3 : 1.5 }}>
              <Animated.View
                style={[
                  {
                    width: isWide ? 6 : 5,
                    height: isWide ? 6 : 5,
                    borderRadius: isWide ? 3 : 2.5,
                    backgroundColor: isDark ? '#7DD3FC' : '#0284C7',
                  },
                  dotStyle,
                ]}
              />
              <Text style={{ fontSize: isWide ? 10 : 7.5, fontWeight: '800', color: fg, opacity: 0.9 }} numberOfLines={1}>
                上课中
              </Text>
            </View>
            <Text
              style={{ fontSize: isWide ? 13.5 : 10.5, lineHeight: isWide ? 17.5 : 13.5, fontWeight: '800', color: fg }}
              numberOfLines={span > 1 ? 3 : 1}
            >
              {name}
            </Text>
          </View>
          <View style={{ gap: isWide ? 2 : 1 }}>
            {roomText ? (
              <Text
                style={{ fontSize: isWide ? 11 : 8.5, lineHeight: isWide ? 14 : 11, color: fg, opacity: 0.88 }}
                numberOfLines={span > 1 ? 1 : 1}
              >
                {roomText}
              </Text>
            ) : null}
            {teacherText ? (
              <Text style={{ fontSize: isWide ? 10.5 : 8.5, lineHeight: isWide ? 13.5 : 11, color: fg, opacity: 0.8 }} numberOfLines={1}>
                {teacherText}
              </Text>
            ) : null}
            {isWide && span > 1 ? (
              <Text style={{ fontSize: 10, lineHeight: 13, color: fg, opacity: 0.68, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                {timeRange}
              </Text>
            ) : null}
          </View>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const navBtnSmall = {
  width: 30,
  height: 30,
  borderRadius: radius.pill,
  alignItems: 'center',
  justifyContent: 'center',
} as const;
