/**
 * 应用内环形缓冲诊断日志（自动脱敏）。
 *
 * 安全红线：
 *  - 绝不记录密码、Cookie 值、验证码文本、原始认证响应体；
 *  - 学号、手机号在默认日志与默认导出里自动替换为 `<redacted>`。
 */

export type DiagCategory = 'auth' | 'session' | 'academic' | 'storage' | 'network';
export type DiagLevel = 'debug' | 'info' | 'notice' | 'error';

export type DiagEntry = {
  id: number;
  at: number;
  level: DiagLevel;
  category: DiagCategory;
  message: string;
  /** 可选脱敏上下文，键名用于说明，值默认被脱敏 */
  sensitive?: Record<string, string>;
};

const MAX_ENTRIES = 600;
const MAX_MESSAGE_CHARS = 1000;
let seq = 1;
const buffer: DiagEntry[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

/** 兜底脱敏：替换消息文本里意外出现的手机号、长数字串、Cookie/密码片段 */
export function redactText(input: string): string {
  return input
    .replace(/\b1[3-9]\d{9}\b/g, '<redacted-phone>')
    .replace(/\b(20\d{2}\d{5,8})\b/g, '<redacted-id>')
    .replace(/(password|pwd|cookie|set-cookie|ticket|st|code)\s*[:=]\s*[^\s,;]+/gi, '$1=<redacted>');
}

export function diagLog(
  level: DiagLevel,
  category: DiagCategory,
  message: string,
  sensitive?: Record<string, string>,
): void {
  const preTrimmed = message.length > 2000 ? message.slice(0, 2000) : message;
  const redacted = redactText(preTrimmed);
  const safeMessage =
    redacted.length > MAX_MESSAGE_CHARS ? `${redacted.slice(0, MAX_MESSAGE_CHARS)}…[truncated]` : redacted;
  const entry: DiagEntry = {
    id: seq++,
    at: Date.now(),
    level,
    category,
    message: safeMessage,
    sensitive,
  };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) {
    buffer.splice(0, buffer.length - MAX_ENTRIES);
  }
  emit();
}

export function getDiagLogs(): readonly DiagEntry[] {
  return buffer;
}

export function clearDiagLogs(): void {
  buffer.length = 0;
  emit();
}

export function subscribeDiagLogs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 导出文本日志。默认 includeSensitive=false，所有学号/手机号显示为 <redacted>。 */
export function exportDiagLogs(includeSensitive = false): string {
  return buffer
    .map((entry) => {
      const time = new Date(entry.at).toISOString();
      let msg = entry.message;
      if (entry.sensitive) {
        for (const [k, v] of Object.entries(entry.sensitive)) {
          msg = msg.replaceAll(`{${k}}`, includeSensitive ? v : '<redacted>');
        }
      }
      return `[${time}] [${entry.level.toUpperCase()}] [${entry.category}] ${msg}`;
    })
    .join('\n');
}
