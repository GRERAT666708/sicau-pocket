import assert from 'node:assert/strict';
import test from 'node:test';
import {
  annotateExamTerms,
  examWeekRange,
  formatExamCountdown,
  formatExamUrgency,
  getUpcomingExams,
  isConfirmedExamPage,
  mapExamToPeriodSpan,
  mergeExams,
  parseExams,
  parseExamWindow,
  saveExams,
  clearExams,
} from '../../lib/exams.ts';
import { weekNumber } from '../../lib/date.ts';
import { buildIcs } from '../../lib/ics.ts';
import { buildExamReminderEvents } from '../../lib/reminders.ts';
import { buildWidgetPayload } from '../../lib/widgetSync.ts';
import { encodeGb2312 } from '../../lib/gb2312.ts';
import {
  filterEffectiveGrades,
  isConfirmedGradePage,
  isConfirmedRankingPage,
  parseGradeRanking,
  parseGrades,
} from '../../lib/grades.ts';
import {
  computeScoreDistribution,
  computeTermTrends,
  normalizeRankingDisplay,
  scoreTier,
  simulateGpaWithHypotheticals,
  sortAndFilterGrades,
} from '../../lib/gradesVisual.ts';
import {
  normalizeJiaowuPath,
  resolveJiaowuHref,
  SicauAuthClient,
  type HttpResponseSnapshot,
} from '../../lib/sicauAuth.ts';
import { SicauAcademicService } from '../../lib/sicauAcademic.ts';

function jsonRes(obj: unknown, status = 200, setCookieHeaders: string[] = []): HttpResponseSnapshot {
  return {
    status,
    headers: { 'content-type': 'application/json' },
    setCookieHeaders,
    bodyBytes: new TextEncoder().encode(JSON.stringify(obj)),
  };
}

function htmlRes(html: string, status = 200, setCookieHeaders: string[] = []): HttpResponseSnapshot {
  return {
    status,
    headers: { 'content-type': 'text/html; charset=gb2312' },
    setCookieHeaders,
    bodyBytes: encodeGb2312(html),
  };
}

async function loginMockClient(
  extraHandler: (url: string, body?: string) => Promise<HttpResponseSnapshot> | HttpResponseSnapshot,
): Promise<SicauAuthClient> {
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const auth = new SicauAuthClient({
    persist: false,
    executor: async ({ url, body }) => {
      if (url.includes('/api/v1/captcha')) {
        return jsonRes({ uuid: 'cap-1', data: `data:image/png;base64,${pngB64}` });
      }
      if (url.includes('/api/v1/cas/login') && url.includes('appid=b54a2f27')) {
        return jsonRes({ code: 200, data: { st: 'ST-JW', userId: 'u1' } });
      }
      if (url.includes('/api/v1/cas/login')) {
        return jsonRes({ code: 200, data: { st: 'ST-VPN', userId: 'u1' } });
      }
      if (url.includes('/user/info')) {
        return jsonRes({ username: '20260001', userType: 'student' });
      }
      if (url.includes('/user/portal_groups')) {
        return jsonRes({ data: [{ name: '教务系统', redirect: '/https/777264/' }] });
      }
      return extraHandler(url, body);
    },
  });
  const cap = await auth.fetchCaptcha();
  await auth.loginWithPassword({
    username: '20260001',
    password: 'pw',
    captcha: 'abcd',
    uuid: cap.uuid,
    rememberPassword: false,
  });
  return auth;
}

test('jiaowu URL normalize & resolve strip WebVPN prefix cleanly', () => {
  assert.equal(
    normalizeJiaowuPath('https://webvpn.sicau.edu.cn/https/77726476706e/xuesheng/kao/kao/xuesheng.asp?title_id1=01'),
    '/xuesheng/kao/kao/xuesheng.asp?title_id1=01',
  );
  assert.equal(
    resolveJiaowuHref('/xuesheng/chengji/chengji/chengji.asp', 'sear_ch_xf.asp'),
    '/xuesheng/chengji/chengji/sear_ch_xf.asp',
  );
  assert.equal(
    resolveJiaowuHref('/xuesheng/chengji/chengji/chengji.asp', '../../kao/xuesheng.asp'),
    '/xuesheng/kao/xuesheng.asp',
  );
});

test('grades parser: rejects exam-shaped table, filters ineffective rows, parses rankings', () => {
  const examHtml = '<table><tr><th>课程</th><th>考试时间</th><th>考试教室</th><th>座位号</th></tr><tr><td>高数</td><td>2026-06-20</td><td>1-101</td><td>12</td></tr></table>';
  assert.equal(isConfirmedGradePage(examHtml, []), false);

  const gradeHtml = `
    <table>
      <tr><th>学期</th><th>课程名称</th><th>学分</th><th>成绩</th><th>绩点</th><th>有效</th></tr>
      <tr><td>2025-2026-2</td><td>高等数学</td><td>4</td><td>92</td><td>4.2</td><td>是</td></tr>
      <tr><td>2025-2026-2</td><td>大学物理</td><td>3</td><td>50</td><td>0</td><td>否</td></tr>
    </table>
  `;
  const parsed = parseGrades(gradeHtml);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.items.length, 2);
    const eff = filterEffectiveGrades(parsed.items);
    assert.equal(eff.length, 1);
    assert.equal(eff[0].course, '高等数学');
    assert.equal(isConfirmedGradePage(gradeHtml, eff), true);
  }

  const rankHtml = '<html><body>初修必修加权排名：5/120；加权平均成绩为89.52；平均绩点：3.92</body></html>';
  const ranking = parseGradeRanking(rankHtml, '初修必修加权排名');
  assert.equal(isConfirmedRankingPage(rankHtml, ranking), true);
  assert.ok(ranking.metrics.some((m) => m.label.includes('排名') && m.value === '5/120'));
});

test('exams parser: merges primary + makeup, deduplicates, preserves unknown terms', () => {
  const primaryHtml = `
    <table>
      <tr><th>学期</th><th>课程名称</th><th>考试时间</th><th>考试地点</th><th>座位号</th></tr>
      <tr><td>2025-2026-2</td><td>高等数学</td><td>2026-06-20 09:00</td><td>一教101</td><td>8</td></tr>
      <tr><td></td><td>无日期课程</td><td></td><td>二教201</td><td>3</td></tr>
    </table>
  `;
  const makeupHtml = `
    <table>
      <tr><th>课程</th><th>补考时间</th><th>考试地点</th></tr>
      <tr><td>线性代数</td><td>2026-09-10 14:00</td><td>一教202</td></tr>
    </table>
  `;
  const primary = parseExams(primaryHtml, 'primary');
  const makeup = parseExams(makeupHtml, 'makeup');
  assert.equal(isConfirmedExamPage(primaryHtml, primary), true);
  assert.equal(isConfirmedExamPage(makeupHtml, makeup), true);

  const merged = annotateExamTerms(mergeExams(primary, makeup));
  assert.equal(merged.length, 3);
  const resit = merged.find((e) => e.course === '线性代数');
  assert.ok(resit?.isResit);
  assert.equal(resit?.inferredTerm, '2026-2027-1');
  const unknown = merged.find((e) => e.course === '无日期课程');
  assert.equal(unknown?.term, '');
  assert.equal(unknown?.inferredTerm, undefined);
});

test('SicauAuthClient: logout invalidates in-flight captcha/request via generation guard', async () => {
  let resolveFetch!: (val: HttpResponseSnapshot) => void;
  const auth = new SicauAuthClient({
    persist: false,
    executor: ({ url }) => {
      if (url.includes('/api/v1/captcha')) {
        return new Promise<HttpResponseSnapshot>((res) => {
          resolveFetch = res;
        });
      }
      return Promise.resolve(htmlRes('<html>ok</html>'));
    },
  });

  const pending = auth.fetchCaptcha();
  await new Promise((r) => setTimeout(r, 15));
  await auth.logout();
  resolveFetch(jsonRes({ uuid: 'late-cap', data: 'data:image/png;base64,iVBORw0KGgo=' }));

  await assert.rejects(pending, /取消/);
});

test('SicauAcademicService: partial exam failure does not poison cache & forceRefresh bypasses cache', async () => {
  let makeupCall = 0;
  let primaryCall = 0;
  const auth = await loginMockClient((url) => {
    if (url.includes('xuesheng.asp')) {
      primaryCall += 1;
      return htmlRes('<table><tr><th>课程</th><th>考试时间</th><th>考试地点</th></tr><tr><td>高数</td><td>2026-06-20 09:00</td><td>一教101</td></tr></table>');
    }
    if (url.includes('xxqk.asp')) {
      makeupCall += 1;
      if (makeupCall <= 2) return htmlRes('error', 500);
      return htmlRes('<table><tr><th>课程</th><th>补考时间</th><th>考试地点</th></tr><tr><td>线代</td><td>2026-09-10 09:00</td><td>一教202</td></tr></table>');
    }
    return htmlRes('<html>ok</html>');
  });

  const svc = new SicauAcademicService({ auth, cacheTtlMs: 300_000 });
  // 第一次：正考成功、缓补考 500 → 必须报错且不写入缓存
  await assert.rejects(() => svc.fetchExams(), /缓补考/);

  // 第二次：两路成功 → 正常返回 2 条并缓存
  const firstOk = await svc.fetchExams();
  assert.equal(firstOk.items.length, 2);
  const callsAfterOk = primaryCall;

  // 第三次：未强制刷新 → 命中缓存
  const cached = await svc.fetchExams({ forceRefresh: false });
  assert.equal(cached.items.length, 2);
  assert.equal(primaryCall, callsAfterOk);

  // 第四次：forceRefresh=true → 绕过缓存重新请求
  const forced = await svc.fetchExams({ forceRefresh: true });
  assert.equal(forced.items.length, 2);
  assert.ok(primaryCall > callsAfterOk);
});

test('SicauAcademicService: ranking failure downgrades with warning instead of failing grades', async () => {
  const auth = await loginMockClient((url) => {
    if (url.includes('sear_ch_xf.asp')) {
      return htmlRes('<table><tr><th>学期</th><th>课程</th><th>学分</th><th>成绩</th><th>绩点</th></tr><tr><td>2025-2026-2</td><td>高数</td><td>4</td><td>90</td><td>4.0</td></tr></table>');
    }
    if (url.includes('zytong_cx.asp') || url.includes('zytongall.asp')) {
      return htmlRes('<html>error</html>', 500);
    }
    return htmlRes('<html>ok</html>');
  });

  const svc = new SicauAcademicService({ auth });
  const res = await svc.fetchGrades({ forceRefresh: true });
  assert.equal(res.items.length, 1);
  assert.equal(res.rankings.initialRequired, null);
  assert.equal(res.rankings.all, null);
  assert.equal(res.warnings.length, 2);
});

test('exam scheduling: parseExamWindow, mapExamToPeriodSpan, countdown & Sunday weekNumber fix', () => {
  const win = parseExamWindow('2026-06-20 09:00-11:00');
  assert.ok(win);
  assert.equal(win.dateISO, '2026-06-20');
  assert.equal(win.startMinutes, 540);
  assert.equal(win.endMinutes, 660);
  assert.deepEqual(mapExamToPeriodSpan(win), { start: 2, end: 3 });

  const single = parseExamWindow('2026年6月21日 14:20');
  assert.ok(single);
  assert.equal(single.endMinutes, single.startMinutes + 120);
  assert.equal(parseExamWindow('时间待定'), null);

  // 周日报到日 2026-03-01 → 第一教学周周一为 2026-03-02（不应倒退到 2 月 23 日）
  assert.equal(weekNumber('2026-03-01', new Date('2026-03-02T04:00:00Z')), 1);
  assert.equal(weekNumber('2026-03-01', new Date('2026-03-09T04:00:00Z')), 2);
  assert.equal(formatExamCountdown(0), '今天');
  assert.equal(formatExamCountdown(1), '明天');
  assert.equal(formatExamCountdown(5), '5 天后');
});

test('exam reminders & ICS export generate 1d+1h alarms and seat info', () => {
  const sample = parseExams(
    '<table><tr><th>课程</th><th>考试时间</th><th>考试地点</th><th>座位号</th></tr><tr><td>操作系统</td><td>2026-12-26 09:00-11:00</td><td>十教201</td><td>18</td></tr></table>',
    'primary',
  );
  const now = new Date('2026-12-22T10:00:00Z');
  const reminders = buildExamReminderEvents(sample, now);
  assert.equal(reminders.length, 2);
  assert.ok(reminders[0].title.includes('明天考试'));
  assert.ok(reminders[1].title.includes('1 小时后考试'));
  assert.ok(reminders[0].body.includes('座位 18'));

  const ics = buildIcs({
    termName: '2026-2027-1',
    termStart: '2026-09-07',
    courses: [],
    exams: sample,
  });
  assert.ok(ics.includes('SUMMARY:[考试] 操作系统'));
  assert.ok(ics.includes('LOCATION:十教201'));
  assert.ok(ics.includes('座位号：18'));
  assert.ok(ics.includes('TRIGGER:-P1D'));
  assert.ok(ics.includes('TRIGGER:-PT1H'));
});

test('widgetSync: mixes today exam ahead of classes and populates 30-day upcomingExam with urgency', async () => {
  const todayExams = parseExams(
    '<table><tr><th>课程</th><th>考试时间</th><th>考试地点</th><th>座位号</th></tr><tr><td>编译原理</td><td>2026-12-23 09:00-11:00</td><td>一教302</td><td>7</td></tr></table>',
    'primary',
  );
  await saveExams(todayExams);
  const todayPayload = buildWidgetPayload(new Date('2026-12-23T00:30:00Z'));
  assert.equal(todayPayload.payloadVersion, 1);
  assert.equal(todayPayload.courses[0]?.kind, 'exam');
  assert.equal(todayPayload.courses[0]?.seat, '7');
  assert.equal(todayPayload.upcomingExam, undefined);

  // 明天（≤ 1 天）：显示小时倒计时
  const win = parseExamWindow('2026-12-23 09:00-11:00')!;
  assert.equal(formatExamUrgency(win, 1, Date.parse('2026-12-22T15:00:00Z')), '还剩 10 小时');

  // 25 天后（≤ 30 天）：显示 upcomingExam
  const within30 = buildWidgetPayload(new Date('2026-11-28T02:00:00Z'));
  assert.ok(within30.upcomingExam);
  assert.equal(within30.upcomingExam?.daysLeft, 25);

  // 35 天后（> 30 天）：不打扰
  const beyond30 = buildWidgetPayload(new Date('2026-11-18T02:00:00Z'));
  assert.equal(beyond30.upcomingExam, undefined);

  // 考试周范围（第 19 周检查：2026-09-07 开学 → 2027-01-12 为第 19 周）
  const week19Exams = parseExams(
    '<table><tr><th>课程</th><th>考试时间</th><th>考试地点</th></tr><tr><td>数据结构</td><td>2027-01-12 09:00-11:00</td><td>十教101</td></tr></table>',
    'primary',
  );
  assert.deepEqual(examWeekRange(week19Exams, '2026-09-07'), { minWeek: 19, maxWeek: 19 });

  const upcoming = getUpcomingExams(todayExams, Date.parse('2026-12-20T02:00:00Z'), 30);
  assert.equal(upcoming.length, 1);
  await clearExams();
});

test('SicauAuthClient: concurrent fetchCaptcha deduplicates and primes WebVPN only once', async () => {
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  let primeCount = 0;
  let captchaCount = 0;

  const client = new SicauAuthClient({
    persist: false,
    executor: async ({ url }) => {
      await new Promise((r) => setTimeout(r, 15));
      if (url === 'https://webvpn.sicau.edu.cn') {
        primeCount += 1;
        return { status: 200, headers: {}, setCookieHeaders: [], bodyBytes: new Uint8Array() };
      }
      if (url.includes('/api/v1/captcha')) {
        captchaCount += 1;
        const body = JSON.stringify({
          code: 200,
          id: `uuid-${captchaCount}`,
          data: `data:image/png;base64,${pngB64}`,
        });
        return { status: 200, headers: {}, setCookieHeaders: [], bodyBytes: new TextEncoder().encode(body) };
      }
      throw new Error(`unexpected url: ${url}`);
    },
  });

  const [c1, c2] = await Promise.all([client.fetchCaptcha(), client.fetchCaptcha()]);
  assert.equal(primeCount, 1);
  assert.equal(captchaCount, 1);
  assert.equal(c1.uuid, c2.uuid);

  // Forced refresh should NOT re-prime WebVPN once warmed
  const c3 = await client.fetchCaptcha(undefined, { force: true });
  assert.equal(primeCount, 1);
  assert.equal(captchaCount, 2);
  assert.equal(c3.uuid, 'uuid-2');
});

test('grades visual: parseGradeRanking & normalizeRankingDisplay strip dirty noise and hide PII', () => {
  const dirtyHtml = `
    <html><body>
      <table>
        <tr><td>【创新创业折算成绩】</td><td>【个人成绩单】</td></tr>
        <tr><td>专业</td><td>动物医学</td><td>年级</td><td>2025</td></tr>
        <tr><td>学号</td><td>20250000</td><td>姓名</td><td>示例同学</td></tr>
        <tr><td>初修必修加权成绩</td><td>85.17</td><td>专业排名</td><td>131</td></tr>
        <tr><td>专业排名</td><td>在读情况</td></tr>
      </table>
    </body></html>
  `;
  const parsed = parseGradeRanking(dirtyHtml, '初修必修加权排名');
  assert.ok(!parsed.metrics.some((m) => m.label.includes('学号') || m.label.includes('姓名')));
  assert.ok(!parsed.metrics.some((m) => m.value.includes('个人成绩单') || m.value.includes('在读情况')));

  // Simulate legacy cached snapshot that still has raw dirty metrics/summary
  const legacyDirty = {
    title: '全部成绩加权排名',
    summary: '加权平均分：86.35；专业排名：124；(系别) 动物医学院 (专业) 动物医学 (年级) 2025',
    metrics: [
      { label: '【创新创业折算成绩】', value: '【个人成绩单】' },
      { label: '学号', value: '20250000' },
      { label: '姓名', value: '示例同学' },
      { label: '专业', value: '动物医学' },
      { label: '年级', value: '2025' },
      { label: '班级', value: '动医202501' },
    ],
  };
  const norm = normalizeRankingDisplay(legacyDirty);
  assert.ok(norm);
  assert.equal(norm.score, '86.35');
  assert.equal(norm.scoreValue, 86.35);
  assert.equal(norm.rank, '124');
  assert.equal(norm.rankValue, 124);
  assert.equal(norm.major, '动物医学');
  assert.equal(norm.grade, '2025');
  assert.equal(JSON.stringify(norm).includes('20250000'), false);
  assert.equal(JSON.stringify(norm).includes('示例同学'), false);

  const slashRank = normalizeRankingDisplay({
    title: '初修必修加权排名',
    summary: '初修必修加权排名：5/120；加权平均成绩为89.52；平均绩点：3.92',
    metrics: [],
  });
  assert.ok(slashRank);
  assert.equal(slashRank.rank, '5');
  assert.equal(slashRank.total, '120');
  assert.equal(slashRank.score, '89.52');
  assert.equal(slashRank.gpa, '3.92');
});

test('grades visual: scoreTier, distribution, term trends, sort/filter & GPA simulator', () => {
  const sample = [
    { id: '1', course: '高数', score: '95', numeric: 95, credit: 4, gpa: 4.5, term: '2025-2026-1', nature: '必修' },
    { id: '2', course: '英语', score: '85', numeric: 85, credit: 2, gpa: 3.5, term: '2025-2026-1', nature: '必修' },
    { id: '3', course: '实验', score: '72', numeric: 72, credit: 1, gpa: 2.2, term: '2025-2026-2', nature: '选修' },
    { id: '4', course: '体育', score: '优', numeric: null, credit: 1, gpa: 4.5, term: '2025-2026-2', nature: '通识' },
    { id: '5', course: '物理', score: '58', numeric: 58, credit: 3, gpa: 0, term: '2025-2026-2', nature: '必修' },
  ];

  assert.equal(scoreTier('95', 95), 'excellent');
  assert.equal(scoreTier('优', null), 'excellent');
  assert.equal(scoreTier('85', 85), 'good');
  assert.equal(scoreTier('72', 72), 'mid');
  assert.equal(scoreTier('合格', null), 'pass');
  assert.equal(scoreTier('58', 58), 'fail');

  const dist = computeScoreDistribution(sample);
  assert.equal(dist.find((b) => b.tier === 'excellent')?.count, 2);
  assert.equal(dist.find((b) => b.tier === 'fail')?.count, 1);

  const trends = computeTermTrends(sample);
  assert.equal(trends.length, 2);
  assert.equal(trends[0].shortLabel, '25-26·1');
  assert.ok((trends[0].average ?? 0) > (trends[1].average ?? 0));

  const sortedByCredit = sortAndFilterGrades(sample, { term: 'all', query: '', sort: 'creditDesc' });
  assert.equal(sortedByCredit[0].course, '高数');
  assert.equal(sortedByCredit[1].course, '物理');
  const searched = sortAndFilterGrades(sample, { term: 'all', query: '通识', sort: 'default' });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].course, '体育');

  const sim = simulateGpaWithHypotheticals(sample, new Set(['5']), [
    { id: 'x1', name: '模拟课', credit: 2, score: 90, gpa: 4.0 },
  ]);
  assert.ok((sim.deltaAverage ?? 0) > 0);
  assert.ok((sim.deltaGpa ?? 0) > 0);
});

test('parseExamWindow caches repeated lookups and returns consistent results', () => {
  const input = '2027-01-06 09:00-11:00';
  const a = parseExamWindow(input);
  const b = parseExamWindow(input);
  assert.ok(a);
  assert.equal(a, b);
  assert.equal(parseExamWindow('待定'), null);
  assert.equal(parseExamWindow('待定'), null);
});
