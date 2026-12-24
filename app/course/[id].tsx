import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { PressScale, Reveal } from '@/components/motion';
import { Card, GhostButton, PrimaryButton, SectionTitle } from '@/components/UIKit';
import { courseColors, coursePalette, radius, spacing } from '@/constants/theme';
import { WEEKDAY_LABELS, weeksToText } from '@/lib/date';
import { periodRangeText } from '@/lib/periods';
import { buildCourseColorMap } from '@/lib/scheduleVisual';
import { actions, useAppState } from '@/lib/store';
import { useTheme } from '@/hooks/useTheme';

function CourseBadge({ text, color }: { text: string; color: string }) {
  return (
    <View
      style={{
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: radius.pill,
        backgroundColor: `${color}1A`,
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: '600', color }}>{text}</Text>
    </View>
  );
}

export default function CourseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { courses } = useAppState();
  const [confirming, setConfirming] = useState(false);
  const colorMap = React.useMemo(() => buildCourseColorMap(courses, coursePalette.length), [courses]);
  const course = courses.find((c) => c.id === id);
  const dismiss = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/schedule'));

  if (!course) {
    return (
      <AppBackground watermark={false}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <Text style={{ fontSize: 15, color: t.textSecondary }}>课程不存在或已被删除</Text>
          <GhostButton label="返回" onPress={dismiss} />
        </View>
      </AppBackground>
    );
  }

  const c = courseColors(colorMap.get(course.id) ?? course.colorIndex, t.scheme);
  const allWeeksText = weeksToText(Array.from(new Set(course.slots.flatMap((s) => s.weeks))));

  return (
    <AppBackground watermark={false}>
      {Platform.OS === 'ios' ? null : (
        <View
          style={{
            paddingTop: insets.top + 8,
            paddingHorizontal: spacing.md,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <PressScale
            onPress={dismiss}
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
            <Ionicons name="close" size={20} color={t.text} />
          </PressScale>
          <PressScale
            onPress={() => router.push(`/course/edit?id=${course.id}`)}
            scaleTo={0.94}
            contentStyle={{ paddingHorizontal: 10, paddingVertical: 8 }}
          >
            <Text style={{ fontSize: 14.5, color: t.primary, fontWeight: '600' }}>编辑</Text>
          </PressScale>
        </View>
      )}

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingTop: Platform.OS === 'ios' ? 28 : spacing.lg,
          paddingBottom: Math.max(insets.bottom + 32, 48),
        }}
        showsVerticalScrollIndicator={false}
      >
        <Reveal index={0}>
          <View
            style={{
              backgroundColor: c.bg,
              borderRadius: radius.lg,
              padding: 20,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: `${c.fg}22`,
              shadowColor: c.fg,
              shadowOpacity: t.scheme === 'dark' ? 0.16 : 0.08,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 8 },
            }}
          >
            <Text style={{ fontSize: 22, fontWeight: '700', color: c.fg }}>{course.name}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10, flexWrap: 'wrap' }}>
              {course.teacher ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="person-outline" size={13} color={c.fg} />
                  <Text style={{ fontSize: 12.5, color: c.fg, opacity: 0.88 }}>{course.teacher}</Text>
                </View>
              ) : null}
              {course.room ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="location-outline" size={13} color={c.fg} />
                  <Text style={{ fontSize: 12.5, color: c.fg, opacity: 0.88 }}>{course.room}</Text>
                </View>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
              <CourseBadge text={`${course.slots.length} 个上课时段`} color={c.fg} />
              <CourseBadge text={allWeeksText} color={c.fg} />
            </View>
          </View>
        </Reveal>

        <Reveal index={1}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle title="上课时间" />
            <View style={{ gap: 10 }}>
              {course.slots
                .slice()
                .sort((a, b) => a.day - b.day || a.start - b.start)
                .map((slot) => (
                  <Card key={slot.id} style={{ paddingVertical: 14 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <View
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 14,
                          backgroundColor: `${c.fg}18`,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 15, fontWeight: '700', color: c.fg }}>周{WEEKDAY_LABELS[slot.day - 1]}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                          第 {slot.start}-{slot.end} 节
                        </Text>
                        <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                          {periodRangeText(slot.start, slot.end)} · {slot.room ?? course.room ?? '地点待定'}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11, color: t.textTertiary }}>{weeksToText(slot.weeks)}</Text>
                    </View>
                  </Card>
                ))}
            </View>
          </View>
        </Reveal>

        {course.note ? (
          <Reveal index={2}>
            <View style={{ marginTop: spacing.xl }}>
              <SectionTitle title="备注" />
              <Card>
                <Text style={{ fontSize: 13, color: t.textSecondary, lineHeight: 21 }}>{course.note}</Text>
              </Card>
            </View>
          </Reveal>
        ) : null}

        <Reveal index={course.note ? 3 : 2}>
          <View style={{ marginTop: spacing.xl, gap: 10 }}>
            <PrimaryButton label="编辑课程" icon="create-outline" onPress={() => router.push(`/course/edit?id=${course.id}`)} />
            {confirming ? (
              <Reveal offsetY={6}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <GhostButton label="取消" style={{ flex: 1 }} onPress={() => setConfirming(false)} />
                  <PressScale
                    haptic
                    scaleTo={0.96}
                    onPress={() => {
                      actions.removeCourse(course.id);
                      dismiss();
                    }}
                    style={{ flex: 1 }}
                    contentStyle={{
                      borderRadius: radius.md,
                      backgroundColor: t.danger,
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingVertical: 13,
                    }}
                  >
                    <Text style={{ color: t.onDanger, fontSize: 15, fontWeight: '600' }}>确认删除</Text>
                  </PressScale>
                </View>
              </Reveal>
            ) : (
              <PressScale
                scaleTo={0.95}
                onPress={() => setConfirming(true)}
                contentStyle={{ alignItems: 'center', paddingVertical: 12 }}
              >
                <Text style={{ fontSize: 13.5, color: t.danger, fontWeight: '500' }}>删除这门课</Text>
              </PressScale>
            )}
          </View>
        </Reveal>
      </ScrollView>
    </AppBackground>
  );
}
