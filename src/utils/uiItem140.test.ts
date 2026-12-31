import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DETAIL_PANEL_WIDTH, isDetailPanelNarrow, isDetailPanelTwoColumn } from './detailPanelWidth';
import { FIELD_ORDER_STORAGE_KEY } from './fieldOrder';

/**
 * Item 140（v3.0 阶段 4 · 右侧栏统一 + 字段拖拽 + <1280 覆盖层）验收回归：
 * A. DetailPanel 家族：Prop 恒 label 左置 / FieldSection（恢复默认入口在分组标题右侧）/ span 两列跨越；
 * B. 9 类对象抽屉：ObjectWorkspace（待办/日程/账单/联系人/自定义/笔记抽屉）+ Task / Idea / Media
 *    全部接入 DetailPanelFieldSection + DetailPanelProp（propCount > 0，无自写 label 宽 / 行高）；
 * C. <1280 覆盖层（P1-5）：主区让位仅 ≥1280 / 遮罩 xl:hidden / 覆盖层宽度 min(偏好, 40vw) 夹持；
 * D. 字段顺序共享：抽屉写 spec 级 `shiguang_field_order_v1`，DataView 三级优先级解析同一语义；
 * E. 规范与验收产物：design.md §23/§11/§31 + object-ui-contract 同步；verify 脚本与验收报告存在。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const design = read('docs/design/design.md');
const contract = read('docs/object-ui-contract.md');
const detailPanel = read('src/components/shared/DetailPanel.tsx');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const task = read('src/components/task/TaskDetailView.tsx');
const idea = read('src/components/idea/IdeaDetailView.tsx');
const media = read('src/components/media/MediaDetail.tsx');
const dataViewModel = read('src/components/dataview/dataViewModel.ts');

test('140-A: DetailPanel — FieldSection（恢复默认入口在分组标题右侧）+ span 两列跨越 + Prop 恒 label 左置', () => {
  assert.match(detailPanel, /export function DetailPanelFieldSection\(/);
  assert.match(detailPanel, /export interface DetailPanelFieldSectionProps/);
  // 恢复默认入口：DetailPanelSection actions 槽（分组标题右侧）→ 仅持久化顺序存在时显示
  assert.match(detailPanel, /const actions = persisted \? \([\s\S]{0,320}data-detail-field-reset/);
  assert.match(detailPanel, /<DetailPanelSection[\s\S]{0,260}actions=\{actions\}[\s\S]{0,260}<DetailPanelFieldList/);
  assert.match(detailPanel, /const persisted = Boolean\(specUrn && hasFieldOrder\(specUrn\)\)/);
  assert.match(detailPanel, /clearFieldOrder\(specUrn\);/);
  // FieldList 仍为唯一实现（DragHandle / DropIndicator / 持久化 / 键盘 / aria-live）
  assert.match(detailPanel, /<DragHandle/);
  assert.match(detailPanel, /<DropIndicator axis="y"/);
  assert.match(detailPanel, /useDataViewDrag\(/);
  assert.match(detailPanel, /writeFieldOrder\(specUrn, next\)/);
  assert.match(detailPanel, /LOCKED_FIELD_KEYS/);
  // 受控 order 变化（拖拽落库 / 恢复默认）清空 pendingOrder → 立即回退默认顺序
  assert.match(detailPanel, /const orderKey = order \? order\.join\('\|'\) : ''/);
  assert.match(detailPanel, /setPendingOrder\(null\)/);
  // 两列态长字段整行跨越（data-field-span="2"）
  assert.match(detailPanel, /span\?: 1 \| 2;/);
  assert.match(detailPanel, /data-field-span=\{item\.span === 2 \? '2' : undefined\}/);
  // 不再有 stack 行
  const code = detailPanel.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/sg-detail-prop--stack/.test(code), 'DetailPanel 不再输出 stack 行');
});

test('140-B: 9 类对象抽屉统一 — ObjectWorkspace / Task / Idea / Media 全走 FieldSection + Prop', () => {
  // 通用抽屉：DetailPanelFieldSection（title 属性 · divided · specUrn · span isShortDrawerField）
  assert.match(workspace, /import \{[\s\S]{0,260}DetailPanelFieldSection[\s\S]{0,160}\} from '\.\.\/components\/shared\/DetailPanel'/);
  assert.match(workspace, /renderDrawerFieldRows = \(fields: SchemaField\[\]\) => \([\s\S]{0,420}<DetailPanelFieldSection/);
  assert.match(workspace, /<DetailPanelFieldSection[\s\S]{0,220}specUrn=\{obj\.spec_urn\}/);
  assert.match(workspace, /span: isShortDrawerField\(field\) \? 1 : 2/);
  assert.ok(!/layout="stack"/.test(workspace), 'ObjectWorkspace 无 stack 行');
  // 笔记抽屉（§23.1 矩阵 #9）：整页阅读态保留 Markdown 版式；抽屉走通用字段路径
  assert.match(workspace, /const isNote = obj\.spec_urn === SPEC_URNS\.NOTE && Boolean\(model\.spec\) && !inDrawer;/);
  // 待办 hero 行（状态 / 截止 / 提醒）仍 DetailPanelProp label 左置
  assert.match(workspace, /<DetailPanelProp label="状态">/);
  assert.match(workspace, /<DetailPanelProp label="截止">/);
  assert.match(workspace, /<DetailPanelProp label="提醒">/);

  for (const [name, src] of [
    ['TaskDetailView', task],
    ['IdeaDetailView', idea],
    ['MediaDetail', media],
  ]) {
    assert.match(src, /DetailPanelFieldSection/, `${name} 接入 DetailPanelFieldSection`);
    assert.match(src, /DetailPanelProp/, `${name} 字段行走 DetailPanelProp`);
    assert.match(src, /<DetailPanelFieldSection[\s\S]{0,900}fields=\{\[/, `${name} 字段分区含字段列表`);
    assert.match(src, /specUrn=\{obj\.spec_urn\}/, `${name} 绑定 specUrn（持久化 shiguang_field_order_v1）`);
    assert.match(src, /<DetailPanelProp label="[^"]+">/, `${name} 存在 label 左置字段行`);
    // 字段行不得自写 label 宽 / 行高（必须走共享 token）
    assert.ok(!/grid-cols-\[110px_1fr\]|w-\[76px\]|min-h-\[32px\]/.test(src), `${name} 不自写字段行几何`);
  }
  // 特色分区保留
  assert.match(task, /title="执行目标"/);
  assert.match(task, /title="执行摘要"/);
  assert.match(task, /title="执行产物"/);
  assert.match(task, /title="执行日志"/);
  assert.match(idea, /title="灵感正文"/);
  assert.match(idea, /key: 'trigger_context'/);
  assert.match(idea, /key: 'next_question'/);
  assert.match(media, /title="画面描述"/);
  assert.match(media, /title="OCR \/ 转写文本"/);
  assert.match(media, /title="附件"/);
  assert.match(media, /key: 'media_kind'/);
  assert.match(media, /key: 'reviewed_at'/);
});

test('140-C: <1280 抽屉覆盖层（P1-5）— 让位仅 ≥1280 / 遮罩 xl:hidden / 40vw 夹持', () => {
  assert.equal(DETAIL_PANEL_WIDTH.twoColumnMinWidth, 520);
  assert.equal(isDetailPanelTwoColumn(400), false);
  assert.equal(isDetailPanelTwoColumn(520), true);
  assert.equal(isDetailPanelNarrow(400), true);
  assert.match(css, /--sg-drawer-overlay-max:\s*1279px;/);
  assert.match(css, /--sg-detail-two-col-min:\s*520px;/);
  // 主区让位仅 ≥1280（1040 不再 padding-right）
  assert.match(
    css,
    /@media \(min-width: 1280px\) \{[\s\S]{0,420}\.sg-app-shell\[data-detail-drawer-open='true'\] \.sg-app-main\s*\{\s*padding-right:\s*var\(--sg-detail-drawer-w\);/
  );
  assert.ok(
    !/@media \(min-width: 1024px\) \{[^}]{0,200}\.sg-app-shell\[data-detail-drawer-open='true'\]/.test(css),
    '1024 断点不再触发主区让位（改为覆盖层）'
  );
  // ≤1279 覆盖层抽屉宽度 min(偏好宽, 40vw) 夹持
  assert.match(
    css,
    /@media \(min-width: 768px\) and \(max-width: 1279px\) \{[\s\S]{0,260}\.sg-detail-drawer-panel\s*\{\s*max-width:\s*min\(var\(--sg-detail-drawer-w\), 40vw\);/
  );
  // 遮罩：≤1279 可见（xl:hidden 在 ≥1280 隐藏）
  assert.match(drawer, /bg-black\/\[0\.14\][\s\S]{0,40}xl:hidden/);
  assert.ok(!/bg-black\/\[0\.14\][\s\S]{0,40}lg:hidden/.test(drawer), '旧 lg:hidden 已改 xl:hidden');
  // 覆盖层仍是既有抽屉壳（fixed 全视口 + 右侧面板 + 点遮罩 / Esc 关闭）
  assert.match(drawer, /pointer-events-none fixed inset-0/);
  assert.match(drawer, /onClick=\{onClose\}/);
  assert.match(drawer, /'Escape'/);
});

test('140-D: 两列实现 + 字段顺序共享（抽屉 spec 级写 → DataView 三级优先级读）', () => {
  // 两列字段列表（≥520）：2 列 grid + 长字段整行跨越；默认窄面板仍单列 flex
  assert.match(
    css,
    /\[data-detail-panel-two-col='true'\] \.sg-detail-field-list\s*\{[\s\S]{0,220}display:\s*grid;[\s\S]{0,160}grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/
  );
  assert.match(
    css,
    /\[data-detail-panel-two-col='true'\] \.sg-detail-field-row\[data-field-span='2'\]\s*\{\s*grid-column:\s*1 \/ -1;/
  );
  // 恢复默认按钮样式（12/17/500 ghost）
  assert.match(css, /\.sg-detail-field-reset\s*\{[\s\S]{0,260}font-size:\s*var\(--sg-detail-meta-size\);[\s\S]{0,160}font-weight:\s*var\(--sg-weight-medium\);[\s\S]{0,120}color:\s*var\(--sg-ink-muted\);?/);
  // 字段顺序键唯一（抽屉拖拽写 = DataView 读）
  assert.equal(FIELD_ORDER_STORAGE_KEY, 'shiguang_field_order_v1');
  assert.match(dataViewModel, /resolveFieldOrderWithSource\(/);
  assert.match(dataViewModel, /view\.fields\.order|viewOrder/);
  assert.match(detailPanel, /writeFieldOrder\(specUrn, next\)/);
});

test('140-E: 规范 / 契约 / 验收产物同步（design.md §23 · §11 · §31 + object-ui-contract + verify 脚本）', () => {
  assert.match(design, /Item 140 落库\*\*：主区 `padding-right: var\(--sg-detail-drawer-w\)` 仅 `@media \(min-width: 1280px\)` 生效/);
  assert.match(design, /Item 140 落库\*\*：`ObjectDetailDrawer` 的 `sg-detail-drawer-backdrop` 由 `lg:hidden` 改 `xl:hidden`/);
  assert.match(design, /两列实现（Item 140 落库）/);
  assert.match(design, /DetailPanelFieldSection` 的 `DetailPanelSection actions` 槽/);
  assert.match(design, /### 23\.6\.1 Item 140 落地记录/);
  assert.match(design, /\| Tablet \| 1024px \| 卡片网格 3 列 → 2 列；抽屉开启为\*\*覆盖层\*\*/);
  assert.match(design, /整改状态（Item 140）\*\*：P0-2（右侧栏统一/);
  assert.match(contract, /Item 140（design\.md §23\.2）\*\*：主区让位仅 `@media \(min-width: 1280px\)` 生效/);
  // CDP 实测脚本（独立端口 + 隔离 SHIGUANG_DATA_DIR）+ 验收报告
  const script = read('scripts/verify-item140-cdp.mjs');
  assert.match(script, /SHIGUANG_DATA_DIR/);
  assert.match(script, /seed-item140\.mjs/);
  assert.match(script, /dataDir = fs\.mkdtempSync/);
  assert.ok(!/127\.0\.0\.1:3000/.test(script), '脚本不触碰 3000 预览实例');
  const seed = read('scripts/seed-item140.mjs');
  assert.match(seed, /i140_note_drawer/);
  assert.ok(fs.existsSync(path.join(root, 'docs/design/ui-item140-acceptance.md')), '验收报告存在');
  assert.ok(fs.existsSync(path.join(root, 'docs/design/ui-item140-shots/metrics.json')), '实测 metrics.json 存在');
});
