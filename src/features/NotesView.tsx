import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { ArrowUpDown, LayoutGrid, List, Pin, Table2 } from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type NoteStatus, type ShiguangObject } from '@shiguang/core';
import { formatShortTime, getObjectTitle, NOTE_STATUS_LABELS } from '../utils/format';
import { CountLine } from '../components/shared/HeaderStrip';
import { SortSelect } from '../components/shared/SortSelect';
import { SearchInput, filterByQuery } from '../components/shared/SearchInput';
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

const VIEW_ITEMS: Array<{
  id: NoteViewMode;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: 'card', label: '卡片', icon: LayoutGrid },
  { id: 'list', label: '列表', icon: List },
  { id: 'table', label: '表格', icon: Table2 },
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
      className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] leading-none ${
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
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-ink-muted">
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
    <div className="space-y-2 rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      <p className="text-sm font-medium text-ink">没有符合筛选条件的笔记</p>
      <button type="button" onClick={onReset} className="text-xs text-accent hover:underline">
        清除筛选条件
      </button>
    </div>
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
        <div className="flex flex-1 flex-col gap-2 p-4">
          <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums text-ink-muted">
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

          <h3 className="line-clamp-2 font-display text-[15px] font-semibold leading-snug text-ink">
            {getObjectTitle(obj)}
          </h3>

          {meta.preview && (
            <p className="line-clamp-3 text-xs leading-5 text-ink-secondary">{meta.preview}</p>
          )}

          {meta.aliases.length > 0 && (
            <p className="truncate text-[10px] text-ink-muted">别名：{meta.aliases.join(' / ')}</p>
          )}

          <div className="mt-auto space-y-1.5 pt-1">
            {meta.tags.length > 0 && <TagList tags={meta.tags} />}
            <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums text-ink-muted">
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

  const renderListView = () => (
    <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
      {notes.map((obj) => {
        const meta = getNoteMeta(obj);
        return (
          <button
            key={obj.object_id}
            type="button"
            data-object-row={obj.object_id}
            onClick={() => onSelect(obj)}
            className="block w-full px-4 py-3 text-left transition-colors hover:bg-surface-muted/60 focus-visible:bg-surface-muted/60 focus-visible:outline-none"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="flex min-w-0 items-center gap-1.5">
                {meta.isPinned && <Pin className="w-3 h-3 shrink-0 text-accent" aria-label="已置顶" />}
                <span className="truncate text-sm font-medium text-ink">{getObjectTitle(obj)}</span>
                <NoteStatusBadge status={meta.status} />
                {meta.category && (
                  <span className="hidden shrink-0 rounded-full border border-line px-1.5 py-0.5 text-[10px] leading-none text-ink-secondary sm:inline">
                    {meta.category}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">
                {formatShortTime(meta.updatedAt)}
              </span>
            </div>

            {meta.preview && (
              <p className="mt-1 truncate text-xs leading-5 text-ink-secondary">{meta.preview}</p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] tabular-nums text-ink-muted">
              <span>{meta.wordCount} 字</span>
              <span>约 {meta.readingMinutes} 分钟</span>
              {meta.aliases.length > 0 && (
                <span className="truncate">别名 {meta.aliases.join(' / ')}</span>
              )}
              {meta.tags.length > 0 && <TagList tags={meta.tags} />}
              {meta.reviewedAt && <span>回看 {formatShortTime(meta.reviewedAt)}</span>}
            </div>
          </button>
        );
      })}
    </div>
  );

  const sortHeader = (label: string, key: NoteSortKey, align: 'left' | 'right' = 'left') => (
    <button
      type="button"
      onClick={() => setSort(key)}
      aria-label={`按${label}排序`}
      className={`inline-flex items-center gap-1 uppercase tracking-wide transition-colors hover:text-ink ${
        align === 'right' ? 'flex-row-reverse' : ''
      } ${sort === key ? 'text-ink' : ''}`}
    >
      {label}
      {sort === key && <ArrowUpDown className="w-2.5 h-2.5" aria-hidden="true" />}
    </button>
  );

  const renderTableView = () => (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-line bg-surface-muted/70 text-[10px] text-ink-muted">
            <th className="px-3 py-2.5 font-medium">{sortHeader('标题', 'title_asc')}</th>
            <th className="px-3 py-2.5 font-medium">状态</th>
            <th className="px-3 py-2.5 font-medium">{sortHeader('分类', 'category_asc')}</th>
            <th className="px-3 py-2.5 font-medium">标签</th>
            <th className="px-3 py-2.5 font-medium">别名</th>
            <th className="px-3 py-2.5 text-right font-medium">{sortHeader('字数', 'words_desc', 'right')}</th>
            <th className="px-3 py-2.5 text-right font-medium">阅读</th>
            <th className="px-3 py-2.5 font-medium">
              {sortHeader('更新', 'updated_desc')}
            </th>
            <th className="px-3 py-2.5 font-medium">{sortHeader('创建', 'created_desc')}</th>
            <th className="px-3 py-2.5 font-medium">回看</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {notes.map((obj) => {
            const meta = getNoteMeta(obj);
            return (
              <tr
                key={obj.object_id}
                data-object-row={obj.object_id}
                onClick={() => onSelect(obj)}
                className="cursor-pointer align-top transition-colors hover:bg-surface-muted/60"
              >
                <td className="max-w-[320px] px-3 py-2.5">
                  <div className="flex items-center gap-1.5">
                    {meta.isPinned && (
                      <Pin className="w-3 h-3 shrink-0 text-accent" aria-label="已置顶" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(obj);
                      }}
                      className="truncate text-left font-medium text-ink hover:text-accent"
                    >
                      {getObjectTitle(obj)}
                    </button>
                  </div>
                  {meta.preview && (
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-muted">{meta.preview}</p>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <NoteStatusBadge status={meta.status} />
                </td>
                <td className="px-3 py-2.5 text-ink-secondary">
                  {meta.category || <span className="text-ink-muted">—</span>}
                </td>
                <td className="max-w-[180px] px-3 py-2.5">
                  {meta.tags.length > 0 ? (
                    <TagList tags={meta.tags} />
                  ) : (
                    <span className="text-ink-muted">—</span>
                  )}
                </td>
                <td className="max-w-[180px] px-3 py-2.5 text-ink-secondary">
                  <span className="line-clamp-1">
                    {meta.aliases.length > 0 ? meta.aliases.join(' / ') : '—'}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-secondary">
                  {meta.wordCount}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-ink-secondary">
                  {meta.readingMinutes} 分钟
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-muted">
                  {formatShortTime(meta.updatedAt)}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-muted">
                  {formatShortTime(meta.createdAt)}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-muted">
                  {meta.reviewedAt ? formatShortTime(meta.reviewedAt) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface p-1"
          role="group"
          aria-label="笔记视图切换"
        >
          {VIEW_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = viewMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setViewMode(item.id)}
                aria-pressed={active}
                title={`${item.label}视图`}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-accent text-white dark:text-slate-950'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {facets.categories.length > 0 && (
            <select
              aria-label="按分类筛选"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">全部分类</option>
              {facets.categories.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.value} ({item.count})
                </option>
              ))}
            </select>
          )}
          {facets.tags.length > 0 && (
            <select
              aria-label="按标签筛选"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">全部标签</option>
              {facets.tags.map((item) => (
                <option key={item.value} value={item.value}>
                  #{item.value} ({item.count})
                </option>
              ))}
            </select>
          )}
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            ariaLabel="在笔记中搜索"
            name="note"
            resultAnnouncement={`笔记：${notes.length} 篇`}
            onClear={() => setSearchQuery('')}
          />
          <SortSelect
            options={NOTE_SORT_OPTIONS}
            value={sort}
            onChange={setSort}
            ariaLabel="笔记排序方式"
            specUrn={SPEC_URNS.NOTE}
          />
        </div>
      </div>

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
      ) : viewMode === 'list' ? (
        renderListView()
      ) : (
        renderTableView()
      )}
    </div>
  );
}
