/**
 * DataView 对象适配层类型（design.md §24 · architecture-v3 §3.1 · Item 134）。
 *
 * 对象页只提供 `ObjectViewSchema<T>`（纯数据描述：字段 / 标题 / 行 id / 写入口），
 * 不写任何布局或视图渲染。`DataView` 与各视图组件消费 schema + ViewConfig。
 */
import type { ComponentType, ReactNode } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDef } from '../../utils/fieldDisplay';

/** schema 字段定义扩展：`defaultHidden` 用于内置表格视图默认隐藏（如备注/标签/更新时间）。 */
export interface ViewFieldDef<T = ShiguangObject> extends FieldDef<T> {
  defaultHidden?: boolean;
}

export interface ObjectViewSchema<T = ShiguangObject> {
  specUrn: string;
  label: string;
  getId(obj: T): string;
  getTitle(obj: T): string;
  getUpdatedAt(obj: T): string;
  /** 数据字段（derived 不得放在这里；派生筛选项放 filterOnlyFields）。 */
  fields: ViewFieldDef<T>[];
  /** 派生筛选项（如「已逾期」）：只进筛选面板，不进数据列 / 字段配置。 */
  filterOnlyFields?: ViewFieldDef<T>[];
  /** 看板默认分组字段 key（可写 enum/status/priority）。 */
  boardField?: string;
  /** 时间线默认日期字段 key。 */
  timelineField?: string;
  /** 动态默认时间字段 key（缺省回退 getUpdatedAt）。 */
  feedField?: string;
  /** 标题字段 key（缺省 'title'；恒首列、不可拖、不可隐藏）。 */
  titleField?: string;
  /** 看板跨列 / 行内改字段的唯一写入口；缺省 = 只读（不可拖）。 */
  writeField?: (obj: T, fieldKey: string, value: string) => void | Promise<void>;
  /**
   * 旧 `shiguang_view_<urn>` 视图 id 别名（如笔记旧 `card` → 内置 `gallery`）。
   * 仅用于读取兼容，不写回；与内置视图 id 同名时不会被覆盖（如 `list` 保留）。
   */
  legacyViewAliases?: Record<string, string>;
  /**
   * 可选（Item 137 最小扩展）：画廊 / 时间线封面渲染（如视觉图片 blob）；
   * 返回 null / undefined 时回退到首字封面。
   */
  renderCover?: (obj: T) => ReactNode;
  /** 可选（Item 137 最小扩展）：默认当前视图 id（缺省 'table'；视觉默认 'gallery'）。 */
  defaultViewId?: string;
  /** 可选（Item 137 最小扩展）：画廊内置视图默认卡片尺寸（缺省 'm'；视觉图片墙用 's'）。 */
  defaultCardSize?: 's' | 'm' | 'l';
  /**
   * 可选（Item 137 最小扩展）：时间线粒度偏好存储键（存在时时间线支持年/月/日分桶，
   * 并把粒度持久化到该键；视觉沿用 `shiguang_media_timeline_granularity`）。
   */
  timelineGranularityKey?: string;
}

/**
 * 对象专属视图例外（design.md §24.2：灵感图谱 `graph`）——不进 6 个内置类型，
 * 仅作为额外视图标签参与切换 / 当前视图持久化，内容由对象页懒加载渲染。
 */
export interface ExtraDataView<T = ShiguangObject> {
  id: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  /** rows 为已应用当前筛选 / 排序后的行。 */
  render: (ctx: { rows: T[] }) => ReactNode;
}

export const TITLE_FIELD_KEY = 'title';
