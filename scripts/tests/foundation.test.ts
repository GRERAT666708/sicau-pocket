import assert from 'node:assert/strict';
import test from 'node:test';
import CryptoJS from 'crypto-js';
import { CookieJar, splitSetCookieHeader } from '../../lib/cookieJar.ts';
import {
  inferCurrentTerm,
  isValidISODate,
  shanghaiDateParts,
  teachingMonday,
} from '../../lib/date.ts';
import { clearDiagLogs, diagLog, exportDiagLogs } from '../../lib/diagLog.ts';
import { encodeGb2312Form } from '../../lib/gb2312.ts';
import {
  extractCurrentTerm,
  extractForms,
  isAuthenticationPage,
  isConfirmedEmptySchedulePage,
  parseTermOptions,
} from '../../lib/html.ts';
import {
  deriveCasKey,
  decryptAuthResponse,
  flexibleBase64ToBytes,
  parseCaptchaPayload,
} from '../../lib/sicauCrypto.ts';
import { normalizeCaptchaInput } from '../../lib/sicauAuth.ts';
import {
  clampTotalWeeks,
  dedupeOffWeekSlots,
  filterScheduleForExams,
  formatRoomLabel,
  isSlotOngoing,
  rangesOverlap,
} from '../../lib/scheduleVisual.ts';
import { sanitizeTodoText } from '../../lib/focusTodos.ts';
import { last7DaysSeries } from '../../lib/stats.ts';
import { coursePalette, themes } from '../../constants/theme.ts';

function luminance(hex: string): number {
  const m = hex.match(/^#([0-9a-fA-F]{6})$/);
  assert.ok(m, `Expected opaque 6-digit hex color, got: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('sicauCrypto: decryptAuthResponse decrypts AES-128-CBC payload with MD5(requestId:sicau-cas)', () => {
  const requestId = 'req-test-1234';
  const key = deriveCasKey(requestId);
  const iv = CryptoJS.enc.Hex.parse('00112233445566778899aabbccddeeff');
  const secretPayload = JSON.stringify({ st: 'ST-999', userId: 'u-42' });
  const encrypted = CryptoJS.AES.encrypt(secretPayload, key, {
    iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });
  const combined = iv.clone().concat(encrypted.ciphertext);
  const b64 = CryptoJS.enc.Base64.stringify(combined);

  const decrypted = decryptAuthResponse({ code: 200, requestId, data: b64 });
  assert.deepEqual(decrypted, {
    code: 200,
    requestId,
    data: { st: 'ST-999', userId: 'u-42' },
  });
});

test('sicauCrypto: decryptAuthResponse passes through data:image payloads', () => {
  const input = { code: 200, requestId: 'abc', data: 'data:image/png;base64,iVBORw0KGgo=' };
  assert.deepEqual(decryptAuthResponse(input), input);
});

test('sicauCrypto: flexibleBase64ToBytes handles URL-safe and missing padding', () => {
  const bytes = flexibleBase64ToBytes('AQIDBA');
  assert.ok(bytes);
  assert.deepEqual(Array.from(bytes), [1, 2, 3, 4]);
  assert.equal(flexibleBase64ToBytes('invalid*chars'), null);
});

test('sicauCrypto: parseCaptchaPayload accepts valid PNG and rejects non-image', () => {
  // Minimal PNG magic header (8 bytes)
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const challenge = parseCaptchaPayload({ uuid: 'cap-1', data: `data:image/png;base64,${pngB64}` });
  assert.equal(challenge.uuid, 'cap-1');
  assert.ok(challenge.dataUri.startsWith('data:image/png;base64,'));
  assert.throws(() => parseCaptchaPayload({ uuid: 'cap-2', data: 'AAAA' }));
});

test('cookieJar: splits Expires commas, matches domain/path, and prunes expired cookies', () => {
  const raw = 'a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, b=2; Domain=.sicau.edu.cn; Path=/xuesheng; Secure';
  const parts = splitSetCookieHeader(raw);
  assert.equal(parts.length, 2);

  const jar = new CookieJar();
  const now = Date.parse('2026-05-01T00:00:00Z');
  jar.setFromHeaders(parts, 'https://webvpn.sicau.edu.cn/login', now);
  assert.equal(jar.headerFor('https://webvpn.sicau.edu.cn/xuesheng/a', now), 'b=2; a=1');
  assert.equal(jar.headerFor('http://webvpn.sicau.edu.cn/xuesheng/a', now), 'a=1');
  assert.equal(jar.headerFor('https://webvpn.sicau.edu.cn/other', now), 'a=1');

  const afterExpiry = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(jar.headerFor('https://webvpn.sicau.edu.cn/other', afterExpiry), '');
});

test('gb2312: encodes full-width exclamation mark as %A3%A1', () => {
  const encoded = encodeGb2312Form({ user: '20260001', pwd: 'a！' });
  assert.equal(encoded, 'user=20260001&pwd=a%A3%A1');
});

test('date: teachingMonday aligns Sunday registration date to Monday in Shanghai TZ', () => {
  assert.equal(teachingMonday('2026-03-01'), '2026-03-02');
  assert.equal(teachingMonday('2026-09-07'), '2026-09-07');
  assert.equal(isValidISODate('2026-02-31'), false);
  assert.equal(isValidISODate('2026-09-07'), true);

  const parts = shanghaiDateParts(new Date('2026-03-01T18:00:00Z'));
  assert.equal(parts.iso, '2026-03-02');
  assert.equal(parts.weekday, 1);

  assert.equal(inferCurrentTerm(new Date('2026-09-10T00:00:00Z')), '2026-2027-1');
  assert.equal(inferCurrentTerm(new Date('2026-01-10T00:00:00Z')), '2025-2026-1');
  assert.equal(inferCurrentTerm(new Date('2026-04-10T00:00:00Z')), '2025-2026-2');
});

test('html: auth detection, term extraction, form extraction, empty schedule check', () => {
  assert.equal(isAuthenticationPage('<script>window.location.href="../index.asp"</script>'), true);
  assert.equal(isAuthenticationPage('<html><body>请先统一认证登录</body></html>'), true);
  assert.equal(isAuthenticationPage('<html><body>暂无课程安排</body></html>'), false);
  assert.equal(isConfirmedEmptySchedulePage('<html><body>暂无课程安排</body></html>'), true);
  assert.equal(isConfirmedEmptySchedulePage('<html><body>统一认证 暂无课程安排</body></html>'), false);

  const termHtml = `
    <select name="xueqi">
      <option value="2025-2026-2">2025-2026-2</option>
      <option value="2026-2027-1" selected>2026-2027-1</option>
    </select>
  `;
  assert.equal(parseTermOptions(termHtml).length, 2);
  assert.equal(extractCurrentTerm(termHtml), '2026-2027-1');

  const forms = extractForms('<form name="f1" method="post" action="q.asp"><input name="a" value="1"><select name="b"><option value="x" selected>X</option></select></form>');
  assert.equal(forms.length, 1);
  assert.equal(forms[0].method, 'POST');
  assert.deepEqual(forms[0].fields, [
    { name: 'a', value: '1' },
    { name: 'b', value: 'x' },
  ]);
});

test('diagLog: redacts student ID, phone, and credentials by default', () => {
  clearDiagLogs();
  diagLog('notice', 'auth', '登录成功：{username} phone=13800138000 password=secret', {
    username: '2026123456',
  });
  const redacted = exportDiagLogs(false);
  assert.ok(!redacted.includes('2026123456'));
  assert.ok(!redacted.includes('13800138000'));
  assert.ok(!redacted.includes('secret'));
  assert.ok(redacted.includes('<redacted>'));
  assert.ok(redacted.includes('<redacted-phone>'));
  assert.ok(redacted.includes('password=<redacted>'));
});

test('scheduleVisual: clampTotalWeeks sanitizes invalid cached values', () => {
  assert.equal(clampTotalWeeks(18), 18);
  assert.equal(clampTotalWeeks(0), 18);
  assert.equal(clampTotalWeeks(-3), 18);
  assert.equal(clampTotalWeeks(Number.NaN), 18);
  assert.equal(clampTotalWeeks('invalid'), 18);
  assert.equal(clampTotalWeeks(45), 30);
  assert.equal(clampTotalWeeks(16.4), 16);
});

test('scheduleVisual: isSlotOngoing handles week/day/minute boundaries', () => {
  assert.equal(
    isSlotOngoing({ isCurrentWeek: true, slotDay: 3, todayDay: 3, startMin: 490, endMin: 590, nowMin: 490 }),
    true,
  );
  assert.equal(
    isSlotOngoing({ isCurrentWeek: true, slotDay: 3, todayDay: 3, startMin: 490, endMin: 590, nowMin: 590 }),
    true,
  );
  assert.equal(
    isSlotOngoing({ isCurrentWeek: true, slotDay: 3, todayDay: 3, startMin: 490, endMin: 590, nowMin: 591 }),
    false,
  );
  assert.equal(
    isSlotOngoing({ isCurrentWeek: false, slotDay: 3, todayDay: 3, startMin: 490, endMin: 590, nowMin: 520 }),
    false,
  );
  assert.equal(
    isSlotOngoing({ isCurrentWeek: true, slotDay: 2, todayDay: 3, startMin: 490, endMin: 590, nowMin: 520 }),
    false,
  );
});

test('scheduleVisual: filterScheduleForExams hides overlapping and pure-exam-week offWeek blocks', () => {
  assert.equal(rangesOverlap(5, 6, 5, 7), true);
  assert.equal(rangesOverlap(1, 2, 3, 4), false);

  const offWeek = [
    { slot: { day: 1, start: 1, end: 2 }, name: 'a' },
    { slot: { day: 3, start: 5, end: 7 }, name: 'b' },
  ];
  const exams = [{ day: 3, start: 5, end: 6 }];

  // Pure exam week: hides ALL offWeek blocks
  const pure = filterScheduleForExams([], offWeek, exams);
  assert.equal(pure.isPureExamWeek, true);
  assert.equal(pure.visibleOffWeek.length, 0);

  // Mixed week: hides overlapping regular block and overlapping offWeek block only
  const blocks = [
    { slot: { day: 2, start: 1, end: 2 }, name: 'keep' },
    { slot: { day: 3, start: 6, end: 8 }, name: 'covered' },
  ];
  const mixed = filterScheduleForExams(blocks, offWeek, exams);
  assert.equal(mixed.isPureExamWeek, false);
  assert.deepEqual(mixed.visibleBlocks.map((x) => x.name), ['keep']);
  assert.deepEqual(mixed.visibleOffWeek.map((x) => x.name), ['a']);

  // User toggled offWeek off
  const hiddenOff = filterScheduleForExams(blocks, offWeek, [], { showOffWeek: false });
  assert.equal(hiddenOff.visibleOffWeek.length, 0);
  const hiddenOffMixed = filterScheduleForExams(blocks, offWeek, exams, { showOffWeek: false });
  assert.equal(hiddenOffMixed.visibleOffWeek.length, 0);
});

test('sicauAuth: normalizeCaptchaInput trims whitespace and converts full-width chars', () => {
  assert.equal(normalizeCaptchaInput(' ９２ ０５\t'), '9205');
  assert.equal(normalizeCaptchaInput('Ａｂ　３４'), 'Ab34');
  assert.equal(normalizeCaptchaInput('9205'), '9205');
});

test('scheduleVisual: formatRoomLabel strips campus prefix and orphan trailing 室', () => {
  assert.equal(formatRoomLabel('4-B608室'), '4-B608');
  assert.equal(formatRoomLabel('4-A208 室'.replace(' ', '')), '4-A208');
  assert.equal(formatRoomLabel('操场14室'), '操场14');
  assert.equal(formatRoomLabel('成都校区:4-B406室'), '4-B406');
  assert.equal(formatRoomLabel('雅安校区：12-302'), '12-302');
  assert.equal(formatRoomLabel('都江堰校区: A101室'), 'A101');
  assert.equal(formatRoomLabel('自习室'), '自习室');
  assert.equal(formatRoomLabel('活动室'), '活动室');
  assert.equal(formatRoomLabel(''), '');
});

test('focusTodos: sanitizeTodoText trims, collapses whitespace, and caps length', () => {
  assert.equal(sanitizeTodoText('  写完\n实验   报告  '), '写完 实验 报告');
  assert.equal(sanitizeTodoText('a'.repeat(80)).length, 60);
  assert.equal(sanitizeTodoText('   '), '');
});

test('scheduleVisual: dedupeOffWeekSlots merges overlapping off-week cards without text collision', () => {
  const deduped = dedupeOffWeekSlots([
    { id: 'a', slot: { day: 2, start: 1, end: 2 } },
    { id: 'b', slot: { day: 2, start: 1, end: 2 } },
    { id: 'c', slot: { day: 2, start: 3, end: 4 } },
    { id: 'd', slot: { day: 2, start: 3, end: 5 } },
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].item.id, 'd');
  assert.equal(deduped[0].extraCount, 1);
  assert.equal(deduped[1].item.id, 'a');
  assert.equal(deduped[1].extraCount, 1);
});

test('theme: light and dark palettes keep opaque exam colors and WCAG AA (>= 4.5:1) contrast', () => {
  for (const scheme of ['light', 'dark'] as const) {
    const t = themes[scheme];
    assert.ok(contrastRatio(t.bg, t.text) >= 4.5, `${scheme} bg/text`);
    assert.ok(contrastRatio(t.surface, t.textSecondary) >= 4.5, `${scheme} surface/textSecondary`);
    assert.ok(contrastRatio(t.primary, t.onPrimary) >= 4.5, `${scheme} primary/onPrimary`);
    assert.ok(contrastRatio(t.danger, t.onDanger) >= 4.5, `${scheme} danger/onDanger`);
    assert.ok(contrastRatio(t.dangerSoft, t.danger) >= 4.5, `${scheme} dangerSoft/danger`);
    assert.ok(contrastRatio(t.examBg, t.examFg) >= 4.5, `${scheme} examBg/examFg`);
    assert.ok(contrastRatio(t.examBadgeBg, t.examBadgeFg) >= 4.5, `${scheme} examBadgeBg/examBadgeFg`);
  }

  for (let i = 0; i < coursePalette.length; i += 1) {
    const c = coursePalette[i];
    assert.ok(contrastRatio(c.bg, c.fg) >= 4.5, `light coursePalette[${i}]`);
    assert.ok(contrastRatio(c.darkBg, c.darkFg) >= 4.5, `dark coursePalette[${i}]`);
  }
});

test('stats: last7DaysSeries aggregates daily minutes and marks today', () => {
  const now = new Date('2026-12-23T12:00:00+08:00');
  const bars = last7DaysSeries(
    [
      { id: '1', tag: '学习', startedAt: now.getTime() - 25 * 60_000, endedAt: now.getTime(), plannedMinutes: 25, minutes: 25, completed: true },
      { id: '2', tag: '复习', startedAt: now.getTime() - 50 * 60_000, endedAt: now.getTime() - 10_000, plannedMinutes: 45, minutes: 45, completed: true },
      { id: '3', tag: '阅读', startedAt: now.getTime() - 2 * 86400_000, endedAt: now.getTime() - 2 * 86400_000, plannedMinutes: 30, minutes: 30, completed: true },
    ],
    now,
  );
  assert.equal(bars.length, 7);
  assert.equal(bars[6].isToday, true);
  assert.equal(bars[6].label, '今天');
  assert.equal(bars[6].minutes, 70);
  assert.equal(bars[4].minutes, 30);
});
