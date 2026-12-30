import type { RecurrenceRule } from './recurrence';

export type ActorKind = 'human' | 'ai' | 'system' | 'plugin';

export type MergeHint = 'lww' | 'append' | 'crdt' | 'immutable';

export type OpType = 'set' | 'add' | 'remove' | 'delete_soft' | 'restore' | 'purge' | 'crdt_delta';

export type Modality = 'text' | 'voice' | 'image' | 'video' | 'file' | 'url' | 'mixed';

export type LocalBlobState = 'present' | 'remote_only' | 'purged';

export type RunStatus = 'pending' | 'running' | 'succeeded' | 'failed';

export type RelationKind =
  | 'derived_from'
  | 'related_to'
  | 'subtask_of'
  | 'references'
  | 'merged_into'
  | 'attendee';

export type ActionMode = 'sync' | 'async';

export type ActionPermission = 'local_read' | 'local_write' | 'network' | 'exec';

export interface SpecAction {
  name: string;
  label: string;
  mode: ActionMode;
  permission: ActionPermission;
}

export interface SpecSearchIndex {
  title_field: string;
  body_fields: string[];
  facet_fields: string[];
  media_refs_field?: string;
}

export interface SpecDefinition {
  spec_urn: string;
  schema_version: string;
  title: string;
  description: string;
  payload_schema: {
    type: string;
    required?: string[];
    properties: Record<string, unknown>;
    additionalProperties?: boolean;
  };
  actions: SpecAction[];
  /**
   * Optional event declarations (ADR-005 定稿 §5): unconsumed declarations
   * were cut, so events are declared only when a consumer exists.
   */
  events?: string[];
  search_index: SpecSearchIndex;
  merge_rules: Record<string, MergeHint>;
}

export interface PrivacyPolicy {
  local_only: boolean;
  allow_vector: boolean;
  [key: string]: unknown;
}

export interface FieldLock {
  locked_by: ActorKind;
  hlc: string;
  updated_at: string;
}

export interface ShiguangObject<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  object_id: string;
  spec_urn: string;
  schema_version: string;
  raw_entry_ids: string[];
  tags: string[];
  /** 标签来源（'ai' = AI 打的，'user' = 用户手动/已确认）；缺省视为 user。 */
  tag_sources?: Record<string, 'ai' | 'user'>;
  privacy: PrivacyPolicy;
  payload: TPayload;
  field_locks: Record<string, FieldLock>;
  version_hlc: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  purged_at?: string | null;
  /** Who wrote the soft-delete tombstone (absent for legacy tombstones). */
  deleted_by?: ActorKind | null;
  /** Optional reason attached to the soft-delete / purge op. */
  delete_reason?: string | null;
  /** Timestamp of the last soft-delete reversal (restore op). */
  restored_at?: string | null;
  /** Monotonic edit revision, incremented on each applied SyncOp. */
  revision?: number;
  // Preserve unknown envelope fields for forward compatibility (Protobuf rule)
  [extra: string]: unknown;
}

export interface BlobRecord {
  blob_id: string; // 'blob:sha256:...'
  mime_type: string;
  size_bytes: number;
  filename?: string;
  thumb_blob_id?: string | null;
  data_url?: string;
  local_state: LocalBlobState;
  created_at: string;
}

export interface RawEntry {
  raw_id: string;
  modality: Modality;
  content_text: string | null;
  blob_ids: string[];
  source_device: string;
  source_app: string;
  captured_at: string;
  hlc: string;
  purged_at?: string | null;
}

export interface ProcessingOutputRef {
  object_id: string;
  spec_urn: string;
  action: 'created' | 'updated' | 'skipped_locked';
  summary?: string;
}

export interface ProcessingRun {
  run_id: string;
  raw_id: string;
  idempotency_key: string;
  provider: string;
  model_name: string;
  prompt_version: string;
  status: RunStatus;
  outputs: ProcessingOutputRef[];
  /**
   * Optional audit trail (ADR-006 §2.5): what the AI asked for but the client
   * refused to execute (unknown object_id dropped, out-of-scope updates…).
   * Each entry ≤ 120 chars; absent when nothing was corrected.
   */
  output_corrections?: string[];
  error_message?: string | null;
  /** 入队时间（= queued_at）。 */
  created_at: string;
  /** R18 排查耗时：请求实际开始 / 结束时间与总耗时（ms）。 */
  started_at?: string | null;
  finished_at?: string | null;
  duration_ms?: number | null;
}

/**
 * 回答引用（A3 / ADR-011）：AI 的 answer 说明「依据了哪条对象、哪些字段」。
 *
 * 分工：服务端只做形状清洗（见 `answer-citations.ts`），**不做存在性校验**；
 * 客户端用候选白名单（候选 ids ∪ object 作用域当前对象）过滤越界 id。
 */
export interface AnswerCitation {
  /** 被引用的对象 id（≤64 字，客户端必须命中白名单才算有效）。 */
  object_id: string;
  spec_urn: string;
  title?: string;
  /** 命中字段名（≤12 项、每项 ≤64 字），用于回答卡「依据」区块的 chips。 */
  fields?: string[];
}

/**
 * answer 的两态契约（向后兼容）：
 * - 字符串 = 只有正文（旧客户端 / 旧模型）；
 * - `{ text, citations? }` = 正文 + 对象数据来源引用。
 */
export interface AnswerPayload {
  text: string;
  citations?: AnswerCitation[];
}

export interface ObjectRelation {
  src_id: string;
  dst_id: string;
  kind: RelationKind;
  actor_kind: ActorKind;
  created_at: string;
}

/**
 * One past raw input that previously fed this object's content. Written when
 * an AI update supersedes or rewrites content, so the user can still find
 * "what I originally wrote" without keeping the stale structured fields.
 */
export interface SearchHistoryEntry {
  raw_id: string;
  text: string;
  captured_at: string;
  replaced_at: string;
}

export interface SyncOp {
  op_id: string;
  object_id: string;
  spec_urn: string;
  hlc: string;
  device_id: string;
  app_id: string;
  actor_kind: ActorKind;
  op_type: OpType;
  path: string;
  merge_hint?: MergeHint;
  value_json?: string | null;
  base_op_id?: string | null;
  /** Free-form reason for delete_soft / restore / purge ops. */
  reason?: string | null;
  created_at: string;
}

export interface ObjectSnapshot {
  snapshot_id: string;
  object_id: string;
  through_hlc: string;
  payload_json: string;
  created_at: string;
}

export interface SearchDoc {
  object_id: string;
  spec_urn: string;
  title: string;
  body: string;
  facets: Record<string, string>;
  media_refs: string[];
  tags: string[];
  updated_at: string;
  /**
   * Verbatim user inputs that used to contribute to this object but are no
   * longer part of its current content. Only raw input text is kept here —
   * never the AI-derived structured fields. Default search ignores these;
   * they surface only when the caller explicitly asks for history.
   */
  history_text?: string[];
  /**
   * Per-payload-field extracted text (key = schema search_index path, e.g.
   * `content`, `subtasks[].text`, plus envelope `tags`, `spec`, `history`).
   * Drives per-object field weighting in the inverted index. Absent on docs
   * written before the per-field configuration upgrade (legacy fallback).
   */
  fields?: Record<string, string>;
}

/** Cached document vector for optional semantic recall (ADR-003 §3.6). */
export interface ObjectEmbedding {
  object_id: string;
  vector: number[];
  model: string;
  dimension: number;
  updated_at: string;
  /**
   * Provider that produced the vector (`local` = existing AI_EMBEDDING_* /
   * `siliconflow` = bge-m3). Vectors with a different provider/model are never
   * compared. Optional: legacy lazy-cache rows omit it.
   */
  provider?: string;
  /**
   * SHA-256 of the embedding text the vector was built from (hybrid search
   * index). Lets the incremental indexer skip unchanged documents and detect
   * stale vectors after edits. Optional: legacy lazy-cache rows omit it.
   */
  content_hash?: string;
}

/** Authoritative activity record (B.2); timeline only, never indexed. */
export interface ActivityLog {
  log_id: string;
  /**
   * `search` = a user search action (B.2), `system` = an automatic sweep /
   * derived write explained for the timeline (ADR-012: daily sweep).
   */
  kind: 'search' | 'system';
  created_at: string;
  actor_kind: ActorKind;
  text: string;
  scope: string;
  spec_urn?: string;
  hit_count: number;
  triggered_ai?: boolean;
  object_ids?: string[];
}

export interface SubtaskItem {
  id: string;
  text: string;
  done: boolean;
}

export type TodoStatus = 'open' | 'in_progress' | 'done' | 'cancelled';

export type TodoPriority = 'low' | 'medium' | 'high';

/**
 * Typed helper for the todo v1 payload. Timestamp fields are optional so
 * legacy 1.0.0 objects (missing started_at / cancelled_at) stay readable.
 */
export interface TodoPayload extends Record<string, unknown> {
  title: string;
  status: TodoStatus;
  priority?: TodoPriority;
  due_at?: string | null;
  notes?: string;
  subtasks?: SubtaskItem[];
  started_at?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  reminder_at?: string | null;
  /** v1.2: repeat rule — an RFC3339 interval (e.g. `P1W`) or a free-form
   * description like `每天` / `每周一`. Optional so 1.0/1.1 payloads stay valid.
   * v1.3 (ADR-023): 人类可读文案（结构化规则写在 `recurrence_rule`）。 */
  recurrence?: string | null;
  /** v1.3 (ADR-023): 结构化循环规则（节假日/工作日/农历），由 `recurrence.ts` 求下一次触发。 */
  recurrence_rule?: RecurrenceRule | null;
  /** v1.2: free-form location. Optional for backward compatibility. */
  location?: string | null;
}

export type NoteRenderMode = 'markdown' | 'plain';

export type NoteStatus = 'draft' | 'writing' | 'done' | 'archived';

export const NOTE_STATUSES: readonly NoteStatus[] = ['draft', 'writing', 'done', 'archived'];

/**
 * Typed helper for the note v1.1 payload. `word_count`, `reading_minutes` and
 * `last_edited_at` are derived fields maintained by the client on human edits;
 * legacy 1.0.0 payloads without them remain valid.
 */
export interface NotePayload extends Record<string, unknown> {
  title: string;
  /** Markdown 正文（merge 规则 crdt）。 */
  content: string;
  summary?: string;
  key_points?: string[];
  category?: string;
  status?: NoteStatus;
  aliases?: string[];
  media_refs?: string[];
  reviewed_at?: string | null;
  reminder_at?: string | null;
  /** 置顶时间（ISO 8601 / null）；置顶判据为 pinned_at != null。 */
  pinned_at?: string | null;
  cover_ref?: string | null;
  render_mode?: NoteRenderMode;
  word_count?: number;
  reading_minutes?: number;
  last_edited_at?: string | null;
}

export type MediaKind = 'whiteboard' | 'receipt' | 'photo' | 'audio' | 'video' | 'document';

export const MEDIA_KINDS: readonly MediaKind[] = [
  'whiteboard',
  'receipt',
  'photo',
  'audio',
  'video',
  'document',
];

export function isMediaKind(value: unknown): value is MediaKind {
  return typeof value === 'string' && (MEDIA_KINDS as readonly string[]).includes(value);
}

/**
 * Typed helper for the media v1.1 payload. `captured_at` / `location` /
 * `duration_s` were added in v1.1 and stay optional so legacy 1.0.0
 * payloads (media_kind / title / refs only) remain valid.
 */
export interface MediaPayload extends Record<string, unknown> {
  title: string;
  media_kind: MediaKind;
  caption?: string;
  ocr_text?: string;
  media_refs?: string[];
  timestamps?: Array<{ start_ms: number; end_ms: number; label?: string }>;
  extracted_meta?: Record<string, unknown>;
  reviewed_at?: string | null;
  /** v1.1: capture time (when the photo/audio/video was actually taken). */
  captured_at?: string | null;
  /** v1.1: free-form location. */
  location?: string | null;
  /** v1.1: audio/video duration in seconds. */
  duration_s?: number | null;
}

export interface TaskArtifactItem {
  name: string;
  kind: string;
  blob_id?: string;
  /** Object produced by the task runtime (created/updated object id). */
  object_id?: string;
}

export interface MediaTimestampItem {
  start_ms: number;
  end_ms: number;
  label: string;
}

export type BuiltinAIMode = 'builtin' | 'custom_openai';

/** Chat engines supported by the server. `gemini` is the server-side fallback. */
export type ChatProviderId = 'openai_compatible' | 'gemini';

/**
 * Embedding engines. The union stays open on purpose: future adapters
 * (bge / voyage / local ONNX ...) register a new id without breaking stored
 * settings.
 */
export type EmbeddingProviderId = 'openai_compatible' | 'google' | (string & {});

export interface EmbeddingSettings {
  enabled: boolean;
  provider: EmbeddingProviderId;
  provider_label: string;
  base_url: string;
  model_name: string;
  /** Requested output dimension; 0 keeps the provider default. */
  dimension: number;
}

export interface AISettings {
  mode: BuiltinAIMode;
  provider_label: string;
  base_url: string;
  model_name: string;
  prompt_version: string;
  auto_triage_on_capture: boolean;
  /** Explicit chat engine override; `mode` wins for custom endpoints. */
  chat_provider?: ChatProviderId;
  embedding?: EmbeddingSettings;
}

export interface SyncSettings {
  channel: 'local_only' | 'webdav' | 's3' | 'self_hosted';
  endpoint_url: string;
  device_id: string;
}

export interface ExportBundle {
  format: 'shiguang-export-v1';
  exported_at: string;
  device_id: string;
  raw_entries: RawEntry[];
  blobs: BlobRecord[];
  processing_runs: ProcessingRun[];
  objects: ShiguangObject[];
  relations: ObjectRelation[];
  sync_ops: SyncOp[];
  snapshots: ObjectSnapshot[];
  /**
   * User-defined object recipes (ADR-005 定稿 §4.2). Optional for backward
   * compatibility with v1 bundles written before custom specs existed.
   */
  custom_specs?: SpecDefinition[];
  /**
   * AI debug / feedback logs (ADR-008). Optional: bundles written before the
   * store existed simply omit it, and `importBundle` treats missing or empty
   * as "nothing to import".
   */
  ai_debug_logs?: AiDebugLog[];
}

/**
 * User verdict on one AI debug log. Three-state on purpose: `unsure` records
 * "I cannot tell whether this was right", which is a useful signal when the
 * user is reviewing a batch of past AI actions.
 */
export type DebugLogVerdict = 'ok' | 'wrong' | 'unsure';

/** Which submission path produced the log (drives the detail header). */
export type AiDebugLogMode = 'triage' | 'agent' | 'scope-command' | 'local-command';

/** Caps that keep one log row small enough to stay in IndexedDB comfortably. */
export const AI_DEBUG_LOG_LIMITS = {
  inputText: 4000,
  answer: 2000,
  steps: 40,
  stepText: 160,
  corrections: 20,
  correctionText: 160,
  note: 2000,
} as const;

/**
 * One auditable AI session record (ADR-008): user input → system processing →
 * user feedback. Local-first: stored only in the browser, exported only when
 * the user asks for it, and freely disableable from Settings.
 */
export interface AiDebugLog {
  log_id: string;
  created_at: string;
  /** Which AI/command path handled the input. */
  mode: AiDebugLogMode;
  scope_kind: 'home' | 'type' | 'object' | 'search' | 'none';
  scope_label?: string;
  /** Verbatim user input, truncated to `AI_DEBUG_LOG_LIMITS.inputText`. */
  input_text: string;
  attachments?: number;
  context?: {
    /** Candidate object ids injected into the request (ADR-006 §2.1.1). */
    candidates?: string[];
    spec_urn?: string;
    object_id?: string;
    /**
     * 当轮实际注入提示词的偏好 id（ADR-014）：用于追溯「哪条偏好影响了这次回答」。
     * 只记实际进入 `【偏好】` 块的条目（300 字上限外的不会出现）。
     */
    preference_ids?: string[];
  };
  request?: {
    path: string;
    /** Approximate serialized request size, for perf triage. */
    payload_chars?: number;
  };
  response?: {
    provider?: string;
    model?: string;
    latency_ms?: number;
    /** Model answer text, truncated to `AI_DEBUG_LOG_LIMITS.answer`. */
    answer?: string;
    /** Human-readable step / output summary lines (already compacted). */
    steps?: string[];
    /** Fields the client refused to apply (ADR-006 §2.5 audit trail). */
    corrections?: string[];
    error?: string;
  };
  result?: {
    created_ids?: string[];
    updated_ids?: string[];
    summary?: string;
  };
  feedback?: AiDebugLogFeedback;
  /** Note the user typed while submitting (optional, free-form). */
  user_note_at_creation?: string;
}

export interface AiDebugLogFeedback {
  verdict?: DebugLogVerdict;
  note?: string;
  updated_at?: string;
}

export const DEBUG_LOG_VERDICTS: readonly DebugLogVerdict[] = ['ok', 'wrong', 'unsure'];

export const DEBUG_LOG_VERDICT_LABELS: Record<DebugLogVerdict, string> = {
  ok: '还行',
  wrong: '不对',
  unsure: '不确定',
};

/**
 * Stored bill status (ADR-005 定稿 §0/§1): only these three values ever hit
 * the payload; `overdue` is derived from `due_at` at render time and is
 * never persisted.
 */
export type BillStatus = 'unpaid' | 'paid' | 'cancelled';

export type BillingCycle = 'one_time' | 'monthly' | 'quarterly' | 'yearly';

export const BILL_STATUSES: readonly BillStatus[] = ['unpaid', 'paid', 'cancelled'];

export const BILLING_CYCLES: readonly BillingCycle[] = [
  'one_time',
  'monthly',
  'quarterly',
  'yearly',
];

/** Typed helper for the bill v1 payload (ADR-005 定稿 §1，11 个属性). */
export interface BillPayload extends Record<string, unknown> {
  title: string;
  amount: number;
  currency?: string;
  billing_cycle?: BillingCycle;
  /** Timezone-less due date (`YYYY-MM-DD`, schema format `date`). */
  due_at?: string | null;
  status?: BillStatus;
  category?: string;
  account?: string;
  auto_renew?: boolean;
  /** 到期/续费提醒时刻（ISO 8601 带时区）；due_at 为无时区日期。 */
  reminder_at?: string | null;
  notes?: string;
}

export type EventStatus = 'scheduled' | 'in_progress' | 'done' | 'cancelled';

export const EVENT_STATUSES: readonly EventStatus[] = [
  'scheduled',
  'in_progress',
  'done',
  'cancelled',
];

/** Typed helper for the event v1 payload (日程 / 事件). */
export interface EventPayload extends Record<string, unknown> {
  title: string;
  content?: string;
  status?: EventStatus;
  priority?: TodoPriority;
  start_at: string;
  end_at?: string | null;
  all_day?: boolean;
  location?: string | null;
  reminder_at?: string | null;
  recurrence?: string | null;
  /** v1.3 (ADR-023): 结构化循环规则（复用 todo 语义）。 */
  recurrence_rule?: RecurrenceRule | null;
  captured_at?: string | null;
  reviewed_at?: string | null;
  key_points?: string[];
  media_refs?: string[];
}

export type ContactStatus = 'active' | 'archived';

export const CONTACT_STATUSES: readonly ContactStatus[] = ['active', 'archived'];

export interface Anniversary {
  label: string;
  date: string;
}

/** Typed helper for the contact v1 payload (联系人). */
export interface ContactPayload extends Record<string, unknown> {
  title: string;
  /** 「我」本人标记：全局唯一、不可删除（见 self-contact.ts）。 */
  is_self?: boolean;
  /** 昵称 / 别名 / 常用称呼（AI 实体链接与检索用）。 */
  nicknames?: string[];
  summary?: string;
  content?: string;
  status?: ContactStatus;
  category?: string;
  phone?: string | null;
  email?: string | null;
  organization?: string | null;
  location?: string | null;
  /** date-only `YYYY-MM-DD`; only MM-DD repeats yearly. */
  birthday?: string | null;
  anniversaries?: Anniversary[];
  reminder_at?: string | null;
  media_refs?: string[];
  key_points?: string[];
}

export const SPEC_URNS = {
  TODO: 'urn:shiguang:object:todo:1',
  NOTE: 'urn:shiguang:object:note:1',
  MEDIA: 'urn:shiguang:object:media:1',
  IDEA: 'urn:shiguang:object:idea:1',
  TASK: 'urn:shiguang:object:task:1',
  CLIP: 'urn:shiguang:object:clip:1',
  BILL: 'urn:shiguang:object:bill:1',
  EVENT: 'urn:shiguang:object:event:1',
  CONTACT: 'urn:shiguang:object:contact:1',
} as const;
