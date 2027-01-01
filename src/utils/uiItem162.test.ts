import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 162 回归锁定（shiguang v3.0 阶段 7 · 移动端收口）。
 *
 * 口径：docs/design/design.md §28（移动端全章）+ §31 R31 矩阵 P0-3 / P1-3 / P1-6 / P2-7（手机部分）。
 *  - P0-3：手机设置页开关 label 不再 row-reverse + width:100%；每日结算标题单行；读序「动效 开 [开关]」；
 *  - P1-3：设置按钮 40 / 主操作 44；设置输入 ≥44 且 16/24；视图标签热区 40；手机字阶不降档；
 *  - P1-6：FAB 右下 right 16 / bottom = tabbar + 16；Sheet/浮层打开（html[data-overlay-open]）隐藏并恢复；
 *    非 capture 滚动区底部 padding = FAB 56 + 16 = 72；
 *  - P2-7（手机）：推荐 chips 单行横滑 + 右缘 24px 渐隐（data-chips-fade-right 驱动 mask-image）；
 *    详情 Sheet 长文本空值淡 placeholder「—」（高度 108 不变）；详情 Sheet 最高 92dvh；
 *  - 桌面不回归：以上规则全部位于 `@media (max-width: 767px)` 内，桌面设置页按钮 28 / 输入 14/34 不动。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const app = read('src/App.tsx');
const sheetSrc = read('src/components/shared/MobileSheet.tsx');
const tabBarSrc = read('src/components/MobileTabBar.tsx');
const composerSrc = read('src/features/CaptureComposer.tsx');
const feedbackSrc = read('src/features/settings/FeedbackPanel.tsx');
const dailySrc = read('src/features/settings/DailySweepPanel.tsx');
const editorSrc = read('src/components/SchemaFieldEditor.tsx');
const design = read('docs/design/design.md');

/** 取最后一个 `@media (max-width: 767px)` 之后（文件尾 Item 162 块）的文本。 */
const tailIdx = css.lastIndexOf('Item 162 阶段 7 · 移动端收口');
const tailBlock = tailIdx > 0 ? css.slice(tailIdx) : '';

test('162-1（P0-3 · §28.3）：手机设置开关 label 规则删除 row-reverse + width:100%，整行开关 anatomy 44 行', () => {
  const start = css.indexOf('Item 162（design.md §28.3 · 修 R31 P0-3）');
  assert.ok(start > 0, '缺少 §28.3 Item 162 开关 label 规则注释');
  const block = css.slice(start, start + 1400);
  assert.ok(!/flex-direction:\s*row-reverse/.test(block), '已删除 row-reverse（错序根因）');
  const labelRule = block.slice(block.indexOf("[data-settings-root] label:has(> input[type='checkbox'])"));
  const labelBody = labelRule.slice(labelRule.indexOf('{'), labelRule.indexOf('}') + 1);
  assert.ok(!/width:\s*100%/.test(labelBody), '开关 label 不再 width:100%（压扁标题根因）');
  assert.match(block, /\[data-settings-root\] label:has\(> input\[type='checkbox'\]\)\s*\{[\s\S]*?display:\s*inline-flex;[\s\S]*?flex-direction:\s*row;[\s\S]*?gap:\s*var\(--sg-space-2\);[\s\S]*?width:\s*auto;[\s\S]*?margin-left:\s*auto;[\s\S]*?min-height:\s*44px;/);
  assert.match(block, /label\.sg-settings-switch-row:has\(> input\[type='checkbox'\]\)\s*\{[\s\S]*?display:\s*flex;[\s\S]*?width:\s*100%;[\s\S]*?gap:\s*var\(--sg-space-3\);[\s\S]*?min-height:\s*44px;/);
  // iOS 开关 44×26 保留（§22.11 / §28.3）
  assert.match(css, /\[data-settings-root\] input\[type='checkbox'\]\s*\{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*26px;/);
  // DailySweep：标题单行（min-w-0 shrink-0 + truncate），label shrink-0 且「状态字 → 开关」
  assert.match(dailySrc, /<h3 className="min-w-0 shrink-0 truncate text-title font-semibold text-ink">每日结算<\/h3>/);
  const dailyLabel = dailySrc.slice(dailySrc.indexOf('<label'), dailySrc.indexOf('</label>'));
  assert.ok(dailySrc.indexOf("data-daily-sweep-state") < dailySrc.indexOf('data-daily-sweep-toggle'), '每日结算读序：状态字 → 开关');
  assert.match(dailyLabel, /shrink-0/);
  // Feedback：文案 → 状态 → 开关（14/500 · 12/400 · switch）
  const motion = feedbackSrc.slice(feedbackSrc.indexOf('data-feedback-motion-toggle'), feedbackSrc.indexOf('data-feedback-sound-toggle'));
  const orderMotion = [
    motion.indexOf('>动效<'),
    motion.indexOf("prefs.motion ? '开' : '关'"),
    motion.indexOf('type="checkbox"'),
  ];
  assert.ok(orderMotion.every((i) => i >= 0) && orderMotion[0] < orderMotion[1] && orderMotion[1] < orderMotion[2], '动效读序：动效 → 开/关 → [开关]');
  assert.match(motion, /text-body font-medium/, '开关行标题 14/500（§28.3 anatomy）');
  assert.match(motion, /text-meta font-normal text-ink-muted/, '状态字 12/400 ink-muted');
  assert.match(feedbackSrc, /sg-settings-switch-row/);
});

test('162-2（P1-3 · §28.2/§28.3）：设置按钮 40 / 主操作 44 · 设置输入 ≥44（16/24）· 分组标题 16 不降档', () => {
  assert.match(css, /\[data-settings-root\] section\[data-settings-group\] button\s*\{\s*min-height:\s*var\(--sg-settings-btn-min-h-mobile\);/);
  assert.match(css, /\[data-settings-root\] section\[data-settings-group\] button\.bg-accent-solid\s*\{\s*min-height:\s*44px;/);
  assert.ok(!/\[data-settings-root\] section\[data-settings-group\] button\s*\{\s*min-height:\s*38px/.test(css), '38px 设置按钮已清除（修 P1-3）');
  assert.equal(/--sg-settings-btn-min-h-mobile:\s*40px/.test(css), true, '手机设置按钮 token = 40');
  assert.match(css, /\[data-settings-root\] \.sg-settings-field,[\s\S]{0,220}min-height:\s*44px;/, '设置页输入 / 下拉 / 字段行 44');
  assert.match(css, /\.sg-settings-input\s*\{\s*font-size:\s*var\(--sg-text-strong\);\s*line-height:\s*var\(--sg-leading-strong\);\s*min-height:\s*44px;/, '设置输入手机 16/24 + 44');
  // 分组标题手机不降档（无 12px 覆盖）
  assert.ok(!/\[data-settings-root\] section\[data-settings-group\] > div > h3\s*\{[^}]*font-size:/.test(css), '分组标题不再断点覆盖字号');
  assert.match(css, /\[data-settings-root\] section\[data-settings-group\] > div > h3\s*\{[\s\S]{0,260}font-weight:\s*var\(--sg-weight-semibold\)/);
});

test('162-3（P1-3 · §28.2；Item 164 校准 §22.5）：手机热区 —— 视图标签 40 / chips 视觉 24 + 40 热区 / Tab Bar 命中 ≥44 / 设 40', () => {
  assert.ok(tailIdx > 0, 'index.css 末尾存在 Item 162 移动端收口块');
  assert.match(tailBlock, /\[data-dataview-tab\]\s*\{\s*min-height:\s*40px !important;/, '视图标签热区 40（覆写 inline minHeight 32）');
  assert.match(tailBlock, /@media \(max-width: 767px\)/, '全部在 <768px 断点内');
  assert.match(css, /\.sg-composer-suggestions button\s*\{[\s\S]{0,180}min-height:\s*24px !important;[\s\S]{0,160}height:\s*24px;/, 'Item 164：手机 chips 视觉高 24（§22.5 --chip-height）');
  assert.match(css, /\.sg-composer-suggestions button::before\s*\{\s*content:\s*'';\s*position:\s*absolute;\s*inset:\s*-10px -1px;/, 'chip 视觉 24 + 伪元素外扩 10 → 44 热区（≥40 下限）');
  assert.match(tabBarSrc, /min-h-10 min-w-11/);
  assert.match(css, /\[data-mobile-tabbar\] button\s*\{\s*min-height:\s*40px;/);
});

test('162-4（P1-6 · §28.4）：FAB 右下 right 16 / bottom = tabbar + 16；overlay-open 隐藏 + 关闭恢复；滚动区底部 72', () => {
  const start = css.indexOf('.sg-mobile-composer-fab {');
  const block = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(block, /right:\s*16px;/);
  assert.match(block, /left:\s*auto;/);
  assert.match(block, /bottom:\s*calc\(var\(--sg-mobile-tabbar-h,\s*2\.5625rem\)\s*\+\s*16px\)/);
  assert.match(block, /width:\s*var\(--sg-mobile-fab-size\);/);
  assert.match(css, /html\[data-overlay-open='true'\] \.sg-mobile-composer-fab\s*\{\s*display:\s*none !important;/);
  assert.match(css, /html\[data-keyboard-open='true'\] \.sg-mobile-composer-fab\s*\{\s*display:\s*none !important;/);
  // MobileSheet open → 写 data-overlay-open；关闭/卸载即删（计数器保留多 Sheet 场景）
  assert.match(sheetSrc, /openSheetCount \+= 1;/);
  assert.match(sheetSrc, /document\.documentElement\.dataset\.overlayOpen = 'true';/);
  assert.match(sheetSrc, /delete document\.documentElement\.dataset\.overlayOpen;/);
  assert.match(sheetSrc, /return retainOverlayOpen\(\);/, 'effect 挂载/卸载成对');
  // 非 capture 滚动区底部 padding = FAB 56 + 16 = 72
  assert.match(app, /\$\{view === 'capture' \? 'max-md:pb-0' : 'max-md:pb-\[4\.5rem\]'\}/);
  // Tab Bar 文案 12/400 + 选中 ink（强调色不用于 Tab；图标实心态）
  assert.ok(!/text-accent font-semibold/.test(tabBarSrc), 'Tab 选中不再 accent + 600');
  assert.match(tabBarSrc, /active \? 'text-ink' : 'text-ink-muted hover:text-ink'/);
  assert.ok(!/text-label font-medium/.test(tabBarSrc), 'Tab 文案 12/400（不再 font-medium 500）');
  assert.match(css, /\[data-mobile-tabbar\] button\[aria-selected='true'\] \.sg-tab-icon\s*\{\s*fill:\s*currentColor;/);
});

test('162-5（P2-7 手机 · §22.5/§23.7）：chips 右缘渐隐 + 详情长文本淡 placeholder（高 108）', () => {
  // chips：data 属性驱动 + 24px mask-image 渐隐（手机断点内）
  assert.match(composerSrc, /data-chips-fade-right=\{chipsFade\.right \? 'true' : undefined\}/);
  assert.match(composerSrc, /data-chips-fade-left=\{chipsFade\.left \? 'true' : undefined\}/);
  assert.match(composerSrc, /el\.addEventListener\('scroll', syncChipsFade, \{ passive: true \}\)/);
  assert.match(composerSrc, /scrollWidth - el\.clientWidth/);
  assert.match(tailBlock, /\.sg-composer-suggestions\[data-chips-fade-right='true'\]\s*\{[\s\S]*?mask-image:\s*linear-gradient\(to right, #000 calc\(100% - 24px\), transparent 100%\);/);
  assert.match(tailBlock, /\.sg-composer-suggestions\[data-chips-fade-left='true'\]/, '左缘渐隐（横滑回中段时）');
  // 详情长文本空值 placeholder「—」+ 淡色（ink-muted）；高度 token 108 不变
  assert.match(editorSrc, /placeholder="—"/);
  assert.match(css, /--sg-detail-textarea-h:\s*calc\(var\(--sg-detail-value-leading\) \* 4 \+ var\(--sg-space-3\)\);/);
  assert.match(css, /\[data-object-detail-drawer\] \.sg-detail-prop textarea,\s*\[data-object-detail-sheet\] \.sg-detail-prop textarea\s*\{[\s\S]*?height:\s*var\(--sg-detail-textarea-h\);[\s\S]*?min-height:\s*var\(--sg-detail-textarea-h\);[\s\S]*?max-height:\s*var\(--sg-detail-textarea-h\);/);
  assert.match(tailBlock, /\[data-object-detail-drawer\] \.sg-detail-prop textarea::placeholder,\s*\[data-object-detail-sheet\] \.sg-detail-prop textarea::placeholder\s*\{\s*color:\s*var\(--sg-ink-muted\);/);
});

test('162-6（§28.4/§28.6）：详情 Sheet 最高 92dvh 内滚 · 顶栏 44 · 关闭/三操作命中 40 · label 68 / 行 40 / 输入 16', () => {
  assert.match(css, /\.sg-mobile-sheet\.sg-detail-sheet\s*\{\s*height:\s*min\(92dvh, 100%\);\s*max-height:\s*min\(92dvh, 100%\);/, '详情 Sheet 92dvh（原 88）');
  assert.match(css, /\[data-object-detail-sheet\] \[data-detail-scaffold-header\]\s*\{\s*min-height:\s*44px;/);
  // 关闭 / 三操作：视觉 36 + ::after inset -2 → 命中 40；图标按钮 40 宽
  assert.match(css, /\[data-detail-actions\] button,\s*[\s\S]{0,260}height:\s*36px;[\s\S]{0,80}min-height:\s*36px;/);
  assert.match(css, /\[data-detail-actions\] button::after,[\s\S]{0,260}\{\s*content:\s*'';\s*position:\s*absolute;\s*inset:\s*-2px;\s*\}/);
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.sg-detail-btn\s*\{\s*min-height:\s*var\(--sg-touch-min\);[\s\S]{0,200}\.sg-detail-menu-btn,\s*\.sg-detail-icon-btn\s*\{\s*width:\s*var\(--sg-touch-min\);/);
  // 手机详情 label 68 / 行 40 / 输入 16/24
  assert.match(css, /@media \(max-width: 767px\) \{\s*:root\s*\{\s*--sg-detail-panel-pad:\s*var\(--sg-space-3\);[\s\S]{0,160}--sg-detail-prop-label-w:\s*68px;[\s\S]{0,60}--sg-detail-row-min-h:\s*40px;/);
  assert.match(css, /\[data-object-detail-sheet\] \.sg-detail-prop select,\s*\[data-object-detail-sheet\] \.sg-detail-prop textarea\s*\{\s*font-size:\s*var\(--sg-text-strong\);\s*line-height:\s*var\(--sg-leading-strong\);/);
});

test('162-7（规范）：design.md §28 登记 Item 162 落点与例外，§31.4 关闭 P0-3/P1-3/P1-6/P2-7（手机）', () => {
  assert.match(design, /### 28\.8 实现落点与验收（Item 162 · 阶段 7 收口）/);
  assert.match(design, /Sheet 最高 92dvh/);
  assert.match(design, /日历格内类型图标行/);
  assert.match(design, /data-chips-fade-left\/right/);
  assert.match(design, /滚动区底部 padding = FAB 高 \+ 16 = \*\*72\*\*/);
  assert.match(design, /整改状态（Item 162 · 阶段 7 移动端收口）/);
  assert.match(design, /scripts\/verify-item162-cdp\.mjs/);
  // 验收脚本与证据文件存在
  assert.ok(fs.existsSync(path.join(root, 'scripts/verify-item162-cdp.mjs')), 'verify-item162-cdp.mjs 存在');
});
