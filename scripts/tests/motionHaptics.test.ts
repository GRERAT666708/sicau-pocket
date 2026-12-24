import assert from 'node:assert/strict';
import test from 'node:test';
import { mapHapticAction, type HapticKind } from '@/lib/hapticPolicy';
import { computeMotionProfile } from '@/lib/motionProfile';
import { shouldShowShareQr } from '@/lib/scheduleShare';

const ALL_KINDS: HapticKind[] = ['selection', 'light', 'medium', 'success', 'warning', 'error'];

test('mapHapticAction maps all 4 presets cleanly across all haptic kinds', () => {
  for (const kind of ALL_KINDS) {
    assert.deepEqual(mapHapticAction(kind, 'off'), { type: 'none' });
  }
  assert.deepEqual(mapHapticAction('selection', 'soft'), { type: 'selection' });
  assert.deepEqual(mapHapticAction('light', 'soft'), { type: 'selection' });
  assert.deepEqual(mapHapticAction('medium', 'soft'), { type: 'impact', style: 'light' });
  assert.deepEqual(mapHapticAction('success', 'soft'), { type: 'impact', style: 'light' });

  assert.deepEqual(mapHapticAction('selection', 'standard'), { type: 'selection' });
  assert.deepEqual(mapHapticAction('light', 'standard'), { type: 'impact', style: 'light' });
  assert.deepEqual(mapHapticAction('medium', 'standard'), { type: 'impact', style: 'medium' });
  assert.deepEqual(mapHapticAction('error', 'standard'), { type: 'notification', kind: 'error' });

  assert.deepEqual(mapHapticAction('selection', 'crisp'), { type: 'impact', style: 'soft' });
  assert.deepEqual(mapHapticAction('light', 'crisp'), { type: 'impact', style: 'medium' });
  assert.deepEqual(mapHapticAction('medium', 'crisp'), { type: 'impact', style: 'heavy' });
  assert.deepEqual(mapHapticAction('success', 'crisp'), { type: 'notification', kind: 'success' });
});

test('computeMotionProfile enforces system reduceMotion and scales presets monotonically', () => {
  const sysReduced = computeMotionProfile('lively', true);
  assert.equal(sysReduced.disabled, true);
  assert.equal(sysReduced.durationScale, 0);
  assert.equal(sysReduced.offsetScale, 0);

  const userOff = computeMotionProfile('off', false);
  assert.equal(userOff.disabled, true);

  const calm = computeMotionProfile('calm', false);
  const std = computeMotionProfile('standard', false);
  const lively = computeMotionProfile('lively', false);
  assert.equal(calm.disabled, false);
  assert.ok(calm.durationScale < std.durationScale && std.durationScale < lively.durationScale);
  assert.ok(calm.offsetScale < std.offsetScale && std.offsetScale < lively.offsetScale);
  assert.ok(lively.springNormal.damping < std.springNormal.damping && std.springNormal.damping < calm.springNormal.damping);
  assert.ok(lively.modalStartScale < std.modalStartScale && std.modalStartScale < calm.modalStartScale);
});

test('shouldShowShareQr rejects empty encoded strings (prevents exit QR flash)', () => {
  assert.equal(shouldShowShareQr(0, 0), false);
  assert.equal(shouldShowShareQr(21, 0), false);
  assert.equal(shouldShowShareQr(0, 200), false);
  assert.equal(shouldShowShareQr(5, 320), true);
  assert.equal(shouldShowShareQr(12, 900), true);
  assert.equal(shouldShowShareQr(21, 2766), false);
});
