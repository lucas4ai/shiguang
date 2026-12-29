import { useEffect, useMemo, useState } from 'react';
import { FileText, LayoutGrid, Pin, Plus, Table2 } from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import { formatShortTime, getObjectTitle, NOTE_STATUS_LABELS } from '../utils/format';
import { EmptyState } from '../components/shared/EmptyState';
import { ListTools } from '../components/shared/ListTools';
import { ViewSwitcher } from '../components/shared/ViewSwitcher';
import { useObjectFilters } from '../components/shared/useObjectFilters';
import { SortSelect } from '../components/shared/SortSelect';
import { SearchInput, filterByQuery } from '../components/shared/SearchInput';
import { CategoryChip, ObjectPageShell, objectCountText, ObjectTable, StatusCell, TagChips, type ObjectTableColumn } from '../components/shared';
import { DENSITY, OBJECT_SPACING, useObjectView, type ObjectViewOption } from '../design';
import {
  NOTE_SORT_OPTIONS,
  collectNoteFacets,
  filterAndSortNotes,
  getNoteMeta,
  loadNoteSort,
  saveNoteSort,
  type NoteSortKey,
  type NoteMeta,
  type NoteViewMode,
} from '../utils/noteViews';

export interface NotesViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
}

const NOTE_VIEWS: readonly ObjectViewOption<NoteViewMode>[] = [
  { id: 'table', label: '表格', icon: Table2 },
  { id: 'card', label: '卡片', icon: LayoutGrid },
];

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

function EmptyFiltered({
  filtered,
  onReset,
}: {
  filtered: boolean;
  onReset: () => void;
}) {
  return (
    <EmptyState
      icon={FileText}
      title={filtered ? '没有符合筛选条件的笔记' : '还没有笔记'}
      description={filtered ? '清除筛选条件看看全部笔记。' : '点「新建笔记」或说一句话。'}
      action={
        filtered ? (
          <button type="button" onClick={onReset} className="text-meta text-accent hover:underline">
            清除筛选
          </button>
        ) : undefined
      }
    />
  );
}

/**
 * Multi-view note browser modeled after Obsidian Bases / Notion databases:
 * card gallery, compact list and metadata table, with category/tag filters,
 * sorting and pinned-first ordering.
 */
export function NotesView({ objects, blobsById, onSelect, onCreate }: NotesViewProps) {
  const [sort, setSort] = useState<NoteSortKey>(loadNoteSort);
  const { viewId, setViewId, animationKey } = useObjectView<NoteViewMode>(SPEC_URNS.NOTE, NOTE_VIEWS);
  const [searchQuery, setSearchQuery] = useState('');
  // R12：笔记表格视图 opt-in 行选择（TanStack rowSelection），清除选择通过 epoch 信号重置。
  const [selectedNotes, setSelectedNotes] = useState<readonly ShiguangObject[]>([]);
  const [selectionEpoch, setSelectionEpoch] = useState(0);
  useEffect(() => {
    setSelectedNotes([]);
    setSelectionEpoch((n) => n + 1);
  }, [viewId]);

  useEffect(() => {
    saveNoteSort(sort);
  }, [sort]);

  const noteObjects = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.NOTE),
    [objects]
  );
  const facets = useMemo(() => collectNoteFacets(noteObjects), [noteObjects]);

  const filter = useObjectFilters(SPEC_URNS.NOTE, [
    {
      key: 'status',
      label: '状态',
      options: facets.statuses.map((s) => ({
        value: s.value,
        label: `${NOTE_STATUS_LABELS[s.value] ?? s.value} (${s.count})`,
      })),
    },
    {
      key: 'category',
      label: '分类',
      options: facets.categories.map((c) => ({ value: c.value, label: `${c.value} (${c.count})` })),
    },
    {
      key: 'tags',
      label: '标签',
      options: facets.tags.map((t) => ({ value: t.value, label: `${t.value} (${t.count})` })),
    },
  ]);

  const notes = useMemo(() => {
    const filtered = filterAndSortNotes(noteObjects, { sort, category: 'all', tag: 'all' }).filter((obj) =>
      filter.matches(obj)
    );
    return filterByQuery(filtered, searchQuery, (obj) => {
      const meta = getNoteMeta(obj);
      return [getObjectTitle(obj), meta.preview, meta.category, meta.tags.join(' ')].join(' ');
    });
  }, [noteObjects, sort, searchQuery, filter.matches]);

  /** 笔记卡片（R5 恢复）：标题/摘要/标签/更新时间，紧凑网格，深浅色一致；长文对象的自然形态。 */
  const renderNoteCard = (obj: ShiguangObject) => {
    const meta = getNoteMeta(obj);
    const cover = resolveCover(meta, blobsById);
    return (
      <article
        key={obj.object_id}
        data-object-row={obj.object_id}
        data-note-card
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
          <div className="h-24 shrink-0 overflow-hidden border-b border-line bg-surface-muted">
            <img
              src={cover.data_url}
              alt={cover.filename || getObjectTitle(obj)}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        )}
        <div className={`flex flex-1 flex-col gap-2 ${OBJECT_SPACING.cardPadding}`}>
          <div className="flex items-center justify-between gap-2 text-meta leading-4 tabular-nums text-ink-muted">
            <span className={`flex min-w-0 flex-wrap items-center ${OBJECT_SPACING.chipGap}`}>
              {meta.isPinned && <Pin className="h-3 w-3 shrink-0 text-accent" aria-label="已置顶" />}
              <StatusCell specUrn={SPEC_URNS.NOTE} status={meta.status} />
              {meta.category && <CategoryChip>{meta.category}</CategoryChip>}
            </span>
            <span className="shrink-0">{formatShortTime(meta.updatedAt)}</span>
          </div>

          <h3 className="line-clamp-2 text-title font-semibold leading-5 text-ink">
            {getObjectTitle(obj)}
          </h3>

          {meta.preview && (
            <p className="line-clamp-2 text-body leading-5 text-ink-secondary">{meta.preview}</p>
          )}

          {meta.aliases.length > 0 && (
            <p className="truncate text-meta leading-4 text-ink-muted">别名：{meta.aliases.join(' / ')}</p>
          )}

          <div className="mt-auto space-y-1.5 pt-1">
            {meta.tags.length > 0 && <TagChips tags={meta.tags} max={4} />}
            <div className="flex items-center justify-between gap-2 text-meta leading-4 tabular-nums text-ink-muted">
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
        key: '标题',
        label: '标题',
        cellTitle: (obj) => getObjectTitle(obj),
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
        key: '状态',
        label: '状态',
        render: (obj) => {
          const meta = getNoteMeta(obj);
          return <StatusCell specUrn={SPEC_URNS.NOTE} status={meta.status} />;
        },
      },
      {
        key: '分类',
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
        key: '摘要',
        label: '摘要',
        secondary: true,
        cellTitle: (obj) => getNoteMeta(obj).preview || undefined,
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
        key: '标签',
        label: '标签',
        render: (obj) => <TagChips tags={getNoteMeta(obj).tags} max={2} />,
      },
      {
        key: '字数',
        label: '字数',
        secondary: true,
        render: (obj) => (
          <span className="whitespace-nowrap tabular-nums text-meta text-ink-muted">
            {getNoteMeta(obj).wordCount}
          </span>
        ),
      },
      {
        key: '更新时间',
        label: '更新时间',
        render: (obj) => (
          <span className="whitespace-nowrap text-meta tabular-nums text-ink-muted">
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
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                {getObjectTitle(obj)}
              </span>
              <span className="shrink-0 text-meta tabular-nums text-ink-muted">
                {formatShortTime(meta.updatedAt)}
              </span>
            </span>
            {meta.preview && (
              <span className="mt-1 block truncate text-meta text-ink-secondary">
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
    <ObjectPageShell
      icon={FileText}
      label="笔记"
      count={objectCountText(notes.length, noteObjects.length)}
      views={
        <ViewSwitcher
          views={NOTE_VIEWS}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="笔记视图切换"
          inline
        />
      }
      tools={
        <>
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
            activeCount={filter.activeCount}
            extra={filter.filterNodes}
          />
        </>
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={onCreate}
            aria-label="新建笔记"
            title="新建笔记"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建笔记</span>
          </button>
        ) : undefined
      }
    >
      {notes.length === 0 ? (
        <EmptyFiltered filtered={noteObjects.length > 0 || searchQuery.length > 0} onReset={() => { filter.clearFilters(); setSearchQuery(''); }} />
      ) : viewId === 'card' ? (
        <div
          key={animationKey}
          data-note-card-grid
          className={`grid ${OBJECT_SPACING.cardGridGap} sm:grid-cols-2 xl:grid-cols-3`}
        >
          {notes.map(renderNoteCard)}
        </div>
      ) : (
        <div key={animationKey} className="min-w-0 sg-object-view-enter">
          {mobileNoteCards}
          {selectedNotes.length > 0 && (
            <div
              data-table-selection-bar
              className="mb-2 hidden items-center justify-between gap-2 rounded-lg border border-line bg-surface-muted/40 px-3 py-1.5 text-meta leading-4 text-ink-secondary md:flex"
            >
              <span role="status" aria-live="polite" className="tabular-nums">
                已选 {selectedNotes.length} 条笔记
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedNotes([]);
                  setSelectionEpoch((n) => n + 1);
                }}
                className="rounded px-1.5 py-0.5 text-meta font-medium text-accent transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              >
                清除选择
              </button>
            </div>
          )}
          <ObjectTable
            name="note"
            columns={noteColumns}
            rows={notes}
            rowKey={(obj) => obj.object_id}
            onRowOpen={onSelect}
            selectable
            selectionResetKey={selectionEpoch}
            onSelectionChange={setSelectedNotes}
          />
        </div>
      )}
    </ObjectPageShell>
  );
}
