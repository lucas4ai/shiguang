/**
 * Multi-modal triage runner: turns one raw capture into structured objects
 * through whichever chat engine the registry resolved.
 */
import { normalizeEventTimes } from './time-normalize';
import { sanitizeAnswer } from '../../packages/core/src/answer-citations';
import type { AnswerPayload } from '../../packages/core/src/types';
import { resolveChatProvider, type ChatSettingsInput, type ResolvedChatProvider } from './registry';
import { TRIAGE_RESPONSE_SCHEMA, TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';
import type { ChatContentPart } from './types';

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
}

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

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const TODO_STATUSES = new Set(['open', 'in_progress', 'done', 'cancelled']);
const TODO_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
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
    typeof next.priority === 'string' && TODO_PRIORITIES.has(next.priority) ? next.priority : 'normal';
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
  rawText = ''
): TriageItem[] {
  if (!Array.isArray(raw)) return [];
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
    const tags = Array.isArray(record.tags)
      ? record.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 12)
      : [];
    const note = typeof record.confidence_note === 'string' ? record.confidence_note.trim() : '';
    const objectId = sanitizeRefField(record.object_id);
    const tempId = sanitizeRefField(record.temp_id);
    const normalizedPayload =
      specUrn === 'urn:shiguang:object:event:1'
        ? normalizeEventTimes(payload, rawText, /提醒/.test(rawText))
        : payload;
    items.push({
      spec_urn: specUrn,
      tags,
      payload:
        specUrn === 'urn:shiguang:object:todo:1'
          ? sanitizeTodoPayload(normalizedPayload, nowLocalIso, offsetSuffix, { partial: partialTodo })
          : normalizedPayload,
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

  const images: ChatContentPart[] = [];
  const unreadable: string[] = [];
  if (provider.supports_vision) {
    for (const attachment of attachments) {
      if (!attachment.data_url || !attachment.mime_type?.startsWith('image/')) continue;
      const parsed = parseDataUrl(attachment.data_url);
      if (!parsed) {
        unreadable.push(attachment.filename || '图片附件');
        continue;
      }
      images.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.data });
    }
  } else if (attachments.some((a) => a.mime_type?.startsWith('image/'))) {
    unreadable.push('全部图片（当前引擎不支持视觉输入）');
  }

  const now = new Date();
  const offsetMinutes = resolveTzOffsetMinutes(now, input.tz_offset_minutes, input.time_zone);
  const offsetSuffix = formatOffsetSuffix(offsetMinutes);
  const nowLocalIso = formatLocalIso(now, offsetMinutes);

  const lines = [
    buildNowContext(now, {
      tz_offset_minutes: input.tz_offset_minutes,
      time_zone: input.time_zone,
    }),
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
  if (images.length > 0) {
    lines.push('已附带图片原图，请识别图片中的文字并描述画面。');
  }
  if (unreadable.length > 0) {
    lines.push(`无法读取的附件：${unreadable.join('、')}（不要杜撰其中内容）。`);
  }
  lines.push(
    `请依据上述当前时间，直接使用当前时区偏移 ${offsetSuffix} 输出 ISO 8601（例如今天 20:00 写作 T20:00:00${offsetSuffix}，不要换算到其他时区），主动填好标题、started_at、due_at、reminder_at、status 与 priority。`
  );

  const content: ChatContentPart[] = [
    { type: 'text', text: lines.join('\n\n') },
    ...images,
  ];

  const result = await provider.complete({
    messages: [{ role: 'user', content }],
    system_instruction: TRIAGE_SYSTEM_INSTRUCTION,
    response_format: 'json_object',
    response_schema: TRIAGE_RESPONSE_SCHEMA,
    temperature: 0.2,
  });

  const parsed = extractJsonObject(result.text);
  const answer = parseTriageAnswer(parsed.answer);  return {
    provider_id: provider.id,
    provider_label: provider.label,
    model_name: provider.model,
    latency_ms: result.latency_ms,
    items: sanitizeItems(
      parsed.items,
      nowLocalIso,
      offsetSuffix,
      // Object-scope input carries the 【当前对象完整信息】 block → todo items are
      // partial updates; skip default injection so they cannot reopen/downgrade.
      cleanText.includes('【当前对象完整信息】'),
      cleanText
    ),
    ...(answer ? { answer } : {}),
    source,
    supports_vision: provider.supports_vision,
  };
}
