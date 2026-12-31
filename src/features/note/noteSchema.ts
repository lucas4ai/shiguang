/**
 * 笔记对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 135）。
 *
 * 纯数据描述：字段 / 状态中文标签与语义色 / 看板 & 时间线默认字段 / 旧视图 id 别名。
 * 笔记列表页当前无字段写回回调：无 `writeField` → 看板为只读（可看不可拖，工具栏给出
 * 只读提示）；状态/字段编辑仍在既有详情（ObjectWorkspace / NotePropertiesEditor）。
 */
import { NOTE_STATUSES, SPEC_URNS, type NoteStatus, type ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import { NOTE_STATUS_LABELS, getObjectTitle } from '../../utils/format';
import { getNoteMeta } from '../../utils/noteViews';

const NOTE_STATUS_TONES: Record<NoteStatus, 'neutral' | 'info' | 'success' | 'muted'> = {
  draft: 'neutral',
  writing: 'info',
  done: 'success',
  archived: 'muted',
};

export const NOTE_STATUS_OPTIONS = NOTE_STATUSES.map((status) => ({
  value: status,
  label: NOTE_STATUS_LABELS[status] ?? status,
  tone: NOTE_STATUS_TONES[status],
}));

export const NOTE_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    options: NOTE_STATUS_OPTIONS,
    display: (obj) => getNoteMeta(obj as ShiguangObject).status,
  },
  {
    key: 'category',
    label: '分类',
    kind: 'text',
    maxChars: 16,
    width: 120,
    display: (obj) => getNoteMeta(obj as ShiguangObject).category || null,
  },
  {
    key: 'summary',
    label: '摘要',
    kind: 'longtext',
    maxChars: 60,
    width: 240,
    display: (obj) => getNoteMeta(obj as ShiguangObject).preview || null,
  },
  {
    key: 'tags',
    label: '标签',
    kind: 'tags',
    width: 150,
    display: (obj) => getNoteMeta(obj as ShiguangObject).tags,
  },
  {
    key: 'word_count',
    label: '字数',
    kind: 'number',
    width: 80,
    display: (obj) => getNoteMeta(obj as ShiguangObject).wordCount,
  },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', width: 140 },
  { key: 'created_at', label: '创建时间', kind: 'datetime', defaultHidden: true, width: 140 },
  {
    key: 'pinned_at',
    label: '已置顶',
    kind: 'bool',
    defaultHidden: true,
    width: 88,
    display: (obj) => getNoteMeta(obj as ShiguangObject).isPinned,
  },
  {
    key: 'aliases',
    label: '别名',
    kind: 'tags',
    defaultHidden: true,
    width: 150,
    display: (obj) => getNoteMeta(obj as ShiguangObject).aliases,
  },
];

export const noteSchema: ObjectViewSchema<ShiguangObject> = {
  specUrn: SPEC_URNS.NOTE,
  label: '笔记',
  getId: (obj) => obj.object_id,
  getTitle: (obj) => getObjectTitle(obj),
  getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
  boardField: 'status',
  timelineField: 'updated_at',
  feedField: 'updated_at',
  fields: NOTE_FIELDS,
  // 旧笔记卡片视图 id 为 `card`（旧 shiguang_view_<note urn> / shiguang_note_view_mode），
  // 读到时映射到内置「画廊」视图（gallery）。
  legacyViewAliases: { card: 'gallery' },
};
