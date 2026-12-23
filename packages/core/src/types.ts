export type ActorKind = 'human' | 'ai' | 'system' | 'plugin';

export type MergeHint = 'lww' | 'append' | 'crdt' | 'immutable';

export type OpType = 'set' | 'add' | 'remove' | 'delete_soft' | 'purge' | 'crdt_delta';

export type Modality = 'text' | 'voice' | 'image' | 'video' | 'file' | 'url' | 'mixed';

export type LocalBlobState = 'present' | 'remote_only' | 'purged';

export type RunStatus = 'pending' | 'running' | 'succeeded' | 'failed';

export type RelationKind = 'derived_from' | 'related_to' | 'subtask_of' | 'references';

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
  events: string[];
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
  privacy: PrivacyPolicy;
  payload: TPayload;
  field_locks: Record<string, FieldLock>;
  version_hlc: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  purged_at?: string | null;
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
  error_message?: string | null;
  created_at: string;
  finished_at?: string | null;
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
}

export interface SubtaskItem {
  id: string;
  text: string;
  done: boolean;
}

export type TodoStatus = 'open' | 'in_progress' | 'done' | 'cancelled';

export type TodoPriority = 'low' | 'normal' | 'high' | 'urgent';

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
}

export interface TaskArtifactItem {
  name: string;
  kind: string;
  blob_id?: string;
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
}

export const SPEC_URNS = {
  TODO: 'urn:shiguang:object:todo:1',
  NOTE: 'urn:shiguang:object:note:1',
  MEDIA: 'urn:shiguang:object:media:1',
  IDEA: 'urn:shiguang:object:idea:1',
  TASK: 'urn:shiguang:object:task:1',
  CLIP: 'urn:shiguang:object:clip:1',
} as const;
