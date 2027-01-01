import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 80 回归锁定（移动端非记录页「+」入口）+ **Item 162 口径校准（design.md §28.4 · R31 P1-6）**：
 * - 原「居中凸起跨在导航栏上边缘」布局压住「检索 / 日历」Tab 相邻 28px 热区 → 已按 §28.4 废除；
 * - 新规范（Item 162 落库）：FAB 56×56、右下角对齐 `right: 16px` / `bottom: calc(tabbar + 16px)`，
 *   与任一 Tab 命中区零重叠；`html[data-overlay-open='true']`（Sheet/浮层打开）与键盘打开时隐藏；
 * - 页面内容底部预留 padding（非 capture 的 main 手机端 `max-md:pb-[4.5rem]` = FAB 高 56 + 16 = 72，
 *   §28.4「滚动区底部 padding = FAB 高 + 16」），不遮挡内容与安全区；
 * - 记录 tab 保留底部输入框不变；PC 端不受影响（规则仅在 <768px 生效，桌面 dock 原样返回）。
 *
 * 本次修改只把断言换成新规范值（不放宽）：居中 → 右下；32 → 72 padding；新增 overlay-open 隐藏断言。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const dock = read('src/components/shared/MobileComposerDock.tsx');
const tabBar = read('src/components/MobileTabBar.tsx');
const sheet = read('src/components/shared/MobileSheet.tsx');

test('80-1（Item 162 校准 · §28.4）：「+」FAB 右下角对齐（right 16 / bottom = tabbar + 16），与 Tab 零重叠', () => {
  const start = css.indexOf('.sg-mobile-composer-fab {');
  assert.ok(start > 0, '存在 .sg-mobile-composer-fab 规则');
  const block = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(block, /position:\s*fixed;/);
  assert.match(block, /left:\s*auto;/, '§28.4：不再水平居中');
  assert.match(block, /margin-left:\s*0;/, '§28.4：清除居中负 margin');
  assert.match(block, /right:\s*16px;/, '§28.4：右下角 right 16');
  assert.ok(!/left:\s*50%/.test(block), '原居中布局已废除（压 Tab 热区）');
  assert.match(
    block,
    /bottom:\s*calc\(var\(--sg-mobile-tabbar-h,\s*2\.5625rem\)\s*\+\s*16px\)/,
    '§28.4：悬在 Tab Bar 上沿之上 16px（与任一 Tab 矩形不相交）'
  );
  assert.match(block, /width:\s*var\(--sg-mobile-fab-size\);/, '大触控热区 56（--sg-mobile-fab-size，§30 表）');
  assert.match(block, /height:\s*var\(--sg-mobile-fab-size\);/);
  assert.match(css, /--sg-mobile-fab-size:\s*56px;/);
  assert.match(block, /border:\s*3px solid var\(--sg-surface\);/, '表面色描边环，与底栏分离');
  assert.match(block, /z-index:\s*40;/);
  // §28.4：Sheet / 浮层打开时隐藏 FAB（Sheet 容器 open 时写 data-overlay-open）
  assert.match(
    css,
    /html\[data-overlay-open='true'\] \.sg-mobile-composer-fab\s*\{\s*display:\s*none !important;/,
    'Sheet / 浮层打开隐藏 FAB（修 R31 P1-6 蓝弧压 Tab）'
  );
  assert.match(sheet, /dataset\.overlayOpen = 'true'/, 'MobileSheet open 时写 html[data-overlay-open]');
  assert.match(sheet, /delete document\.documentElement\.dataset\.overlayOpen/, '关闭即恢复');
  // 仍由 MobileComposerDock 渲染，且非 capture 页才挂载
  assert.match(dock, /data-mobile-composer-fab/);
  assert.match(dock, /<Plus /);
  assert.match(dock, /return desktop \? <div className="shrink-0 pb-0">\{children\}<\/div> : null/, '桌面 dock 默认与 main 同源（Item 114 统一 16px）');
  assert.equal((app.match(/<MobileComposerDock/g) ?? []).length, 6, '非记录页的 6 处入口保留');
  assert.ok(!app.includes('<ScopeComposer') || app.includes("active={view === 'capture'}"), '记录页仍保留底部输入框');
  // 底部导航仍为 4 个 tab（不加第 5 个，不破坏导航结构）
  assert.equal((tabBar.match(/entries\.map\(/g) ?? []).length, 1);
  assert.ok(!tabBar.includes('data-mobile-composer-fab'), '凸起按钮不改变 4-tab 结构');
});

test('80-2（Item 162 校准 · §28.4）：滚动区底部 padding = FAB 高 56 + 16 = 72，PC 不受影响', () => {
  // 非 capture 的 main 在手机端预留 72px 底部 padding；capture 保持 0（底栏输入框自己占位）
  assert.match(
    app,
    /\$\{view === 'capture' \? 'max-md:pb-0' : 'max-md:pb-\[4\.5rem\]'\}/,
    '非 capture 页面底部预留 FAB 高 + 16 的 padding（§28.4）'
  );
  // 键盘打开时隐藏凸起按钮并复位 main 底部 padding
  const kbStart = css.indexOf("html[data-keyboard-open='true'] [data-mobile-tabbar]");
  assert.ok(kbStart > 0);
  const kbBlock = css.slice(kbStart, kbStart + 800);
  assert.match(kbBlock, /html\[data-keyboard-open='true'\] main\s*\{\s*padding-bottom:\s*0 !important;/);
  assert.match(css, /html\[data-keyboard-open='true'\] \.sg-mobile-composer-fab\s*\{\s*display:\s*none !important;/);
  // 所有新规则位于 <768px 媒体查询内：PC 端无变化
  const mediaStart = css.lastIndexOf('@media (max-width: 767px)', css.indexOf('.sg-mobile-composer-fab {'));
  assert.ok(mediaStart > 0 && mediaStart < css.indexOf('.sg-mobile-composer-fab {'));
  assert.match(dock, /useMobileViewport/, '仅 <768px 展示凸起按钮');
});
