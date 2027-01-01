import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS, listSpecs } from '@shiguang/core';
import { buildSchemaFormModel } from './schemaForm';
import { groupRowsByField } from '../components/dataview/dataViewModel';

/**
 * Item 115 回归锁定（gap audit R29 P1-1 / P1-2 / P1-3 / P2-5）——Item 164 校准：
 * - 业务不变量保留：DataViewBoard 列宽 token / 空列占位 / 折叠列、待办创建入口统一（无内联输入，
 *   顶栏打开对象表单弹窗）、10 对象页统一 `<ObjectPage/>`、新建弹窗标题随规格 + 字段提示去技术术语、
 *   同列排序稳定；
 * - 旧实现专属断言（`todoBoardPrefs` 列宽预设 / `Board` 列宽拖拽 / `ObjectTable` 列界 /
 *   `QuickAddShell` 一行式输入 / 旧看板卡片 ⋯ 菜单）随 Item 164 死文件清理删除。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const todoView = read('src/features/todo/TodoView.tsx');
const dataViewBoard = read('src/components/dataview/DataViewBoard.tsx');
const dataView = read('src/design/dataView.ts');
const modal = read('src/features/ObjectFormModal.tsx');
const schemaForm = read('src/utils/schemaForm.ts');
const app = read('src/App.tsx');

test('115-2 (P1-1): 看板列宽落地 —— DataViewBoard 列宽 280–320 token + 折叠列 + 空列占位', () => {
  assert.match(dataViewBoard, /V3_VIEW\.board\.columnMinWidth/);
  assert.match(dataViewBoard, /V3_VIEW\.board\.columnMaxWidth/);
  assert.match(dataViewBoard, /data-board-column-count/);
  assert.ok(!todoView.includes('TodoBoardConfigControl'), '待办页不再引用旧看板配置面板');
  assert.ok(!fs.existsSync(path.join(root, 'src/components/todo/TodoBoardConfigControl.tsx')), '旧看板配置面板已删');
  assert.ok(!fs.existsSync(path.join(root, 'src/components/shared/Board.tsx')), '旧 Board 已删');
});

test('115-3 (P1-1): 看板卡片壳仍紧凑（base gap-1.5 / px-2.5 py-2）', () => {
  assert.match(dataView, /base:\s*\n?\s*'group relative flex w-full min-w-0 flex-col gap-1\.5 rounded-lg border border-line bg-surface px-2\.5 py-2/);
  // DataViewBoard 卡片字段 ≤4 且全部走 fieldDisplay
  assert.match(dataViewBoard, /\.slice\(0, 4\)/);
  assert.match(dataViewBoard, /<FieldCell/);
});

test('115-4 (P1-1): 空列占位明确 + 折叠列可展开接收卡片', () => {
  // Item 134：DataViewBoard 空列虚线占位「暂无」（14/400 ink-muted，最小高 96）
  assert.match(dataViewBoard, /data-board-empty-column=\{col\.value\}/);
  assert.match(dataViewBoard, /min-h-\[96px\][\s\S]{0,260}暂无/);
  assert.match(dataViewBoard, /data-board-collapse=\{col\.value\}/);
  assert.match(dataViewBoard, /aria-expanded=\{!isCollapsed\}/);
});

test('115-5 (P1-1): 待办页创建入口统一 —— 内联输入下线（§26.1），顶部打开表单弹窗', () => {
  assert.ok(!todoView.includes('<TodoQuickAdd'));
  assert.ok(!todoView.includes('setQuickAddSignal'));
  const objectPage = read('src/features/ObjectPage.tsx');
  assert.match(objectPage, /data-object-create/);
  assert.match(todoView, /onCreate=\{onCreate\}/);
  assert.match(todoView, /createLabel="新建待办"/);
  // 同列排序稳定不变（DataViewBoard 按 schema 分组，列内保持输入顺序）
  const items = [
    { id: 'a', status: 'open' as const },
    { id: 'b', status: 'open' as const },
    { id: 'c', status: 'open' as const },
  ];
  const groups = groupRowsByField(
    { specUrn: 'urn:test', label: '待办', getId: (o: { id: string }) => o.id, getTitle: (o: { id: string }) => o.id, getUpdatedAt: () => '', fields: [{ key: 'status', label: '状态', kind: 'status', options: [{ value: 'open', label: '未开始' }] }] } as never,
    items as unknown as never,
    'status',
    { keepEmpty: false }
  );
  assert.deepEqual(
    (groups as unknown as Array<{ items: Array<{ id: string }> }>)[0]!.items.map((i) => i.id),
    ['a', 'b', 'c']
  );
});

test('115-7 (P1-3): 全部对象页统一 ObjectPage（无内联 QuickAdd；旧组件已删）', () => {
  const views = [
    ['src/features/todo/TodoView.tsx', '新建待办'],
    ['src/features/task/TaskView.tsx', '新建任务'],
    ['src/features/idea/IdeaView.tsx', '新建灵感'],
    ['src/features/note/NotesView.tsx', '新建笔记'],
    ['src/features/bill/BillView.tsx', '新建账单'],
    ['src/features/event/EventView.tsx', '新建日程'],
    ['src/features/contact/ContactView.tsx', '新建联系人'],
    ['src/features/clip/ClipView.tsx', '新建剪藏'],
    ['src/features/media/MediaView.tsx', '新建视觉'],
    ['src/features/custom/GenericObjectView.tsx', ''],
  ] as const;
  for (const [file, label] of views) {
    const src = read(file);
    assert.match(src, /<ObjectPage/, `${file} 使用 v3 通用对象页壳`);
    assert.ok(!src.includes('ObjectQuickAdd'), `${file} 不再渲染 ObjectQuickAdd`);
    assert.ok(!src.includes('QuickAddShell'), `${file} 不再引用 QuickAddShell`);
    assert.ok(!src.includes('data-object-quick-add'), `${file} 不再有内联输入 DOM 锚点`);
    assert.ok(!src.includes('handleCreateClick'), `${file} 不再聚焦内联输入`);
    assert.ok(!/\{quickAdd\}/.test(src), `${file} 无内联 quickAdd 挂载`);
    assert.ok(!src.includes('onQuickCreate'), `${file} 不再保留 onQuickCreate prop`);
    assert.match(src, /onCreate/, `${file} 顶栏新建仍打开对象表单弹窗`);
    if (label) {
      assert.ok(src.includes(`createLabel="${label}"`), `${file} 顶栏新建文案为 ${label}`);
    }
  }
  // Item 164：旧内联新建文件与 App 回调已清
  for (const dead of [
    'src/components/todo/TodoQuickAdd.tsx',
    'src/components/shared/ObjectQuickAdd.tsx',
    'src/components/shared/QuickAddShell.tsx',
  ]) {
    assert.equal(fs.existsSync(path.join(root, dead)), false, `${dead} 已删除`);
  }
  assert.ok(!app.includes('quickCreateForType'), 'App 不再保留 quickCreateForType');
  assert.ok(!app.includes('onQuickCreate'), 'App 不再传 onQuickCreate');
});

test('115-8 (P1-3): 新建弹窗标题随规格 + 字段提示去技术术语', () => {
  // 标题 / aria-label / 提交按钮都随规格显示「新建待办 / 新建笔记 / …」
  assert.match(modal, /aria-label=\{`新建\$\{getSpecLabel\(specUrn\)\}`\}/);
  assert.match(modal, /<h2 className="text-section font-semibold text-ink">新建\{getSpecLabel\(specUrn\)\}<\/h2>/);
  assert.match(modal, /`创建\$\{getSpecLabel\(specUrn\)\}`/);
  assert.ok(!/aria-label="新建对象"/.test(modal), '弹窗不再一律「新建对象」');
  assert.ok(!/>新建对象<\/h2>/.test(modal));

  // 字段提示：所有已注册规格都不得残留 ISO 8601 / RFC3339 / YYYY-MM-DD / P1W 等技术术语
  assert.match(schemaForm, /export function humanizeFieldDescription/);
  const specs = listSpecs();
  assert.ok(specs.length >= 9, `列出全部规格（${specs.length}）`);
  for (const spec of specs) {
    const model = buildSchemaFormModel(spec.spec_urn);
    for (const field of model.fields) {
      const text = field.description ?? '';
      assert.ok(
        !/ISO\s?8601|RFC\s?3339|YYYY-MM-DD|MM-DD|date-only|\bP1W\b/.test(text),
        `${spec.spec_urn}.${field.key} 提示仍含技术术语：${text}`
      );
    }
  }
  // 自然语言示例（语义不变）：日期示例 2027-01-20 09:00；循环示例 每周 / 每两周
  const todo = buildSchemaFormModel(SPEC_URNS.TODO);
  assert.match(todo.fields.find((f) => f.key === 'due_at')!.description!, /例如 2027-01-20 09:00/);
  assert.match(todo.fields.find((f) => f.key === 'recurrence')!.description!, /例如：每天、每周一，或每隔两周/);
  const event = buildSchemaFormModel(SPEC_URNS.EVENT);
  assert.match(event.fields.find((f) => f.key === 'start_at')!.description!, /例如 2027-01-20 09:00/);
});
