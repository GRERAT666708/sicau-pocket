import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { AnimatedModalSheet, useFrozenValue } from '@/components/motion';
import { QrCodeSvg } from '@/components/QrCodeSvg';
import { Badge, GhostButton, PrimaryButton } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { triggerHaptic } from '@/lib/haptics';
import {
  decodeScheduleShare,
  encodeScheduleShare,
  formatScheduleShareText,
  mergeSharedCourses,
  shouldShowShareQr,
} from '@/lib/scheduleShare';
import { actions, useAppState } from '@/lib/store';

type Tab = 'share' | 'import';

export function ScheduleShareModal({
  visible,
  initialTab = 'share',
  onClose,
  onImported,
}: {
  visible: boolean;
  initialTab?: Tab;
  onClose: () => void;
  onImported?: (message: string) => void;
}) {
  const t = useTheme();
  const { height: winH } = useWindowDimensions();
  const modalMaxH = Math.max(360, Math.round(winH * 0.86));
  const { courses, settings } = useAppState();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [includeTeacher, setIncludeTeacher] = useState(true);
  const [includeNote, setIncludeNote] = useState(false);
  const [syncTermMeta, setSyncTermMeta] = useState(true);
  const [rawInput, setRawInput] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const clearOnNextOpenRef = React.useRef(false);

  // 打开瞬间同步重置 tab，避免首帧闪过上次关闭前的标签页
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setTab(initialTab);
      setConfirmReplace(false);
      setSyncTermMeta(true);
      setStatus(null);
    }
  }

  React.useEffect(() => {
    if (visible && clearOnNextOpenRef.current) {
      clearOnNextOpenRef.current = false;
      setRawInput('');
    }
  }, [visible]);

  const liveEncoded = useMemo(() => {
    if (!visible || tab !== 'share' || courses.length === 0) return '';
    return encodeScheduleShare({
      termName: settings.termName,
      termStart: settings.termStart,
      totalWeeks: settings.totalWeeks,
      courses,
      includeTeacher,
      includeNote,
    });
  }, [courses, includeNote, includeTeacher, settings.termName, settings.termStart, settings.totalWeeks, tab, visible]);

  // 退场动画期间保留最后有效口令，严禁 encoded 变成 '' 导致二维码闪现或卡片高度跳变
  const encoded = useFrozenValue(liveEncoded, visible && Boolean(liveEncoded));

  const shareText = useMemo(() => {
    if (!encoded) return '';
    return formatScheduleShareText({
      code: encoded,
      termName: settings.termName,
      courseCount: courses.length,
      includeTeacher,
      includeNote,
    });
  }, [courses.length, encoded, includeNote, includeTeacher, settings.termName]);

  const canShowQr = shouldShowShareQr(courses.length, encoded.length);

  const parsed = useMemo(() => {
    if (!rawInput.trim()) return null;
    return decodeScheduleShare(rawInput);
  }, [rawInput]);

  const handleSendShare = async () => {
    try {
      triggerHaptic('light');
      await Share.share({ message: shareText });
      setStatus('已调起系统分享面板，发给室友复制粘贴即可导入');
    } catch {
      setStatus('未能打开分享面板，请重试');
    }
  };

  const handleMergeImport = () => {
    if (!parsed || !parsed.ok) return;
    const { merged, addedCourses, addedSlots } = mergeSharedCourses(courses, parsed.bundle.courses);
    if (addedCourses === 0) {
      setStatus('这些课程都在当前课表里啦，无需重复添加');
      return;
    }
    actions.replaceCourses(merged);
    triggerHaptic('success');
    const msg = `已合并追加 ${addedCourses} 门课程（共 ${addedSlots} 个时段）`;
    onImported?.(msg);
    clearOnNextOpenRef.current = true;
    onClose();
  };

  const handleReplaceImport = () => {
    if (!parsed || !parsed.ok) return;
    if (!confirmReplace && courses.length > 0) {
      setConfirmReplace(true);
      return;
    }
    actions.replaceCourses(parsed.bundle.courses);
    if (syncTermMeta && parsed.bundle.termName && parsed.bundle.termStart) {
      actions.updateSettings({
        termName: parsed.bundle.termName,
        termStart: parsed.bundle.termStart,
        totalWeeks: parsed.bundle.totalWeeks,
      });
    }
    triggerHaptic('success');
    const msg = `已导入同学课表：${parsed.bundle.courses.length} 门课程`;
    onImported?.(msg);
    clearOnNextOpenRef.current = true;
    setConfirmReplace(false);
    onClose();
  };

  return (
    <AnimatedModalSheet
      visible={visible}
      onClose={onClose}
      placement="center"
      maxWidth={460}
      keyboardAvoiding
      backdropColor="rgba(8, 16, 13, 0.5)"
      backdropStyle={{ padding: spacing.lg }}
      cardStyle={{
        maxHeight: modalMaxH,
        borderRadius: radius.xl,
        backgroundColor: t.surface,
        shadowColor: '#061A12',
        shadowOpacity: 0.22,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 12 },
        elevation: 10,
      }}
    >
          <View
            style={{
              width: '100%',
              maxHeight: modalMaxH,
              borderRadius: radius.xl,
              overflow: 'hidden',
              backgroundColor: t.surface,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: t.border,
            }}
          >
            {/* 顶部标题与模式切换 */}
            <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md, gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: t.text }}>同学间分享课表</Text>
                  <Text style={{ fontSize: 11.5, color: t.textTertiary, marginTop: 2 }}>
                    零自有服务器 · 仅本机编码与解析
                  </Text>
                </View>
                <Pressable
                  onPress={onClose}
                  hitSlop={10}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: t.surfaceAlt,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="close" size={18} color={t.textSecondary} />
                </Pressable>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: t.surfaceAlt,
                  borderRadius: radius.md,
                  padding: 3,
                  gap: 3,
                }}
              >
                {(
                  [
                    ['share', '分享我的课表'],
                    ['import', '粘贴同学课表'],
                  ] as [Tab, string][]
                ).map(([key, label]) => {
                  const active = tab === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => {
                        setTab(key);
                        setConfirmReplace(false);
                        setStatus(null);
                      }}
                      style={{
                        flex: 1,
                        paddingVertical: 8,
                        borderRadius: radius.sm + 2,
                        alignItems: 'center',
                        backgroundColor: active ? t.surface : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: active ? '600' : '500',
                          color: active ? t.text : t.textSecondary,
                        }}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: 12 }}
            >
              {tab === 'share' ? (
                <>
                  <View
                    style={{
                      padding: 12,
                      borderRadius: radius.md,
                      backgroundColor: t.primarySoft,
                      gap: 6,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="shield-checkmark-outline" size={15} color={t.primary} />
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: t.primary }}>隐私保护已默认开启</Text>
                    </View>
                    <Text style={{ fontSize: 11.5, color: t.textSecondary, lineHeight: 18 }}>
                      已自动隐藏：姓名 · 学号 · 专业 · 校区 · 考试安排 · 成绩排名 · 专注记录 · 电费与一卡通。
                    </Text>
                  </View>

                  {courses.length === 0 ? (
                    <Text style={{ fontSize: 13, color: t.textTertiary, textAlign: 'center', paddingVertical: 20 }}>
                      当前还没有可分享的课程，请先导入课表。
                    </Text>
                  ) : (
                    <>
                      <View
                        style={{
                          borderRadius: radius.md,
                          backgroundColor: t.surfaceAlt,
                          paddingHorizontal: 14,
                          paddingVertical: 4,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 10,
                          }}
                        >
                          <View style={{ flex: 1, paddingRight: 10 }}>
                            <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>包含教师姓名</Text>
                            <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 1 }}>
                              方便室友核对同一教学班
                            </Text>
                          </View>
                          <Switch
                            value={includeTeacher}
                            onValueChange={setIncludeTeacher}
                            trackColor={{ false: t.border, true: t.primary }}
                            thumbColor="#FFFFFF"
                          />
                        </View>
                        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 10,
                          }}
                        >
                          <View style={{ flex: 1, paddingRight: 10 }}>
                            <Text style={{ fontSize: 13.5, fontWeight: '600', color: t.text }}>包含个人备注</Text>
                            <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 1 }}>
                              默认关闭，防止误传私人笔记
                            </Text>
                          </View>
                          <Switch
                            value={includeNote}
                            onValueChange={setIncludeNote}
                            trackColor={{ false: t.border, true: t.primary }}
                            thumbColor="#FFFFFF"
                          />
                        </View>
                      </View>

                      {canShowQr ? (
                        <View style={{ alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                          <QrCodeSvg value={encoded} size={196} level="L" />
                          <Text style={{ fontSize: 11.5, color: t.textTertiary }}>
                            {`紧凑二维码（${encoded.length} 字符）· 也可直接发送口令`}
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={{
                            padding: 12,
                            borderRadius: radius.md,
                            backgroundColor: t.surfaceAlt,
                            gap: 4,
                          }}
                        >
                          <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>
                            {`共 ${courses.length} 门课 · 口令长度 ${encoded.length} 字符`}
                          </Text>
                          <Text style={{ fontSize: 11.5, color: t.textTertiary, lineHeight: 17 }}>
                            当前课程较多，二维码过密不易扫码，推荐直接点击下方按钮发送分享口令到微信 / QQ。
                          </Text>
                        </View>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <Text style={{ fontSize: 12.5, color: t.textSecondary, lineHeight: 19 }}>
                    将同学通过微信 / QQ 发来的整段文字粘贴到下方，会自动提取 <Text style={{ fontWeight: '700' }}>SICAU1:</Text> 口令并预览课程列表。
                  </Text>
                  <TextInput
                    value={rawInput}
                    onChangeText={(txt) => {
                      setRawInput(txt);
                      setConfirmReplace(false);
                      setStatus(null);
                    }}
                    placeholder="在这里粘贴同学发来的课表口令…"
                    placeholderTextColor={t.textTertiary}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={{
                      minHeight: 108,
                      maxHeight: 160,
                      padding: 12,
                      borderRadius: radius.md,
                      backgroundColor: t.surfaceAlt,
                      color: t.text,
                      fontSize: 12.5,
                      textAlignVertical: 'top',
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: t.border,
                    }}
                  />

                  {parsed && !parsed.ok ? (
                    <Text style={{ fontSize: 12, color: t.danger, lineHeight: 18 }}>{parsed.error}</Text>
                  ) : null}

                  {parsed && parsed.ok ? (
                    <View
                      style={{
                        padding: 12,
                        borderRadius: radius.md,
                        backgroundColor: t.surfaceAlt,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text, flex: 1 }}>
                          {parsed.bundle.termName}
                        </Text>
                        <Badge text={`${parsed.bundle.courses.length} 门 · ${parsed.bundle.totalSlots} 时段`} tone="primary" />
                      </View>
                      <Text style={{ fontSize: 11.5, color: t.textSecondary, lineHeight: 18 }}>
                        {parsed.bundle.courses
                          .slice(0, 6)
                          .map((c) => c.name)
                          .join('、')}
                        {parsed.bundle.courses.length > 6 ? ` 等 ${parsed.bundle.courses.length} 门` : ''}
                      </Text>
                      <Text style={{ fontSize: 11, color: t.textTertiary }}>
                        {`教师信息：${parsed.bundle.hasTeacher ? '已包含' : '已隐藏'} · 备注：${parsed.bundle.hasNote ? '已包含' : '已隐藏'}`}
                      </Text>

                      {parsed.bundle.termName && parsed.bundle.termStart ? (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingTop: 6,
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: t.border,
                            gap: 10,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '600', color: t.text }}>
                              同时同步学期信息
                            </Text>
                            <Text style={{ fontSize: 11, color: t.textTertiary, marginTop: 1 }}>
                              {`替换时同步更新学期名、开学日（${parsed.bundle.termStart}）与总周数（${parsed.bundle.totalWeeks} 周）`}
                            </Text>
                          </View>
                          <Switch
                            value={syncTermMeta}
                            onValueChange={(v) => {
                              setSyncTermMeta(v);
                              setConfirmReplace(false);
                            }}
                            trackColor={{ false: t.border, true: t.primary }}
                            thumbColor="#FFFFFF"
                          />
                        </View>
                      ) : null}

                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                        <View style={{ flex: 1 }}>
                          <GhostButton
                            label="合并追加"
                            icon="add-circle-outline"
                            onPress={handleMergeImport}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <PrimaryButton
                            label={confirmReplace ? '确认替换' : '替换当前'}
                            icon="swap-horizontal-outline"
                            tone={confirmReplace ? 'danger' : 'primary'}
                            onPress={handleReplaceImport}
                          />
                        </View>
                      </View>
                      {confirmReplace ? (
                        <Text style={{ fontSize: 11, color: t.danger, lineHeight: 16 }}>
                          {syncTermMeta && parsed.bundle.termStart
                            ? `再点一次「确认替换」将覆盖当前 ${courses.length} 门课程，并同步更新学期名、开学日期与总周数。`
                            : `再点一次「确认替换」将用同学课表覆盖当前 ${courses.length} 门课程（保留本地学期设置）。`}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </>
              )}

              {status ? (
                <Text style={{ fontSize: 12, color: t.primary, textAlign: 'center', lineHeight: 18 }}>{status}</Text>
              ) : null}
            </ScrollView>

            {/* 固定底部操作栏：避免按钮贴边、滚动裁剪或透底 */}
            {tab === 'share' && courses.length > 0 ? (
              <View
                style={{
                  paddingHorizontal: spacing.lg,
                  paddingTop: spacing.md,
                  paddingBottom: spacing.lg,
                  backgroundColor: t.surface,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: t.border,
                }}
              >
                <PrimaryButton
                  label="发送分享口令给同学"
                  icon="share-social-outline"
                  onPress={() => void handleSendShare()}
                />
              </View>
            ) : (
              <View style={{ height: spacing.md, backgroundColor: t.surface }} />
            )}
          </View>
    </AnimatedModalSheet>
  );
}
