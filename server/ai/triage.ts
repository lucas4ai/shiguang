/**
 * Multi-modal triage runner: turns one raw capture into structured objects
 * through whichever chat engine the registry resolved.
 */
import { resolveChatProvider, type ChatSettingsInput, type ResolvedChatProvider } from './registry';
import { TRIAGE_RESPONSE_SCHEMA, TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';
import type { ChatContentPart } from './types';

export interface TriageAttachmentInput {
  blob_id?: string;
  mime_type?: string;
  filename?: string;
  data_url?: string;
}

export interface TriageRunInput {
  text?: string;
  modality?: string;
  attachments?: TriageAttachmentInput[];
  settings?: ChatSettingsInput;
}

export interface TriageItem {
  spec_urn: string;
  tags: string[];
  payload: Record<string, unknown>;
  confidence_note?: string;
}

export interface TriageRunResult {
  provider_id: string;
  provider_label: string;
  model_name: string;
  latency_ms: number;
  items: TriageItem[];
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

function formatTimezoneOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** Injects wall-clock + local timezone so the model can resolve relative dates. */
export function buildNowContext(now: Date = new Date()): string {
  return `当前时间：${now.toISOString()}（本地时区偏移：${formatTimezoneOffset(now)}，星期${WEEKDAYS[now.getDay()]}）`;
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
 * parseable ISO timestamps, a short action title, and required lifecycle stamps.
 */
function sanitizeTodoPayload(payload: Record<string, unknown>, nowIso: string): Record<string, unknown> {
  const next: Record<string, unknown> = { ...payload };
  next.title = cleanTodoTitle(next.title);
  next.status =
    typeof next.status === 'string' && TODO_STATUSES.has(next.status) ? next.status : 'open';
  next.priority =
    typeof next.priority === 'string' && TODO_PRIORITIES.has(next.priority) ? next.priority : 'normal';
  for (const key of TODO_TIME_KEYS) {
    const raw = next[key];
    if (raw === undefined || raw === null) {
      delete next[key];
      continue;
    }
    if (isValidIso(raw)) {
      next[key] = raw.trim();
    } else {
      delete next[key];
    }
  }
  if (typeof next.started_at !== 'string') next.started_at = nowIso;
  if (next.status === 'done' && typeof next.completed_at !== 'string') next.completed_at = nowIso;
  if (next.status === 'cancelled' && typeof next.cancelled_at !== 'string') {
    next.cancelled_at = nowIso;
  }
  return next;
}

function sanitizeItems(raw: unknown): TriageItem[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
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
    items.push({
      spec_urn: specUrn,
      tags,
      payload:
        specUrn === 'urn:shiguang:object:todo:1' ? sanitizeTodoPayload(payload, nowIso) : payload,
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

  const lines = [
    buildNowContext(),
    `输入模态：${input.modality || 'text'}`,
    cleanText ? `原始文本：\n${cleanText}` : '（无纯文本，请依据附件内容解析）',
  ];
  if (attachments.length > 0) {
    lines.push(`附件清单：${describeAttachments(attachments)}`);
  }
  if (images.length > 0) {
    lines.push('已附带图片原图，请识别图片中的文字并描述画面。');
  }
  if (unreadable.length > 0) {
    lines.push(`无法读取的附件：${unreadable.join('、')}（不要杜撰其中内容）。`);
  }
  lines.push('请依据上述当前时间把相对时间换算为带时区偏移的 ISO 8601，主动填好标题、started_at、due_at、reminder_at、status 与 priority。');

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
  return {
    provider_id: provider.id,
    provider_label: provider.label,
    model_name: provider.model,
    latency_ms: result.latency_ms,
    items: sanitizeItems(parsed.items),
    source,
    supports_vision: provider.supports_vision,
  };
}
