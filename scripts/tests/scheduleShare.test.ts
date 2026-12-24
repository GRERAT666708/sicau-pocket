import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIcs } from '@/lib/ics';
import { isConfirmedGradePage, parseGrades } from '@/lib/grades';
import { resolveMajorName } from '@/lib/major';
import { cleanPersonName, detectMajor, detectPersonName } from '@/lib/person';
import { buildCourseColorMap } from '@/lib/scheduleVisual';
import { coursePalette } from '@/constants/theme';
import { parseTimetableText } from '@/lib/timetable';
import {
  compressWeeks,
  decodeScheduleShare,
  decodeUtf8Strict,
  encodeScheduleShare,
  encodeUtf8,
  expandWeeks,
  formatScheduleShareText,
  mergeSharedCourses,
} from '@/lib/scheduleShare';
import type { Course } from '@/lib/types';

const SAMPLE_COURSES: Course[] = [
  {
    id: 'c1',
    name: '动物生理学',
    teacher: '张老师',
    colorIndex: 1,
    note: '期中占30%，重点看第四章',
    slots: [
      { id: 's1', day: 2, start: 1, end: 2, weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], room: '4-B402' },
      { id: 's2', day: 4, start: 5, end: 6, weeks: [1, 3, 5, 7, 9, 11, 13, 15], room: '科技园B区' },
    ],
  },
  {
    id: 'c2',
    name: '大学物理实验',
    teacher: '李老师',
    colorIndex: 4,
    slots: [
      { id: 's3', day: 3, start: 7, end: 8, weeks: [2, 4, 6, 8, 10, 12, 14, 16], room: '4-A208' },
    ],
  },
];

test('compressWeeks / expandWeeks round-trips ranges, odd/even, and sparse sets', () => {
  assert.equal(compressWeeks([1, 2, 3, 4, 5, 6]), '1-6');
  assert.equal(compressWeeks([1, 3, 5, 7, 9]), '1-9o');
  assert.equal(compressWeeks([2, 4, 6, 8]), '2-8e');
  assert.equal(compressWeeks([1, 2, 3, 5, 7, 8, 9, 12]), '1-3,5,7-9,12');

  assert.deepEqual(expandWeeks('1-6'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(expandWeeks('1-9o'), [1, 3, 5, 7, 9]);
  assert.deepEqual(expandWeeks('2-8e'), [2, 4, 6, 8]);
  assert.deepEqual(expandWeeks('1-3,5,7-9,12'), [1, 2, 3, 5, 7, 8, 9, 12]);
  assert.deepEqual(expandWeeks('0-5,2-99,abc'), []);
});

test('encodeScheduleShare / decodeScheduleShare strips PII and respects privacy toggles', () => {
  const defaultCode = encodeScheduleShare({
    termName: '2026-2027 学年第一学期',
    termStart: '2026-09-07',
    totalWeeks: 18,
    courses: SAMPLE_COURSES,
  });
  assert.ok(defaultCode.startsWith('SICAU1:'));

  const text = formatScheduleShareText({
    code: defaultCode,
    termName: '2026-2027 学年第一学期',
    courseCount: SAMPLE_COURSES.length,
    includeTeacher: true,
    includeNote: false,
  });
  const decoded = decodeScheduleShare(text);
  assert.equal(decoded.ok, true);
  if (!decoded.ok) return;
  assert.equal(decoded.bundle.courses.length, 2);
  assert.equal(decoded.bundle.totalSlots, 3);
  assert.equal(decoded.bundle.hasTeacher, true);
  assert.equal(decoded.bundle.hasNote, false);
  assert.equal(decoded.bundle.courses[0].teacher, '张老师');
  assert.equal(decoded.bundle.courses[0].note, undefined);
  assert.deepEqual(decoded.bundle.courses[0].slots[1].weeks, [1, 3, 5, 7, 9, 11, 13, 15]);
  assert.equal(decoded.bundle.courses[1].slots[0].room, '4-A208');

  const strippedCode = encodeScheduleShare({
    termName: '2026-2027 学年第一学期',
    termStart: '2026-09-07',
    totalWeeks: 18,
    courses: SAMPLE_COURSES,
    includeTeacher: false,
    includeNote: false,
  });
  const stripped = decodeScheduleShare(strippedCode);
  assert.equal(stripped.ok, true);
  if (!stripped.ok) return;
  assert.equal(stripped.bundle.hasTeacher, false);
  assert.equal(stripped.bundle.courses[0].teacher, undefined);
});

test('decodeScheduleShare rejects corrupted, wrong-version, and out-of-bounds payloads', () => {
  assert.equal(decodeScheduleShare('').ok, false);
  assert.equal(decodeScheduleShare('hello world').ok, false);
  assert.equal(decodeScheduleShare('SICAU1:%%%invalid%%%').ok, false);

  const badVer = Buffer.from(JSON.stringify({ v: 99, t: 'x', s: '', w: 18, c: [] })).toString('base64url');
  assert.equal(decodeScheduleShare(`SICAU1:${badVer}`).ok, false);

  const badBounds = Buffer.from(
    JSON.stringify({
      v: 1,
      t: 'bad',
      s: '2026-09-07',
      w: 18,
      c: [['越界课', 0, '', '', [[9, 1, 2, '1-4', ''], [2, 15, 20, '1-4', '']]]],
    }),
  ).toString('base64url');
  assert.equal(decodeScheduleShare(`SICAU1:${badBounds}`).ok, false);
});

test('mergeSharedCourses deduplicates matching slots and appends new ones', () => {
  const incoming: Course[] = [
    {
      id: 'in1',
      name: '动物生理学',
      colorIndex: 1,
      slots: [
        { id: 'x1', day: 2, start: 1, end: 2, weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], room: '4-B402' },
        { id: 'x2', day: 5, start: 3, end: 4, weeks: [1, 2, 3, 4], room: '4-B402' },
      ],
    },
    {
      id: 'in2',
      name: '线性代数',
      colorIndex: 2,
      slots: [{ id: 'x3', day: 1, start: 3, end: 4, weeks: [1, 2, 3, 4, 5] }],
    },
  ];
  const res = mergeSharedCourses(SAMPLE_COURSES, incoming);
  assert.equal(res.addedCourses, 2);
  assert.equal(res.addedSlots, 2);
  assert.equal(res.merged.length, 4);

  // 不同教室同课名同时段不应被误去重
  const diffRoom: Course[] = [
    {
      id: 'in3',
      name: '动物生理学',
      colorIndex: 1,
      slots: [
        { id: 'x4', day: 2, start: 1, end: 2, weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], room: '科技园C区' },
      ],
    },
  ];
  const res2 = mergeSharedCourses(SAMPLE_COURSES, diffRoom);
  assert.equal(res2.addedCourses, 1);
  assert.equal(res2.addedSlots, 1);
});

test('encodeScheduleShare preserves course.room and rejects invalid calendar dates', () => {
  const coursesWithBaseRoom: Course[] = [
    {
      id: 'br1',
      name: '兽医病理学',
      colorIndex: 2,
      room: '4-C201',
      slots: [
        { id: 'bs1', day: 1, start: 1, end: 2, weeks: [1, 2, 3], room: '4-C201' },
        { id: 'bs2', day: 3, start: 3, end: 4, weeks: [1, 2, 3] },
      ],
    },
  ];
  const code = encodeScheduleShare({
    termName: '2026-2027 学年第一学期',
    termStart: '2026-02-31',
    totalWeeks: 18,
    courses: coursesWithBaseRoom,
  });
  const decoded = decodeScheduleShare(code);
  assert.equal(decoded.ok, true);
  if (!decoded.ok) return;
  assert.equal(decoded.bundle.termStart, '');
  assert.equal(decoded.bundle.courses[0].slots[0].room, '4-C201');
  assert.equal(decoded.bundle.courses[0].slots[1].room, '4-C201');
  assert.notEqual(decoded.bundle.courses[0].slots[0].id, decoded.bundle.courses[0].slots[1].id);
});

test('multi-student tables match expectedStudentId and guard ambiguous rows', () => {
  const html =
    '<table><tr><th>专业</th><th>年级</th><th>学号</th><th>姓名</th></tr>' +
    '<tr><td>园林</td><td>2025</td><td>202500001</td><td>甲同学</td></tr>' +
    '<tr><td>风景园林202501班</td><td>2025</td><td>202500002</td><td>乙小明</td></tr></table>';
  assert.equal(detectPersonName(html), undefined);
  assert.equal(detectPersonName(html, '202500002'), '乙小明');
  assert.equal(detectMajor(html, '202500002'), '风景园林');
  assert.equal(resolveMajorName('风景园林202501班'), '风景园林');
});

test('isConfirmedGradePage, parseGrades, timetable Sunday, and ICS Sunday termStart', () => {
  const headerOnlyHtml = '<table><tr><th>课程</th><th>成绩</th><th>学分</th></tr></table>';
  assert.equal(isConfirmedGradePage(headerOnlyHtml, []), false);
  const emptyConfirmedHtml = '<div>成绩查询：暂无相关成绩</div>';
  assert.equal(isConfirmedGradePage(emptyConfirmedHtml, []), true);

  const resitHtml =
    '<table><tr><th>课程</th><th>成绩</th><th>学分</th></tr><tr><td>大学物理</td><td>缓考(第2次)</td><td>3</td></tr></table>';
  const parsedGrades = parseGrades(resitHtml);
  assert.equal(parsedGrades.ok, true);
  if (parsedGrades.ok) assert.equal(parsedGrades.items[0].numeric, null);

  const sundayCourses = parseTimetableText('高等数学 张三 1-8周 星期天 第1-2节 1-101');
  assert.equal(sundayCourses[0]?.slots[0]?.day, 7);

  // 周日报到日 2026-03-01 → 第一教学周周一应归一化为 2026-03-02
  const ics = buildIcs({
    termName: '2025-2026 学年第二学期',
    termStart: '2026-03-01',
    courses: [
      { id: 'c1', name: '高数', colorIndex: 0, slots: [{ id: 's1', day: 1, start: 1, end: 2, weeks: [1] }] },
    ],
  });
  assert.ok(ics.includes('DTSTART;TZID=Asia/Shanghai:20260302T081000'));
});

test('buildCourseColorMap avoids 4-directional neighbor collisions and keeps same-name courses consistent', () => {
  // 还原截图场景：周四 1-4 / 5-6 / 7-8 全部偏好同一个蓝色(4)，且与周三、周五相邻
  const allWeeks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  const sample: Course[] = [
    { id: 'wed34', name: '动物组织与胚胎学', colorIndex: 2, slots: [{ id: 's1', day: 3, start: 3, end: 4, weeks: allWeeks }] },
    { id: 'thu14', name: '动物组织与胚胎学实验', colorIndex: 4, slots: [{ id: 's2', day: 4, start: 1, end: 4, weeks: allWeeks }] },
    { id: 'thu56', name: '动物生理学', colorIndex: 4, slots: [{ id: 's3', day: 4, start: 5, end: 6, weeks: allWeeks }] },
    { id: 'thu78', name: 'TEST', colorIndex: 4, slots: [{ id: 's4', day: 4, start: 7, end: 8, weeks: allWeeks }] },
    { id: 'fri56', name: '无机及分析化学AI', colorIndex: 5, slots: [{ id: 's5', day: 5, start: 5, end: 6, weeks: allWeeks }] },
    { id: 'fri78', name: '动物解剖学', colorIndex: 0, slots: [{ id: 's6', day: 5, start: 7, end: 8, weeks: allWeeks }] },
    { id: 'mon78', name: '动物解剖学', colorIndex: 0, slots: [{ id: 's7', day: 1, start: 7, end: 8, weeks: allWeeks }] },
  ];
  assert.equal(coursePalette.length, 10);
  const map = buildCourseColorMap(sample, coursePalette.length);

  // 周四垂直三连块互不撞色
  assert.notEqual(map.get('thu14'), map.get('thu56'));
  assert.notEqual(map.get('thu56'), map.get('thu78'));
  // 横向相邻互不撞色
  assert.notEqual(map.get('wed34'), map.get('thu14'));
  assert.notEqual(map.get('thu56'), map.get('fri56'));
  assert.notEqual(map.get('thu78'), map.get('fri78'));
  // 同名课程跨天保持同色
  assert.equal(map.get('mon78'), map.get('fri78'));
});

test('detectPersonName matches student schedule title, multi-tag ASP tables, and ranking header tables', () => {
  assert.equal(detectPersonName('<title>四川农业大学课程表(张三)</title>'), '张三');
  assert.equal(detectPersonName('<title>四川农业大学课程表（李四）</title>'), '李四');
  assert.equal(detectPersonName('<title>四川农业大学课程表(4-A103)</title>'), undefined);
  assert.equal(detectPersonName('<table><tr><td>姓名</td><td>张三</td></tr></table>'), '张三');
  assert.equal(detectPersonName('<table><tr><td>学生姓名：</td><td align="left">&nbsp;李四&nbsp;</td></tr></table>'), '李四');
  assert.equal(
    detectPersonName(
      '<table><tr><th>专业</th><th>年级</th><th>学号</th><th>姓名</th></tr><tr><td>动物医学</td><td>2025</td><td>202501234</td><td>赵六</td></tr></table>',
    ),
    '赵六',
  );
  assert.equal(detectPersonName('<input type="hidden" name="xm" value="王五">'), '王五');
  assert.equal(detectPersonName('<table><tr><td>姓名</td><td>同学</td></tr></table>'), undefined);
  assert.equal(cleanPersonName('用户'), undefined);
  assert.equal(cleanPersonName('202501234'), undefined);
  assert.equal(cleanPersonName('王小明'), '王小明');
});

test('pure-JS encodeUtf8 / decodeUtf8Strict round-trips ASCII, CJK, emoji and rejects invalid sequences', () => {
  const sample = 'Hello 川农 🌱 2026! é ñ α';
  const encoded = encodeUtf8(sample);
  assert.deepEqual(Array.from(encoded), Array.from(Buffer.from(sample, 'utf8')));
  assert.equal(decodeUtf8Strict(encoded), sample);

  // 截断多字节序列
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xe4, 0xb8])));
  // 非法续字节
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xc2, 0x20])));
  // 非最短编码（overlong）
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xc0, 0xaf])));
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xe0, 0x80, 0xaf])));
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xf0, 0x80, 0x80, 0xaf])));
  // UTF-16 代理项（U+D800）
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xed, 0xa0, 0x80])));
  // 越界码点（> U+10FFFF）
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xf4, 0x90, 0x80, 0x80])));
});
