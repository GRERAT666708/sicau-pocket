import assert from 'node:assert/strict';
import test from 'node:test';
import { computeLayoutMetrics } from '@/lib/layout';

test('computeLayoutMetrics classifies iPhone, Slide Over, and iPad Air M4 sizes accurately', () => {
  // iPhone 16 Pro
  const phone = computeLayoutMetrics(393, 852);
  assert.equal(phone.isCompact, true);
  assert.equal(phone.isFloatingBarCompact, false);
  assert.equal(phone.isWide, false);
  assert.equal(phone.isLandscapeWide, false);
  assert.equal(phone.contentMaxWidth, undefined);
  assert.equal(phone.tabBarMaxWidth, undefined);

  // iPad Slide Over / 1/3 Split View
  const slideOver = computeLayoutMetrics(320, 1180);
  assert.equal(slideOver.isCompact, true);
  assert.equal(slideOver.isWide, false);
  assert.equal(slideOver.contentMaxWidth, undefined);

  // 中等分屏窗口（640pt）：底栏开始居中限宽，但正文保持单列
  const midSplit = computeLayoutMetrics(640, 820);
  assert.equal(midSplit.isCompact, false);
  assert.equal(midSplit.isFloatingBarCompact, true);
  assert.equal(midSplit.tabBarMaxWidth, 440);
  assert.equal(midSplit.isWide, false);

  // iPad Air M4 11" 竖屏
  const ipad11Portrait = computeLayoutMetrics(820, 1180);
  assert.equal(ipad11Portrait.isWide, true);
  assert.equal(ipad11Portrait.isLandscapeWide, false);
  assert.equal(ipad11Portrait.contentMaxWidth, 760);
  assert.equal(ipad11Portrait.dashboardMaxWidth, 900);
  assert.equal(ipad11Portrait.tabBarMaxWidth, 440);
  assert.equal(ipad11Portrait.modalMaxWidth, 520);

  // iPad Air M4 11" 横屏
  const ipad11Landscape = computeLayoutMetrics(1180, 820);
  assert.equal(ipad11Landscape.isWide, true);
  assert.equal(ipad11Landscape.isLandscapeWide, true);
  assert.equal(ipad11Landscape.dashboardMaxWidth, 1160);
  assert.equal(ipad11Landscape.pagePadding, 28);

  // iPad Air M4 13" 横屏
  const ipad13Landscape = computeLayoutMetrics(1366, 1024);
  assert.equal(ipad13Landscape.isWide, true);
  assert.equal(ipad13Landscape.isLandscapeWide, true);
  assert.equal(ipad13Landscape.contentMaxWidth, 760);
  assert.equal(ipad13Landscape.dashboardMaxWidth, 1160);
});

test('computeLayoutMetrics guards against zero or invalid window dimensions', () => {
  const fallback = computeLayoutMetrics(0, Number.NaN);
  assert.equal(fallback.width, 390);
  assert.equal(fallback.height, 844);
  assert.equal(fallback.isCompact, true);
});
