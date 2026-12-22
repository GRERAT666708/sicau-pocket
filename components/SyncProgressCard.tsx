import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Card } from '@/components/UIKit';
import { radius, spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import type { QueryProgress } from '@/lib/sicauAcademic';

/** 真实步骤进度卡片：展示已完成 / 当前执行 / 待执行阶段，不伪造下载百分比 */
export function SyncProgressCard({ progress, title = '正在同步教务数据' }: { progress: QueryProgress; title?: string }) {
  const t = useTheme();
  const total = Math.max(1, progress.steps.length);
  const ratio = Math.min(1, Math.max(0, progress.activeIndex / total));

  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13.5, fontWeight: '700', color: t.text }}>{title}</Text>
        <Text style={{ fontSize: 11.5, color: t.textTertiary }}>
          {Math.min(progress.activeIndex + 1, total)} / {total}
        </Text>
      </View>

      <View style={{ height: 5, borderRadius: radius.pill, backgroundColor: t.surfaceAlt, overflow: 'hidden' }}>
        <View
          style={{
            height: '100%',
            width: `${Math.round(ratio * 100)}%`,
            borderRadius: radius.pill,
            backgroundColor: t.primary,
          }}
        />
      </View>

      <View style={{ gap: 6, marginTop: 2 }}>
        {progress.steps.map((step, idx) => {
          const done = idx < progress.activeIndex;
          const active = idx === progress.activeIndex;
          return (
            <View key={`${idx}-${step}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {done ? (
                <Ionicons name="checkmark-circle" size={16} color={t.primary} />
              ) : active ? (
                <ActivityIndicator size="small" color={t.primary} style={{ width: 16, height: 16 }} />
              ) : (
                <Ionicons name="ellipse-outline" size={14} color={t.textTertiary} style={{ marginLeft: 1 }} />
              )}
              <Text
                style={{
                  flex: 1,
                  fontSize: 12.5,
                  color: active ? t.text : done ? t.textSecondary : t.textTertiary,
                  fontWeight: active ? '600' : '400',
                }}
              >
                {step}
              </Text>
            </View>
          );
        })}
      </View>

      {progress.message ? (
        <Text style={{ fontSize: 11.5, color: t.primaryDark, marginTop: spacing.xs }}>{progress.message}</Text>
      ) : null}
    </Card>
  );
}
