import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import { NOTE_STATUS_LABELS } from '../utils/format';

export interface NotePropertiesEditorProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  onSaveField: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  onSaveTags: (obj: ShiguangObject, tags: string[]) => Promise<void>;
}

const CONTROL_CLASS =
  'w-full rounded-md border border-line bg-canvas px-2 py-1 text-[11px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none';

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
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function splitList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[64px_1fr] items-start gap-2">
      <span className="pt-1 text-[11px] text-ink-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * Editable note metadata surface for the on-demand metadata panel. The note
 * content view stays free of metadata; every property (category, tags, status,
 * aliases, pinning, rendering mode, summary, key points, review/reminder and
 * attachments/cover) is managed here and persisted as human SyncOps on blur.
 */
export function NotePropertiesEditor({
  obj,
  blobsById,
  onSaveField,
  onSaveTags,
}: NotePropertiesEditorProps) {
  const isNote = obj.spec_urn === SPEC_URNS.NOTE;
  const p = obj.payload ?? {};
  const [error, setError] = useState<string | null>(null);

  const external = {
    category: typeof p.category === 'string' ? p.category : '',
    noteStatus: typeof p.status === 'string' ? p.status : 'draft',
    aliases: Array.isArray(p.aliases)
      ? (p.aliases as unknown[]).filter((item): item is string => typeof item === 'string')
      : [],
    tags: obj.tags ?? [],
    pinnedAt: typeof p.pinned_at === 'string' && p.pinned_at ? p.pinned_at : null,
    renderMode: p.render_mode === 'plain' ? 'plain' : 'markdown',
    summary: typeof p.summary === 'string' ? p.summary : '',
    keyPoints: Array.isArray(p.key_points) ? (p.key_points as string[]) : [],
    reviewedAt: typeof p.reviewed_at === 'string' ? p.reviewed_at : null,
    reminderAt: typeof p.reminder_at === 'string' ? p.reminder_at : null,
    coverRef: typeof p.cover_ref === 'string' && p.cover_ref ? p.cover_ref : '',
    mediaRefs: Array.isArray(p.media_refs) ? (p.media_refs as string[]) : [],
  };

  const [category, setCategory] = useState(external.category);
  const [aliasesRaw, setAliasesRaw] = useState(external.aliases.join('，'));
  const [tagsRaw, setTagsRaw] = useState(external.tags.join('，'));
  const [summary, setSummary] = useState(external.summary);
  const [keyPointsRaw, setKeyPointsRaw] = useState(external.keyPoints.join('\n'));

  useEffect(() => setCategory(external.category), [obj.object_id, external.category]);
  useEffect(() => setAliasesRaw(external.aliases.join('，')), [obj.object_id, external.aliases.join('|')]);
  useEffect(() => setTagsRaw(external.tags.join('，')), [obj.object_id, external.tags.join('|')]);
  useEffect(() => setSummary(external.summary), [obj.object_id, external.summary]);
  useEffect(() => setKeyPointsRaw(external.keyPoints.join('\n')), [obj.object_id, external.keyPoints.join('|')]);

  const save = async (run: () => Promise<void>) => {
    setError(null);
    try {
      await run();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    }
  };

  const commitCategory = () => {
    const next = category.trim();
    if (next === external.category) return;
    void save(() => onSaveField(obj, 'payload.category', next));
  };

  const commitAliases = () => {
    const next = splitList(aliasesRaw);
    if (JSON.stringify(next) === JSON.stringify(external.aliases)) return;
    setAliasesRaw(next.join('，'));
    void save(() => onSaveField(obj, 'payload.aliases', next));
  };

  const commitTags = () => {
    const next = splitList(tagsRaw);
    if (JSON.stringify(next) === JSON.stringify(external.tags)) return;
    setTagsRaw(next.join('，'));
    void save(() => onSaveTags(obj, next));
  };

  const commitSummary = () => {
    const next = summary.trim();
    if (next === external.summary) return;
    void save(() => onSaveField(obj, 'payload.summary', next));
  };

  const commitKeyPoints = () => {
    const next = keyPointsRaw
      .split('\n')
      .map((line) => line.replace(/^[-*]\s+/, '').trim())
      .filter(Boolean);
    if (JSON.stringify(next) === JSON.stringify(external.keyPoints)) return;
    setKeyPointsRaw(next.join('\n'));
    void save(() => onSaveField(obj, 'payload.key_points', next));
  };

  const removeMediaRef = (blobId: string) => {
    const next = external.mediaRefs.filter((id) => id !== blobId);
    void save(() => onSaveField(obj, 'payload.media_refs', next));
  };

  const imageBlobs = Object.values(blobsById).filter((blob) =>
    blob.mime_type?.startsWith('image/')
  );

  return (
    <div className="space-y-2.5">
      {!isNote && (
        <p className="text-[11px] text-ink-muted">仅笔记对象支持在此编辑属性。</p>
      )}

      <Row label="分类">
        <input
          type="text"
          aria-label="笔记分类"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          onBlur={commitCategory}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
          placeholder="例如：产品设计"
          className={CONTROL_CLASS}
        />
      </Row>

      <Row label="状态">
        <select
          aria-label="笔记整理状态"
          value={external.noteStatus}
          onChange={(e) =>
            void save(() => onSaveField(obj, 'payload.status', e.target.value))
          }
          className={CONTROL_CLASS}
        >
          {Object.entries(NOTE_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Row>

      <Row label="标签">
        <input
          type="text"
          aria-label="笔记标签"
          value={tagsRaw}
          onChange={(e) => setTagsRaw(e.target.value)}
          onBlur={commitTags}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
          placeholder="逗号分隔，例如：设计，规范"
          className={CONTROL_CLASS}
        />
      </Row>

      <Row label="别名">
        <input
          type="text"
          aria-label="笔记别名"
          value={aliasesRaw}
          onChange={(e) => setAliasesRaw(e.target.value)}
          onBlur={commitAliases}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
          placeholder="逗号分隔的别名"
          className={CONTROL_CLASS}
        />
      </Row>

      <Row label="置顶">
        <label className="inline-flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-ink-secondary">
          <input
            type="checkbox"
            checked={external.pinnedAt !== null}
            onChange={(e) =>
              void save(() =>
                onSaveField(obj, 'payload.pinned_at', e.target.checked ? new Date().toISOString() : null)
              )
            }
            className="h-3.5 w-3.5 accent-[var(--sg-accent)]"
          />
          {external.pinnedAt !== null ? '已置顶（列表优先）' : '未置顶'}
        </label>
      </Row>

      <Row label="渲染">
        <select
          aria-label="正文渲染模式"
          value={external.renderMode}
          onChange={(e) =>
            void save(() => onSaveField(obj, 'payload.render_mode', e.target.value))
          }
          className={CONTROL_CLASS}
        >
          <option value="markdown">Markdown 排版</option>
          <option value="plain">纯文本</option>
        </select>
      </Row>

      <Row label="摘要">
        <textarea
          aria-label="笔记摘要"
          rows={2}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          onBlur={commitSummary}
          placeholder="一句话摘要"
          className={`${CONTROL_CLASS} resize-y leading-relaxed`}
        />
      </Row>

      <Row label="要点">
        <textarea
          aria-label="关键要点"
          rows={3}
          value={keyPointsRaw}
          onChange={(e) => setKeyPointsRaw(e.target.value)}
          onBlur={commitKeyPoints}
          placeholder="每行一条关键要点"
          className={`${CONTROL_CLASS} resize-y leading-relaxed`}
        />
      </Row>

      <Row label="回看">
        <input
          type="datetime-local"
          aria-label="回看时间"
          value={isoToLocalInput(external.reviewedAt)}
          onChange={(e) =>
            void save(() =>
              onSaveField(obj, 'payload.reviewed_at', localInputToIso(e.target.value))
            )
          }
          className={`${CONTROL_CLASS} tabular-nums`}
        />
      </Row>

      <Row label="提醒">
        <input
          type="datetime-local"
          aria-label="提醒时间"
          value={isoToLocalInput(external.reminderAt)}
          onChange={(e) =>
            void save(() =>
              onSaveField(obj, 'payload.reminder_at', localInputToIso(e.target.value))
            )
          }
          className={`${CONTROL_CLASS} tabular-nums`}
        />
      </Row>

      <Row label="封面">
        <select
          aria-label="笔记封面"
          value={external.coverRef}
          onChange={(e) =>
            void save(() =>
              onSaveField(obj, 'payload.cover_ref', e.target.value || null)
            )
          }
          className={CONTROL_CLASS}
        >
          <option value="">无封面</option>
          {imageBlobs.map((blob) => (
            <option key={blob.blob_id} value={blob.blob_id}>
              {blob.filename || blob.blob_id}
            </option>
          ))}
        </select>
      </Row>

      <Row label="附件">
        {external.mediaRefs.length === 0 ? (
          <p className="pt-1 text-[11px] text-ink-muted">暂无附件</p>
        ) : (
          <ul className="space-y-1">
            {external.mediaRefs.map((refId) => {
              const blob = blobsById[refId];
              return (
                <li
                  key={refId}
                  className="flex items-center justify-between gap-2 rounded-md border border-line bg-canvas px-2 py-1 text-[11px]"
                >
                  <span className="min-w-0 truncate text-ink-secondary">
                    {blob?.filename || refId}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除附件 ${blob?.filename || refId}`}
                    onClick={() => removeMediaRef(refId)}
                    className="shrink-0 rounded p-0.5 text-ink-muted hover:text-red-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Row>

      {error && <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
