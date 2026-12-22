import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GuideCard } from '@/components/GuideCard';
import { SyncProgressCard } from '@/components/SyncProgressCard';
import { Badge, Card, GhostButton, PrimaryButton, SectionTitle, Badge as Tone } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { clearGrades, gradeSummary, saveGrades, useGrades, type GradeRanking } from '@/lib/grades';
import { campusOfMajor } from '@/lib/major';
import { sicauAcademic, type QueryProgress } from '@/lib/sicauAcademic';
import { actions, useAppState } from '@/lib/store';

export default function GradesScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const authUser = useSicauAuthUser();
  const { settings } = useAppState();
  const { items, at, rankings, warnings } = useGrades();
  const [confirmClear, setConfirmClear] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState<QueryProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [termFilter, setTermFilter] = useState<string>('all');

  const terms = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => set.add(it.term || '未标明学期'));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items]);

  const visibleItems = useMemo(
    () => (termFilter === 'all' ? items : items.filter((it) => (it.term || '未标明学期') === termFilter)),
    [items, termFilter],
  );

  const summary = useMemo(() => gradeSummary(visibleItems), [visibleItems]);

  /** 按学期分组（教务系统里同一张表可能混着多个学期） */
  const groups = useMemo(() => {
    const map = new Map<string, typeof visibleItems>();
    visibleItems.forEach((it) => {
      const key = it.term || '未标明学期';
      const list = map.get(key) ?? [];
      list.push(it);
      map.set(key, list);
    });
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [visibleItems]);

  const hasRankings = Boolean(rankings?.initialRequired || rankings?.all);

  const handleSync = async () => {
    if (!authUser) {
      router.push('/auth-login' as never);
      return;
    }
    setSyncing(true);
    setError(null);
    setProgress({
      steps: ['验证教务登录状态', '读取成绩查询入口', '获取有效成绩', '获取必修课排名', '获取综合排名', '整理成绩与排名'],
      activeIndex: 0,
    });
    try {
      const res = await sicauAcademic.fetchGrades({ forceRefresh: true, onProgress: setProgress });
      await saveGrades(res.items, res.fetchedAt, { rankings: res.rankings, warnings: res.warnings });
      const patch: Partial<typeof settings> = {};
      if (res.detectedName && !settings.userName) patch.userName = res.detectedName;
      if (res.detectedMajor && !settings.major) {
        patch.major = res.detectedMajor;
        const inferredCampus = campusOfMajor(res.detectedMajor);
        if (inferredCampus && settings.campusSource !== 'manual') {
          patch.campus = inferredCampus;
          patch.campusSource = 'major';
        }
      }
      if (Object.keys(patch).length > 0) actions.updateSettings(patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : '成绩同步失败');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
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
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>成绩与排名</Text>
          <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 1 }}>
            {at ? `上次更新 ${new Date(at).toLocaleString('zh-CN', { hour12: false })}` : '还没有导入成绩'}
          </Text>
        </View>
        {items.length > 0 ? <Tone text="教务数据" tone="primary" /> : <Badge text="未导入" tone="warn" />}
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: 6, paddingBottom: 60 }}
        showsVerticalScrollIndicator={false}
      >
        <GuideCard
          id="grades"
          icon="ribbon-outline"
          title="支持一键同步成绩与排名"
          points={[
            '登录后可一键拉取有效学分成绩、初修必修加权排名和综合排名',
            '也保留「内置浏览器导入」方式作为兜底',
            '数据只存在本机，换设备需要重新同步一次',
          ]}
        />

        {syncing && progress ? (
          <View style={{ marginBottom: spacing.md }}>
            <SyncProgressCard progress={progress} title="正在同步成绩与排名" />
          </View>
        ) : null}

        {error ? (
          <Card style={{ backgroundColor: '#FCECEB', borderColor: 'transparent', gap: 8, marginBottom: spacing.md }}>
            <Text style={{ fontSize: 12.5, color: '#B02A20', lineHeight: 19 }}>
              {items.length > 0 ? `刷新失败（已保留上次数据）：${error}` : error}
            </Text>
            <GhostButton label="重新获取" icon="refresh-outline" onPress={() => void handleSync()} />
          </Card>
        ) : null}

        {items.length === 0 ? (
          <>
            <Card style={{ backgroundColor: t.primarySoft, borderColor: 'transparent', gap: 10 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: t.primaryDark }}>获取真实成绩与专业排名</Text>
              <Text style={{ fontSize: 12.5, color: t.text, lineHeight: 20 }}>
                推荐使用川农统一认证一键同步（含有效学分成绩与两类加权排名）；也可使用内置浏览器手动导入。
              </Text>
              <PrimaryButton
                label={authUser ? '一键同步成绩与排名' : '登录并同步成绩与排名'}
                icon={authUser ? 'sync-outline' : 'log-in-outline'}
                onPress={() => void handleSync()}
                disabled={syncing}
              />
              <GhostButton
                label="改用内置浏览器导入"
                icon="open-outline"
                onPress={() => router.push('/grade-import')}
              />
            </Card>

            <Card style={{ marginTop: spacing.lg, backgroundColor: t.surfaceAlt, borderColor: 'transparent' }}>
              <Text style={{ fontSize: 12, color: t.textSecondary, lineHeight: 19 }}>
                支持的表格：表头里同时有「课程」和「成绩」的正方/教务系统成绩表（老版 xscjcx、有效学分 sear_ch_xf 等）。
              </Text>
            </Card>
          </>
        ) : (
          <>
            <Card style={{ paddingVertical: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Stat label="课程" value={String(summary.count)} />
                <Stat label="总学分" value={summary.totalCredit ? String(summary.totalCredit) : '—'} />
                <Stat label="加权平均" value={summary.average !== null ? String(summary.average) : '—'} />
                <Stat label="平均绩点" value={summary.gpa !== null ? summary.gpa.toFixed(2) : '—'} />
              </View>
              {summary.failed > 0 ? (
                <Text style={{ fontSize: 11.5, color: '#C0392B', marginTop: 12 }}>
                  有 {summary.failed} 门不及格
                </Text>
              ) : null}
            </Card>

            {hasRankings ? (
              <View style={{ marginTop: spacing.md }}>
                <SectionTitle
                  title="专业排名"
                  action={termFilter === 'all' ? '全部范围' : '按教务口径统计'}
                />
                <View style={{ gap: 10 }}>
                  {rankings?.initialRequired ? <RankingCard ranking={rankings.initialRequired} /> : null}
                  {rankings?.all ? <RankingCard ranking={rankings.all} /> : null}
                </View>
              </View>
            ) : null}

            {warnings && warnings.length > 0 ? (
              <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 8, lineHeight: 17 }}>
                提示：{warnings.join('；')}
              </Text>
            ) : null}

            {terms.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, marginTop: spacing.md }}
              >
                <TermChip label="全部学期" active={termFilter === 'all'} onPress={() => setTermFilter('all')} />
                {terms.map((term) => (
                  <TermChip key={term} label={term} active={termFilter === term} onPress={() => setTermFilter(term)} />
                ))}
              </ScrollView>
            ) : null}

            {groups.map(([term, list]) => (
              <View key={term}>
                <SectionTitle title={term} action={`共 ${list.length} 门`} />
                <Card style={{ paddingVertical: 2, paddingHorizontal: 16 }}>
                  {list.map((it, i) => (
                    <View
                      key={it.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        paddingVertical: 12,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: t.border,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13.5, color: t.text }} numberOfLines={2}>
                          {it.course}
                        </Text>
                        <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 3 }}>
                          {[
                            it.credit ? `${it.credit} 学分` : null,
                            it.nature,
                            it.gpa !== undefined ? `绩点 ${it.gpa}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: '700',
                          color: it.numeric !== null && it.numeric < 60 ? '#C0392B' : t.primaryDark,
                          minWidth: 46,
                          textAlign: 'right',
                        }}
                      >
                        {it.score}
                      </Text>
                    </View>
                  ))}
                </Card>
              </View>
            ))}

            <View style={{ marginTop: spacing.xl, gap: 10 }}>
              <PrimaryButton
                label={authUser ? '一键刷新成绩与排名' : '登录后刷新成绩与排名'}
                icon="sync-outline"
                onPress={() => void handleSync()}
                disabled={syncing}
              />
              <GhostButton
                label="从内置浏览器重新导入"
                icon="refresh-outline"
                onPress={() => router.push('/grade-import')}
              />
              {confirmClear ? (
                <Card style={{ paddingVertical: 12 }}>
                  <Text style={{ fontSize: 12.5, color: t.text }}>确定清空本机的成绩记录？</Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                    <View style={{ flex: 1 }}>
                      <PrimaryButton
                        label="清空"
                        onPress={() => {
                          void clearGrades();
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
                <GhostButton label="清空成绩记录" icon="trash-outline" onPress={() => setConfirmClear(true)} />
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function RankingCard({ ranking }: { ranking: GradeRanking }) {
  const t = useTheme();
  return (
    <Card style={{ gap: 8 }}>
      <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>{ranking.title}</Text>
      {ranking.summary ? (
        <Text style={{ fontSize: 12.5, color: t.primaryDark, lineHeight: 19 }}>{ranking.summary}</Text>
      ) : null}
      {ranking.metrics.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {ranking.metrics.slice(0, 6).map((m) => (
            <View
              key={`${m.label}-${m.value}`}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: radius.sm,
                backgroundColor: t.surfaceAlt,
              }}
            >
              <Text style={{ fontSize: 10.5, color: t.textTertiary }}>{m.label}</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: t.text, marginTop: 1 }}>{m.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function TermChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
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
      <Text style={{ fontSize: 12, fontWeight: active ? '700' : '500', color: active ? '#FFFFFF' : t.textSecondary }}>
        {label}
      </Text>
    </Pressable>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: t.text }}>{value}</Text>
      <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 3 }}>{label}</Text>
    </View>
  );
}
