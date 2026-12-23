import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Archive,
  ArchiveRestore,
  Clock,
  Database,
  FolderOpen,
  HelpCircle,
  Link2,
  MapPin,
  RotateCcw,
  Sparkles,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import {
  IDEA_MATURITY_LABELS,
  advanceIdeaMaturity,
  normalizeIdeaMaturity,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import { MetaChip, StatusBadge } from '../shared';
import { formatFullTime, getSpecLabel, getObjectTitle } from '../../utils/format';
import { TYPE_SCALE } from '../../utils/typography';
import { ideaMaturityTone } from './ideaMaturity';

export interface IdeaDetailViewProps {
  obj: ShiguangObject;
  /** 全量对象列表，用于解析 linked_object_ids 的标题。 */
  objects: ShiguangObject[];
  onBack: () => void;
  /** 推进成熟度（spark→growing→ready，等价现有 handleAdvanceIdea）。 */
  onAdvanceIdea?: (obj: ShiguangObject) => void | Promise<void>;
  /** 显式设置成熟度（建议接 applyHumanFieldPatch(o, 'payload.maturity', next)）。 */
  onSetMaturity?: (obj: ShiguangObject, next: IdeaMaturity) => void | Promise<void>;
  /** 字段保存（同 ObjectWorkspace 的 onSaveField，例如 applyHumanFieldPatch）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  /** 孵化为笔记（等价现有 handlePromoteIdeaToNote）。 */
  onPromoteToNote?: (obj: ShiguangObject) => void | Promise<void>;
  /** 打开 App 层的元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
  /** 点击关联对象时跳转（可选）。 */
  onOpenObjectById?: (objectId: string) => void;
}

type FieldKey = 'title' | 'body' | 'trigger_context' | 'source_trigger' | 'next_question' | 'reminder_at';

const FIELD_KEYS: readonly FieldKey[] = [
  'title',
  'body',
  'trigger_context',
  'source_trigger',
  'next_question',
  'reminder_at',
];

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function payloadString(payload: Record<string, unknown>, key: FieldKey): string {
  const value = payload[key];
  return typeof value === 'string' ? value : '';
}

function bodyRows(text: string): number {
  const lines = text.split('\n').length;
  return Math.min(28, Math.max(4, lines + Math.ceil(text.length / 80)));
}

function FieldStatus({ pending, saved, dirty }: { pending: boolean; saved: boolean; dirty: boolean }) {
  if (pending) return <span className="text-[10px] text-ink-muted">保存中…</span>;
  if (saved) return <span className="text-[10px] text-accent">已保存</span>;
  if (dirty) return <span className="text-[10px] text-ink-muted">未保存</span>;
  return null;
}

function IdeaTagEditor({
  tags,
  readOnly,
  onCommit,
}: {
  tags: string[];
  readOnly: boolean;
  onCommit: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  const commitDraft = () => {
    const value = draft.trim();
    if (!value) return;
    if (!tags.includes(value)) onCommit([...tags, value]);
    setDraft('');
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-4 text-ink-muted">
      {tags.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-0.5 whitespace-nowrap text-ink-secondary">
          #{tag}
          {!readOnly && (
            <button
              type="button"
              aria-label={`移除标签 ${tag}`}
              onClick={() => onCommit(tags.filter((t) => t !== tag))}
              className="rounded p-0.5 text-ink-muted transition-colors hover:text-red-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
            >
              <X className="w-2.5 h-2.5" aria-hidden="true" />
            </button>
          )}
        </span>
      ))}
      {!readOnly && (
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commitDraft();
            }
          }}
          onBlur={commitDraft}
          placeholder="+ 标签"
          aria-label="添加标签"
          className="w-24 rounded-md border border-dashed border-line-strong bg-transparent px-1.5 py-0.5 text-[11px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
        />
      )}
    </span>
  );
}

/**
 * 灵感详情页（Flomo 大字正文 + Bear 孵化 controls）:
 * body 大字排版为主角，触发场景 / 触发来源 / 下一步问题以灵感特有区块突出呈现，
 * maturity 阶梯按钮 + 推进按钮 + 归档/恢复 + 孵化为笔记。
 * 所有编辑通过 `onSaveField`（人工 SyncOp）落库；未接入时整页只读。
 */
export function IdeaDetailView({
  obj,
  objects,
  onBack,
  onAdvanceIdea,
  onSetMaturity,
  onSaveField,
  onSaveTags,
  onPromoteToNote,
  onOpenMetadata,
  onOpenObjectById,
}: IdeaDetailViewProps) {
  const editable = Boolean(onSaveField);
  const maturity = normalizeIdeaMaturity(obj.payload.maturity);
  const nextMaturity = advanceIdeaMaturity(maturity);

  const payloadRef = useRef(obj.payload);
  const [drafts, setDrafts] = useState<Record<FieldKey, string>>(() =>
    Object.fromEntries(FIELD_KEYS.map((key) => [key, payloadString(obj.payload, key)])) as Record<FieldKey, string>
  );
  const [pendingKeys, setPendingKeys] = useState<FieldKey[]>([]);
  const [savedKey, setSavedKey] = useState<FieldKey | null>(null);
  const [tagsBusy, setTagsBusy] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  // Keep drafts in sync with refreshed objects, never clobbering a field the
  // user is still editing relative to the previous payload snapshot (same
  // contract as ObjectWorkspace). External updates (e.g. scope-handler appends)
  // flow into fields the user is not touching.
  useEffect(() => {
    const previous = payloadRef.current;
    payloadRef.current = obj.payload;
    setDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of FIELD_KEYS) {
        if (!valuesEqual(current[key], payloadString(previous, key))) continue; // user edited, keep draft
        const stored = payloadString(obj.payload, key);
        if (!valuesEqual(current[key], stored)) {
          next[key] = stored;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [obj.payload]);

  const commitField = async (key: FieldKey) => {
    if (!onSaveField) return;
    const value = drafts[key];
    const stored = payloadString(obj.payload, key);
    if (value === stored) return;
    if ((key === 'title' || key === 'body') && !value.trim()) return; // required fields stay non-blank
    setPendingKeys((keys) => (keys.includes(key) ? keys : [...keys, key]));
    try {
      if (key === 'reminder_at') {
        await onSaveField(obj, 'payload.reminder_at', value.trim() ? value.trim() : null);
      } else {
        await onSaveField(obj, `payload.${key}`, value);
      }
      setSavedKey(key);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSavedKey(null), 2200);
    } finally {
      setPendingKeys((keys) => keys.filter((k) => k !== key));
    }
  };

  const setDraft = (key: FieldKey, value: string) => setDrafts((prev) => ({ ...prev, [key]: value }));

  const handleAdvance = () => {
    if (onAdvanceIdea) {
      void onAdvanceIdea(obj);
      return;
    }
    if (onSetMaturity && nextMaturity) void onSetMaturity(obj, nextMaturity);
  };

  const handleTags = async (next: string[]) => {
    if (!onSaveTags) return;
    setTagsBusy(true);
    try {
      await onSaveTags(obj, next);
    } finally {
      setTagsBusy(false);
    }
  };

  const linkedIds = Array.isArray(obj.payload.linked_object_ids)
    ? (obj.payload.linked_object_ids as unknown[]).filter(
        (id): id is string => typeof id === 'string' && Boolean(id)
      )
    : [];
  const reminderValue = typeof obj.payload.reminder_at === 'string' ? obj.payload.reminder_at : null;
  const advanceLabel = maturity === 'spark' ? '推进至孵化中' : '标记为可立项';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          返回灵感
        </button>
        {onOpenMetadata && (
          <button
            type="button"
            onClick={onOpenMetadata}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            元数据
          </button>
        )}
      </div>

      <article className="mx-auto w-full max-w-[76ch] space-y-6">
        {/* Header: maturity + timestamps + tags */}
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusBadge specUrn={obj.spec_urn} status={maturity} tone={ideaMaturityTone(maturity)} />
            {reminderValue && (
              <MetaChip icon={Clock} tone="muted" title={`提醒 ${formatFullTime(reminderValue)}`}>
                提醒 {formatFullTime(reminderValue)}
              </MetaChip>
            )}
            <span className="text-[11px] leading-4 tabular-nums text-ink-muted">
              更新于 {formatFullTime(obj.updated_at)}
            </span>
          </div>

          {editable ? (
            <div onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commitField('title');
            }}>
              <label htmlFor="idea-detail-title" className="sr-only">
                灵感标题
              </label>
              <input
                id="idea-detail-title"
                value={drafts.title}
                placeholder="未命名灵感"
                onChange={(e) => setDraft('title', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                }}
                className="w-full border-b border-transparent bg-transparent pb-1 font-display text-2xl font-bold leading-tight tracking-tight text-ink placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none sm:text-[2rem]"
              />
              <div className="mt-0.5 h-4">
                <FieldStatus
                  pending={pendingKeys.includes('title')}
                  saved={savedKey === 'title'}
                  dirty={drafts.title !== payloadString(obj.payload, 'title')}
                />
              </div>
            </div>
          ) : (
            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-ink sm:text-[2rem]">
              {getObjectTitle(obj)}
            </h1>
          )}

          <IdeaTagEditor
            tags={obj.tags ?? []}
            readOnly={!onSaveTags || tagsBusy}
            onCommit={(next) => void handleTags(next)}
          />
        </header>

        {/* Maturity controls */}
        <section aria-label="成熟度控制" className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label="设置成熟度">
            {(['spark', 'growing', 'ready'] as const).map((step) => (
              <button
                key={step}
                type="button"
                aria-pressed={maturity === step}
                disabled={!onSetMaturity || maturity === step}
                onClick={() => onSetMaturity?.(obj, step)}
                className={`px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 disabled:cursor-default ${
                  maturity === step
                    ? 'bg-accent text-white dark:text-slate-950'
                    : 'bg-surface text-ink-secondary hover:bg-surface-muted disabled:hover:bg-surface'
                }`}
              >
                {IDEA_MATURITY_LABELS[step]}
              </button>
            ))}
          </div>

          {maturity === 'archived' ? (
            <button
              type="button"
              disabled={!onSetMaturity}
              onClick={() => onSetMaturity?.(obj, 'spark')}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />
              恢复为火花
            </button>
          ) : (
            <button
              type="button"
              disabled={!onSetMaturity}
              onClick={() => onSetMaturity?.(obj, 'archived')}
              title="归档后不再出现在默认孵化流中"
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              归档
            </button>
          )}

          {nextMaturity && (
            <button
              type="button"
              disabled={!onAdvanceIdea && !onSetMaturity}
              onClick={handleAdvance}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:text-slate-950"
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              {advanceLabel}
            </button>
          )}

          {onPromoteToNote && (
            <button
              type="button"
              onClick={() => void onPromoteToNote(obj)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              孵化为笔记
            </button>
          )}
        </section>

        {/* Body: the protagonist, large calm typography */}
        {editable ? (
          <div onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commitField('body');
          }}>
            <label htmlFor="idea-detail-body" className="sr-only">
              灵感正文
            </label>
            <textarea
              id="idea-detail-body"
              value={drafts.body}
              rows={bodyRows(drafts.body)}
              placeholder="这条灵感是什么？随手写下来就走。"
              onChange={(e) => setDraft('body', e.target.value)}
              className="w-full resize-none rounded-lg border border-transparent bg-transparent px-0 py-1 text-[15.5px] leading-8 text-ink placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:bg-surface focus:px-3 focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2">
              <FieldStatus
                pending={pendingKeys.includes('body')}
                saved={savedKey === 'body'}
                dirty={drafts.body !== payloadString(obj.payload, 'body')}
              />
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-line text-[15.5px] leading-8 text-ink">
            {payloadString(obj.payload, 'body') || '（暂无内容）'}
          </p>
        )}

        {/* 触发场景 + 触发来源：灵感特有的「什么时候想到的」 */}
        <section
          aria-label="触发场景"
          className="space-y-2.5 rounded-lg border border-line bg-surface-muted/60 px-3.5 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
              <MapPin className="w-3 h-3" aria-hidden="true" />
              触发场景
            </span>
            <FieldStatus
              pending={pendingKeys.includes('trigger_context')}
              saved={savedKey === 'trigger_context'}
              dirty={drafts.trigger_context !== payloadString(obj.payload, 'trigger_context')}
            />
          </div>
          {editable ? (
            <input
              value={drafts.trigger_context}
              placeholder="在什么时间 / 地点 / 正在做什么时想到的？"
              aria-label="触发场景"
              onChange={(e) => setDraft('trigger_context', e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
              }}
              onBlur={() => void commitField('trigger_context')}
              className="w-full rounded-md border border-transparent bg-transparent text-[13px] leading-6 text-ink-secondary placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:bg-surface focus:px-2 focus:outline-none"
            />
          ) : (
            <p className="text-[13px] leading-6 text-ink-secondary">
              {payloadString(obj.payload, 'trigger_context') || '—'}
            </p>
          )}

          {(editable || payloadString(obj.payload, 'source_trigger')) && (
            <div className="space-y-1 border-t border-line/70 pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
                  <User className="w-3 h-3" aria-hidden="true" />
                  触发来源
                </span>
                <FieldStatus
                  pending={pendingKeys.includes('source_trigger')}
                  saved={savedKey === 'source_trigger'}
                  dirty={drafts.source_trigger !== payloadString(obj.payload, 'source_trigger')}
                />
              </div>
              {editable ? (
                <input
                  value={drafts.source_trigger}
                  placeholder="由谁 / 何事 / 何物触发（可选）"
                  aria-label="触发来源"
                  onChange={(e) => setDraft('source_trigger', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  onBlur={() => void commitField('source_trigger')}
                  className="w-full rounded-md border border-transparent bg-transparent text-[12.5px] leading-6 text-ink-muted placeholder:text-ink-muted/70 transition-colors hover:border-line focus:border-accent focus:bg-surface focus:px-2 focus:outline-none"
                />
              ) : (
                <p className="text-[12.5px] leading-6 text-ink-muted">
                  {payloadString(obj.payload, 'source_trigger')}
                </p>
              )}
            </div>
          )}
        </section>

        {/* 下一步问题：把灵感推向验证的关键一问 */}
        <section
          aria-label="下一步问题"
          className="space-y-2 rounded-lg border border-accent/25 bg-accent-soft/70 px-3.5 py-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-accent">
              <HelpCircle className="w-3 h-3" aria-hidden="true" />
              下一步问题
            </span>
            <FieldStatus
              pending={pendingKeys.includes('next_question')}
              saved={savedKey === 'next_question'}
              dirty={drafts.next_question !== payloadString(obj.payload, 'next_question')}
            />
          </div>
          {editable ? (
            <input
              value={drafts.next_question}
              placeholder="要验证它，下一步该回答什么问题？"
              aria-label="下一步问题"
              onChange={(e) => setDraft('next_question', e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
              }}
              onBlur={() => void commitField('next_question')}
              className="w-full rounded-md border border-transparent bg-transparent text-[13.5px] font-medium leading-6 text-ink placeholder:text-ink-muted transition-colors hover:border-accent/40 focus:border-accent focus:bg-surface focus:px-2 focus:outline-none"
            />
          ) : (
            <p className="text-[13.5px] font-medium leading-6 text-ink">
              {payloadString(obj.payload, 'next_question') || '—'}
            </p>
          )}
        </section>

        {/* 提醒时间（可选编辑） */}
        {editable && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
            <Clock className="w-3 h-3" aria-hidden="true" />
            <label htmlFor="idea-detail-reminder" className="flex items-center gap-1.5">
              提醒
              <input
                id="idea-detail-reminder"
                type="datetime-local"
                value={toLocalInput(drafts.reminder_at)}
                onChange={(e) => {
                  const iso = localInputToIso(e.target.value);
                  setDraft('reminder_at', iso ?? '');
                  void (async () => {
                    if (!onSaveField) return;
                    await onSaveField(obj, 'payload.reminder_at', iso);
                    setSavedKey('reminder_at');
                    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
                    savedTimerRef.current = window.setTimeout(() => setSavedKey(null), 2200);
                  })();
                }}
                className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
              />
            </label>
          </div>
        )}

        {/* 关联对象（linked_object_ids） */}
        {linkedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] leading-4 text-ink-muted">
              <Link2 className="w-3 h-3" aria-hidden="true" />
              关联对象
            </span>
            {linkedIds.map((id) => {
              const linked = objects.find((o) => o.object_id === id);
              if (!linked) {
                return (
                  <MetaChip key={id} tone="muted" title={id}>
                    <span className="max-w-[180px] truncate font-mono">{id}</span>
                  </MetaChip>
                );
              }
              const label = `${getSpecLabel(linked.spec_urn)} · ${getObjectTitle(linked)}`;
              return onOpenObjectById ? (
                <MetaChip
                  key={id}
                  icon={FolderOpen}
                  label={`打开关联对象「${label}」`}
                  title={label}
                  onClick={() => onOpenObjectById(id)}
                >
                  <span className="max-w-[220px] truncate">{label}</span>
                </MetaChip>
              ) : (
                <MetaChip key={id} tone="muted" title={label}>
                  <span className="max-w-[220px] truncate">{label}</span>
                </MetaChip>
              );
            })}
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11px] text-ink-muted">
          <span className="tabular-nums">
            创建于 {formatFullTime(obj.created_at)} · 更新于 {formatFullTime(obj.updated_at)}
          </span>
          <span className="inline-flex items-center gap-1">
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            火花 → 孵化中 → 可立项
          </span>
        </footer>
      </article>
    </div>
  );
}

function toLocalInput(value: string): string {
  if (!value) return '';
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
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
