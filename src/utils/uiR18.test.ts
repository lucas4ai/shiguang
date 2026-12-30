import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../design/designTokens';

/**
 * R18 回归锁定（接手续做）：
 * 1. 手机端遮挡 / 组件过大：首页待办完成改紧凑圆形勾选、整理面板紧凑单行列表 + 错误弱化折叠；
 * 2. 整理耗时记录：每条任务 queued/started/finished/duration_ms + 失败原因；最近 20 条（含失败）持久化；
 * 3. Load failed 韧性：resilientFetch（超时 / 重试 / 离线快速失败）+ 可读中文错误；
 * 4. 表格配置入口（与筛选同级工具条，Item 79 修正）+ 筛选右侧抽屉 + 工具条/筛选条/chips 紧凑 token；
 * 5. 键盘态收起整理指示条。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const homeDigest = read('src/features/home/HomeDigestPanel.tsx');
const ingestBar = read('src/features/ingest/IngestStatusBar.tsx');
const ingestStore = read('src/features/ingest/ingestStore.ts');
const app = read('src/App.tsx');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const tableConfig = read('src/components/shared/TableConfigControl.tsx');
const pageShell = read('src/components/shared/ObjectPageShell.tsx');
const listTools = read('src/components/shared/ListTools.tsx');
const popover = read('src/components/shared/Popover.tsx');
const filters = read('src/components/shared/useObjectFilters.tsx');
const tokens = read('src/design/designTokens.ts');

test('R18-1: 首页待办行 — 完成改行首紧凑圆形勾选（22 视觉 + 40 热区），行尾动作收为小图标，标题不再被挤', () => {
  assert.match(homeDigest, /data-home-digest-action="complete"/, '完成动作独立小按钮');
  assert.match(homeDigest, /sg-home-check/, '完成按钮用紧凑圆形勾选样式');
  assert.match(homeDigest, /className="sg-home-row-open flex min-h-10 min-w-0 flex-1/, '标题区 flex-1 铺开');
  assert.match(homeDigest, /sg-home-row-action/, '账单标记已付 / 查看收为行尾小图标');
  assert.match(homeDigest, /className="flex min-h-11 items-center gap-1\.5 rounded-lg border border-line bg-surface px-2 py-0"/, '行高 44 且竖向不再额外堆 padding');
  // 不再出现大号文字按钮（完成 / 标记已付 / 查看）
  assert.ok(!/\{row\.action === 'complete' \? '完成'/.test(homeDigest), '移除大文字按钮');
  assert.ok(!/>\s*标记已付\s*</.test(homeDigest), '标记已付不再是文字按钮');
  assert.ok(!/>\s*查看\s*</.test(homeDigest), '查看不再是文字按钮');
  // CSS：22 视觉 + 透明热区 40（inset -9）；行尾图标 28 视觉 + 热区 40（inset -6）
  assert.match(css, /button\.sg-home-check\s*\{[\s\S]*?width:\s*22px;[\s\S]*?height:\s*22px/);
  assert.match(css, /\.sg-home-check::after\s*\{[\s\S]*?inset:\s*-9px/);
  assert.match(css, /button\.sg-home-row-action\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*28px/);
  assert.match(css, /\.sg-home-row-action::after\s*\{[\s\S]*?inset:\s*-6px/);
});

test('R18-2: 整理面板 — 紧凑单行（摘要/状态/耗时/小图标操作）、错误弱化折叠、限高内部滚动、最近整理耗时', () => {
  assert.match(ingestBar, /data-ingest-panel/);
  assert.match(ingestBar, /max-h-\[min\(34dvh,300px\)\]/, '展开列表限高（不与首页滚动互遮挡）');
  assert.match(ingestBar, /overflow-y-auto/, '限高区内部滚动');
  assert.match(ingestBar, /data-ingest-preview/);
  assert.match(ingestBar, /data-ingest-stage/);
  assert.match(ingestBar, /data-ingest-timing/);
  assert.match(ingestBar, /describeIngestTaskTiming\(task, now\)/, '逐条显示整理耗时 / 失败耗时');
  assert.match(ingestBar, /data-ingest-error-toggle/, '长错误可展开详情');
  assert.match(ingestBar, /errorExpanded \? 'break-words whitespace-pre-wrap' : 'truncate'/, '错误默认单行弱化截断');
  assert.match(ingestBar, /data-ingest-history/, '最近整理记录区');
  assert.match(ingestBar, /describeIngestHistoryTiming\(entry\)/);
  assert.match(ingestBar, /sg-ingest-btn/, '重试 / 忽略为小图标按钮（28 视觉 + 40 热区）');
  assert.match(ingestBar, /title="重试"/);
  assert.match(ingestBar, /title="忽略"/);
  assert.ok(!/>重试\s*</.test(ingestBar), '不再用「重试」文字大按钮');
  assert.ok(!/>忽略\s*</.test(ingestBar), '不再用「忽略」文字按钮');
  assert.match(css, /button\.sg-ingest-btn\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*28px/);
  assert.match(css, /\.sg-ingest-btn::after\s*\{[\s\S]*?inset:\s*-6px/);
  // 键盘态：整理指示条一并收起，避免挡住 composer 上方空间
  assert.match(css, /html\[data-keyboard-open='true'\] \[data-ingest-indicator\]\s*\{\s*display:\s*none !important/);
});

test('R18-3: 整理耗时记录 — queued/started/finished/duration_ms + 失败原因，最近 20 条（含失败）持久化', () => {
  assert.match(ingestStore, /export const MAX_INGEST_HISTORY = 20/);
  assert.match(ingestStore, /queuedAt: number;/);
  assert.match(ingestStore, /startedAt: number \| null;/);
  assert.match(ingestStore, /finishedAt: number \| null;/);
  assert.match(ingestStore, /durationMs: number \| null;/);
  assert.match(ingestStore, /failureReason: string \| null;/);
  assert.match(ingestStore, /attempts: number;/);
  assert.match(ingestStore, /begin\(id\): void|begin\(id\) \{/, '开始执行记录 started_at');
  assert.match(ingestStore, /version: 2/, '持久化升级为 v2（含 history）');
  assert.match(ingestStore, /history: keptHistory/);
  assert.match(ingestStore, /recordHistory\(task, 'done'/, '成功写历史（含耗时）');
  assert.match(ingestStore, /recordHistory\(failedTask, 'error'/, '失败写历史（含失败原因）');
  assert.match(ingestStore, /export function formatIngestDuration/);
  assert.match(ingestStore, /`整理耗时 \$\{formatIngestDuration\(task\.durationMs\)\}`/);
  assert.match(ingestStore, /`失败 \$\{formatIngestDuration\(task\.durationMs\)\}`/);
  assert.match(ingestStore, /`失败 \$\{formatIngestDuration\(entry\.durationMs\)\}`/);
  // 旧 v1 数组 / 无 history 数据向后兼容
  assert.match(ingestStore, /if \(Array\.isArray\(parsed\)\) return \{ tasks: parsed, history: \[\] \}/);
  // App 传入 history，面板展示
  assert.match(app, /const ingestHistory = ingestSnapshot\.history/);
  assert.match(app, /history=\{ingestHistory\}/);
});

test('R18-4: Load failed 韧性 — 超时 / 重试 / 离线快速失败 + 可读中文错误，triage 请求全部走 resilience 层', () => {
  const resilient = read('src/services/resilientFetch.ts');
  assert.match(resilient, /TRIAGE_REQUEST_TIMEOUT_MS = 40_000/);
  assert.match(resilient, /AbortController/);
  assert.match(resilient, /isRetryableStatus/);
  assert.match(resilient, /NetworkUnavailableError/);
  assert.match(resilient, /Load failed\|failed to fetch/i);
  assert.match(resilient, /网络不稳定，已保留原件可重试/);
  assert.match(resilient, /当前无网络，已保留原件可重试/);
  assert.match(resilient, /网络超时，已保留原件可重试/);
  assert.match(resilient, /服务暂时不可用（HTTP/);
  // App 的两处 /api/ai/triage 都走 resilientFetch（主链路 + 作用域命令/追问链路）
  const triageCalls = app.match(/resilientFetch\('\/api\/ai\/triage'/g) ?? [];
  assert.ok(triageCalls.length >= 2, `triage 请求均应走 resilientFetch（当前 ${triageCalls.length} 处）`);
  assert.ok(!/authFetch\('\/api\/ai\/triage'/.test(app), '不再有裸 authFetch 调用 triage');
  assert.match(app, /describeRequestFailure\(err\)/, '失败文案转为可读中文');
  assert.match(app, /options\?\.debugRecorder\?\.noteStep\(`整理请求重试/);
});

test('R18-5/Item79: 表格配置入口与筛选同层级（工具条）+ 筛选右侧抽屉 + 工具条/筛选条控件紧凑 token', () => {
  // Item 79：表格右侧不再有配置控件；配置入口（排序 / 列配置 / 字段配置）与筛选同级在工具条。
  assert.ok(!objectTable.includes('TableSidePanel'), '表格右侧配置侧栏已移除');
  assert.ok(!objectTable.includes('data-table-side-panel'));
  assert.ok(!objectTable.includes('data-table-side-toggle'));
  assert.ok(!objectTable.includes('PanelRightOpen'));
  assert.match(objectTable, /useTableConfigRegistration\(configDescriptor\)/, 'ObjectTable 向工具条注册配置入口');
  assert.match(tableConfig, /export function TableConfigControl/);
  assert.match(tableConfig, /data-table-config-trigger/);
  assert.match(tableConfig, /data-table-config-panel/);
  assert.match(tableConfig, /data-table-config-section="sort"/);
  assert.match(tableConfig, /data-table-config-section="columns"/);
  assert.match(tableConfig, /data-table-column-config/, '保留旧测试锚点');
  assert.match(tableConfig, /<Popover/, '桌面端配置弹层走共享 Popover');
  assert.match(tableConfig, /<MobileSheet/, '移动端配置面板走底部 Sheet');
  assert.ok(pageShell.indexOf('<TableConfigControl') > pageShell.indexOf('{tools}'), '配置入口与筛选并列在工具条');
  assert.ok(!/absolute right-2 top-1 z-10/.test(objectTable));
  // 筛选：桌面端 dock 到视口右侧，收起态入口在工具条右侧
  assert.match(popover, /dock\?: 'right'/);
  assert.match(popover, /dockWidth = 320/);
  assert.match(popover, /right: 0,/);
  assert.match(popover, /data-docked=\{docked \? 'right' : undefined\}/);
  // Item 86：筛选不再走右侧侧边栏，改为工具条内锚定 Popover（与表格设置同形态）
  assert.ok(!listTools.includes('dock="right"'), '筛选不在右侧侧边栏展开');
  assert.match(listTools, /data-list-tools-popover/);
  assert.match(listTools, /side="bottom"/);
  assert.match(listTools, /data-list-tools-collapse/);
  assert.match(listTools, /aria-label="收起筛选与排序"/);
  assert.match(css, /\.sg-dock-right\s*\{/);
  // 紧凑 token：工具条 / 筛选条 / 列配置控件（PC 与手机同一套 4/6/8px 间距 token）
  assert.equal(OBJECT_SPACING.popoverPadding, 'p-1.5');
  assert.equal(OBJECT_SPACING.popoverGap, 'gap-1.5');
  // Item 119（design.md §4）：表头高度走 --table-header-height 38px token（不再 py-1）
  assert.equal(OBJECT_SPACING.tableHeadY, 'h-[var(--table-header-height)]');
  assert.equal(OBJECT_SPACING.headerGap, 'gap-1 sm:gap-1.5');
  // Item 119（design.md §7）：常规按钮 / Tab 13/500 · 32px；单行 Input 34px；左右 10-12px
  assert.match(CONTROL_TOKENS.trigger, /px-2\.5 /);
  assert.match(CONTROL_TOKENS.trigger, /text-body font-medium/);
  assert.match(CONTROL_TOKENS.trigger, /sm:h-\[var\(--control-height-md\)\]/);
  assert.match(CONTROL_TOKENS.field, /px-2\.5 /);
  assert.match(CONTROL_TOKENS.field, /sm:h-\[var\(--control-height-lg\)\]/);
  assert.match(CONTROL_TOKENS.option, /sm:h-\[var\(--control-height-md\)\]/);
  assert.match(CONTROL_TOKENS.popover, /p-1\.5/);
  assert.match(tokens, /compactGap: 'gap-1 sm:gap-1\.5'/);
  assert.match(filters, /className="flex flex-wrap items-center gap-1"/);
  assert.match(filters, /px-1\.5 py-0\.5 text-label/, '筛选 chips 内边距收紧 + 12/17（Filter Label 档）');
  assert.match(css, /\[data-object-toolbar\]\s*\{\s*gap:\s*var\(--sg-space-1-5\)/);
  assert.match(css, /\[data-filter-chips\]\s*\{\s*gap:\s*var\(--sg-space-1\)/);
  assert.match(css, /\[data-filter-chip\]\s*\{\s*padding:\s*2px var\(--sg-space-1-5\)/);
});
