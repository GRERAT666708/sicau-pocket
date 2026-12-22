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
