import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 回归锁定：完成反馈完整方案（收尾实现 A）+ 过期策略默认值落地（B）。
 * 源码级不变量，防后续改动把动效 / 撤销 / 可关闭 / reduced-motion / 默认值弄丢。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const todoView = read('src/features/todo/TodoView.tsx');
const dataViewTable = read('src/components/dataview/DataViewTable.tsx');
const checkbox = read('src/components/shared/ObjectCheckbox.tsx');
const todoRow = read('src/components/todo/TodoRow.tsx');
const home = read('src/features/home/HomeDigestPanel.tsx');
const layer = read('src/components/shared/CompletionFeedbackLayer.tsx');
const feedbackPanel = read('src/features/settings/FeedbackPanel.tsx');
const settingsView = read('src/features/SettingsView.tsx');
const statusBadge = read('src/components/shared/StatusBadge.tsx');
const scaffold = read('src/components/shared/DetailScaffold.tsx');
const expiryKernel = read('packages/core/src/expiry-policy.ts');
const expiryExec = read('src/utils/expiryPolicy.ts');

test('A1: 待办勾选 —— 小勾扩散 / 划线淡出（TodoRow / 卡片 / 详情承担；表格视图统一走 DataView）', () => {
  assert.match(checkbox, /sg-check-pop/);
  assert.match(checkbox, /sg-checkbox-ring/);
  assert.match(checkbox, /if \(next\) triggerBurst\(\)/);
  // TodoRow 划线淡出同步收到 200ms（原 340ms）
  assert.match(todoRow, /duration-200/);
  assert.doesNotMatch(todoRow, /duration-\[340ms\]/);
  // Item 134：待办页换 DataView 基座（行完成动效仅在卡片/详情承担；表格数据区不再自写折叠定时器）
  assert.match(todoView, /<ObjectPage/);
  assert.doesNotMatch(todoView, /collapseTimers/);
  assert.match(dataViewTable, /data-dataview-table/);
  // 旧的收起/淡出全局样式仍保留（卡片行继续复用）
  assert.match(css, /\.sg-row-collapse/);
  assert.match(css, /\.sg-row-fade/);
});

test('A2: 今日完成计数滚数 +1 + 进度条平滑推进（首页三秒面板）', () => {
  assert.match(home, /computeTodayTodoProgress/);
  assert.match(home, /data-today-progress/);
  assert.match(home, /data-today-done-count/);
  assert.match(home, /sg-count-bump/);
  assert.match(home, /data-today-progress-fill/);
  assert.match(home, /transition-\[width\]/);
  assert.match(home, /role="progressbar"/);
  // 首页布局铁律不变：composer 仍是 shrink-0 最后成员
  const childrenIdx = home.indexOf('<div className="shrink-0">{children}</div>');
  assert.ok(childrenIdx > home.indexOf('data-home-digest-facts'));
});

test('A3: 对象状态流转 —— 状态 chip 过渡 + 行/卡片/详情成功色描边脉冲（300ms 回落）', () => {
  assert.match(statusBadge, /transition-colors duration-200/);
  assert.match(app, /subscribeCompletionEvents/);
  assert.match(app, /sg-success-pulse/);
  assert.match(app, /setTimeout\(\(\) => node\.classList\.remove\('sg-success-pulse'\), 320\)/);
  assert.match(scaffold, /data-object-frame=\{objectId\}/);
  assert.match(css, /\.sg-success-pulse\s*\{[\s\S]*?animation:\s*sg-success-pulse 300ms/);
});

test('A4: 底部居中撤销短条 —— 4s 消失、悬浮/聚焦暂停、可关闭、避开 composer/结果条/Tab 栏', () => {
  assert.match(layer, /COMPLETION_BAR_DURATION_MS = 4000/);
  assert.match(layer, /onMouseEnter=\{\(\) => setPaused\(true\)\}/);
  assert.match(layer, /onMouseLeave=\{\(\) => setPaused\(false\)\}/);
  assert.match(layer, /event\.key !== 'Escape'/);
  assert.match(layer, /data-completion-undo/);
  assert.match(layer, /data-completion-dismiss/);
  assert.match(layer, /data-completion-bar/);
  assert.match(layer, /\[data-scope-kind\], \[data-result-dock\], \[data-mobile-tabbar\]/);
  assert.match(layer, /fixed left-1\/2/);
});

test('A5: 里程碑庆祝极轻量（光晕/纸屑 0.8–1s），可关 + 每天最多一次节流', () => {
  assert.match(layer, /data-celebration=\{feedback\.milestone\}/);
  assert.match(layer, /sg-celebration-glow/);
  assert.match(layer, /sg-confetti/);
  assert.match(css, /sg-celebration-layer[\s\S]{0,200}900ms/);
  assert.match(css, /sg-confetti-fall 900ms/);
  const core = read('packages/core/src/completion-feedback.ts');
  assert.match(core, /lastCelebratedDayKey === dayKey/);
  assert.match(core, /MILESTONE_COPY/);
});

test('A6: 偶发文案（5–8 次完成一句、同一会话不重复、纯文本）+ 待办完成接线', () => {
  const util = read('src/utils/completionFeedback.ts');
  assert.match(util, /noteTodoCompletion/);
  assert.match(util, /advanceEncouragement/);
  assert.match(util, /playCompletionChime/);
  assert.match(app, /announceTodoCompletion/);
  assert.match(app, /noteTodoCompletion\(/);
  assert.match(app, /encouragement: moment\.encouragement/);
  // 待办完成自带 UndoBatch：短条「已完成 · 撤销」可整条回滚
  assert.match(app, /isCompletion/);
  assert.match(app, /effectiveUndo = undo \?\? ownBatch \?\? null/);
  assert.match(app, /handleCompletionUndo/);
  assert.match(app, /rollbackUndoBatch/);
});

test('A7: 其它对象不做完成感 —— 归档/剪藏成功给「已收好」+ 撤销，纯流转只脉冲', () => {
  const util = read('src/utils/completionFeedback.ts');
  assert.match(util, /classifyStatusTransition/);
  assert.match(util, /return toStatus === 'archived' \? 'stowed' : null/);
  assert.match(app, /text: '已收好'/);
  assert.match(app, /stowOwnBatch/);
  assert.match(app, /kind === 'stowed' \? 'object-stowed' : 'object-transition'/);
  // 批量写入路径不发逐行事件（只由调用方给一次 toast）
  const batchBody = app.slice(app.indexOf('const applyHumanFieldPatchBatch = async'), app.indexOf('const enrichCreatedClipsWithCapture'));
  assert.doesNotMatch(batchBody, /emitCompletionEvent/);
});

test('A8: 开关集中在设置页一项（动效与庆祝默认开 / 提示音默认关）+ reduced-motion 与可关闭', () => {
  assert.match(feedbackPanel, /data-feedback-panel/);
  assert.match(feedbackPanel, /动效与庆祝/);
  assert.match(feedbackPanel, /完成提示音/);
  assert.match(settingsView, /<FeedbackPanel/);
  assert.match(app, /sg-motion-off/);
  const util = read('src/utils/completionFeedback.ts');
  assert.match(util, /DEFAULT_FEEDBACK_PREFS: CompletionFeedbackPrefs = \{ motion: true, sound: false \}/);
  assert.match(util, /prefers-reduced-motion: reduce/);
  // CSS：reduced-motion + sg-motion-off 双闸停用全部完成反馈动效
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]{0,600}\.sg-success-pulse/);
  assert.match(css, /html\.sg-motion-off \.sg-check-pop/);
  assert.match(css, /html\.sg-motion-off \.sg-celebration-layer\s*\{\s*display: none;/);
});

test('B: 过期策略 5 个推荐默认值落地（可配置覆盖 + 撤销台账沿用）', () => {
  // 1) enabled 默认 true、mode 默认 ask（沉默超时后自动收敛）
  assert.match(expiryKernel, /enabled: true,\s*\n\s*mode: 'ask'/);
  assert.match(expiryKernel, /confirm_timeout_days: 7,\s*\n\s*fallback_action: 'archive'/);
  // 2) 逾期待办归档而非 done：todo 规则只有一条（ask → archive），高优只升级提醒
  assert.match(expiryKernel, /id: 'todo_overdue_ask'/);
  assert.doesNotMatch(expiryKernel, /id: 'todo_high_priority_downgrade'/);
  assert.match(expiryKernel, /escalate_if: \['priority_high', 'deferred_too_many'\]/);
  // 3) 保守阈值：todo 72h / bill 720h + 14d / note+idea 2160h
  assert.match(expiryKernel, /trigger_after_hours: 72/);
  assert.match(expiryKernel, /trigger_after_hours: 720/);
  assert.match(expiryKernel, /confirm_timeout_days: 14/);
  assert.ok((expiryKernel.match(/trigger_after_hours: 2160/g) ?? []).length >= 2);
  // 4) mode=auto 显式覆盖：不问直接执行 fallback
  assert.match(expiryKernel, /config\.mode === 'auto'/);
  assert.match(expiryKernel, /expiry:\$\{rule\.id\}:auto/);
  // 5) 循环对象只 notify 不动整条（含 ask/archive 规则强制降级为提示）
  assert.match(expiryKernel, /recurringNotifyOnly/);
  assert.match(expiryKernel, /recurringNotifyOnly && rule\.action !== 'notify' \? 'notify' : rule\.action/);
  // 配置覆盖：按 id 合并默认规则（数组 / 对象均可），不丢其余默认
  assert.match(expiryKernel, /mergeExpiryPolicyConfig/);
  assert.match(expiryKernel, /patches\.set\(/);
  // 执行器：state 保留 deferCounts（顺延累计不丢）+ 30 天撤销台账沿用
  assert.match(expiryExec, /deferCounts/);
  assert.match(expiryExec, /EXPIRY_UNDO_TTL_MS = 30 \* 86_400_000/);
  assert.match(expiryExec, /EXPIRY_UNDO_MAX_ENTRIES = 200/);
  // 待确认视图：{days} 是「已逾期天数」，账单长逾期升级提醒
  assert.match(expiryExec, /resolveExpiryAnchorMs/);
  assert.match(expiryExec, /bill_long_overdue/);
});
