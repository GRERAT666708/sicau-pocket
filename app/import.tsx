import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { PressScale, Reveal } from '@/components/motion';
import { ScheduleShareModal } from '@/components/ScheduleShareModal';
import { SyncProgressCard } from '@/components/SyncProgressCard';
import { Badge, Card, GhostButton, PrimaryButton, SectionTitle } from '@/components/UIKit';
import { spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { inferCurrentTerm } from '@/lib/date';
import { sicauAcademic, type QueryProgress } from '@/lib/sicauAcademic';
import { actions, getState, useAppState } from '@/lib/store';
import { groupParsedSlots, toCourses } from '@/lib/timetable';

const STEPS = [
  '登录教务系统（校外走校园 VPN）',
  '进入「我的课表 / 课表查询」页面',
  '点击底部「导入这个页面」并核对课程',
];

export default function ImportScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings } = useAppState();
  const authUser = useSicauAuthUser();
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<QueryProgress | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const handleQuickSync = async () => {
    if (!authUser) {
      router.push('/auth-login' as never);
      return;
    }
    setSyncing(true);
    setSyncError(null);
    setSyncMessage(null);
    setProgress({
      steps: ['验证教务登录状态', '切换并确认学期', '查找课表入口', '读取课程安排', '整理课程与周次'],
      activeIndex: 0,
    });
    try {
      const targetTerm = inferCurrentTerm();
      const res = await sicauAcademic.fetchSchedule({
        term: targetTerm,
        forceRefresh: true,
        onProgress: setProgress,
      });
      const validSlots = res.slots.filter((s) => !s.booking);
      const courses = toCourses(groupParsedSlots(validSlots), (i) => `sync-${Date.now()}-${i}`);
      actions.backfillProfile({
        name: res.detectedName ?? authUser.displayName,
        major: res.detectedMajor,
      });
      const latestCount = getState().courses.length;
      if (courses.length === 0 && latestCount > 0) {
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
                setSyncMessage(`已清空（${res.term || targetTerm} 无课程）`);
              },
            },
          ],
        );
        return;
      }
      actions.replaceCourses(courses);
      setSyncMessage(`已同步 ${res.term || targetTerm} 学期共 ${courses.length} 门课程`);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '课表同步失败');
    } finally {
      setSyncing(false);
    }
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
        <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>导入课表</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 80, gap: spacing.lg }}
        showsVerticalScrollIndicator={false}
      >
        <Reveal index={0}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 13,
                  backgroundColor: t.primarySoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="sync-outline" size={20} color={t.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>统一认证一键同步</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2, lineHeight: 17 }}>
                  {authUser ? `已登录：${authUser.username}（自动切换学期校验）` : '支持密码 / 短信 / 微信扫码直连 WebVPN'}
                </Text>
              </View>
              <Badge text="推荐" tone="primary" />
            </View>
            <PrimaryButton
              label={authUser ? '一键同步当前学期课表' : '登录并同步课表'}
              icon={authUser ? 'sync-outline' : 'log-in-outline'}
              onPress={() => void handleQuickSync()}
              disabled={syncing}
            />
            {syncing && progress ? <SyncProgressCard progress={progress} title="正在同步课表" /> : null}
            {syncError ? (
              <Text style={{ fontSize: 12, color: t.danger, lineHeight: 18 }}>{syncError}</Text>
            ) : null}
            {syncMessage ? (
              <Text style={{ fontSize: 12, color: t.primary, lineHeight: 18 }}>{syncMessage}</Text>
            ) : null}
          </Card>
        </Reveal>

        <Reveal index={1}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 13,
                  backgroundColor: t.primarySoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="globe-outline" size={20} color={t.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>教务网登录导入</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  内置浏览器兜底，密码只在官方网页中输入
                </Text>
              </View>
              <Badge text="兜底" tone="primary" />
            </View>
            <GhostButton label="打开教务网并导入" icon="open-outline" onPress={() => router.push('/web-import')} />
          </Card>
        </Reveal>

        <Reveal index={2}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 13,
                  backgroundColor: t.primarySoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="image-outline" size={20} color={t.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>课表截图导入</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  免登录，本机离线识别不上传
                </Text>
              </View>
              <Badge text="免登录" tone="warn" />
            </View>
            <GhostButton label="选择课表截图" icon="image-outline" onPress={() => router.push('/import-image')} />
          </Card>
        </Reveal>

        <Reveal index={3}>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 13,
                  backgroundColor: t.primarySoft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="people-outline" size={20} color={t.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '700', color: t.text }}>同学分享课表</Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  粘贴室友发来的口令，预览后可合并或替换
                </Text>
              </View>
              <Badge text="免登录" tone="warn" />
            </View>
            <GhostButton
              label="粘贴同学课表口令"
              icon="clipboard-outline"
              onPress={() => setShareModalOpen(true)}
            />
          </Card>
        </Reveal>

        <Reveal index={4}>
          <SectionTitle title="内置浏览器导入三步走" />
          <Card style={{ gap: 12 }}>
            {STEPS.map((text, i) => (
              <View key={text} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: t.primarySoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: t.primary }}>{i + 1}</Text>
                </View>
                <Text style={{ flex: 1, fontSize: 13.5, color: t.textSecondary }}>{text}</Text>
              </View>
            ))}
          </Card>
        </Reveal>

        <Reveal index={5}>
          <Card onPress={() => router.push('/settings')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="location-outline" size={18} color={t.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
                  当前校区：{settings.campus}校区
                </Text>
                <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 2 }}>
                  导入会替换现有课表；如需切换校区请点这里
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={t.textTertiary} />
            </View>
          </Card>
        </Reveal>
      </ScrollView>

      <ScheduleShareModal
        visible={shareModalOpen}
        initialTab="import"
        onClose={() => setShareModalOpen(false)}
        onImported={(msg) => setSyncMessage(msg)}
      />
    </AppBackground>
  );
}
