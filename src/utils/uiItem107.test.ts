import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 107 回归锁定（待确认 / 设置 / 记录页 / 侧边栏细节核查修复）：
 * A. 待确认：控件统一走 `.sg-detail-btn` 控件语言、删除冗余说明文字、移动端操作热区 ≥40px；
 * B. 设置：信息架构（数据 / 自动化 / 高级）不退化，控件走 `--sg-settings-*` token 类，少说明文字；
 * C. 记录页：事实分区节奏统一（space-y-3）、分区标题统一 meta 档、布局铁律不退化；
 * D. 侧边栏：让位式（主视图收缩 --sg-detail-drawer-w，Item 109 默认 400px）、点主视图空白关闭且不抢主视图交互、
 *    右上角三个独立图标（元数据 / AI 整理 / 删除红字 + 二次确认）、描述文本域定高内部滚动、
 *    短字段两列并排且靠前、参与者选择器单行展示 + 选完自动收起。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const app = read('src/App.tsx');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');
const detailPanel = read('src/components/shared/DetailPanel.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const pending = read('src/features/PendingReviewView.tsx');
const settings = read('src/features/SettingsView.tsx');
const home = read('src/features/home/HomeDigestPanel.tsx');
const attendees = read('src/features/event/EventAttendeeSection.tsx');

test('107-A: 待确认 — 控件统一 sg-detail-btn / 分组标题统一 / 去冗余说明 / 移动端 40px 热区', () => {
  assert.match(pending, /data-pending-review-view/);
  assert.match(pending, /data-pending-actions/);
  assert.match(pending, /data-pending-apply-all/);
  assert.match(pending, /data-pending-accept/);
  assert.match(pending, /data-pending-dismiss/);
  assert.match(pending, /data-pending-default/);
  assert.match(pending, /data-expiry-undo-item/);
  // 按钮统一详情面板控件语言（同 hover/focus/圆角/字号）
  assert.match(pending, /sg-detail-btn sg-detail-btn--primary/);
  assert.match(pending, /sg-detail-btn sg-detail-btn--ghost/);
  // 不再有顶部大段说明段落（超时策略由下拉自解释）
  assert.ok(!pending.includes('过期对象会在这里问一次'), '删除顶部冗余说明段落');
  // 分组标题不再对中文标题用 uppercase + tracking-wide，改为统一样式
  assert.ok(!pending.includes('text-label font-semibold uppercase tracking-wide'), '中文分组标题不使用 uppercase/tracking-wide');
  assert.match(pending, /sg-detail-section__title/);
  // 移动端热区 ≥40px
  assert.match(css, /\[data-pending-review-view\] button,\s*\[data-pending-review-view\] select\s*\{\s*min-height:\s*var\(--sg-touch-min\)/);
});

test('107-B: 设置 — 信息架构分组（Item 114 加外观组），控件走 sg-settings token 类，说明文字精简', () => {
  // Item 114（P1-4）：三组 → 四组（新增顶部「外观」组承载主题切换）。
  assert.equal((settings.match(/data-settings-group="/g) ?? []).length, 4);
  assert.match(settings, /data-settings-group="appearance"/);
  assert.match(settings, /data-settings-group="data"/);
  assert.match(settings, /data-settings-group="automation"/);
  assert.match(settings, /data-settings-group="advanced"/);
  // 主题切换从「数据与存储」移到外观组（data-settings-theme-toggle）。
  const appearanceIdx = settings.indexOf('data-settings-group="appearance"');
  const dataIdx = settings.indexOf('data-settings-group="data"');
  const themeIdx = settings.indexOf('data-settings-theme-toggle');
  assert.ok(themeIdx > appearanceIdx && themeIdx < dataIdx, '主题切换在外观组内、数据组之前');
  assert.equal((settings.match(/data-settings-theme-toggle/g) ?? []).length, 1, '主题切换只渲染一处');
  // 数据组只留「数据与存储 / 运行状态」，动效与反馈归自动化组
  assert.ok(settings.indexOf('<FeedbackPanel') > settings.indexOf('data-settings-group="automation"'), 'FeedbackPanel 归入自动化/偏好组');
  // 控件统一复用 token 类
  assert.match(settings, /sg-settings-input/);
  assert.match(settings, /sg-settings-field/);
  assert.match(settings, /sg-settings-row/);
  assert.match(settings, /sg-settings-card/);
  assert.match(settings, /sg-settings-btn/);
  assert.ok(!/rounded-md border border-line-strong bg-surface px-3 py-1\.5/.test(settings), '不再散落按钮 padding');
  // 精简说明文字
  assert.ok(!settings.includes('提示词版本标签（参与幂等键计算）'), '去掉括号冗长解释');
  assert.match(settings, /data-sync-channel/);
  assert.match(css, /\.sg-settings-input\s*\{/);
  assert.match(css, /\.sg-settings-row\s*\{/);
});

test('107-C: 记录页 — 分区节奏与标题统一，布局铁律不退化', () => {
  assert.match(home, /max-w-4xl/);
  assert.match(home, /hasFacts \? 'justify-start' : 'justify-center'/);
  assert.match(home, /min-h-0 overflow-y-auto/);
  assert.ok(home.indexOf('<div className="shrink-0">{children}</div>') > home.indexOf('data-home-digest-facts'));
  assert.match(home, /className="min-h-0 overflow-y-auto sg-overlay-scroll space-y-2\.5 pb-2"/);
  // Item 114：今日完成进度并入「今天要处理的」表头（信息块 ≤3），行标题升 title 档。
  assert.equal((home.match(/data-today-progress(?!-fill)/g) ?? []).length, 1, '进度条只渲染一处（并入表头）');
  assert.match(home, /min-w-0 flex-1 truncate text-title font-medium text-ink/);
  // Item 117：区块/表头档 12/17 600（--text-label）
  assert.match(home, /id="home-digest-today-title"[\s\S]{0,80}text-label font-semibold text-ink-muted/);
  assert.match(home, /id="home-digest-recent-title"[\s\S]{0,80}text-label font-semibold text-ink-muted/);
  // 系统长句可两行（不再单行硬截断）
  assert.match(home, /line-clamp-2/);
  assert.ok(!home.includes('truncate">{line.text}'), '系统长句不再单行硬截断');
  // R18 行不变式仍保留
  assert.match(home, /className="flex min-h-11 items-center gap-1\.5 rounded-lg border border-line bg-surface px-2 py-0"/);
  assert.match(home, /data-home-digest-action="complete"/);
});

test('107-D1: 侧边栏让位式 + 点主视图空白关闭，不抢主视图交互', () => {
  // Item 109 校准：默认宽度 480px → 400px，抽屉宽度改走同一 token（可拖拽调整）。
  assert.match(css, /--sg-detail-drawer-w:\s*400px/);
  assert.match(css, /\.sg-app-shell\[data-detail-drawer-open='true'\] \.sg-app-main\s*\{\s*padding-right:\s*var\(--sg-detail-drawer-w\)/);
  assert.match(app, /data-detail-drawer-open=\{detailDrawerOpen \? 'true' : undefined\}/);
  assert.match(app, /className="sg-app-main flex-1 min-w-0 flex flex-col"/);
  assert.match(drawer, /max-w-\[var\(--sg-detail-drawer-w\)\]/);
  assert.match(drawer, /pointer-events-none fixed inset-0/);
  // 宽屏无遮罩（主内容可见可读），窄屏保留 14% 遮罩点遮罩关闭
  // Item 140（design.md §23.2）：覆盖层上限 1279 → 遮罩 xl:hidden（≥1280 让位无遮罩）
  assert.match(drawer, /bg-black\/\[0\.14\][\s\S]{0,40}xl:hidden/);
  // 桌面点主视图空白 / 左侧导航关闭；主视图里的按钮、输入、对象行保留自身行为
  assert.match(drawer, /document\.addEventListener\('click', onDocClick, true\)/);
  assert.match(drawer, /target\.closest\('\[data-object-detail-drawer\]'\)/);
  assert.match(drawer, /target\.closest\('\[data-sg-popover\]'\)/);
  assert.match(drawer, /button, a, input, select, textarea, label, \[role="button"\], \[role="checkbox"\], \[data-object-row\]/);
  assert.ok(!drawer.includes('aria-modal="true"'), '桌面侧栏为非模态让位面板，不再声明 aria-modal');
});

test('107-D2: 侧栏右上角三个独立图标（元数据 / AI 整理 / 删除红字 + 确认）', () => {
  // Item 112 校准：三图标组抽到共享原语 DetailPanelActions（ObjectWorkspace / Task / Idea / Media 共用）。
  assert.match(detailPanel, /data-detail-action="metadata"/);
  assert.match(detailPanel, /data-detail-action="reparse"/);
  assert.match(detailPanel, /data-detail-action="delete"/);
  assert.match(detailPanel, /sg-detail-icon-btn sg-detail-icon-btn--danger/);
  assert.match(detailPanel, /data-detail-delete-confirm/);
  assert.match(detailPanel, /<Popover[\s\S]{0,200}deleteConfirmOpen/);
  assert.match(workspace, /<DetailPanelActions/);
  assert.match(css, /\.sg-detail-icon-btn--danger\s*\{[\s\S]*?color:\s*var\(--sg-status-danger\)/);
});

test('107-D3: 描述文本域定高内部滚动 + 正文档字号，两列短字段并排且靠前', () => {
  assert.match(css, /--sg-detail-textarea-h:\s*calc\(var\(--sg-detail-value-leading\) \* 4 \+ var\(--sg-space-3\)\)/);
  assert.match(css, /\[data-object-detail-drawer\] \.sg-detail-prop textarea,[\s\S]{0,120}\[data-object-detail-sheet\] \.sg-detail-prop textarea\s*\{[\s\S]{0,260}height:\s*var\(--sg-detail-textarea-h\)/);
  assert.match(css, /\[data-object-detail-drawer\] \.sg-detail-prop textarea,\s*\[data-object-detail-sheet\] \.sg-detail-prop textarea\s*\{\s*font-size:\s*var\(--sg-detail-reading-size\);\s*line-height:\s*var\(--sg-detail-reading-leading\);/, '侧栏正文档字号 14/24 为全局基档（Item 150：排版不分断点）');
  assert.ok(!/@media \(min-width: 768px\)[\s\S]{0,400}\[data-object-detail-drawer\] \.sg-detail-prop textarea\s*\{[\s\S]{0,200}font-size:/.test(css), '桌面断点不得再覆盖侧栏 textarea 字号（§21.5 #4）');
  assert.match(css, /\[data-object-detail-drawer\] \.sg-detail-prop textarea[\s\S]{0,400}overflow-y:\s*auto/);
  // Item 133（design.md v3.0 §23.5）：stack 行废除；默认单列 label 左置，≥520 两列仍 label 左置
  const detailPanelNoComments = detailPanel.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/layout\?: 'row' \| 'stack'/.test(detailPanel), 'DetailPanelProp 不再支持 layout=stack');
  assert.ok(!/sg-detail-prop--stack/.test(detailPanelNoComments), 'DetailPanelProp 不再输出 stack 类');
  assert.ok(!/\.sg-detail-prop--stack\s*\{/.test(css), 'stack 行样式规则已废除');
  assert.match(css, /\.sg-detail-prop-grid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(css, /\[data-detail-panel-two-col='true'\] \.sg-detail-prop-grid\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  // 抽屉短字段前置 + 两两并排
  assert.match(workspace, /isShortDrawerField/);
  assert.match(workspace, /const short: SchemaField\[\] = \[\];/);
  // Item 133（§23.5 / §23.6）：抽屉字段行进 DetailPanelFieldSection → DetailPanelFieldList（单列 label 左置 + 拖拽排序）
  assert.match(workspace, /DetailPanelFieldSection/);
  assert.match(detailPanel, /export function DetailPanelFieldSection\([\s\S]{0,1400}<DetailPanelFieldList/);
  assert.match(workspace, /fields\.map\(\(field\) => \(\{[\s\S]{0,200}renderField\(field\)/);
  // 待办 状态 + 优先级合并、截止 + 提醒两列
  assert.match(workspace, /<DetailPanelProp label="状态">/);
  assert.match(workspace, /className="sg-detail-prop-grid"[\s\S]{0,200}<DetailPanelProp label="截止">/);
});

test('107-D4: 参与者选择器单行展示 + 选完自动收起', () => {
  assert.match(attendees, /data-attendee-option=\{contact\.object_id\}/);
  // 姓名 + 分类/机构同行（不再 block 折成两行）
  assert.match(attendees, /\{meta && \(\s*<span className="ml-1\.5 text-ink-muted">\{meta\}<\/span>/);
  assert.ok(!attendees.includes('<span className="block truncate text-meta text-ink-muted">'), '参与者分类/机构不再另起一行');
  // 选中（checked=true）后自动收起选择器
  assert.match(attendees, /if \(checked\) \{\s*setPickerOpen\(false\);\s*setQuery\(''\);/);
});
