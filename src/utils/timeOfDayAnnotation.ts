/**
 * 口语时段推断标注（P1-12）：把「本条输入发生口语时段归一」的事实带到结果条。
 *
 * 服务端 `normalizeEventTimes`（`server/ai/time-normalize.ts`）已把口语时段
 * （「晚上」→ 19:00）确定性地解析进 event `start_at`；结果正确但不可解释。
 * 这里在客户端复算同一张口语表（`@shiguang/core` 纯函数镜像）：
 * - 输入文本有口语时段/钟点命中，且 `resolveDefaultStart(text)` 与对象
 *   `start_at` / `due_at` 一致 → 这条时间是「按口语推断」出来的，标注它；
 * - 输入带明确钟点（「晚上8点」）时 `resolveDefaultStart` 同样命中但钟点是
 *   用户自己给的 → 不算推断，不标注；
 * - 无时间词 / 过去日锚点（昨天）/ 字段缺时间 → 不标注。
 *
 * 纯函数零 DOM，可直接单测（与 `server/ai/time-normalize` 的判定同构）。
 */
import {
  TIME_OF_DAY_TABLE,
  resolveDefaultStart,
} from './timeOfDay';

export interface TimeOfDayAnnotation {
  /** 口语时段词（去掉明确钟点后仍命中的那张表词）。 */
  word: string;
  /** 该时段的默认钟点（本地 hh:mm）。 */
  clock: string;
  /** 结果条行尾标注全文：「按口语时段推断（晚上 → 19:00）」。 */
  label: string;
}

function parseIsoLocal(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec((iso ?? '').trim());
  if (!m) return null;
  const date = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    0,
    0
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 输入文本去掉服务端拼的上下文块（与 extractUserText 同口径，客户端兜底）。 */
function userWordsOf(rawText: string): string {
  const cut = (rawText ?? '').search(/\n\s*\n\s*【/);
  return (cut >= 0 ? rawText.slice(0, cut) : rawText ?? '').trim();
}

/** 输入是否带明确钟点（「晚上8点」/「10:30」/「八点半」）；有则不算「推断」。 */
const EXPLICIT_CLOCK_RE = /(\d{1,2}\s*[:：]\s*\d{2})|(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*点/;
export function hasExplicitClock(text: string): boolean {
  return EXPLICIT_CLOCK_RE.test(text);
}

/**
 * 计算一条对象时间是否由口语时段推断而来。
 *
 * @param rawText 本条提交的原始输入（含 scope hint 时会先剥掉）
 * @param iso 对象 payload 里的时间字段（event `start_at` / todo `due_at`）
 * @param now 提交时刻（复算锚点「今天/明天」用；缺省用当前时间 —— 与
 *   服务端 `normalizeEventTimes` 的 `new Date()` 同口径。跨日复算（补看历史）
 *   时应传 raw 的 `captured_at`，否则「明天」会飘到新的一天 → 不标注（安全侧）。
 */
export function inferTimeOfDayAnnotation(
  rawText: string,
  iso: unknown,
  now: Date = new Date()
): TimeOfDayAnnotation | null {
  const cleanIso = typeof iso === 'string' ? iso.trim() : '';
  if (!cleanIso) return null;
  const text = userWordsOf(rawText);
  if (!text) return null;
  // 明确钟点 → 时间是用户给的，不是推断。
  if (hasExplicitClock(text)) return null;
  const resolved = resolveDefaultStart(text, now);
  if (!resolved) return null;
  const target = parseIsoLocal(cleanIso);
  if (!target) return null;
  // 与口语表解析结果不同（模型自己算的时间 / 跨日矛盾）→ 不是本条推断。
  const resolvedDate = parseIsoLocal(resolved);
  if (!resolvedDate || resolvedDate.getTime() !== target.getTime()) return null;
  // 找回命中的时段词（最长词优先，与 core 的 findPeriod 同序）。
  let bestWord = '';
  let bestHour = -1;
  let bestMinute = -1;
  for (const entry of TIME_OF_DAY_TABLE) {
    for (const word of entry.words) {
      if (!text.includes(word)) continue;
      if (word.length > bestWord.length) {
        bestWord = word;
        bestHour = entry.hour;
        bestMinute = entry.minute;
      }
    }
  }
  if (!bestWord) return null;
  const clock = `${String(bestHour).padStart(2, '0')}:${String(bestMinute).padStart(2, '0')}`;
  return { word: bestWord, clock, label: `按口语时段推断（${bestWord} → ${clock}）` };
}
