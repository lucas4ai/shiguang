/**
 * DataView 对象适配层类型（design.md §24 · architecture-v3 §3.1 · Item 134）。
 *
 * 对象页只提供 `ObjectViewSchema<T>`（纯数据描述：字段 / 标题 / 行 id / 写入口），
 * 不写任何布局或视图渲染。`DataView` 与各视图组件消费 schema + ViewConfig。
 *
 * **Item 146（DataView 阶段 0 契约冻结）**：本文件只做**向后兼容的类型扩展**——
 * 新增字段全部可选，运行时消费在阶段 1（纯函数 / schema）与阶段 2（UI）落地；
 * 现有 10 个对象 schema 不填新字段也必须编译通过、行为不变。
 */
import type { ComponentType, ReactNode } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDef, FieldDisplayContext } from '../../utils/fieldDisplay';
import type { DataViewType } from '../../utils/viewConfig';

/** 兼容 re-export：视图类型目录（`viewConfig.ts` 为唯一来源，不在此重复定义）。 */
export type { DataViewType };

/**
 * schema 字段定义扩展：`defaultHidden` 用于默认视图默认隐藏（如备注 / 更新时间等次级字段）。
 *
 * **Item 146 语义修订**：`ViewFieldDef.defaultHidden` 与 `ObjectViewSchema.defaultHidden`
 * 统一作用于该对象的**所有默认视图**（不再只写进 table）；`defaultHidden` 仅用于真正的次级字段
 * （design.md §24.5.1 字段完整性口径）。
 */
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
  /**
   * 可选（Item 137 最小扩展；**Item 146 语义核定**）：默认激活视图 id。
   * 缺省解析顺序：`defaultViewId` → `defaultViews[0]` → `'table'`（视觉默认 `'gallery'`）。
   * 仅决定首次激活 / 删除激活视图后的回退，不插入额外视图。
   */
  defaultViewId?: string;
  /** 可选（Item 137 最小扩展）：画廊内置视图默认卡片尺寸（缺省 'm'；视觉图片墙用 's'）。 */
  defaultCardSize?: 's' | 'm' | 'l';
  /**
   * 可选（Item 137 最小扩展）：时间线粒度偏好存储键（存在时时间线支持年/月/日分桶，
   * 并把粒度持久化到该键；视觉沿用 `shiguang_media_timeline_granularity`）。
   */
  timelineGranularityKey?: string;

  // ── Item 146（DataView 阶段 0 契约冻结）· 全部可选 · 运行时由阶段 1/2 消费 ──

  /**
   * 可选（Item 146）：该对象的**默认视图集**（`type` 列表，**首个 = 默认激活视图**；
   * 缺省 `['table']`；笔记 `['list', 'gallery']`、视觉 `['gallery']`）。
   * 首次创建只 seed 这些视图；其余 6 类型仅通过「+ 新增视图」创建（design.md §24.3）。
   */
  defaultViews?: DataViewType[];
  /**
   * 可选（Item 146）：**统一应用于该对象所有默认视图**的默认隐藏字段 key 列表
   * （替代 / 补充 `ViewFieldDef.defaultHidden`；两者取并集）。新增视图继承同一默认隐藏集合；
   * 仅允许真正的次级字段（design.md §24.5.1）。旧字段保留兼容，迁移为并集语义。
   */
  defaultHidden?: string[];
  /**
   * 可选（Item 146）：标题前附加视觉（待办完成勾选、联系人头像、笔记封面 / 钉选指示等）。
   * 文本仍走 `getTitle` / `fieldDisplay`；返回 `null` / `undefined` 回退纯文本。
   */
  renderTitleLeading?: (obj: T, ctx: FieldDisplayContext) => ReactNode;
  /**
   * 可选（Item 146）：标题后徽标（「我」/ 已归档 / 钉选 Pin / 重复图标等）。
   * 不允许改变标题字号字重（design.md §21.3.1 同角色唯一档位）。
   */
  renderTitleBadges?: (obj: T, ctx: FieldDisplayContext) => ReactNode;
  /**
   * 可选（Item 146）：字段级附加视觉（生日提示、金额删除线 / 强调色、逾期 tone 等）。
   * 返回 `null` 回退纯 `fieldDisplay` 输出；不新增字号档（design.md §4.4 / §24.5）。
   */
  renderFieldAffix?: (fieldKey: string, obj: T, ctx: FieldDisplayContext) => ReactNode | null;
  /**
   * 可选（Item 146）：对象自定义搜索补充文本（任务产物名 / 日志 / 权限、剪藏 key_points、
   * 视觉 `payload.text`、自定义全部字段、日程 notes 等）。`searchTextOf` 统一拼在其后
   * （design.md §24.5.1 搜索唯一出口）。
   */
  searchText?: (obj: T) => string;
  /**
   * 可选（Item 146）：可写字段 key 集合（缺省由 `writeField` 推断）。
   * 看板跨列拖拽 / 单元格 inline 编辑只在集合内允许，避免「可拖但静默 no-op」
   * （design.md §24.7）。
   */
  writableFields?: string[];
  /**
   * 可选（Item 146）：可作分组维度的字段 key 集合（缺省由 `groupableFieldsOf` 推导）。
   * 分组能力 ≠ 可写能力：只读字段（如账单 / 日程 / 联系人 / 自定义的 status、`time_bucket`）
   * 同样可分组（design.md §24.8.1）。
   */
  groupableFields?: string[];
  /**
   * 可选（Item 146）：声明哪些视图类型支持 `groupBy`（缺省 `['table', 'list', 'gallery', 'board']`）。
   * 未列入的视图（如 `feed` / 未实现泳道的 `timeline`）分组控件置灰并给出可见说明
   * （不得「可点但无效」，design.md §24.6）。
   */
  supportsGroupBy?: DataViewType[];
  /**
   * 可选（Item 146）：旧列 / 筛选键 → 新键的**读取别名映射**（仅迁移层使用，写回恒用新键；
   * 如待办 `due → due_at`、任务 `permission → permission_scope`、笔记中文列键 → 英文键）。
   * 与共享 `LEGACY_KEY_ALIASES` 合并（design.md §24.5.1 别名表）。
   */
  legacyKeyAliases?: Record<string, string>;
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
