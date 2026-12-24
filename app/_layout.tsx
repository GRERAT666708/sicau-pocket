import AsyncStorage from '@react-native-async-storage/async-storage';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar, setStatusBarStyle } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { Appearance, Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { hydrate, actions, useAppState } from '@/lib/store';
import { hydrateExams } from '@/lib/exams';
import { sicauAuth } from '@/lib/sicauAuth';
import { startWidgetSync } from '@/lib/widgetSync';
import { ensureMaintenanceTask, startReminderSync } from '@/lib/backgroundTasks';
import { startNotificationTapRouting } from '@/lib/reminders';
import { md5SelfTestEnabled, runMd5SelfTest } from '@/lib/selfTest';
import { takeWhatsNew, type WhatsNewInfo } from '@/lib/whatsNew';
import { WhatsNewModal } from '@/components/WhatsNew';
import { stackTransitionFor, useSystemReducedMotion } from '@/components/motion';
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

/** RN 0.88 已移除 InteractionManager；在首帧绘制提交后再启动非关键后台任务 */
function deferAfterFirstFrame(fn: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const raf = requestAnimationFrame(() => {
    timer = setTimeout(fn, 0);
  });
  return () => {
    cancelAnimationFrame(raf);
    if (timer) clearTimeout(timer);
  };
}

function RootContent() {
  const { hydrated, settings } = useAppState();
  const t = useTheme();
  const systemReduced = useSystemReducedMotion();
  const [ready, setReady] = useState(false);
  const [whatsNew, setWhatsNew] = useState<WhatsNewInfo | null>(null);
  const stackOptions = stackTransitionFor(settings.motionPreset, systemReduced);
  const modalSheetOptions =
    Platform.OS === 'ios'
      ? ({
          presentation: 'formSheet' as const,
          sheetGrabberVisible: true,
          sheetCornerRadius: 28,
          sheetExpandsWhenScrolledToEdge: true,
        })
      : ({ presentation: 'modal' as const, animation: settings.motionPreset === 'off' ? ('none' as const) : ('slide_from_bottom' as const) });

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

  // 冷启动关键路径仅拉起主状态与考试，避免非首屏存储与钥匙串阻塞首帧
  useEffect(() => {
    Promise.all([hydrate(), hydrateExams()]).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready || !hydrated) return;
    return deferAfterFirstFrame(() => {
      void sicauAuth
        .restoreSession()
        .then((user) => {
          if (user?.displayName) actions.backfillProfile({ name: user.displayName });
        })
        .catch(() => {});
    });
  }, [ready, hydrated]);

  useEffect(() => {
    if (ready && hydrated) void SplashScreen.hideAsync().catch(() => {});
  }, [ready, hydrated]);

  // 打包时给 EXPO_PUBLIC_MD5_SELFTEST=1 才会跑：真机上验证下载+md5 校验链路
  useEffect(() => {
    if (md5SelfTestEnabled()) void runMd5SelfTest();
  }, []);

  // 更新后第一次启动：弹一次「这次更新了什么」（首帧后延迟执行）
  useEffect(() => {
    if (!ready || !hydrated) return;
    let cancelled = false;
    const cancel = deferAfterFirstFrame(() => {
      void takeWhatsNew()
        .then((info) => {
          if (!cancelled) setWhatsNew(info);
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
      cancel();
    };
  }, [ready, hydrated]);

  // 课表变化时把「今天」写进 widget.json（首帧交互就绪后再启动）
  useEffect(() => {
    if (!ready || !hydrated) return;
    let cleanup: (() => void) | undefined;
    const cancel = deferAfterFirstFrame(() => {
      cleanup = startWidgetSync();
    });
    return () => {
      cancel();
      cleanup?.();
    };
  }, [ready, hydrated]);

  // 上课提醒：首帧交互就绪后再订阅重排
  useEffect(() => {
    if (!ready || !hydrated) return;
    let cleanup: (() => void) | undefined;
    const cancel = deferAfterFirstFrame(() => {
      cleanup = startReminderSync();
    });
    return () => {
      cancel();
      cleanup?.();
    };
  }, [ready, hydrated]);

  // 注册后台维护任务（首帧交互就绪后再注册）
  useEffect(() => {
    if (!ready || !hydrated) return;
    return deferAfterFirstFrame(() => {
      void ensureMaintenanceTask().catch(() => {});
    });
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
              ...stackOptions,
            }}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="course/[id]" options={modalSheetOptions} />
            <Stack.Screen name="course/edit" options={modalSheetOptions} />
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
