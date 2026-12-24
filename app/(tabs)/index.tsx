import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, AppState, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { GlassPressable } from '@/components/Glass';
import { Badge, Card, SectionTitle } from '@/components/UIKit';
import { GuideCard } from '@/components/GuideCard';
import { AnimatedProgressBar, Reveal } from '@/components/motion';
import { courseColors, coursePalette, radius, spacing } from '@/constants/theme';
import { addDays, formatCN, formatMD, greeting, dayIndex, isoDate, nowMinutes, weekdayCN, fmtHM } from '@/lib/date';
import { periodEnd, periodStart, periodRangeText } from '@/lib/periods';
import { currentWeek, todayCourses, useAppState } from '@/lib/store';
import { effectiveCampus } from '@/lib/campusState';
import { statusNow } from '@/lib/schedule';
import { buildCourseColorMap, clampTotalWeeks, formatRoomLabel } from '@/lib/scheduleVisual';
import { focusSummary, todaySessions } from '@/lib/stats';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/hooks/useTheme';
import { loadEcard, type EcardBinding } from '@/lib/ecard';
import { formatExamUrgency, getUpcomingExams, useExams } from '@/lib/exams';

const QUICK = [
  { key: 'focus', label: '开始专注', icon: 'timer-outline' as const, color: '#2E8B6E', darkColor: '#6ED1AE', iconSize: 19 },
  { key: 'classroom', label: '空教室', icon: 'school-outline' as const, color: '#3E3A99', darkColor: '#ABA7FF', iconSize: 21 },
  { key: 'exams', label: '考试', icon: 'document-text-outline' as const, color: '#B4532A', darkColor: '#FF9E7A', iconSize: 19 },
  { key: 'electricity', label: '电费', icon: 'flash-outline' as const, color: '#B66A1E', darkColor: '#F0B06A', iconSize: 17 },
];

export default function TodayScreen() {
  const t = useTheme();
  const layout = useLayout();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isWide = layout.isWide;
  const { settings, courses, sessions, user } = useAppState();
  const { items: examItems } = useExams();
  const [now, setNow] = useState(() => new Date());
  const [ecard, setEcard] = useState<EcardBinding | null>(null);
  const [headerH, setHeaderH] = useState(300);
  const scrollY = React.useRef(new Animated.Value(0)).current;
  // 头部跟着页面走，但只走 45% 的距离 —— 形成视差
  const headerShift = scrollY.interpolate({
    inputRange: [0, 320],
    outputRange: [0, -116],
    extrapolate: 'clamp',
  });
  // 头部文字在往上走的同时淡出，避免和卡片/状态栏挤在一起
  const headerTextFade = scrollY.interpolate({
    inputRange: [0, 95],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  useFocusEffect(
    useCallback(() => {
      loadEcard()
        .then((b) => setEcard(b))
        .catch(() => {});
    }, []),
  );

  const [isFocused, setIsFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, []),
  );
  const [appActive, setAppActive] = useState(() => AppState.currentState !== 'background' && AppState.currentState !== 'inactive');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const active = next === 'active';
      setAppActive(active);
      if (active) setNow(new Date());
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!isFocused || !appActive) return;
    setNow(new Date());
    const id = setInterval(() => {
      setNow((prev) => {
        const next = new Date();
        return isoDate(next) === isoDate(prev) && nowMinutes(next) === nowMinutes(prev) ? prev : next;
      });
    }, 30_000);
    return () => clearInterval(id);
  }, [appActive, isFocused]);

  const week = currentWeek(settings, now);
  const colorMap = useMemo(() => buildCourseColorMap(courses, coursePalette.length), [courses]);
  const safeTotalWeeks = clampTotalWeeks(settings.totalWeeks);
  const weekProgress = Math.min(1, Math.max(0, week / Math.max(1, safeTotalWeeks)));
  const today = dayIndex(now);
  const entries = useMemo(() => todayCourses(courses, today, week), [courses, today, week]);
  const totalPeriods = entries.reduce((sum, e) => sum + (e.slot.end - e.slot.start + 1), 0);

  const tomorrowDate = useMemo(() => addDays(now, 1), [now]);
  const tomorrowWeek = currentWeek(settings, tomorrowDate);
  const tomorrowDay = dayIndex(tomorrowDate);
  const tomorrowEntries = useMemo(
    () => todayCourses(courses, tomorrowDay, tomorrowWeek),
    [courses, tomorrowDay, tomorrowWeek],
  );
  const tomorrowPeriods = tomorrowEntries.reduce((sum, e) => sum + (e.slot.end - e.slot.start + 1), 0);

  const status = useMemo(() => statusNow(entries, nowMinutes(now)), [entries, now]);
  const stats = useMemo(() => focusSummary(sessions), [sessions]);
  const todayList = useMemo(() => todaySessions(sessions), [sessions]);
  const todayMinutes = stats.todayMinutes;

  const campus = effectiveCampus(settings);
  const upcomingExams = useMemo(() => getUpcomingExams(examItems, now.getTime(), 45).slice(0, 3), [examItems, now]);
  const nextExam = upcomingExams[0] ?? null;

  return (
    <AppBackground>
      <Animated.View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (Math.abs(h - headerH) > 1) setHeaderH(h);
        }}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          transform: [{ translateY: headerShift }],
        }}
      >
      <View
        style={{
          paddingTop: insets.top + 14,
          paddingHorizontal: isWide ? layout.pagePadding : 18,
          paddingBottom: 68,
        }}
      >
        <LinearGradient
          colors={
            t.scheme === 'dark'
              ? ['rgba(107,196,166,0.18)', 'rgba(107,196,166,0.06)', 'rgba(107,196,166,0)']
              : ['rgba(46,139,110,0.15)', 'rgba(46,139,110,0.05)', 'rgba(46,139,110,0)']
          }
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <Animated.View
          style={{
            opacity: headerTextFade,
            width: '100%',
            maxWidth: layout.dashboardMaxWidth,
            alignSelf: 'center',
          }}
        >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Image
              source={require('../../assets/images/icon-ui.png')}
              style={{ width: 28, height: 28, borderRadius: 8 }}
              resizeMode="cover"
            />
            <Text style={{ color: t.textSecondary, fontSize: 13.5, fontWeight: '600', letterSpacing: 0.4 }}>
              泥龙课表
            </Text>
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 99,
              backgroundColor: t.primarySoft,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: `${t.primary}22`,
            }}
          >
            <Ionicons name="location" size={11} color={t.primary} />
            <Text style={{ color: t.primary, fontSize: 11.5, fontWeight: '600' }}>{campus}校区</Text>
          </View>
        </View>

        <View>
          <Text style={{ color: t.text, fontSize: 24, fontWeight: '700', marginTop: 18, letterSpacing: 0.2 }}>
            {greeting(now)}，{settings.userName || user?.name ? `${settings.userName || user?.name}同学` : '同学'}
          </Text>
          <Text style={{ color: t.textTertiary, fontSize: 12.5, marginTop: 6 }}>
            {formatCN(now)} {weekdayCN(now)} · 第 {week} 教学周
          </Text>
        </View>
        </Animated.View>
      </View>
      </Animated.View>

      <Animated.ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: Math.max(80, headerH - 42),
          paddingHorizontal: isWide ? layout.pagePadding : spacing.lg,
          paddingBottom: 130,
        }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ width: '100%', maxWidth: layout.dashboardMaxWidth, alignSelf: 'center' }}>
        <Reveal index={0}>
        <GuideCard
          id="today"
          icon="sunny-outline"
          title="今天这一页能干什么"
          points={[
            '上面那张卡是「现在在干什么」：正在上课会显示进度条和还剩几分钟',
            '没课时段会提示下一节课还有多久，点「课间专注一会儿」能顺手记一段',
            '课表不准就去「课表 → 导入」，第一次用建议先导入自己的教务课表',
          ]}
        />
        </Reveal>
        <View style={isWide ? { flexDirection: 'row', alignItems: 'flex-start', gap: 22 } : undefined}>
        <View style={isWide ? { flex: 0.92 } : undefined}>
        <Reveal index={1}>
        <Card style={{ padding: 18 }}>
          {status.kind === 'class' ? (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Badge text="正在上课" tone="primary" />
                <Text style={{ fontSize: 12, color: t.textTertiary }}>距下课 {status.leftMinutes} 分钟</Text>
              </View>
              <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 12 }}>{status.entry.course.name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="time-outline" size={13} color={t.textSecondary} />
                  <Text style={{ fontSize: 12.5, color: t.textSecondary }}>
                    {periodRangeText(status.entry.slot.start, status.entry.slot.end)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name="location-outline" size={13} color={t.textSecondary} />
                  <Text style={{ fontSize: 12.5, color: t.textSecondary }}>
                    {formatRoomLabel(status.entry.slot.room ?? status.entry.course.room) || '地点待定'}
                  </Text>
                </View>
              </View>
              <AnimatedProgressBar
                progress={status.progress}
                height={6}
                trackColor={t.surfaceAlt}
                fillColor={t.primary}
                style={{ marginTop: 16 }}
              />
              <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 8 }}>
                已进行 {Math.round(status.progress * 100)}% · 还剩 {status.leftMinutes} 分钟
              </Text>
            </>
          ) : status.kind === 'break' ? (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Badge text="课间休息" tone="warn" />
                <Text style={{ fontSize: 12, color: t.textTertiary }}>{status.startInMinutes} 分钟后上课</Text>
              </View>
              <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 12 }}>{status.next.course.name}</Text>
              <Text style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 6 }}>
                {periodRangeText(status.next.slot.start, status.next.slot.end)} ·{' '}
                {formatRoomLabel(status.next.slot.room ?? status.next.course.room) || '地点待定'}
              </Text>
              <Pressable
                onPress={() => router.push('/focus')}
                style={{
                  marginTop: 14,
                  alignSelf: 'flex-start',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 99,
                  backgroundColor: t.primarySoft,
                }}
              >
                <Ionicons name="timer-outline" size={14} color={t.primary} />
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.primary }}>课间专注一会儿</Text>
              </Pressable>
            </>
          ) : status.kind === 'done' ? (
            <>
              <Badge text="今天的课已结束" />
              <Text style={{ fontSize: 18, fontWeight: '700', color: t.text, marginTop: 12 }}>今天辛苦了</Text>
              <Text style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 6 }}>
                今天共 {entries.length} 门课（{totalPeriods} 节）· 今日专注 {todayMinutes} 分钟
              </Text>
            </>
          ) : (
            <>
              <Badge text="今天没课" />
              <Text style={{ fontSize: 18, fontWeight: '700', color: t.text, marginTop: 12 }}>自由安排的一天</Text>
              <Text style={{ fontSize: 12.5, color: t.textSecondary, marginTop: 6 }}>
                可以去图书馆坐坐，或者把课表补全
              </Text>
              <Pressable
                onPress={() => router.push('/schedule')}
                style={{ marginTop: 12, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Text style={{ fontSize: 13, color: t.primary, fontWeight: '600' }}>去添加课程</Text>
                <Ionicons name="arrow-forward" size={13} color={t.primary} />
              </Pressable>
            </>
          )}
        </Card>
        </Reveal>

        <Reveal index={2}>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: spacing.lg }}>
          {QUICK.map((q) => {
            const tint = t.scheme === 'dark' ? q.darkColor : q.color;
            return (
            <GlassPressable
              key={q.key}
              onPress={() => {
                if (q.key === 'focus') router.push('/focus');
                else if (q.key === 'exams') router.push('/exams' as never);
                else if (q.key === 'electricity' || q.key === 'ecard') router.push('/ecard');
                else router.push(`/campus/${q.key}`);
              }}
              style={{ flex: 1 }}
              radiusValue={radius.md}
              intensity={18}
              contentStyle={{ paddingVertical: 14, alignItems: 'center', gap: 8 }}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: `${tint}22`,
                }}
              >
                <Ionicons name={q.icon} size={q.iconSize ?? 18} color={tint} />
              </View>
              <Text style={{ fontSize: 11.5, color: t.text, fontWeight: '500' }}>{q.label}</Text>
            </GlassPressable>
            );
          })}
        </View>


        </Reveal>

        {/* 近期考试倒计时卡片（最多展示 3 场，复用解析后的洁净日期与时间） */}
        {upcomingExams.length > 0 ? (
          <Reveal index={3}>
            <Card style={{ marginTop: spacing.lg, paddingVertical: 12, paddingHorizontal: 14, gap: 10 }}>
              <Pressable
                onPress={() => router.push('/exams' as never)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="document-text-outline" size={14} color={t.danger} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>近期考试</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                  <Text style={{ fontSize: 11.5, color: t.textTertiary }}>全部</Text>
                  <Ionicons name="chevron-forward" size={12} color={t.textTertiary} />
                </View>
              </Pressable>
              {upcomingExams.map((item, idx) => {
                const dateText = formatMD(new Date(item.window.startAt));
                const timeRange = `${fmtHM(item.window.startMinutes)}–${fmtHM(item.window.endMinutes)}`;
                const meta = [
                  `${dateText} ${timeRange}`,
                  formatRoomLabel(item.exam.location),
                  item.exam.seat ? `座${item.exam.seat}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <Pressable
                    key={item.exam.id}
                    onPress={() => router.push('/exams' as never)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      paddingTop: idx === 0 ? 0 : 10,
                      borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: t.border,
                      opacity: pressed ? 0.72 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: t.dangerSoft,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: t.danger }}>
                        {item.exam.isResit ? '补' : '考'}
                      </Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }} numberOfLines={1}>
                        {item.exam.course}
                      </Text>
                      <Text style={{ fontSize: 11, color: t.textSecondary, marginTop: 2, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                        {meta}
                      </Text>
                    </View>
                    <Badge
                      text={formatExamUrgency(item.window, item.daysLeft, now.getTime())}
                      tone={item.daysLeft <= 2 ? 'warn' : 'primary'}
                    />
                  </Pressable>
                );
              })}
            </Card>
          </Reveal>
        ) : null}

        {/* 学期进度概览卡 */}
        <Reveal index={3}>
          <Card style={{ marginTop: spacing.lg, paddingVertical: 14, paddingHorizontal: 14, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>学期进度</Text>
              <Text style={{ fontSize: 11.5, color: t.textSecondary, fontVariant: ['tabular-nums'] }}>
                第 {Math.min(week, safeTotalWeeks)} / {safeTotalWeeks} 周 · {Math.round(weekProgress * 100)}%
              </Text>
            </View>
            <AnimatedProgressBar
              progress={weekProgress}
              height={6}
              trackColor={t.surfaceAlt}
              fillColor={t.primary}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 11, color: t.textTertiary }}>
                今日 {totalPeriods} 节 · 明日 {tomorrowPeriods} 节
              </Text>
              {nextExam ? (
                <Text style={{ fontSize: 11, color: nextExam.daysLeft <= 3 ? t.danger : t.textSecondary, fontWeight: '600' }}>
                  距下场考试 {formatExamUrgency(nextExam.window, nextExam.daysLeft, now.getTime())}
                </Text>
              ) : (
                <Text style={{ fontSize: 11, color: t.textTertiary }}>
                  剩余 {Math.max(0, safeTotalWeeks - week)} 周
                </Text>
              )}
            </View>
          </Card>
        </Reveal>

        {/* 宿舍电费：数据来自「校园卡」页里的电费充值，房间记忆后自动带出 */}
        <Reveal index={3}>
        <View style={{ marginTop: spacing.lg }}>
          <GlassPressable
            onPress={() => router.push((ecard ? '/ecard?elepay=1' : '/ecard') as never)}
            radiusValue={radius.md}
            intensity={18}
            contentStyle={{ paddingVertical: 14, paddingHorizontal: 14, width: '100%' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: t.accentSoft,
                  marginRight: 12,
                }}
              >
                <Ionicons name="flash-outline" size={17} color={t.accent} />
              </View>
              <Text style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: '700', color: t.text }} numberOfLines={1}>
                宿舍电费
              </Text>
            </View>
            <Text style={{ marginTop: 4, marginLeft: 46 }} numberOfLines={1} ellipsizeMode="tail">
              <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }}>
                {ecard?.room?.roomid && ecard?.elecBalance ? `¥${ecard.elecBalance}  ` : ''}
              </Text>
              <Text style={{ fontSize: 10.5, color: t.textTertiary }}>
                {ecard?.room?.label
                  ? `${ecard.room.label}${ecard?.room?.roomid && ecard?.elecBalance ? ' · 电费余额' : ''}`
                  : ecard
                    ? '进「电费充值」选一次房间，之后自动记住'
                    : '还没绑定校园卡，点进来绑定一次'}
              </Text>
            </Text>
          </GlassPressable>
        </View>

        </Reveal>
        </View>

        <View style={isWide ? { flex: 1.08 } : undefined}>
        <Reveal index={4}>
        <View style={{ marginTop: isWide ? 0 : spacing.xl }}>
          <SectionTitle
            title="今日日程"
            action={entries.length ? '去课表看' : undefined}
            onAction={() => router.push('/schedule')}
          />
          {entries.length === 0 ? (
            <Card>
              <Text style={{ fontSize: 13, color: t.textSecondary, textAlign: 'center', paddingVertical: 12 }}>
                今天没有安排，好好休息 🌿
              </Text>
            </Card>
          ) : (
            <View>
              {entries.map((e, i) => {
                const c = courseColors(colorMap.get(e.course.id) ?? e.course.colorIndex, t.scheme);
                const isNow = status.kind === 'class' && status.entry.slot.id === e.slot.id;
                return (
                  <Pressable
                    key={e.slot.id}
                    onPress={() => router.push(`/course/${e.course.id}`)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      gap: 12,
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <View style={{ width: 44, alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: isNow ? t.primary : t.textSecondary, marginTop: 12 }}>
                        {fmtHM(periodStart(e.slot.start))}
                      </Text>
                      <View style={{ flex: 1, width: 1.5, backgroundColor: t.border, marginTop: 6 }} />
                    </View>
                    <View
                      style={{
                        flex: 1,
                        backgroundColor: isNow ? c.bg : t.surface,
                        borderRadius: radius.md,
                        paddingVertical: 14,
                        paddingLeft: 18,
                        paddingRight: 14,
                        marginBottom: 10,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: isNow ? `${c.fg}66` : t.border,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: 7,
                          top: 11,
                          bottom: 11,
                          width: 3.5,
                          borderRadius: 2,
                          backgroundColor: c.fg,
                        }}
                      />
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 15, fontWeight: '600', color: t.text, flex: 1 }} numberOfLines={1}>
                          {e.course.name}
                        </Text>
                        {isNow ? <Badge text="进行中" tone="primary" /> : null}
                      </View>
                      <Text style={{ fontSize: 12, color: t.textSecondary, marginTop: 5 }}>
                        {fmtHM(periodStart(e.slot.start))}–{fmtHM(periodEnd(e.slot.end))} · 第{e.slot.start}-{e.slot.end}节
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                        <Ionicons name="location-outline" size={12} color={t.textTertiary} />
                        <Text style={{ fontSize: 12, color: t.textTertiary }}>
                          {formatRoomLabel(e.slot.room ?? e.course.room) || '地点待定'}
                          {e.course.teacher ? ` · ${e.course.teacher}` : ''}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        </Reveal>

        {/* 明日预告卡片（晚间或双栏下提前规划明天起床时间与教室） */}
        <Reveal index={5}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle
              title={`明日预告 · ${weekdayCN(tomorrowDate)}`}
              action={tomorrowEntries.length ? `共 ${tomorrowEntries.length} 门（${tomorrowPeriods} 节）` : undefined}
            />
            {tomorrowEntries.length === 0 ? (
              <Card>
                <Text style={{ fontSize: 13, color: t.textSecondary, textAlign: 'center', paddingVertical: 10 }}>
                  明天没课，可以安心睡个懒觉 🌿
                </Text>
              </Card>
            ) : (
              <Card style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
                {tomorrowEntries.map((e, i) => {
                  const c = courseColors(colorMap.get(e.course.id) ?? e.course.colorIndex, t.scheme);
                  return (
                    <Pressable
                      key={`tmr-${e.slot.id}`}
                      onPress={() => router.push(`/course/${e.course.id}`)}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        paddingVertical: 10,
                        borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                        borderTopColor: t.border,
                        opacity: pressed ? 0.7 : 1,
                      })}
                    >
                      <View style={{ width: 3.5, height: 28, borderRadius: 2, backgroundColor: c.fg }} />
                      <View style={{ width: 46 }}>
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] }}>
                          {fmtHM(periodStart(e.slot.start))}
                        </Text>
                        <Text style={{ fontSize: 10, color: t.textTertiary }}>
                          {e.slot.start}-{e.slot.end}节
                        </Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }} numberOfLines={1}>
                          {e.course.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 1 }} numberOfLines={1}>
                          {[formatRoomLabel(e.slot.room ?? e.course.room) || '地点待定', e.course.teacher]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={14} color={t.textTertiary} />
                    </Pressable>
                  );
                })}
              </Card>
            )}
          </View>
        </Reveal>

        <Reveal index={5}>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: isWide ? spacing.lg : spacing.md }}>
          <Card style={{ flex: 1, paddingVertical: 16 }}>
            <Text style={{ fontSize: 11.5, color: t.textTertiary }}>今日专注</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: 6 }}>
              <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>{todayMinutes}</Text>
              <Text style={{ fontSize: 11.5, color: t.textTertiary }}>分钟</Text>
            </View>
            <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 4 }}>{todayList.length} 次记录</Text>
          </Card>
          <Card style={{ flex: 1, paddingVertical: 16 }}>
            <Text style={{ fontSize: 11.5, color: t.textTertiary }}>连续专注</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: 6 }}>
              <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>{stats.streak}</Text>
              <Text style={{ fontSize: 11.5, color: t.textTertiary }}>天</Text>
            </View>
            <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 4 }}>本周 {stats.weekMinutes} 分钟</Text>
          </Card>
        </View>
        </Reveal>
        </View>
        </View>
        </View>
      </Animated.ScrollView>
    </AppBackground>
  );
}
