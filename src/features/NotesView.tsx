import { useEffect, useMemo, useState } from 'react';
import { FileText, Pin } from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import { formatShortTime, getObjectTitle } from '../utils/format';
import { CountLine } from '../components/shared/HeaderStrip';
import { EmptyState } from '../components/shared/EmptyState';
import { ListTools } from '../components/shared/ListTools';
import { SortSelect } from '../components/shared/SortSelect';
import { SearchInput, filterByQuery } from '../components/shared/SearchInput';
import { CategoryChip, ObjectPageShell, ObjectTable, StatusCell, TagChips, type ObjectTableColumn } from '../components/shared';
import {
  NOTE_SORT_OPTIONS,
  collectNoteFacets,
  filterAndSortNotes,
  getNoteMeta,
  loadNoteSort,
  saveNoteSort,
  type NoteSortKey,
} from '../utils/noteViews';

export interface NotesViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
}

function EmptyFiltered({ onReset }: { onReset: () => void }) {
  return (
    <EmptyState
      title="没有符合筛选条件的笔记"
      description="清除筛选条件看看全部。"
      action={
        <button type="button" onClick={onReset} className="text-meta text-accent hover:underline">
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
  const [sort, setSort] = useState<NoteSortKey>(loadNoteSort);
  void blobsById;
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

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

  /** 笔记多列表格（对象 UI 反馈 R6）：状态 / 分类 / 标题 / 摘要 / 标签 / 字数 / 更新时间。 */
  const noteColumns: ReadonlyArray<ObjectTableColumn> = useMemo(
    () => [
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
          <span className="whitespace-nowrap tabular-nums text-meta text-ink-muted">
            {getNoteMeta(obj).wordCount}
          </span>
        ),
      },
      {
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
      title="笔记"
      descriptionTitle="多列表格查看笔记：状态、分类、标题、摘要、标签、字数与更新时间；点行进入详情阅读。"
      actions={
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
    >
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
    </ObjectPageShell>
  );
}
