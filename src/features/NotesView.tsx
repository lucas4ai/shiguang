import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid, Pin, Rows3 } from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type NoteStatus, type ShiguangObject } from '@shiguang/core';
import { formatShortTime, getObjectTitle, NOTE_STATUS_LABELS } from '../utils/format';
import { CountLine } from '../components/shared/HeaderStrip';
import { EmptyState } from '../components/shared/EmptyState';
import { ListTools } from '../components/shared/ListTools';
import { SortSelect } from '../components/shared/SortSelect';
import { SearchInput, filterByQuery } from '../components/shared/SearchInput';
import { ViewSwitcher } from '../components/shared/ViewSwitcher';
import { CategoryChip, ObjectTable, StatusCell, TagChips, type ObjectTableColumn } from '../components/shared';
import { DENSITY } from '../design';
import type { ObjectViewOption } from '../design/useObjectView';
import {
  NOTE_SORT_OPTIONS,
  collectNoteFacets,
  filterAndSortNotes,
  getNoteMeta,
  loadNoteSort,
  loadNoteViewMode,
  saveNoteSort,
  saveNoteViewMode,
  type NoteMeta,
  type NoteSortKey,
  type NoteViewMode,
} from '../utils/noteViews';

export interface NotesViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
}

/** P2-4 表格砍被对象 UI 反馈 R6 否决：列表视图恢复为多列表格（状态/分类/标题/摘要/标签/字数/更新时间）。 */
const NOTE_VIEWS: readonly ObjectViewOption<NoteViewMode>[] = [
  { id: 'card', label: '卡片', icon: LayoutGrid },
  { id: 'list', label: '列表', icon: Rows3 },
];

const NOTE_STATUS_BADGE: Record<NoteStatus, string> = {
  draft: 'border-line text-ink-muted',
  writing: 'border-accent/50 bg-accent-soft text-accent',
  done: 'border-line-strong bg-surface-muted text-ink-secondary',
  archived: 'border-line text-ink-muted opacity-80',
};

function NoteStatusBadge({ status }: { status: NoteStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[11px] leading-none ${
        NOTE_STATUS_BADGE[status] ?? NOTE_STATUS_BADGE.draft
      }`}
      title={`整理状态：${NOTE_STATUS_LABELS[status] ?? NOTE_STATUS_LABELS.draft}`}
    >
      {NOTE_STATUS_LABELS[status] ?? NOTE_STATUS_LABELS.draft}
    </span>
  );
}

function TagList({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-ink-muted">
      {tags.map((tag) => (
        <span key={tag} className="whitespace-nowrap text-ink-secondary">
          #{tag}
        </span>
      ))}
    </span>
  );
}

function resolveCover(
  meta: NoteMeta,
  blobsById: Record<string, BlobRecord>
): BlobRecord | undefined {
  const candidates = [meta.coverRef, ...meta.mediaRefs].filter(
    (ref): ref is string => Boolean(ref)
  );
  for (const ref of candidates) {
    const blob = blobsById[ref];
    if (blob?.data_url && blob.mime_type.startsWith('image/')) return blob;
  }
  return undefined;
}

function EmptyFiltered({ onReset }: { onReset: () => void }) {
  return (
    <EmptyState
      title="没有符合筛选条件的笔记"
      description="清除筛选条件看看全部。"
      action={
        <button type="button" onClick={onReset} className="text-xs text-accent hover:underline">
          清除筛选条件
        </button>
      }
    />
  );
}

/**
 * Multi-view note browser modeled after Obsidian Bases / Notion databases:
 * card gallery, compact list and metadata table, with category/tag filters,
 * sorting and pinned-first ordering.
 */
export function NotesView({ objects, blobsById, onSelect }: NotesViewProps) {
  const [viewMode, setViewMode] = useState<NoteViewMode>(loadNoteViewMode);
  const [sort, setSort] = useState<NoteSortKey>(loadNoteSort);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    saveNoteViewMode(viewMode);
  }, [viewMode]);

  useEffect(() => {
    saveNoteSort(sort);
  }, [sort]);

  const noteObjects = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.NOTE),
    [objects]
  );
  const facets = useMemo(() => collectNoteFacets(noteObjects), [noteObjects]);

  // Drop stale filters when notes/categories change.
  useEffect(() => {
    if (categoryFilter !== 'all' && !facets.categories.some((c) => c.value === categoryFilter)) {
      setCategoryFilter('all');
    }
  }, [categoryFilter, facets.categories]);

  useEffect(() => {
    if (tagFilter !== 'all' && !facets.tags.some((t) => t.value === tagFilter)) {
      setTagFilter('all');
    }
  }, [tagFilter, facets.tags]);

  const notes = useMemo(() => {
    const filtered = filterAndSortNotes(noteObjects, {
      sort,
      category: categoryFilter,
      tag: tagFilter,
    });
    // 页内搜索（P2-3）：只过滤本页列表（标题 / 摘要 / 分类 / 标签）。
    return [
      ...filterByQuery(filtered, searchQuery, (obj) => {
        const meta = getNoteMeta(obj);
        return [getObjectTitle(obj), meta.preview, meta.category, meta.tags.join(' ')].join(' ');
      }),
    ];
  }, [noteObjects, sort, categoryFilter, tagFilter, searchQuery]);

  const hasActiveFilter = categoryFilter !== 'all' || tagFilter !== 'all';
  const resetFilters = () => {
    setCategoryFilter('all');
    setTagFilter('all');
  };

  const renderCard = (obj: ShiguangObject) => {
    const meta = getNoteMeta(obj);
    const cover = resolveCover(meta, blobsById);
    return (
      <article
        key={obj.object_id}
        data-object-row={obj.object_id}
        role="button"
        tabIndex={0}
        aria-label={`打开笔记「${getObjectTitle(obj)}」`}
        onClick={() => onSelect(obj)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(obj);
          }
        }}
        className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {cover?.data_url && (
          <div className="h-28 shrink-0 overflow-hidden border-b border-line bg-surface-muted">
            <img
              src={cover.data_url}
              alt={cover.filename || getObjectTitle(obj)}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        )}
        <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-ink-muted">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              {meta.isPinned && <Pin className="w-3 h-3 shrink-0 text-accent" aria-label="已置顶" />}
              <NoteStatusBadge status={meta.status} />
              {meta.category && (
                <span className="truncate rounded-full border border-line px-1.5 py-0.5 leading-none text-ink-secondary">
                  {meta.category}
                </span>
              )}
            </span>
            <span className="shrink-0">{formatShortTime(meta.updatedAt)}</span>
          </div>

          <h3 className="line-clamp-2 font-display text-[13px] sm:text-[14px] font-semibold leading-snug text-ink">
            {getObjectTitle(obj)}
          </h3>

          {meta.preview && (
            // D-6.4 信息密度：正文预览两行封顶，完整内容进详情页。
            <p className="line-clamp-2 text-[13px] leading-5 text-ink-secondary">{meta.preview}</p>
          )}

          {meta.aliases.length > 0 && (
            <p className="truncate text-[11px] text-ink-muted">别名：{meta.aliases.join(' / ')}</p>
          )}

          <div className="mt-auto space-y-1.5 pt-1">
            {meta.tags.length > 0 && <TagList tags={meta.tags} />}
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-ink-muted">
              <span>
                {meta.wordCount} 字 · 约 {meta.readingMinutes} 分钟
              </span>
              {meta.reviewedAt && <span>回看 {formatShortTime(meta.reviewedAt)}</span>}
            </div>
          </div>
        </div>
      </article>
    );
  };

  /** 笔记多列表格（对象 UI 反馈 R6）：状态 / 分类 / 标题 / 摘要 / 标签 / 字数 / 更新时间。 */
  const noteColumns: ReadonlyArray<ObjectTableColumn> = useMemo(
    () => [
      {
        label: '状态',
        render: (obj) => {
          const meta = getNoteMeta(obj);
          return <StatusCell specUrn={SPEC_URNS.NOTE} status={meta.status} />;
        },
      },
      {
        label: '分类',
        render: (obj) => {
          const meta = getNoteMeta(obj);
          return meta.category ? (
            <CategoryChip>{meta.category}</CategoryChip>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        label: '标题',
        render: (obj) => {
          const meta = getNoteMeta(obj);
          return (
            <span className="flex min-w-0 items-center gap-1.5">
              {meta.isPinned && <Pin className="h-3 w-3 shrink-0 text-accent" aria-label="已置顶" />}
              <span
                className="min-w-0 truncate font-medium text-ink"
                title={getObjectTitle(obj)}
              >
                {getObjectTitle(obj)}
              </span>
            </span>
          );
        },
      },
      {
        label: '摘要',
        render: (obj) => {
          const meta = getNoteMeta(obj);
          return meta.preview ? (
            <span className="line-clamp-1 text-ink-secondary/90" title={meta.preview.slice(0, 200)}>
              {meta.preview.slice(0, 60)}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        label: '标签',
        render: (obj) => <TagChips tags={getNoteMeta(obj).tags} max={2} />,
      },
      {
        label: '字数',
        render: (obj) => (
          <span className="whitespace-nowrap tabular-nums text-[12px] text-ink-muted">
            {getNoteMeta(obj).wordCount}
          </span>
        ),
      },
      {
        label: '更新时间',
        render: (obj) => (
          <span className="whitespace-nowrap text-[12px] tabular-nums text-ink-muted">
            {formatShortTime(getNoteMeta(obj).updatedAt)}
          </span>
        ),
      },
    ],
    []
  );

  /** 手机端紧凑卡片降级（<md）。 */
  const mobileNoteCards = (
    <div className="space-y-1.5 md:hidden" data-note-table-cards>
      {notes.map((obj) => {
        const meta = getNoteMeta(obj);
        return (
          <button
            key={obj.object_id}
            type="button"
            data-object-row={obj.object_id}
            onClick={() => onSelect(obj)}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
          >
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                {getObjectTitle(obj)}
              </span>
              <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">
                {formatShortTime(meta.updatedAt)}
              </span>
            </span>
            {meta.preview && (
              <span className="mt-1 block truncate text-[12px] text-ink-secondary">
                {meta.preview.slice(0, 80)}
              </span>
            )}
            <span className="mt-1 flex items-center gap-1.5">
              <StatusCell specUrn={SPEC_URNS.NOTE} status={meta.status} />
              {meta.category && <CategoryChip>{meta.category}</CategoryChip>}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={DENSITY.sectionGap}>
      <ViewSwitcher
        views={NOTE_VIEWS}
        activeId={viewMode}
        onChange={setViewMode}
        ariaLabel="笔记视图切换"
        rightSlot={
          <ListTools
            name="note"
            search={
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                ariaLabel="在笔记中搜索"
                name="note"
                resultAnnouncement={`笔记：${notes.length} 篇`}
                onClear={() => setSearchQuery('')}
              />
            }
            sort={
              <SortSelect
                options={NOTE_SORT_OPTIONS}
                value={sort}
                onChange={setSort}
                ariaLabel="笔记排序方式"
                specUrn={SPEC_URNS.NOTE}
              />
            }
          />
        }
      />

      <CountLine
        total={noteObjects.length}
        shown={notes.length}
        unit="篇"
        extra={
          <span>
            {facets.categories.length} 个分类 · {facets.tags.length} 个标签
          </span>
        }
        onClearFilter={hasActiveFilter ? resetFilters : undefined}
        name="note"
      />

      {notes.length === 0 ? (
        <EmptyFiltered onReset={resetFilters} />
      ) : viewMode === 'card' ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{notes.map(renderCard)}</div>
      ) : (
        <>
          {mobileNoteCards}
          <ObjectTable
            name="note"
            columns={noteColumns}
            rows={notes}
            rowKey={(obj) => obj.object_id}
            onRowOpen={onSelect}
          />
        </>
      )}
    </div>
  );
}
