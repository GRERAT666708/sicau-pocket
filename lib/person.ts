import { extractTables, parseTable } from './html';
import { resolveMajorName } from './major';

/**
 * 从教务页面 HTML 里认出学生姓名。
 *
 * 老教务（正方系）/ 新教务管理系统 / 成绩页 的写法都不一样，这里按「最可靠 → 最宽松」排：
 * 1. 表单里明确的「姓名」字段；
 * 2. 「欢迎您，张三」「张三同学」这类固定文案；
 * 3. 右上角常驻的用户名区域（class 里带 user/name 的小标签）。
 * 认不出来就返回 undefined，不要瞎猜。
 */
const STOP = new Set([
  '教务系统', '教务处', '学生', '教师', '同学', '姓名', '课程', '学期', '成绩', '班级',
  '专业', '学院', '大学', '四川农业', '农大', '学生课表', '课程表', '首页', '登录',
  '用户', '个人中心', '未知', '性别', '学号', '年级', '序号', '各位', '院系', '备注',
  '提醒', '通知', '新', '全体', '所有', '欢迎', '请各', '学院名称', '专业名称',
]);

export function cleanPersonName(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const name = raw.replace(/[\s\u00a0]/g, '').trim();
  if (name.length < 2 || name.length > 4) return undefined;
  if (STOP.has(name)) return undefined;
  if (/(?:各位|所有|全体|欢迎|请各|性别|学号|年级|序号|院系|学院|专业|班级|课程)/.test(name)) return undefined;
  if (!/^[\u4e00-\u9fa5]{2,4}$/.test(name)) return undefined;
  return name;
}

function cleanLabel(raw: string): string {
  return raw.replace(/[\s\u00a0:：]/g, '').trim();
}

/**
 * 从 HTML 表格里同时识别横向表头（专业|年级|学号|姓名）与纵向键值行（姓名|张三）中的姓名和专业。
 * 教务系统排名页（zytong_cx.asp / zytongall.asp）典型结构即横向表头 + 紧邻数据行。
 * 当表格包含「学号」列且有多条数据行时，严格按 expectedStudentId 匹配，避免误抓其他同学信息。
 */
export function extractIdentityFromTables(
  html: string,
  expectedStudentId?: string,
): { name?: string; major?: string; ambiguous?: boolean } {
  if (!html || !/<table/i.test(html)) return {};
  const targetId = expectedStudentId?.trim();
  let foundName: string | undefined;
  let foundMajor: string | undefined;
  let ambiguous = false;

  for (const table of extractTables(html)) {
    const grid = parseTable(table).map((row) => row.map((c) => c.text.replace(/[\u00a0]/g, ' ').trim()));
    // 1) 横向表头 + 数据行
    for (let r = 0; r < grid.length; r += 1) {
      const row = grid[r];
      const nameCol = row.findIndex((cell) => /^(?:学生)?姓名$/.test(cleanLabel(cell)));
      const majorCol = row.findIndex((cell) => /^专业(?:名称)?$/.test(cleanLabel(cell)));
      const idCol = row.findIndex((cell) => /^(?:学号|学生编号)$/.test(cleanLabel(cell)));
      if (nameCol < 0 && majorCol < 0) continue;
      const candidateRows = grid.slice(r + 1).filter((dr) => dr.some(Boolean) && dr.length >= 2);
      if (candidateRows.length === 0) continue;
      let dataRow: string[] | undefined;
      if (idCol >= 0 && targetId) {
        dataRow = candidateRows.find((dr) => dr[idCol]?.replace(/\s+/g, '') === targetId);
        if (!dataRow && candidateRows.length > 1) {
          ambiguous = true;
          continue;
        }
        if (!dataRow && candidateRows[0][idCol] && candidateRows[0][idCol].replace(/\s+/g, '') !== targetId) {
          ambiguous = true;
          continue;
        }
      } else if (idCol >= 0 && candidateRows.length > 1) {
        // 多学生表格且未传学号时，拒绝盲取第 1 行并标记为歧义
        ambiguous = true;
        continue;
      } else {
        dataRow = candidateRows[0];
      }
      if (!dataRow) continue;
      if (!foundName && nameCol >= 0 && nameCol < dataRow.length) {
        foundName = cleanPersonName(dataRow[nameCol]);
      }
      if (!foundMajor && majorCol >= 0 && majorCol < dataRow.length) {
        foundMajor = resolveMajorName(dataRow[majorCol]);
      }
      if (foundName && foundMajor) return { name: foundName, major: foundMajor };
    }
    // 2) 成对 key-value 行
    for (const row of grid) {
      for (let c = 0; c + 1 < row.length; c += 1) {
        const label = cleanLabel(row[c]);
        const value = row[c + 1];
        if (!foundName && /^(?:学生)?姓名$/.test(label)) {
          foundName = cleanPersonName(value);
        }
        if (!foundMajor && /^专业(?:名称)?$/.test(label)) {
          foundMajor = resolveMajorName(value);
        }
      }
    }
    if (foundName && foundMajor) return { name: foundName, major: foundMajor };
  }
  return { name: foundName, major: foundMajor, ...(ambiguous ? { ambiguous: true } : {}) };
}

export function detectPersonName(html: string, expectedStudentId?: string): string | undefined {
  if (!html) return undefined;
  const fromTable = extractIdentityFromTables(html, expectedStudentId);
  if (fromTable.name) return fromTable.name;
  if (fromTable.ambiguous) return undefined;
  const normalized = html.replace(/&nbsp;/gi, ' ');
  const patterns = [
    // <td>姓名</td><td>张三</td> / 姓名：<span>张三</span>（禁止跨 </tr> 误抓下一行首列）
    /(?:学生)?姓名\s*[:：]?\s*(?:<(?!\/?tr\b|\/?thead\b|\/?tbody\b)[^>]*>\s*){0,6}([\u4e00-\u9fa5]{2,4})/i,
    // <input name="xm" value="张三">
    /<input[^>]*name=["'](?:xm|name|studentname)["'][^>]*value=["']([\u4e00-\u9fa5]{2,4})["']/i,
    // 四川农业大学课程表(张三) —— 严格限 2-4 位汉字，避免误把教室号 (4-A103) 当姓名
    /课(?:程)?表\s*[（(]\s*([\u4e00-\u9fa5]{2,4})\s*[)）]/,
    // 欢迎您，张三
    /欢迎(?:您)?[，,、:：\s]*([\u4e00-\u9fa5]{2,4})/,
    // 张三，同学 / 张三同学（避开「各位同学」「新同学」等泛称）
    /(?:^|[\s>：:，,])([\u4e00-\u9fa5]{2,3})[，,、]?\s*同学/,
    // class="user-name">张三
    /class="[^"]*(?:user|name|yhmc|xsxm)[^"]*"[^>]*>\s*([\u4e00-\u9fa5]{2,4})\s*</i,
    // id="yhmc">张三
    /id="[^"]*(?:user|name|yhmc|xsxm)[^"]*"[^>]*>\s*([\u4e00-\u9fa5]{2,4})\s*</i,
  ];
  for (const re of patterns) {
    const m = normalized.match(re);
    const name = cleanPersonName(m?.[1]);
    if (name) return name;
  }
  return undefined;
}

/**
 * 从教务页面里认专业。
 *
 * 优先级：明确的「专业：xxx」字段 → 「学院：xxx学院」→ 课表抬头里的班级编号（动医202508）。
 * 认出来会再用 resolveMajorName 归一成全名（动医 → 动物医学），拿不到就返回 undefined。
 */
export function detectMajor(html: string, expectedStudentId?: string): string | undefined {
  if (!html) return undefined;
  const fromTable = extractIdentityFromTables(html, expectedStudentId);
  if (fromTable.major) return fromTable.major;
  if (fromTable.ambiguous) return undefined;
  const raw: string[] = [];
  const patterns = [
    /专\s*业(?:名称)?[\s:：]*<[^>]*>\s*([\u4e00-\u9fa5（）()A-Za-z]{2,20})/,
    /专\s*业(?:名称)?[\s:：]*([\u4e00-\u9fa5（）()A-Za-z]{2,20})/,
    /学\s*院[\s:：]*<[^>]*>\s*([\u4e00-\u9fa5]{2,15}学院)/,
    /学\s*院[\s:：]*([\u4e00-\u9fa5]{2,15}学院)/,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) raw.push(m[1]);
  }
  // 班级抬头：动医202508 / 农学202503 之类
  const klass = html.match(/([\u4e00-\u9fa5]{2,6})(20[1-3]\d)(\d{1,2})\s*(?:班)?/);
  if (klass?.[1]) raw.push(`${klass[1]}${klass[2]}`);

  for (const item of raw) {
    const name = resolveMajorName(item);
    if (name) return name;
  }
  return undefined;
}
