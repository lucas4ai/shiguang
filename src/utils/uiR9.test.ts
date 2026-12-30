import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withAllOption } from '../components/shared/useObjectFilters';

const root = process.cwd();
const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const searchInput = fs.readFileSync(
  path.join(root, 'src/components/shared/SearchInput.tsx'),
  'utf8'
);
const tokens = fs.readFileSync(path.join(root, 'src/design/designTokens.ts'), 'utf8');

test('R9: 对象切换零闪烁 — pane 级入场动画类已删除，切换只切 hidden', () => {
  assert.ok(!/\.sg-view-enter\s*\{/.test(css), '不得残留 .sg-view-enter 动画类');
  assert.ok(!/\.sg-view-switch-enter\s*\{/.test(css), '不得残留 .sg-view-switch-enter 动画类');
  assert.ok(!/sg-view-switch-enter/.test(app), 'App.tsx 不得挂切换透明度动画');
  assert.ok(!/sg-view-enter/.test(app), 'App.tsx 不得挂首次进入透明度动画');
  assert.match(app, /<div hidden=\{!active\}/, 'KeepAlivePane 只通过 hidden 属性切换 pane');
  // 内容级高频动画统一 no-op
  const noopBlockStart = css.indexOf('.sg-object-view-enter,');
  const noopBlockEnd = css.indexOf('.sg-section-collapse', noopBlockStart);
  assert.ok(noopBlockStart >= 0 && noopBlockEnd > noopBlockStart, '缺少高频动画 no-op 块');
  const noopBlock = css.slice(noopBlockStart, noopBlockEnd);
  assert.match(noopBlock, /animation:\s*none\s*!important/);
  assert.match(noopBlock, /\.sg-todo-stagger/);
  assert.ok(!/viewEnterClass:\s*'sg-/.test(tokens), 'MOTION.viewEnterClass 不再挂动画类');
});

test('R9（Item 117 校准）: 主题基础 — design.md v1.1 字体栈 / 语义色 / 材质 / 阴影 / 圆角阶梯', () => {
  const sans = /--font-sans:\s*([^;]+);/.exec(css)?.[1]?.trim() ?? '';
  assert.match(sans, /^Inter,/);
  assert.ok(!/SF Pro|Hiragino|Noto Sans/i.test(sans), '旧字体栈残留已移除');
  assert.match(sans, /"PingFang SC"/);
  assert.match(sans, /"Microsoft YaHei"/);
  assert.match(css, /--sg-canvas:\s*#f7f7f5/);
  assert.match(css, /--sg-canvas:\s*#111111/s);
  assert.match(css, /--sg-material:/);
  assert.match(css, /--sg-shadow-popover:/);
  assert.match(css, /--radius-sm:\s*6px/);
  assert.match(css, /--radius-md:\s*8px/);
  assert.match(css, /--radius-lg:\s*12px/);
  assert.match(css, /--radius-xl:\s*16px/);
  assert.match(css, /\.sg-material\s*\{[^}]*backdrop-filter:\s*blur/s);
});

test('R9: Apple HIG Search fields — 胶囊字段 + 清除按钮 + Cancel + scope bar', () => {
  assert.match(css, /\.sg-search-field\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.sg-search-clear\s*\{/);
  assert.match(searchInput, /type="search"/);
  assert.match(searchInput, /aria-label="清空搜索"/);
  assert.match(searchInput, /取消/);
  assert.match(searchInput, /scopedPlaceholder/);
});

test('R9: 筛选选项去重 — 字段自带 all 哨兵不会产生重复 key', () => {
  const field = {
    key: 'state',
    label: '状态',
    options: [
      { value: 'all', label: '全部' },
      { value: 'queued', label: '排队中' },
    ],
  };
  const options = withAllOption(field);
  assert.equal(options.filter((o) => o.value === 'all').length, 1);
  assert.equal(options[0]?.label, '全部状态');
  assert.deepEqual(
    options.map((o) => o.value),
    ['all', 'queued']
  );
});
