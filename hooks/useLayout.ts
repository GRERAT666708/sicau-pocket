import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { computeLayoutMetrics, type LayoutMetrics } from '@/lib/layout';

/**
 * 实时响应旋转、Split View、Slide Over 与台前调度窗口缩放的布局 Hook。
 */
export function useLayout(): LayoutMetrics {
  const { width, height } = useWindowDimensions();
  return useMemo(() => computeLayoutMetrics(width, height), [width, height]);
}
