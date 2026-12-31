/**
 * 联系人（contact）对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 136）。
 *
 * 纯数据描述（无 JSX / 无副作用），可被单测与页面复用：
 * - 看板 `boardField: 'category'`（分组，自由文本）→ 只读看板（`writable: false` + 无写入口 →
 *   不渲染拖拽手柄；工具栏分组禁用并提示「该对象无可用状态字段」）；
 * - 生日 / 近期纪念日：`birthday` 日期字段走 `fieldDisplay`；派生「近期生日 / 纪念日」只放
 *   `filterOnlyFields`（只进筛选面板，不进数据列 / 字段配置）；
 * - 分类 / 组织 / 电话 / 邮箱 / 所在地等既有列全部保留为 schema 字段。
 */
import {
  SPEC_URNS,
  listUpcomingContactCelebrations,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';

const CONTACT_STATUS_OPTIONS: Array<{ value: string; label: string; tone: 'success' | 'muted' }> = [
  { value: 'active', label: '活跃', tone: 'success' },
  { value: 'archived', label: '已归档', tone: 'muted' },
];

export function contactTitleOf(obj: ShiguangObject): string {
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : '未命名联系人';
}

export function contactStatusOf(obj: ShiguangObject): string {
  return obj.payload?.status === 'archived' ? 'archived' : 'active';
}

const textOf = (obj: ShiguangObject, key: string): string | null => {
  const raw = obj.payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
};

/** 7 天内是否有生日 / 纪念日（派生筛选口径，与联系人生日横幅一致）。 */
export function contactHasUpcomingCelebration(obj: ShiguangObject, now: Date = new Date()): boolean {
  if (obj.payload?.status === 'archived') return false;
  const tzOffset = -now.getTimezoneOffset();
  return listUpcomingContactCelebrations(obj.payload, now, tzOffset, 7).length > 0;
}

export const CONTACT_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '姓名', kind: 'text', width: 180, display: (obj) => contactTitleOf(obj as ShiguangObject) },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    writable: false,
    width: 88,
    options: CONTACT_STATUS_OPTIONS,
    display: (obj) => contactStatusOf(obj as ShiguangObject),
  },
  { key: 'category', label: '分类', kind: 'text', width: 100, display: (obj) => textOf(obj as ShiguangObject, 'category') ?? undefined },
  { key: 'phone', label: '电话', kind: 'text', width: 130, display: (obj) => textOf(obj as ShiguangObject, 'phone') ?? undefined },
  { key: 'email', label: '邮箱', kind: 'text', width: 170, display: (obj) => textOf(obj as ShiguangObject, 'email') ?? undefined },
  { key: 'organization', label: '组织', kind: 'text', width: 130, display: (obj) => textOf(obj as ShiguangObject, 'organization') ?? undefined },
  { key: 'location', label: '所在地', kind: 'text', width: 110, display: (obj) => textOf(obj as ShiguangObject, 'location') ?? undefined },
  { key: 'birthday', label: '生日', kind: 'date', width: 120 },
  { key: 'tags', label: '标签', kind: 'tags', width: 140 },
  { key: 'summary', label: '简介', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 132 },
];

export function createContactSchema(): ObjectViewSchema<ShiguangObject> {
  return {
    specUrn: SPEC_URNS.CONTACT,
    label: '联系人',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => contactTitleOf(obj),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'category',
    timelineField: 'updated_at',
    feedField: 'updated_at',
    fields: CONTACT_FIELDS,
    filterOnlyFields: [
      {
        key: 'upcoming_celebration',
        label: '近期生日 / 纪念日',
        kind: 'derived',
        writable: false,
        display: (obj) => contactHasUpcomingCelebration(obj as ShiguangObject),
      },
    ],
  };
}

/** 默认联系人 schema：供测试 / 快照复用。 */
export const contactSchema: ObjectViewSchema<ShiguangObject> = createContactSchema();
