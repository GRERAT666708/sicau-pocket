import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatMD } from '@/lib/date';
import type { HeatCell } from '@/lib/stats';
import { useTheme } from '@/hooks/useTheme';

const SIZE = 12;
const GAP = 3;
const WEEKDAY_LABELS = ['一', '', '三', '', '五', '', '日'];

function HeatmapInner({
  cells,
  cellSize = SIZE,
  gap = GAP,
}: {
  cells: HeatCell[];
  cellSize?: number;
  gap?: number;
}) {
  const t = useTheme();
  const [selected, setSelected] = useState<HeatCell | null>(null);
  const [containerW, setContainerW] = useState(0);
  const columns: HeatCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) columns.push(cells.slice(i, i + 7));
  const numCols = Math.max(columns.length, 1);
  const wantsLabels = cellSize >= 14;
  const labelOffset = wantsLabels ? 18 : 0;
  // 容器偏窄时（如 iPad 竖屏分栏 768pt）自动收缩格子尺寸，杜绝右侧被裁切
  const fittedCell =
    containerW > 0
      ? Math.max(
          8,
          Math.min(
            cellSize,
            Math.floor((containerW - labelOffset - (numCols - 1) * gap) / numCols),
          ),
        )
      : cellSize;
  const showLabels = wantsLabels && fittedCell >= 10;
  const shade = (level: number) => {
    if (level === 0) return t.surfaceAlt;
    if (level === 1) return `${t.primary}40`;
    if (level === 2) return `${t.primary}70`;
    if (level === 3) return `${t.primary}B0`;
    return t.primary;
  };
  return (
    <View onLayout={(e) => setContainerW(Math.floor(e.nativeEvent.layout.width))}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: showLabels ? 6 : 0 }}>
        {showLabels ? (
          <View style={{ gap, paddingTop: 0 }}>
            {WEEKDAY_LABELS.map((lbl, ri) => (
              <View key={ri} style={{ height: fittedCell, justifyContent: 'center' }}>
                <Text style={{ fontSize: 9.5, color: t.textTertiary, textAlign: 'center', width: 12 }}>
                  {lbl}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flex: 1, flexDirection: 'row', gap, justifyContent: fittedCell > SIZE ? 'space-between' : 'flex-start' }}>
          {columns.map((col, ci) => (
            <View key={ci} style={{ gap }}>
              {col.map((cell, ri) => {
                const isSel = selected?.date.getTime() === cell.date.getTime();
                return (
                  <Pressable
                    key={ri}
                    onPress={() => setSelected(isSel ? null : cell)}
                    hitSlop={2}
                    style={{
                      width: fittedCell,
                      height: fittedCell,
                      borderRadius: Math.max(3, Math.round(fittedCell * 0.25)),
                      backgroundColor: shade(cell.level),
                      borderWidth: isSel ? 1.5 : 0,
                      borderColor: isSel ? t.text : 'transparent',
                    }}
                  />
                );
              })}
            </View>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10 }}>
        <Text style={{ fontSize: 10.5, color: t.textTertiary }}>少</Text>
        {[0, 1, 2, 3, 4].map((l) => (
          <View key={l} style={{ width: 9, height: 9, borderRadius: 2.5, backgroundColor: shade(l) }} />
        ))}
        <Text style={{ fontSize: 10.5, color: t.textTertiary }}>多</Text>
        <View style={{ flex: 1 }} />
        <Text style={{ fontSize: 10.5, color: selected ? t.textSecondary : t.textTertiary }} numberOfLines={1}>
          {selected
            ? `${formatMD(selected.date)} · ${selected.minutes > 0 ? `专注 ${selected.minutes} 分钟` : '无记录'}`
            : '点格子看明细 · 近 17 周'}
        </Text>
      </View>
    </View>
  );
}

export const Heatmap = React.memo(HeatmapInner);
