import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { FlatList, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, GhostButton } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import {
  clearDiagLogs,
  exportDiagLogs,
  getDiagLogs,
  subscribeDiagLogs,
  type DiagCategory,
} from '@/lib/diagLog';

const LAST_CRASH_KEY = '@sicau-pocket/lastCrash/v1';
const CATEGORIES: ('all' | DiagCategory)[] = ['all', 'auth', 'session', 'academic', 'network', 'storage'];

export default function DiagLogScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<'all' | DiagCategory>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [lastCrash, setLastCrash] = useState<string | null>(null);

  useEffect(() => {
    void AsyncStorage.getItem(LAST_CRASH_KEY)
      .then((val) => {
        if (val && val.trim()) setLastCrash(val);
      })
      .catch(() => {});
  }, []);

  const logs = useSyncExternalStore(
    subscribeDiagLogs,
    () => getDiagLogs(),
    () => [],
  );

  const filtered = useMemo(() => {
    const list = cat === 'all' ? [...logs] : logs.filter((item) => item.category === cat);
    return list.reverse();
  }, [cat, logs]);

  const handleShare = async () => {
    const text = exportDiagLogs(false);
    if (!text) {
      setNotice('当前没有可导出的日志');
      return;
    }
    try {
      await Share.share({ message: text });
      setNotice('已打开脱敏日志分享面板（不含密码、Cookie 或学号明文）');
    } catch {
      setNotice('分享面板打开失败');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: spacing.lg,
          paddingTop: 8,
          paddingBottom: 6,
        }}
      >
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={t.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>诊断日志（脱敏）</Text>
          <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 1 }}>
            共 {logs.length} 条 · 自动隐藏学号、手机号、密码与 Cookie
          </Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: spacing.lg, paddingVertical: 6, gap: 10 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {CATEGORIES.map((c) => {
            const active = cat === c;
            return (
              <Pressable
                key={c}
                onPress={() => setCat(c)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: radius.pill,
                  backgroundColor: active ? t.primary : t.surfaceAlt,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: active ? '700' : '500', color: active ? t.onPrimary : t.textSecondary }}>
                  {c === 'all' ? '全部' : c}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <GhostButton label="分享脱敏日志" icon="share-outline" onPress={() => void handleShare()} />
          </View>
          <View style={{ flex: 1 }}>
            <GhostButton
              label="清空日志"
              icon="trash-outline"
              onPress={() => {
                clearDiagLogs();
                setNotice('日志已清空');
              }}
            />
          </View>
        </View>
        {notice ? <Text style={{ fontSize: 11.5, color: t.textSecondary }}>{notice}</Text> : null}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(entry) => String(entry.id)}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: 6, paddingBottom: 60 }}
        showsVerticalScrollIndicator={false}
        initialNumToRender={20}
        maxToRenderPerBatch={20}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        ListHeaderComponent={
          lastCrash ? (
            <Card style={{ backgroundColor: t.dangerSoft, borderColor: 'transparent', gap: 8, marginBottom: 10 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.danger }}>检测到上次未捕获异常（脱敏）</Text>
              <Text selectable numberOfLines={8} style={{ fontSize: 11, color: t.text, lineHeight: 16 }}>
                {lastCrash}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <GhostButton
                    label="分享崩溃报告"
                    icon="share-outline"
                    onPress={() => void Share.share({ message: lastCrash }).catch(() => {})}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <GhostButton
                    label="清除记录"
                    icon="trash-outline"
                    onPress={() => {
                      void AsyncStorage.removeItem(LAST_CRASH_KEY).catch(() => {});
                      setLastCrash(null);
                      setNotice('已清除上次崩溃记录');
                    }}
                  />
                </View>
              </View>
            </Card>
          ) : undefined
        }
        ListEmptyComponent={
          <Card>
            <Text style={{ fontSize: 12.5, color: t.textSecondary }}>暂无日志记录</Text>
          </Card>
        }
        renderItem={({ item: entry, index }) => {
          const time = new Date(entry.at).toLocaleTimeString('zh-CN', { hour12: false });
          let msg = entry.message;
          if (entry.sensitive) {
            for (const k of Object.keys(entry.sensitive)) {
              msg = msg.replaceAll(`{${k}}`, '<redacted>');
            }
          }
          const levelColor =
            entry.level === 'error' ? t.danger : entry.level === 'notice' ? t.accent : t.primary;
          return (
            <View
              style={{
                paddingVertical: 10,
                paddingHorizontal: 12,
                backgroundColor: t.surface,
                borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                borderTopColor: t.border,
                borderTopLeftRadius: index === 0 ? radius.md : 0,
                borderTopRightRadius: index === 0 ? radius.md : 0,
                borderBottomLeftRadius: index === filtered.length - 1 ? radius.md : 0,
                borderBottomRightRadius: index === filtered.length - 1 ? radius.md : 0,
                gap: 3,
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: '600', color: levelColor }}>
                {`${time} · ${entry.level.toUpperCase()} · ${entry.category}`}
              </Text>
              <Text style={{ fontSize: 12, color: t.text, lineHeight: 18 }}>{msg}</Text>
            </View>
          );
        }}
      />
      </View>
    </View>
  );
}
