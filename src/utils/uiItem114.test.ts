import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { expiryActionLabel, expiryRuleLabel } from './expiryPolicy';
import { buildHomeFacts } from '../features/home/useHomeFacts';
import type { DailySweepSummary } from './dailySweep';

/**
 * Item 114 回归锁定（gap audit P0-4/P0-5/P0-6/P1-4/P1-5/P1-7）：
 * A. 待确认可刷新恢复（INITIAL_VIEW_IDS 含 pending）；
 * B. 记录页去重：每日结算只由 HomeDigestPanel 单源展示（提醒计数并入同处），ResultDock 只留撤销批次；
 * C. 9 类对象页 composer 距底统一 16px（单一来源 = MobileComposerDock 默认 pb-0 + main py-4）；
 * D. 设置页收口：主题回外观组、运行状态默认不显示绝对路径/Blob、高级分组折叠、自定义对象无 URN、配方表单 13/20；
 * E. 待确认：去内部 ID（中文规则名 + 对象标题/类型）、升级项置顶、移动操作行可换行；
 * F. 记录页层级：行标题 title 档、系统长句两行、进度并入表头（信息块 ≤3）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const app = read('src/App.tsx');
const dock = read('src/components/shared/MobileComposerDock.tsx');
const resultDock = read('src/components/shared/ResultDock.tsx');
const recordPage = read('src/features/home/RecordPage.tsx');
const homeFacts = read('src/features/home/useHomeFacts.ts');
const pending = read('src/features/PendingReviewView.tsx');
const policy = read('src/utils/expiryPolicy.ts');
const settings = read('src/features/SettingsView.tsx');
const daily = read('src/features/settings/DailySweepPanel.tsx');
const customPanel = read('src/features/custom/CustomObjectPanel.tsx');
const customForm = read('src/features/custom/CustomSpecForm.tsx');

test('114-A: 待确认可刷新恢复 — INITIAL_VIEW_IDS 含 pending', () => {
  const initialSet = app.slice(
    app.indexOf('const INITIAL_VIEW_IDS'),
    app.indexOf('function getInitialView')
  );
  assert.match(initialSet, /'pending'/, "INITIAL_VIEW_IDS 必须包含 'pending'");
});

test('114-B: 记录页「今日结算」单一来源 —— AI 结果块（useHomeFacts）唯一展示，ResultDock 不再渲染今日推进', () => {
  assert.ok(!resultDock.includes('今日推进：'), 'ResultDock 不再重复「今日推进」行');
  assert.ok(!resultDock.includes('dailySweepSummary'), 'ResultDock 不再接收每日结算摘要');
  assert.ok(!resultDock.includes('data-result-dock-advance'));
  assert.match(resultDock, /if \(docked\.length === 0\) return null/);
  // 首页只在有撤销批次时挂载 ResultDock（无空槽）
  assert.match(app, /view === 'capture' && dockToastIds\.size > 0 &&/);

  const summary: DailySweepSummary = {
    at: '2026-12-30T21:00:00.000Z',
    trigger: 'scheduled',
    patchCount: 2,
    archivedEvents: 2,
    completedTodos: 0,
    derivedContactReminders: 0,
    overdueTodos: 1,
    dueBills: 0,
    longOverdueBills: 0,
    staleClips: 0,
    notices: [],
    skipped: [],
    text: '今日结算：已归档 2 个日程 · 1 个待办已逾期',
  };
  const facts = buildHomeFacts({
    objects: [],
    activityLogs: [],
    dailySweepSummary: summary,
    now: new Date('2026-12-31T02:00:00.000Z'),
  });
  const sweepRows = facts.aiResults.filter((r) => r.title === '今日结算');
  assert.equal(sweepRows.length, 1, '今日结算只出现一次（AI 结果块单一来源）');
  assert.match(sweepRows[0]!.detail, /今日结算：已归档 2 个日程/, '结算摘要文案原样展示');
  assert.equal(facts.today.settled, true, '今日状态块同步「已结算」');
  assert.match(homeFacts, /title: '今日结算'/);
});

test('114-C: 对象页 composer 距底统一 16px（单一来源）', () => {
  // dock 默认不再自带 pb-3（与 main py-4 叠加成 28px）
  assert.match(dock, /return desktop \? <div className="shrink-0 pb-0">\{children\}<\/div> : null/);
  assert.ok(!dock.includes('pb-3'), 'dock 不再保留 pb-3 额外留白');
  // 待办不再用 desktopClassName 特例
  assert.ok(!app.includes('desktopClassName="shrink-0 pb-0"'), '待办不再保留 dock 贴底特例');
});

test('114-D: 设置页收口 — 外观组承载主题、运行状态隐藏内部实现、高级分组折叠、无 URN、配方 13/20', () => {
  // 主题切换移出「数据与存储」到外观组
  const appearanceIdx = settings.indexOf('data-settings-group="appearance"');
  const dataIdx = settings.indexOf('data-settings-group="data"');
  const themeIdx = settings.indexOf('data-settings-theme-toggle');
  assert.ok(appearanceIdx >= 0 && themeIdx > appearanceIdx && themeIdx < dataIdx);
  assert.equal((settings.match(/data-settings-theme-toggle/g) ?? []).length, 1);
  // 运行状态默认不展示 Blob / 数据目录绝对路径（收进折叠的诊断信息）
  const healthStart = settings.indexOf('data-repo-health');
  const diagIdx = settings.indexOf('data-repo-diagnostics');
  const blobRowIdx = settings.indexOf('<dt className="text-ink-muted">Blob</dt>');
  const dirRowIdx = settings.indexOf('<dt className="shrink-0 text-ink-muted">数据目录</dt>');
  assert.ok(healthStart >= 0 && diagIdx > healthStart && blobRowIdx > diagIdx && dirRowIdx > diagIdx,
    'Blob / 数据目录只出现在折叠的「诊断信息」内');
  assert.match(settings, /data-settings-copy-diagnostics/);
  // 高级内开发者面板按主题分组折叠
  for (const group of ['search', 'ai', 'intent-rules', 'sync']) {
    assert.match(settings, new RegExp(`<AdvancedGroup id="${group}"`), `高级分组 ${group}`);
  }
  assert.match(settings, /function AdvancedGroup[\s\S]{0,400}<details[\s\S]{0,200}data-advanced-group=\{id\}/);
  assert.ok(!settings.includes('HLC 节点名'), '不暴露 HLC 内部术语');
  // 自定义对象列表不直接渲染 urn
  assert.ok(!customPanel.includes('{spec.spec_urn} ·'), '列表不再显示原始 URN');
  assert.ok(!customPanel.includes('>{spec.spec_urn}<'), '正文不输出 URN（仅复制按钮 data 属性/剪贴板）');
  assert.match(customPanel, /data-custom-spec-copy=\{spec\.spec_urn\}/);
  assert.match(customPanel, /个字段/);
  // 配方表单输入统一 13/20（text-body）
  const nameInput = customForm.slice(customForm.indexOf('id="custom-object-name"'), customForm.indexOf('id="custom-object-slug"'));
  assert.match(nameInput, /text-body/, '显示名输入 13/20');
  assert.ok(!customForm.includes('text-title text-ink'), '配方表单不再出现 15/22 输入');
  assert.ok(!/input[\s\S]{0,200}text-meta text-ink/.test(customForm), '配方输入不再游离 11/16 元信息档');
  // 每日结算摘要默认折叠为一行
  assert.match(daily, /data-daily-sweep-details/);
  const detailsIdx = daily.indexOf('<details');
  const summaryIdx = daily.indexOf('<summary');
  assert.ok(detailsIdx >= 0 && summaryIdx > detailsIdx, '摘要用 details/summary 折叠');
  assert.match(daily, /data-daily-sweep-summary className="min-w-0 flex-1 truncate/);
});

test('114-E: 待确认 — 去内部 ID、升级项置顶、移动操作行可换行', () => {
  // 台账不再直接渲染 rule_id / reason / spec_urn
  assert.ok(!pending.includes('{entry.rule_id} · {entry.reason}'), '台账不暴露 rule_id/reason');
  assert.ok(!pending.includes('{formatTime(entry.at)} · {entry.spec_urn}'), '台账不暴露 urn');
  assert.match(pending, /expiryRuleLabel\(entry\.rule_id\)/);
  assert.match(pending, /expiryActionLabel\(entry\.reason\)/);
  assert.match(pending, /getSpecLabel\(entry\.spec_urn\)/);
  // 中文规则名 / 动作说明（不返回内部下划线 ID / expiry: 前缀）
  for (const id of ['todo_overdue_ask', 'event_ended_done', 'bill_overdue_ask', 'note_stale_archive']) {
    const label = expiryRuleLabel(id);
    assert.ok(label && !label.includes('_') && !label.includes('expiry:'), `${id} → ${label}`);
  }
  assert.ok(!expiryRuleLabel('unknown_x').includes('_'));
  assert.equal(expiryActionLabel('expiry:event_ended_done:timeout'), '超时自动处理');
  assert.equal(expiryActionLabel('expiry:event_ended_done:auto'), '自动处理');
  assert.ok(!expiryActionLabel('expiry:event_ended_done:timeout').includes('expiry:'));
  // 升级项置顶，再按 asked_at
  assert.match(
    policy,
    /if \(a\.escalated !== b\.escalated\) return a\.escalated \? -1 : 1;\s*return a\.record\.asked_at\.localeCompare\(b\.record\.asked_at\)/
  );
  // 移动端操作行可换行（不再 nowrap 横向滚动藏按钮）
  assert.match(css, /\[data-pending-review-view\] \[data-pending-actions\]\s*\{\s*flex-wrap:\s*wrap;\s*overflow-x:\s*visible;/);
  assert.ok(!/\[data-pending-actions\][\s\S]{0,160}flex-wrap:\s*nowrap/.test(css), '操作行不再强制 nowrap');
});

test('114-F: 记录页层级（Item 164 校准：RecordPage 4 块信息架构）— 块标题 label 档、行标题 14/500、≤4 块', () => {
  assert.match(recordPage, /data-home-block="today"/);
  assert.match(recordPage, /data-home-block="pending"/);
  assert.match(recordPage, /data-home-block="ai"/);
  assert.match(recordPage, /data-home-block="activity"/);
  assert.match(recordPage, /text-label font-semibold/, '块标题 12/600 label 档');
  assert.match(recordPage, /text-body font-medium/, '行标题 14/500');
  // 行标题 14/500 单行截断（ROW_TITLE_CLASS）
  assert.match(recordPage, /ROW_TITLE_CLASS = 'min-w-0 flex-1 truncate text-body font-medium text-ink'/);
  assert.match(homeFacts, /MAX_PENDING_REVIEWS = 2/);
  assert.match(homeFacts, /MAX_OVERDUE_TODOS = 2/);
  assert.match(homeFacts, /MAX_AI_RESULTS = 2/);
  assert.match(homeFacts, /MAX_ACTIVITY_ROWS = 4/);
});
