import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { GlassPressable } from '@/components/Glass';
import { Badge, Card, SectionTitle } from '@/components/UIKit';
import { GuideCard } from '@/components/GuideCard';
import { AnimatedProgressBar, Reveal } from '@/components/motion';
import { courseColors, radius, spacing } from '@/constants/theme';
import { formatCN, greeting, dayIndex, nowMinutes, weekdayCN, fmtHM } from '@/lib/date';
import { periodEnd, periodStart, periodRangeText } from '@/lib/periods';
import { currentWeek, todayCourses, useAppState } from '@/lib/store';
import { effectiveCampus } from '@/lib/campusState';
import { statusNow } from '@/lib/schedule';
import { focusSummary, todaySessions } from '@/lib/stats';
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
  const router = useRouter();
  const insets = useSafeAreaInsets();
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

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const week = currentWeek(settings, now);
  const today = dayIndex(now);
  const entries = useMemo(() => todayCourses(courses, today, week), [courses, today, week]);
  const totalPeriods = entries.reduce((sum, e) => sum + (e.slot.end - e.slot.start + 1), 0);
  const status = statusNow(entries, nowMinutes(now));
  const stats = focusSummary(sessions);
  const todayList = todaySessions(sessions);
  const todayMinutes = stats.todayMinutes;

  const campus = effectiveCampus(settings);
  const nextExams = useMemo(() => getUpcomingExams(examItems, now.getTime(), 30), [examItems, now]);
  const nextExam = nextExams[0] ?? null;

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
      <View style={{ paddingTop: insets.top + 14, paddingHorizontal: 18, paddingBottom: 68 }}>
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
        <Animated.View style={{ opacity: headerTextFade }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Image
              source={require('../../assets/images/icon.png')}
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
          paddingHorizontal: spacing.lg,
          paddingBottom: 130,
        }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
      >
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
                    {status.entry.slot.room ?? status.entry.course.room ?? '地点待定'}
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
                {status.next.slot.room ?? status.next.course.room ?? '地点待定'}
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

        {/* 近期考试倒计时卡片 */}
        {nextExam ? (
          <Reveal index={3}>
            <View style={{ marginTop: spacing.lg }}>
              <GlassPressable
                onPress={() => router.push('/exams' as never)}
                radiusValue={radius.md}
                intensity={18}
                contentStyle={{ paddingVertical: 14, paddingHorizontal: 14, width: '100%' }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%', gap: 12 }}>
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 12,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: t.dangerSoft,
                    }}
                  >
                    <Ionicons name="document-text-outline" size={18} color={t.danger} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }} numberOfLines={1}>
                      {nextExam.exam.course}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: t.textSecondary, marginTop: 2 }} numberOfLines={1}>
                      {[
                        nextExam.exam.time,
                        nextExam.exam.location,
                        nextExam.exam.seat ? `座${nextExam.exam.seat}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <Badge
                    text={formatExamUrgency(nextExam.window, nextExam.daysLeft, now.getTime())}
                    tone={nextExam.daysLeft <= 2 ? 'warn' : 'primary'}
                  />
                </View>
              </GlassPressable>
            </View>
          </Reveal>
        ) : null}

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

        <Reveal index={4}>
        <View style={{ marginTop: spacing.xl }}>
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
                const c = courseColors(e.course.colorIndex, t.scheme);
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
                        padding: 14,
                        marginBottom: 10,
                        borderLeftWidth: 3,
                        borderLeftColor: c.fg,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: isNow ? c.fg : t.border,
                      }}
                    >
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
                          {e.slot.room ?? e.course.room ?? '地点待定'}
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

        <Reveal index={5}>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: spacing.md }}>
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
      </Animated.ScrollView>
    </AppBackground>
  );
}
