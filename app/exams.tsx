import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Reveal } from '@/components/motion';
import { SyncProgressCard } from '@/components/SyncProgressCard';
import { Badge, Card, GhostButton, PrimaryButton, SectionTitle } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { triggerHaptic } from '@/lib/haptics';
import { DEFAULT_TERM_START_DATES } from '@/lib/date';
import { annotateExamTerms, clearExams, saveExams, useExams, type ExamItem } from '@/lib/exams';
import { sicauAcademic, type QueryProgress } from '@/lib/sicauAcademic';
import { actions } from '@/lib/store';

type TypeFilter = 'all' | 'primary' | 'makeup';

const UNKNOWN_TERM = '__unknown__';

export default function ExamsScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const authUser = useSicauAuthUser();
  const { items, at } = useExams();

  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<QueryProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [termFilter, setTermFilter] = useState<string>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const annotated = useMemo(() => annotateExamTerms(items, DEFAULT_TERM_START_DATES), [items]);

  const terms = useMemo(() => {
    const set = new Set<string>();
    let hasUnknown = false;
    for (const item of annotated) {
      const key = item.term || item.inferredTerm;
      if (key) set.add(key);
      else hasUnknown = true;
    }
    const list = Array.from(set).sort((a, b) => b.localeCompare(a));
    if (hasUnknown) list.push(UNKNOWN_TERM);
    return list;
  }, [annotated]);

  const filtered = useMemo(() => {
    return annotated.filter((item) => {
      if (typeFilter === 'primary' && item.isResit) return false;
      if (typeFilter === 'makeup' && !item.isResit) return false;
      if (termFilter !== 'all') {
        const key = item.term || item.inferredTerm || UNKNOWN_TERM;
        if (key !== termFilter) return false;
      }
      return true;
    });
  }, [annotated, typeFilter, termFilter]);

  const groups = useMemo(() => {
    const map = new Map<string, ExamItem[]>();
    for (const item of filtered) {
      const key = item.term || item.inferredTerm || UNKNOWN_TERM;
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === UNKNOWN_TERM) return 1;
      if (b === UNKNOWN_TERM) return -1;
      return b.localeCompare(a);
    });
  }, [filtered]);

  const handleSync = async () => {
    if (!authUser) {
      router.push('/auth-login' as never);
      return;
    }
    if (syncing) return;
    setSyncing(true);
    setError(null);
    setProgress({ steps: ['验证教务登录状态', '获取正考安排', '获取缓补考安排', '检查并合并考试数据'], activeIndex: 0 });
    try {
      const res = await sicauAcademic.fetchExams({
        forceRefresh: true,
        termStartDates: DEFAULT_TERM_START_DATES,
        onProgress: setProgress,
      });
      await saveExams(res.items, res.fetchedAt);
      actions.backfillProfile({
        name: res.detectedName ?? authUser.displayName,
        major: res.detectedMajor,
      });
      triggerHaptic('success');
    } catch (err) {
      setError(err instanceof Error ? err.message : '考试安排同步失败');
    } finally {
      setSyncing(false);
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
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/me'))} hitSlop={12}>
          <Ionicons name="chevron-back" size={24} color={t.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>考试安排</Text>
          <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 1 }}>
            {at ? `上次同步 ${new Date(at).toLocaleString('zh-CN', { hour12: false })}` : '还没有同步考试安排'}
          </Text>
        </View>
        <Pressable onPress={() => void handleSync()} hitSlop={10} disabled={syncing}>
          <Ionicons name="refresh-outline" size={22} color={syncing ? t.textTertiary : t.primary} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: 6, paddingBottom: 60, gap: spacing.md }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          authUser ? (
            <RefreshControl
              refreshing={syncing}
              onRefresh={() => void handleSync()}
              tintColor={t.primary}
              colors={[t.primary]}
            />
          ) : undefined
        }
      >
        {syncing && progress ? <SyncProgressCard progress={progress} title="正在同步考试安排" /> : null}

        {error ? (
          <Card style={{ backgroundColor: t.dangerSoft, borderColor: 'transparent', gap: 8 }}>
            <Text style={{ fontSize: 12.5, color: t.danger, lineHeight: 19 }}>
              {items.length > 0 ? `刷新失败（已保留上次数据）：${error}` : error}
            </Text>
            <GhostButton label="重新获取" icon="refresh-outline" onPress={() => void handleSync()} disabled={syncing} />
          </Card>
        ) : null}

        {items.length === 0 && !syncing ? (
          <Reveal>
            <Card style={{ backgroundColor: t.primarySoft, borderColor: 'transparent', gap: 10 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.primary }}>同步正考与缓补考安排</Text>
              <Text style={{ fontSize: 12.5, color: t.text, lineHeight: 20 }}>
                通过川农统一认证直连教务网，一次性拉取正考与缓补考列表。两路全部确认成功才会更新缓存，避免漏看任何一场考试。
              </Text>
              <PrimaryButton
                label={authUser ? '立即同步考试安排' : '先登录川农统一认证'}
                icon={authUser ? 'sync-outline' : 'log-in-outline'}
                onPress={() => void handleSync()}
              />
            </Card>
          </Reveal>
        ) : null}

        {items.length > 0 ? (
          <>
            {/* 考试类型筛选 */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(
                [
                  ['all', '全部'],
                  ['primary', '正考'],
                  ['makeup', '缓补考'],
                ] as [TypeFilter, string][]
              ).map(([key, label]) => (
                <FilterChip key={key} label={label} active={typeFilter === key} onPress={() => setTypeFilter(key)} />
              ))}
            </ScrollView>

            {/* 学期筛选 */}
            {terms.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                <FilterChip label="全部学期" active={termFilter === 'all'} onPress={() => setTermFilter('all')} />
                {terms.map((termKey) => (
                  <FilterChip
                    key={termKey}
                    label={termKey === UNKNOWN_TERM ? '学期待确认' : termKey}
                    active={termFilter === termKey}
                    onPress={() => setTermFilter(termKey)}
                  />
                ))}
              </ScrollView>
            ) : null}

            {filtered.length === 0 ? (
              <Card>
                <Text style={{ fontSize: 13, color: t.textSecondary }}>当前筛选条件下没有考试记录</Text>
              </Card>
            ) : (
              groups.map(([termKey, list]) => (
                <View key={termKey}>
                  <SectionTitle
                    title={termKey === UNKNOWN_TERM ? '学期待确认' : termKey}
                    action={`共 ${list.length} 场`}
                  />
                  <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
                    {list.map((it, idx) => (
                      <View
                        key={it.id}
                        style={{
                          paddingVertical: 12,
                          gap: 4,
                          borderTopWidth: idx === 0 ? 0 : 1,
                          borderTopColor: t.border,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: t.text }}>{it.course}</Text>
                          {it.isResit ? <Badge text="缓补考" tone="warn" /> : <Badge text="正考" tone="primary" />}
                        </View>
                        <Text style={{ fontSize: 12, color: t.textSecondary }}>
                          {it.time || '时间待定'}
                          {!it.term && it.inferredTerm ? '（学期按日期推测）' : ''}
                        </Text>
                        <Text style={{ fontSize: 11.5, color: t.textTertiary }}>
                          {[
                            it.location ? `地点：${it.location}` : '地点待定',
                            it.seat ? `座位：${it.seat}` : null,
                            it.teacher ? `教师：${it.teacher}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                        {it.note ? <Text style={{ fontSize: 11, color: t.textTertiary }}>{it.note}</Text> : null}
                      </View>
                    ))}
                  </Card>
                </View>
              ))
            )}

            <View style={{ gap: 10, marginTop: spacing.sm }}>
              <GhostButton label="刷新考试安排" icon="refresh-outline" onPress={() => void handleSync()} disabled={syncing} />
              {confirmClear ? (
                <Card style={{ paddingVertical: 12, gap: 10 }}>
                  <Text style={{ fontSize: 12.5, color: t.text }}>确定清空本机的考试缓存？</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        label="清空"
                        tone="danger"
                        onPress={() => {
                          void clearExams();
                          setConfirmClear(false);
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <GhostButton label="取消" onPress={() => setConfirmClear(false)} />
                    </View>
                  </View>
                </Card>
              ) : (
                <GhostButton label="清空考试记录" icon="trash-outline" onPress={() => setConfirmClear(true)} />
              )}
            </View>
          </>
        ) : null}
      </ScrollView>
      </View>
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: radius.pill,
        backgroundColor: active ? t.primary : t.surfaceAlt,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: active ? '700' : '500', color: active ? t.onPrimary : t.textSecondary }}>
        {label}
      </Text>
    </Pressable>
  );
}
