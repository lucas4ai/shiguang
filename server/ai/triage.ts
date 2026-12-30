/**
 * Multi-modal triage runner: turns one raw capture into structured objects
 * through whichever chat engine the registry resolved.
 */
import { normalizeEventTimes, normalizeSpokenClockFields } from './time-normalize';
import {
  formatConvertCommandAnswer,
  parseConvertIntent,
} from '../../packages/core/src/object-lifecycle';
import { sanitizeAnswer } from '../../packages/core/src/answer-citations';
import { selectAITags } from '../../packages/core/src/ai-tagger';
import type { AnswerPayload } from '../../packages/core/src/types';
import {
  applyRecurrenceRuleToPayload,
} from '../../packages/core/src/recurrence';
import { reclassifyLongTermRecurringItem } from '../../packages/core/src/long-term-recurrence';
import {
  holidaySegments,
  HOLIDAY_DATA_MAX_YEAR,
  HOLIDAY_DATA_MIN_YEAR,
} from '../../packages/core/src/holiday-calendar';
import {
  lunarDayLabel,
  lunarMonthLabel,
  solarToLunar,
} from '../../packages/core/src/lunar-calendar';
import { lunarFestivalsOn } from '../../packages/core/src/calendar-tools';
import { resolveChatProvider, resolveVisionProvider, type ChatSettingsInput, type ResolvedChatProvider } from './registry';
import { TRIAGE_RESPONSE_SCHEMA, TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';
import {
  extractUserUtterance,
  resolveAttendees,
  type AttendeeContactCandidate,
  type AttendeeResolution,
} from './attendee-resolution';
import type { ChatContentPart, ChatProvider, ChatProviderId } from './types';

export interface TriageAttachmentInput {
  blob_id?: string;
  mime_type?: string;
  filename?: string;
  data_url?: string;
  /** ADR-016：本机解析出的文档正文（≤100,000 字符，形状清洗后注入 prompt）。 */
  extracted_text?: string;
}

export const TRIAGE_MAX_EXTRACTED_CHARS = 100_000;

/** 服务端形状清洗：字符串、trim、≤100,000 字符；非法 / 空值一律丢弃。 */
export function sanitizeExtractedText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > TRIAGE_MAX_EXTRACTED_CHARS
    ? trimmed.slice(0, TRIAGE_MAX_EXTRACTED_CHARS)
    : trimmed;
}

/** 按附件文件名分组注入【文档正文】块，明确「禁止联网，基于正文作答」。 */
export function buildDocumentContext(attachments: TriageAttachmentInput[]): string {
  const groups: string[] = [];
  for (const attachment of attachments) {
    const text = sanitizeExtractedText(attachment.extracted_text);
    if (!text) continue;
    const name = (attachment.filename ?? '').trim().replace(/[\r\n]/g, ' ') || '本地文档';
    groups.push(`--- 附件：${name.slice(0, 120)} ---\n${text}`);
  }
  if (groups.length === 0) return '';
  return [
    '【文档正文】',
    '以下是用户上传的本地文件内容（按附件文件名分组）。这是用户上传的本地文件内容，禁止联网，基于正文作答：',
    groups.join('\n\n'),
  ].join('\n');
}

/** 入参附件形状清洗（服务端只保留合法字段与 ≤100,000 字符的 extracted_text）。 */
export function sanitizeTriageAttachments(raw: unknown): TriageAttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  const out: TriageAttachmentInput[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const att: TriageAttachmentInput = {};
    for (const key of ['blob_id', 'mime_type', 'filename', 'data_url'] as const) {
      const value = rec[key];
      if (typeof value === 'string' && value.trim()) {
        att[key] = key === 'data_url' ? value : value.trim().slice(0, 512);
      }
    }
    const extracted = sanitizeExtractedText(rec.extracted_text);
    if (extracted) att.extracted_text = extracted;
    out.push(att);
  }
  return out;
}

export interface TriageRunInput {
  text?: string;
  modality?: string;
  attachments?: TriageAttachmentInput[];
  settings?: ChatSettingsInput;
  /** Client timezone offset in minutes east of UTC (i.e. -new Date().getTimezoneOffset()). */
  tz_offset_minutes?: number;
  /** Client IANA timezone name (e.g. "Asia/Shanghai"). */
  time_zone?: string;
  /** 用户已有标签（受控词表：AI 只允许从这些标签或基线词表里打标签）。 */
  known_tags?: string[];
  /**
   * 联系人候选（client 上报的 live 联系人白名单；服务端做日程参与者实体链接）。
   * 已由端点入口 `sanitizeAttendeeContacts` 清洗。
   */
  contacts?: AttendeeContactCandidate[];
  /** 联系库「我」不在 contacts 时的回退 id（默认参与者）。 */
  self_contact_id?: string | null;
}

export interface TriageItem {
  spec_urn: string;
  tags: string[];
  payload: Record<string, unknown>;
  /**
   * ADR-006 §2.1.1: when present the item UPDATES this existing object
   * instead of creating a new one. Only ever a whitelisted candidate id — the
   * server keeps the shape, the client does the existence check.
   */
  object_id?: string;
  /** Optional per-item temp name so later items can reference a new object. */
  temp_id?: string;
  confidence_note?: string;
  /**
   * 日程（event）参与者解析结果（AI 功能层实体链接）：唯一命中可直接写 attendee 关系，
   * 多候选必须让用户选择，无命中提供一键「新建联系人并加入」，默认含「我」。
   */
  attendees?: AttendeeResolution;
}

export interface TriageRunResult {
  provider_id: string;
  provider_label: string;
  model_name: string;
  latency_ms: number;
  items: TriageItem[];
  /**
   * Optional direct answer to an object-scoped question (ADR-004 §2 + ADR-011):
   * `{ text }` or `{ text, citations }`. Absent when the model returned no
   * usable answer; citations are shape-cleaned only (whitelist is client-side).
   */
  answer?: AnswerPayload;
  source: ResolvedChatProvider['source'];
  supports_vision: boolean;
  /**
   * Attachments this run could not read (ADR-019). Images are listed here when
   * no vision engine is configured, when the upstream rejects image content, or
   * when the vision call fails — the request still answers 200.
   */
  unreadable: string[];
  /**
   * Set when the optional vision engine (ADR-019) was engaged. `degraded` means
   * it failed and the run fell back to the main chat engine: images then show
   * up in `unreadable` instead of failing the request.
   */
  vision?: TriageVisionInfo;
}

/** ADR-019: which engine served the images, and whether it had to be bypassed. */
export interface TriageVisionInfo {
  /** Vision engine was selected for this run. */
  used: boolean;
  /** Vision call failed / was rejected → main chat handled the text only. */
  degraded: boolean;
  /** Why it degraded (already user-facing Chinese copy). */
  reason?: string;
  provider_label?: string;
  model_name?: string;
}

/**
 * Text-only upstreams answer image content with 400. These fragments are the
 * documented LiteLLM / OpenAI-compatible wordings seen from real gateways
 * (e.g. `messages.content.type only support the value in ['text']`).
 */
const VISION_REJECTION_RE = /only support|content\.type|image_url|input_image|Unsupported|不支持.*(图片|图像|视觉)|无法处理.*(图片|图像)/i;

/** True when an upstream error looks like "this model cannot read images" (ADR-019). */
export function isVisionRejection(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : typeof (err as { message?: unknown })?.message === 'string'
          ? ((err as { message: string }).message)
          : '';
  if (!message) return false;
  const status = (err as { status?: unknown })?.status;
  // 400/422 are the shape-rejection statuses; 200-with-garbage is not.
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return VISION_REJECTION_RE.test(message) || status === 422;
  }
  return VISION_REJECTION_RE.test(message);
}

/** ADR-019：图片不可读的统一兜底文案（客户端 tile 复用同一句）。 */
export const UNREADABLE_IMAGE_NOTE = '图片不可读（当前模型不支持图片输入）';

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function describeAttachments(attachments: TriageAttachmentInput[]): string {
  return attachments
    .map((att) => `${att.filename || '附件'}（${att.mime_type || '未知类型'}）`)
    .join('、');
}

/** Image attachments that carry an inline `data_url` we can actually forward. */
export function imageAttachments(attachments: TriageAttachmentInput[]): TriageAttachmentInput[] {
  return attachments.filter(
    (att) => Boolean(att.data_url) && (att.mime_type ?? '').startsWith('image/')
  );
}

function attachmentName(att: TriageAttachmentInput): string {
  return (att.filename ?? '').trim() || '图片附件';
}

/**
 * Builds the image parts for one upstream call. Unparseable `data_url` values
 * are reported as unreadable instead of being silently dropped.
 */
function buildImageParts(
  attachments: TriageAttachmentInput[],
  unreadable: string[]
): ChatContentPart[] {
  const images: ChatContentPart[] = [];
  for (const attachment of imageAttachments(attachments)) {
    const parsed = parseDataUrl(attachment.data_url ?? '');
    if (!parsed) {
      unreadable.push(`${UNREADABLE_IMAGE_NOTE}：${attachmentName(attachment)}（data_url 无法解析）`);
      continue;
    }
    images.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.data });
  }
  return images;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const TODO_STATUSES = new Set(['open', 'in_progress', 'done', 'cancelled']);
const TODO_PRIORITIES = new Set(['low', 'medium', 'high', 'normal', 'urgent']);
const TODO_TIME_KEYS = [
  'started_at',
  'due_at',
  'reminder_at',
  'completed_at',
  'cancelled_at',
] as const;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const HAS_TZ_SUFFIX_RE = /(Z|[+-]\d{2}:?\d{2})$/;

function sanitizeTimeZone(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return null;
  }
}

function getZoneOffsetMinutes(date: Date, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(date);
    const lookup = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const hour = lookup.hour === 24 ? 0 : lookup.hour;
    const asUtcMs = Date.UTC(
      lookup.year,
      lookup.month - 1,
      lookup.day,
      hour,
      lookup.minute,
      lookup.second
    );
    return Math.round((asUtcMs - date.getTime()) / 60_000);
  } catch {
    return null;
  }
}

export function resolveTzOffsetMinutes(
  now: Date,
  tzOffsetMinutes?: number,
  timeZone?: string
): number {
  if (
    typeof tzOffsetMinutes === 'number' &&
    Number.isFinite(tzOffsetMinutes) &&
    tzOffsetMinutes >= -840 &&
    tzOffsetMinutes <= 840
  ) {
    return Math.round(tzOffsetMinutes);
  }
  const safeZone = sanitizeTimeZone(timeZone);
  if (safeZone) {
    const derived = getZoneOffsetMinutes(now, safeZone);
    if (derived !== null) return derived;
  }
  return -now.getTimezoneOffset();
}

export function formatOffsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

export function formatLocalIso(now: Date, offsetMinutes: number): string {
  const shifted = new Date(now.getTime() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate()
  )}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(
    shifted.getUTCSeconds()
  )}${formatOffsetSuffix(offsetMinutes)}`;
}

/** Injects the user's local wall-clock time + timezone so relative dates never shift to server UTC. */
export function buildNowContext(
  now: Date = new Date(),
  tz?: { tz_offset_minutes?: number; time_zone?: string }
): string {
  const offsetMinutes = resolveTzOffsetMinutes(now, tz?.tz_offset_minutes, tz?.time_zone);
  const shifted = new Date(now.getTime() + offsetMinutes * 60_000);
  const localIso = formatLocalIso(now, offsetMinutes);
  const offsetLabel = `UTC${formatOffsetSuffix(offsetMinutes)}`;
  const weekday = WEEKDAYS[shifted.getUTCDay()];
  const safeZone = sanitizeTimeZone(tz?.time_zone);
  return safeZone
    ? `当前时间：${localIso}（用户时区：${safeZone}，${offsetLabel}，星期${weekday}）`
    : `当前时间：${localIso}（本地时区偏移：${offsetLabel}，星期${weekday}）`;
}

/**
 * 紧凑的年度法定节假日摘要（ADR-023）：只给未来放假段与调休补班日，
 * 让模型能理解「假期前 N 天」指的是什么；**日期本身仍由纯函数算**
 * （`recurrence.ts` 会覆盖模型写的 reminder_at）。
 */
export function buildHolidayContext(today: string, maxSegments = 12): string {
  const lunarLine = buildLunarTodayLine(today);
  const year = Number(today.slice(0, 4));
  if (!Number.isFinite(year) || year < HOLIDAY_DATA_MIN_YEAR || year > HOLIDAY_DATA_MAX_YEAR) {
    return `法定节假日：内置数据只覆盖 ${HOLIDAY_DATA_MIN_YEAR}–${HOLIDAY_DATA_MAX_YEAR} 年，该年份放假安排未收录（不要让模型猜）。`;
  }
  const segments = holidaySegments(year, Math.min(HOLIDAY_DATA_MAX_YEAR, year + 1))
    .filter((seg) => seg.end >= today)
    .slice(0, maxSegments);
  const list = segments.map((seg) => `${seg.start}~${seg.end} ${seg.name}`).join('；');
  const holidayLine = segments.length
    ? `法定节假日（内置数据 ${HOLIDAY_DATA_MIN_YEAR}–${HOLIDAY_DATA_MAX_YEAR} 年，未来放假段）：${list}`
    : '';
  return [holidayLine, lunarLine].filter(Boolean).join('\n');
}

/** 今天（或指定公历日）的农历一行摘要（triage 回答「今天农历几号」用；不用调工具）。 */
function buildLunarTodayLine(today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!m) return '';
  const lunar = solarToLunar(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!lunar) return '';
  const festivals = lunarFestivalsOn(lunar.lunarMonth, lunar.lunarDay, lunar.lunarYear);
  return `今天农历：${lunar.lunarYear} 年${lunarMonthLabel(lunar.lunarMonth, lunar.isLeap)}${lunarDayLabel(
    lunar.lunarDay
  )}${festivals.length ? `（${festivals.join('、')}）` : ''}（农历数据 1900–2100 年，闰月显示为「闰X月」）`;
}

function isValidIso(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) return false;
  return !Number.isNaN(Date.parse(trimmed));
}

function cleanTodoTitle(value: unknown): string {
  if (typeof value !== 'string') return '待办';
  const title = value.trim().replace(/[。！!？?]+$/u, '').trim();
  if (!title) return '待办';
  return title.length > 40 ? `${title.slice(0, 24)}…` : title;
}

/**
 * Normalizes a todo payload to todo.v1.1.0 invariants: legal status/priority,
 * parseable ISO timestamps (defaulting naive strings to the client offset),
 * a short action title, and required lifecycle stamps.
 */
export function sanitizeTodoPayload(
  payload: Record<string, unknown>,
  nowLocalIso: string,
  offsetSuffix = '+00:00',
  options?: { partial?: boolean }
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...payload };
  const partial = options?.partial === true;
  if (partial) {
    // Object-scope partial update: the model only returns the changed fields.
    // Never inject defaults (title 待办 / status open / started_at now) that
    // would overwrite the real values of the locked object.
    if ('title' in next) {
      if (typeof next.title === 'string' && next.title.trim()) next.title = cleanTodoTitle(next.title);
      else delete next.title;
    }
    if ('status' in next && !(typeof next.status === 'string' && TODO_STATUSES.has(next.status))) {
      delete next.status;
    }
    if (
      'priority' in next &&
      !(typeof next.priority === 'string' && TODO_PRIORITIES.has(next.priority))
    ) {
      delete next.priority;
    }
    for (const key of TODO_TIME_KEYS) {
      if (!(key in next)) continue;
      const raw = next[key];
      if (raw === undefined || raw === null) {
        delete next[key];
        continue;
      }
      if (isValidIso(raw)) {
        const trimmed = raw.trim();
        next[key] = HAS_TZ_SUFFIX_RE.test(trimmed) ? trimmed : `${trimmed}${offsetSuffix}`;
      } else {
        delete next[key];
      }
    }
    if (next.status === 'done' && typeof next.completed_at !== 'string') {
      next.completed_at = nowLocalIso;
    }
    if (next.status === 'cancelled' && typeof next.cancelled_at !== 'string') {
      next.cancelled_at = nowLocalIso;
    }
    return next;
  }
  next.title = cleanTodoTitle(next.title);
  next.status =
    typeof next.status === 'string' && TODO_STATUSES.has(next.status) ? next.status : 'open';
  next.priority =
    typeof next.priority === 'string' && TODO_PRIORITIES.has(next.priority)
      ? next.priority === 'urgent'
        ? 'high'
        : next.priority === 'normal'
          ? 'medium'
          : next.priority
      : 'medium';
  // 新建对象按 schema 全字段输出（ADR-004 §2.2）：可空时间字段的显式 null 原样保留，
  // 不再删字段，避免详情页出现大片缺字段；仅非法值才删除。
  for (const key of TODO_TIME_KEYS) {
    const raw = next[key];
    if (raw === undefined) continue;
    if (raw === null) {
      if (key === 'started_at') next[key] = nowLocalIso;
      continue;
    }
    if (isValidIso(raw)) {
      const trimmed = raw.trim();
      next[key] = HAS_TZ_SUFFIX_RE.test(trimmed) ? trimmed : `${trimmed}${offsetSuffix}`;
    } else {
      delete next[key];
    }
  }
  if (typeof next.started_at !== 'string') next.started_at = nowLocalIso;
  if (next.status === 'done' && typeof next.completed_at !== 'string') next.completed_at = nowLocalIso;
  if (next.status === 'cancelled' && typeof next.cancelled_at !== 'string') {
    next.cancelled_at = nowLocalIso;
  }
  return next;
}

/**
 * answer 形状清洗（ADR-011）：接受字符串或 `{ text, citations? }`。
 * 保留旧名字以便已有调用方 / 测试继续可用。
 */
export function parseTriageAnswer(raw: unknown): AnswerPayload | undefined {
  return sanitizeAnswer(raw);
}

function sanitizeRefField(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  return trimmed;
}

/** `+08:00` / `-05:30` → minutes east of UTC (the client offset suffix). */
function offsetMinutesFromSuffix(suffix: string): number | undefined {
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec((suffix ?? '').trim());
  if (!match) return undefined;
  const sign = match[1] === '-' ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
}

/**
 * Shape-only item sanitizer (ADR-006 §2.1.1): keeps the optional `object_id` /
 * `temp_id` references (non-empty string, ≤ 64 chars) alongside the existing
 * fields. Unknown / malformed references are dropped, never passed through.
 */
export function sanitizeItems(
  raw: unknown,
  nowLocalIso: string,
  offsetSuffix: string,
  partialTodo = false,
  rawText = '',
  knownTags: readonly string[] = []
): TriageItem[] {
  if (!Array.isArray(raw)) return [];
  const tzOffsetMinutes = offsetMinutesFromSuffix(offsetSuffix);
  const localNow = new Date(nowLocalIso);
  const normalizeNow = Number.isNaN(localNow.getTime()) ? undefined : localNow;
  const items: TriageItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const specUrn = typeof record.spec_urn === 'string' ? record.spec_urn.trim() : '';
    if (!specUrn) continue;
    const payload =
      record.payload && typeof record.payload === 'object' && !Array.isArray(record.payload)
        ? (record.payload as Record<string, unknown>)
        : {};
    // R13 标签严格化：宁缺毋滥（受控词表 + 置信度阈值 + 上限 + 近义去重）。
    const tags = selectAITags(record.tags, { knownTags }).tags;
    const note = typeof record.confidence_note === 'string' ? record.confidence_note.trim() : '';
    const objectId = sanitizeRefField(record.object_id);
    const tempId = sanitizeRefField(record.temp_id);
    // D-3：口语钟点归一 — 模型在部分更新里常保留原日期却写错钟点
    // （A-event-2 实测「改到下午4点」落 10:00）。event 归一 start_at/end_at，
    // todo 归一 due_at/reminder_at/started_at（明确钟点压过时段表，日期不动）。
    const spokenKeys =
      specUrn === 'urn:shiguang:object:event:1'
        ? ['start_at', 'end_at']
        : specUrn === 'urn:shiguang:object:todo:1'
          ? ['started_at', 'due_at', 'reminder_at']
          : null;
    const clockNormalized = spokenKeys
      ? normalizeSpokenClockFields(payload, rawText, spokenKeys)
      : payload;
    const normalizedPayload =
      specUrn === 'urn:shiguang:object:event:1'
        ? normalizeEventTimes(
            clockNormalized,
            rawText,
            /提醒/.test(rawText),
            normalizeNow,
            tzOffsetMinutes
          )
        : clockNormalized;
    // ADR-023：结构化循环规则 —— 清洗规则 + 确定性算下一次 reminder_at
    // （模型只负责语义分类；节假日/农历日期由 @shiguang/core 纯函数算，不信任 LLM）。
    const nowDate = normalizeNow ?? new Date();
    const tzMinutes = tzOffsetMinutes ?? -nowDate.getTimezoneOffset();
    const isTodoUrn = specUrn === 'urn:shiguang:object:todo:1';
    const isEventUrn = specUrn === 'urn:shiguang:object:event:1';
    const recurrenceApplied =
      isTodoUrn || isEventUrn
        ? applyRecurrenceRuleToPayload(normalizedPayload, nowDate, tzMinutes, {
            // 日程：长期循环条目的 start_at 也钉到下一次触发（模型猜的日期一律被覆盖）
            setStartAt: isEventUrn,
          })
        : normalizedPayload;
    const todoCleaned = isTodoUrn
      ? sanitizeTodoPayload(recurrenceApplied, nowLocalIso, offsetSuffix, { partial: partialTodo })
      : recurrenceApplied;
    // Owner 澄清（ADR-023 §1.6）：长期循环提醒（生日/纪念日/节假日循环/长期定期）应落
    // 日程 event 而不是待办 todo —— 模型给了 todo + 长期循环规则时确定性改判为 event。
    // 只在「新建」时改判：object 作用域的部分更新（objectId 存在）不改对象类型。
    const reclassified =
      isTodoUrn && !objectId
        ? reclassifyLongTermRecurringItem(specUrn, todoCleaned, nowDate, tzMinutes)
        : { specUrn, payload: todoCleaned, converted: false as const };
    items.push({
      spec_urn: reclassified.specUrn,
      tags,
      payload: reclassified.payload,
      ...(objectId ? { object_id: objectId } : {}),
      ...(tempId ? { temp_id: tempId } : {}),
      ...(note ? { confidence_note: note } : {}),
    });
  }
  return items;
}

export async function runAITriage(input: TriageRunInput): Promise<TriageRunResult> {
  const cleanText = typeof input.text === 'string' ? input.text.trim() : '';
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  if (!cleanText && attachments.length === 0) {
    throw new Error('输入内容与附件不能同时为空。');
  }

  const { provider, source } = resolveChatProvider(input.settings);

  /**
   * ADR-019 双通道：主 chat 引擎只处理文本；图片优先交给可选的视觉引擎
   * （`AI_VISION_*`）。视觉未配置 / 调用失败 / 上游拒绝 image content 时
   * **绝不把 400 抛给客户端**，而是把附件记入 `unreadable` 后照常走文本
   * triage，返回 200 并在 `vision` 里说明降级原因。
   */
  const visionResolved = resolveVisionProvider();
  const imagesPresent = attachments.some((a) => (a.mime_type ?? '').startsWith('image/'));
  const unreadable: string[] = [];
  let visionInfo: TriageVisionInfo | undefined;
  let visionEngine: ChatProvider | null = null;
  let visionImages: ChatContentPart[] = [];
  /** 主 chat 引擎自称支持视觉时，图片随主通道发送（Gemini / 视觉网关）。 */
  let chatImages: ChatContentPart[] = [];

  if (imagesPresent) {
    if (visionResolved) {
      visionEngine = visionResolved.provider;
      visionImages = buildImageParts(attachments, unreadable);
      if (visionImages.length === 0) {
        // data_url 全部不可解析：没有图片可送，按纯文本降级。
        visionEngine = null;
        unreadable.push(`${UNREADABLE_IMAGE_NOTE}（附件缺少可用的 data_url）`);
        visionInfo = { used: false, degraded: true, reason: '图片附件缺少可用的 data_url' };
      } else {
        visionInfo = {
          used: true,
          degraded: false,
          provider_label: visionEngine.label,
          model_name: visionEngine.model,
        };
      }
    } else if (provider.supports_vision) {
      // 没有独立视觉引擎，但主 chat 引擎声称能读图（Gemini / 视觉网关）：
      // 照旧随主通道发送；上游若拒收 image content，下面按方案 C 降级重试。
      chatImages = buildImageParts(attachments, unreadable);
    } else {
      // 主引擎明确不支持视觉且没有视觉通道：直接降级（不是错误）。
      unreadable.push(`${UNREADABLE_IMAGE_NOTE}：${describeAttachments(imageAttachments(attachments))}`);
      visionInfo = { used: false, degraded: true, reason: '视觉引擎未配置（AI_VISION_* 为空）' };
    }
  }

  const now = new Date();
  const offsetMinutes = resolveTzOffsetMinutes(now, input.tz_offset_minutes, input.time_zone);
  const offsetSuffix = formatOffsetSuffix(offsetMinutes);
  const nowLocalIso = formatLocalIso(now, offsetMinutes);

  const buildPrompt = (imageCount: number): ChatContentPart => {
    const lines = [
      buildNowContext(now, {
        tz_offset_minutes: input.tz_offset_minutes,
        time_zone: input.time_zone,
      }),
      buildHolidayContext(nowLocalIso.slice(0, 10)),
      `输入模态：${input.modality || 'text'}`,
      cleanText ? `原始文本：\n${cleanText}` : '（无纯文本，请依据附件内容解析）',
    ];
    if (attachments.length > 0) {
      lines.push(`附件清单：${describeAttachments(attachments)}`);
    }
    const documentContext = buildDocumentContext(attachments);
    if (documentContext) {
      lines.push(documentContext);
    }
    if (imageCount > 0) {
      lines.push('已附带图片原图，请识别图片中的文字并描述画面。');
    }
    if (unreadable.length > 0) {
      lines.push(
        `无法读取的附件：${unreadable.join('、')}（不要杜撰其中内容；如需回答请说明「图片不可读」）。`
      );
    }
    const knownTags = (input.known_tags ?? []).filter((t) => typeof t === 'string' && t.trim()).slice(0, 80);
    lines.push(
      knownTags.length > 0
        ? `【已有标签】${knownTags.join('、')}。打标签时优先复用这些已有标签。`
        : '【已有标签】（暂无，请只从基础主题词里选标签）'
    );
    lines.push(
      `请依据上述当前时间，直接使用当前时区偏移 ${offsetSuffix} 输出 ISO 8601（例如今天 20:00 写作 T20:00:00${offsetSuffix}，不要换算到其他时区），主动填好标题、started_at、due_at、reminder_at、status 与 priority。`
    );
    return { type: 'text', text: lines.join('\n\n') };
  };

  const complete = (target: ChatProvider, content: ChatContentPart[]) =>
    target.complete({
      messages: [{ role: 'user', content }],
      system_instruction: TRIAGE_SYSTEM_INSTRUCTION,
      response_format: 'json_object',
      response_schema: TRIAGE_RESPONSE_SCHEMA,
      temperature: 0.2,
    });

  /** 图片不可读的统一记录（视觉未配置 / 未接通 / 被拒 都走这一条）。 */
  const markImagesUnreadable = () => {
    const note = `${UNREADABLE_IMAGE_NOTE}：${describeAttachments(imageAttachments(attachments))}`;
    if (!unreadable.includes(note)) unreadable.push(note);
  };

  let used = provider;
  let result: Awaited<ReturnType<typeof complete>>;
  if (visionEngine) {
    try {
      result = await complete(visionEngine, [buildPrompt(visionImages.length), ...visionImages]);
      used = visionEngine;
    } catch (err) {
      // 视觉失败（含上游只收 text 的 400）→ 回退主 chat 文本 triage。
      markImagesUnreadable();
      visionInfo = {
        used: false,
        degraded: true,
        reason: isVisionRejection(err)
          ? '视觉上游拒绝图片输入'
          : `视觉通道调用失败：${err instanceof Error ? err.message : String(err)}`,
        ...(visionEngine.label ? { provider_label: visionEngine.label } : {}),
        ...(visionEngine.model ? { model_name: visionEngine.model } : {}),
      };
      result = await complete(provider, [buildPrompt(0)]);
      used = provider;
    }
  } else if (chatImages.length > 0) {
    // 主 chat 引擎自称支持视觉（AI_CHAT_VISION 默认 true）：先按原样送一次，
    // 上游若返回「只收 text」的 400，就按方案 C 降级重试一次纯文本。
    try {
      result = await complete(provider, [buildPrompt(chatImages.length), ...chatImages]);
    } catch (err) {
      if (!isVisionRejection(err)) throw err;
      markImagesUnreadable();
      visionInfo = { used: false, degraded: true, reason: '主 chat 引擎上游拒绝图片输入' };
      result = await complete(provider, [buildPrompt(0)]);
      used = provider;
    }
  } else {
    result = await complete(provider, [buildPrompt(0)]);
  }

  return finalizeTriage(
    result,
    used,
    source,
    nowLocalIso,
    offsetSuffix,
    cleanText,
    unreadable,
    visionInfo,
    input.known_tags ?? [],
    input.contacts ?? [],
    input.self_contact_id ?? null
  );
}

/**
 * D-1 服务端兑底（缺陷清单 §3 D-1，发布条件）的纯决策函数。
 *
 * 用户在对象详情页说「把这条X转成Y」时这是确定性生命周期命令 —— 模型必须
 * 只回规范句式（items 为空），任何 items 都是对确定性命令的绕过（实测 9 例：
 * 直接偷建目标对象）。这里用与客户端 `parseConvertCommand` 同语义的核心纯
 * 函数检测意图：命中即丢弃 items、只保留 answer（没有 answer 或不像规范
 * 句式时替模型生成一句），确定性写入留给用户重发句式后的客户端
 * `handleObjectLifecycleCommand`。用户原文只取【】上下文块之前的部分，避免
 * 注入的提示上下文误命中。
 *
 * 纯函数（解析器 / answer / items 清洗都由调用方注入），可独立单测。
 *
 * @returns 命中转类型意图时返回 `{ items: [], answer }` 形状的结果片段；
 *          非转类型输入返回 null（调用方照常走 items 清洗）。
 */
export function applyConvertIntentGuard(
  parsed: { items?: unknown; answer?: unknown },
  parseAnswer: (raw: unknown) => AnswerPayload | undefined,
  sanitizeItemsFn: (raw: unknown) => unknown[],
  cleanText: string
): { items: []; answer?: AnswerPayload } | null {
  const userWords = cleanText.split(/\n\s*\n\s*【/)[0] ?? cleanText;
  const convertIntent = parseConvertIntent(userWords);
  if (!convertIntent) return null;
  // 规范句式锚定当前对象标题（客户端 buildObjectContextBlock 注入的
  // `title: ...` 行），不明确时回退「这条」。
  const titleMatch = /\ntitle:\s*(.+)/.exec(cleanText);
  const currentTitle = titleMatch ? titleMatch[1].trim() : '';
  const canonical = formatConvertCommandAnswer(convertIntent, currentTitle);
  // 转类型意图下 items 一律不可信：确定性命令才允许写入。
  const droppedItems = sanitizeItemsFn(parsed.items);
  const answer = parseAnswer(parsed.answer);
  const finalAnswer =
    droppedItems.length > 0 || !answer || !/转成|转为/.test(answer.text)
      ? parseAnswer({ text: canonical })
      : answer;
  return { items: [], ...(finalAnswer ? { answer: finalAnswer } : {}) };
}

/**
 * 日程参与者实体解析挂载（纯函数）：只在存在 event item 时计算一次
 * `resolveAttendees`，把结果挂到每个 event item 的 `attendees` 上。
 * 用户原话 = 注入的【…】上下文块之前的部分；默认把「我」加进参与者。
 */
export function attachAttendeesToEventItems(
  items: TriageItem[],
  utterance: string,
  contacts: readonly AttendeeContactCandidate[],
  selfContactId: string | null = null
): TriageItem[] {
  const EVENT_URN = 'urn:shiguang:object:event:1';
  if (!items.some((item) => item.spec_urn === EVENT_URN)) return items;
  const resolution = resolveAttendees({ text: utterance, contacts, selfContactId });
  return items.map((item) => (item.spec_urn === EVENT_URN ? { ...item, attendees: resolution } : item));
}

/** 结果形状清洗（与视觉通道解耦，降级重试也走同一条出口）。 */
function finalizeTriage(
  result: {
    text: string;
    latency_ms: number;
    provider_id?: ChatProviderId;
    provider_label?: string;
    model?: string;
  },
  provider: ChatProvider,
  source: ResolvedChatProvider['source'],
  nowLocalIso: string,
  offsetSuffix: string,
  cleanText: string,
  unreadable: string[],
  vision?: TriageVisionInfo,
  knownTags: readonly string[] = [],
  contacts: readonly AttendeeContactCandidate[] = [],
  selfContactId: string | null = null
): TriageRunResult {
  const parsed = extractJsonObject(result.text);
  const guard = applyConvertIntentGuard(
    parsed,
    (raw) => parseTriageAnswer(raw),
    (raw) => sanitizeItems(raw, nowLocalIso, offsetSuffix, false, cleanText, knownTags),
    cleanText
  );
  if (guard) {
    return {
      provider_id: result.provider_id || provider.id,
      provider_label: result.provider_label || provider.label,
      model_name: result.model || provider.model,
      latency_ms: result.latency_ms,
      items: [],
      ...(guard.answer ? { answer: guard.answer } : {}),
      source,
      supports_vision: provider.supports_vision,
      unreadable,
      ...(vision ? { vision } : {}),
    };
  }
  const answer = parseTriageAnswer(parsed.answer);
  const items = sanitizeItems(
    parsed.items,
    nowLocalIso,
    offsetSuffix,
    // Object-scope input carries the 【当前对象完整信息】 block → todo items are
    // partial updates; skip default injection so they cannot reopen/downgrade.
    cleanText.includes('【当前对象完整信息】'),
    cleanText,
    knownTags
  );
  // 日程参与者实体解析（服务端 AI）：仅当本轮有 event item 时挂到每个 event item。
  const itemsWithAttendees = attachAttendeesToEventItems(
    items,
    extractUserUtterance(cleanText),
    contacts,
    selfContactId
  );
  // 只有图片、没有文本、模型又没给出 items/answer：给一条可读说明而不是报错。
  const onlyImages = !cleanText && itemsWithAttendees.length === 0 && !answer;
  const fallbackAnswer: AnswerPayload | undefined = onlyImages
    ? {
        text:
          unreadable.length > 0
            ? `${UNREADABLE_IMAGE_NOTE}。附件原件已保存，可在「历史」里稍后重新解析。`
            : '图片已保存，但这次没能解析出结构化内容（可在「历史」里重新解析）。',
      }
    : undefined;
  const finalAnswer = answer ?? fallbackAnswer;
  return {
    provider_id: result.provider_id || provider.id,
    provider_label: result.provider_label || provider.label,
    model_name: result.model || provider.model,
    latency_ms: result.latency_ms,
    items: itemsWithAttendees,
    ...(finalAnswer ? { answer: finalAnswer } : {}),
    source,
    supports_vision: provider.supports_vision,
    unreadable,
    ...(vision ? { vision } : {}),
  };
}
