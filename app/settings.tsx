import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { PressScale, Reveal, useMotionProfile, useSystemReducedMotion } from '@/components/motion';
import { Badge, Card, ListRow, SectionTitle } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { campusSourceText, effectiveCampus } from '@/lib/campusState';
import { HAPTIC_PRESET_OPTIONS, triggerHaptic } from '@/lib/haptics';
import { MOTION_PRESET_OPTIONS } from '@/lib/motionProfile';
import { inferCurrentTerm, isValidISODate } from '@/lib/date';
import { exportIcs, shareIcs } from '@/lib/ics';
import { examWeekRange, useExams } from '@/lib/exams';
import { CAMPUSES, MAJOR_SUGGESTIONS, campusOfMajor } from '@/lib/major';
import {
  DEFAULT_REMINDER_LEAD,
  REMINDER_LEADS,
  ensureReminderPermission,
  pendingReminderCount,
  syncClassReminders,
} from '@/lib/reminders';
import { sicauAcademic } from '@/lib/sicauAcademic';
import { actions, currentWeek, useAppState } from '@/lib/store';
import type { Campus } from '@/lib/types';
import { APP_VERSION } from '@/lib/version';

const THEMES: { key: 'system' | 'light' | 'dark'; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'system', label: '跟随系统', icon: 'phone-portrait-outline' },
  { key: 'light', label: '浅色', icon: 'sunny-outline' },
  { key: 'dark', label: '深色', icon: 'moon-outline' },
];

function SegmentedRow<T extends string | number>({
  items,
  value,
  onChange,
}: {
  items: { key: T; label: string; icon?: keyof typeof Ionicons.glyphMap }[];
  value: T;
  onChange: (key: T) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        backgroundColor: t.surfaceAlt,
        borderRadius: radius.md,
        padding: 3,
        gap: 3,
      }}
    >
      {items.map((item) => {
        const active = item.key === value;
        return (
          <PressScale
            key={String(item.key)}
            haptic
            scaleTo={0.96}
            onPress={() => onChange(item.key)}
            style={{ flex: 1 }}
            contentStyle={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              paddingVertical: 9,
              borderRadius: radius.sm + 2,
              backgroundColor: active ? t.surface : 'transparent',
              shadowColor: active ? '#000' : 'transparent',
              shadowOpacity: active ? (t.scheme === 'dark' ? 0.35 : 0.08) : 0,
              shadowRadius: 6,
              shadowOffset: { width: 0, height: 2 },
            }}
          >
            {item.icon ? (
              <Ionicons name={item.icon} size={14} color={active ? t.primary : t.textTertiary} />
            ) : null}
            <Text
              style={{
                fontSize: 13,
                fontWeight: active ? '600' : '500',
                color: active ? t.text : t.textSecondary,
              }}
            >
              {item.label}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
}

export default function SettingsScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings, sessions, semesters, courses } = useAppState();
  const systemReduced = useSystemReducedMotion();
  const authUser = useSicauAuthUser();
  const [nameSyncBusy, setNameSyncBusy] = useState(false);
  const [nameSyncNotice, setNameSyncNotice] = useState<string | null>(null);

  const handleSyncName = async () => {
    if (!authUser) {
      router.push('/auth-login' as never);
      return;
    }
    if (nameSyncBusy) return;
    setNameSyncBusy(true);
    setNameSyncNotice(null);
    try {
      let foundName = authUser.displayName;
      let foundMajor: string | undefined;
      if (!foundName) {
        const grades = await sicauAcademic.fetchGrades({ forceRefresh: true }).catch(() => null);
        foundName = grades?.detectedName;
        foundMajor = grades?.detectedMajor;
      }
      if (!foundName) {
        const sched = await sicauAcademic.fetchSchedule({ term: inferCurrentTerm(), forceRefresh: true }).catch(() => null);
        foundName = sched?.detectedName;
        if (!foundMajor) foundMajor = sched?.detectedMajor;
      }
      if (foundName) {
        actions.updateSettings({ userName: foundName });
        if (foundMajor && !settings.major) actions.backfillProfile({ major: foundMajor });
        setNameSyncNotice(`已同步姓名：${foundName}`);
      } else {
        setNameSyncNotice('暂未从教务页面识别到中文姓名，可手动填写');
      }
    } catch {
      setNameSyncNotice('同步失败，请稍后重试');
    } finally {
      setNameSyncBusy(false);
    }
  };

  const [showMajorChips, setShowMajorChips] = useState(false);
  const [icsBusy, setIcsBusy] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [icsNotice, setIcsNotice] = useState<string | null>(null);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [reminderBusy, setReminderBusy] = useState(false);
  const { items: examItems } = useExams();
  const detectedExamWeeks = useMemo(
    () => examWeekRange(examItems, settings.termStart),
    [examItems, settings.termStart],
  );
  const [confirm, setConfirm] = useState<null | 'courses' | 'sessions' | 'all'>(null);
  const [userName, setUserName] = useState(settings.userName ?? '');
  const [major, setMajor] = useState(settings.major ?? '');
  const [termName, setTermName] = useState(settings.termName);
  const [termDate, setTermDate] = useState(settings.termStart);

  useEffect(() => {
    setUserName(settings.userName ?? '');
  }, [settings.userName]);

  useEffect(() => {
    setMajor(settings.major ?? '');
  }, [settings.major]);

  useEffect(() => {
    setTermName(settings.termName);
  }, [settings.termName]);

  useEffect(() => {
    setTermDate(settings.termStart);
  }, [settings.termStart]);

  const previewSideRef = useRef<0 | 1>(0);
  const previewX = useSharedValue(0);
  const previewTrackW = useRef(0);
  const motionProfile = useMotionProfile();

  const triggerPreview = (nextPreset: NonNullable<typeof settings.motionPreset>) => {
    const targetSide: 0 | 1 = previewSideRef.current === 0 ? 1 : 0;
    previewSideRef.current = targetSide;
    const maxW = Math.max(80, previewTrackW.current - 56);
    const target = targetSide === 1 ? maxW : 0;
    if (systemReduced || nextPreset === 'off') {
      previewX.value = target;
    } else if (nextPreset === 'lively') {
      previewX.value = withSpring(target, { damping: 11, stiffness: 250, mass: 0.62 });
    } else if (nextPreset === 'calm') {
      previewX.value = withSpring(target, { damping: 28, stiffness: 310, mass: 0.72 });
    } else {
      previewX.value = withSpring(target, { damping: 18, stiffness: 265, mass: 0.78 });
    }
  };

  const previewPillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: previewX.value }],
  }));

  const campus = effectiveCampus(settings);
  const byMajorCampus = settings.major ? campusOfMajor(settings.major) : null;
  const week = currentWeek(settings);
  const dateInvalid = !isValidISODate(termDate);

  const inputStyle = {
    backgroundColor: t.surfaceAlt,
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: t.text,
  };

  return (
    <AppBackground watermark={false} maxWidth={760}>
      <View
        style={{
          paddingTop: insets.top + 8,
          paddingHorizontal: spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <PressScale
          onPress={() => router.back()}
          scaleTo={0.9}
          contentStyle={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: t.surfaceAlt,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="chevron-back" size={20} color={t.text} />
        </PressScale>
        <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>设置</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 64 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* 1. 外观与触感：主题 + 震动反馈预设 + 动效风格预设 */}
        <Reveal index={0}>
          <SectionTitle title="外观与触感" />
          <Card style={{ padding: 12, gap: 12 }}>
            <SegmentedRow
              items={THEMES}
              value={settings.theme}
              onChange={(theme) => {
                triggerHaptic('selection');
                actions.updateSettings({ theme });
              }}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }}>震动反馈</Text>
                <Text style={{ fontSize: 11, color: t.textTertiary }}>
                  {HAPTIC_PRESET_OPTIONS.find((o) => o.key === (settings.hapticPreset ?? 'standard'))?.hint}
                </Text>
              </View>
              <SegmentedRow
                items={HAPTIC_PRESET_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
                value={settings.hapticPreset ?? 'standard'}
                onChange={(hapticPreset) => {
                  actions.updateSettings({ hapticPreset });
                  if (hapticPreset !== 'off') triggerHaptic('medium', hapticPreset);
                }}
              />
            </View>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }}>过渡动效</Text>
                <Text style={{ fontSize: 11, color: t.textTertiary }}>
                  {systemReduced
                    ? '已跟随系统「减少动态效果」关闭'
                    : MOTION_PRESET_OPTIONS.find((o) => o.key === (settings.motionPreset ?? 'standard'))?.hint}
                </Text>
              </View>
              <SegmentedRow
                items={MOTION_PRESET_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
                value={settings.motionPreset ?? 'standard'}
                onChange={(motionPreset) => {
                  triggerHaptic('selection');
                  actions.updateSettings({ motionPreset });
                  triggerPreview(motionPreset);
                }}
              />
              {/* 实时预览轨：切换档位时立刻演示弹簧回弹差异 */}
              <View
                onLayout={(e) => {
                  const nextW = Math.floor(e.nativeEvent.layout.width);
                  if (nextW !== previewTrackW.current) {
                    previewTrackW.current = nextW;
                    const maxW = Math.max(80, nextW - 56);
                    previewX.value = previewSideRef.current === 1 ? maxW : 0;
                  }
                }}
                style={{
                  height: 28,
                  borderRadius: radius.pill,
                  backgroundColor: t.surfaceAlt,
                  padding: 4,
                  justifyContent: 'center',
                  marginTop: 2,
                }}
              >
                <Animated.View
                  style={[
                    {
                      width: 48,
                      height: 20,
                      borderRadius: radius.pill,
                      backgroundColor: motionProfile.disabled ? t.textTertiary : t.primary,
                    },
                    previewPillStyle,
                  ]}
                />
              </View>
            </View>
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow
              icon="eye-off-outline"
              title="显示「非本周」虚线课程"
              subtitle="关闭后课表更清爽；纯考试周会自动隐藏"
              right={
                <Switch
                  value={settings.showOffWeek !== false}
                  onValueChange={(v) => actions.updateSettings({ showOffWeek: v })}
                  trackColor={{ false: t.border, true: t.primary }}
                  thumbColor="#FFFFFF"
                />
              }
            />
          </Card>
        </Reveal>

        {/* 2. 个人与校区 */}
        <Reveal index={1}>
          <View style={{ height: spacing.xl }} />
          <SectionTitle title="个人与校区" />
          <Card style={{ gap: 14 }}>
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>姓名（首页问候用，可留空）</Text>
                <PressScale
                  scaleTo={0.93}
                  onPress={() => void handleSyncName()}
                  disabled={nameSyncBusy}
                  contentStyle={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 2, paddingHorizontal: 4 }}
                >
                  <Ionicons name={authUser ? 'sync-outline' : 'log-in-outline'} size={13} color={t.primary} />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: t.primary }}>
                    {nameSyncBusy ? '同步中…' : authUser ? '从教务同步' : '登录同步'}
                  </Text>
                </PressScale>
              </View>
              <TextInput
                value={userName}
                onChangeText={(text) => {
                  setNameSyncNotice(null);
                  setUserName(text);
                }}
                onBlur={() => {
                  const trimmed = userName.trim();
                  setUserName(trimmed);
                  if ((settings.userName ?? '') !== trimmed) {
                    actions.updateSettings({ userName: trimmed || undefined });
                  }
                }}
                onSubmitEditing={() => {
                  const trimmed = userName.trim();
                  setUserName(trimmed);
                  if ((settings.userName ?? '') !== trimmed) {
                    actions.updateSettings({ userName: trimmed || undefined });
                  }
                }}
                returnKeyType="done"
                placeholder="例如：张三"
                placeholderTextColor={t.textTertiary}
                style={inputStyle}
              />
              {nameSyncNotice ? (
                <Text style={{ fontSize: 11.5, color: t.primary, lineHeight: 16 }}>{nameSyncNotice}</Text>
              ) : null}
            </View>

            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>专业或学院</Text>
                <PressScale
                  scaleTo={0.93}
                  onPress={() => setShowMajorChips((v) => !v)}
                  contentStyle={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 2, paddingHorizontal: 4 }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '600', color: t.primary }}>
                    {showMajorChips ? '收起常用' : '常用专业'}
                  </Text>
                  <Ionicons
                    name={showMajorChips ? 'chevron-up' : 'chevron-down'}
                    size={13}
                    color={t.primary}
                  />
                </PressScale>
              </View>
              <TextInput
                value={major}
                onChangeText={setMajor}
                onBlur={() => {
                  const trimmed = major.trim();
                  setMajor(trimmed);
                  const inferred = trimmed ? campusOfMajor(trimmed) : null;
                  if (inferred) {
                    actions.updateSettings({ major: trimmed, campus: inferred, campusSource: 'major' });
                  } else if ((settings.major ?? '') !== trimmed) {
                    actions.updateSettings({ major: trimmed || undefined });
                  }
                }}
                onSubmitEditing={() => {
                  const trimmed = major.trim();
                  setMajor(trimmed);
                  const inferred = trimmed ? campusOfMajor(trimmed) : null;
                  if (inferred) {
                    actions.updateSettings({ major: trimmed, campus: inferred, campusSource: 'major' });
                  } else if ((settings.major ?? '') !== trimmed) {
                    actions.updateSettings({ major: trimmed || undefined });
                  }
                }}
                returnKeyType="done"
                placeholder="例如：动物医学 / 计算机科学与技术"
                placeholderTextColor={t.textTertiary}
                style={inputStyle}
              />
              {showMajorChips ? (
                <Reveal offsetY={4}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 4 }}>
                    {MAJOR_SUGGESTIONS.map((m) => {
                      const active = settings.major === m;
                      return (
                        <PressScale
                          key={m}
                          scaleTo={0.94}
                          onPress={() => {
                            const short = m.includes('·') ? m.split('·')[1] : m;
                            setMajor(m);
                            const inferred = campusOfMajor(m) ?? campusOfMajor(short);
                            if (inferred) actions.updateSettings({ major: m, campus: inferred, campusSource: 'major' });
                          }}
                          contentStyle={{
                            paddingHorizontal: 11,
                            paddingVertical: 6,
                            borderRadius: radius.pill,
                            backgroundColor: active ? t.primary : t.surfaceAlt,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '600',
                              color: active ? t.onPrimary : t.textSecondary,
                            }}
                          >
                            {m}
                          </Text>
                        </PressScale>
                      );
                    })}
                  </View>
                </Reveal>
              ) : null}
            </View>

            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>所在校区（决定空闲教室范围）</Text>
                <Badge text={campusSourceText(settings)} />
              </View>
              <SegmentedRow
                items={CAMPUSES.map((c) => ({ key: c as Campus, label: c }))}
                value={campus}
                onChange={(c) => actions.updateSettings({ campus: c, campusSource: 'manual' })}
              />
              {byMajorCampus && byMajorCampus !== campus ? (
                <PressScale
                  scaleTo={0.98}
                  onPress={() => actions.updateSettings({ campus: byMajorCampus, campusSource: 'major' })}
                  contentStyle={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    padding: 10,
                    borderRadius: radius.md,
                    backgroundColor: t.primarySoft,
                  }}
                >
                  <Ionicons name="location-outline" size={14} color={t.primary} />
                  <Text style={{ flex: 1, fontSize: 12, color: t.primary, lineHeight: 17 }}>
                    「{settings.major}」在{byMajorCampus}校区，点此同步修改
                  </Text>
                </PressScale>
              ) : null}
            </View>
          </Card>
        </Reveal>

        {/* 3. 学期 */}
        <Reveal index={2}>
          <View style={{ height: spacing.xl }} />
          <SectionTitle title="学期" />
          <Card style={{ gap: 14, paddingTop: 6 }}>
            <ListRow
              icon="albums-outline"
              title="学期管理与备份"
              subtitle={`已归档 ${semesters.length} 个历史学期`}
              onPress={() => router.push('/semesters')}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>学期名称</Text>
              <TextInput
                value={termName}
                onChangeText={setTermName}
                onBlur={() => {
                  const trimmed = termName.trim();
                  if (!trimmed) {
                    setTermName(settings.termName);
                    return;
                  }
                  if (trimmed !== settings.termName) {
                    actions.updateSettings({ termName: trimmed });
                  }
                }}
                onSubmitEditing={() => {
                  const trimmed = termName.trim();
                  if (!trimmed) {
                    setTermName(settings.termName);
                    return;
                  }
                  if (trimmed !== settings.termName) {
                    actions.updateSettings({ termName: trimmed });
                  }
                }}
                returnKeyType="done"
                style={inputStyle}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1.2, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>第 1 周周一</Text>
                  <Badge text={`第 ${week} 周`} />
                </View>
                <TextInput
                  value={termDate}
                  onChangeText={(text) => {
                    setTermDate(text);
                    if (_validDate(text)) actions.updateSettings({ termStart: text });
                  }}
                  placeholder="2026-09-07"
                  placeholderTextColor={t.textTertiary}
                  style={[inputStyle, { color: dateInvalid ? t.danger : t.text }]}
                />
              </View>

              <View style={{ flex: 1, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>总周数</Text>
                <SegmentedRow
                  items={[
                    { key: 16, label: '16' },
                    { key: 18, label: '18' },
                    { key: 20, label: '20' },
                  ]}
                  value={settings.totalWeeks}
                  onChange={(totalWeeks) => actions.updateSettings({ totalWeeks })}
                />
              </View>
            </View>
            {detectedExamWeeks ? (
              <Text style={{ fontSize: 11.5, color: t.primaryDark, lineHeight: 17 }}>
                已检测到考试周范围：第 {detectedExamWeeks.minWeek}–{detectedExamWeeks.maxWeek} 周（课表页已自动允许翻到第 {Math.max(settings.totalWeeks, detectedExamWeeks.maxWeek)} 周）
              </Text>
            ) : null}
          </Card>
        </Reveal>

        {/* 4. 提醒 */}
        <Reveal index={3}>
          <View style={{ height: spacing.xl }} />
          <SectionTitle title="提醒" />
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>课前提醒</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  本地通知，不联网、不上传课表
                </Text>
              </View>
              <Switch
                value={settings.classReminder === true}
                onValueChange={async (v) => {
                  if (!v) {
                    actions.updateSettings({ classReminder: false });
                    setReminderNotice('已关闭，已排通知已清除。');
                    return;
                  }
                  setReminderBusy(true);
                  try {
                    const granted = await ensureReminderPermission();
                    if (!granted) {
                      setReminderNotice('未获得通知权限，请在系统设置中开启后重试。');
                      return;
                    }
                    actions.updateSettings({ classReminder: true });
                    const res = await syncClassReminders(courses, { ...settings, classReminder: true });
                    setReminderNotice(
                      res.ok
                        ? `已开启，提前 ${res.lead} 分钟提醒，已排 ${res.scheduled} 条。`
                        : '开启失败，请稍后重试。',
                    );
                  } finally {
                    setReminderBusy(false);
                  }
                }}
                trackColor={{ true: t.primary, false: t.border }}
                thumbColor="#FFFFFF"
              />
            </View>

            {settings.classReminder === true ? (
              <Reveal offsetY={4}>
                <View style={{ gap: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12, fontWeight: '500', color: t.textTertiary }}>提前多久</Text>
                    <PressScale
                      scaleTo={0.94}
                      onPress={async () => {
                        if (reminderBusy) return;
                        setReminderBusy(true);
                        try {
                          const count = await pendingReminderCount();
                          setReminderNotice(
                            count > 0 ? `当前共有 ${count} 条待发提醒。` : '当前没有待发提醒，请检查课表与开学日期。',
                          );
                        } finally {
                          setReminderBusy(false);
                        }
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: t.primary }}>
                        {reminderBusy ? '检查中…' : '检查已排通知'}
                      </Text>
                    </PressScale>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {REMINDER_LEADS.map((n) => {
                      const active = (settings.classReminderLead ?? DEFAULT_REMINDER_LEAD) === n;
                      return (
                        <PressScale
                          key={n}
                          haptic
                          scaleTo={0.94}
                          onPress={async () => {
                            actions.updateSettings({ classReminderLead: n });
                            const res = await syncClassReminders(courses, { ...settings, classReminderLead: n });
                            if (res.ok) setReminderNotice(`已改为提前 ${n} 分钟，重新排了 ${res.scheduled} 条。`);
                          }}
                          contentStyle={{
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: radius.pill,
                            backgroundColor: active ? t.primary : t.surfaceAlt,
                          }}
                        >
                          <Text style={{ fontSize: 12.5, fontWeight: '600', color: active ? t.onPrimary : t.textSecondary }}>
                            {n} 分钟
                          </Text>
                        </PressScale>
                      );
                    })}
                  </View>
                </View>
              </Reveal>
            ) : null}

            {reminderNotice ? (
              <Text style={{ fontSize: 11.5, color: t.textSecondary, lineHeight: 17 }}>{reminderNotice}</Text>
            ) : null}
          </Card>
        </Reveal>

        {/* 5. 数据与备份 */}
        <Reveal index={4}>
          <View style={{ height: spacing.xl }} />
          <SectionTitle title="数据与备份" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            <ListRow
              icon="calendar-outline"
              title={icsBusy ? '正在生成日历…' : '导出到系统日历（.ics）'}
              subtitle="通用日历文件（鸿蒙可用桌面日历卡片替代小组件）"
              onPress={async () => {
                if (icsBusy) return;
                setIcsBusy(true);
                setIcsNotice(null);
                try {
                  const res = await exportIcs({
                    termName: settings.termName,
                    termStart: settings.termStart,
                    courses,
                    exams: examItems,
                  });
                  if (res.ok) setIcsNotice(`已生成 ${res.events} 条日程，请在系统日历中确认导入。`);
                  else if (res.reason === 'no-courses') setIcsNotice('课表还是空的，先导入课表再导出。');
                  else if (res.reason === 'no-term-start') setIcsNotice('开学日期无效，请先在上面修正。');
                  else if (res.savedTo) setIcsNotice('已将 .ics 存至所选文件夹，点击即可导入日历。');
                  else setIcsNotice('未找到可打开 .ics 的日历应用。');
                } catch {
                  setIcsNotice('导出失败，请稍后重试。');
                } finally {
                  setIcsBusy(false);
                }
              }}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow
              icon="share-outline"
              title={shareBusy ? '正在打包 .ics…' : '分享 .ics 文件'}
              subtitle="发送至微信 / QQ / 邮箱跨设备导入"
              onPress={async () => {
                if (shareBusy) return;
                setShareBusy(true);
                setIcsNotice(null);
                try {
                  const res = await shareIcs({
                    termName: settings.termName,
                    termStart: settings.termStart,
                    courses,
                    exams: examItems,
                  });
                  if (res.ok) setIcsNotice(`已分享 ${res.events} 条日程。`);
                  else if (res.reason === 'no-courses') setIcsNotice('课表还是空的，先导入课表再分享。');
                  else if (res.reason === 'no-term-start') setIcsNotice('开学日期无效，请先在上面修正。');
                  else if (res.savedTo) setIcsNotice('已将 .ics 保存至所选文件夹。');
                  else setIcsNotice('分享面板打开失败，请重试。');
                } catch {
                  setIcsNotice('分享失败，请稍后重试。');
                } finally {
                  setShareBusy(false);
                }
              }}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow
              icon="download-outline"
              title="导入示例课表"
              subtitle="动物医学大一示例（8 门课）"
              onPress={() => actions.loadDemoCourses()}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow
              icon="bug-outline"
              title="诊断日志（脱敏导出）"
              subtitle="排查同步/登录问题，不含学号与密码"
              onPress={() => router.push('/diag-log' as never)}
            />
          </Card>
          {icsNotice ? (
            <Text style={{ fontSize: 11.5, color: t.textSecondary, marginTop: 8, paddingHorizontal: 4, lineHeight: 17 }}>
              {icsNotice}
            </Text>
          ) : null}
        </Reveal>

        {/* 6. 危险操作（独立分组，防误触） */}
        <Reveal index={5}>
          <View style={{ height: spacing.xl }} />
          <SectionTitle title="危险操作" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            <ListRow icon="trash-outline" title="清空课表" danger onPress={() => setConfirm('courses')} />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow
              icon="timer-outline"
              title="清空专注记录"
              subtitle={`当前 ${sessions.length} 条`}
              danger
              onPress={() => setConfirm('sessions')}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow icon="refresh-outline" title="恢复初始状态" danger onPress={() => setConfirm('all')} />
          </Card>

          {confirm ? (
            <Reveal offsetY={6}>
              <Card style={{ marginTop: 12, backgroundColor: t.accentSoft, borderColor: 'transparent' }}>
                <Text style={{ fontSize: 13.5, color: t.text, fontWeight: '600' }}>
                  {confirm === 'courses'
                    ? '确定清空全部课程？'
                    : confirm === 'sessions'
                      ? '确定清空专注记录？'
                      : '确定恢复初始状态？'}
                </Text>
                <Text style={{ fontSize: 12, color: t.textSecondary, marginTop: 4 }}>此操作不可撤销。</Text>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  <PressScale
                    scaleTo={0.96}
                    onPress={() => setConfirm(null)}
                    style={{ flex: 1 }}
                    contentStyle={{
                      paddingVertical: 10,
                      borderRadius: radius.md,
                      backgroundColor: t.surface,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }}>取消</Text>
                  </PressScale>
                  <PressScale
                    haptic
                    scaleTo={0.96}
                    onPress={() => {
                      if (confirm === 'courses') actions.clearCourses();
                      else if (confirm === 'sessions') actions.clearSessions();
                      else {
                        void actions.resetAll();
                        void import('@/lib/guides').then((m) => m.resetGuides());
                      }
                      setConfirm(null);
                    }}
                    style={{ flex: 1 }}
                    contentStyle={{
                      paddingVertical: 10,
                      borderRadius: radius.md,
                      backgroundColor: t.danger,
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: t.onDanger }}>确定</Text>
                  </PressScale>
                </View>
              </Card>
            </Reveal>
          ) : null}
        </Reveal>

        {/* 7. 关于与更新 */}
        <Reveal index={6}>
          <View style={{ height: spacing.xl }} />
          <SectionTitle title="关于与更新" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            <ListRow icon="information-circle-outline" title="关于泥龙课表" onPress={() => router.push('/about')} />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <ListRow
              icon="shield-checkmark-outline"
              title="隐私说明"
              subtitle="数据存储与联网时机"
              onPress={() => router.push('/privacy')}
            />
            <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
              <Ionicons name="cloud-download-outline" size={20} color={t.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, color: t.text, fontWeight: '500' }}>自动检查更新</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  {settings.autoUpdateCheck === false ? '仅手动检查时联网' : '每 12 小时最多检查一次版本号'}
                </Text>
              </View>
              <Switch
                value={settings.autoUpdateCheck !== false}
                onValueChange={(v) => actions.updateSettings({ autoUpdateCheck: v })}
                trackColor={{ true: t.primary, false: t.border }}
              />
            </View>
          </Card>

          <Text style={{ textAlign: 'center', fontSize: 11.5, color: t.textTertiary, marginTop: spacing.xl }}>
            v{APP_VERSION} · 数据保存在本机
          </Text>
        </Reveal>
      </ScrollView>
    </AppBackground>
  );
}

function _validDate(s: string) {
  return isValidISODate(s);
}
