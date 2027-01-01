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
const homeDigest = read('src/features/home/RecordPage.tsx');
const ingestBar = read('src/features/ingest/IngestStatusBar.tsx');
const ingestStore = read('src/features/ingest/ingestStore.ts');
const app = read('src/App.tsx');
const popover = read('src/components/shared/Popover.tsx');
const filters = read('src/components/shared/useObjectFilters.tsx');
const tokens = read('src/design/designTokens.ts');

test('R18-1（Item 164 校准）: 记录页待处理/活动行 — 紧凑行高 40、图标 + 标题单行截断，无大号文字按钮', () => {
  assert.match(homeDigest, /data-home-row=\{objectId\}/, '行锚点保留');
  assert.match(homeDigest, /ROW_TITLE_CLASS = 'min-w-0 flex-1 truncate text-body font-medium text-ink'/);
  assert.match(homeDigest, /className="flex h-10 w-full items-center gap-2 rounded px-1/, '行高 40 紧凑');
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

test('R18-5/Item79（Item 164 校准）: 字段/筛选/排序在 DataView 工具条 fixed 弹层；工具条/筛选条 token 紧凑', () => {
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.ok(!dvTable.includes('TableSidePanel'), 'DataViewTable 无右侧配置侧栏');
  assert.ok(!dvTable.includes('data-table-side-panel') && !dvTable.includes('data-table-side-toggle'));
  assert.match(toolbar, /data-dataview-toolbar-btn="filter"/);
  assert.match(toolbar, /data-dataview-toolbar-btn="sort"/);
  assert.match(toolbar, /data-dataview-toolbar-btn="fields"/);
  assert.match(toolbar, /data-dataview-panel=\{panel\}/);
  assert.match(toolbar, /clampPopoverLeft/);
  // 筛选：popover 基座仍保留 dock 能力（未强制右侧）
  assert.match(popover, /dock\?: 'right'/);
  assert.match(popover, /dockWidth = 320/);
  assert.match(popover, /data-docked=\{docked \? 'right' : undefined\}/);
  // Item 164：旧 ListTools / TableConfigControl / ObjectPageShell 已删
  for (const dead of [
    'src/components/shared/ListTools.tsx',
    'src/components/shared/TableConfigControl.tsx',
    'src/components/shared/ObjectPageShell.tsx',
  ]) {
    assert.equal(fs.existsSync(path.join(root, dead)), false, `${dead} 已删除`);
  }
  // 紧凑 token：工具条 / 筛选条 / 弹层（PC 与手机同一套 4/6/8px 间距 token）
  assert.equal(OBJECT_SPACING.popoverPadding, 'p-1.5');
  assert.equal(OBJECT_SPACING.popoverGap, 'gap-1.5');
  assert.equal(OBJECT_SPACING.tableHeadY, 'h-[var(--table-header-height)]');
  assert.equal(OBJECT_SPACING.headerGap, 'gap-1 sm:gap-1.5');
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
