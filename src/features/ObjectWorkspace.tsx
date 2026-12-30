import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Ban,
  ChevronDown,
  Database,
  ExternalLink,
  Folder,
  ListChecks,
  Lock,
  Pin,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type NoteRenderMode,
  type ObjectRelation,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import { ArticleInfoPanel } from '../components/ArticleInfoPanel';
import { DetailScaffold, useDetailPresentation } from '../components/shared/DetailScaffold';
import {
  DetailPanelBody,
  DetailPanelProp,
  DetailPanelProps,
  DetailPanelSection,
  DetailPanelStickyFooter,
} from '../components/shared/DetailPanel';
import { Popover } from '../components/shared/Popover';
import { PriorityFlagBadge } from '../components/shared/PriorityFlag';
import { TagChip, TagList } from '../components/shared/Tag';
import { ContactAvatar } from '../components/shared/ContactAvatar';
import { PriorityFlagPicker } from '../components/shared/PriorityFlag';
import { aiTagsOfObject } from '../utils/aiTags';
import { useObjectFieldConfig } from '../design/fieldConfig';
import { isFieldDetailVisible } from '../utils/objectFieldConfig';
import { SchemaFieldEditor } from '../components/SchemaFieldEditor';
import { RecurrenceSummary } from '../components/shared/RecurrenceSummary';
import { NoteBodyPanel, type NoteBodyMode } from '../features/NoteBodyPanel';
import { EventAttendeeSection } from './event/EventAttendeeSection';
import { ContactEventsSection } from './contact/ContactEventsSection';
import { buildSchemaFormModel, type SchemaField } from '../utils/schemaForm';
import { nextTodoStatusFromCheckbox } from './todo/todoUtils';
import { formatFullTime, formatLocalIsoString, formatShortTime, getObjectTitle, getSpecLabel, NOTE_STATUS_LABELS } from '../utils/format';
import { countNoteWords, estimateReadingMinutes } from '../utils/markdown';
import { safeExternalUrl } from './clip/clipUtils';
export interface ObjectWorkspaceProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  opCount: number;
  onBack: () => void;
  backLabel?: string;
  onSetTodoStatus?: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onSaveField: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  onSaveTags: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  /** 一键确认 AI 打的标签（转为用户已确认标签）。 */
  onConfirmAITags?: (obj: ShiguangObject) => void | Promise<void>;
  /** 上传附件（头像等）→ 返回 blob_id；缺省时联系人头像只读。 */
  onUploadBlob?: (file: File) => Promise<string | null>;
  onPromoteIdeaToNote: (obj: ShiguangObject) => Promise<void>;
  onApproveTask: (obj: ShiguangObject) => Promise<void>;
  onCancelTask?: (obj: ShiguangObject) => Promise<void>;
  onOpenMetadata: () => void;
  /** Whether the floating metadata archive drawer is currently open. */
  metaPanelOpen?: boolean;
  /** Floating article outline (TOC) overlay for notes; mutually exclusive with metadata. */
  tocOpen?: boolean;
  onOpenToc?: () => void;
  onCloseToc?: () => void;
  /** Optional: rerun the latest AI triage on the object's first raw entry. */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** Relations store snapshot (event attendees / contact attended events). */
  relations?: ObjectRelation[];
  /** All contact objects for the event attendee picker. */
  contacts?: ShiguangObject[];
  /** All event objects for the contact "参与日程" section. */
  events?: ShiguangObject[];
  onSetEventAttendees?: (eventId: string, contactIds: string[]) => void | Promise<void>;
  onOpenObjectById?: (objectId: string) => void;
}

/**
 * Fields hoisted into the workspace hero (direct controls) instead of the
 * generic field stack, so the same value is never rendered twice.
 */
const HERO_KEYS: Record<string, string[]> = {
  [SPEC_URNS.TODO]: [
    'status',
    'priority',
    'due_at',
    'reminder_at',
    'started_at',
    'completed_at',
    'cancelled_at',
  ],
  [SPEC_URNS.IDEA]: ['status'],
  [SPEC_URNS.TASK]: ['status', 'permission_scope'],
  [SPEC_URNS.MEDIA]: ['media_kind', 'media_refs'],
  [SPEC_URNS.CLIP]: ['source_url'],
};

/**
 * Fields the user actually works on in this task view. Everything else came
 * from AI triage or the protocol itself: shown for context, never editable.
 */
const EDITABLE_KEYS: Record<string, string[]> = {
  [SPEC_URNS.TODO]: ['title', 'status', 'priority', 'due_at', 'reminder_at', 'completed_at', 'notes', 'subtasks'],
  [SPEC_URNS.NOTE]: [
    'title', 'summary', 'category', 'status', 'aliases', 'content', 'key_points', 'media_refs',
    'pinned_at', 'cover_ref', 'render_mode', 'reviewed_at', 'reminder_at',
  ],  [SPEC_URNS.MEDIA]: ['title', 'media_kind', 'caption', 'ocr_text', 'media_refs', 'timestamps'],
  [SPEC_URNS.IDEA]: ['title', 'status', 'content', 'trigger_context', 'next_question'],
  [SPEC_URNS.TASK]: ['title', 'status', 'permission_scope', 'content', 'summary', 'artifacts', 'logs'],
  [SPEC_URNS.CLIP]: ['title', 'content', 'key_points', 'captured_at', 'progress'],
  [SPEC_URNS.BILL]: [
    'title', 'amount', 'currency', 'billing_cycle', 'status', 'due_at',
    'category', 'account', 'auto_renew', 'reminder_at', 'notes',
  ],
  [SPEC_URNS.EVENT]: [
    'title', 'content', 'status', 'priority', 'start_at', 'end_at', 'all_day',
    'location', 'reminder_at', 'recurrence', 'captured_at', 'reviewed_at',
    'key_points', 'media_refs',
  ],
  [SPEC_URNS.CONTACT]: [
    'title', 'summary', 'content', 'status', 'category', 'phone', 'email',
    'organization', 'location', 'birthday', 'anniversaries', 'reminder_at',
    'media_refs', 'key_points',
  ],
};

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** True when the stored payload already carries this exact value (incl. null). */
function isAlreadyStored(value: unknown, stored: unknown): boolean {
  const isMissing = (v: unknown) => v === undefined;
  const isEmpty = (v: unknown) => v === null;
  if (isMissing(value) && isMissing(stored)) return true;
  if (isEmpty(value) && isEmpty(stored)) return true;
  return valuesEqual(value, stored);
}

function isBlank(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function isoToLocalInput(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : formatLocalIsoString(date);
}

const IDEA_MATURITY_STEPS = ['spark', 'growing', 'ready'] as const;

const MATURITY_STEP_LABELS: Record<string, string> = {
  spark: '火花',
  growing: '孵化中',
  ready: '可立项',
};

function MediaPreview({
  refs,
  blobsById,
  onRemove,
  layout = 'grid',
}: {
  refs: unknown;
  blobsById: Record<string, BlobRecord>;
  onRemove?: (blobId: string) => void;
  layout?: 'grid' | 'stacked';
}) {
  const ids = Array.isArray(refs) ? (refs as string[]) : [];
  if (ids.length === 0) {
    return <span className="text-meta text-ink-muted">—</span>;
  }
  return (
    <div className={layout === 'stacked' ? 'space-y-2' : 'grid gap-2 sm:grid-cols-2'}>
      {ids.map((refId) => {
        const blob = blobsById[refId];
        return (
          <div key={refId} className="group relative overflow-hidden rounded-lg border border-line bg-surface">
            {blob?.data_url && blob.mime_type.startsWith('image/') && (
              <img
                src={blob.data_url}
                alt={blob.filename || refId}
                referrerPolicy="no-referrer"
                className="max-h-[420px] w-full object-contain bg-surface-muted"
              />
            )}
            {blob?.data_url && blob.mime_type.startsWith('audio/') && (
              <div className="p-3 bg-surface-muted">
                <audio controls src={blob.data_url} className="w-full h-9" />
              </div>
            )}
            {blob?.data_url && blob.mime_type.startsWith('video/') && (
              <video controls src={blob.data_url} className="max-h-[420px] w-full" />
            )}
            {!blob && (
              <div className="flex h-20 items-center justify-center text-meta text-ink-muted">
                附件缺失
              </div>
            )}
            <p className="truncate px-2.5 py-1.5 text-meta text-ink-muted">
              {blob?.filename || '未命名附件'}
            </p>
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(refId)}
                aria-label={`移除附件 ${blob?.filename || refId}`}
                title="移除附件引用"
                className="absolute right-1.5 top-1.5 rounded-md bg-black/50 p-1 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TagEditor({
  tags,
  aiTags = [],
  onCommit,
  onConfirmAI,
}: {
  tags: string[];
  /** AI 打的标签：虚线描边 + AI 小标识，悬浮说明来源。 */
  aiTags?: string[];
  onCommit: (next: string[]) => void;
  onConfirmAI?: () => void;
}) {
  const [draft, setDraft] = useState('');

  const commitDraft = () => {
    const value = draft.trim();
    if (!value) return;
    if (tags.includes(value)) {
      setDraft('');
      return;
    }
    onCommit([...tags, value]);
    setDraft('');
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <TagChip
          key={tag}
          tag={tag}
          tone={aiTags.includes(tag) ? 'ai' : 'user'}
          onRemove={() => onCommit(tags.filter((t) => t !== tag))}
        />
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft();
          }
        }}
        onBlur={commitDraft}
        placeholder="+ 标签"
        aria-label="添加标签"
        className="w-20 rounded-full border border-dashed border-line-strong bg-transparent px-2 py-0.5 text-meta text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
      />
      {aiTags.length > 0 && onConfirmAI && (
        <button
          type="button"
          onClick={onConfirmAI}
          title="把 AI 打的标签确认为自己的标签（改为实线普通标签）"
          className="rounded-full border border-line px-2 py-0.5 text-meta leading-4 font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
        >
          确认 AI 标签
        </button>
      )}
    </div>
  );
}

function ContactAvatarEditor({
  obj,
  blobsById,
  onUploadBlob,
  onSaveRef,
}: {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  onUploadBlob?: (file: File) => Promise<string | null>;
  onSaveRef: (blobId: string | null) => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const avatarRef = typeof obj.payload?.avatar_ref === 'string' ? obj.payload.avatar_ref : '';
  const name = getObjectTitle(obj);
  const blob = avatarRef ? blobsById[avatarRef] ?? null : null;
  return (
    <div className="flex items-center gap-3" data-contact-avatar-editor>
      <ContactAvatar name={name} blob={blob} size="lg" />
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {onUploadBlob && (
            <label className="inline-flex cursor-pointer items-center rounded-md border border-line px-2 py-1 text-meta leading-4 font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent">
              {busy ? '上传中…' : blob ? '更换头像' : '上传头像'}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label="上传联系人头像"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setBusy(true);
                  setError(null);
                  try {
                    const blobId = await onUploadBlob(file);
                    if (blobId) await onSaveRef(blobId);
                    else setError('上传失败');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : '上传失败');
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
          )}
          {blob && (
            <button
              type="button"
              onClick={() => void onSaveRef(null)}
              className="rounded-md px-2 py-1 text-meta leading-4 text-ink-muted transition-colors hover:text-status-danger"
            >
              移除头像
            </button>
          )}
        </div>
        {error && <span className="text-meta text-red-600 dark:text-red-400">{error}</span>}
      </div>
    </div>
  );
}

export function ObjectWorkspace({
  obj,
  blobsById,
  opCount,
  onBack,
  backLabel = '返回列表',
  onSetTodoStatus,
  onSaveField,
  onSaveTags,
  onConfirmAITags,
  onUploadBlob,
  onPromoteIdeaToNote,
  onApproveTask,
  onCancelTask,
  onOpenMetadata,
  metaPanelOpen = false,
  tocOpen = false,
  onOpenToc,
  onCloseToc,
  onReparseObject,
  reparseBusy = false,
  onDelete,
  relations,
  contacts,
  events,
  onSetEventAttendees,
  onOpenObjectById,
}: ObjectWorkspaceProps) {
  // Item 89 v2：右侧详情侧栏（drawer）与主内容共用同一 token 阶梯但整体降一档，
  // 同时隐藏对用户无实际意义的协议/技术字段，只保留核心业务信息。
  const inDrawer = useDetailPresentation() === 'drawer';
  const { config: fieldConfig } = useObjectFieldConfig(obj.spec_urn);
  // R13 数据级字段配置：显示名 / 必填 / 详情展示以对象类型配置为准。
  const model = useMemo(() => {
    const base = buildSchemaFormModel(obj.spec_urn);
    if (base.fields.length === 0) return base;
    const fields = base.fields.map((field) => {
      const item = fieldConfig[field.key];
      if (!item) return field;
      return {
        ...field,
        label: item.label || field.label,
        required: field.key === 'title' ? field.required : item.required === true,
      };
    });
    return { ...base, fields };
  }, [obj.spec_urn, fieldConfig]);
  const editableKeys = useMemo(() => {
    const configured = EDITABLE_KEYS[obj.spec_urn];
    if (configured) return new Set(configured);
    // User-defined / runtime specs: every schema field except the hero title is editable.
    if (obj.spec_urn.startsWith('urn:shiguang:object:custom:') && model.spec) {
      return new Set(model.fields.map((field) => field.key).filter((key) => key !== 'title'));
    }
    return new Set<string>();
  }, [obj.spec_urn, model]);
  const contentFields = useMemo(() => {
    const heroKeys = HERO_KEYS[obj.spec_urn] ?? [];
    // ADR-023：循环规则由 RecurrenceSummary 专属区块展示/编辑，不再在通用字段栈里
    // 渲染成 JSON 文本框（结构化规则不适合裸 JSON 编辑）。
    const recurrenceKeys = ['recurrence', 'recurrence_rule'];
    const hasRecurrenceBlock = obj.spec_urn === SPEC_URNS.TODO || obj.spec_urn === SPEC_URNS.EVENT;
    return model.fields.filter(
      (field) =>
        field.key !== 'title' &&
        !heroKeys.includes(field.key) &&
        !(hasRecurrenceBlock && recurrenceKeys.includes(field.key)) &&
        isFieldDetailVisible(fieldConfig, field.key)
    );
  }, [model.fields, obj.spec_urn, fieldConfig]);
  const editableFields = useMemo(
    () => contentFields.filter((field) => editableKeys.has(field.key)),
    [contentFields, editableKeys]
  );
  const readonlyFields = useMemo(
    () => contentFields.filter((field) => !editableKeys.has(field.key)),
    [contentFields, editableKeys]
  );

  const objRef = useRef(obj);
  objRef.current = obj;
  const payloadRef = useRef<Record<string, unknown>>(obj.payload);
  const [drafts, setDrafts] = useState<Record<string, unknown>>(() => ({ ...obj.payload }));
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const inFlightRef = useRef<Map<string, string>>(new Map());
  const savedTimerRef = useRef<number | undefined>(undefined);
  const [savingKeys, setSavingKeys] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [tagsBusy, setTagsBusy] = useState(false);
  // Item 107：侧栏右上角三个独立图标操作；删除图标点击先弹确认（危险操作不因误点直接执行）。
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);
  const [noteMode, setNoteMode] = useState<NoteBodyMode>(() =>
    typeof obj.payload.content === 'string' && obj.payload.content.trim().length > 0
      ? 'read'
      : 'edit'
  );

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [obj.object_id]);

  // Keep drafts in sync with refreshed objects, but never clobber a field the
  // user is still editing (draft differs from the previous payload snapshot).
  useEffect(() => {
    const previous = payloadRef.current;
    payloadRef.current = obj.payload;
    setDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of Object.keys(obj.payload)) {
        if (!valuesEqual(current[key], previous[key])) continue;
        if (!valuesEqual(current[key], obj.payload[key])) {
          next[key] = obj.payload[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [obj.payload]);

  useEffect(
    () => () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    },
    []
  );

  const flashSaved = useCallback((key: string) => {
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    setSavedKey(key);
    savedTimerRef.current = window.setTimeout(() => {
      setSavedKey((current) => (current === key ? null : current));
    }, 2200);
  }, []);

  const persist = useCallback(
    (field: SchemaField, value: unknown) => {
      const signature = JSON.stringify(value ?? null);
      if (inFlightRef.current.get(field.key) === signature) return;
      inFlightRef.current.set(field.key, signature);

      const run = queueRef.current.then(async () => {
        setSavingKeys((keys) => (keys.includes(field.key) ? keys : [...keys, field.key]));
        try {
          await onSaveField(objRef.current, field.path, value);
          setErrors((prev) => {
            if (!prev[field.key]) return prev;
            const next = { ...prev };
            delete next[field.key];
            return next;
          });
          flashSaved(field.key);
        } catch (err) {
          setErrors((prev) => ({
            ...prev,
            [field.key]: err instanceof Error ? err.message : '保存失败',
          }));
        } finally {
          if (inFlightRef.current.get(field.key) === signature) {
            inFlightRef.current.delete(field.key);
          }
          setSavingKeys((keys) => keys.filter((key) => key !== field.key));
        }
      });

      queueRef.current = run.catch(() => undefined);
    },
    [flashSaved, onSaveField]
  );

  const commit = useCallback(
    (field: SchemaField) => {
      const value = draftsRef.current[field.key];
      if (isAlreadyStored(value, payloadRef.current[field.key])) return;
      if (field.required && isBlank(value)) {
        setErrors((prev) => ({ ...prev, [field.key]: '必填字段不能为空' }));
        return;
      }
      persist(field, value);
    },
    [persist]
  );

  const changeField = useCallback(
    (field: SchemaField, value: unknown) => {
      setDrafts((prev) => ({ ...prev, [field.key]: value }));
      setErrors((prev) => {
        if (!prev[field.key]) return prev;
        const next = { ...prev };
        delete next[field.key];
        return next;
      });
      // Discrete controls have no meaningful blur semantics: persist immediately.
      if (field.kind === 'enum' || field.kind === 'datetime') {
        if (field.required && isBlank(value)) {
          setErrors((prev) => ({ ...prev, [field.key]: '必填字段不能为空' }));
          return;
        }
        persist(field, value);
      }
    },
    [persist]
  );

  const commitValue = useCallback(
    (field: SchemaField, value: unknown) => {
      setDrafts((prev) => ({ ...prev, [field.key]: value }));
      if (isAlreadyStored(value, payloadRef.current[field.key])) return;
      if (field.required && isBlank(value)) return;
      persist(field, value);
    },
    [persist]
  );

  const fieldByKey = useCallback(
    (key: string) => model.fields.find((field) => field.key === key),
    [model.fields]
  );

  const enumOptions = useCallback(
    (key: string) => fieldByKey(key)?.enumOptions ?? [],
    [fieldByKey]
  );

  const setHeroValue = useCallback(
    (key: string, value: unknown) => {
      const field = fieldByKey(key);
      if (!field) return;
      // Hero controls are discrete, fully-formed values (checkbox, select,
      // picker) — there is no blur to wait for, so commit straight away.
      commitValue(field, value);
    },
    [commitValue, fieldByKey]
  );

  const pendingHeroValue = (key: string) => {
    const field = fieldByKey(key);
    return field ? draftsRef.current[field.key] : obj.payload[key];
  };

  const handleTags = async (next: string[]) => {
    setTagsBusy(true);
    try {
      await onSaveTags(objRef.current, next);
    } finally {
      setTagsBusy(false);
    }
  };

  const renderField = (field: SchemaField, layout: 'row' | 'stack' = 'row') => {
    const saving = savingKeys.includes(field.key);
    const error = errors[field.key];
    const saved = savedKey === field.key;
    const locked = obj.field_locks[field.path]?.locked_by === 'human';
    const hint = model.mergeHints[field.key];
    const dirty = !valuesEqual(drafts[field.key], obj.payload[field.key]);
    const label = field.key === 'media_refs' ? '附件' : field.label;
    const commitHandlers = {
      onBlur: (e: React.FocusEvent<HTMLDivElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit(field);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' && field.kind === 'text' && !e.nativeEvent.isComposing) {
          e.currentTarget.querySelector('input')?.blur();
        }
      },
    };
    const control = (
      <div id={`workspace-field-${field.key}`}>
        {field.key === 'media_refs' ? (
          <MediaPreview
            refs={drafts.media_refs}
            blobsById={blobsById}
            onRemove={(blobId) => {
              const current = Array.isArray(draftsRef.current.media_refs)
                ? (draftsRef.current.media_refs as string[])
                : [];
              commitValue(field, current.filter((id) => id !== blobId));
            }}
          />
        ) : (
          <SchemaFieldEditor
            field={field}
            value={drafts[field.key]}
            onChange={(value) => changeField(field, value)}
          />
        )}
      </div>
    );

    // 商业详情面板：属性行（label 左对齐固定列宽 + 可编辑值），紧凑且无技术字段。
    if (inDrawer) {
      const statusText = saving
        ? '保存中…'
        : error
          ? error
          : saved
            ? '已保存'
            : dirty
              ? '未保存'
              : null;
      return (
        <DetailPanelProp
          key={field.key}
          layout={layout}
          label={
            <span className="inline-flex items-center gap-1">
              {label}
              {field.required && <span className="text-status-danger">*</span>}
              {locked && (
                <span
                  className="inline-flex items-center text-accent"
                  title="该字段已人工锁定，AI 重解析不会覆盖"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                </span>
              )}
            </span>
          }
          htmlFor={`workspace-field-${field.key}`}
        >
          <div {...commitHandlers}>
            {control}
            {statusText && (
              <p
                className={`mt-0.5 text-meta ${error ? 'text-status-danger' : saved ? 'text-accent' : 'text-ink-muted'}`}
              >
                {statusText}
              </p>
            )}
          </div>
        </DetailPanelProp>
      );
    }

    return (
      <div
        key={field.key}
        className="group border-t border-line pt-4 first:border-t-0 first:pt-0"
        {...commitHandlers}
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <label
            htmlFor={`workspace-field-${field.key}`}
            className="flex items-center gap-1.5 text-meta font-medium text-ink-secondary"
          >
            {label}
            {field.required && <span className="text-red-500">*</span>}
            <span className="sg-subtle font-mono font-normal" title={`内部字段：${field.key}`}>
              {field.key}
            </span>
            {locked && (
              <span
                className="inline-flex items-center gap-0.5 text-meta font-normal text-accent"
                title="该字段已人工锁定，AI 重解析不会覆盖"
              >
                <Lock className="w-2.5 h-2.5" />
                已锁定
              </span>
            )}
          </label>
          <div className="flex items-center gap-2 text-meta tabular-nums">
            {hint && (
              <span className="rounded border border-line px-1.5 py-0.5 font-mono text-ink-muted">
                {hint}
              </span>
            )}
            {saving && <span className="text-ink-muted">保存中…</span>}
            {!saving && error && <span className="text-red-600 dark:text-red-400">{error}</span>}
            {!saving && !error && saved && (
              <span className="inline-flex items-center gap-0.5 text-accent">
                <Check className="w-2.5 h-2.5" />
                已保存
              </span>
            )}
            {!saving && !error && !saved && dirty && (
              <span className="text-ink-muted">未保存</span>
            )}
          </div>
        </div>
        {control}
      </div>
    );
  };

  const renderHero = () => {
    if (obj.spec_urn === SPEC_URNS.TODO) {
      const status = String(pendingHeroValue('status') ?? 'open');
      const done = status === 'done';
      // 取消是独立终态：与完成一样只提供「重新打开」，不再提示「完成」。
      const cancelled = status === 'cancelled';
      const closed = done || cancelled;
      const applyTodoStatus = (next: TodoStatus) => {
        setDrafts((prev) => ({ ...prev, status: next }));
        if (onSetTodoStatus) {
          void onSetTodoStatus(objRef.current, next);
        } else {
          setHeroValue('status', next);
        }
      };
      const toggleDone = () => {
        const next: TodoStatus = nextTodoStatusFromCheckbox(done ? 'done' : cancelled ? 'cancelled' : status);
        applyTodoStatus(next);
        // 任务侧联动：状态迁移时由核心 helper 统一写入/清理 started_at、completed_at、cancelled_at。
        if (!onSetTodoStatus) {
          setHeroValue('completed_at', next === 'done' ? new Date().toISOString() : null);
        }
      };
      const statusToggle = (
        <button
          type="button"
          aria-label={closed ? '重新打开待办' : '完成待办'}
          title={cancelled ? '已取消 · 重新打开' : closed ? '重新打开' : '完成'}
          onClick={toggleDone}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors ${
            done
              ? 'border-accent bg-accent-solid text-white dark:text-slate-950'
              : cancelled
                ? 'border-line-strong bg-surface-muted text-ink-muted hover:border-accent'
                : 'border-line-strong bg-surface hover:border-accent'
          }`}
        >
          {done && <Check className="w-4 h-4 stroke-[2.5]" />}
          {cancelled && <Ban className="w-3.5 h-3.5" aria-hidden="true" />}
        </button>
      );
      const statusSelect = (
        <select
          aria-label="待办状态"
          value={status}
          onChange={(e) => {
            const next = e.target.value as TodoStatus;
            applyTodoStatus(next);
            if (!onSetTodoStatus) {
              if (next === 'done') {
                setHeroValue('completed_at', new Date().toISOString());
              } else if (done) {
                setHeroValue('completed_at', null);
              }
            }
          }}
          className="rounded-md border border-line bg-surface px-2 py-1 text-meta text-ink focus:border-accent focus:outline-none"
        >
          {enumOptions('status').map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      );
      const priorityPicker = (
        <PriorityFlagPicker
          value={pendingHeroValue('priority')}
          onChange={(next) => setHeroValue('priority', next)}
        />
      );
      const dueInput = (
        <input
          type="datetime-local"
          aria-label="截止时间"
          value={isoToLocalInput(pendingHeroValue('due_at'))}
          onChange={(e) => setHeroValue('due_at', localInputToIso(e.target.value))}
          className="sg-detail-inline-field tabular-nums"
        />
      );
      const reminderInput = (
        <input
          type="datetime-local"
          aria-label="提醒时间"
          value={isoToLocalInput(pendingHeroValue('reminder_at'))}
          onChange={(e) => setHeroValue('reminder_at', localInputToIso(e.target.value))}
          className="sg-detail-inline-field tabular-nums"
        />
      );
      if (inDrawer) {
        return (
          <DetailPanelProps>
            <DetailPanelProp label="状态">
              <div className="flex flex-wrap items-center gap-2">
                {statusSelect}
                {priorityPicker}
              </div>
            </DetailPanelProp>
            {/* Item 107：两个日期短字段并排（label 上置），一屏更紧凑。 */}
            <div className="sg-detail-prop-grid">
              <DetailPanelProp label="截止" layout="stack">{dueInput}</DetailPanelProp>
              <DetailPanelProp label="提醒" layout="stack">{reminderInput}</DetailPanelProp>
            </div>
          </DetailPanelProps>
        );
      }
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {statusToggle}
            {statusSelect}
            {priorityPicker}
            <label className="flex items-center gap-1.5 text-meta text-ink-muted">
              截止
              <input
                type="datetime-local"
                value={isoToLocalInput(pendingHeroValue('due_at'))}
                onChange={(e) => setHeroValue('due_at', localInputToIso(e.target.value))}
                className="rounded-md border border-line bg-surface px-2 py-1 text-meta text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-meta text-ink-muted">
              提醒
              <input
                type="datetime-local"
                value={isoToLocalInput(pendingHeroValue('reminder_at'))}
                onChange={(e) => setHeroValue('reminder_at', localInputToIso(e.target.value))}
                className="rounded-md border border-line bg-surface px-2 py-1 text-meta text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>
            {typeof drafts.started_at === 'string' && drafts.started_at && (
              <span className="text-meta text-ink-muted tabular-nums">
                开始于 {formatFullTime(drafts.started_at)}
              </span>
            )}
            {typeof drafts.completed_at === 'string' && drafts.completed_at && (
              <span className="text-meta text-ink-muted tabular-nums">
                完成于 {formatFullTime(drafts.completed_at)}
              </span>
            )}
            {typeof drafts.cancelled_at === 'string' && drafts.cancelled_at && (
              <span className="text-meta text-ink-muted tabular-nums">
                取消于 {formatFullTime(drafts.cancelled_at)}
              </span>
            )}
          </div>
        </div>
      );
    }

    if (obj.spec_urn === SPEC_URNS.IDEA) {
      const status = String(pendingHeroValue('status') ?? 'spark');
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex overflow-hidden rounded-md border border-line">
            {IDEA_MATURITY_STEPS.map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => setHeroValue('status', step)}
                aria-pressed={status === step}
                className={`px-3 py-1.5 text-meta transition-colors ${
                  status === step
                    ? 'bg-accent-solid text-white dark:text-slate-950'
                    : 'bg-surface text-ink-secondary hover:bg-surface-muted'
                }`}
              >
                {MATURITY_STEP_LABELS[step]}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onPromoteIdeaToNote(obj)}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            孵化为笔记对象
          </button>
        </div>
      );
    }

    if (obj.spec_urn === SPEC_URNS.TASK) {
      const taskStatus = String(pendingHeroValue('status') ?? 'queued');
      return (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="任务状态"
            value={taskStatus}
            onChange={(e) => setHeroValue('status', e.target.value)}
            className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
          >
            {enumOptions('status').map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-meta text-ink-muted">
            权限
            <select
              aria-label="权限范围"
              value={String(pendingHeroValue('permission_scope') ?? '')}
              onChange={(e) => setHeroValue('permission_scope', e.target.value)}
              className="rounded-md border border-line bg-surface px-2 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
            >
              {enumOptions('permission_scope').map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          {taskStatus === 'awaiting_approval' && (
            <>
              {Array.isArray(obj.payload.approval_reasons) &&
                (obj.payload.approval_reasons as unknown[]).filter(
                  (line): line is string => typeof line === 'string' && line.trim().length > 0
                ).length > 0 && (
                  <ul
                    aria-label="授权原因"
                    className="basis-full space-y-1 rounded-md border border-status-warning/40 bg-status-warning/10 px-2.5 py-2 text-meta text-ink-secondary"
                  >
                    {(obj.payload.approval_reasons as unknown[])
                      .filter(
                        (line): line is string => typeof line === 'string' && line.trim().length > 0
                      )
                      .map((reason) => (
                        <li key={reason} className="flex items-start gap-1.5">
                          <span
                            aria-hidden="true"
                            className="mt-[3px] shrink-0 text-status-warning"
                          >
                            ●
                          </span>
                          <span>{reason}</span>
                        </li>
                      ))}
                  </ul>
                )}
              <button
                type="button"
                onClick={() => onApproveTask(obj)}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent-solid px-3 py-1.5 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                批准并继续执行
              </button>
              {onCancelTask && (
                <button
                  type="button"
                  onClick={() => onCancelTask(obj)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-meta font-medium text-ink-secondary transition-colors hover:border-status-danger/50 hover:text-status-danger"
                >
                  取消
                </button>
              )}
            </>
          )}
        </div>
      );
    }

    if (obj.spec_urn === SPEC_URNS.MEDIA) {
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="媒体类型"
              value={String(pendingHeroValue('media_kind') ?? 'photo')}
              onChange={(e) => setHeroValue('media_kind', e.target.value)}
              className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
            >
              {enumOptions('media_kind').map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <MediaPreview
            refs={drafts.media_refs}
            blobsById={blobsById}
            layout="stacked"
            onRemove={(blobId) => {
              const field = fieldByKey('media_refs');
              if (!field) return;
              const current = Array.isArray(draftsRef.current.media_refs)
                ? (draftsRef.current.media_refs as string[])
                : [];
              commitValue(field, current.filter((id) => id !== blobId));
            }}
          />
        </div>
      );
    }

    if (obj.spec_urn === SPEC_URNS.CLIP) {
      const sourceUrl =
        typeof drafts.source_url === 'string' ? drafts.source_url.trim() : '';
      const safeUrl = safeExternalUrl(sourceUrl);
      if (!sourceUrl || !safeUrl) return null;
      return (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-surface-muted px-3 py-1.5 text-meta text-accent hover:bg-accent-soft transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{sourceUrl}</span>
        </a>
      );
    }

    return null;
  };

  const readonlyValue = (field: SchemaField) => {
    const value = obj.payload[field.key];
    if (Array.isArray(value)) {
      return value.length === 0 ? '—' : `${value.length} 项`;
    }
    if (value === undefined || value === null || value === '') return '—';
    if (typeof value === 'object') return JSON.stringify(value);
    const text = String(value).replace(/\s+/g, ' ').trim();
    return text.length > 120 ? `${text.slice(0, 120)}…` : text;
  };

  // Item 107：抽屉字段排列 —— 短字段（状态/优先级/日期/数值/短文本）靠前并两列并排，
  // 长文（描述/要点）顺延其后，关键可填写字段不沉底。
  const isShortDrawerField = (field: SchemaField) =>
    field.key !== 'media_refs' &&
    ['enum', 'date', 'datetime', 'number', 'money', 'text'].includes(field.kind);
  const drawerFields = useMemo(() => {
    if (!inDrawer) return editableFields;
    const short: SchemaField[] = [];
    const rest: SchemaField[] = [];
    for (const field of editableFields) {
      if (isShortDrawerField(field)) short.push(field);
      else rest.push(field);
    }
    // 状态/优先级是用户最常填写的关键字段，提到最前；其余短字段保持原 schema 顺序
    //（开始/结束、全天/地点、提醒/采集 自然两两成对）。
    const rank = (field: SchemaField) =>
      field.key === 'status' || field.key === 'priority' ? 0 : 1;
    short.sort((a, b) => rank(a) - rank(b));
    return [...short, ...rest];
  }, [editableFields, inDrawer]);
  const renderDrawerFieldRows = (fields: SchemaField[]) => {
    const nodes: React.ReactNode[] = [];
    for (let i = 0; i < fields.length; i += 1) {
      const field = fields[i];
      const next = fields[i + 1];
      if (isShortDrawerField(field) && next && isShortDrawerField(next)) {
        nodes.push(
          <div key={`pair-${field.key}-${next.key}`} className="sg-detail-prop-grid">
            {renderField(field, 'stack')}
            {renderField(next, 'stack')}
          </div>
        );
        i += 1;
        continue;
      }
      nodes.push(renderField(field));
    }
    return nodes;
  };

  const titleField = fieldByKey('title');
  const hero = model.spec ? renderHero() : null;

  // Note content-first branch: body panel + title + derived line only.
  const isNote = obj.spec_urn === SPEC_URNS.NOTE && Boolean(model.spec);
  const noteBodyField = fieldByKey('content');
  const noteBody = typeof drafts.content === 'string' ? drafts.content : '';
  const noteRenderMode: NoteRenderMode = drafts.render_mode === 'plain' ? 'plain' : 'markdown';

  // Article header metadata (Notion / Obsidian / Wolai page structure).
  const noteStatus = typeof drafts.status === 'string' ? drafts.status : 'draft';
  const noteStatusLabel = NOTE_STATUS_LABELS[noteStatus] ?? NOTE_STATUS_LABELS.draft;
  const noteCategory = typeof drafts.category === 'string' ? drafts.category.trim() : '';
  const notePinned = typeof drafts.pinned_at === 'string' && drafts.pinned_at.length > 0;
  const noteTags = obj.tags ?? [];
  const noteAliases = Array.isArray(drafts.aliases)
    ? (drafts.aliases as unknown[]).filter(
        (item): item is string => typeof item === 'string' && Boolean(item.trim())
      )
    : [];
  const noteSummary = typeof drafts.summary === 'string' ? drafts.summary.trim() : '';
  const noteKeyPoints = Array.isArray(drafts.key_points)
    ? (drafts.key_points as unknown[]).filter(
        (item): item is string => typeof item === 'string' && Boolean(item.trim())
      )
    : [];
  const noteMediaRefs = Array.isArray(drafts.media_refs)
    ? (drafts.media_refs as unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
  const noteWords = countNoteWords(noteBody);
  const noteMinutes = estimateReadingMinutes(noteWords);
  const noteReviewedAt = typeof drafts.reviewed_at === 'string' ? drafts.reviewed_at : null;
  const noteLastEditedAt = typeof drafts.last_edited_at === 'string' ? drafts.last_edited_at : null;
  const noteCoverRef =
    typeof drafts.cover_ref === 'string' && drafts.cover_ref
      ? drafts.cover_ref
      : ((Array.isArray(drafts.media_refs) ? (drafts.media_refs as string[]) : []).find((id) =>
          blobsById[id]?.mime_type.startsWith('image/')
        ) ?? null);
  const noteCoverBlob = noteCoverRef ? blobsById[noteCoverRef] : undefined;

  // Item 89 v3：标题下 pinned 行 ≤3 项（状态点+文字 / 优先级 / 截止），12/16 同基线。
  const renderPinnedRow = () => {
    if (!inDrawer || obj.spec_urn !== SPEC_URNS.TODO) return null;
    const status = String(pendingHeroValue('status') ?? 'open');
    const statusLabel = enumOptions('status').find((opt) => opt.value === status)?.label ?? status;
    const dotClass =
      status === 'done'
        ? 'bg-status-success'
        : status === 'cancelled'
          ? 'bg-ink-muted'
          : status === 'in_progress'
            ? 'bg-status-info'
            : 'bg-status-warning';
    const dueAt = String(pendingHeroValue('due_at') ?? '');
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta leading-4 text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
          {statusLabel}
        </span>
        <PriorityFlagBadge priority={pendingHeroValue('priority')} />
        <span className="text-ink-muted tabular-nums">{dueAt ? formatShortTime(dueAt) : '无截止'}</span>
      </div>
    );
  };

  // Item 89 v3：抽屉底部 sticky 主操作（每屏唯一实心主 CTA）。
  const renderDrawerFooter = () => {
    if (!inDrawer || obj.spec_urn !== SPEC_URNS.TODO) return null;
    const status = String(pendingHeroValue('status') ?? 'open');
    const done = status === 'done';
    const cancelled = status === 'cancelled';
    const closed = done || cancelled;
    const applyStatus = (next: TodoStatus) => {
      setDrafts((prev) => ({ ...prev, status: next }));
      if (onSetTodoStatus) {
        void onSetTodoStatus(objRef.current, next);
      } else {
        setHeroValue('status', next);
        if (!onSetTodoStatus) {
          setHeroValue('completed_at', next === 'done' ? new Date().toISOString() : null);
        }
      }
    };
    const nextStatus = nextTodoStatusFromCheckbox(done ? 'done' : cancelled ? 'cancelled' : status);
    return (
      <DetailPanelStickyFooter>
        <button
          type="button"
          className="sg-detail-btn sg-detail-btn--primary"
          onClick={() => applyStatus(nextStatus)}
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {closed ? '重新打开' : '完成待办'}
        </button>
      </DetailPanelStickyFooter>
    );
  };

  return (
    <DetailScaffold
      backLabel={backLabel}
      onBack={onBack}
      objectId={obj.object_id}
      fullWidth
      contentClassName="space-y-4"
      actions={
        inDrawer ? (
          <>
            {onOpenMetadata && (
              <button
                type="button"
                data-detail-action="metadata"
                aria-label={metaPanelOpen ? '收起元数据' : '元数据'}
                title={metaPanelOpen ? '收起元数据' : '元数据'}
                aria-pressed={metaPanelOpen}
                onClick={onOpenMetadata}
                className="sg-detail-icon-btn"
              >
                <Database className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {onReparseObject && (obj.raw_entry_ids?.length ?? 0) > 0 && (
              <button
                type="button"
                data-detail-action="reparse"
                aria-label={reparseBusy ? '重新整理中' : '用 AI 重新整理'}
                title={reparseBusy ? '重新整理中…' : '用 AI 重新整理'}
                disabled={reparseBusy}
                onClick={() => onReparseObject(obj)}
                className="sg-detail-icon-btn disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${reparseBusy ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            )}
            {onDelete && !obj.deleted_at && (
              <>
                <button
                  ref={deleteBtnRef}
                  type="button"
                  data-detail-action="delete"
                  aria-label={`删除${getSpecLabel(obj.spec_urn)}`}
                  title={`删除${getSpecLabel(obj.spec_urn)}`}
                  aria-haspopup="menu"
                  aria-expanded={deleteConfirmOpen}
                  onClick={() => setDeleteConfirmOpen(true)}
                  className="sg-detail-icon-btn sg-detail-icon-btn--danger"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <Popover
                  open={deleteConfirmOpen}
                  onClose={() => setDeleteConfirmOpen(false)}
                  anchorRef={deleteBtnRef}
                  side="bottom"
                  align="end"
                  className="sg-popover sg-detail-menu"
                  ariaLabel="确认删除"
                  dataAttributes={{ 'data-detail-delete-confirm': '' }}
                >
                  <div className="space-y-2 p-1">
                    <p className="text-meta leading-5 text-ink">
                      删除{getSpecLabel(obj.spec_urn)}？30 秒内可撤销，也可在回收站恢复。
                    </p>
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        className="sg-detail-btn sg-detail-btn--ghost"
                        onClick={() => setDeleteConfirmOpen(false)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="sg-detail-btn sg-detail-btn--danger"
                        onClick={() => {
                          setDeleteConfirmOpen(false);
                          void onDelete(obj);
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </Popover>
              </>
            )}
          </>
        ) : (
        <>
          {onReparseObject && (obj.raw_entry_ids?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => onReparseObject(obj)}
              disabled={reparseBusy}
              title="用最新助理提示词重新解析该对象的原始输入（合并到本对象，不新建重复对象）"
              className="sg-detail-btn disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${reparseBusy ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {reparseBusy ? '重新整理中…' : '用 AI 重新整理'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenMetadata}
            aria-expanded={metaPanelOpen}
            className={`sg-detail-btn ${metaPanelOpen ? 'border-accent/50 bg-accent-soft text-accent' : ''}`}
          >
            <Database className="w-3.5 h-3.5" />
            {metaPanelOpen ? '收起元数据' : '元数据'}
          </button>
          {/* P2-9：删除改为立即执行——不再先弹「确认删除」，改由 30s 内的结果条
              「拒绝」（同一 UndoBatch 整批回滚）与「回收站」兜底，少一次确认点击。 */}
          {onDelete && !obj.deleted_at && !inDrawer && (
            <button
              type="button"
              onClick={() => void onDelete(obj)}
              className="sg-detail-btn sg-detail-btn--danger"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              删除
            </button>
          )}
          {!isNote && !inDrawer && (
            <span className="text-meta text-ink-muted tabular-nums">
              {formatFullTime(obj.updated_at)} · {opCount} 条操作
            </span>
          )}
        </>
        )
      }
    >
      {isNote ? (
        <article
          className={`mx-auto w-full text-left transition-[max-width] duration-200 ${
            noteMode === 'edit' ? 'max-w-6xl' : 'max-w-[72ch]'
          }`}
        >
          <div className="space-y-4">
            {noteCoverBlob?.data_url && (
              <div className="overflow-hidden rounded-lg border border-line bg-surface-muted">
                <img
                  src={noteCoverBlob.data_url}
                  alt={noteCoverBlob.filename || getObjectTitle(obj)}
                  referrerPolicy="no-referrer"
                  className="max-h-[300px] w-full object-cover"
                />
              </div>
            )}

            <header data-detail-note-header className="space-y-3 sm:space-y-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-muted">
                {noteCategory && (
                  <span className="hidden items-center gap-1 md:inline-flex">
                    <Folder className="w-3 h-3" />
                    {noteCategory}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  {notePinned && <Pin className="w-3 h-3 text-accent" aria-label="已置顶" />}
                  {noteStatusLabel}
                </span>
                <TagList tags={noteTags} aiTags={aiTagsOfObject(obj)} max={6} />
                {noteAliases.length > 0 && (
                  <span className="hidden md:inline">又名 {noteAliases.join(' / ')}</span>
                )}
              </div>

              {titleField ? (
                <div
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit(titleField);
                  }}
                >
                  <input
                    id="workspace-title"
                    aria-label="笔记标题"
                    value={typeof drafts.title === 'string' ? drafts.title : ''}
                    placeholder="未命名笔记"
                    onChange={(e) => changeField(titleField, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                    }}
                    className="w-full border-b border-transparent bg-transparent pb-1 font-display text-display font-semibold tracking-tight text-ink placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none sm:text-display"
                  />
                  {(errors.title || savingKeys.includes('title')) && (
                    <p className="mt-1 text-meta text-red-600 dark:text-red-400">
                      {errors.title || '保存中…'}
                    </p>
                  )}
                </div>
              ) : (
                <h1 className="font-display text-display font-semibold tracking-tight text-ink sm:text-display">
                  {getObjectTitle(obj)}
                </h1>
              )}

              {noteSummary && (
                // D-6.4 字体层级：正文主 13–14px（原 15/16px 超层）。
                <p className="text-title text-ink-secondary">{noteSummary}</p>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta tabular-nums text-ink-muted">
                <span>
                  {noteWords} 字 · 约 {noteMinutes} 分钟
                </span>
                <span>更新于 {formatFullTime(obj.updated_at)}</span>
                <span className="hidden md:inline">创建于 {formatFullTime(obj.created_at)}</span>
                {noteReviewedAt && <span className="hidden md:inline">回看于 {formatFullTime(noteReviewedAt)}</span>}
                {noteLastEditedAt && <span className="hidden md:inline">最近编辑 {formatFullTime(noteLastEditedAt)}</span>}
              </div>
            </header>

            <div className="h-px bg-line" aria-hidden="true" />

            {noteBodyField && (
              <NoteBodyPanel
                value={noteBody}
                onChange={(value) => changeField(noteBodyField, value)}
                onCommit={() => commit(noteBodyField)}
                renderMode={noteRenderMode}
                blobsById={blobsById}
                saving={savingKeys.includes(noteBodyField.key)}
                error={errors[noteBodyField.key]}
                saved={savedKey === noteBodyField.key}
                dirty={!valuesEqual(drafts.content, obj.payload.content)}
                mode={noteMode}
                onModeChange={(next) => {
                  setNoteMode(next);
                  if (next === 'edit' && tocOpen) onCloseToc?.();
                }}
                tocOpen={tocOpen}
                onOpenToc={onOpenToc}
                onCloseToc={onCloseToc}
              />
            )}

            {(noteKeyPoints.length > 0 || noteMediaRefs.length > 0 || readonlyFields.length > 0) && (
              <details className="group border-t border-line pt-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-meta font-medium text-ink-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    附录
                    <span className="font-normal tabular-nums text-ink-muted">
                      {[
                        noteKeyPoints.length > 0 ? `关键要点 ${noteKeyPoints.length}` : null,
                        noteMediaRefs.length > 0 ? `附件 ${noteMediaRefs.length}` : null,
                        readonlyFields.length > 0 ? `协议字段 ${readonlyFields.length}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-4 space-y-5">
                  {noteKeyPoints.length > 0 && (
                    <section className="space-y-2">
                      <h4 className="text-meta font-semibold uppercase tracking-wide text-ink-muted">
                        关键要点
                      </h4>
                      <ol className="list-decimal space-y-1.5 pl-5 text-title text-ink-secondary marker:text-ink-muted">
                        {noteKeyPoints.map((point, idx) => (
                          <li key={`${idx}-${point}`}>{point}</li>
                        ))}
                      </ol>
                    </section>
                  )}

                  {noteMediaRefs.length > 0 && (
                    <section className="space-y-2">
                      <h4 className="text-meta font-semibold uppercase tracking-wide text-ink-muted">
                        附件
                      </h4>
                      <MediaPreview refs={noteMediaRefs} blobsById={blobsById} />
                    </section>
                  )}

                  {readonlyFields.length > 0 && (
                    <section className="space-y-2">
                      <h4 className="text-meta font-semibold uppercase tracking-wide text-ink-muted">
                        协议字段（只读）
                      </h4>
                      <dl className="divide-y divide-line/60 rounded-lg border border-line/70 bg-surface px-3">
                        {readonlyFields.map((field) => (
                          <div key={field.key} className="grid grid-cols-[110px_1fr] gap-3 py-2">
                            <dt className="text-meta text-ink-muted">
                              {field.label}
                              <span className="ml-1.5 sg-subtle font-mono">{field.key}</span>
                            </dt>
                            <dd className="min-w-0 break-words text-meta leading-5 text-ink-secondary">
                              {obj.field_locks[field.path]?.locked_by === 'human' ? (
                                <span className="text-ink-muted">（已人工锁定）</span>
                              ) : null}
                              {readonlyValue(field)}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  )}
                </div>
              </details>
            )}
          </div>
        </article>
      ) : (
        <DetailPanelBody>
          <header className="space-y-2">
            {!inDrawer && (
              <div className="flex flex-wrap items-center gap-2 text-meta text-ink-muted">
                <span className="rounded-full border border-line px-2 py-0.5 font-medium text-ink-secondary">
                  {getSpecLabel(obj.spec_urn)}
                </span>
                <span className="font-mono">v{obj.schema_version}</span>
              </div>
            )}

            {titleField ? (
              <div
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit(titleField);
                }}
              >
                <input
                  id="workspace-title"
                  aria-label="标题"
                  value={typeof drafts.title === 'string' ? drafts.title : ''}
                  placeholder="未命名"
                  onChange={(e) => changeField(titleField, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  className={`w-full border-b border-transparent bg-transparent placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none ${
                    inDrawer
                      ? 'sg-detail-panel__title pb-0.5'
                      : 'pb-1 font-display text-display font-semibold tracking-tight text-ink'
                  }`}
                />
                {(errors.title || savingKeys.includes('title')) && (
                  <p className="mt-1 text-meta text-status-danger">
                    {errors.title || '保存中…'}
                  </p>
                )}
              </div>
            ) : (
              <h1
                className={
                  inDrawer
                    ? 'sg-detail-panel__title'
                    : 'font-display text-display font-semibold tracking-tight text-ink'
                }
              >
                {getObjectTitle(obj)}
              </h1>
            )}

            <TagEditor
              tags={obj.tags ?? []}
              aiTags={aiTagsOfObject(obj)}
              onCommit={handleTags}
              onConfirmAI={onConfirmAITags ? () => void onConfirmAITags(obj) : undefined}
            />
            {tagsBusy && <p className="sg-detail-panel__meta">标签同步中…</p>}
            {obj.spec_urn === SPEC_URNS.CONTACT && (
              <ContactAvatarEditor
                obj={obj}
                blobsById={blobsById}
                onUploadBlob={onUploadBlob}
                onSaveRef={(blobId) => onSaveField(obj, 'payload.avatar_ref', blobId)}
              />
            )}
            {renderPinnedRow()}
          </header>

          {!model.spec && (
            <DetailPanelSection title="扩展协议">
              <div className="space-y-2 rounded-lg border border-dashed border-line-strong bg-surface-muted p-3 text-meta leading-5 text-ink-secondary">
                <p>
                  未注册的扩展协议（{obj.spec_urn}），当前视图按只读降级渲染，所有未知字段原样保留。
                </p>
                <pre className="overflow-x-auto font-mono text-meta text-ink">
                  {JSON.stringify(obj.payload, null, 2)}
                </pre>
              </div>
            </DetailPanelSection>
          )}

          {hero &&
            (inDrawer ? (
              <DetailPanelSection
                title="状态与属性"
                icon={<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {hero}
              </DetailPanelSection>
            ) : (
              <div className="space-y-3">{hero}</div>
            ))}

          {(obj.spec_urn === SPEC_URNS.TODO || obj.spec_urn === SPEC_URNS.EVENT) && (
            <RecurrenceSummary
              payload={obj.payload}
              onSaveRule={
                onSaveField
                  ? (rule) => (rule === null ? onSaveField(obj, 'payload.recurrence_rule', null) : onSaveField(obj, 'payload.recurrence_rule', rule))
                  : undefined
              }
            />
          )}

          {obj.spec_urn === SPEC_URNS.CONTACT && (
            <ContactEventsSection
              contactId={obj.object_id}
              relations={relations ?? []}
              events={events ?? []}
              onOpenObjectById={onOpenObjectById}
            />
          )}

          {model.spec && drawerFields.length > 0 &&
            (inDrawer ? (
              <DetailPanelSection
                title="属性"
                divided
                icon={<ListChecks className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                <DetailPanelProps>{renderDrawerFieldRows(drawerFields)}</DetailPanelProps>
              </DetailPanelSection>
            ) : (
              <div className="space-y-5">{editableFields.map((field) => renderField(field))}</div>
            ))}

          {obj.spec_urn === SPEC_URNS.EVENT && (
            <EventAttendeeSection
              eventId={obj.object_id}
              relations={relations ?? []}
              contacts={contacts ?? []}
              blobsById={blobsById}
              onSetAttendees={onSetEventAttendees}
              onOpenObjectById={onOpenObjectById}
            />
          )}

          {model.spec && readonlyFields.length > 0 && !inDrawer && (
            <section className="space-y-2 border-t border-line pt-4">
              <h4 className="text-meta font-semibold uppercase tracking-wide text-ink-muted">
                自动生成与协议字段（只读）
              </h4>
              <dl className="divide-y divide-line/70 rounded-md border border-line bg-canvas px-3">
                {readonlyFields.map((field) => (
                  <div key={field.key} className="grid grid-cols-[110px_1fr] gap-3 py-2">
                    <dt className="text-meta text-ink-muted">
                      {field.label}
                      <span className="ml-1.5 sg-subtle font-mono">{field.key}</span>
                    </dt>
                    <dd className="min-w-0 text-meta leading-5 text-ink-secondary break-words">
                      {obj.field_locks[field.path]?.locked_by === 'human' ? (
                        <span className="text-ink-muted">（已人工锁定）</span>
                      ) : null}
                      {readonlyValue(field)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {renderDrawerFooter()}
        </DetailPanelBody>
      )}

      {obj.deleted_at && (
        <p className="text-meta text-ink-muted">该对象已软删除（{formatFullTime(obj.deleted_at)}）。</p>
      )}

      {isNote && tocOpen && (
        <ArticleInfoPanel
          obj={obj}
          blobsById={blobsById}
          markdown={noteBody}
          onClose={() => onCloseToc?.()}
          onOpenMetadata={() => {
            onCloseToc?.();
            onOpenMetadata();
          }}
        />
      )}
    </DetailScaffold>
  );
}
