import { useMemo, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Search, User, Cpu } from 'lucide-react';
import {
  listSpecs,
  filterTimelineEntries,
  formatFieldValue,
  type TimelineEntry,
  type ShiguangObject,
} from '@shiguang/core';
import { formatFullTime, getSpecLabel } from '../utils/format';

interface ActivityTimelineViewProps {
  entries: readonly TimelineEntry[];
  objectsById: Record<string, ShiguangObject>;
  onSelectObject: (obj: ShiguangObject) => void;
}

const PAGE_SIZE = 200;

function ActorIcon({ actor }: { actor: TimelineEntry['actor_kind'] }) {
  if (actor === 'ai') return <Bot className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />;
  if (actor === 'system') return <Cpu className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />;
  return <User className="w-3.5 h-3.5 text-ink-secondary shrink-0" aria-hidden="true" />;
}

/** Unified operation timeline (B.1): local filter over merged stores, never indexed. */
export function ActivityTimelineView({
  entries,
  objectsById,
  onSelectObject,
}: ActivityTimelineViewProps) {
  const [actor, setActor] = useState<'all' | 'human' | 'ai' | 'system'>('all');
  const [specUrn, setSpecUrn] = useState('all');
  const [range, setRange] = useState<'today' | '7d' | 'all'>('all');
  const [keyword, setKeyword] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // 硬编码清单统一派生（ADR-005 定稿 §4.4）：类型筛选下拉从 registry 派生，
  // 覆盖 7 个内置对象与全部已注册自定义对象。
  const specOptions = useMemo(() => listSpecs().map((spec) => spec.spec_urn), []);

  const filtered = useMemo(
    () => filterTimelineEntries(entries, { actor, specUrn, range, keyword }),
    [entries, actor, specUrn, range, keyword]
  );
  const visible = filtered.slice(0, visibleCount);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {/* Filters: actor / spec / time range / local keyword */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex items-center gap-1">
          {[
            { id: 'all', label: '全部操作者' },
            { id: 'human', label: '人工' },
            { id: 'ai', label: 'AI' },
            { id: 'system', label: '系统' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActor(item.id as typeof actor)}
              className={`rounded-md px-2 py-1 font-medium transition-colors ${
                actor === item.id
                  ? 'bg-accent text-white dark:text-slate-950'
                  : 'text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <select
          aria-label="按对象类型筛选时间线"
          value={specUrn}
          onChange={(e) => setSpecUrn(e.target.value)}
          className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink-secondary"
        >
          <option value="all">全部类型</option>
          {specOptions.map((urn) => (
            <option key={urn} value={urn}>{getSpecLabel(urn)}</option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          {[
            { id: 'today', label: '今天' },
            { id: '7d', label: '7天' },
            { id: 'all', label: '全部' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRange(item.id as typeof range)}
              className={`rounded-md px-2 py-1 font-medium transition-colors ${
                range === item.id
                  ? 'bg-accent text-white dark:text-slate-950'
                  : 'text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="relative ml-auto min-w-[160px] flex-1 sm:max-w-[240px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="在本地留痕中查找…"
            aria-label="在本地留痕中查找"
            className="w-full rounded-md border border-line bg-surface pl-8 pr-2 py-1 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
          />
        </label>
      </div>

      <p className="text-[11px] text-ink-muted tabular-nums">
        共 {filtered.length} 条留痕（原始输入 / AI 流水线 / 字段补丁 / 检索动作）· 留痕不进倒排索引
      </p>

      <div className="divide-y divide-line rounded-lg border border-line bg-surface">
        {visible.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-muted">当前筛选下暂无留痕。</p>
        ) : (
          visible.map((entry) => {
            const isOpen = expanded.has(entry.id);
            return (
              <div key={entry.id} className="px-4 py-3 space-y-2">
                <button
                  type="button"
                  onClick={() => toggle(entry.id)}
                  aria-expanded={isOpen}
                  className="flex min-h-6 w-full items-start gap-2.5 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 mt-0.5 text-ink-muted shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 mt-0.5 text-ink-muted shrink-0" aria-hidden="true" />
                  )}
                  <ActorIcon actor={entry.actor_kind} />
                  <span className="min-w-0 flex-1 break-words text-sm text-ink leading-relaxed">{entry.summary}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
                    {formatFullTime(entry.at)}
                  </span>
                </button>

                {isOpen && (
                  <div className="ml-6 space-y-2 rounded-md border border-line bg-canvas px-3 py-2.5 text-xs">
                    {entry.raw_text && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-ink-secondary">原始内容</p>
                        <p className="whitespace-pre-wrap break-words text-ink leading-relaxed">{entry.raw_text}</p>
                      </div>
                    )}
                    {entry.object_ids.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-ink-secondary">涉及对象</p>
                        <div className="flex flex-wrap gap-2">
                          {entry.object_ids.map((id) => {
                            const target = objectsById[id];
                            const title = typeof target?.payload?.title === 'string' ? target.payload.title : id;
                            return target ? (
                              <button
                                key={id}
                                type="button"
                                onClick={() => onSelectObject(target)}
                                className="inline-flex min-h-6 items-center rounded text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                              >
                                {title}
                              </button>
                            ) : (
                              <span key={id} className="font-mono text-ink-muted">{title}</span>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {entry.field_changes && entry.field_changes.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-ink-secondary">字段级改动（old → new）</p>
                        <ul className="space-y-1 font-mono text-[11px]">
                          {entry.field_changes.map((change, idx) => (
                            <li key={`${change.path}-${idx}`} className="text-ink-secondary break-all">
                              <span className="text-ink">{change.path}</span>：
                              <span className="text-ink-muted">{formatFieldValue(change.old_value, 160)}</span>
                              {' → '}
                              <span className="text-accent">{formatFieldValue(change.new_value, 160)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {entry.details && (
                      <p className="break-all font-mono text-[11px] text-ink-muted">{entry.details}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {filtered.length > visibleCount && (
        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
            className="rounded-md border border-line px-4 py-2 text-xs text-ink-secondary hover:bg-surface hover:text-ink transition-colors"
          >
            加载更多（已显示 {visibleCount} / {filtered.length}）
          </button>
        </div>
      )}
    </div>
  );
}
