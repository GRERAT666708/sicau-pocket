/**
 * 极简 HTML 工具：不做完整 DOM 解析，只够把教务系统（正方 ASP 系）的课表表格拆开。
 *
 * 注意：这套老 ASP 页面**经常不闭合 `</td>` / `</tr>` / `</table>`**（实测一页里
 * 3 个 `<table>` 只有 1 个 `</table>`），所以这里全部按「开标签切段」处理，不依赖闭标签。
 * 纯函数、无依赖，方便在 Node 里直接跑测试。
 */

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

export function decodeEntities(input: string): string {
  return input
    .replace(/&([a-zA-Z]+);/g, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)));
}

/** 把 HTML 片段转成纯文本：块级标签换成换行，其余标签删掉 */
export function htmlToLines(fragment: string): string[] {
  const withBreaks = fragment
    .replace(/<br\s*\/?>/gi, '\n')
    // 同一格里塞两门课时，正方常用 <hr> 分隔；不换成换行会把两门课粘成一行
    .replace(/<hr\b[^>]*>/gi, '\n')
    .replace(/<\/(td|th|tr|div|p|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(withBreaks)
    .split('\n')
    .map((line) => line.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

export function stripTags(fragment: string): string {
  return htmlToLines(fragment).join(' ');
}

export type HtmlCell = {
  /** 单元格里的纯文本行（已经按 <br> 拆好） */
  lines: string[];
  text: string;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
};

/** 按开标签切段，返回页面上每一层表格的「内容段」（不含 <table> 标签本身） */
export function extractTables(html: string): string[] {
  const parts = html.split(/<table\b[^>]*>/i).slice(1);
  return parts.map((part) => {
    const nested = part.search(/<table\b/i);
    return nested >= 0 ? part.slice(0, nested) : part;
  });
}

function attrNumber(attrs: string, name: string): number {
  const m = attrs.match(new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, 'i'));
  return m ? Math.max(1, Number(m[1])) : 1;
}

/** 解析单个表格（传入 extractTables 的一段），处理 rowspan / colspan */
export function parseTable(tableHtml: string): HtmlCell[][] {
  const scope = tableHtml.replace(/<\/?table\b[^>]*>/gi, '');
  const rowsHtml = scope.split(/<tr\b[^>]*>/i).slice(1);

  const grid: (HtmlCell | null)[][] = [];

  rowsHtml.forEach((rowHtml, rowIndex) => {
    if (!grid[rowIndex]) grid[rowIndex] = [];
    const row = rowHtml.split(/<table\b/i)[0];
    const tagRe = /<(td|th)\b([^>]*)>/gi;
    const marks: { end: number; attrs: string }[] = [];
    let tm: RegExpExecArray | null;
    while ((tm = tagRe.exec(row))) marks.push({ end: tm.index + tm[0].length, attrs: tm[2] ?? '' });

    let col = 0;
    marks.forEach((mark, i) => {
      const rest = row.slice(mark.end);
      const nextOffset = rest.search(/<(td|th)\b/i);
      const cellHtml = nextOffset >= 0 ? rest.slice(0, nextOffset) : rest;
      void i;
      while (grid[rowIndex][col]) col += 1;
      const rowSpan = attrNumber(mark.attrs, 'rowspan');
      const colSpan = attrNumber(mark.attrs, 'colspan');
      const lines = htmlToLines(cellHtml);
      const cell: HtmlCell = {
        lines,
        text: lines.join(' '),
        row: rowIndex,
        col,
        rowSpan,
        colSpan,
      };
      for (let r = rowIndex; r < rowIndex + rowSpan; r += 1) {
        if (!grid[r]) grid[r] = [];
        for (let c = col; c < col + colSpan; c += 1) grid[r][c] = cell;
      }
      col += colSpan;
    });
  });

  const height = grid.length;
  const width = grid.reduce((max, row) => Math.max(max, row.length), 0);
  const result: HtmlCell[][] = [];
  for (let r = 0; r < height; r += 1) {
    const line: HtmlCell[] = [];
    for (let c = 0; c < width; c += 1) {
      line.push(
        grid[r]?.[c] ?? { lines: [], text: '', row: r, col: c, rowSpan: 1, colSpan: 1 },
      );
    }
    result.push(line);
  }
  return result;
}

export function extractLinks(html: string): { href: string; text: string }[] {
  const out: { href: string; text: string }[] = [];
  const re = /<a\b[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    out.push({ href: m[1], text: stripTags(m[2]) });
  }
  return out;
}

export type HtmlFormField = { name: string; value: string };

export type HtmlForm = {
  name: string;
  method: 'GET' | 'POST';
  action: string;
  fields: HtmlFormField[];
};

function readAttr(attrs: string, name: string): string {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i');
  const m = attrs.match(re);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

function extractFieldsFromFragment(fragment: string): HtmlFormField[] {
  const fields: HtmlFormField[] = [];
  const inputRe = /<input\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  while ((m = inputRe.exec(fragment))) {
    const attrs = m[1] ?? '';
    const name = readAttr(attrs, 'name');
    if (!name) continue;
    const type = (readAttr(attrs, 'type') || 'text').toLowerCase();
    if (['submit', 'button', 'image', 'reset', 'file'].includes(type)) continue;
    if ((type === 'radio' || type === 'checkbox') && !/\bchecked\b/i.test(attrs)) continue;
    fields.push({ name, value: readAttr(attrs, 'value') });
  }

  const textareaRe = /<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi;
  while ((m = textareaRe.exec(fragment))) {
    const name = readAttr(m[1] ?? '', 'name');
    if (!name) continue;
    fields.push({ name, value: decodeEntities(m[2] ?? '').trim() });
  }

  const selectRe = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;
  while ((m = selectRe.exec(fragment))) {
    const name = readAttr(m[1] ?? '', 'name');
    if (!name) continue;
    const body = m[2] ?? '';
    const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let opt: RegExpExecArray | null;
    let firstVal: string | null = null;
    let selectedVal: string | null = null;
    while ((opt = optRe.exec(body))) {
      const optAttrs = opt[1] ?? '';
      const val = readAttr(optAttrs, 'value') || stripTags(opt[2] ?? '');
      if (firstVal === null) firstVal = val;
      if (/\bselected\b/i.test(optAttrs)) {
        selectedVal = val;
        break;
      }
    }
    fields.push({ name, value: selectedVal ?? firstVal ?? '' });
  }

  return fields;
}

/** 提取页面表单（兼容老正方 ASP 不规范 HTML） */
export function extractForms(html: string, baseURL = ''): HtmlForm[] {
  const forms: HtmlForm[] = [];
  const formRe = /<form\b([^>]*)>([\s\S]*?)(?:<\/form>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = formRe.exec(html))) {
    const attrs = m[1] ?? '';
    const name = readAttr(attrs, 'name');
    const action = readAttr(attrs, 'action') || baseURL;
    const method = (readAttr(attrs, 'method') || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    forms.push({ name, method, action, fields: extractFieldsFromFragment(m[2] ?? '') });
  }
  if (forms.length > 0) return forms;
  return [{ name: '', method: 'GET', action: baseURL, fields: extractFieldsFromFragment(html) }];
}

export function normalizeTermCode(value: string | null | undefined): string | null {
  const s = (value ?? '').trim();
  return /^\d{4}-\d{4}-[12]$/.test(s) ? s : null;
}

export type TermOption = {
  term: string;
  href: string;
  current: boolean;
};

export function parseTermOptions(html: string): TermOption[] {
  const out: TermOption[] = [];
  const seen = new Set<string>();
  const push = (opt: TermOption) => {
    if (seen.has(opt.term)) {
      if (opt.current) {
        const existing = out.find((o) => o.term === opt.term);
        if (existing) existing.current = true;
      }
      return;
    }
    seen.add(opt.term);
    out.push(opt);
  };

  const selectRe = /<select\b[^>]*name\s*=\s*["']?xueqi["']?[^>]*>([\s\S]*?)<\/select>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = selectRe.exec(html))) {
    const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let om: RegExpExecArray | null;
    while ((om = optRe.exec(sm[1] ?? ''))) {
      const attrs = om[1] ?? '';
      const val = readAttr(attrs, 'value');
      const text = stripTags(om[2] ?? '');
      const term = normalizeTermCode(val) ?? normalizeTermCode(text);
      if (!term) continue;
      push({ term, href: '', current: /\bselected\b/i.test(attrs) });
    }
  }

  const linkRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html))) {
    const attrs = lm[1] ?? '';
    const href = readAttr(attrs, 'href');
    const text = stripTags(lm[2] ?? '');
    const xueqiMatch = href.match(/[?&]xueqi=([^&#]+)/i);
    const term = normalizeTermCode(text) ?? normalizeTermCode(xueqiMatch?.[1] ? decodeURIComponent(xueqiMatch[1]) : '');
    if (!term) continue;
    const style = readAttr(attrs, 'style');
    const current = /color\s*:\s*red/i.test(style) || text.includes('当前');
    push({ term, href, current });
  }

  return out;
}

export function extractCurrentTerm(html: string): string {
  const opts = parseTermOptions(html);
  const current = opts.find((o) => o.current);
  if (current) return current.term;
  const text = stripTags(html);
  const patterns = [
    /当前学期状态[:：]\s*(\d{4}-\d{4}-[12])/,
    /(\d{4}-\d{4}-[12])\s*开课目录/,
    /当前学期[:：]?\s*(\d{4}-\d{4}-[12])/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1];
  }
  return '';
}

export function findHrefByPattern(html: string, pattern: RegExp): string | null {
  for (const link of extractLinks(html)) {
    if (pattern.test(`${link.text} ${link.href}`)) return link.href;
  }
  return null;
}

function isLoginEndpoint(rawUrl: string): boolean {
  const decoded = decodeEntities(rawUrl).replace(/&amp;/g, '&').trim();
  if (!decoded) return false;
  const pathPart = decoded.split(/[?#]/)[0] ?? '';
  const segs = pathPart.split('/').filter(Boolean);
  const last = segs[segs.length - 1]?.toLowerCase() ?? '';
  return last === 'login' || last === 'login.asp';
}

/** 统一认证失效 / 登录页判定（防将登录页误判为空课表/空成绩/空考试） */
export function isAuthenticationPage(html: string): boolean {
  if (!html) return false;
  if (/账号验证失败|登录超时|重新登录|密码错误/.test(html)) return true;
  if (/index_out_mi/i.test(html)) return true;
  if (/window\.location\.href\s*=\s*['"][^'"]*index\.asp/i.test(html)) return true;
  if (/vpn_eval\(\(function\(\)\{\s*alert\(/i.test(html) && /index\.asp/i.test(html)) return true;
  if (html.length < 1200 && html.includes('__vpn_hostname_data') && html.includes('alert(')) return true;

  const epRe = /<(?:form\b[^>]*action|a\b[^>]*href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  let m: RegExpExecArray | null;
  while ((m = epRe.exec(html))) {
    const raw = m[1] ?? m[2] ?? m[3] ?? '';
    if (isLoginEndpoint(raw)) return true;
  }

  const text = stripTags(html);
  return /统一认证|用户登录|请输入[^。；]{0,20}(?:密码|验证码)|login\s*form/i.test(text);
}

/** 确认是有效的「空课表」页面（而非异常/错误/选课页） */
export function isConfirmedEmptySchedulePage(html: string): boolean {
  if (isAuthenticationPage(html)) return false;
  const text = stripTags(html);
  return /(?:暂无|没有|未安排|未查询到).{0,12}(?:课程|课表)|(?:课程|课表).{0,12}(?:暂无|未安排|无记录)/.test(text);
}

/** 选课网格误判过滤 */
export function isCourseSelectionTable(grid: HtmlCell[][]): boolean {
  return grid.some((row) => {
    const text = row.map((c) => c.text).join(' ');
    return /选课|容量|余量|退选/.test(text) && /课程/.test(text);
  });
}
