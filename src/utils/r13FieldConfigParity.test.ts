import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS } from '@shiguang/core';
import {
  applyFieldConfigToFields,
  buildObjectFieldConfig,
  saveObjectFieldConfig,
} from './objectFieldConfig';

/**
 * R13 数据级字段配置回归锁定（剩余缺口补齐）：
 * 1) 卡片 / 日历 / 图谱与表格消费同一份字段配置（显示名 / 可见性 / 顺序）；
 * 2) 检索结果页的联系人命中行走 ContactAvatar（无上传 → 文字头像）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const ideaFields = [
  { key: 'title', label: '标题' },
  { key: 'content', label: '核心想法' },
  { key: 'trigger_context', label: '触发场景' },
  { key: 'status', label: '成熟度' },
  { key: 'next_question', label: '待验证问题' },
  { key: 'pinned_at', label: '置顶时间' },
];

test('applyFieldConfigToFields: 显示名 / 可见性 / 顺序统一由数据级配置决定', () => {
  const base = buildObjectFieldConfig(SPEC_URNS.IDEA, null);
  const stored = saveObjectFieldConfig(SPEC_URNS.IDEA, {
    ...base,
    status: { ...base.status!, label: '孵化阶段' },
    trigger_context: { ...base.trigger_context!, visible: false },
    next_question: { ...base.next_question!, order: 1 },
    content: { ...base.content!, order: 4 },
  });
  const config = buildObjectFieldConfig(SPEC_URNS.IDEA, stored);
  const resolved = applyFieldConfigToFields(config, ideaFields);
  const keys = resolved.map((field) => field.key);
  // 隐藏字段被移除（title 永远保留）
  assert.ok(!keys.includes('trigger_context'), 'visible=false 的字段不出现在视图字段清单');
  // 显示名跟随数据级配置
  assert.equal(resolved.find((field) => field.key === 'status')?.label, '孵化阶段');
  // 顺序跟随数据级配置（next_question 提前到 title 之后）
  assert.ok(keys.indexOf('next_question') < keys.indexOf('content'));
  assert.equal(keys[0], 'title');
});

test('applyFieldConfigToFields: 配置里没有的视图派生列保持相对顺序并排在末尾', () => {
  const config = buildObjectFieldConfig(SPEC_URNS.IDEA, null);
  const withDerived = [
    ...ideaFields,
    { key: 'tags', label: '标签' },
    { key: 'updated', label: '更新时间' },
  ];
  const resolved = applyFieldConfigToFields(config, withDerived);
  const keys = resolved.map((field) => field.key);
  assert.deepEqual(keys.slice(-2), ['tags', 'updated']);
  // 派生列标签不被配置改写
  assert.equal(resolved.find((field) => field.key === 'tags')?.label, '标签');
});

test('R13: 数据级字段配置被详情 / 表单消费（Item 164：旧 CardView 已删，配置链路仍单一来源）', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/components/shared/CardView.tsx')), false, '旧 CardView 已删除');
  assert.match(read('src/features/ObjectWorkspace.tsx'), /useObjectFieldConfig\(obj\.spec_urn\)/, '详情通过 specUrn 读同一份配置');
  assert.match(read('src/features/ObjectFormModal.tsx'), /useObjectFieldConfig\(specUrn\)/, '新建/编辑表单通过 specUrn 读同一份配置');
  assert.match(read('src/utils/objectFieldConfig.ts'), /export function applyFieldConfigToFields/);
  // Item 137：自定义对象页迁移 DataView（字段标签取配方 property title；视图字段顺序走 view.fields.order）
  const generic = read('src/features/custom/GenericObjectView.tsx');
  assert.match(generic, /buildCustomSchema\(/);
  assert.match(generic, /<ObjectPage/);
  const customSchema = read('src/features/custom/customSchema.ts');
  assert.match(customSchema, /prop\.title/);
  assert.match(customSchema, /customSpecSignature/);
});

test('R13: 日历视图消费字段配置（隐藏字段不落格 + 标签跟随改名）', () => {
  const calendar = read('src/features/GlobalCalendarView.tsx');
  assert.match(calendar, /useObjectFieldConfigResolver\(\)/);
  assert.match(calendar, /calendarFieldVisible\(configFor, specUrn, key\)/);
  assert.match(calendar, /calendarFieldLabel\(configFor, specUrn, key, fallback\)/);
  assert.match(calendar, /showField\(SPEC_URNS\.TODO, 'due_at'\)/, '待办截止受 due_at 可见性约束');
  assert.match(calendar, /showField\(SPEC_URNS\.CONTACT, 'birthday'\)/, '联系人生日受 birthday 可见性约束');
  assert.match(calendar, /showField\(obj\.spec_urn, 'reminder_at'\)/, '提醒受 reminder_at 可见性约束');
  // Item 125：上下角对象图例排已移除（buildLegendRanges / LEGEND_SPECS 一并删除）；字段可见性
  // 只作用于日期格条目与当日面板条目（上面四条断言）。
  assert.ok(!calendar.includes('CalendarLegend'), 'Item 125: 日历右上角图例排已移除');
});

test('R13: 灵感图谱摘要消费字段配置（可见性 / 显示名 / 顺序）', () => {
  const graph = read('src/features/idea/graph/IdeaGraphView.tsx');
  assert.match(graph, /useObjectFieldConfig\(SPEC_URNS\.IDEA\)/);
  assert.match(graph, /isFieldVisible\(ideaFieldConfig, key\)/);
  assert.match(graph, /fieldOrder\('next_question'\)/);
  assert.match(graph, /fieldConfigLabel\(ideaFieldConfig, 'next_question'\)/);
  assert.match(graph, /detailBlocks\.sort\(\(a, b\) => a\.order - b\.order\)/);
});

test('检索结果页：联系人命中行走 ContactAvatar（含文字头像回退 + 我徽标判定）', () => {
  const search = read('src/features/SearchView.tsx');
  assert.match(search, /import \{ ContactAvatar \} from '\.\.\/components\/shared\/ContactAvatar'/);
  assert.match(search, /contactAvatarBlob\(/);
  assert.match(search, /blob=\{contactAvatarBlob\(obj, blobsById\)\}/, '结果行头像取 payload.avatar_ref 指向的 blob');
  assert.match(search, /isSelf=\{isSelfContact\(/, '本人联系人带 isSelf（与联系人列表一致）');
  assert.match(search, /isContactHit && \(/, '仅联系人命中行渲染头像');
});

test('检索页：整页滚动 + fixed composer 时结果列表底部留白，滑到底不被输入框遮住', () => {
  const search = read('src/features/SearchView.tsx');
  assert.match(
    search,
    /space-y-1.5 pb-16 sm:space-y-3 md:pb-32/,
    '手机端不再常驻底部 composer，仅留悬浮入口空间；桌面仍留 fixed composer 高度'
  );
  const composer = read('src/components/shared/ScopeComposer.tsx');
  assert.match(composer, /fixed bottom-3/, '桌面 search 作用域 composer 仍是 fixed bottom-3（契约 §4.4）');
  assert.match(composer, /isFixed = isSearch && !isMobileViewport/, '手机端 search composer 不再 fixed');
});

test('日历：选中日期后当日清单滚进可见区（网格下方不再看不见）', () => {
  const calendar = read('src/components/calendar/Calendar.tsx');
  assert.match(calendar, /dayPanelRef/);
  assert.match(calendar, /scrollIntoView\(\{ block: 'nearest', behavior: 'smooth' \}\)/);
});

test('灵感详情：AI 标签可确认（与对象详情同一套虚线/确认入口）', () => {
  const detail = read('src/components/idea/IdeaDetailView.tsx');
  assert.match(detail, /aiTags=\{aiTagsOfObject\(obj\)\}/, '灵感详情传 AI 标签集合');
  assert.match(detail, /确认 AI 标签/, 'AI 标签可一键确认');
  const view = read('src/features/idea/IdeaView.tsx');
  assert.match(view, /onConfirmAITags=\{onConfirmAITags\}/, 'IdeaView 透传确认回调');
  const app = read('src/App.tsx');
  assert.match(app, /onConfirmAITags=\{handleConfirmAITags\}[\s\S]{0,200}onPromoteToNote/, 'App 把 handleConfirmAITags 接到 IdeaView');
});

test('设置页：语义召回说明不再写死 SiliconFlow bge-m3（provider 可切换）', () => {
  const settings = read('src/features/SettingsView.tsx');
  assert.ok(!settings.includes('BAAI/bge-m3'), '设置页不再写死具体向量模型');
  assert.ok(!settings.includes('AI_EMBEDDING_*'), '冗长的 provider 说明已精简');
  const panel = read('src/features/settings/SemanticIndexPanel.tsx');
  assert.ok(
    !/<dt className="text-ink-muted">/.test(panel),
    '字段标签不得被长值挤换行（dt 加 shrink-0 whitespace-nowrap）'
  );
});
