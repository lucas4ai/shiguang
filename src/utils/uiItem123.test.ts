import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  OBJECT_SPACING,
  TABLE_TEXT,
  UNIFIED_SIZE_TOKENS,
} from '../design/designTokens';
import {
  DESIGN_FONT_SIZES,
  DESIGN_LINEAR_PALETTE,
  DESIGN_HAIRLINES,
  DESIGN_MARKDOWN_SCALE,
  DESIGN_SURFACE_LADDER,
  DESIGN_TABLE_METRICS,
} from './typography';
import {
  TABLE_ALIGN_RULES,
  columnAlignOf,
  columnCellToneOf,
  isActionColumn,
  type ObjectTableColumn,
} from '../components/shared/objectTableModel';

/**
 * Item 123 回归锁定（design.md v2.1）：
 * A. 规范落库：design.md v2.1（§4 表格 §4.3 对齐矩阵 / §4.4 字体统一、§8 Linear 调色板、§10.8 右侧栏、§20 差异表）；
 * B. Linear 配色：深色原值 + 浅色 inverse 派生 + AA 校准（正文 ≥4.5:1 / 实心 CTA 白字 ≥4.5:1）、旧棕金零残留；
 * C. 表格紧凑：表头 34 / 左右 12 / 行高 36 / 单元格上下 6；表格内数字 14/400 tabular-nums；徽标 12/500；标签 11/500；
 * D. 对齐规则矩阵：文本左 / 枚举左 / 数值·日期右（tabular-nums）/ 操作列居中，表头与单元格共用 columnAlignOf；
 * E. 字号严格 6 档：11 / 12 / 14 / 16 / 18 / 20（Item 133 并入 11，删除 10/9）；正文基准 14px，CSS 零 13px/15px 游离字号；
 * F. 右侧栏统一：label 76/68、行高 32/40、label 12/17、value 14/24、整行 hover、chip 行 / 按钮组 token、8 类对象 + 日历右栏共用 DetailPanel。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const design = read('docs/design/design.md');
const model = read('src/components/shared/objectTableModel.ts');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const detailPanel = read('src/components/shared/DetailPanel.tsx');

const rootIdx = css.indexOf(':root {');
const rootBlock = css.slice(rootIdx, css.indexOf('.dark,', rootIdx));
const darkBlock = css.slice(css.indexOf('.dark,', rootIdx));
const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('/* docs/design/design.md v2'));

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
const pick = (block: string, name: string) =>
  new RegExp(`\\n\\s*${name}:\\s*(#[0-9a-fA-F]{6});`).exec(block)?.[1]?.toLowerCase() ?? '';
const col = (label: string, key?: string): ObjectTableColumn => ({
  key,
  label,
  render: () => null,
});

test('123-A: 规范落库 — design.md v2.1（§4 表格 / §8 Linear 调色板 / §10.8 右侧栏 / §20 差异表）+ AGENTS.md 指向', () => {
  assert.match(design, /版本\*\*：v2\.1/);
  for (const needle of [
    '## 4. 表格规范（紧凑档 + 对齐矩阵 + 字体统一）',
    '### 4.3 对齐规则矩阵（参考 Linear，全对象页统一）',
    '### 4.4 表格字体统一约定（单一来源）',
    '### 4.5 手机卡片降级',
    '## 8. 颜色与主题 Token（v2.1 · Linear 调色板）',
    '### 8.2 新旧配色对照表（旧 shiguang → Linear，Item 123）',
    '### 10.8 右侧栏统一约定（v2.1 · 覆盖 8 类对象侧栏 + 日历右栏）',
    '## 20. 与 v2.0 的差异表（Item 123，规范先行 commit）',
  ]) {
    assert.ok(design.includes(needle), `design.md 缺少章节/条目：${needle}`);
  }
  // 表格度量与对齐规则写入规范
  assert.match(design, /\*\*`34px`\*\*（原 38 → 36 → 34/);
  assert.match(design, /\*\*`36px`\*\*（紧凑档 ≤38；原 46 → 40 → 36/);
  assert.match(design, /单元格 `14px\/400`，行高 `36px`/);
  assert.match(design, /日期 \/ 时间 \/ 金额 \/ 计数 \/ 字数 \/ 进度 \/ 子任务 \/ 重复规则 \| \*\*14px\*\*/);
  assert.match(design, /操作列（若有） \| `key=actions`/);
  // 正文 14 基准 + 6 档
  assert.match(design, /全局正文 \*\*14px\*\*/);
  assert.match(design, /收敛为 6 个内容档/);
  assert.match(design, /已删除：`--fs-13`（正文并入 14）、`--fs-15`（品牌名并入 16）/);
  // 右侧栏 76/68 · 32/40
  assert.match(design, /label 列 \*\*76px\*\*[\s\S]{0,200}行最小高 \*\*32px\*\*/);
  assert.match(design, /label 列 \*\*68px\*\*；行最小高 \*\*40px\*\*/);
  const agents = read('AGENTS.md');
  assert.match(agents, /v2\.1（Item 123/, 'AGENTS.md 必读表应指向 design.md v2.1');
});

test('123-B: Linear 配色 — 深色原值 + 浅色 inverse 派生 + AA 校准；旧棕金 accent 零残留', () => {
  // 深色 = DESIGN-linear.app.md 原值
  assert.equal(pick(darkBlock, '--sg-canvas'), '#010102');
  assert.equal(pick(darkBlock, '--sg-surface'), '#0f1011');
  assert.equal(pick(darkBlock, '--sg-surface-raised'), '#141516');
  assert.equal(pick(darkBlock, '--sg-surface-muted'), '#18191a');
  assert.equal(pick(darkBlock, '--sg-surface-4'), '#191a1b');
  assert.equal(pick(darkBlock, '--sg-line'), '#23252a');
  assert.equal(pick(darkBlock, '--sg-line-strong'), '#34343a');
  assert.equal(pick(darkBlock, '--sg-line-tertiary'), '#3e3e44');
  assert.equal(pick(darkBlock, '--sg-ink'), '#f7f8f8');
  assert.equal(pick(darkBlock, '--sg-ink-secondary'), '#d0d6e0');
  assert.equal(pick(darkBlock, '--sg-ink-muted'), '#8a8f98');
  assert.equal(pick(darkBlock, '--sg-ink-tertiary'), '#62666d');
  assert.equal(pick(darkBlock, '--sg-accent-solid'), '#5e6ad2');
  // Item 133（design.md v3.0 §8.1 P2-6 拍板）：深色主 CTA hover 改 AA 安全值 #4c57c4（白字 ≥4.5）。
  assert.equal(pick(darkBlock, '--sg-accent-hover'), '#4c57c4');
  assert.ok(contrast(pick(darkBlock, '--sg-accent-hover'), '#ffffff') >= 4.5, 'dark CTA hover 白字须 ≥4.5');
  assert.equal(pick(darkBlock, '--sg-accent-pressed'), '#5e69d1');
  assert.equal(pick(darkBlock, '--sg-on-primary'), '#ffffff');
  assert.equal(pick(darkBlock, '--sg-status-success'), '#27a644');
  // 浅色 = Linear inverse 体系派生（AA 校准）
  assert.equal(pick(rootBlock, '--sg-canvas'), '#ffffff');
  assert.equal(pick(rootBlock, '--sg-surface'), '#f5f6f6');
  assert.equal(pick(rootBlock, '--sg-surface-raised'), '#f6f7f7');
  assert.equal(pick(rootBlock, '--sg-surface-muted'), '#f0f1f1');
  assert.equal(pick(rootBlock, '--sg-surface-4'), '#e9eaeb');
  assert.equal(pick(rootBlock, '--sg-line'), '#e6e6e8');
  assert.equal(pick(rootBlock, '--sg-line-strong'), '#d5d6d9');
  assert.equal(pick(rootBlock, '--sg-ink'), '#0e0e10');
  assert.equal(pick(rootBlock, '--sg-ink-secondary'), '#4b4e57');
  assert.equal(pick(rootBlock, '--sg-ink-muted'), '#63666f');
  assert.equal(pick(rootBlock, '--sg-ink-subtle'), '#6b6f7a');
  assert.equal(pick(rootBlock, '--sg-ink-tertiary'), '#9a9da6');
  assert.equal(pick(rootBlock, '--sg-accent'), '#3f4ab8');
  assert.equal(pick(rootBlock, '--sg-accent-solid'), '#5e6ad2');
  assert.equal(pick(rootBlock, '--sg-on-primary'), '#ffffff');
  // AA：正文 / 次级 / 元信息 / 语义色对 canvas 与 surface-1 ≥ 4.5
  for (const name of ['--sg-ink', '--sg-ink-secondary', '--sg-ink-muted', '--sg-ink-subtle']) {
    const light = pick(rootBlock, name);
    assert.ok(contrast(light, '#ffffff') >= 4.5, `light ${name} ${light} 对 canvas 未过 AA`);
    assert.ok(contrast(light, '#f5f6f6') >= 4.5, `light ${name} ${light} 对 surface-1 未过 AA`);
    const dark = pick(darkBlock, name);
    assert.ok(contrast(dark, '#010102') >= 4.5, `dark ${name} ${dark} 对 canvas 未过 AA`);
    assert.ok(contrast(dark, '#0f1011') >= 4.5, `dark ${name} ${dark} 对 surface-1 未过 AA`);
  }
  for (const name of ['--sg-status-success', '--sg-status-warning', '--sg-status-danger', '--sg-status-info']) {
    assert.ok(contrast(pick(rootBlock, name), '#f5f6f6') >= 4.5, `light ${name} 未过 AA`);
    assert.ok(contrast(pick(darkBlock, name), '#0f1011') >= 4.5, `dark ${name} 未过 AA`);
  }
  assert.ok(contrast(pick(rootBlock, '--sg-on-primary'), pick(rootBlock, '--sg-accent-solid')) >= 4.5, 'light 实心 CTA 白字');
  assert.ok(contrast(pick(darkBlock, '--sg-on-primary'), pick(darkBlock, '--sg-accent-solid')) >= 4.5, 'dark 实心 CTA 白字');
  // 旧棕金 accent + 中性暖灰退出
  assert.ok(!/#96681f|#e7b45d|#b9812f|#f7f7f5|#f1f1ef|#ecece8/i.test(css), '旧棕金 accent / 暖灰画布应已退出 index.css');
  assert.ok(!/dark:text-slate-950/.test(read('src/App.tsx')), '深色 CTA 不再用暗字覆盖（on-primary 白字）');
  // Item 143（R31 P1-1）：全仓扫描（src/** 测试文件除外）`dark:text-slate-950` 为 0。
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
      const text = read(rel);
      if (/dark:text-slate-950/.test(text)) offenders.push(rel);
    }
  };
  walk('src');
  assert.deepEqual(offenders, [], `全仓 dark:text-slate-950 残留（测试文件除外）：${offenders.join(', ')}`);
  // TS 镜像同源
  assert.deepEqual(DESIGN_SURFACE_LADDER.dark, {
    canvas: '#010102',
    surface1: '#0F1011',
    surface2: '#141516',
    surface3: '#18191A',
    surface4: '#191A1B',
  });
  assert.deepEqual(DESIGN_SURFACE_LADDER.light, {
    canvas: '#FFFFFF',
    surface1: '#F5F6F6',
    surface2: '#F6F7F7',
    surface3: '#F0F1F1',
    surface4: '#E9EAEB',
  });
  assert.deepEqual(DESIGN_HAIRLINES.dark, { hairline: '#23252A', strong: '#34343A', tertiary: '#3E3E44' });
  assert.deepEqual(DESIGN_HAIRLINES.light, { hairline: '#E6E6E8', strong: '#D5D6D9', tertiary: '#C4C6CC' });
  assert.equal(DESIGN_LINEAR_PALETTE.dark.accentSolid, '#5E6AD2');
  assert.equal(DESIGN_LINEAR_PALETTE.dark.accent, '#6B77E0');
  assert.equal(DESIGN_LINEAR_PALETTE.light.accent, '#3F4AB8');
  assert.equal(DESIGN_LINEAR_PALETTE.light.accentSolid, '#5E6AD2');
  assert.equal(DESIGN_LINEAR_PALETTE.dark.success, '#27A644');
});

test('123-C: 表格紧凑 + 字体统一 — 表头 34 / 行高 36 / 左右 12 / 上下 6；数字 14/400 tabular-nums；徽标 12/500；标签 11/500', () => {
  assert.deepEqual(DESIGN_TABLE_METRICS, { headerHeight: 34, headerPx: 12, rowHeight: 36, cellPy: 6 });
  assert.match(css, /--table-header-height:\s*34px;/);
  assert.match(css, /--table-header-px:\s*12px;/);
  assert.match(css, /--table-row-height:\s*36px;/);
  assert.match(css, /\.sg-table-cell\s*\{\s*padding:\s*6px var\(--table-header-px\);/);
  assert.equal(OBJECT_SPACING.tableCellX, 'px-[var(--table-header-px)]');
  assert.equal(OBJECT_SPACING.tableCellY, 'py-[6px]');
  assert.equal(OBJECT_SPACING.tableHeadY, 'h-[var(--table-header-height)]');
  // 表头 12/600 · ink-muted
  assert.match(TABLE_TEXT.header, /^text-label font-semibold tracking-normal text-ink-muted$/);
  assert.match(css, /\[data-object-table\] thead th\s*\{\s*color:\s*var\(--sg-ink-muted\);/);
  // 单元格三档：主信息 14/500 · 普通 14/400 · 数字 14/400 tabular-nums
  assert.equal(TABLE_TEXT.primary, 'text-body font-medium text-ink');
  assert.equal(TABLE_TEXT.body, 'text-body text-ink-secondary');
  assert.equal(TABLE_TEXT.meta, 'text-body tabular-nums text-ink-secondary');
  assert.equal(TABLE_TEXT.tag, 'text-meta font-medium');
  assert.equal(TABLE_TEXT.action, 'text-label font-medium');
  assert.equal(TABLE_TEXT.empty, 'text-body text-ink-muted');
  // 列语义派生：主列 primary；日期/数值/计数/重复规则 meta；其余 body
  assert.equal(columnCellToneOf(col('标题', 'title')), 'primary');
  assert.equal(columnCellToneOf(col('金额', 'amount')), 'meta');
  assert.equal(columnCellToneOf(col('截止', 'due_at')), 'meta');
  assert.equal(columnCellToneOf(col('子任务', 'subtasks')), 'meta');
  assert.equal(columnCellToneOf(col('循环', 'recurrence')), 'meta');
  assert.equal(columnCellToneOf(col('状态', 'status')), 'body');
  // 8 个对象页表格数字列不再用 12px（text-label）
  for (const rel of [
    'src/features/TodoView.tsx',
    'src/features/NotesView.tsx',
    'src/features/bill/BillView.tsx',
    'src/features/clip/ClipView.tsx',
    'src/features/contact/ContactView.tsx',
    'src/features/event/EventView.tsx',
    'src/features/idea/IdeaView.tsx',
    'src/features/task/TaskView.tsx',
  ]) {
    const src = read(rel);
    assert.ok(!/tabular-nums text-label|text-label tabular-nums/.test(src), `${rel} 表格数字列仍用 12px（text-label）`);
  }
});

test('123-D: 对齐规则矩阵 — 文本左 / 枚举左 / 数值日期右（tabular-nums）/ 操作列居中；表头与单元格共用判定', () => {
  assert.deepEqual(TABLE_ALIGN_RULES, { text: 'left', enum: 'left', numeric: 'right', action: 'center' });
  // 文本列
  assert.equal(columnAlignOf(col('标题', 'title')), 'left');
  assert.equal(columnAlignOf(col('摘要', 'summary')), 'left');
  assert.equal(columnAlignOf(col('正文', 'content')), 'left');
  // 枚举 / 状态 / 优先级 / 标签 / 分类 / 重复规则 → 左对齐（不再居中混杂）
  for (const c of [
    col('状态', 'status'),
    col('成熟度', 'status'),
    col('优先级', 'priority'),
    col('回看', 'review'),
    col('标签', 'tags'),
    col('分类', 'category'),
    col('周期', 'cycle'),
    col('站点', 'site'),
    col('权限', 'permission'),
    col('循环', 'recurrence'),
    col('参与者', 'attendees'),
  ]) {
    assert.equal(columnAlignOf(c), 'left', `${c.label} 应左对齐`);
  }
  // 数值 / 日期 → 右对齐
  for (const c of [
    col('金额', 'amount'),
    col('字数', 'word_count'),
    col('子任务', 'subtasks'),
    col('截止', 'due_at'),
    col('扣款日', 'due'),
    col('收藏于', 'captured'),
    col('更新时间', 'updated_at'),
    col('生日 / 纪念日', 'birthday'),
    col('产物', 'artifacts'),
    col('日志', 'logs'),
  ]) {
    assert.equal(columnAlignOf(c), 'right', `${c.label} 应右对齐`);
  }
  // 操作列（唯一居中）+ 显式 align 优先
  assert.equal(isActionColumn(col('操作', 'actions')), true);
  assert.equal(columnAlignOf(col('操作', 'actions')), 'center');
  assert.equal(columnAlignOf({ ...col('备注', 'notes'), align: 'center' }), 'center');
  // 表头与单元格共用同一判定（ObjectTable 两处调用 + data-column-align 属性）
  assert.match(objectTable, /const align = columnAlignOf\(col\)/);
  assert.match(objectTable, /const headerAlign = columnAlignOf\(col\)/);
  assert.match(objectTable, /data-column-align=\{headerAlign\}/);
  assert.match(objectTable, /align === 'right'\s*\?\s*'text-right tabular-nums'/);
  assert.match(model, /export function isActionColumn/);
  assert.match(model, /export const TABLE_ALIGN_RULES/);
});

test('123-E: 字号严格 6 档 — 11/12/14/16/18/20（Item 133 装饰并入 11），正文基准 14px（14/24），零 13px/15px 游离字号', () => {
  assert.deepEqual(DESIGN_FONT_SIZES, { 11: 11, 12: 12, 14: 14, 16: 16, 18: 18, 20: 20 });
  assert.equal(UNIFIED_SIZE_TOKENS.typography.body.desktop[0], 14);
  assert.equal(UNIFIED_SIZE_TOKENS.typography.body.desktop[1], 24);
  assert.deepEqual(UNIFIED_SIZE_TOKENS.typography.meta.desktop, [12, 17]);
  assert.deepEqual(UNIFIED_SIZE_TOKENS.typography.title.desktop, [16, 24]);
  assert.deepEqual(UNIFIED_SIZE_TOKENS.typography.brand.desktop, [16, 24]);
  // 严格 6 档：全局取值只允许 11/12/14/16/18/20（Item 133：10/9 装饰档并入 11）
  const sizes = Object.entries(UNIFIED_SIZE_TOKENS.typography).map(([, pair]) => pair.desktop[0]);
  assert.ok(sizes.every((n) => [11, 12, 14, 16, 18, 20].includes(n)), `字阶越界: ${sizes.join(',')}`);
  // @theme 数值
  assert.match(themeBlock, /--text-body:\s*14px;/);
  assert.match(themeBlock, /--text-body--line-height:\s*24px;/);
  assert.match(themeBlock, /--text-meta:\s*12px;/);
  assert.match(themeBlock, /--text-title:\s*16px;/);
  assert.match(themeBlock, /--text-brand:\s*16px;/);
  assert.ok(!/--text-(body|ui|reading|title|brand|meta):\s*(13|15)px;/.test(themeBlock), '13 / 15 档位应已删除');
  assert.ok(!/--fs-(13|15):/.test(css), '--fs-13 / --fs-15 primitive 应已删除');
  // CSS 里除 .sg-tag 11px（例外）外没有游离字号字面量
  const stripped = css.replace(/--[a-z0-9-]+:\s*[^;]+;/g, '').replace(/\.sg-tag__mark\s*\{[^}]*\}/g, '');
  const literals = [...stripped.matchAll(/font-size:\s*(\d+(?:\.\d+)?)(px|rem|em)/g)].map((m) => `${m[1]}${m[2]}`);
  for (const lit of literals) {
    assert.ok(['11px', '1.06em'].includes(lit), `CSS 出现游离字号 font-size: ${lit}`);
  }
  // Markdown 阶梯同步收敛
  assert.equal(DESIGN_MARKDOWN_SCALE.body.size, 14);
  assert.ok(Math.abs(DESIGN_MARKDOWN_SCALE.body.leading - 1.7) < 0.001);
  assert.equal(DESIGN_MARKDOWN_SCALE.h2.size, 16);
  assert.equal(DESIGN_MARKDOWN_SCALE.h4.size, 14);
  assert.equal(DESIGN_MARKDOWN_SCALE.caption.size, 12);
  // 表格内不再混用 text-title / text-strong（列 render 禁写，检查 8 对象页表格列定义文件）
  for (const rel of [
    'src/features/TodoView.tsx',
    'src/features/bill/BillView.tsx',
    'src/features/task/TaskView.tsx',
  ]) {
    const src = read(rel);
    const tableSection = src.slice(src.indexOf('ObjectTableColumn'), src.indexOf('Table', src.indexOf('ObjectTableColumn') + 10));
    assert.ok(!/text-strong|text-display|text-hero/.test(tableSection), `${rel} 表格列 render 不得混用大字阶`);
  }
});

test('123-F: 右侧栏统一 — label 76/68 · 行高 32/40 · label 12/17 · value 14/24 · 整行 hover · chip 行 · 8 类对象 + 日历右栏共用 DetailPanel', () => {
  assert.match(css, /--sg-detail-prop-label-w:\s*76px;/);
  assert.match(css, /--sg-detail-row-min-h:\s*32px;/);
  assert.match(css, /@media \(max-width: 767px\) \{\s*:root \{\s*--sg-detail-panel-pad: var\(--sg-space-3\);[\s\S]{0,160}--sg-detail-prop-label-w:\s*68px;[\s\S]{0,80}--sg-detail-row-min-h:\s*40px;/);
  // 字阶：label 12/17（meta 档）· value 14/24（body 档）
  assert.match(css, /--sg-detail-meta-size:\s*var\(--text-meta\);/);
  assert.match(css, /--sg-detail-value-size:\s*var\(--text-body\);/);
  assert.match(css, /--sg-detail-value-leading:\s*var\(--text-body--line-height\);/);
  // 行：基线对齐 + 长标签不骨折 + 值列可断行 + 整行 hover 同一底色
  assert.match(css, /\.sg-detail-prop__label\s*\{[\s\S]*?padding-top:\s*var\(--sg-space-1\);[\s\S]*?overflow-wrap:\s*anywhere;/);
  assert.match(css, /\.sg-detail-prop__value\s*\{[\s\S]*?min-width:\s*0;[\s\S]*?overflow-wrap:\s*anywhere;/);
  assert.match(css, /\.sg-detail-prop:hover\s*\{\s*background:\s*color-mix\(in srgb, var\(--sg-surface-muted\) 62%, transparent\);/);
  // 分组间距 / 分隔 / 两列并排（≥520，Item 133 校准） / 默认单列 / 描述定高
  assert.match(css, /--sg-detail-panel-gap:\s*24px;/);
  assert.match(css, /--sg-detail-two-col-min:\s*520px;/);
  assert.match(css, /\.sg-detail-section--divided\s*\{[\s\S]*?border-top:\s*1px solid var\(--sg-line\);[\s\S]*?padding-top:/);
  assert.match(css, /\.sg-detail-prop-grid\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(css, /\[data-detail-panel-two-col='true'\] \.sg-detail-prop-grid\s*\{\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
  assert.ok(!/\.sg-detail-prop--stack\s*\{/.test(css), 'Item 133：label 上置 stack 行已废除');
  assert.match(css, /\[data-detail-panel-narrow='true'\] \.sg-detail-prop-grid\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(css, /\[data-object-detail-drawer\] \.sg-detail-prop textarea,[\s\S]*?height:\s*var\(--sg-detail-textarea-h\);/);
  // chip 行 / 按钮组统一 token
  assert.match(css, /\.sg-detail-chip-row\s*\{\s*display:\s*flex;\s*flex-wrap:\s*wrap;\s*align-items:\s*center;\s*gap:\s*var\(--sg-space-1-5\);/);
  assert.match(css, /\.sg-detail-btn-row\s*\{\s*display:\s*flex;\s*flex-wrap:\s*wrap;\s*align-items:\s*center;\s*gap:\s*var\(--sg-space-2\);/);
  assert.match(read('src/features/event/EventAttendeeSection.tsx'), /sg-detail-chip-row/);
  // 焦点环统一 2px accent 50%
  assert.match(css, /\.sg-detail-field-box:focus\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  assert.match(css, /\.sg-detail-panel__title--read:focus-visible\s*\{\s*outline:\s*var\(--sg-focus-ring-width\) solid var\(--sg-focus-ring\);/);
  // 8 类对象侧栏 + 日历右栏共用 DetailPanel 原语
  for (const rel of [
    'src/features/ObjectWorkspace.tsx',
    'src/components/task/TaskDetailView.tsx',
    'src/components/idea/IdeaDetailView.tsx',
    'src/components/media/MediaDetail.tsx',
    'src/features/calendar/CalendarDayPanel.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /DetailPanelBody/, `${rel} 应走共享 DetailPanelBody`);
  }
  assert.match(detailPanel, /export function DetailPanelProp/);
  assert.match(detailPanel, /export function DetailPanelSection/);
  assert.match(detailPanel, /export function DetailPanelActions/);
  assert.match(detailPanel, /export function DetailPanelStickyFooter/);
  // 日历右栏仍走同一套 DetailPanelSection（不改点击/展开逻辑）
  assert.match(read('src/features/calendar/CalendarDayPanel.tsx'), /DetailPanelSection/);
});
