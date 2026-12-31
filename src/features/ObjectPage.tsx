/**
 * 通用对象页壳（architecture-v3 §2.1 · design.md §24 + §26 · Item 134）。
 *
 * 结构（布局铁律 §4.4）：页头（标题 20/600 + 计数 tabular + 顶栏「新建」→ 打开对象表单弹窗）固定 +
 * DataView（标签条 / 工具栏 / 唯一滚动内容区 `[data-object-content]`）；**不接管底部 composer**
 * （composer 由 App 渲染在页面 flex 列的 shrink-0 最后成员，本组件只渲染 flex-1 数据区）。
 */
import type { ComponentType, ReactNode } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import { Plus } from 'lucide-react';
import { DENSITY } from '../design/designTokens';
import {
  DataView,
  type DataViewFilterApi,
} from '../components/dataview/DataView';
import type { ExtraDataView, ObjectViewSchema } from '../components/dataview/types';

export interface ObjectPageProps<T extends ShiguangObject = ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  loading?: boolean;
  readOnly?: boolean;
  icon?: ComponentType<{ className?: string }>;
  /** 顶部计数文案（缺省 `共 N 条`）。 */
  countText?: ReactNode;
  onOpen: (obj: T) => void;
  onMutate?: (obj: T, fieldKey: string, value: string) => void | Promise<void>;
  /** 顶栏「新建」→ 打开 ObjectFormModal（§26.1 允许保留，不展开内联输入）。 */
  onCreate?: () => void;
  createLabel?: string;
  /** 空态「跳到输入框」/ 跳转 composer。 */
  onGoCapture?: () => void;
  /** 注入固定快捷条（如待办状态计数条 + 优先级下拉）。 */
  toolbarExtras?: (api: DataViewFilterApi) => ReactNode;
  /** 对象专属视图例外（如灵感图谱）：额外视图标签 + 内容区渲染（可选扩展）。 */
  extraViews?: ExtraDataView<T>[];
  /** 页头右侧额外操作（可选）。 */
  headerActions?: ReactNode;
  /** 页头下固定摘要条（HeaderStrip：账单统计 / 联系人生日横幅等），不随内容区滚动。 */
  headerStrip?: ReactNode;
}

export function ObjectPage<T extends ShiguangObject = ShiguangObject>({
  schema,
  rows,
  loading = false,
  readOnly = false,
  icon: Icon,
  countText,
  onOpen,
  onMutate,
  onCreate,
  createLabel,
  onGoCapture,
  toolbarExtras,
  extraViews,
  headerActions,
  headerStrip,
}: ObjectPageProps<T>) {
  const label = createLabel ?? `新建${schema.label}`;
  return (
    <div data-object-page className="flex h-full min-h-0 min-w-0 flex-col">
      <header
        data-object-page-header
        data-chrome
        className="flex shrink-0 items-center justify-between gap-2 pb-2"
      >
        <div className="flex min-w-0 items-center gap-2">
          {Icon ? <Icon className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" /> : null}
          <h1 className="truncate text-hero font-semibold tracking-normal text-ink">{schema.label}</h1>
          <span
            data-page-count
            className="sg-count shrink-0 whitespace-nowrap text-meta tabular-nums text-ink-muted"
          >
            {countText ?? `共 ${rows.length} 条`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {headerActions}
          {onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              data-object-create
              data-todo-create
              aria-label={label}
              title={`${label}（打开对象表单弹窗；快速创建请用底部 AI 输入框）`}
              className={DENSITY.button.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sg-page-cta-label">{label}</span>
            </button>
          ) : null}
        </div>
      </header>
      {headerStrip ? (
        <div data-object-header-strip className="shrink-0">
          {headerStrip}
        </div>
      ) : null}
      <DataView
        schema={schema}
        rows={rows}
        loading={loading}
        readOnly={readOnly}
        onOpen={onOpen}
        onMutate={onMutate}
        onGoCapture={onGoCapture}
        toolbarExtras={toolbarExtras}
        extraViews={extraViews}
      />
    </div>
  );
}
