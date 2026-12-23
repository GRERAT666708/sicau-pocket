import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBackground } from '@/components/AppBackground';
import { Reveal } from '@/components/motion';
import { Badge, Card } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { CHANGELOG } from '@/lib/changelog';
import { APP_VERSION } from '@/lib/version';

function compareVersionsDesc(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export default function ChangelogScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const entries = Object.entries(CHANGELOG).sort(([a], [b]) => compareVersionsDesc(a, b));

  return (
    <AppBackground maxWidth={760}>
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: spacing.lg,
            paddingTop: 8,
            paddingBottom: 8,
          }}
        >
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/me'))}
            hitSlop={12}
            style={{ paddingRight: 2 }}
          >
            <Ionicons name="chevron-back" size={24} color={t.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 19, fontWeight: '700', color: t.text }}>版本更新记录</Text>
            <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 1 }}>
              当前安装 v{APP_VERSION} · 共 {entries.length} 个历史版本
            </Text>
          </View>
          <Badge text={`v${APP_VERSION}`} tone="primary" />
        </View>

        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.sm,
            paddingBottom: Math.max(insets.bottom + 44, 60),
          }}
          showsVerticalScrollIndicator={false}
        >
          {entries.map(([version, notes], idx) => {
            const isCurrent = version === APP_VERSION;
            const isLast = idx === entries.length - 1;
            return (
              <Reveal key={version} index={Math.min(idx, 6)}>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  {/* 左侧时间线轴 */}
                  <View style={{ width: 16, alignItems: 'center' }}>
                    <View
                      style={{
                        width: isCurrent ? 12 : 9,
                        height: isCurrent ? 12 : 9,
                        borderRadius: 6,
                        marginTop: 18,
                        backgroundColor: isCurrent ? t.primary : t.border,
                        borderWidth: isCurrent ? 2.5 : 0,
                        borderColor: t.primarySoft,
                      }}
                    />
                    {!isLast ? (
                      <View
                        style={{
                          flex: 1,
                          width: 1.5,
                          backgroundColor: t.border,
                          marginTop: 4,
                          opacity: 0.7,
                        }}
                      />
                    ) : null}
                  </View>

                  {/* 右侧版本卡片 */}
                  <Card
                    style={{
                      flex: 1,
                      marginBottom: spacing.md,
                      gap: 10,
                      borderColor: isCurrent ? `${t.primary}66` : undefined,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text
                          style={{
                            fontSize: 16.5,
                            fontWeight: '800',
                            color: isCurrent ? t.primary : t.text,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          v{version}
                        </Text>
                        {isCurrent ? (
                          <View
                            style={{
                              backgroundColor: t.primarySoft,
                              paddingHorizontal: 7,
                              paddingVertical: 2,
                              borderRadius: radius.pill,
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '700', color: t.primary }}>当前版本</Text>
                          </View>
                        ) : idx === 0 ? (
                          <View
                            style={{
                              backgroundColor: t.accentSoft,
                              paddingHorizontal: 7,
                              paddingVertical: 2,
                              borderRadius: radius.pill,
                            }}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '700', color: t.accent }}>最新记录</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={{ fontSize: 11, color: t.textTertiary }}>{notes.length} 项变化</Text>
                    </View>

                    <View style={{ gap: 7 }}>
                      {notes.map((line, i) => (
                        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
                          <View
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: 2.5,
                              marginTop: 7,
                              backgroundColor: isCurrent ? t.primary : t.textTertiary,
                              opacity: isCurrent ? 1 : 0.7,
                            }}
                          />
                          <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 20, color: t.textSecondary }}>
                            {line}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </Card>
                </View>
              </Reveal>
            );
          })}
        </ScrollView>
      </View>
    </AppBackground>
  );
}
