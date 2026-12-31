import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DESIGN_TYPE_SCALE, UNIFIED_SIZE_TOKENS } from '../design/designTokens';
import { DESIGN_LINEAR_PALETTE } from './typography';
import {
  DRAG_GESTURE,
  computeAutoScrollStep,
  exceedsDragThreshold,
  isClickSuppressed,
} from '../components/dataview/useDataViewDrag';
import { DETAIL_PANEL_WIDTH, isDetailPanelNarrow, isDetailPanelTwoColumn } from './detailPanelWidth';
import { V3_DETAIL_PANEL } from '../design/v3Tokens';
import { FIELD_KINDS } from './fieldDisplay';
import { FIELD_ORDER_STORAGE_KEY } from './fieldOrder';
import { DATA_VIEW_TYPES, VIEWS_V2_META_KEY } from './viewConfig';
import { VIEWS_V1_META_KEY } from './viewConfigMigration';

/**
 * Item 133（v3.0 阶段 1 · 基础组件与 token 共享层）验收回归：
 * A. token 纠正 + 深色 CTA hover AA 校准（design.md §8.1/§15/§17/§21/§30/§32 同步）；
 * B. 纯函数层（fieldDisplay 17 kind / fieldOrder 三级合并 / viewConfig+v1 迁移）已落库；
 * C. 拖拽原语（DragHandle / DropIndicator / useDataViewDrag）唯一实现 + 手势参数；
 * D. DetailPanel 家族（Prop 去 stack / two-col 520 / FieldList 拖拽 + 持久化 + 恢复默认 + 键盘）；
 * E. 输入控件统一（settings-input / SearchInput / QuickAddShell）与静态几何；
 * F. 陈旧注释与文档数字校准。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const design = read('docs/design/design.md');
const contract = read('docs/object-ui-contract.md');
const detailPanel = read('src/components/shared/DetailPanel.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');
const calendarPanel = read('src/features/calendar/CalendarDayPanel.tsx');
const dragHandle = read('src/components/dataview/DragHandle.tsx');
const dropIndicator = read('src/components/dataview/DropIndicator.tsx');
const dragHook = read('src/components/dataview/useDataViewDrag.tsx');

const rootIdx = css.indexOf(':root {');
const rootBlock = css.slice(rootIdx, css.indexOf('.dark,', rootIdx));
const darkBlock = css.slice(css.indexOf('.dark,', rootIdx));
const pick = (block: string, name: string) =>
  new RegExp(`\\n\\s*${name}:\\s*(#[0-9a-fA-F]{6});`).exec(block)?.[1]?.toLowerCase() ?? '';

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb.map(f);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('133-A: 深色主 CTA hover AA 安全值 #4c57c4（白字 ≥4.5）+ design.md §8.1/§15/§17/§29/§31/§32 同步', () => {
  assert.equal(pick(darkBlock, '--sg-accent-hover'), '#4c57c4');
  assert.equal(pick(rootBlock, '--sg-accent-hover'), '#4c57c4');
  assert.equal(DESIGN_LINEAR_PALETTE.dark.accentHover.toUpperCase(), '#4C57C4');
  assert.equal(DESIGN_LINEAR_PALETTE.light.accentHover.toUpperCase(), '#4C57C4');
  const ratio = contrast('#ffffff', pick(darkBlock, '--sg-accent-hover'));
  assert.ok(ratio >= 4.5, `dark CTA hover 白字对比度 ${ratio.toFixed(2)} < 4.5`);
  assert.equal(pick(darkBlock, '--sg-on-primary'), '#ffffff');
  // 文档同步
  assert.match(design, /\| `--sg-accent-hover` \| `#4c57c4`/);
  assert.match(design, /深色 CTA hover 已 AA 校准（Item 133 拍板 P2-6 ②）/);
  assert.match(design, /已拍板 ②（Item 133 落库）/);
  assert.ok(!/深色 CTA hover 底 `#828fff` 配白字为 2\.87/.test(design), '§8.1 旧 known gap 描述已更新');
  assert.ok(!/深色 CTA hover 对比度取舍\*\*：Linear 官方/.test(design), '§15 known gaps 已更新');
  const designDarkBlock = design.slice(design.indexOf('[data-theme="dark"]'));
  assert.match(designDarkBlock, /--color-accent-hover:\s*#4c57c4;/);
  assert.ok(!/--color-accent-hover:\s*#828fff;/.test(design), '§17 CSS 深色 hover 已改 #4c57c4');
});

test('133-A2: 字阶装饰例外 10 / 9 统一为 11（头像首字 / Tab 数字徽标 / tag mark）+ design.md §21/§30/§32', () => {
  assert.deepEqual(UNIFIED_SIZE_TOKENS.typography.tag.desktop, [11, 14]);
  assert.equal('2xs' in UNIFIED_SIZE_TOKENS.typography, false, '2xs 装饰档移除');
  assert.match(DESIGN_TYPE_SCALE.meta, /text-meta/);
  assert.match(css, /--sg-text-2xs:\s*var\(--fs-11\);/);
  assert.match(css, /--text-tag:\s*11px;/);
  assert.match(css, /--sg-leading-2xs:\s*14px;/);
  assert.match(css, /--sg-text-tag-mark:\s*11px;/);
  assert.match(design, /Item 133 已落库（阶段 1）[\s\S]{0,420}--sg-text-2xs: var\(--fs-11\)/);
  assert.match(design, /~~`--text-2xs`~~ \| 删除（10\/14，Item 133 已从 `@theme` 移除/);
});

test('133-B: 纯函数层落库 — fieldDisplay 17 kind / fieldOrder 三级 / viewConfig v2 + 迁移', () => {
  assert.equal(FIELD_KINDS.length, 17);
  assert.equal(FIELD_ORDER_STORAGE_KEY, 'shiguang_field_order_v1');
  assert.equal(VIEWS_V2_META_KEY, 'data_views_v2');
  assert.equal(VIEWS_V1_META_KEY, 'appflowy_views_v1');
  assert.deepEqual([...DATA_VIEW_TYPES], ['table', 'board', 'gallery', 'list', 'feed', 'timeline']);
  const fd = read('src/utils/fieldDisplay.ts');
  const fdCode = fd.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.match(fdCode, /export function fieldDisplay\(/);
  assert.ok(!/localStorage|document\.|window\./.test(fdCode), 'fieldDisplay 必须是纯函数（不读 DOM / localStorage）');
  const fo = read('src/utils/fieldOrder.ts');
  assert.match(fo, /export function resolveFieldOrder\(/);
  assert.match(fo, /export function resolveFieldOrderWithSource\(/);
  assert.match(fo, /export function moveFieldKey\(/);
  assert.match(fo, /export const LOCKED_FIELD_KEYS: readonly string\[\] = \['title'\]/);
  const vc = read('src/utils/viewConfig.ts');
  assert.match(vc, /export function normalizeViewConfig\(/);
  assert.match(vc, /export interface ViewConfig/);
  const vm = read('src/utils/viewConfigMigration.ts');
  assert.match(vm, /export function migrateViewsV1ToV2\(/);
  assert.match(vm, /export async function readViewsV2\(/);
  assert.match(vm, /grid.*table|LEGACY_VIEW_TYPE_ALIASES/);
});

test('133-C: 拖拽原语唯一实现 — DragHandle GripVertical 14 / DropIndicator 2px / 手势参数 6·220·8·60·40·12', () => {
  // DragHandle
  assert.match(dragHandle, /import \{ GripVertical \} from 'lucide-react'/);
  assert.match(dragHandle, /h-\[var\(--sg-drag-handle-size\)\] w-\[var\(--sg-drag-handle-size\)\]/);
  assert.match(dragHandle, /aria-roledescription="拖拽手柄"/);
  assert.match(dragHandle, /aria-label=\{aria\}/);
  assert.match(dragHandle, /data-drag-handle="true"/);
  assert.match(dragHandle, /type="button"/);
  assert.match(dragHandle, /拖拽移动 \$\{label\}/);
  assert.match(css, /\.sg-drag-handle\s*\{[\s\S]*?width:\s*var\(--sg-drag-handle-hit\);[\s\S]*?height:\s*var\(--sg-drag-handle-hit\);[\s\S]*?cursor:\s*grab;/);
  assert.match(css, /\.sg-drag-handle:active,[\s\S]{0,80}cursor:\s*grabbing;/);
  assert.match(css, /@media \(hover: none\) \{\s*\.sg-drag-handle\s*\{\s*opacity:\s*0\.4;/);
  assert.match(css, /\[data-detail-field-row\]:hover \.sg-drag-handle,[\s\S]{0,120}opacity:\s*1;/);
  // DropIndicator
  assert.match(dropIndicator, /data-drop-indicator=\{axis\}/);
  assert.match(dropIndicator, /data-drop-target="true"/);
  assert.match(dropIndicator, /axis === 'y'[\s\S]{0,120}top:/);
  assert.match(css, /\.sg-drop-indicator\s*\{[\s\S]*?background:\s*var\(--sg-drop-indicator-color\);/);
  assert.match(css, /\.sg-drop-indicator--y\s*\{\s*height:\s*var\(--sg-drop-indicator-width\);/);
  assert.match(css, /\.sg-drop-indicator--x\s*\{\s*width:\s*var\(--sg-drop-indicator-width\);/);
  assert.match(css, /\.sg-drop-indicator--target\s*\{[\s\S]*?border:\s*var\(--sg-drop-target-border\);/);
  // useDataViewDrag
  assert.deepEqual(DRAG_GESTURE, { threshold: 6, longPressMs: 220, touchTolerance: 8, clickGuardMs: 60, autoscrollZone: 40, autoscrollMaxStep: 12 });
  assert.match(dragHook, /event\.pointerType === 'touch'/);
  assert.match(dragHook, /pending\.longPressTimer = setTimeout\(/);
  assert.match(dragHook, /\}, longPressMs\);/);
  assert.match(dragHook, /'Escape'/);
  assert.match(dragHook, /requestAnimationFrame/);
  assert.match(dragHook, /aria-live="polite"/);
  assert.match(dragHook, /role="status"/);
  assert.match(dragHook, /keyboardActive/);
  assert.match(dragHook, /ArrowUp|ArrowDown/);
  assert.match(css, /body\[data-dataview-dragging='true'\]\s*\{\s*cursor:\s*grabbing;\s*user-select:\s*none;/);
  // 纯函数行为
  assert.equal(exceedsDragThreshold(5, 0), false);
  assert.equal(exceedsDragThreshold(6, 0), true);
  assert.equal(exceedsDragThreshold(0, -6), true);
  assert.equal(computeAutoScrollStep(10, 900), -9, '上边缘 10px 处向上滚动（≤12px/帧）');
  assert.equal(computeAutoScrollStep(2, 900), -11, '40px 区间内线性加速');
  assert.equal(computeAutoScrollStep(0, 900), -12, '贴边达到最大步长 12');
  assert.equal(computeAutoScrollStep(450, 900), 0, '中部不滚动');
  assert.equal(computeAutoScrollStep(895, 900), 11, '下边缘 40px 区间内线性加速');
  assert.equal(computeAutoScrollStep(900, 900), 12, '贴下边缘正向最大步长 12');
  assert.equal(computeAutoScrollStep(850, 900), 0, '40px 区间边界不滚动');
  assert.equal(computeAutoScrollStep(870, 900), 3, '下边缘 40px 区间内线性');
  assert.equal(isClickSuppressed(1000, 1030), true);
  assert.equal(isClickSuppressed(1000, 1060), false);
  assert.equal(isClickSuppressed(null, 1000), false);
});

test('133-D: DetailPanel — Prop 去 stack / 默认单列 label 左置 / two-col 520 / FieldList（拖拽 + 持久化 + 恢复默认 + 键盘）', () => {
  // Prop：不再支持 layout / stack
  assert.ok(!/layout\?: 'row' \| 'stack'/.test(detailPanel));
  assert.ok(!/sg-detail-prop--stack/.test(detailPanel.replace(/\/\*[\s\S]*?\*\//g, '')));
  assert.match(detailPanel, /export function DetailPanelFieldList\(/);
  assert.match(detailPanel, /aria-label=\{ariaLabel\}/);
  assert.match(detailPanel, /恢复默认顺序/);
  assert.match(detailPanel, /data-detail-field-list="true"/);
  assert.match(detailPanel, /data-detail-field-row="true"/);
  assert.match(detailPanel, /<DragHandle/);
  assert.match(detailPanel, /<DropIndicator axis="y"/);
  assert.match(detailPanel, /useDataViewDrag\(/);
  assert.match(detailPanel, /writeFieldOrder\(specUrn, next\)/);
  assert.match(detailPanel, /clearFieldOrder\(specUrn\)/);
  assert.match(detailPanel, /LOCKED_FIELD_KEYS/);
  // CSS：字段行 label 左置 76 / 行 min-h 32；默认单列，≥520 两列仍 label 左置
  assert.match(css, /\.sg-detail-prop\s*\{[\s\S]*?grid-template-columns:\s*var\(--sg-detail-prop-label-w\) minmax\(0, 1fr\);[\s\S]*?min-height:\s*var\(--sg-detail-row-min-h\);/);
  assert.match(css, /\.sg-detail-prop-grid\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(css, /\[data-detail-panel-two-col='true'\] \.sg-detail-prop-grid\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /--sg-detail-prop-label-w:\s*76px;/);
  assert.match(css, /--sg-detail-row-min-h:\s*32px;/);
  assert.match(css, /--sg-detail-two-col-min:\s*520px;/);
  assert.match(css, /--sg-drawer-overlay-max:\s*1279px;/);
  assert.match(css, /\.sg-detail-field-row\s*\{[\s\S]*?display:\s*flex;[\s\S]*?min-width:\s*0;/);
  // 宽度模型
  assert.equal(DETAIL_PANEL_WIDTH.twoColumnMinWidth, 520);
  assert.equal(V3_DETAIL_PANEL.twoColMinWidth, 520);
  assert.equal(isDetailPanelTwoColumn(400), false);
  assert.equal(isDetailPanelTwoColumn(520), true);
  assert.equal(isDetailPanelNarrow(400), true);
  assert.equal(isDetailPanelNarrow(520), false);
  // 抽屉 / 日历右栏输出两列属性；日历保持同一宽度模型
  assert.match(read('src/utils/detailPanelWidth.ts'), /export function isDetailPanelTwoColumn\(/);
  assert.match(drawer, /data-detail-panel-two-col=\{panelNarrow \? undefined : 'true'\}/);
  assert.match(calendarPanel, /data-detail-panel-two-col=\{panelNarrow \? undefined : 'true'\}/);
  assert.match(drawer, /useDetailPanelWidth\(\)/);
  // ObjectWorkspace：抽屉属性分组接入 FieldSection → FieldList；无 stack 残留
  // Item 140：恢复默认入口上提到分组标题右侧，故抽屉改用 DetailPanelFieldSection 包装。
  assert.match(workspace, /<DetailPanelFieldSection/);
  assert.match(workspace, /specUrn=\{obj\.spec_urn\}/);
  assert.ok(!/layout="stack"/.test(workspace), 'ObjectWorkspace 不再传 layout=stack');
  assert.ok(!/renderField\([^)]*'stack'\)/.test(workspace), 'renderField 不再接受 stack');
  assert.match(workspace, /renderDrawerFieldRows[\s\S]{0,360}DetailPanelFieldSection/);
  assert.match(detailPanel, /export function DetailPanelFieldSection\([\s\S]{0,1400}<DetailPanelFieldList/);
  // 文档同步
  assert.match(design, /\| `< 520px`（含\*\*默认 400\*\*） \| \*\*单列\*\*，每行 = label 左置 \*\*76\*\*/);
  assert.match(contract, /两列阈值 520px/);
  assert.ok(!/窄于 460px 单列/.test(contract), 'object-ui-contract 旧 460 数字已校准');
});

test('133-E/F: 输入统一 + 陈旧注释清理 + design.md §30/§32 进度', () => {
  // 设置输入 desktop 14/34 + focus 2px ring；手机 16/24；设置按钮 28
  assert.match(css, /\.sg-settings-input\s*\{[\s\S]*?min-height:\s*var\(--control-height-lg\);/);
  assert.match(css, /\.sg-settings-input\s*\{[\s\S]*?font-size:\s*var\(--sg-text-body\);[\s\S]*?line-height:\s*var\(--sg-leading-body\);/);
  assert.match(css, /\.sg-settings-input:focus\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  assert.match(css, /\.sg-settings-btn\s*\{[\s\S]*?min-height:\s*var\(--sg-settings-btn-min-h\);/);
  assert.match(css, /--sg-settings-btn-min-h:\s*28px;/);
  assert.match(read('src/components/shared/SearchInput.tsx'), /text-body text-ink placeholder:text-ink-muted/);
  assert.match(read('src/components/shared/QuickAddShell.tsx'), /focus-within:shadow-\[var\(--sg-shadow-focus\)\]/);
  // 陈旧注释清理（P2-3）
  const tokensTs = read('src/design/designTokens.ts');
  assert.ok(!/13px 正文基准/.test(tokensTs), 'designTokens 陈旧注释已清理');
  assert.ok(!/body 13\/22|13\/22 · 1\.7/.test(tokensTs), 'designTokens 13/22 陈旧注释已清理');
  assert.ok(!/body 13\/20/.test(read('src/components/SchemaFieldEditor.tsx')), 'SchemaFieldEditor 13/20 已清理');
  assert.ok(!/表头 38 \/ 左右 13 \/ 行高 46/.test(css), 'index.css 38/13/46 陈旧注释已清理');
  assert.ok(!/13px 正文匹配/.test(css), 'index.css 13px 正文匹配注释已清理');
  // §30 / §32 进度
  assert.match(design, /v3\.0 新增 `src\/design\/v3Tokens\.ts`（\*\*Item 133 已落库\*\*）/);
  assert.ok(design.includes('同源校验（Item 133 已落库）'));
  assert.ok(design.includes('src/utils/uiV3Tokens.test.ts'));
  assert.match(design, /Item 133 阶段 1 落库进度/);
  assert.match(design, /index\.css`（Item 133 已落库：`font-size: var\(--fs-12\)`）/);
});
