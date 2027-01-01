import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { PendingReviewEntry } from './expiryPolicy';
import type { DailySweepSummary } from './dailySweep';
import type { IngestHistoryEntry } from '../features/ingest/ingestStore';
import { buildHomeFacts, formatHomeRelativeTime } from '../features/home/useHomeFacts';

/**
 * Item 142 回归锁定（design.md v3.0 阶段 6A）：
 * A. 记录页重构（§26.2）：4 块信息架构 + 布局铁律锚点 + 纯函数 buildHomeFacts 行为；
 * B. 左侧栏交互修正（§27）：垂直位不变（hover 覆盖层不内联分组）、不透明 surface-1 覆盖层、
 *    SidebarFlyout 子项面板、active 2px accent 竖条；
 * C. 对象总览密度（§26.3）：ObjectOverviewCard ≤88 三行 + 网格 3/2/1 列；
 * D. 旧 HomeDigestPanel 保留不引用；规范先行（design.md 落地细化）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const record = read('src/features/home/RecordPage.tsx');
const facts = read('src/features/home/useHomeFacts.ts');
const sidebar = read('src/components/ProgressiveSidebar.tsx');
const flyout = read('src/components/shared/SidebarFlyout.tsx');
const overviewCard = read('src/components/ObjectOverviewCard.tsx');
const app = read('src/App.tsx');
const css = read('src/index.css');
const design = read('docs/design/design.md');

const NOW = new Date(2026, 11, 31, 12, 0, 0, 0); // 2026-12-31 周四 12:00 local

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  objectId: string,
  overrides: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: objectId,
    spec_urn: specUrn,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: 'hlc',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function isoLocal(y: number, m: number, d: number, h = 9): string {
  return new Date(y, m - 1, d, h, 0, 0, 0).toISOString();
}

function makeReview(objectId: string, askedAt: string, escalated = false): PendingReviewEntry {
  const object = makeObj(SPEC_URNS.EVENT, { title: objectId }, objectId);
  return {
    object,
    record: { rule_id: 'r1', asked_at: askedAt, defer_count: 0 },
    rule: null,
    copy: `「${objectId}」已过期，需要处理吗？`,
    escalated,
    timeoutAt: askedAt,
  };
}

function makeSweep(at: string, patchCount = 2): DailySweepSummary {
  return {
    at,
    trigger: 'scheduled',
    patchCount,
    archivedEvents: 1,
    completedTodos: 1,
    derivedContactReminders: 0,
    overdueTodos: 0,
    dueBills: 0,
    longOverdueBills: 0,
    staleClips: 0,
    skipped: [],
    notices: ['已归档 1 个日程'],
    text: '今日结算：已归档 1 个日程 · 已完成 1 个逾期待办',
  };
}

function makeIngest(id: string, finishedAt: number, status: 'done' | 'error' = 'done'): IngestHistoryEntry {
  return {
    id,
    taskId: `task-${id}`,
    preview: '明天 10:00 和贝塔开会',
    scopeKind: 'home',
    status,
    queuedAt: finishedAt - 4000,
    startedAt: finishedAt - 3500,
    finishedAt,
    durationMs: 3500,
    error: null,
  };
}

test('142-A1: 规范先行 — design.md §26.2 / §26.3 / §27.2 落地细化已登记', () => {
  assert.match(design, /Item 142 落地细化（规范先行 · 阶段 6A）/);
  assert.match(design, /移动端落底 \| <768 底部 Tab Bar（41px）/);
  assert.match(design, /当前可见侧栏右缘 \+ 4/);
  assert.match(design, /ObjectOverviewCard/);
  assert.match(design, /data-sidebar-flyout/);
  assert.match(design, /data-home-block/);
  assert.match(facts, /export function buildHomeFacts\(/);
  assert.match(facts, /export function useHomeFacts\(/);
});

test('142-A2: 记录页 4 块信息架构 + 布局铁律锚点（§26.2 / P0-4）', () => {
  // 块顺序（RecordPage 主体渲染段）：today → pending → ai → activity
  const body = record.slice(record.indexOf('export function RecordPage'));
  const order = ['data-home-block="today"', '<PendingBlock', '<AiBlock', '<ActivityBlock'];
  let last = -1;
  for (const needle of order) {
    const idx = body.indexOf(needle);
    assert.ok(idx > last, `RecordPage 缺少/错序块：${needle}`);
    last = idx;
  }
  for (const block of ['pending', 'ai', 'activity']) {
    assert.ok(record.includes(`data-home-block="${block}"`), `子块缺少 data-home-block=${block}`);
  }
  assert.equal((record.match(/<section data-home-block=/g) ?? []).length, 4, '块数 = 4（≤ 4 块 + 1 composer）');
  // 布局铁律：max-w-2xl 列；内容区唯一滚动（flex-1 min-h-0 overflow-y-auto）；有事实 justify-start / 空态 grid 居中
  assert.match(record, /max-w-2xl/, '列宽 max-w-2xl（672）居中');
  assert.match(record, /data-home-digest-facts/, '内容滚动区锚点');
  assert.match(record, /min-h-0 flex-1 overflow-y-auto/, '内容区是唯一滚动容器');
  assert.match(record, /facts\.state === 'facts' \? 'flex flex-col justify-start' : 'grid place-items-center'/, '有事实顶排 / 空态垂直居中');
  assert.match(record, /data-home-composer className="shrink-0"/, 'composer 恒为列最后成员 shrink-0');
  assert.ok(body.indexOf('data-home-composer') > body.indexOf('data-home-digest-facts'), 'composer 在内容区之后（列最后成员）');
  assert.ok(!/className=[^\n]*\bsticky\b/.test(record), '不得用 sticky');
  assert.ok(!/--sg-composer-space|pb-28/.test(record), '不得用补白');
  // 块标题 12/600 uppercase；行标题 14/500；行高 40；徽标 11/500
  assert.match(record, /text-label font-semibold uppercase/);
  assert.match(record, /text-body font-medium/);
  assert.match(record, /flex h-10 w-full items-center/);
  assert.match(record, /sg-text-2xs font-medium/);
  // 空态：主标题 16/600 + 说明 14/400 + 3 条 chips
  assert.match(record, /今天想记点什么？/);
  assert.match(record, /text-section font-semibold text-ink/);
  assert.match(record, /一句话、一张图、一段语音都可以——AI 会帮你整理/);
  assert.match(record, /getComposerSuggestions\(\{ kind: 'home' \}\)\.slice\(0, 3\)/);
  // 4 块源与设计一致
  assert.match(record, /待处理/);
  assert.match(record, /AI 结果/);
  assert.match(record, /最近活动/);
  assert.match(record, /查看全部/);
});

test('142-A3: 旧 HomeDigestPanel 已删（Item 164 死文件清理）；App capture 分支改挂 RecordPage（P0-4）', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/features/home/HomeDigestPanel.tsx')), false, '旧 HomeDigestPanel 已删除');
  assert.equal(fs.existsSync(path.join(root, 'src/features/home/homeDigestRows.ts')), false, '旧 homeDigestRows 已删除');
  assert.ok(!app.includes('HomeDigestPanel'), 'App.tsx 不再引用 HomeDigestPanel');
  assert.match(app, /import \{ RecordPage \} from '\.\/features\/home\/RecordPage'/);
  assert.match(app, /<RecordPage[\s\S]{0,400}pendingReviews=\{pendingReviews\}/);
  assert.match(app, /<RecordPage[\s\S]{0,600}ingestHistory=\{ingestHistory\}/);
  // main capture 分支：不再 justify-center（对齐交给 RecordPage），仍 overflow-hidden（一页不滚动）
  assert.ok(app.includes("'items-center overflow-hidden'"), 'capture main 仍 overflow-hidden');
  assert.ok(!app.includes("'items-center justify-center overflow-hidden'"), 'capture main 不再恒垂直居中');
});

test('142-A4: buildHomeFacts — 空态（0 对象）与今日状态', () => {
  const empty = buildHomeFacts({ objects: [], now: NOW });
  assert.equal(empty.state, 'empty');
  assert.equal(empty.today.dateLabel, '12-31 周四');
  assert.equal(empty.today.hasRecord, false);
  assert.equal(empty.today.total, 0);
  assert.deepEqual(empty.pending, []);
  assert.deepEqual(empty.aiResults, []);
  assert.deepEqual(empty.activity, []);

  // 0 对象 + 空结算摘要（boot 自动扫描产生的 0 patch 摘要）仍是空态
  const emptySweep: DailySweepSummary = {
    ...makeSweep('2026-12-31T03:00:00.000Z', 0),
    notices: [],
    text: '今日结算：没有需要推进的时间状态。',
  };
  const emptyWithSweep = buildHomeFacts({ objects: [], dailySweepSummary: emptySweep, now: NOW });
  assert.equal(emptyWithSweep.state, 'empty');
  assert.equal(emptyWithSweep.aiResults.length, 0);

  const obj = makeObj(SPEC_URNS.TODO, { title: '交房租', status: 'open', due_at: isoLocal(2026, 12, 31) }, 't1');
  const withObj = buildHomeFacts({ objects: [obj], now: NOW });
  assert.equal(withObj.state, 'facts');
  assert.equal(withObj.today.total, 1);
  assert.equal(withObj.today.doneToday, 0);
  assert.equal(withObj.today.settled, false);
  assert.equal(withObj.today.hasRecord, true);
  assert.equal(withObj.activity.length, 1);
  assert.equal(withObj.activity[0]!.meta, formatHomeRelativeTime(obj.updated_at, NOW));

  const settled = buildHomeFacts({
    objects: [obj],
    dailySweepSummary: makeSweep('2026-12-31T03:00:00.000Z'),
    now: NOW,
  });
  assert.equal(settled.today.settled, true);
  assert.equal(settled.aiResults.length, 1);
  assert.equal(settled.aiResults[0]!.title, '今日结算');
});

test('142-A5: buildHomeFacts — 待处理块（待确认前 2 + 逾期待办按截止昇序前 2，≤4 行）', () => {
  const overdueEarly = makeObj(SPEC_URNS.TODO, { title: '早逾期', status: 'open', due_at: isoLocal(2026, 12, 25) }, 'o1');
  const overdueLate = makeObj(SPEC_URNS.TODO, { title: '晚逾期', status: 'in_progress', due_at: isoLocal(2026, 12, 29) }, 'o2');
  const overdueThird = makeObj(SPEC_URNS.TODO, { title: '第三条逾期', status: 'open', due_at: isoLocal(2026, 12, 30) }, 'o3');
  const doneOverdue = makeObj(SPEC_URNS.TODO, { title: '已完成', status: 'done', due_at: isoLocal(2026, 12, 20) }, 'o4');
  const futureTodo = makeObj(SPEC_URNS.TODO, { title: '未到期', status: 'open', due_at: isoLocal(2027, 1, 2) }, 'o5');
  const result = buildHomeFacts({
    objects: [overdueEarly, overdueLate, overdueThird, doneOverdue, futureTodo],
    pendingReviews: [
      makeReview('ev-1', '2026-12-31T01:00:00.000Z'),
      makeReview('ev-2', '2026-12-31T02:00:00.000Z', true),
      makeReview('ev-3', '2026-12-31T03:00:00.000Z'),
    ],
    now: NOW,
  });
  assert.equal(result.pending.length, 4, '待处理 ≤ 4 行');
  assert.deepEqual(
    result.pending.map((item) => item.kind),
    ['review', 'review', 'overdue', 'overdue']
  );
  assert.equal(result.pending[0]!.objectId, 'ev-1');
  assert.equal(result.pending[1]!.objectId, 'ev-2');
  assert.equal(result.pending[1]!.urgent, true, '升级项保留 urgent');
  assert.equal(result.pending[2]!.objectId, 'o1', '逾期按截止昇序（12-25 先于 12-29）');
  assert.equal(result.pending[3]!.objectId, 'o2');
  assert.equal(result.pending[2]!.meta, '逾期 6 天');
  assert.equal(result.today.pendingCount, 3);
  assert.equal(result.counts.pending, 3 + 2, '计数 = 待确认 3 + 逾期待办 2（前 2）');
});

test('142-A6: buildHomeFacts — AI 结果（整理 + 结算 ≤2 按时间倒序）与最近活动（≤4 updated_at 降序）', () => {
  const objects = Array.from({ length: 6 }, (_, i) =>
    makeObj(SPEC_URNS.NOTE, { title: `笔记 ${i}` }, `n${i}`, {
      updated_at: `2026-12-${String(10 + i).padStart(2, '0')}T00:00:00.000Z`,
    })
  );
  const deleted = makeObj(SPEC_URNS.NOTE, { title: '已删除' }, 'gone', {
    updated_at: '2026-12-30T00:00:00.000Z',
    deleted_at: '2026-12-30T01:00:00.000Z',
  });
  const result = buildHomeFacts({
    objects: [...objects, deleted],
    ingestHistory: [
      makeIngest('h1', Date.parse('2026-12-31T03:30:00.000Z')),
      makeIngest('h2', Date.parse('2026-12-31T04:00:00.000Z'), 'error'),
    ],
    dailySweepSummary: makeSweep('2026-12-31T05:00:00.000Z'),
    now: NOW,
  });
  assert.equal(result.activity.length, 4, '最近活动 ≤ 4 行');
  assert.deepEqual(result.activity.map((item) => item.objectId), ['n5', 'n4', 'n3', 'n2']);
  assert.ok(!result.activity.some((item) => item.objectId === 'gone'), '已删除对象不进最近活动');
  assert.equal(result.aiResults.length, 2, 'AI 结果 ≤ 2 条');
  // 结算（05:00 UTC 更晚）排在整理（03:30 UTC）之前
  assert.equal(result.aiResults[0]!.title, '今日结算');
  assert.match(result.aiResults[1]!.title, /已整理「明天 10:00 和贝塔开会」/);
  assert.match(result.aiResults[1]!.detail, /首页自动分流 · 耗时 3\.5s/);

  // 无 AI 来源 → 整块隐藏（0 条）
  const noAi = buildHomeFacts({ objects: [objects[0]!], now: NOW });
  assert.equal(noAi.aiResults.length, 0);
});

test('142-B1: 左侧栏 — hover 覆盖层不内联分组（垂直位不变）+ 不透明 surface-1（无 sg-material）', () => {
  assert.ok(!/sg-material/.test(sidebar), '侧栏不得再用半透明 .sg-material（P2-1 叠字）');
  assert.match(sidebar, /const inlineChildrenVisible = !effectiveCollapsed;/, '内联子项仅固定展开态');
  assert.match(sidebar, /hasChildren && isGroupExpanded && inlineChildrenVisible/, 'hover 覆盖层不新增行 → 垂直位不变');
  // 覆盖层背景 bg-surface (= surface-1) 且为绝对定位（不推挤主区）
  assert.match(sidebar, /absolute left-0 top-0 bottom-0 flex flex-col bg-surface border-r border-line/, '覆盖层不透明 surface-1 + hairline');
  assert.match(sidebar, /data-sidebar-expanded=\{isVisuallyExpanded \? 'true' : 'false'\}/);
  assert.match(sidebar, /data-sidebar-overlay=\{isOverlay \? 'true' : 'false'\}/);
  // aside 宽恒 64（折叠态）；内层覆盖层绝对定位
  assert.match(sidebar, /style=\{\{ width: effectiveCollapsed \? RAIL_WIDTH : sidebarWidth \}\}/, 'aside 折叠恒 64');
  // 垂直位几何：项 44 / 分区 28 / 头部 56 / gap 4
  assert.match(sidebar, /className="h-14 flex items-center border-b border-line shrink-0/);
  assert.match(sidebar, /data-sidebar-section className="h-7 flex items-center/);
  assert.match(sidebar, /relative w-full h-11 flex items-center justify-between/, '一级项 44（h-11，两态同高）');
  assert.match(sidebar, /py-3 px-2 space-y-1/, 'padding-top 12 + 项间距 4');
  // §27.2：分区标题折叠 = hairline 占位（同高 28），展开 = 文本
  assert.match(sidebar, /isVisuallyExpanded \? \([\s\S]{0,180}item\.section[\s\S]{0,180}\) : \([\s\S]{0,140}w-full h-px bg-line/);
  // 覆盖层不透明 CSS 保持（.sg-material 仍供移动 Tab Bar 用，但不得被侧栏引用）
  assert.match(css, /\.sg-material\s*\{[^}]*backdrop-filter/);
  assert.match(css, /--sg-sidebar-cover-bg:\s*var\(--sg-surface-1\)/);
});

test('142-B2: SidebarFlyout 子项面板 + 键盘可达 + active 2px accent 竖条', () => {
  assert.match(flyout, /data-sidebar-flyout/);
  assert.match(flyout, /role="menu"/);
  assert.match(flyout, /role="menuitem"/);
  assert.match(flyout, /width: 'var\(--sg-sidebar-flyout-w\)'/, '宽 180 token');
  assert.match(flyout, /max-h-\[268px\] overflow-y-auto/, '最多 8 项（8×32+12）超出内部滚动');
  assert.match(flyout, /rounded-md border border-line bg-surface p-1\.5 shadow-\[var\(--sg-shadow-popover\)\]/, 'surface-1 + hairline + popover 投影');
  assert.match(flyout, /relative flex h-8 w-full items-center/, '子项高 32');
  assert.match(flyout, /h-5 w-0\.5 -translate-y-1\/2 rounded-full bg-accent-solid/, 'active 左侧 2px accent 竖条 h20');
  assert.match(flyout, /case 'Escape':[\s\S]{0,120}onClose\?\.\(\)/, 'Esc 关闭并归还焦点');
  assert.match(flyout, /case 'ArrowDown'|case 'ArrowUp'/, '↑/↓ roving');
  // 侧栏接入 flyout：hover/点击/→ 打开；指针进入保持；关闭归还焦点
  assert.match(sidebar, /<SidebarFlyout/);
  assert.match(sidebar, /anchor=\{flyoutAnchor\}/);
  assert.match(sidebar, /onClose=\{\(\) => closeFlyout\(true\)\}/);
  assert.match(sidebar, /const rawTop = Math\.round\(btnRect\.top - asideRect\.top\)/, 'flyout y 顶对齐父项顶');
  assert.match(sidebar, /left: Math\.round\(visibleWidthRef\.current \+ FLYOUT_GAP\)/, 'flyout x = 可见侧栏右缘 + 4');
  // active 指示：折叠 + 展开两态 2px accent 竖条（h-5 = 20）+ surface-2 底
  assert.equal((sidebar.match(/data-sidebar-active-bar/g) ?? []).length, 2, '一级项 + 内联子项 active 竖条');
  assert.match(sidebar, /bg-surface-2 text-ink font-semibold/, '选中项 surface-2 抬升底');
  // 滚动保持：同一 nav 节点 + 展开时仅调 nav.scrollTop nearest（不重置 / 不滚页面）
  assert.match(sidebar, /ref=\{navContainerRef\}[\s\S]{0,120}data-sidebar-nav/);
  assert.match(sidebar, /nav\.scrollTop -= navRect\.top - elRect\.top \+ 8/);
  assert.match(sidebar, /nav\.scrollTop \+= elRect\.bottom - navRect\.bottom \+ 8/);
  assert.ok(!/scrollIntoView/.test(sidebar), '不得用 scrollIntoView（会连带滚页面）');
  // 字重约束保持（仅品牌字标 1 处 font-bold）
  assert.equal((sidebar.match(/\bfont-bold\b/g) ?? []).length, 1);
  assert.match(sidebar, /text-brand font-bold/);
});

test('142-C: 对象总览密度 — ObjectOverviewCard ≤88 三行 + 网格 3/2/1 列（§26.3 / P2-5）', () => {
  // 组件 anatomy：padding 12 + meta 12/17 + 标题 14/500/24 + 摘要 14/400/24（单行截断）
  // Item 159（§21.3.1）：去除未登记行高 leading-5（20px）→ 走 text-body 自带 14/24
  assert.match(overviewCard, /px-3 py-2/, '内边距：水平 12 / 垂直 8（§21.1.1 14/24 行高下仍保 3 行 ≤88：实测 87）');
  assert.match(overviewCard, /text-meta text-ink-muted/, 'meta 12/400');
  assert.match(overviewCard, /truncate text-body font-medium text-ink/, '标题 14/500/24 单行');
  assert.match(overviewCard, /truncate text-body text-ink-secondary/, '摘要 14/400/24 单行');
  assert.ok(!/leading-5/.test(overviewCard), '不得再用未登记行高 leading-5（20px）');
  assert.ok(!/line-clamp-2/.test(overviewCard), '摘要不得 2 行以上');
  assert.ok(!/text-title/.test(overviewCard), '卡片标题不得 16');
  assert.match(overviewCard, /rounded-lg border border-line bg-surface px-3 py-2/, 'surface-1 + hairline + 圆角 12');
  assert.match(overviewCard, /hover:border-line-strong hover:bg-surface-2/, 'hover surface-2 + hairline-strong');
  assert.match(overviewCard, /focus-visible:ring-2 focus-visible:ring-accent\/50/, 'focus 2px 环');
  assert.match(overviewCard, /role="button"/);
  assert.match(overviewCard, /Enter' \|\| event\.key === ' '/, 'Enter/Space 打开');
  assert.match(overviewCard, /data-overview-card/);
  assert.match(overviewCard, /data-overview-tags/, '标签并入 meta 行右缘');
  // 网格：≥1280 三列 / 1024–1279 两列 / <768 单列，gap 12
  assert.match(app, /data-object-overview-grid/);
  assert.match(app, /grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3/);
  assert.match(app, /<ObjectOverviewCard/);
  assert.ok(!app.includes('<ObjectCard'), '对象总览不再使用旧 108 高卡片');
});
