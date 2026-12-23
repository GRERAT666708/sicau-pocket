import AsyncStorage from '@react-native-async-storage/async-storage';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar, setStatusBarStyle } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { Appearance, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { hydrate, useAppState } from '@/lib/store';
import { hydrateClassrooms } from '@/lib/classroom';
import { hydrateGrades } from '@/lib/grades';
import { hydrateExams } from '@/lib/exams';
import { hydrateFocusTodos } from '@/lib/focusTodos';
import { sicauAuth } from '@/lib/sicauAuth';
import { startWidgetSync } from '@/lib/widgetSync';
import { ensureMaintenanceTask, startReminderSync } from '@/lib/backgroundTasks';
import { startNotificationTapRouting } from '@/lib/reminders';
import { md5SelfTestEnabled, runMd5SelfTest } from '@/lib/selfTest';
import { takeWhatsNew, type WhatsNewInfo } from '@/lib/whatsNew';
import { WhatsNewModal } from '@/components/WhatsNew';
import { stackTransition } from '@/components/motion';
import { useTheme } from '@/hooks/useTheme';
import { redactText } from '@/lib/diagLog';

const LAST_CRASH_KEY = '@sicau-pocket/lastCrash/v1';

void SplashScreen.preventAutoHideAsync().catch(() => {});

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null; info: string }
> {
  state: { error: Error | null; info: string } = { error: null, info: '' };

  static getDerivedStateFromError(error: Error) {
    return { error, info: '' };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    void SplashScreen.hideAsync().catch(() => {});
    const summary = redactText(
      `[${new Date().toISOString()}] ${error.name}: ${error.message}\n${(error.stack ?? '').slice(0, 1600)}\n${(errorInfo.componentStack ?? '').slice(0, 800)}`,
    );
    this.setState({ info: summary });
    void AsyncStorage.setItem(LAST_CRASH_KEY, summary).catch(() => {});
  }

  render() {
    if (!this.state.error) return this.props.children;
    const message = this.state.info || `${this.state.error.name}: ${this.state.error.message}`;
    return (
      <View style={{ flex: 1, backgroundColor: '#0B1210', paddingHorizontal: 24, paddingTop: 72, paddingBottom: 36 }}>
        <StatusBar style="light" />
        <Text style={{ fontSize: 20, fontWeight: '700', color: '#F0F6F3' }}>泥龙课表遇到了意外错误</Text>
        <Text style={{ fontSize: 13, color: '#B6CAC3', marginTop: 8, lineHeight: 20 }}>
          已记录脱敏诊断信息到本地，你可以先复制/分享错误信息反馈排查，或点下方重试启动。
        </Text>
        <ScrollView
          style={{
            flex: 1,
            marginTop: 16,
            borderRadius: 12,
            backgroundColor: '#16221E',
            borderWidth: 1,
            borderColor: '#2F433B',
            padding: 12,
          }}
        >
          <Text selectable style={{ fontSize: 11.5, lineHeight: 18, color: '#F28B82' }}>
            {message}
          </Text>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
          <Pressable
            onPress={() => void Share.share({ message }).catch(() => {})}
            style={{
              flex: 1,
              paddingVertical: 13,
              borderRadius: 999,
              backgroundColor: '#20302A',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', color: '#F0F6F3' }}>分享错误日志</Text>
          </Pressable>
          <Pressable
            onPress={() => this.setState({ error: null, info: '' })}
            style={{
              flex: 1,
              paddingVertical: 13,
              borderRadius: 999,
              backgroundColor: '#6ED1AE',
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#062017' }}>重试启动</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

function RootContent() {
  const { hydrated, settings } = useAppState();
  const t = useTheme();
  const [ready, setReady] = useState(false);
  const [whatsNew, setWhatsNew] = useState<WhatsNewInfo | null>(null);

  useEffect(() => {
    try {
      Appearance.setColorScheme?.(settings.theme === 'system' ? 'unspecified' : settings.theme);
    } catch {
      // 某些 Web/旧环境不支持运行时切换系统配色
    }
  }, [settings.theme]);

  useEffect(() => {
    setStatusBarStyle(t.scheme === 'dark' ? 'light' : 'dark', true);
  }, [t.scheme]);

  useEffect(() => {
    hydrate().finally(() => setReady(true));
    void hydrateClassrooms().catch(() => {});
    void hydrateGrades().catch(() => {});
    void hydrateExams().catch(() => {});
    void hydrateFocusTodos().catch(() => {});
    void sicauAuth.restoreSession().catch(() => {});
  }, []);

  useEffect(() => {
    if (ready && hydrated) void SplashScreen.hideAsync().catch(() => {});
  }, [ready, hydrated]);

  // 打包时给 EXPO_PUBLIC_MD5_SELFTEST=1 才会跑：真机上验证下载+md5 校验链路
  useEffect(() => {
    if (md5SelfTestEnabled()) void runMd5SelfTest();
  }, []);

  // 更新后第一次启动：弹一次「这次更新了什么」
  useEffect(() => {
    if (!ready || !hydrated) return;
    void takeWhatsNew().then(setWhatsNew).catch(() => {});
  }, [ready, hydrated]);

  // 课表变化时把「今天」写进 widget.json，供桌面小组件读取
  useEffect(() => {
    if (!ready || !hydrated) return;
    return startWidgetSync();
  }, [ready, hydrated]);

  // 上课提醒：课表/设置一变就重排（前台兜底，后台任务不保证准点）
  useEffect(() => {
    if (!ready || !hydrated) return;
    return startReminderSync();
  }, [ready, hydrated]);

  // 注册后台维护任务（小组件数据 + 提醒补排，系统决定多久跑一次，最短 15 分钟）
  useEffect(() => {
    if (!ready || !hydrated) return;
    void ensureMaintenanceTask().catch(() => {});
  }, [ready, hydrated]);

  // 点上课提醒的通知 → 打开课表
  useEffect(() => {
    if (!ready || !hydrated) return;
    return startNotificationTapRouting((route) => router.push(route as never));
  }, [ready, hydrated]);

  return (
    <SafeAreaProvider>
      <StatusBar style={t.scheme === 'dark' ? 'light' : 'dark'} animated />
      {!ready || !hydrated ? (
        <View style={{ flex: 1, backgroundColor: t.bg }} />
      ) : (
        <>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: t.bg },
              ...stackTransition,
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="course/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="course/edit" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="campus/[kind]" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="import" />
            <Stack.Screen name="web-import" />
            <Stack.Screen name="grades" />
            <Stack.Screen name="grade-import" options={{ presentation: 'card' }} />
            <Stack.Screen name="exams" />
            <Stack.Screen name="auth-login" />
            <Stack.Screen name="diag-log" />
            <Stack.Screen name="calendar" />
            <Stack.Screen name="privacy" options={{ headerShown: false }} />
            <Stack.Screen name="about" />
            <Stack.Screen name="changelog" />
          </Stack>
          <WhatsNewModal info={whatsNew} onClose={() => setWhatsNew(null)} />
        </>
      )}
    </SafeAreaProvider>
  );
}

export default function RootLayout() {
  return (
    <RootErrorBoundary>
      <RootContent />
    </RootErrorBoundary>
  );
}
