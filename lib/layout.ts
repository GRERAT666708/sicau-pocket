/**
 * 纯函数响应式断点与布局指标（不依赖 react-native，便于 Node 单测）。
 *
 * 覆盖典型窗口尺寸：
 * - iPhone（390×844 / 430×932）→ compact
 * - iPad Slide Over / 1/3 分屏（320×1180 / 375×820）→ compact
 * - iPad 2/3 分屏（~507–700pt）→ compact/medium
 * - iPad Air M4 竖屏（820×1180 / 1024×1366）→ wide
 * - iPad Air M4 横屏（1180×820 / 1366×1024）→ landscapeWide
 */
export interface LayoutMetrics {
  width: number;
  height: number;
  /** 窄窗口（手机、iPad Slide Over / 1/3 分屏） */
  isCompact: boolean;
  /** 中等及以上宽度（TabBar 居中限宽） */
  isFloatingBarCompact: boolean;
  /** 宽屏（iPad 竖屏 / 横屏 / 大分屏） */
  isWide: boolean;
  /** 宽横屏（iPad 横屏，适合舒展双栏） */
  isLandscapeWide: boolean;
  /** 单列阅读 / 表单页最大宽度 */
  contentMaxWidth: number | undefined;
  /** 仪表盘 / 双栏页面最大宽度 */
  dashboardMaxWidth: number | undefined;
  /** 页面水平内边距 */
  pagePadding: number;
  /** 悬浮底栏最大宽度 */
  tabBarMaxWidth: number | undefined;
  /** 居中弹窗最大宽度 */
  modalMaxWidth: number | undefined;
}

export function computeLayoutMetrics(width: number, height: number): LayoutMetrics {
  const safeW = Number.isFinite(width) && width > 0 ? width : 390;
  const safeH = Number.isFinite(height) && height > 0 ? height : 844;
  const isCompact = safeW < 600;
  const isFloatingBarCompact = safeW >= 600;
  const isWide = safeW >= 768;
  const isLandscapeWide = safeW >= 1024 && safeW > safeH;

  return {
    width: safeW,
    height: safeH,
    isCompact,
    isFloatingBarCompact,
    isWide,
    isLandscapeWide,
    contentMaxWidth: isWide ? 760 : undefined,
    dashboardMaxWidth: isLandscapeWide ? 1160 : isWide ? 900 : undefined,
    pagePadding: isWide ? 28 : 16,
    tabBarMaxWidth: isFloatingBarCompact ? 440 : undefined,
    modalMaxWidth: isWide ? 520 : undefined,
  };
}
