/**
 * 灵感对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 135）。
 *
 * 纯数据描述：字段 / 中文成熟度标签与语义色 / 看板 & 时间线默认字段 / 写入口
 * （`writeField` → 既有 `onSetMaturity`）。`IdeaGraphView` 不进 schema，作为
 * `graph` 例外由 IdeaView 通过 `extraViews` 懒加载。
 */
import {
  IDEA_MATURITIES,
  IDEA_MATURITY_LABELS,
  SPEC_URNS,
  normalizeIdeaMaturity,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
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
      const content = (obj as ShiguangObject).payload?.content;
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

export interface IdeaSchemaDeps {
  /** 看板跨列拖拽写回成熟度（既有 App 注入的 onSetMaturity / applyHumanFieldPatch）。 */
  onSetMaturity?: (obj: ShiguangObject, next: IdeaMaturity) => void | Promise<void>;
}

export function createIdeaSchema(deps: IdeaSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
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
  };
  if (!deps.onSetMaturity) return base;
  const write = deps.onSetMaturity;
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
