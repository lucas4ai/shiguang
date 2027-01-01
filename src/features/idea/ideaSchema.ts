/**
 * 灵感对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 135 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook：
 * - 字段：标题 / 成熟度 / 摘要（content）/ 触发场景 / 标签 / 更新时间 / 创建时间 / 置顶（pinned_at）/
 *   待验证问题 / 提醒时间（spec 全字段覆盖）；
 * - 展示 hook：标题后 Pin 图标（`renderTitleBadges` → 置顶指示，不改标题字号字重）；
 * - 搜索补充：`content` + 旧 `summary` 键（读兼容）+ `trigger_context` + `next_question`；
 * - 旧键别名：`summary → content`、`trigger → trigger_context`、`updated → updated_at`。
 *
 * `IdeaGraphView` 不进 schema，作为 `graph` 例外由 IdeaView 通过 `extraViews` 懒加载（不 seed）。
 */
import { createElement, type ReactNode } from 'react';
import { Pin } from 'lucide-react';
import {
  IDEA_MATURITIES,
  IDEA_MATURITY_LABELS,
  SPEC_URNS,
  normalizeIdeaMaturity,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { ideaDisplayTitle, ideaMaturityOf } from '../../components/idea/ideaMaturity';
import { isIdeaPinned } from './ideaFlow';

const IDEA_MATURITY_TONES: Record<IdeaMaturity, 'neutral' | 'info' | 'success' | 'muted'> = {
  spark: 'neutral',
  growing: 'info',
  ready: 'success',
  archived: 'muted',
};

export const IDEA_STATUS_OPTIONS = IDEA_MATURITIES.map((status) => ({
  value: status,
  label: IDEA_MATURITY_LABELS[status],
  tone: IDEA_MATURITY_TONES[status],
}));

export const IDEA_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
  {
    key: 'status',
    label: '成熟度',
    kind: 'status',
    writable: true,
    options: IDEA_STATUS_OPTIONS,
    display: (obj) => ideaMaturityOf(obj as ShiguangObject),
  },
  {
    key: 'content',
    label: '摘要',
    kind: 'longtext',
    maxChars: 60,
    width: 240,
    display: (obj) => {
      const content = (obj as ShiguangObject).payload?.content ?? (obj as ShiguangObject).payload?.summary;
      return typeof content === 'string' && content.trim() ? content.trim() : null;
    },
  },
  {
    key: 'trigger_context',
    label: '触发场景',
    kind: 'text',
    maxChars: 24,
    width: 160,
    display: (obj) => {
      const ctx = (obj as ShiguangObject).payload?.trigger_context;
      return typeof ctx === 'string' && ctx.trim() ? ctx.trim() : null;
    },
  },
  { key: 'tags', label: '标签', kind: 'tags', width: 150 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', width: 140 },
  { key: 'created_at', label: '创建时间', kind: 'datetime', defaultHidden: true, width: 140 },
  {
    key: 'pinned_at',
    label: '已置顶',
    kind: 'bool',
    defaultHidden: true,
    width: 88,
    display: (obj) => isIdeaPinned(obj as ShiguangObject),
  },
  {
    key: 'next_question',
    label: '待验证问题',
    kind: 'longtext',
    maxChars: 60,
    defaultHidden: true,
    width: 200,
  },
];

/**
 * 派生 / 系统字段（只进筛选，不进数据列；spec 全字段出口）。
 * Item 159：`reminder_at` 属系统次级字段，按「系统字段 → filterOnlyFields」（§24.5.1 #1）
 * 归位，与冻结 FIELD_CONTRACT（idea 数据列清单）一致；kind 保持 `datetime`。
 */
export const IDEA_FILTER_ONLY_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', writable: false },
];

export interface IdeaSchemaDeps {
  /** 看板跨列拖拽写回成熟度（既有 App 注入的 onSetMaturity / applyHumanFieldPatch）。 */
  onSetMaturity?: (obj: ShiguangObject, next: IdeaMaturity) => void | Promise<void>;
}

/** 搜索补充：content + 旧 summary 键 + trigger_context + next_question（design.md §24.5.1）。 */
export function ideaSearchTextOf(obj: ShiguangObject): string {
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ['content', 'summary', 'trigger_context', 'next_question'] as const) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) parts.push(v.trim());
  }
  return parts.join(' ');
}

export function createIdeaSchema(deps: IdeaSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const write = deps.onSetMaturity;
  const renderTitleBadges = (obj: ShiguangObject, _ctx: FieldDisplayContext): ReactNode => {
    if (!isIdeaPinned(obj)) return null;
    return createElement(
      'span',
      {
        key: 'pin',
        'data-title-badge': 'pin',
        role: 'img',
        'aria-label': '已置顶',
        className: 'inline-flex shrink-0 items-center',
      },
      createElement(Pin, { className: 'h-3.5 w-3.5 text-accent', 'aria-hidden': 'true' })
    );
  };
  const base: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.IDEA,
    label: '灵感',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => ideaDisplayTitle(obj as ShiguangObject),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'status',
    timelineField: 'created_at',
    feedField: 'updated_at',
    fields: IDEA_FIELDS,
    filterOnlyFields: IDEA_FILTER_ONLY_FIELDS,
    defaultViews: ['table'],
    legacyKeyAliases: { summary: 'content', trigger: 'trigger_context', updated: 'updated_at' },
    groupableFields: ['status'],
    writableFields: write ? ['status'] : [],
    searchText: ideaSearchTextOf,
    renderTitleBadges,
  };
  if (!write) return base;
  return {
    ...base,
    writeField: (obj, fieldKey, value) => {
      if (fieldKey === 'status') {
        return write(obj as ShiguangObject, normalizeIdeaMaturity(value));
      }
      return undefined;
    },
  };
}

/** 默认（只读）灵感 schema：供测试 / 快照复用；页面使用 `createIdeaSchema({ onSetMaturity })`。 */
export const ideaSchema: ObjectViewSchema<ShiguangObject> = createIdeaSchema();
