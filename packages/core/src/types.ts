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
}

export interface SubtaskItem {
  id: string;
  text: string;
  done: boolean;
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

export interface AISettings {
  mode: BuiltinAIMode;
  provider_label: string;
  base_url: string;
  model_name: string;
  prompt_version: string;
  auto_triage_on_capture: boolean;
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
