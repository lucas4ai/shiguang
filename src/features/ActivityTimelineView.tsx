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

const ISO_IN_TEXT_RE =
  /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g;

/** 行内裸 ISO 时间戳统一为本地 YYYY-MM-DD HH:mm（hover 可看原始文本）。 */
function formatIsoTimestamps(text: string): string {
  if (!text || !ISO_IN_TEXT_RE.test(text)) {
    ISO_IN_TEXT_RE.lastIndex = 0;
    return text;
  }
  ISO_IN_TEXT_RE.lastIndex = 0;
  return text.replace(ISO_IN_TEXT_RE, (match) => {
    const d = new Date(match);
    if (Number.isNaN(d.getTime())) return match;
    return formatFullTime(d.toISOString());
  });
}


function ActorIcon({ actor }: { actor: TimelineEntry['actor_kind'] }) {
  if (actor === 'ai') return <Bot className="h-4 w-4 text-accent" aria-hidden="true" />;
  if (actor === 'system') return <Cpu className="h-4 w-4 text-ink-muted" aria-hidden="true" />;
  return <User className="h-4 w-4 text-ink-secondary" aria-hidden="true" />;
}

/** 统一筛选 chip 组：描边容器 + 浅底选中态（不用实心棕块）。 */
function FilterGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: ReadonlyArray<{ id: T; label: string }>;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
    >
      {options.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex h-11 sm:h-7 shrink-0 items-center rounded px-2.5 text-[12px] leading-4 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              active
                ? 'bg-accent-soft text-accent'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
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
    <div className="space-y-3" data-audit-timeline>
      {/* Filters: 统一 chip 组 + 紧凑下拉 + 搜索（同一种克制风格）。 */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" data-audit-filters>
        <FilterGroup
          label="按操作者筛选时间线"
          value={actor}
          onChange={setActor}
          options={[
            { id: 'all', label: '全部操作者' },
            { id: 'human', label: '人工' },
            { id: 'ai', label: 'AI' },
            { id: 'system', label: '系统' },
          ]}
        />
        <select
          aria-label="按对象类型筛选时间线"
          value={specUrn}
          onChange={(e) => setSpecUrn(e.target.value)}
          className="h-11 sm:h-7 rounded-md border border-line bg-surface px-2 text-[12px] leading-4 text-ink-secondary focus:border-accent focus:outline-none"
        >
          <option value="all">全部类型</option>
          {specOptions.map((urn) => (
            <option key={urn} value={urn}>{getSpecLabel(urn)}</option>
          ))}
        </select>
        <FilterGroup
          label="按时间范围筛选时间线"
          value={range}
          onChange={setRange}
          options={[
            { id: 'today', label: '今天' },
            { id: '7d', label: '7天' },
            { id: 'all', label: '全部' },
          ]}
        />
        <label className="relative ml-auto min-w-[160px] flex-1 sm:max-w-[240px]">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="在本地留痕中查找…"
            aria-label="在本地留痕中查找"
            className="h-11 sm:h-7 w-full rounded-md border border-line bg-surface pl-8 pr-2 text-[12px] leading-4 text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
          />
        </label>
      </div>

      <p className="text-[12px] leading-4 text-ink-muted tabular-nums" data-audit-count>
        共 {filtered.length} 条留痕（原始输入 / AI 流水线 / 字段补丁 / 检索动作）· 留痕不进倒排索引
      </p>

      <div className="divide-y divide-line rounded-lg border border-line bg-surface" data-audit-list>
        {visible.length === 0 ? (
          <p className="py-10 text-center text-[13px] leading-5 text-ink-muted">当前筛选下暂无留痕。</p>
        ) : (
          visible.map((entry) => {
            const isOpen = expanded.has(entry.id);
            return (
              <div key={entry.id} data-timeline-row className="group">
                <button
                  type="button"
                  onClick={() => toggle(entry.id)}
                  aria-expanded={isOpen}
                  className="grid w-full grid-cols-[16px_20px_minmax(0,1fr)_112px] items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted/50 focus-visible:bg-surface-muted/50 focus-visible:outline-none sm:grid-cols-[16px_20px_minmax(0,1fr)_128px] sm:gap-2.5 sm:px-4"
                >
                  <span className="flex h-4 w-4 items-center justify-center text-ink-muted">
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </span>
                  <span className="flex h-5 w-5 items-center justify-center">
                    <ActorIcon actor={entry.actor_kind} />
                  </span>
                  <span
                    className="min-w-0 truncate text-[13px] leading-5 text-ink"
                    title={entry.summary}
                  >
                    {formatIsoTimestamps(entry.summary)}
                  </span>
                  <span className="w-full text-right font-mono text-[12px] leading-4 tabular-nums text-ink-muted whitespace-nowrap">
                    {formatFullTime(entry.at)}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-3 pb-3 sm:px-4">
                    <div className="ml-[52px] space-y-2.5 rounded-md border border-line bg-canvas px-3 py-2.5 text-[13px] leading-5 sm:ml-[60px]">
                      {entry.raw_text && (
                        <div className="space-y-1">
                          <p className="text-[12px] leading-4 font-medium text-ink-secondary">原始内容</p>
                          <p className="whitespace-pre-wrap break-words text-ink">{entry.raw_text}</p>
                        </div>
                      )}
                      {entry.object_ids.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[12px] leading-4 font-medium text-ink-secondary">涉及对象</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {entry.object_ids.map((id) => {
                              const target = objectsById[id];
                              const title = typeof target?.payload?.title === 'string' ? target.payload.title : id;
                              return target ? (
                                <button
                                  key={id}
                                  type="button"
                                  onClick={() => onSelectObject(target)}
                                  className="inline-flex min-h-6 items-center rounded text-[13px] text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                                >
                                  {title}
                                </button>
                              ) : (
                                <span key={id} className="font-mono text-[12px] leading-4 text-ink-muted">{title}</span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {entry.field_changes && entry.field_changes.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[12px] leading-4 font-medium text-ink-secondary">字段级改动（old → new）</p>
                          <ul className="space-y-1 font-mono text-[12px] leading-5">
                            {entry.field_changes.map((change, idx) => (
                              <li key={`${change.path}-${idx}`} className="break-all text-ink-secondary">
                                <span className="text-ink">{change.path}</span>：
                                <span
                                  className="text-ink-muted"
                                  title={formatFieldValue(change.old_value, 160)}
                                >
                                  {formatIsoTimestamps(formatFieldValue(change.old_value, 160))}
                                </span>
                                {' → '}
                                <span
                                  className="text-accent"
                                  title={formatFieldValue(change.new_value, 160)}
                                >
                                  {formatIsoTimestamps(formatFieldValue(change.new_value, 160))}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {entry.details && (
                        <p
                          className="break-all font-mono text-[12px] leading-5 text-ink-muted"
                          title={entry.details}
                        >
                          {formatIsoTimestamps(entry.details)}
                        </p>
                      )}
                    </div>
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
            className="inline-flex h-11 sm:h-9 items-center rounded-md border border-line px-4 text-[12px] leading-4 font-medium text-ink-secondary hover:bg-surface hover:text-ink transition-colors"
          >
            加载更多（已显示 {visibleCount} / {filtered.length}）
          </button>
        </div>
      )}
    </div>
  );
}
