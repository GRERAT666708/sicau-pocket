import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import React, { useRef, useState } from 'react';
import { StyleSheet, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, ListRow, SectionTitle } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { currentWeek, useAppState } from '@/lib/store';
import { APP_VERSION } from '@/lib/version';
import { GuideCard } from '@/components/GuideCard';
import { IOS_INSTALL_PAGE, downloadApk, installApk, supportsInAppInstall } from '@/lib/apkUpdate';
import { formatSize, useUpdate } from '@/lib/update';
import { effectiveCampus } from '@/lib/campusState';
import { useSicauAuthUser } from '@/lib/authHooks';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/hooks/useTheme';
import { AppBackground } from '@/components/AppBackground';
import { GlassPressable, GlassSurface } from '@/components/Glass';
import { PressScale, Reveal } from '@/components/motion';

const ROUTES: Record<string, Href> = {
  grades: '/grades',
  exams: '/exams' as Href,
  calendar: '/calendar',
};

const SERVICES: {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  darkColor: string;
  /** 入口下方的小字状态，比如「暂不可用」 */
  hint?: string;
  /** Ionicons 字形视觉大小不一，按字形微调，让几个入口的图标看起来一样大 */
  iconSize?: number;
}[] = [
  { key: 'electricity', label: '电费 · 一卡通', icon: 'flash-outline', color: '#B66A1E', darkColor: '#F0B06A', hint: '余额 / 流水 / 充值', iconSize: 17 },
  { key: 'classroom', label: '空闲教室', icon: 'school-outline', color: '#2E8B6E', darkColor: '#6ED1AE', iconSize: 21, hint: '教务真实课表' },
  { key: 'grades', label: '成绩与排名', icon: 'ribbon-outline', color: '#2F7A9A', darkColor: '#7DC8E8', iconSize: 19, hint: '成绩与加权排名' },
  { key: 'exams', label: '考试安排', icon: 'document-text-outline', color: '#B4532A', darkColor: '#FF9E7A', iconSize: 19, hint: '正考与缓补考' },
  { key: 'calendar', label: '校历', icon: 'calendar-outline', color: '#8A5A2B', darkColor: '#E5B27D', iconSize: 19, hint: '开学周次与作息' },
];

export default function MeScreen() {
  const t = useTheme();
  const layout = useLayout();
  const isWide = layout.isWide;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, settings, courses, sessions } = useAppState();
  const authUser = useSicauAuthUser();
  const week = currentWeek(settings);

  // iOS 版通过 TestFlight 更新，不再用版本号比对（那里只有 APK 信息）
  const update = useUpdate(Platform.OS !== 'ios' && settings.autoUpdateCheck !== false);
  const showUpdate = update.hasUpdate && !update.ignored && !!update.manifest;
  const [progress, setProgress] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const cancelRef = useRef({ cancelled: false });

  const startUpdate = async () => {
    const url = update.manifest?.apkUrl;
    if (downloading) return;
    // iOS 上不能装 APK，跳 TestFlight 安装说明页
    if (Platform.OS === 'ios') {
      void Linking.openURL(IOS_INSTALL_PAGE).catch(() => {});
      return;
    }
    if (!url) return;
    if (!supportsInAppInstall) {
      void Linking.openURL(url).catch(() => {});
      return;
    }
    setDownloading(true);
    setProgress(0);
    setNotice(null);
    cancelRef.current = { cancelled: false };
    try {
      const res = await downloadApk(url, (p) => setProgress(p), cancelRef.current, update.manifest?.md5);
      if (!res.ok) {
        if (res.reason === 'checksum') {
          setNotice('安装包校验没通过（可能下载不完整），已改用浏览器下载。');
        }
        void Linking.openURL(url).catch(() => {});
        return;
      }
      const ok = await installApk(res.uri);
      if (!ok) void Linking.openURL(url).catch(() => {});
    } catch {
      setNotice('下载失败，已改用浏览器打开。');
      void Linking.openURL(url).catch(() => {});
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  };

  const campus = effectiveCampus(settings);
  const name = settings.major || user?.name || '未设置专业';
  const initial = name.slice(0, 1);

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingHorizontal: isWide ? layout.pagePadding : spacing.lg,
        paddingBottom: 130,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ width: '100%', maxWidth: isWide ? 840 : undefined, alignSelf: 'center' }}>
      <Reveal index={0}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 24, fontWeight: '700', color: t.text }}>我的</Text>
          <PressScale
            scaleTo={0.93}
            haptic
            onPress={() => router.push('/settings')}
            contentStyle={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              paddingHorizontal: 13,
              paddingVertical: 7,
              borderRadius: radius.pill,
              backgroundColor: t.primarySoft,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: `${t.primary}38`,
            }}
          >
            <Ionicons name="settings-outline" size={15} color={t.primary} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: t.primary }}>设置</Text>
          </PressScale>
        </View>
      </Reveal>

      {showUpdate ? (
        <GlassPressable
          onPress={() => void startUpdate()}
          radiusValue={radius.md}
          intensity={18}
          style={{ marginTop: spacing.md }}
          contentStyle={{ paddingVertical: 12, paddingHorizontal: 14 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 11,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: t.primarySoft,
                marginRight: 10,
              }}
            >
              <Ionicons name="arrow-up-circle-outline" size={19} color={t.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: t.text }} numberOfLines={1}>
                发现新版本 v{update.manifest?.version}
              </Text>
              <Text style={{ fontSize: 10.5, color: t.textTertiary, marginTop: 2 }} numberOfLines={1}>
                当前 v{APP_VERSION}
                {formatSize(update.manifest?.size) ? ` · ${formatSize(update.manifest?.size)}` : ''}
                {downloading
                  ? ` · 下载中 ${progress ?? 0}%`
                  : Platform.OS === 'ios'
                    ? ' · 点这里去 TestFlight 安装'
                    : supportsInAppInstall
                      ? ' · 点这里下载并安装'
                      : ' · 点这里下载安装包'}
              </Text>
            </View>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: t.primary }}>
              {downloading ? `${progress ?? 0}%` : '更新'}
            </Text>
          </View>
        </GlassPressable>
      ) : null}

      {notice ? (
        <Text style={{ fontSize: 11.5, color: t.accent, marginTop: 6, lineHeight: 17 }}>{notice}</Text>
      ) : null}

      <GuideCard
        id="me"
        icon="person-outline"
        title="这里能改的东西"
        points={[
          '上面是专业和校区，点右上角「设置」可以改（校区决定空闲教室的范围）',
          '五个入口：电费·一卡通、空闲教室、成绩查询、考试安排、校历',
          '有新版时顶部会出现更新横幅，点一下直接下载并安装',
        ]}
      />

      <Reveal index={0}>
        <GlassSurface style={{ marginTop: spacing.md }} contentStyle={{ padding: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 20,
                backgroundColor: t.primarySoft,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: `${t.primary}26`,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: t.primary, fontSize: 24, fontWeight: '700' }}>{initial}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={{ color: t.text, fontSize: 19, fontWeight: '700' }}>{name}</Text>
                <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: t.primarySoft }}>
                  <Text style={{ color: t.primary, fontSize: 10.5, fontWeight: '600' }}>{campus}校区</Text>
                </View>
              </View>
              <Text style={{ color: t.textTertiary, fontSize: 12, marginTop: 5 }}>
                {`四川农业大学 · 第 ${week} 教学周`}
              </Text>
            </View>
            <PressScale
              scaleTo={0.93}
              haptic
              onPress={() => router.push('/changelog' as Href)}
              contentStyle={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 99,
                backgroundColor: t.surfaceAlt,
              }}
            >
              <Ionicons name="time-outline" size={13} color={t.textSecondary} />
              <Text style={{ color: t.textSecondary, fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                v{APP_VERSION}
              </Text>
            </PressScale>
          </View>

          <View
            style={{
              flexDirection: 'row',
              marginTop: 18,
              paddingTop: 14,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: t.border,
            }}
          >
            {[
              { label: '课程', value: courses.length },
              { label: '教学周', value: `第 ${week} 周` },
              { label: '专注次数', value: sessions.length },
            ].map((s, i) => (
              <View key={s.label} style={{ flex: 1, alignItems: i === 1 ? 'center' : i === 2 ? 'flex-end' : 'flex-start' }}>
                <Text style={{ color: t.text, fontSize: 16, fontWeight: '700' }}>{s.value}</Text>
                <Text style={{ color: t.textTertiary, fontSize: 10.5, marginTop: 2 }}>{s.label}</Text>
              </View>
            ))}
          </View>
        </GlassSurface>
      </Reveal>

      <Reveal index={1}>
      <View style={{ marginTop: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 }}>
          <Ionicons name="sparkles-outline" size={13} color={t.textTertiary} />
          <Text style={{ fontSize: 11.5, color: t.textTertiary }}>
            空闲教室是教务真实课表；电费 / 一卡通已接入学校一卡通页面
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {SERVICES.map((s) => {
            const tint = t.scheme === 'dark' ? s.darkColor : s.color;
            return (
            <GlassPressable
              key={s.key}
              onPress={() => router.push(ROUTES[s.key] ?? (`/campus/${s.key}` as Href))}
              style={{ width: isWide ? '31.8%' : '48%' }}
              radiusValue={radius.md}
              intensity={18}
              contentStyle={{ paddingVertical: 15, paddingHorizontal: 12, gap: 9 }}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 12,
                  backgroundColor: `${tint}22`,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name={s.icon} size={s.iconSize ?? 18} color={tint} />
              </View>
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>{s.label}</Text>
              {s.hint ? (
                <Text style={{ fontSize: 9.5, color: t.textTertiary, marginTop: -3 }}>{s.hint}</Text>
              ) : null}
            </GlassPressable>
            );
          })}
        </View>
      </View>

      </Reveal>

      <Reveal index={2}>
      <View style={{ marginTop: spacing.xl }}>
        <SectionTitle title="设置" />
        <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
          <ListRow
            icon="options-outline"
            title="外观、动效与触感"
            subtitle={`${
              settings.theme === 'system' ? '跟随系统' : settings.theme === 'dark' ? '深色' : '浅色'
            } · 动效${
              ({ lively: '灵动', standard: '标准', calm: '克制', off: '关闭' } as const)[settings.motionPreset ?? 'standard']
            } · 震动${
              ({ off: '关闭', soft: '轻柔', standard: '标准', crisp: '清脆' } as const)[settings.hapticPreset ?? 'standard']
            }`}
            onPress={() => router.push('/settings')}
          />
          <View style={{ height: 1, backgroundColor: t.border }} />
          <ListRow
            icon="calendar-outline"
            title="学期与周次"
            subtitle={`${settings.termName} · 共 ${settings.totalWeeks} 周`}
            onPress={() => router.push('/settings')}
          />
          <View style={{ height: 1, backgroundColor: t.border }} />
          <ListRow
            icon="shield-checkmark-outline"
            title="川农统一认证"
            subtitle={authUser ? `已登录：${authUser.username}` : '登录后一键同步课表、成绩与考试'}
            onPress={() => router.push('/auth-login' as Href)}
          />
          <View style={{ height: 1, backgroundColor: t.border }} />
          <ListRow
            icon="cloud-download-outline"
            title="教务课表导入"
            subtitle="导入学校教务系统的课程"
            onPress={() => router.push('/import')}
          />
          <View style={{ height: 1, backgroundColor: t.border }} />
          <ListRow icon="information-circle-outline" title="关于泥龙课表" onPress={() => router.push('/about')} />
        </Card>
      </View>

      <Text style={{ textAlign: 'center', fontSize: 11, color: t.textTertiary, marginTop: spacing.xl }}>
        {`泥龙课表 v${APP_VERSION} · 四川农业大学校园助手`}
      </Text>
      </Reveal>
      </View>
    </ScrollView>
  );
}
