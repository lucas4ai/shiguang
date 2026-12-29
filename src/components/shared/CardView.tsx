import { useMemo, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { DATA_CARD, DATA_CARD_GRID } from '../../design/dataView';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { applyFieldConfigToFields } from '../../utils/objectFieldConfig';
import { TagList } from './Tag';

/**
 * 共享卡片网格视图（CardView）—— 全站「卡片视图」唯一实现。
 *
 * 各对象只传数据与字段配置，不再各自写 grid + 卡片外壳 + 点击/键盘壳：
 * - `fields` 配置式：传标题取值 + 字段列表（通用对象 / 自定义对象）；
 *   传 `specUrn` 时统一读取数据级字段配置（显示名 / 可见性 / 顺序），
 *   与表格 / 详情 / 日历保持同一份字段定义；
 * - `renderCard` 富卡片：传卡片正文（笔记 / 剪藏 / 联系人等需要封面、徽标等
 *   自定义排版的场景），外壳 / hover / focus / 键盘可达仍由本组件统一提供。
 *
 * 外壳走 `DATA_CARD` token（与看板卡片同一套圆角 / 边线 / 内边距 / 色板）。
 */

export interface CardField<T> {
  key: string;
  label: string;
  /** 字段值渲染（缺省取 item 上的同名属性）。 */
  render: (item: T) => ReactNode;
  /** 值为空时隐藏该行；缺省隐藏 null/undefined/空串。 */
  isEmpty?: (item: T) => boolean;
}

export interface CardViewProps<T> {
  /** 网格无障碍名称。 */
  ariaLabel?: string;
  items: readonly T[];
  getId: (item: T) => string;
  /** 卡片无障碍名称（如「打开笔记「标题」」）。 */
  getLabel: (item: T) => string;
  onOpen: (item: T) => void;
  /** 富卡片正文（与 fields 二选一）。 */
  renderCard?: (item: T) => ReactNode;
  /** 配置式卡片：标题取值（与 fields 搭配）。 */
  getTitle?: (item: T) => string;
  /** 配置式卡片：字段列表（最多展示 maxFields 行）。 */
  fields?: readonly CardField<T>[];
  /** 配置式卡片：字段最大行数（默认 4）。 */
  maxFields?: number;
  /** 配置式卡片：标签取值（可选，展示为 `#tag` 行）。 */
  getTags?: (item: T) => readonly string[];
  /** 响应式列数 class（默认手机 1 / sm 2 / xl 3）。 */
  gridClass?: string;
  /** R13 数据级字段配置：传对象 spec 后字段显示名 / 可见性 / 顺序按配置统一渲染。 */
  specUrn?: string;
  /** 挂到网格根节点的 data-* 钩子（如 { 'data-note-card-grid': '' }）。 */
  dataAttributes?: Record<string, string>;
  className?: string;
}

/** 统一卡片外壳（当前只有 CardView 使用；看板卡片外壳在 Board 内部同源实现）。 */
export function CardShell({
  objectId,
  label,
  onOpen,
  children,
  className = '',
  ...rest
}: {
  objectId: string;
  label: string;
  onOpen: () => void;
  children: ReactNode;
  className?: string;
  [dataAttr: `data-${string}`]: string | undefined;
}) {
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onOpen();
    }
  };
  return (
    <article
      data-object-row={objectId}
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={handleKeyDown}
      className={`${DATA_CARD.base} ${DATA_CARD.interactive} h-full overflow-hidden ${className}`.trim()}
      {...rest}
    >
      {children}
    </article>
  );
}

function isEmptyValue(value: ReactNode): boolean {
  return value === null || value === undefined || value === '';
}

export function CardView<T>({
  ariaLabel,
  items,
  getId,
  getLabel,
  onOpen,
  renderCard,
  getTitle,
  fields,
  maxFields = 4,
  getTags,
  gridClass = DATA_CARD_GRID.grid,
  dataAttributes,
  className = '',
  specUrn,
}: CardViewProps<T>) {
  const { config: fieldConfig } = useObjectFieldConfig(specUrn);
  const resolvedFields = useMemo(() => {
    if (!fields) return fields;
    if (!specUrn) return fields;
    return applyFieldConfigToFields(fieldConfig, fields);
  }, [fieldConfig, fields, specUrn]);
  return (
    <div
      role={ariaLabel ? 'list' : undefined}
      aria-label={ariaLabel}
      className={`${gridClass} ${className}`.trim()}
      {...dataAttributes}
    >
      {items.map((item) => {
        const id = getId(item);
        const label = getLabel(item);
        return (
          <CardShell key={id} objectId={id} label={label} onOpen={() => onOpen(item)}>
            {renderCard ? (
              renderCard(item)
            ) : (
              <GenericCardBody
                item={item}
                getTitle={getTitle}
                fields={resolvedFields ?? []}
                maxFields={maxFields}
                getTags={getTags}
              />
            )}
          </CardShell>
        );
      })}
    </div>
  );
}

function GenericCardBody<T>({
  item,
  getTitle,
  fields,
  maxFields,
  getTags,
}: {
  item: T;
  getTitle?: (item: T) => string;
  fields: readonly CardField<T>[];
  maxFields: number;
  getTags?: (item: T) => readonly string[];
}) {
  const title = getTitle?.(item) ?? '';
  const tags = getTags?.(item) ?? [];
  const rows = fields
    .filter((field) => (field.isEmpty ? !field.isEmpty(item) : !isEmptyValue(field.render(item))))
    .slice(0, maxFields);
  return (
    <>
      <h3 className={DATA_CARD.title} title={title}>
        {title || '未命名'}
      </h3>
      {rows.length > 0 && (
        <div className="space-y-1">
          {rows.map((field) => (
            <div key={field.key} className={DATA_CARD_GRID.fieldRow}>
              <span className={DATA_CARD_GRID.fieldLabel}>{field.label}</span>
              <span className={DATA_CARD_GRID.fieldValue}>{field.render(item)}</span>
            </div>
          ))}
        </div>
      )}
      {tags.length > 0 && (
        <div className="mt-auto flex min-w-0 items-center gap-1.5 overflow-hidden pt-1">
          <TagList tags={tags} max={3} />
        </div>
      )}
    </>
  );
}
