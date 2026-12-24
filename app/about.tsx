import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Image, Linking, Platform, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { PressScale, Reveal } from '@/components/motion';
import { Badge, Card, GhostButton, ListRow, SectionTitle } from '@/components/UIKit';
import { spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { APP_VERSION } from '@/lib/version';
import { IOS_INSTALL_PAGE, downloadApk, installApk, supportsInAppInstall } from '@/lib/apkUpdate';
import { formatSize, useUpdate } from '@/lib/update';

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; title: string; desc: string }[] = [
  { icon: 'sunny-outline', title: '今天', desc: '一眼看清现在上什么课、还有多久下课' },
  { icon: 'calendar-outline', title: '课表', desc: '10 节次网格（按教务处作息）、单双周、多时段课程' },
  { icon: 'timer-outline', title: '专注', desc: '番茄钟 + 热力图，记录每天的专注时长' },
  { icon: 'flash-outline', title: '校园服务', desc: '电费与一卡通（真实余额 / 流水 / 充值）、空闲教室（教务真实课表）' },
];

export default function AboutScreen() {
  const update = useUpdate(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const startUpdate = useCallback(async () => {
    const url = update.manifest?.apkUrl;
    if (downloading) return;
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
    try {
      const res = await downloadApk(url, (v) => setProgress(v), undefined, update.manifest?.md5);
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
  }, [downloading, update.manifest]);
  const shareApp = useCallback(async () => {
    const message = [
      '推荐一个零广告、本地优先的川农课表助手「泥龙课表」：',
      'iPhone / iPad / Android 同源，支持统一认证同步课表/考试/成绩、大号桌面小组件与番茄钟。',
      'Android & 官网：https://sicau-pocket.com/download.html',
      'iPhone / iPad 内测（TestFlight）：https://testflight.apple.com/join/7mSpTb1f',
    ].join('\n');
    try {
      await Share.share({ message });
    } catch {
      /* 用户取消或系统不支持时不打扰 */
    }
  }, []);

  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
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
        <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>关于</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <Reveal index={0}>
          <View style={{ alignItems: 'center', paddingVertical: spacing.lg }}>
            <Image
              source={require('../assets/images/icon-ui.png')}
              style={{ width: 84, height: 84, borderRadius: 20 }}
              resizeMode="cover"
            />
            <Text style={{ fontSize: 20, fontWeight: '700', color: t.text, marginTop: 14 }}>泥龙课表</Text>
            <Text style={{ fontSize: 12, color: t.textTertiary, marginTop: 4 }}>{`四川农业大学校园助手 · v${APP_VERSION}`}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Badge text="iOS · Android" />
              <Badge text="MIT" />
            </View>
          </View>

          <Card>
            <Text style={{ fontSize: 13, color: t.textSecondary, lineHeight: 20 }}>
              专为川农同学打造的轻量校园 App：查课表、算空闲、记专注、看电费与饭卡，参考 ZZUPocket 思路使用 Expo + React Native 构建。
            </Text>
          </Card>
        </Reveal>

        <Reveal index={1}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle title="核心模块" />
            <Card style={{ paddingVertical: 6 }}>
              {FEATURES.map((f, i) => (
                <View key={f.title}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 12,
                        backgroundColor: t.primarySoft,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name={f.icon} size={17} color={t.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>{f.title}</Text>
                      <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 2 }}>{f.desc}</Text>
                    </View>
                  </View>
                  {i < FEATURES.length - 1 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} /> : null}
                </View>
              ))}
            </Card>
          </View>
        </Reveal>

        <Reveal index={2}>
          <View style={{ marginTop: spacing.xl }}>
            <SectionTitle title="隐私" />
            <Card>
              <Text style={{ fontSize: 12.5, color: t.textSecondary, lineHeight: 20 }}>
                所有课程、专注记录与个人设置仅保存在本机，登录均在学校官方网页内完成，App 不接触密码。
              </Text>
              <GhostButton
                label="查看完整隐私说明"
                icon="shield-checkmark-outline"
                onPress={() => router.push('/privacy')}
                style={{ marginTop: 10 }}
              />
            </Card>
          </View>
        </Reveal>

        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="版本" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            {Platform.OS === 'ios' ? (
              <ListRow
                icon="logo-apple"
                title="iOS 版更新"
                subtitle={`当前 v${APP_VERSION} · 新版本通过 TestFlight 推送，打开 TestFlight 点「更新」即可`}
                onPress={() => void Linking.openURL(IOS_INSTALL_PAGE).catch(() => {})}
              />
            ) : (
              <>
                <ListRow
                  icon="cloud-download-outline"
                  title={update.checking ? '正在检查更新…' : downloading ? '正在下载更新' : '检查更新'}
                  subtitle={
                    update.checking
                      ? `当前 v${APP_VERSION}，正在检查…`
                      : downloading
                        ? `正在下载 ${progress ?? 0}%，下载完会自动弹出安装`
                        : update.hasUpdate && update.manifest
                          ? `发现 v${update.manifest.version}${formatSize(update.manifest.size) ? ` · ${formatSize(update.manifest.size)}` : ''}${supportsInAppInstall ? '，点这里下载并安装' : '，点这里下载'}`
                          : update.checked && update.manifest
                            ? `当前 v${APP_VERSION}，已是最新`
                            : update.checked
                              ? `当前 v${APP_VERSION}，检查失败（可能没联网），点这里重试`
                              : `当前 v${APP_VERSION}`
                  }
                  onPress={() => {
                    if (update.hasUpdate && update.manifest) {
                      void startUpdate();
                    } else {
                      void update.check(true);
                    }
                  }}
                />
                {notice ? (
                  <Text style={{ fontSize: 11.5, color: t.accent, marginTop: 8, lineHeight: 17 }}>{notice}</Text>
                ) : null}
                {update.hasUpdate && update.manifest ? (
                  <>
                    <View style={{ height: 1, backgroundColor: t.border }} />
                    <ListRow
                      icon="close-circle-outline"
                      title="忽略这个版本"
                      subtitle={`不再提示 v${update.manifest.version}`}
                      onPress={() => void update.dismiss()}
                    />
                  </>
                ) : null}
              </>
            )}
            <View style={{ height: 1, backgroundColor: t.border }} />
            <ListRow
              icon="time-outline"
              title="版本更新记录"
              subtitle={`查看 v${APP_VERSION} 及历史版本变化`}
              onPress={() => router.push('/changelog' as never)}
            />
          </Card>
        </View>

        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="推荐" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            <ListRow
              icon="share-social-outline"
              title="分享给同学"
              subtitle="一键发送官网下载页与 iOS / iPad TestFlight 内测链接"
              onPress={() => void shareApp()}
            />
          </Card>
        </View>

        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="备案" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            <ListRow
              icon="document-text-outline"
              title="蜀ICP备2026071533号-2A"
              subtitle="APP 备案 · 点这里到工信部备案系统核验"
              onPress={() => Linking.openURL('https://beian.miit.gov.cn/').catch(() => {})}
            />
            <View style={{ height: 1, backgroundColor: t.border }} />
            <ListRow
              icon="globe-outline"
              title="蜀ICP备2026071533号-1"
              subtitle="网站备案 · 泥龙课表官网"
              onPress={() => Linking.openURL('https://sicau-pocket.com').catch(() => {})}
            />
          </Card>
        </View>

        <View style={{ marginTop: spacing.xl }}>
          <SectionTitle title="链接" />
          <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
            <ListRow
              icon="logo-github"
              title="ZZUPocket（参考项目）"
              subtitle="3beuml/ZZUPocket · Kotlin + Compose"
              onPress={() => Linking.openURL('https://github.com/3beuml/ZZUPocket').catch(() => {})}
            />
            <View style={{ height: 1, backgroundColor: t.border }} />
            <ListRow
              icon="school-outline"
              title="四川农业大学"
              subtitle="www.sicau.edu.cn"
              onPress={() => Linking.openURL('https://www.sicau.edu.cn').catch(() => {})}
            />
            <View style={{ height: 1, backgroundColor: t.border }} />
            <ListRow
              icon="shield-checkmark-outline"
              title="川农e认证"
              subtitle="auth.sicau.edu.cn"
              onPress={() => Linking.openURL('https://auth.sicau.edu.cn').catch(() => {})}
            />
          </Card>
        </View>

        <Text style={{ textAlign: 'center', fontSize: 10.5, color: t.textTertiary, marginTop: spacing.xl, lineHeight: 17 }}>
          本项目为个人学习作品，与四川农业大学官方无关{'\n'}如涉及数据接口，请遵守学校相关管理规定
        </Text>
      </ScrollView>
    </AppBackground>
  );
}
