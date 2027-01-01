import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 143（v3.0 阶段 6B · 设置页桌面收口 + 样式/token 收口 + P1-1/P2-2/P2-4/陈旧清理）回归：
 * A. P1-1：`dark:text-slate-950` 全仓清零（src/** 测试除外）+ uiItem123 全仓断言；
 * B. P2-2 / 设置页桌面：所有设置按钮 ∈ {28, 34}（小 28 / 实心主操作 34）、输入 14/34 + 2px 环、
 *    留白节奏（区块 20 / group 12 / card 12）、卡片 padding token；
 * C. P2-4：视图标签溢出渐隐 + min-width 64 + 「更多」菜单；popover 左边界 `minLeft`/`clampPopoverLeft`；
 *    新增视图 / 工具栏面板 80vh 内滚；字段配置 `max-h 80vh` + 内部滚动；
 * D. P2-3：死样式 `.sg-kbd` / 旧涟漪光扫清理 + 陈旧注释校准；
 * E. 文档（design.md §22/§30/§31.4/§32）与验收产物（script / acceptance / shots）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel: string) => fs.existsSync(path.join(root, rel));
const css = read('src/index.css');
const design = read('docs/design/design.md');
const settings = read('src/features/SettingsView.tsx');
const tabs = read('src/components/dataview/DataViewTabs.tsx');
const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
const fieldConfig = read('src/components/dataview/DataViewFieldConfig.tsx');
const popoverPos = read('src/components/shared/popoverPosition.ts');
const popover = read('src/components/shared/Popover.tsx');

test('143-A: P1-1 — dark:text-slate-950 全仓清零（src/** 测试文件除外）+ uiItem123 全仓断言', () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(rel);
        continue;
      }
      if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
      if (!/\.(ts|tsx|css)$/.test(entry.name)) continue;
      if (/dark:text-slate-950/.test(read(rel))) offenders.push(rel);
    }
  };
  walk('src');
  assert.deepEqual(offenders, [], `dark:text-slate-950 残留：${offenders.join(', ')}`);
  // Item 164：旧 AppFlowyViewControls 已删（曾出现 dark:text-slate-950）；现行主 CTA 仍统一白字
  assert.equal(fs.existsSync(path.join(root, 'src/features/views/AppFlowyViewControls.tsx')), false, '旧 AppFlowyViewControls 已删');
  assert.match(read('src/components/dataview/DataViewToolbar.tsx'), /accent-solid|bg-accent/);
  // uiItem123 扩展全仓扫描
  const item123 = read('src/utils/uiItem123.test.ts');
  assert.match(item123, /全仓扫描（src\/\*\* 测试文件除外）`dark:text-slate-950` 为 0/);
  assert.match(item123, /walk\('src'\)/);
});

test('143-B: 设置页桌面收口 — 按钮 {28,34} / 输入 14·34 + 2px 环 / 节奏 20·12·12 / 卡片 token', () => {
  // 节奏 token（桌面）：group / card gap 12；区块间距 20；卡片内边距 12
  assert.match(css, /--sg-settings-group-gap:\s*var\(--sg-space-3\);/);
  assert.match(css, /--sg-settings-card-gap:\s*var\(--sg-space-3\);/);
  assert.match(css, /\[data-settings-root\]\s*\{\s*gap:\s*var\(--sg-space-5\);/);
  assert.match(css, /\.sg-settings-card\s*\{[\s\S]*?padding:\s*var\(--sg-card-pad\)/);
  // 小按钮 28（token 保留）；实心主操作 34/14/500（桌面断点统一，高级面板一并归一）
  assert.match(css, /--sg-settings-btn-min-h:\s*28px;/);
  assert.match(css, /\.sg-settings-btn\s*\{[\s\S]*?min-height:\s*var\(--sg-settings-btn-min-h\);/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\[data-settings-root\] button\s*\{\s*box-sizing:\s*border-box;\s*height:\s*var\(--control-height-sm\);\s*min-height:\s*var\(--control-height-sm\);/);
  assert.match(css, /@media \(min-width: 768px\) \{[\s\S]*?\[data-settings-root\] button\.bg-accent-solid\s*\{[\s\S]*?height:\s*var\(--control-height-lg\);/);
  assert.match(css, /\[data-settings-root\] button\.bg-accent-solid\s*\{\s*font-size:\s*var\(--sg-text-body\);\s*line-height:\s*var\(--sg-leading-body\);/, '主 CTA 14/24（Item 150：排版不分断点，原 min-width 断点声明上提为全局基础）');
  // 输入 14/34 + 聚焦 2px 环（.sg-settings-input 既有 + 设置页文本输入归一）
  assert.match(css, /\.sg-settings-input\s*\{[\s\S]*?min-height:\s*var\(--control-height-lg\);[\s\S]*?font-size:\s*var\(--sg-text-body\);[\s\S]*?line-height:\s*var\(--sg-leading-body\);/);
  assert.match(css, /\.sg-settings-input:focus\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  assert.match(css, /@media \(min-width: 768px\) \{[\s\S]*?\[data-settings-root\] input\[type='text'\],[\s\S]*?min-height:\s*var\(--control-height-lg\);[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  // 手机 16/24 例外与既有移动断点规则保留（未在本任务改动）
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.sg-settings-input\s*\{\s*font-size:\s*var\(--sg-text-strong\);/);
  // SettingsView：分组标题行 pb-2；回收站计数徽标不再撑高按钮；危险确认/取消走 small 档
  assert.ok((settings.match(/border-b border-line pb-2/g) ?? []).length >= 4, '分组标题行统一 pb-2');
  assert.match(settings, /inline-flex h-4 min-w-4 items-center justify-center rounded bg-surface-muted/);
  assert.ok(!/py-px tabular-nums/.test(settings), '回收站计数徽标不再用 py-px 撑高 29px');
  // 高级面板卡片统一 sg-settings-card（去 p-5 space-y-4 漂移）
  for (const rel of ['src/features/settings/AiDebugLogPanel.tsx', 'src/features/settings/PreferenceLearningPanel.tsx']) {
    const src = read(rel);
    assert.ok(!/p-5 space-y-4/.test(src), `${rel} 卡片内边距漂移已校准`);
    assert.match(src, /sg-settings-card/);
  }
});

test('143-C: P2-4 — 视图标签溢出渐隐/min-width 64/更多菜单 + popover 左边界 minLeft + 面板 80vh 内滚', () => {
  // popoverPosition 纯函数左边界约束
  assert.match(popoverPos, /export interface PopoverLeftClampInput/);
  assert.match(popoverPos, /export function clampPopoverLeft\(/);
  assert.match(popoverPos, /minLeft\?: number;/);
  assert.match(popoverPos, /left = clampPopoverLeft\(\{/);
  assert.match(popover, /minLeft\?: number;/);
  assert.match(popover, /minLeft,/);
  const posTest = read('src/components/shared/popoverPosition.test.ts');
  assert.match(posTest, /Item 143 · 左边界约束 minLeft/);
  assert.match(posTest, /assert\.equal\(pos\.left, 72/);
  // DataViewTabs：溢出横滚 + 左右渐隐 + 激活滚入 + 标签 min-width 64 + 面板 clamp + 80vh 内滚
  assert.match(tabs, /import \{ clampPopoverLeft \} from '\.\.\/shared\/popoverPosition'/);
  assert.match(tabs, /data-dataview-tabs-scroll/);
  assert.match(tabs, /overflow-x-auto/);
  assert.match(tabs, /data-dataview-tabs-fade="left"/);
  assert.match(tabs, /data-dataview-tabs-fade="right"/);
  assert.match(tabs, /minWidth: 64/);
  assert.match(tabs, /const panelStyle = \(panelWidth: number\): CSSProperties => \{[\s\S]*?clampPopoverLeft\(\{/);
  assert.match(tabs, /style=\{panelStyle\(300\)\}/);
  assert.match(tabs, /data-dataview-create-panel[\s\S]{0,220}max-h-\[80vh\][\s\S]{0,160}overflow-y-auto/);
  assert.match(tabs, /data-dataview-views-menu[\s\S]{0,200}max-h-\[80vh\][\s\S]{0,160}overflow-y-auto/);
  assert.match(tabs, /scrollIntoView|scrollLeft -=|scrollLeft \+=/);
  // DataViewToolbar：面板 clamp + 80vh 内滚
  assert.match(toolbar, /import \{ clampPopoverLeft \} from '\.\.\/shared\/popoverPosition'/);
  assert.match(toolbar, /const panelStyle = \(panelWidth: number\): CSSProperties => \{[\s\S]*?clampPopoverLeft\(\{/);
  assert.match(toolbar, /style=\{panelStyle\(300\)\}/);
  assert.match(toolbar, /data-dataview-panel=\{panel\}[\s\S]{0,260}max-h-\[80vh\][\s\S]{0,160}overflow-y-auto/);
  // DataViewFieldConfig：max-h 80vh + 列表 min-h-0 flex-1 内滚
  assert.match(fieldConfig, /data-dataview-field-config className="flex max-h-\[80vh\] w-\[300px\] flex-col"/);
  assert.match(fieldConfig, /data-dataview-field-list className="relative min-h-0 flex-1 overflow-y-auto p-1\.5"/);
  assert.ok(!/max-h-\[60vh\]/.test(fieldConfig));
});

test('143-D: P2-3 — 死样式清理（.sg-kbd / 旧涟漪光扫）+ 陈旧注释校准', () => {
  assert.ok(!/\.sg-kbd\s*\{/.test(css), '死样式 .sg-kbd 已删除（tsx 0 引用）');
  assert.ok(!/--sg-leading-kbd/.test(css), '仅 .sg-kbd 使用的 token 已删除');
  assert.ok(!/sg-wake-ripple|sg-water-ring|sg-wake-sweep|sg-ripple-exit/.test(css), '旧金色涟漪 / 水环 / 光扫死样式已删除');
  // 陈旧注释：38/13/46、Markdown 13/15 阶梯注释、空间步进注释
  assert.ok(!/表头 12\/600 高 38 左右 13/.test(css), 'Markdown 注释旧表头 38/13 已校准');
  assert.ok(!/h2 15 → h3 14 → h4 13/.test(css));
  assert.match(css, /间距：--sg-space-\*（4 \/ 8 \/ 12 \/ 16 \/ 20 \/ 24 \/ 32 \+ 半档 6）/);
  assert.match(css, /文内表格：表头 12\/600（高 34 \/ 左右 12），单元格 14\/400（行高 36）；图注\/\.meta 12\/1\.5/);
  assert.ok(!/13px 正文基准/.test(read('src/design/designTokens.ts')));
  assert.ok(!/body 13\/20/.test(read('src/components/SchemaFieldEditor.tsx')));
  // 死样式无组件引用
  const refs: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(rel);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.ts$/.test(entry.name)) continue;
      if (/className=[^\n]*sg-kbd|\bsg-wake-ripple\b|\bsg-water-ring\b|\bsg-wake-sweep\b/.test(read(rel))) refs.push(rel);
    }
  };
  walk('src');
  assert.deepEqual(refs, [], `死样式仍有组件引用：${refs.join(', ')}`);
  // 旧测试断言校准（不删不变量）
  assert.match(read('src/utils/uiItem119.test.ts'), /死样式 \.sg-kbd 已删除/);
  const item89v2 = read('src/utils/uiItem89v2.test.ts');
  assert.ok(item89v2.includes('--sg-settings-group-gap') && item89v2.includes('--sg-space-3'), 'uiItem89v2 设置节奏 token 断言已校准为 space-3');
  assert.ok(!item89v2.includes('--sg-settings-group-gap:\\s*var\\(--sg-space-2'), '旧 space-2 断言已移除');

});
test('143-E: 文档校准（design.md §22/§30/§31.4/§32）与验收产物落库', () => {
  assert.ok(!/快捷键帽（`.sg-kbd`）/.test(design), '§22.3 .sg-kbd 行已校准');
  assert.match(design, /快捷键帽（内联 `<kbd>`）/);
  assert.match(design, /overflow → 横向滚动 \+ 左右渐隐 \+「更多」下拉/);
  assert.match(design, /视图标签最小宽 \*\*64\*\*/);
  assert.match(design, /最小宽 \*\*64\*\* \/ 最大宽 160/);
  assert.match(design, /clampPopoverLeft/);
  assert.match(design, /字段配置 `max-h 80vh` \+ 列表 `min-h-0 flex-1` 内滚/);
  assert.match(design, /设置页所有按钮 ∈ \{28, 32, 34\}/);
  assert.match(design, /设置页桌面节奏/);
  assert.match(design, /设置页桌面输入/);
  assert.match(design, /整改状态（Item 143 · 阶段 6B）/);
  assert.match(design, /Item 143 阶段 6B 落库进度/);
  assert.ok(exists('scripts/verify-item143-cdp.mjs'), '缺少 verify-item143-cdp.mjs');
  assert.ok(exists('docs/design/ui-item143-acceptance.md'), '缺少 ui-item143-acceptance.md');
  assert.ok(exists('docs/design/ui-item143-shots/metrics.json'), '缺少 ui-item143-shots/metrics.json');
});
