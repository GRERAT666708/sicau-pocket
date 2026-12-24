/**
 * 教务数据同步服务（串行队列 + 会话代际隔离 + 真实步骤回调 + 5 分钟内存缓存）。
 *
 * 关键不变量：
 *  1. 教务 ASP 会话在服务端保存「当前学期」，所有操作必须严格串行（跨 await 加锁）；
 *  2. 每次 await 前后校验 `sessionGeneration`，退出/换号后迟到结果一律丢弃；
 *  3. 考试安排必须同时确认正考与缓补考两路成功，禁止把部分失败缓存为完整快照；
 *  4. 切换学期必须得到服务端正向确认（selectedTerm === requestedTerm），否则报错；
 *  5. 排名抓取失败只降级为 warning，不影响成绩主表，也不生成空白排名卡片。
 */

import { diagLog } from './diagLog';
import {
  annotateExamTerms,
  isConfirmedExamPage,
  mergeExams,
  parseExams,
  type ExamItem,
} from './exams';
import { encodeGb2312Form } from './gb2312';
import {
  filterEffectiveGrades,
  isConfirmedGradePage,
  isConfirmedRankingPage,
  parseGradeRanking,
  parseGrades,
  type GradeItem,
  type GradeRanking,
  type GradeRankings,
} from './grades';
import {
  extractCurrentTerm,
  extractForms,
  findHrefByPattern,
  isAuthenticationPage,
  isConfirmedEmptySchedulePage,
  normalizeTermCode,
  parseTermOptions,
} from './html';
import {
  resolveJiaowuHref,
  sicauAuth,
  SicauAuthError,
  type SicauAuthClient,
} from './sicauAuth';
import { detectMajor, detectPersonName } from './person';
import { parseTimetableAny, type ParsedSlot } from './timetable';

export const ACADEMIC_PATHS = {
  gradeMenu: '/xuesheng/chengji/chengji/chengji.asp',
  gradesAll: '/xuesheng/chengji/chengji/sear_ch_all.asp',
  gradesEffective: '/xuesheng/chengji/chengji/sear_ch_xf.asp',
  rankInitialRequired: '/xuesheng/chengji/chengji/zytong_cx.asp',
  rankAll: '/xuesheng/chengji/chengji/zytongall.asp',
  examsPrimary: '/xuesheng/kao/kao/xuesheng.asp?title_id1=01',
  examsMakeup: '/xuesheng/chengji/chengji/xxqk.asp',
  schedule: '/xuesheng/gongxuan/gongxuan/kbbanji.asp?title_id1=4',
  courseSelect: '/xuesheng/gongxuan/gongxuan/bxq.asp',
  onlineTeaching: '/xuesheng/gongxuan/gongxuan/zxian_rw_list.asp',
} as const;

export type QueryProgress = {
  steps: string[];
  activeIndex: number;
  message?: string;
};

export type ProgressCallback = (progress: QueryProgress) => void;

export type ResourceStatus = 'idle' | 'loading' | 'loaded' | 'failed';

export type GradeSyncSnapshot = {
  items: GradeItem[];
  rankings: GradeRankings;
  warnings: string[];
  fetchedAt: number;
  detectedName?: string;
  detectedMajor?: string;
};

export type ScheduleSyncSnapshot = {
  term: string;
  slots: ParsedSlot[];
  fetchedAt: number;
  detectedName?: string;
  detectedMajor?: string;
};

export type ExamSyncSnapshot = {
  items: ExamItem[];
  fetchedAt: number;
  detectedName?: string;
  detectedMajor?: string;
};

type CacheEntry<T> = {
  accountId: string;
  value: T;
  expiresAt: number;
};

const CACHE_TTL_MS = 5 * 60_000;

function isTerminalError(err: unknown): boolean {
  return err instanceof SicauAuthError && (err.code === 'auth_expired' || err.code === 'cancelled');
}

function samePath(a: string, b: string): boolean {
  return a.split('?')[0].toLowerCase() === b.split('?')[0].toLowerCase();
}

export class SicauAcademicService {
  private readonly auth: SicauAuthClient;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;

  private localGen = 1;
  private queue: Promise<void> = Promise.resolve();
  private busy = false;

  private gradeCache: CacheEntry<GradeSyncSnapshot> | null = null;
  private examCache: CacheEntry<ExamSyncSnapshot> | null = null;
  private scheduleCache = new Map<string, CacheEntry<ScheduleSyncSnapshot>>();

  constructor(opts: { auth?: SicauAuthClient; cacheTtlMs?: number; now?: () => number } = {}) {
    this.auth = opts.auth ?? sicauAuth;
    this.cacheTtlMs = opts.cacheTtlMs ?? CACHE_TTL_MS;
    this.now = opts.now ?? (() => Date.now());
  }

  clearCache(): void {
    this.localGen += 1;
    this.gradeCache = null;
    this.examCache = null;
    this.scheduleCache.clear();
    diagLog('info', 'academic', '清空教务内存缓存');
  }

  private captureToken(): { authGen: number; localGen: number; accountId: string } {
    return {
      authGen: this.auth.getGeneration(),
      localGen: this.localGen,
      accountId: this.auth.getCurrentUser()?.username ?? '',
    };
  }

  private assertToken(token: { authGen: number; localGen: number }, signal?: AbortSignal): void {
    if (signal?.aborted || this.auth.getGeneration() !== token.authGen || this.localGen !== token.localGen) {
      throw new SicauAuthError('cancelled', '请求已取消');
    }
  }

  private async runSerial<T>(
    onProgress: ProgressCallback | undefined,
    fn: (token: { authGen: number; localGen: number; accountId: string }) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const token = this.captureToken();
    if (this.busy) {
      onProgress?.({ steps: ['等待其他查询完成'], activeIndex: 0 });
    }

    let release!: () => void;
    const prev = this.queue;
    this.queue = new Promise<void>((res) => {
      release = res;
    });

    await prev;
    this.busy = true;
    try {
      this.assertToken(token, signal);
      return await fn(token);
    } finally {
      this.busy = false;
      release();
    }
  }

  private async requestHtml(
    path: string,
    token: { authGen: number; localGen: number },
    opts: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<string> {
    this.assertToken(token, opts.signal);
    const html = await this.auth.requestJiaowuText(path, {
      ...opts,
      expectedGeneration: token.authGen,
    });
    this.assertToken(token, opts.signal);
    if (isAuthenticationPage(html)) {
      this.auth.invalidateJiaowuSession();
      throw new SicauAuthError('auth_expired', '教务登录状态已失效，请重新登录');
    }
    return html;
  }

  private async optionalHtml(
    path: string,
    token: { authGen: number; localGen: number },
    signal?: AbortSignal,
  ): Promise<string | null> {
    try {
      return await this.requestHtml(path, token, { signal });
    } catch (err) {
      if (isTerminalError(err)) throw err;
      return null;
    }
  }

  private async submitFirstForm(
    path: string,
    token: { authGen: number; localGen: number },
    opts: { overrides?: Record<string, string>; preferredAction?: string; signal?: AbortSignal } = {},
  ): Promise<string> {
    const page = await this.requestHtml(path, token, { signal: opts.signal });
    const forms = extractForms(page, path).filter((f) => f.fields.length > 0);
    const preferred = opts.preferredAction
      ? forms.find((f) => samePath(f.action, opts.preferredAction!))
      : undefined;
    const form = preferred ?? forms.find((f) => /jcrj/i.test(f.name)) ?? forms[0];
    if (!form) return page;

    const fieldMap: Record<string, string> = {};
    for (const f of form.fields) fieldMap[f.name] = f.value;
    if (opts.overrides) {
      for (const [k, v] of Object.entries(opts.overrides)) {
        if (v) fieldMap[k] = v;
      }
    }

    const action = resolveJiaowuHref(path, form.action || path);
    const encoded = encodeGb2312Form(fieldMap);
    if (form.method === 'POST') {
      return this.requestHtml(action, token, {
        method: 'POST',
        body: encoded,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=gb2312' },
        signal: opts.signal,
      });
    }
    if (!encoded) return this.requestHtml(action, token, { signal: opts.signal });
    return this.requestHtml(`${action}${action.includes('?') ? '&' : '?'}${encoded}`, token, { signal: opts.signal });
  }

  private async fetchRanking(
    path: string,
    title: string,
    token: { authGen: number; localGen: number },
    signal?: AbortSignal,
  ): Promise<{ ranking: GradeRanking | null; html: string | null }> {
    try {
      const html = await this.requestHtml(path, token, { signal });
      const expectedStudentId = this.auth.getCurrentUser()?.username;
      const ranking = parseGradeRanking(html, title, expectedStudentId);
      if (!isConfirmedRankingPage(html, ranking)) {
        diagLog('notice', 'academic', `排名页面内容异常，降级为无排名（${title}）`);
        return { ranking: null, html };
      }
      return { ranking, html };
    } catch (err) {
      if (isTerminalError(err)) throw err;
      diagLog('notice', 'academic', `排名抓取失败，降级为无排名（${title}）`);
      return { ranking: null, html: null };
    }
  }

  async fetchGrades(opts: {
    forceRefresh?: boolean;
    onProgress?: ProgressCallback;
    signal?: AbortSignal;
  } = {}): Promise<GradeSyncSnapshot> {
    const steps = ['验证教务登录状态', '读取成绩查询入口', '获取有效成绩', '获取必修课排名', '获取综合排名', '整理成绩与排名'];
    return this.runSerial(
      opts.onProgress,
      async (token) => {
        opts.onProgress?.({ steps, activeIndex: 0 });
        await this.auth.ensureJiaowuSession(token.authGen, opts.signal);
        this.assertToken(token, opts.signal);

        if (
          !opts.forceRefresh &&
          this.gradeCache &&
          this.gradeCache.accountId === token.accountId &&
          this.gradeCache.expiresAt > this.now()
        ) {
          diagLog('debug', 'academic', `成绩命中缓存（${this.gradeCache.value.items.length} 条）`);
          return this.gradeCache.value;
        }

        const startedAt = this.now();
        opts.onProgress?.({ steps, activeIndex: 1 });
        const menuHtml = await this.optionalHtml(ACADEMIC_PATHS.gradeMenu, token, opts.signal);
        const effHref = menuHtml ? findHrefByPattern(menuHtml, /有效学分成绩|sear_ch_xf/i) : null;
        const effPath = resolveJiaowuHref(ACADEMIC_PATHS.gradeMenu, effHref ?? ACADEMIC_PATHS.gradesEffective);

        opts.onProgress?.({ steps, activeIndex: 2 });
        const expectedStudentId = this.auth.getCurrentUser()?.username;
        let items: GradeItem[] | null = null;
        let detectedName = menuHtml ? detectPersonName(menuHtml, expectedStudentId) : undefined;
        let detectedMajor = menuHtml ? detectMajor(menuHtml, expectedStudentId) : undefined;
        const candidates: (() => Promise<string | null>)[] = [
          () => this.optionalHtml(effPath, token, opts.signal),
          () => this.optionalHtml(ACADEMIC_PATHS.gradesAll, token, opts.signal),
          () =>
            this.submitFirstForm(ACADEMIC_PATHS.gradeMenu, token, {
              preferredAction: ACADEMIC_PATHS.gradesAll,
              signal: opts.signal,
            }).catch((err) => {
              if (isTerminalError(err)) throw err;
              return null;
            }),
        ];

        for (const run of candidates) {
          const html = await run();
          if (!html) continue;
          if (!detectedName) detectedName = detectPersonName(html, expectedStudentId);
          if (!detectedMajor) detectedMajor = detectMajor(html, expectedStudentId);
          const parsed = parseGrades(html);
          const list = parsed.ok ? filterEffectiveGrades(parsed.items) : [];
          if (isConfirmedGradePage(html, list)) {
            items = list;
            break;
          }
        }
        if (items === null) {
          throw new SicauAuthError('invalid_response', '成绩页面格式异常，请稍后重试或使用内置浏览器导入');
        }

        opts.onProgress?.({ steps, activeIndex: 3 });
        const initRes = await this.fetchRanking(ACADEMIC_PATHS.rankInitialRequired, '初修必修加权排名', token, opts.signal);
        opts.onProgress?.({ steps, activeIndex: 4 });
        const allRes = await this.fetchRanking(ACADEMIC_PATHS.rankAll, '全部成绩加权排名', token, opts.signal);
        const initialRequired = initRes.ranking;
        const all = allRes.ranking;
        for (const rHtml of [initRes.html, allRes.html]) {
          if (!rHtml) continue;
          if (!detectedName) detectedName = detectPersonName(rHtml, expectedStudentId);
          if (!detectedMajor) detectedMajor = detectMajor(rHtml, expectedStudentId);
        }

        opts.onProgress?.({ steps, activeIndex: 5 });
        this.assertToken(token, opts.signal);
        const warnings: string[] = [];
        if (!initialRequired) warnings.push('必修课排名暂不可用');
        if (!all) warnings.push('综合排名暂不可用');

        const value: GradeSyncSnapshot = {
          items,
          rankings: { initialRequired, all },
          warnings,
          fetchedAt: this.now(),
          detectedName,
          detectedMajor,
        };
        this.gradeCache = {
          accountId: token.accountId,
          value,
          expiresAt: this.now() + this.cacheTtlMs,
        };
        diagLog('info', 'academic', `成绩抓取完成：${items.length} 条，耗时 ${this.now() - startedAt} ms`);
        return value;
      },
      opts.signal,
    );
  }

  async fetchExams(opts: {
    forceRefresh?: boolean;
    termStartDates?: Record<string, string>;
    onProgress?: ProgressCallback;
    signal?: AbortSignal;
  } = {}): Promise<ExamSyncSnapshot> {
    const steps = ['验证教务登录状态', '获取正考安排', '获取缓补考安排', '检查并合并考试数据'];
    return this.runSerial(
      opts.onProgress,
      async (token) => {
        opts.onProgress?.({ steps, activeIndex: 0 });
        await this.auth.ensureJiaowuSession(token.authGen, opts.signal);
        this.assertToken(token, opts.signal);

        if (
          !opts.forceRefresh &&
          this.examCache &&
          this.examCache.accountId === token.accountId &&
          this.examCache.expiresAt > this.now()
        ) {
          diagLog('debug', 'academic', `考试命中缓存（${this.examCache.value.items.length} 条）`);
          return this.examCache.value;
        }

        const startedAt = this.now();
        opts.onProgress?.({ steps, activeIndex: 1 });
        let primaryHtml: string;
        try {
          primaryHtml = await this.requestHtml(ACADEMIC_PATHS.examsPrimary, token, { signal: opts.signal });
        } catch (err) {
          if (isTerminalError(err)) throw err;
          throw new SicauAuthError('upstream', err instanceof Error ? `正考安排读取失败：${err.message}` : '正考安排读取失败');
        }

        opts.onProgress?.({ steps, activeIndex: 2 });
        let makeupHtml: string | null = null;
        try {
          makeupHtml = await this.submitFirstForm(ACADEMIC_PATHS.examsMakeup, token, { signal: opts.signal });
        } catch (err) {
          if (isTerminalError(err)) throw err;
        }
        if (!makeupHtml) {
          try {
            makeupHtml = await this.requestHtml(ACADEMIC_PATHS.examsMakeup, token, { signal: opts.signal });
          } catch (err) {
            if (isTerminalError(err)) throw err;
            throw new SicauAuthError('upstream', '缓补考安排读取失败，已保留上次完整数据，请稍后重试');
          }
        }

        opts.onProgress?.({ steps, activeIndex: 3 });
        this.assertToken(token, opts.signal);
        const primaryItems = parseExams(primaryHtml, 'primary');
        const makeupItems = parseExams(makeupHtml, 'makeup');
        if (!isConfirmedExamPage(primaryHtml, primaryItems) || !isConfirmedExamPage(makeupHtml, makeupItems)) {
          throw new SicauAuthError('invalid_response', '考试页面格式异常，无法确认完整安排，请重试');
        }

        const expectedStudentId = this.auth.getCurrentUser()?.username;
        const merged = annotateExamTerms(mergeExams(primaryItems, makeupItems), opts.termStartDates);
        const detectedName =
          detectPersonName(primaryHtml, expectedStudentId) ?? detectPersonName(makeupHtml, expectedStudentId);
        const detectedMajor =
          detectMajor(primaryHtml, expectedStudentId) ?? detectMajor(makeupHtml, expectedStudentId);
        const value: ExamSyncSnapshot = {
          items: merged,
          fetchedAt: this.now(),
          detectedName,
          detectedMajor,
        };
        this.examCache = {
          accountId: token.accountId,
          value,
          expiresAt: this.now() + this.cacheTtlMs,
        };
        diagLog(
          'info',
          'academic',
          `考试抓取完成：正考 ${primaryItems.length} + 缓补 ${makeupItems.length} → 合并 ${merged.length} 条，耗时 ${this.now() - startedAt} ms`,
        );
        return value;
      },
      opts.signal,
    );
  }

  private async ensureTerm(
    requestedTerm: string,
    token: { authGen: number; localGen: number },
    signal?: AbortSignal,
  ): Promise<{ selectedTerm: string; verified: boolean }> {
    const initialHtml = (await this.optionalHtml(ACADEMIC_PATHS.courseSelect, token, signal)) ?? '';
    let terms = parseTermOptions(initialHtml);
    let selected = extractCurrentTerm(initialHtml) || terms.find((o) => o.current)?.term || '';
    if (!requestedTerm || selected === requestedTerm) {
      return { selectedTerm: selected, verified: Boolean(!requestedTerm || selected === requestedTerm) };
    }

    const match = terms.find((o) => o.term === requestedTerm);
    const switchHref = match?.href || `xszhinan.asp?title_id1=9&xueqi=${requestedTerm}`;
    const switchPath = resolveJiaowuHref(ACADEMIC_PATHS.courseSelect, switchHref);
    await this.optionalHtml(switchPath, token, signal);

    const refreshed = await this.optionalHtml(ACADEMIC_PATHS.courseSelect, token, signal);
    if (!refreshed || !refreshed.trim()) return { selectedTerm: '', verified: false };
    terms = parseTermOptions(refreshed);
    selected = extractCurrentTerm(refreshed) || terms.find((o) => o.current)?.term || '';
    return { selectedTerm: selected, verified: selected === requestedTerm };
  }

  async fetchSchedule(opts: {
    term?: string;
    forceRefresh?: boolean;
    onProgress?: ProgressCallback;
    signal?: AbortSignal;
  } = {}): Promise<ScheduleSyncSnapshot> {
    const steps = ['验证教务登录状态', '切换并确认学期', '查找课表入口', '读取课程安排', '整理课程与周次'];
    const rawTerm = (opts.term ?? '').trim();
    const requestedTerm = rawTerm ? normalizeTermCode(rawTerm) : '';
    if (rawTerm && !requestedTerm) {
      throw new SicauAuthError('validation', '学期格式应为 2026-2027-1');
    }
    const targetTerm = requestedTerm ?? '';

    return this.runSerial(
      opts.onProgress,
      async (token) => {
        opts.onProgress?.({ steps, activeIndex: 0 });
        await this.auth.ensureJiaowuSession(token.authGen, opts.signal);
        this.assertToken(token, opts.signal);

        if (targetTerm && !opts.forceRefresh) {
          const cached = this.scheduleCache.get(targetTerm);
          if (cached && cached.accountId === token.accountId && cached.expiresAt > this.now()) {
            diagLog('debug', 'academic', `课表命中缓存（${cached.value.slots.length} 条，学期 ${targetTerm}）`);
            return cached.value;
          }
        }

        const startedAt = this.now();
        opts.onProgress?.({ steps, activeIndex: 1 });
        const termState = await this.ensureTerm(targetTerm, token, opts.signal);
        if (targetTerm && !termState.verified) {
          throw new SicauAuthError('invalid_response', `未能确认已切换到 ${targetTerm} 学期，请重试`);
        }

        opts.onProgress?.({ steps, activeIndex: 2 });
        const parentHtml = await this.optionalHtml(ACADEMIC_PATHS.onlineTeaching, token, opts.signal);
        const discovered = parentHtml ? findHrefByPattern(parentHtml, /课表|kbbanji/i) : null;
        const primaryPath = resolveJiaowuHref(ACADEMIC_PATHS.onlineTeaching, discovered ?? ACADEMIC_PATHS.schedule);
        const candidates = Array.from(
          new Set([primaryPath, ACADEMIC_PATHS.schedule, ACADEMIC_PATHS.courseSelect]),
        );

        const expectedStudentId = this.auth.getCurrentUser()?.username;
        let validPageSeen = false;
        let confirmedEmpty = false;
        let detectedName = parentHtml ? detectPersonName(parentHtml, expectedStudentId) : undefined;
        let detectedMajor = parentHtml ? detectMajor(parentHtml, expectedStudentId) : undefined;
        for (let i = 0; i < candidates.length; i += 1) {
          opts.onProgress?.({
            steps,
            activeIndex: 3,
            message: i > 0 ? `尝试备用入口 ${i}` : undefined,
          });
          const html = await this.optionalHtml(candidates[i], token, opts.signal);
          if (!html) continue;
          validPageSeen = true;
          if (!detectedName) detectedName = detectPersonName(html, expectedStudentId);
          if (!detectedMajor) detectedMajor = detectMajor(html, expectedStudentId);
          confirmedEmpty = confirmedEmpty || isConfirmedEmptySchedulePage(html);
          const slots = parseTimetableAny(html);
          if (slots.length > 0) {
            opts.onProgress?.({ steps, activeIndex: 4 });
            this.assertToken(token, opts.signal);
            const value: ScheduleSyncSnapshot = {
              term: termState.selectedTerm || targetTerm,
              slots,
              fetchedAt: this.now(),
              detectedName,
              detectedMajor,
            };
            if (targetTerm && termState.verified) {
              this.scheduleCache.set(targetTerm, {
                accountId: token.accountId,
                value,
                expiresAt: this.now() + this.cacheTtlMs,
              });
            }
            diagLog('info', 'academic', `课表抓取完成：${slots.length} 条，耗时 ${this.now() - startedAt} ms`);
            return value;
          }
        }

        opts.onProgress?.({ steps, activeIndex: 3 });
        const postedHtml = await this.submitFirstForm(ACADEMIC_PATHS.onlineTeaching, token, {
          overrides: targetTerm ? { xueqi: targetTerm } : undefined,
          signal: opts.signal,
        }).catch((err) => {
          if (isTerminalError(err)) throw err;
          return null;
        });

        if (postedHtml) {
          if (!detectedName) detectedName = detectPersonName(postedHtml, expectedStudentId);
          if (!detectedMajor) detectedMajor = detectMajor(postedHtml, expectedStudentId);
        }
        const postedSlots = postedHtml ? parseTimetableAny(postedHtml) : [];
        confirmedEmpty = confirmedEmpty || Boolean(postedHtml && isConfirmedEmptySchedulePage(postedHtml));
        if (!validPageSeen && !postedHtml) {
          throw new SicauAuthError('upstream', '课表数据读取失败，请稍后重试');
        }
        if (postedSlots.length === 0 && !confirmedEmpty) {
          throw new SicauAuthError('invalid_response', '课表页面格式异常，无法确认课程安排，请重试');
        }

        opts.onProgress?.({ steps, activeIndex: 4 });
        this.assertToken(token, opts.signal);
        const value: ScheduleSyncSnapshot = {
          term: termState.selectedTerm || targetTerm,
          slots: postedSlots,
          fetchedAt: this.now(),
          detectedName,
          detectedMajor,
        };
        if (targetTerm && termState.verified) {
          this.scheduleCache.set(targetTerm, {
            accountId: token.accountId,
            value,
            expiresAt: this.now() + this.cacheTtlMs,
          });
        }
        return value;
      },
      opts.signal,
    );
  }
}

export const sicauAcademic = new SicauAcademicService();
