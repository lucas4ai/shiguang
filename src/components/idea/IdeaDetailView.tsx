import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Database,
  FolderOpen,
  Link2,
  ScrollText,
  Sparkles,
  TrendingUp,
 
} from 'lucide-react';
import {
  IDEA_MATURITY_LABELS,
  advanceIdeaMaturity,
  normalizeIdeaMaturity,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { MetaChip, StatusBadge, TagList } from '../shared';
import { DetailScaffold, useDetailPresentation } from '../shared/DetailScaffold';
import {
  DetailPanelActions,
  DetailPanelBody,
  DetailPanelFieldSection,
  DetailPanelProp,
  DetailPanelSection,
  DetailPanelStickyFooter,
  DetailTitleField,
} from '../shared/DetailPanel';
import { formatFullTime, getSpecLabel, getObjectTitle } from '../../utils/format';
import { aiTagsOfObject } from '../../utils/aiTags';
import { ideaMaturityTone } from './ideaMaturity';

export interface IdeaDetailViewProps {
  obj: ShiguangObject;
  /** 全量对象列表，用于解析关联对象的标题。 */
  objects: ShiguangObject[];
  /** 共享 relations store（关联对象统一走 relations，不再存 payload）。 */
  relations?: ObjectRelation[];
  onBack: () => void;
  /** 推进成熟度（spark→growing→ready，等价现有 handleAdvanceIdea）。 */
  onAdvanceIdea?: (obj: ShiguangObject) => void | Promise<void>;
  /** 显式设置成熟度（建议接 applyHumanFieldPatch(o, 'payload.status', next)）。 */
  onSetMaturity?: (obj: ShiguangObject, next: IdeaMaturity) => void | Promise<void>;
  /** 字段保存（同 ObjectWorkspace 的 onSaveField，例如 applyHumanFieldPatch）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  /** R13：一键确认 AI 标签（转为用户已确认标签）；缺省时不渲染确认入口。 */
  onConfirmAITags?: (obj: ShiguangObject) => void | Promise<void>;
  /** 孵化为笔记（等价现有 handlePromoteIdeaToNote）。 */
  onPromoteToNote?: (obj: ShiguangObject) => void | Promise<void>;
  /** 打开 App 层的元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
  /** 元数据面板是否已打开（三图标组的 aria-pressed / 文案）。 */
  metaPanelOpen?: boolean;
  /** 删除灵感（二次确认 popover 后触发）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理灵感（无 raw_entry_ids 时按钮保持可见但禁用）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
  /** 点击关联对象时跳转（可选）。 */
  onOpenObjectById?: (objectId: string) => void;
}

type FieldKey = 'title' | 'content' | 'trigger_context' | 'next_question' | 'reminder_at';

const FIELD_KEYS: readonly FieldKey[] = [
  'title',
  'content',
  'trigger_context',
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
  const hardBreaks = text.split('\n').length - 1;
  // 正文列宽 max-w-[72ch] 下中文约 34 字/行：按实际折行估算行数，
  // 不预留多余空行（避免短正文留下大段空白把后续卡片推得很远）。
  const wrapped = Math.ceil(text.length / 34);
  return Math.min(28, Math.max(2, hardBreaks + wrapped));
}

function FieldStatus({ pending, saved, dirty }: { pending: boolean; saved: boolean; dirty: boolean }) {
  if (pending) return <span className="text-meta text-ink-muted">保存中…</span>;
  if (saved) return <span className="text-label text-accent">已保存</span>;
  if (dirty) return <span className="text-meta text-ink-muted">未保存</span>;
  return null;
}

function IdeaTagEditor({
  tags,
  aiTags = [],
  readOnly,
  onCommit,
  onConfirmAI,
}: {
  tags: string[];
  /** AI 打的标签：虚线 + AI 小标识，可一键确认或单独移除（与对象详情同一套）。 */
  aiTags?: string[];
  readOnly: boolean;
  onCommit: (next: string[]) => void;
  onConfirmAI?: () => void;
}) {
  const [draft, setDraft] = useState('');

  const commitDraft = () => {
    const value = draft.trim();
    if (!value) return;
    if (!tags.includes(value)) onCommit([...tags, value]);
    setDraft('');
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-ink-muted">
      <TagList
        tags={tags}
        aiTags={aiTags}
        max={12}
        onRemove={readOnly ? undefined : (tag) => onCommit(tags.filter((t) => t !== tag))}
      />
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
          className="w-24 rounded-md border border-dashed border-line-strong bg-transparent px-1.5 py-0.5 text-label text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
        />
      )}
      {!readOnly && aiTags.length > 0 && onConfirmAI && (
        <button
          type="button"
          onClick={onConfirmAI}
          title="把 AI 打的标签确认为自己的标签（改为实线普通标签）"
          className="rounded-full border border-line px-2 py-0.5 text-label font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          确认 AI 标签
        </button>
      )}
    </span>
  );
}

/**
 * 灵感详情页（Flomo 大字正文 + Bear 孵化 controls）:
 * content 大字排版为主角，触发场景（来源/场景统一字段）/ 下一步问题以灵感特有区块突出呈现，
 * status 阶梯按钮 + 推进按钮 + 归档/恢复 + 孵化为笔记。
 * 所有编辑通过 `onSaveField`（人工 SyncOp）落库；未接入时整页只读。
 */
export function IdeaDetailView({
  obj,
  objects,
  relations = [],
  onBack,
  onAdvanceIdea,
  onSetMaturity,
  onSaveField,
  onSaveTags,
  onConfirmAITags,
  onPromoteToNote,
  onOpenMetadata,
  metaPanelOpen = false,
  onDelete,
  onReparseObject,
  reparseBusy = false,
  onOpenObjectById,
}: IdeaDetailViewProps) {
  const inDrawer = useDetailPresentation() === 'drawer';
  const editable = Boolean(onSaveField);
  const status = normalizeIdeaMaturity(obj.payload.status);
  const nextMaturity = advanceIdeaMaturity(status);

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
    if ((key === 'title' || key === 'content') && !value.trim()) return; // required fields stay non-blank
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

  const relatedIds: string[] = [];
  const seenRelated = new Set<string>();
  for (const rel of relations) {
    const otherId = rel.src_id === obj.object_id ? rel.dst_id : rel.dst_id === obj.object_id ? rel.src_id : null;
    if (!otherId || otherId === obj.object_id || seenRelated.has(otherId)) continue;
    seenRelated.add(otherId);
    relatedIds.push(otherId);
  }
  const reminderValue = typeof obj.payload.reminder_at === 'string' ? obj.payload.reminder_at : null;
  const advanceLabel = status === 'spark' ? '推进至孵化中' : '标记为可立项';

  return (
    <DetailScaffold
      backLabel="返回灵感"
      onBack={onBack}
      objectId={obj.object_id}
      contentClassName="space-y-6"
      actions={
        inDrawer ? (
          <DetailPanelActions
            specLabel="灵感"
            metaPanelOpen={metaPanelOpen}
            onOpenMetadata={onOpenMetadata}
            onReparse={onReparseObject ? () => void onReparseObject(obj) : undefined}
            reparseBusy={reparseBusy}
            hasRawEntry={(obj.raw_entry_ids?.length ?? 0) > 0}
            onDelete={onDelete ? () => onDelete(obj) : undefined}
            deleted={Boolean(obj.deleted_at)}
          />
        ) : onOpenMetadata ? (
          <button type="button" onClick={onOpenMetadata} className="sg-detail-btn">
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            元数据
          </button>
        ) : null
      }
    >
      <DetailPanelBody>
      <article className="w-full text-left">
        {/* Header: status + timestamps + tags */}
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusBadge specUrn={obj.spec_urn} status={status} tone={ideaMaturityTone(status)} />
            {!inDrawer && (
              <span className="text-meta tabular-nums text-ink-muted">
                更新于 {formatFullTime(obj.updated_at)}
              </span>
            )}
          </div>

          {editable ? (
            <div>
              <label htmlFor="idea-detail-title" className="sr-only">
                灵感标题
              </label>
              {inDrawer ? (
                <DetailTitleField
                  id="idea-detail-title"
                  ariaLabel="灵感标题"
                  value={drafts.title}
                  placeholder="未命名灵感"
                  onChange={(next) => setDraft('title', next)}
                  onCommit={() => void commitField('title')}
                />
              ) : (
                <input
                  id="idea-detail-title"
                  value={drafts.title}
                  placeholder="未命名灵感"
                  onChange={(e) => setDraft('title', e.target.value)}
                  onBlur={() => void commitField('title')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  className="w-full border-b border-transparent bg-transparent pb-1 font-display text-display font-semibold text-ink placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none"
                />
              )}
              <div className="mt-0.5 h-4">
                <FieldStatus
                  pending={pendingKeys.includes('title')}
                  saved={savedKey === 'title'}
                  dirty={drafts.title !== payloadString(obj.payload, 'title')}
                />
              </div>
            </div>
          ) : (
            <h1 className={inDrawer ? 'sg-detail-panel__title' : 'font-display text-display font-semibold text-ink'}>
              {getObjectTitle(obj)}
            </h1>
          )}

          <IdeaTagEditor
            tags={obj.tags ?? []}
            aiTags={aiTagsOfObject(obj)}
            readOnly={!onSaveTags || tagsBusy}
            onCommit={(next) => void handleTags(next)}
            onConfirmAI={onConfirmAITags ? () => void onConfirmAITags(obj) : undefined}
          />
        </header>

        {/* 成熟度与推进操作：每屏唯一实心主 CTA = 推进；归档/孵化降为 ghost/次按钮。 */}
        <section aria-label="成熟度控制" className="flex flex-wrap items-center gap-1.5 sg-detail-section--divided pt-3">
          <div className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label="设置成熟度">
            {(['spark', 'growing', 'ready'] as const).map((step) => (
              <button
                key={step}
                type="button"
                aria-pressed={status === step}
                disabled={!onSetMaturity || status === step}
                onClick={() => onSetMaturity?.(obj, step)}
                className={`sg-detail-btn rounded-none border-0 disabled:cursor-default ${
                  status === step ? 'bg-accent-soft text-accent' : 'sg-detail-btn--ghost'
                }`}
              >
                {IDEA_MATURITY_LABELS[step]}
              </button>
            ))}
          </div>

          {status === 'archived' ? (
            <button
              type="button"
              disabled={!onSetMaturity}
              onClick={() => onSetMaturity?.(obj, 'spark')}
              className="sg-detail-btn sg-detail-btn--ghost disabled:opacity-50"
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
              className="sg-detail-btn sg-detail-btn--ghost disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              归档
            </button>
          )}

          {!inDrawer && nextMaturity && (
            <button
              type="button"
              disabled={!onAdvanceIdea && !onSetMaturity}
              onClick={handleAdvance}
              className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              {advanceLabel}
            </button>
          )}

          {onPromoteToNote && (
            <button
              type="button"
              onClick={() => void onPromoteToNote(obj)}
              className="sg-detail-btn"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              孵化为笔记
            </button>
          )}
        </section>

        {/* 灵感正文（特色分区：保留大字正文排版；Item 140 统一进 DetailPanelSection） */}
        <DetailPanelSection
          ariaLabel="灵感正文"
          divided
          icon={<ScrollText aria-hidden="true" />}
          title="灵感正文"
          actions={
            editable ? (
              <FieldStatus
                pending={pendingKeys.includes('content')}
                saved={savedKey === 'content'}
                dirty={drafts.content !== payloadString(obj.payload, 'content')}
              />
            ) : undefined
          }
        >
          {editable ? (
            <div onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commitField('content');
            }}>
              <label htmlFor="idea-detail-body" className="sr-only">
                灵感正文
              </label>
              <textarea
                id="idea-detail-body"
                value={drafts.content}
                rows={bodyRows(drafts.content)}
                placeholder="这条灵感是什么？随手写下来就走。"
                onChange={(e) => setDraft('content', e.target.value)}
                className="sg-detail-prose-field"
              />
            </div>
          ) : (
            <p className="sg-detail-prose whitespace-pre-line">
              {payloadString(obj.payload, 'content') || '（暂无内容）'}
            </p>
          )}
        </DetailPanelSection>

        {/* 属性字段行（Item 140 §23.1/§23.5）：触发场景 / 下一步问题 / 提醒时间，
            走 DetailPanelFieldSection（label 左置 76 · 行 min-h 32 · 拖拽手柄 · 持久化 shiguang_field_order_v1）。 */}
        <DetailPanelFieldSection
          title="属性"
          ariaLabel="灵感属性"
          divided
          icon={<Sparkles aria-hidden="true" />}
          specUrn={obj.spec_urn}
          fields={[
            {
              key: 'trigger_context',
              label: '触发场景',
              content: (
                <DetailPanelProp label="触发场景">
                  {editable ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={drafts.trigger_context}
                        placeholder="在什么时间 / 地点 / 由谁或何事触发时想到的？"
                        aria-label="触发场景"
                        onChange={(e) => setDraft('trigger_context', e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                        }}
                        onBlur={() => void commitField('trigger_context')}
                        className="sg-detail-inline-field text-ink-secondary"
                      />
                      <FieldStatus
                        pending={pendingKeys.includes('trigger_context')}
                        saved={savedKey === 'trigger_context'}
                        dirty={drafts.trigger_context !== payloadString(obj.payload, 'trigger_context')}
                      />
                    </div>
                  ) : (
                    <p className="sg-detail-prose">
                      {payloadString(obj.payload, 'trigger_context') || <span className="sg-detail-empty">—</span>}
                    </p>
                  )}
                </DetailPanelProp>
              ),
            },
            {
              key: 'next_question',
              label: '下一步问题',
              content: (
                <DetailPanelProp label="下一步问题">
                  {editable ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={drafts.next_question}
                        placeholder="要验证它，下一步该回答什么问题？"
                        aria-label="下一步问题"
                        onChange={(e) => setDraft('next_question', e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                        }}
                        onBlur={() => void commitField('next_question')}
                        className="sg-detail-inline-field font-medium"
                      />
                      <FieldStatus
                        pending={pendingKeys.includes('next_question')}
                        saved={savedKey === 'next_question'}
                        dirty={drafts.next_question !== payloadString(obj.payload, 'next_question')}
                      />
                    </div>
                  ) : (
                    <span className="font-medium">
                      {payloadString(obj.payload, 'next_question') || <span className="sg-detail-empty">—</span>}
                    </span>
                  )}
                </DetailPanelProp>
              ),
            },
            {
              key: 'reminder_at',
              label: '提醒时间',
              content: (
                <DetailPanelProp label="提醒时间">
                  {editable ? (
                    <input
                      id="idea-detail-reminder"
                      aria-label="提醒时间"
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
                      className="sg-detail-inline-field tabular-nums"
                    />
                  ) : reminderValue ? (
                    <span className="tabular-nums">{formatFullTime(reminderValue)}</span>
                  ) : (
                    <span className="sg-detail-empty">—</span>
                  )}
                </DetailPanelProp>
              ),
            },
          ]}
        />

        {/* 关联对象（共享 relations store） */}
        {relatedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-meta text-ink-muted">
              <Link2 className="w-3 h-3" aria-hidden="true" />
              关联对象
            </span>
            {relatedIds.map((id) => {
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

        {!inDrawer && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-meta text-ink-muted">
          <span className="tabular-nums">
            创建于 {formatFullTime(obj.created_at)} · 更新于 {formatFullTime(obj.updated_at)}
          </span>
        </footer>
        )}
      </article>
      {inDrawer && (nextMaturity || onPromoteToNote) && (
        <DetailPanelStickyFooter>
          {onPromoteToNote && (
            <button
              type="button"
              onClick={() => void onPromoteToNote(obj)}
              className="sg-detail-btn sg-detail-btn--ghost"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              孵化为笔记
            </button>
          )}
          {nextMaturity && (
            <button
              type="button"
              disabled={!onAdvanceIdea && !onSetMaturity}
              onClick={handleAdvance}
              className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              {advanceLabel}
            </button>
          )}
        </DetailPanelStickyFooter>
      )}
    </DetailPanelBody>
    </DetailScaffold>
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
