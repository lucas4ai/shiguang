import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mergeHintLabel } from './mergeHint';

/**
 * Item 112 回归锁定（侧边栏一致性修复，来自 R29 gap audit P0-1/P0-2/P1-6/P2-1/P2-3/P2-4）：
 * A. 所有对象侧边栏固定右上角 `元数据 / AI 整理 / 删除` 三图标（共享 DetailPanelActions），
 *    无 raw_entry_ids 时 AI 整理保持可见但禁用置灰并带 title 说明；任务/灵感不再有 ⋯ 单菜单；媒体补操作组；
 * B. 长标题可读：非聚焦 2 行截断 + title 全量提示，点击进入编辑态（blur 提交保持）；
 * C. 手机详情 Sheet 描述文本域 16/24（修正未定义 token 导致的 16/19）；
 * D. 事件侧栏字段序：描述/议程在提醒之后、采集/回看时间之前（系统派生时间降权）；
 * E. 联系人头像 xs 首字固定 2xs 10/14；
 * F. 元数据/历史不再出现 lww/crdt 技术缩写（mergeHintLabel 中文映射）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const detailPanel = read('src/components/shared/DetailPanel.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const task = read('src/components/task/TaskDetailView.tsx');
const idea = read('src/components/idea/IdeaDetailView.tsx');
const mediaView = read('src/features/media/MediaView.tsx');
const mediaDetail = read('src/components/media/MediaDetail.tsx');
const app = read('src/App.tsx');
const contactAvatar = read('src/components/shared/ContactAvatar.tsx');
const metaPanel = read('src/components/ObjectMetaPanel.tsx');
const history = read('src/features/HistoryView.tsx');

test('112-A1: 共享三图标组 — metadata/reparse/delete + danger 红 + 二次确认 popover，缺 raw 时禁用置灰不隐藏', () => {
  assert.match(detailPanel, /export function DetailPanelActions/);
  assert.match(detailPanel, /data-detail-action="metadata"/);
  assert.match(detailPanel, /data-detail-action="reparse"/);
  assert.match(detailPanel, /data-detail-action="delete"/);
  assert.match(detailPanel, /sg-detail-icon-btn--danger/);
  assert.match(detailPanel, /data-detail-delete-confirm/);
  // reparse 恒定渲染（不包在条件里隐藏），hasRawEntry=false 只是 disabled + title 说明原因
  assert.match(detailPanel, /const reparseDisabled = reparseBusy \|\| !hasRawEntry \|\| !onReparse/);
  assert.match(detailPanel, /该对象没有原始输入，无法用 AI 重新整理/);
  assert.match(detailPanel, /disabled=\{reparseDisabled\}/);
  assert.ok(
    !/hasRawEntry\s*&&[\s\S]{0,80}data-detail-action="reparse"/.test(detailPanel),
    'AI 整理不得按 raw_entry_ids 有无隐藏'
  );
});

test('112-A2: 待办/日程/账单/联系人/自定义/任务/灵感/媒体 全部复用 DetailPanelActions，⋯ 单菜单不再用于侧边栏', () => {
  for (const [name, src] of [
    ['ObjectWorkspace', workspace],
    ['TaskDetailView', task],
    ['IdeaDetailView', idea],
    ['MediaView', mediaView],
  ] as const) {
    assert.match(src, /<DetailPanelActions/, `${name} 必须复用共享三图标组`);
  }
  assert.match(app, /<DetailPanelActions[\s\S]{0,400}specLabel="视觉"/, 'App 媒体详情侧栏补三图标组');
  assert.ok(!task.includes('<DetailOverflowMenu'), '任务侧边栏不再用 ⋯ 单菜单');
  assert.ok(!idea.includes('<DetailOverflowMenu'), '灵感侧边栏不再用 ⋯ 单菜单');
  // 任务/灵感/视觉都接线了删除与 AI 整理回调
  assert.match(app, /<IdeaDetailView[\s\S]{0,2000}onDelete=\{handleSoftDelete\}/);
  assert.match(app, /<TaskDetailView[\s\S]{0,2000}onDelete=\{handleSoftDelete\}/);
  assert.match(app, /<TaskDetailView[\s\S]{0,2000}onReparseObject=\{handleReparseObject\}/);
});

test('112-B: 长标题可读 — DetailTitleField 2 行截断 + title 全量 + 点击编辑 + blur 提交', () => {
  assert.match(detailPanel, /export function DetailTitleField/);
  assert.match(detailPanel, /data-detail-title-display/);
  assert.match(detailPanel, /title=\{display\}/);
  assert.match(detailPanel, /onBlur=\{commitAndExit\}/);
  assert.match(css, /\.sg-detail-panel__title--read\s*\{[\s\S]{0,220}-webkit-line-clamp:\s*2/);
  assert.match(css, /\.sg-detail-panel__title--read\s*\{[\s\S]{0,260}overflow:\s*hidden/);
  assert.match(workspace, /inDrawer \? \([\s\S]{0,400}<DetailTitleField/);
  assert.match(task, /inDrawer \? \([\s\S]{0,260}<DetailTitleField/);
  assert.match(idea, /inDrawer \? \([\s\S]{0,260}<DetailTitleField/);
  assert.match(mediaDetail, /<h2 className="sg-detail-panel__title" title=\{title\}>/);
});

test('112-C: 手机详情 Sheet 长文文本域 16/24 — 修正未定义 token（--sg-leading-strong）', () => {
  assert.ok(
    !/line-height:\s*var\(--sg-text-strong--line-height\)/.test(css),
    '不得再引用未定义 token（计算期非法值会回退成继承行高 19px）'
  );
  assert.match(
    css,
    /@media \(max-width: 767px\)\s*\{\s*\[data-object-detail-drawer\] \.sg-detail-prop \.sg-detail-prop__value textarea,\s*\[data-object-detail-sheet\] \.sg-detail-prop \.sg-detail-prop__value textarea\s*\{[\s\S]{0,200}font-size:\s*var\(--sg-text-strong\);[\s\S]{0,80}line-height:\s*var\(--sg-leading-strong\)/
  );
  assert.match(
    css,
    /\[data-object-detail-sheet\] \.sg-detail-prop textarea\s*\{[\s\S]{0,160}font-size:\s*var\(--sg-text-strong\);[\s\S]{0,80}line-height:\s*var\(--sg-leading-strong\)/
  );
  // 定高 88px + 内部滚动契约仍在
  assert.match(
    css,
    /\[data-object-detail-drawer\] \.sg-detail-prop textarea,\s*\[data-object-detail-sheet\] \.sg-detail-prop textarea\s*\{[\s\S]{0,220}overflow-y:\s*auto/
  );
});

test('112-D: 事件侧栏字段序 — 采集/回看系统派生时间降权到描述/议程之后', () => {
  assert.match(workspace, /SYSTEM_DERIVED_TIME_KEYS = new Set\(\['captured_at', 'reviewed_at'\]\)/);
  assert.match(workspace, /return \[\.\.\.short, \.\.\.rest, \.\.\.systemTime\]/);
  assert.ok(
    workspace.indexOf('SYSTEM_DERIVED_TIME_KEYS.has(field.key)') <
      workspace.indexOf('else if (isShortDrawerField(field))'),
    '系统派生时间必须先于短字段分流，避免 captured_at/reviewed_at 抢在描述之前'
  );
});

test('112-E: 联系人头像 xs 首字字号固定 2xs 10/14（不被外层字号档覆盖）', () => {
  assert.match(contactAvatar, /data-contact-avatar-size=\{size\}/);
  assert.match(contactAvatar, /xs: 'h-5 w-5 sg-text-2xs'/);
  assert.match(
    css,
    /\[data-contact-avatar\]\[data-contact-avatar-size='xs'\]\s*\{[\s\S]{0,160}font-size:\s*var\(--sg-text-2xs\);[\s\S]{0,80}line-height:\s*var\(--sg-leading-2xs\)/
  );
});

test('112-F: 元数据/历史 lww/crdt 零残留 — mergeHintLabel 中文映射 + 可见文本无技术缩写', () => {
  assert.equal(mergeHintLabel('lww'), '最后写入生效');
  assert.equal(mergeHintLabel('crdt'), '文本合并');
  assert.equal(mergeHintLabel('append'), '追加合并');
  assert.equal(mergeHintLabel(undefined), '最后写入生效');
  assert.equal(mergeHintLabel(''), '最后写入生效');
  assert.equal(mergeHintLabel('weird_hint'), '自定义合并', '未知 key 不回显原始缩写');
  assert.match(metaPanel, /mergeHintLabel\(op\.merge_hint\)/);
  assert.match(history, /mergeHintLabel\(op\.merge_hint\)/);
  assert.ok(!/merge_hint \|\| 'lww'/.test(metaPanel));
  assert.ok(!/merge_hint \|\| 'lww'/.test(history));
  assert.ok(!/merge_hint \|\| 'lww'/.test(history.slice(history.indexOf('table'))));
  // 全站可见文本（元数据/历史/表单/详情/设置）不再出现 lww/crdt 字面量
  for (const rel of [
    'src/components/ObjectMetaPanel.tsx',
    'src/features/HistoryView.tsx',
    'src/features/ObjectWorkspace.tsx',
    'src/components/SchemaPayloadForm.tsx',
    'src/features/SettingsView.tsx',
  ]) {
    const src = read(rel);
    assert.ok(!/['"`]lww['"`]/.test(src), `${rel} 不得再输出 lww 字面量`);
    assert.ok(!/['"`]crdt['"`]/.test(src), `${rel} 不得再输出 crdt 字面量`);
  }
  // 演示种子笔记正文里的合并策略表也改为中文，打开笔记阅读时同样零残留
  const seed = read('src/adapters/seed-data.ts');
  assert.ok(!/\| title \| lww \|/.test(seed));
  assert.ok(!/\| content \| crdt \|/.test(seed));
});
