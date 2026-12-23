import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { AppBackground } from '@/components/AppBackground';
import { GlassSurface } from '@/components/Glass';
import { GuideCard } from '@/components/GuideCard';
import { Reveal, useReducedMotion } from '@/components/motion';
import { SyncProgressCard } from '@/components/SyncProgressCard';
import { Badge, Card, GhostButton, PrimaryButton, SectionTitle } from '@/components/UIKit';
import { radius, spacing, type Theme } from '@/constants/theme';
import { useLayout } from '@/hooks/useLayout';
import { useTheme } from '@/hooks/useTheme';
import { useSicauAuthUser } from '@/lib/authHooks';
import { clearGrades, gradeSummary, saveGrades, useGrades, type GradeItem } from '@/lib/grades';
import {
  computeScoreDistribution,
  computeTermTrends,
  estimateGpaFromScore,
  normalizeRankingDisplay,
  scoreTier,
  simulateGpaWithHypotheticals,
  sortAndFilterGrades,
  type GradeSortMode,
  type HypotheticalCourse,
  type NormalizedRanking,
  type ScoreTier,
  type TermTrendPoint,
} from '@/lib/gradesVisual';
import { campusOfMajor } from '@/lib/major';
import { sicauAcademic, type QueryProgress } from '@/lib/sicauAcademic';
import { actions, useAppState } from '@/lib/store';

function tierColor(tier: ScoreTier, t: Theme): string {
  const isDark = t.scheme === 'dark';
  switch (tier) {
    case 'excellent':
      return isDark ? '#5BE0A8' : '#0E7A56';
    case 'good':
      return t.primary;
    case 'mid':
      return isDark ? '#7DD3FC' : '#0E6B99';
    case 'pass':
      return t.accent;
    case 'fail':
      return t.danger;
    default:
      return t.textSecondary;
  }
}

function tierLabel(tier: ScoreTier): string {
  switch (tier) {
    case 'excellent':
      return '优秀';
    case 'good':
      return '良好';
    case 'mid':
      return '中等';
    case 'pass':
      return '及格';
    case 'fail':
      return '不及格';
    default:
      return '成绩';
  }
}

function shortenNature(nature?: string): string | null {
  if (!nature) return null;
  const s = nature.trim();
  if (!s) return null;
  if (s.includes('必修')) return '必修';
  if (s.includes('通识')) return '通识';
  if (s.includes('限选')) return '限选';
  if (s.includes('任选') || s.includes('公选')) return '选修';
  if (s.includes('选修')) return '选修';
  if (s.includes('实践') || s.includes('实验')) return '实践';
  return s.length > 4 ? s.slice(0, 4) : s;
}

/** 平滑数字过渡：切换学期时轻量滚动，尊重系统「减少动态效果」 */
function AnimatedNumber({
  value,
  decimals = 2,
  placeholder = '—',
  style,
}: {
  value: number | null;
  decimals?: number;
  placeholder?: string;
  style?: React.ComponentProps<typeof Text>['style'];
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState<number | null>(value);
  const prevRef = useRef<number | null>(value);

  useEffect(() => {
    if (value === null || !Number.isFinite(value)) {
      prevRef.current = null;
      setDisplay(null);
      return;
    }
    const startVal = prevRef.current;
    prevRef.current = value;
    if (reduced || startVal === null || Math.abs(value - startVal) < 0.005) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const t0 = Date.now();
    const dur = 360;
    const tick = () => {
      const p = Math.min(1, (Date.now() - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(startVal + (value - startVal) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setDisplay(value);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, value]);

  const text = display === null ? placeholder : decimals === 0 ? String(Math.round(display)) : display.toFixed(decimals);
  return <Text style={style}>{text}</Text>;
}

export default function GradesScreen() {
  const t = useTheme();
  const layout = useLayout();
  const isWide = layout.isWide;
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
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortMode, setSortMode] = useState<GradeSortMode>('default');
  const [trendMetric, setTrendMetric] = useState<'average' | 'gpa'>('average');

  const [selectedGrade, setSelectedGrade] = useState<GradeItem | null>(null);
  const [simOpen, setSimOpen] = useState(false);

  const terms = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => set.add(it.term || '未标明学期'));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items]);

  const termScopedItems = useMemo(
    () => (termFilter === 'all' ? items : items.filter((it) => (it.term || '未标明学期') === termFilter)),
    [items, termFilter],
  );

  const visibleItems = useMemo(
    () => sortAndFilterGrades(items, { term: termFilter, query: searchQuery, sort: sortMode }),
    [items, searchQuery, sortMode, termFilter],
  );

  const summary = useMemo(() => gradeSummary(termScopedItems), [termScopedItems]);
  const distribution = useMemo(() => computeScoreDistribution(termScopedItems), [termScopedItems]);
  const termTrends = useMemo(() => computeTermTrends(items), [items]);

  const normReq = useMemo(() => normalizeRankingDisplay(rankings?.initialRequired), [rankings?.initialRequired]);
  const normAll = useMemo(() => normalizeRankingDisplay(rankings?.all), [rankings?.all]);
  const hasRankings = Boolean(normReq || normAll);
  const rankMeta = useMemo(() => {
    const major = normAll?.major ?? normReq?.major ?? null;
    const grade = normAll?.grade ?? normReq?.grade ?? null;
    if (major && grade) return `${major} · ${grade} 级`;
    if (major) return major;
    if (grade) return `${grade} 级`;
    return termFilter === 'all' ? '全部范围' : '按教务口径';
  }, [normAll, normReq, termFilter]);

  const rankDiffNote = useMemo(() => {
    if (!normReq || !normAll) return null;
    const parts: string[] = [];
    if (normReq.scoreValue !== null && normAll.scoreValue !== null) {
      const diff = Math.round((normAll.scoreValue - normReq.scoreValue) * 100) / 100;
      if (Math.abs(diff) >= 0.01) {
        parts.push(`综合较必修 ${diff > 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)} 分`);
      }
    }
    if (normReq.rankValue !== null && normAll.rankValue !== null) {
      const rd = normReq.rankValue - normAll.rankValue;
      if (rd !== 0) {
        parts.push(rd > 0 ? `名次前移 ${rd} 位` : `名次后移 ${Math.abs(rd)} 位`);
      }
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }, [normAll, normReq]);

  const groups = useMemo(() => {
    if (sortMode !== 'default') return [['筛选结果', visibleItems] as const];
    const map = new Map<string, GradeItem[]>();
    visibleItems.forEach((it) => {
      const key = it.term || '未标明学期';
      const list = map.get(key) ?? [];
      list.push(it);
      map.set(key, list);
    });
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [sortMode, visibleItems]);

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
    <AppBackground>
      <View style={{ flex: 1, paddingTop: insets.top }}>
        {/* 顶部栏 */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            width: '100%',
            maxWidth: layout.dashboardMaxWidth,
            alignSelf: 'center',
            paddingHorizontal: isWide ? layout.pagePadding : spacing.lg,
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
            <Text style={{ fontSize: 19, fontWeight: '700', color: t.text }}>成绩与排名</Text>
            <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 1 }}>
              {at ? `上次更新 ${new Date(at).toLocaleString('zh-CN', { hour12: false })}` : '还没有导入成绩'}
            </Text>
          </View>
          {items.length > 0 ? (
            <Pressable
              onPress={() => void handleSync()}
              disabled={syncing}
              hitSlop={8}
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                backgroundColor: t.surfaceAlt,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: syncing ? 0.5 : 1,
              }}
            >
              <Ionicons name="sync-outline" size={17} color={t.primary} />
            </Pressable>
          ) : null}
          {items.length > 0 ? <Badge text="教务数据" tone="primary" /> : <Badge text="未导入" tone="warn" />}
        </View>

        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: isWide ? layout.pagePadding : spacing.lg,
            paddingTop: 4,
            paddingBottom: Math.max(insets.bottom + 44, 60),
          }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ width: '100%', maxWidth: layout.dashboardMaxWidth, alignSelf: 'center' }}>
          <GuideCard
            id="grades"
            icon="ribbon-outline"
            title="支持一键同步成绩与排名"
            points={[
              '登录后可一键拉取有效学分成绩、初修必修加权排名和综合排名',
              '点击任意课程查看完整明细，支持搜索、排序与 GPA 目标模拟',
              '数据只存在本机，换设备需要重新同步一次',
            ]}
          />

          {syncing && progress ? (
            <View style={{ marginBottom: spacing.md }}>
              <SyncProgressCard progress={progress} title="正在同步成绩与排名" />
            </View>
          ) : null}

          {error ? (
            <Card style={{ backgroundColor: t.dangerSoft, borderColor: 'transparent', gap: 8, marginBottom: spacing.md }}>
              <Text style={{ fontSize: 12.5, color: t.danger, lineHeight: 19 }}>
                {items.length > 0 ? `刷新失败（已保留上次数据）：${error}` : error}
              </Text>
              <GhostButton label="重新获取" icon="refresh-outline" onPress={() => void handleSync()} />
            </Card>
          ) : null}

          {items.length === 0 ? (
            <>
              <Card style={{ backgroundColor: t.primarySoft, borderColor: 'transparent', gap: 10 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: t.primary }}>获取真实成绩与专业排名</Text>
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
              {/* 总览 Hero 卡 */}
              <Reveal index={0}>
                <Card style={{ gap: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                    <View>
                      <Text style={{ fontSize: 11.5, color: t.textTertiary, fontWeight: '500' }}>
                        {termFilter === 'all' ? '全部加权平均' : `${termFilter} 加权平均`}
                      </Text>
                      <AnimatedNumber
                        value={summary.average}
                        decimals={2}
                        style={{
                          fontSize: 34,
                          fontWeight: '800',
                          color: t.text,
                          letterSpacing: -0.5,
                          marginTop: 2,
                          fontVariant: ['tabular-nums'],
                        }}
                      />
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ fontSize: 11.5, color: t.textTertiary, fontWeight: '500' }}>平均绩点</Text>
                      <AnimatedNumber
                        value={summary.gpa}
                        decimals={2}
                        style={{
                          fontSize: 26,
                          fontWeight: '800',
                          color: t.primary,
                          marginTop: 2,
                          fontVariant: ['tabular-nums'],
                        }}
                      />
                    </View>
                  </View>

                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingTop: 10,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: t.border,
                      gap: 16,
                    }}
                  >
                    <MiniMetric label="课程" value={`${summary.count} 门`} />
                    <MiniMetric label="总学分" value={summary.totalCredit ? `${summary.totalCredit}` : '—'} />
                    {summary.failed > 0 ? (
                      <View style={{ marginLeft: 'auto', backgroundColor: t.dangerSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: t.danger }}>
                          {summary.failed} 门不及格
                        </Text>
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setSimOpen(true);
                        }}
                        style={{
                          marginLeft: 'auto',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          backgroundColor: t.primarySoft,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: radius.pill,
                        }}
                      >
                        <Ionicons name="calculator-outline" size={12} color={t.primary} />
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: t.primary }}>GPA 模拟</Text>
                      </Pressable>
                    )}
                  </View>

                  {/* 分数段分布条 */}
                  {distribution.some((b) => b.count > 0) ? (
                    <View style={{ gap: 7 }}>
                      <View style={{ flexDirection: 'row', height: 7, borderRadius: 4, overflow: 'hidden', gap: 2 }}>
                        {distribution
                          .filter((b) => b.count > 0)
                          .map((b) => (
                            <View
                              key={b.tier}
                              style={{
                                flex: Math.max(b.ratio, 0.04),
                                backgroundColor: tierColor(b.tier, t),
                                borderRadius: 3,
                              }}
                            />
                          ))}
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                        {distribution
                          .filter((b) => b.count > 0)
                          .map((b) => (
                            <View key={b.tier} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <View
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: 3,
                                  backgroundColor: tierColor(b.tier, t),
                                }}
                              />
                              <Text style={{ fontSize: 10.5, color: t.textTertiary, fontVariant: ['tabular-nums'] }}>
                                {b.label} · {b.count}
                              </Text>
                            </View>
                          ))}
                      </View>
                    </View>
                  ) : null}
                </Card>
              </Reveal>

              {/* 专业排名 + 学期趋势：宽横屏并排展示，窄屏纵向堆叠 */}
              {hasRankings || termTrends.length >= 2 ? (
                <View
                  style={
                    isWide && hasRankings && termTrends.length >= 2
                      ? { flexDirection: 'row', gap: 18, alignItems: 'flex-start', marginTop: spacing.xl }
                      : undefined
                  }
                >
                  {hasRankings ? (
                    <Reveal
                      index={1}
                      style={{
                        flex: isWide && termTrends.length >= 2 ? 1 : undefined,
                        marginTop: isWide && termTrends.length >= 2 ? 0 : spacing.xl,
                      }}
                    >
                      <SectionTitle title="专业排名" action={rankMeta} />
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        {normReq ? <RankingKpiCard data={normReq} accent="primary" /> : null}
                        {normAll ? <RankingKpiCard data={normAll} accent="accent" /> : null}
                      </View>
                      {rankDiffNote ? (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            marginTop: 8,
                            paddingHorizontal: 4,
                          }}
                        >
                          <Ionicons name="analytics-outline" size={12.5} color={t.textTertiary} />
                          <Text style={{ fontSize: 11.5, color: t.textTertiary }}>{rankDiffNote}</Text>
                        </View>
                      ) : null}
                    </Reveal>
                  ) : null}

                  {termTrends.length >= 2 ? (
                    <Reveal
                      index={2}
                      style={{
                        flex: isWide && hasRankings ? 1 : undefined,
                        marginTop: isWide && hasRankings ? 0 : spacing.xl,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }}>
                        <Text style={{ fontSize: 17, fontWeight: '700', color: t.text, letterSpacing: 0.2 }}>学期趋势</Text>
                        <View
                          style={{
                            flexDirection: 'row',
                            backgroundColor: t.surfaceAlt,
                            borderRadius: radius.pill,
                            padding: 2,
                          }}
                        >
                          <MiniSeg
                            label="加权分"
                            active={trendMetric === 'average'}
                            onPress={() => setTrendMetric('average')}
                          />
                          <MiniSeg
                            label="绩点"
                            active={trendMetric === 'gpa'}
                            onPress={() => setTrendMetric('gpa')}
                          />
                        </View>
                      </View>
                      <TermTrendChart points={termTrends} metric={trendMetric} />
                    </Reveal>
                  ) : null}
                </View>
              ) : null}

              {warnings && warnings.length > 0 ? (
                <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 8, lineHeight: 17 }}>
                  提示：{warnings.join('；')}
                </Text>
              ) : null}

              {/* 搜索 + 排序 + 学期筛选 */}
              <Reveal index={3} style={{ marginTop: spacing.xl, marginBottom: spacing.sm, gap: 10 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingHorizontal: 12,
                    height: 40,
                    borderRadius: radius.md,
                    backgroundColor: t.surface,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: t.border,
                  }}
                >
                  <Ionicons name="search-outline" size={16} color={t.textTertiary} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="搜索课程名、代码或性质"
                    placeholderTextColor={t.textTertiary}
                    returnKeyType="search"
                    style={{ flex: 1, fontSize: 13.5, color: t.text, paddingVertical: 0 }}
                  />
                  {searchQuery ? (
                    <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                      <Ionicons name="close-circle" size={16} color={t.textTertiary} />
                    </Pressable>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <SortChip label="默认" active={sortMode === 'default'} onPress={() => setSortMode('default')} />
                  <SortChip label="成绩高→低" active={sortMode === 'scoreDesc'} onPress={() => setSortMode('scoreDesc')} />
                  <SortChip label="学分高→低" active={sortMode === 'creditDesc'} onPress={() => setSortMode('creditDesc')} />
                  {summary.failed > 0 ? (
                    <Pressable
                      onPress={() => setSimOpen(true)}
                      style={{
                        marginLeft: 'auto',
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: radius.pill,
                        backgroundColor: t.primarySoft,
                      }}
                    >
                      <Ionicons name="calculator-outline" size={12} color={t.primary} />
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: t.primary }}>GPA 模拟</Text>
                    </Pressable>
                  ) : null}
                </View>

                {terms.length > 1 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
                    <TermChip label="全部学期" active={termFilter === 'all'} onPress={() => setTermFilter('all')} />
                    {terms.map((term) => (
                      <TermChip key={term} label={term} active={termFilter === term} onPress={() => setTermFilter(term)} />
                    ))}
                  </ScrollView>
                ) : null}
              </Reveal>

              {/* 课程列表 */}
              {visibleItems.length === 0 ? (
                <Card style={{ marginTop: spacing.md, alignItems: 'center', paddingVertical: 28, gap: 6 }}>
                  <Ionicons name="search-outline" size={22} color={t.textTertiary} />
                  <Text style={{ fontSize: 13.5, color: t.textSecondary }}>没有找到匹配的课程</Text>
                  <GhostButton
                    label="清除筛选"
                    onPress={() => {
                      setSearchQuery('');
                      setTermFilter('all');
                      setSortMode('default');
                    }}
                    style={{ marginTop: 6 }}
                  />
                </Card>
              ) : (
                groups.map(([term, list], groupIdx) => (
                  <Reveal key={term} index={Math.min(4 + groupIdx, 7)} style={{ marginTop: spacing.md }}>
                    <SectionTitle title={term} action={`共 ${list.length} 门`} />
                    <Card style={{ paddingVertical: 2, paddingHorizontal: 15 }}>
                      {list.map((it, i) => {
                        const tier = scoreTier(it.score, it.numeric);
                        const scoreClr = tierColor(tier, t);
                        const natureTag = shortenNature(it.nature);
                        return (
                          <Pressable
                            key={it.id}
                            onPress={() => {
                              void Haptics.selectionAsync().catch(() => {});
                              setSelectedGrade(it);
                            }}
                            style={({ pressed }) => ({
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10,
                              paddingVertical: 12,
                              borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                              borderTopColor: t.border,
                              opacity: pressed ? 0.65 : 1,
                            })}
                          >
                            <View
                              style={{
                                width: 3.5,
                                alignSelf: 'stretch',
                                borderRadius: 2,
                                backgroundColor: scoreClr,
                                opacity: 0.72,
                                marginVertical: 2,
                              }}
                            />
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 14, fontWeight: '500', color: t.text }} numberOfLines={2}>
                                {it.course}
                              </Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                                {natureTag ? (
                                  <View
                                    style={{
                                      backgroundColor: t.surfaceAlt,
                                      paddingHorizontal: 6,
                                      paddingVertical: 1.5,
                                      borderRadius: 5,
                                    }}
                                  >
                                    <Text style={{ fontSize: 10, fontWeight: '600', color: t.textSecondary }}>{natureTag}</Text>
                                  </View>
                                ) : null}
                                <Text style={{ fontSize: 11.5, color: t.textTertiary, fontVariant: ['tabular-nums'] }}>
                                  {[
                                    it.credit ? `${it.credit} 学分` : null,
                                    it.gpa !== undefined ? `绩点 ${it.gpa}` : null,
                                    sortMode !== 'default' && it.term ? it.term : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || '—'}
                                </Text>
                              </View>
                            </View>
                            <Text
                              style={{
                                fontSize: 17,
                                fontWeight: '800',
                                color: scoreClr,
                                minWidth: 46,
                                textAlign: 'right',
                                fontVariant: ['tabular-nums'],
                              }}
                            >
                              {it.score}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </Card>
                  </Reveal>
                ))
              )}

              {/* 底部操作区 */}
              <View style={{ marginTop: spacing.xl, gap: 10 }}>
                <GhostButton
                  label="打开 GPA / 目标加权模拟器"
                  icon="calculator-outline"
                  onPress={() => setSimOpen(true)}
                />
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
          </View>
        </ScrollView>

        {/* 课程详情毛玻璃弹层 */}
        <GradeDetailModal
          item={selectedGrade}
          allItems={items}
          bottomInset={insets.bottom}
          onClose={() => setSelectedGrade(null)}
        />

        {/* GPA / 目标加权模拟器弹层 */}
        <GpaSimulatorModal
          visible={simOpen}
          baseItems={items}
          bottomInset={insets.bottom}
          onClose={() => setSimOpen(false)}
        />
      </View>
    </AppBackground>
  );
}

function RankingKpiCard({ data, accent }: { data: NormalizedRanking; accent: 'primary' | 'accent' }) {
  const t = useTheme();
  const badgeBg = accent === 'primary' ? t.primarySoft : t.accentSoft;
  const badgeFg = accent === 'primary' ? t.primary : t.accent;
  const rankText = data.rank
    ? data.total
      ? `第 ${data.rank} / ${data.total}`
      : `专业第 ${data.rank} 名`
    : '暂无名次';

  return (
    <Card style={{ flex: 1, gap: 10, paddingVertical: 14, paddingHorizontal: 14 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: t.textSecondary }} numberOfLines={1}>
        {data.scoreLabel}
      </Text>
      <Text
        style={{
          fontSize: 28,
          fontWeight: '800',
          color: t.text,
          letterSpacing: -0.5,
          fontVariant: ['tabular-nums'],
        }}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {data.score ?? (data.gpa ?? '—')}
      </Text>
      <View
        style={{
          alignSelf: 'flex-start',
          backgroundColor: badgeBg,
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: radius.pill,
        }}
      >
        <Text style={{ fontSize: 11.5, fontWeight: '700', color: badgeFg, fontVariant: ['tabular-nums'] }}>
          {rankText}
        </Text>
      </View>
    </Card>
  );
}

function TermTrendChart({ points, metric }: { points: TermTrendPoint[]; metric: 'average' | 'gpa' }) {
  const t = useTheme();
  const [chartW, setChartW] = useState(300);

  const valid = useMemo(
    () =>
      points
        .map((p) => ({ ...p, val: metric === 'average' ? p.average : p.gpa }))
        .filter((p): p is TermTrendPoint & { val: number } => typeof p.val === 'number'),
    [metric, points],
  );

  if (valid.length < 2) {
    return (
      <Card style={{ paddingVertical: 18, alignItems: 'center' }}>
        <Text style={{ fontSize: 12, color: t.textTertiary }}>至少需要 2 个学期的数据才能绘制趋势图</Text>
      </Card>
    );
  }

  const h = 136;
  const padL = 22;
  const padR = 22;
  const padT = 24;
  const padB = 28;
  const innerW = Math.max(80, chartW - padL - padR);
  const innerH = h - padT - padB;

  const vals = valid.map((p) => p.val);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const spread = Math.max(rawMax - rawMin, metric === 'average' ? 4 : 0.4);
  const minV = rawMin - spread * 0.35;
  const maxV = rawMax + spread * 0.25;

  const coords = valid.map((p, i) => ({
    ...p,
    x: padL + (valid.length === 1 ? innerW / 2 : (i / (valid.length - 1)) * innerW),
    y: padT + (1 - (p.val - minV) / Math.max(0.001, maxV - minV)) * innerH,
  }));

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(h - padB).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(h - padB).toFixed(1)} Z`;
  const strokeColor = metric === 'average' ? t.primary : t.accent;

  return (
    <Card style={{ paddingHorizontal: 10, paddingVertical: 10 }}>
      <View onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); if (w > 40) setChartW(w); }}>
        <Svg width={chartW} height={h}>
          <Defs>
            <SvgLinearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={strokeColor} stopOpacity={t.scheme === 'dark' ? '0.32' : '0.22'} />
              <Stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
            </SvgLinearGradient>
          </Defs>
          <Line
            x1={padL}
            y1={h - padB}
            x2={chartW - padR}
            y2={h - padB}
            stroke={t.border}
            strokeWidth={1}
          />
          <Path d={areaPath} fill="url(#trendGrad)" />
          <Path d={linePath} stroke={strokeColor} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {coords.map((c) => (
            <React.Fragment key={c.term}>
              <Circle cx={c.x} cy={c.y} r={4.5} fill={t.surface} stroke={strokeColor} strokeWidth={2.5} />
              <SvgText
                x={c.x}
                y={Math.max(12, c.y - 10)}
                fontSize={11}
                fontWeight="700"
                fill={t.text}
                textAnchor="middle"
              >
                {c.val.toFixed(2)}
              </SvgText>
              <SvgText
                x={c.x}
                y={h - 9}
                fontSize={10}
                fill={t.textTertiary}
                textAnchor="middle"
              >
                {c.shortLabel}
              </SvgText>
            </React.Fragment>
          ))}
        </Svg>
      </View>
    </Card>
  );
}

function GradeDetailModal({
  item,
  allItems,
  bottomInset,
  onClose,
}: {
  item: GradeItem | null;
  allItems: GradeItem[];
  bottomInset: number;
  onClose: () => void;
}) {
  const t = useTheme();
  const layout = useLayout();
  const tier = item ? scoreTier(item.score, item.numeric) : 'neutral';
  const clr = tierColor(tier, t);

  const contribution = useMemo(() => {
    if (!item || !item.credit || item.numeric === null) return null;
    const totalCredit = allItems
      .filter((x) => x.numeric !== null && (x.credit ?? 0) > 0)
      .reduce((s, x) => s + (x.credit ?? 0), 0);
    if (totalCredit <= 0) return null;
    const share = (item.credit / totalCredit) * 100;
    return `占已修百分制学分 ${share.toFixed(1)}%`;
  }, [allItems, item]);

  return (
    <Modal visible={Boolean(item)} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: 'rgba(6, 14, 11, 0.54)',
          justifyContent: layout.isWide ? 'center' : 'flex-end',
          alignItems: layout.isWide ? 'center' : 'stretch',
          paddingHorizontal: layout.isWide ? 24 : spacing.md,
          paddingBottom: layout.isWide ? 0 : Math.max(bottomInset, spacing.lg),
        }}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={layout.isWide ? { width: '100%', maxWidth: 520 } : undefined}
        >
          {item ? (
            <GlassSurface strong radiusValue={radius.xl} contentStyle={{ padding: spacing.lg, gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: t.text, lineHeight: 23 }}>{item.course}</Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    <View style={{ backgroundColor: t.surfaceAlt, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill }}>
                      <Text style={{ fontSize: 11, fontWeight: '600', color: clr }}>{tierLabel(tier)}</Text>
                    </View>
                    {item.nature ? (
                      <View style={{ backgroundColor: t.surfaceAlt, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill }}>
                        <Text style={{ fontSize: 11, color: t.textSecondary }}>{item.nature}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                <Text style={{ fontSize: 32, fontWeight: '800', color: clr, fontVariant: ['tabular-nums'] }}>
                  {item.score}
                </Text>
              </View>

              <View
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: t.border,
                  paddingTop: 10,
                  gap: 8,
                }}
              >
                <DetailRow label="学期" value={item.term || '未标明'} />
                <DetailRow label="学分" value={item.credit !== undefined ? `${item.credit} 学分` : '—'} />
                <DetailRow label="课程绩点" value={item.gpa !== undefined ? String(item.gpa) : '—'} />
                {item.courseCode ? <DetailRow label="课程代码" value={item.courseCode} /> : null}
                {item.kind ? <DetailRow label="修读 / 考核" value={item.kind} /> : null}
                {item.valid ? <DetailRow label="有效 / 来源" value={item.valid} /> : null}
                {item.note ? <DetailRow label="备注" value={item.note} /> : null}
                {contribution ? <DetailRow label="加权权重" value={contribution} /> : null}
              </View>

              <GhostButton label="关闭" onPress={onClose} />
            </GlassSurface>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function GpaSimulatorModal({
  visible,
  baseItems,
  bottomInset,
  onClose,
}: {
  visible: boolean;
  baseItems: GradeItem[];
  bottomInset: number;
  onClose: () => void;
}) {
  const t = useTheme();
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [extras, setExtras] = useState<HypotheticalCourse[]>([]);
  const [draftName, setDraftName] = useState('');
  const [draftCredit, setDraftCredit] = useState('2');
  const [draftScore, setDraftScore] = useState('90');

  const sim = useMemo(
    () => simulateGpaWithHypotheticals(baseItems, excluded, extras),
    [baseItems, excluded, extras],
  );

  const toggleExclude = (id: string) => {
    void Haptics.selectionAsync().catch(() => {});
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddExtra = () => {
    const credit = Number(draftCredit);
    const score = Number(draftScore);
    if (!Number.isFinite(credit) || credit <= 0 || !Number.isFinite(score) || score < 0 || score > 100) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setExtras((prev) => [
      ...prev,
      {
        id: `sim-${Date.now()}-${prev.length}`,
        name: draftName.trim() || `假设课程 ${prev.length + 1}`,
        credit,
        score,
        gpa: estimateGpaFromScore(score),
      },
    ]);
    setDraftName('');
  };

  const fmtDelta = (d: number | null, suffix = '') => {
    if (d === null || Math.abs(d) < 0.005) return '无变化';
    return `${d > 0 ? `+${d.toFixed(2)}` : d.toFixed(2)}${suffix}`;
  };

  const layout = useLayout();
  return (
    <Modal visible={visible} transparent animationType={layout.isWide ? 'fade' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{
          flex: 1,
          justifyContent: layout.isWide ? 'center' : 'flex-end',
          alignItems: layout.isWide ? 'center' : 'stretch',
          backgroundColor: 'rgba(6, 14, 11, 0.56)',
        }}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <GlassSurface
          strong
          radiusValue={radius.xl}
          style={{
            maxHeight: '84%',
            width: layout.isWide ? '100%' : undefined,
            maxWidth: layout.isWide ? 540 : undefined,
            marginHorizontal: layout.isWide ? 24 : spacing.sm,
            marginBottom: layout.isWide ? 0 : Math.max(bottomInset, spacing.md),
          }}
          contentStyle={{ padding: spacing.lg, gap: 12 }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ fontSize: 17, fontWeight: '700', color: t.text }}>GPA / 目标加权模拟器</Text>
              <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 2 }}>
                仅本地即时试算，不会修改已保存的成绩
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={t.textSecondary} />
            </Pressable>
          </View>

          {/* 模拟结果对比 */}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, padding: 12, borderRadius: radius.md, backgroundColor: t.surfaceAlt }}>
              <Text style={{ fontSize: 11, color: t.textTertiary }}>模拟加权平均</Text>
              <Text style={{ fontSize: 22, fontWeight: '800', color: t.text, marginTop: 2, fontVariant: ['tabular-nums'] }}>
                {sim.next.average !== null ? sim.next.average.toFixed(2) : '—'}
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '600',
                  color:
                    sim.deltaAverage === null || Math.abs(sim.deltaAverage) < 0.005
                      ? t.textTertiary
                      : sim.deltaAverage > 0
                        ? t.primary
                        : t.danger,
                  marginTop: 2,
                }}
              >
                {fmtDelta(sim.deltaAverage, ' 分')}
              </Text>
            </View>
            <View style={{ flex: 1, padding: 12, borderRadius: radius.md, backgroundColor: t.surfaceAlt }}>
              <Text style={{ fontSize: 11, color: t.textTertiary }}>模拟平均绩点</Text>
              <Text style={{ fontSize: 22, fontWeight: '800', color: t.primary, marginTop: 2, fontVariant: ['tabular-nums'] }}>
                {sim.next.gpa !== null ? sim.next.gpa.toFixed(2) : '—'}
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '600',
                  color:
                    sim.deltaGpa === null || Math.abs(sim.deltaGpa) < 0.005
                      ? t.textTertiary
                      : sim.deltaGpa > 0
                        ? t.primary
                        : t.danger,
                  marginTop: 2,
                }}
              >
                {fmtDelta(sim.deltaGpa)}
              </Text>
            </View>
          </View>

          <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {/* 新增假设课程 */}
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.text, marginBottom: 6 }}>添加假设课程</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                placeholder="课程名（选填）"
                placeholderTextColor={t.textTertiary}
                style={{
                  flex: 1.6,
                  height: 36,
                  borderRadius: radius.sm,
                  paddingHorizontal: 10,
                  fontSize: 12.5,
                  color: t.text,
                  backgroundColor: t.surfaceAlt,
                }}
              />
              <TextInput
                value={draftCredit}
                onChangeText={setDraftCredit}
                placeholder="学分"
                placeholderTextColor={t.textTertiary}
                keyboardType="decimal-pad"
                style={{
                  flex: 0.7,
                  height: 36,
                  borderRadius: radius.sm,
                  paddingHorizontal: 8,
                  fontSize: 12.5,
                  color: t.text,
                  backgroundColor: t.surfaceAlt,
                  textAlign: 'center',
                }}
              />
              <TextInput
                value={draftScore}
                onChangeText={setDraftScore}
                placeholder="分数"
                placeholderTextColor={t.textTertiary}
                keyboardType="decimal-pad"
                style={{
                  flex: 0.7,
                  height: 36,
                  borderRadius: radius.sm,
                  paddingHorizontal: 8,
                  fontSize: 12.5,
                  color: t.text,
                  backgroundColor: t.surfaceAlt,
                  textAlign: 'center',
                }}
              />
              <Pressable
                onPress={handleAddExtra}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: radius.sm,
                  backgroundColor: t.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="add" size={20} color={t.onPrimary} />
              </Pressable>
            </View>

            {extras.length > 0 ? (
              <View style={{ gap: 6, marginBottom: 12 }}>
                {extras.map((ex) => (
                  <View
                    key={ex.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: radius.sm,
                      backgroundColor: t.primarySoft,
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: t.primary }} numberOfLines={1}>
                      {ex.name}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: t.primary, fontVariant: ['tabular-nums'] }}>
                      {ex.credit} 学分 · {ex.score} 分
                    </Text>
                    <Pressable onPress={() => setExtras((prev) => prev.filter((x) => x.id !== ex.id))} hitSlop={8}>
                      <Ionicons name="close-circle" size={16} color={t.primary} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}

            {/* 勾选/排除已有课程 */}
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.text, marginTop: 4, marginBottom: 6 }}>
              勾选参与计算的课程（已排除 {excluded.size} 门）
            </Text>
            <View style={{ gap: 2 }}>
              {baseItems
                .filter((it) => it.numeric !== null && (it.credit ?? 0) > 0)
                .map((it) => {
                  const checked = !excluded.has(it.id);
                  return (
                    <Pressable
                      key={it.id}
                      onPress={() => toggleExclude(it.id)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingVertical: 7,
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: t.border,
                        opacity: checked ? 1 : 0.45,
                      }}
                    >
                      <Ionicons
                        name={checked ? 'checkbox' : 'square-outline'}
                        size={18}
                        color={checked ? t.primary : t.textTertiary}
                      />
                      <Text style={{ flex: 1, fontSize: 12.5, color: t.text }} numberOfLines={1}>
                        {it.course}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: t.textTertiary, fontVariant: ['tabular-nums'] }}>
                        {it.credit}学分 · {it.score}
                      </Text>
                    </Pressable>
                  );
                })}
            </View>
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <GhostButton
                label="重置试算"
                onPress={() => {
                  setExcluded(new Set());
                  setExtras([]);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="完成" onPress={onClose} />
            </View>
          </View>
        </GlassSurface>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ fontSize: 12.5, color: t.textTertiary }}>{label}</Text>
      <Text style={{ flex: 1, fontSize: 13, fontWeight: '500', color: t.text, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

function MiniMetric({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
      <Text style={{ fontSize: 11.5, color: t.textTertiary }}>{label}</Text>
      <Text style={{ fontSize: 14, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}

function MiniSeg({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radius.pill,
        backgroundColor: active ? t.primary : 'transparent',
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: '700', color: active ? t.onPrimary : t.textSecondary }}>{label}</Text>
    </Pressable>
  );
}

function SortChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: radius.pill,
        backgroundColor: active ? t.primarySoft : t.surfaceAlt,
        borderWidth: active ? 1 : 0,
        borderColor: t.primary,
      }}
    >
      <Text style={{ fontSize: 11.5, fontWeight: active ? '700' : '500', color: active ? t.primary : t.textSecondary }}>
        {label}
      </Text>
    </Pressable>
  );
}

function TermChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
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
