import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 80 回归锁定（移动端非记录页「+」入口位置）：
 * - 非记录页（检索 / 日历 / 对象 / 灵感等）AI 输入入口改为底部导航栏居中凸起主按钮：
 *   左 50% 居中、向下跨在导航栏上边缘（一半凸出），56×56 大触控区；
 * - 页面内容底部预留足够 padding（非 capture 的 main 手机端 pb-8），不遮挡内容与安全区；
 * - 记录 tab 保留底部输入框不变；PC 端不受影响（规则仅在 <768px 生效，桌面 dock 原样返回）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const dock = read('src/components/shared/MobileComposerDock.tsx');
const tabBar = read('src/components/MobileTabBar.tsx');

test('80-1: 「+」入口位于底部导航栏居中位置并向上凸出导航栏边界', () => {
  const start = css.indexOf('.sg-mobile-composer-fab {');
  assert.ok(start > 0, '存在 .sg-mobile-composer-fab 规则');
  const block = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(block, /position:\s*fixed;/);
  assert.match(block, /left:\s*50%;/, '水平居中');
  assert.match(block, /margin-left:\s*-28px;/, '按 56px 宽度居中');
  assert.ok(!/right:\s*12px/.test(block), '不再固定在右下角');
  assert.match(
    block,
    /bottom:\s*calc\(var\(--sg-mobile-tabbar-h,\s*2\.5625rem\)\s*-\s*28px\)/,
    '跨在导航栏上边缘（一半凸出导航栏顶部）'
  );
  assert.match(block, /width:\s*56px;/, '大触控热区 56px');
  assert.match(block, /height:\s*56px;/);
  assert.match(block, /border:\s*3px solid var\(--sg-surface\);/, '表面色描边环，与底栏分离');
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

test('80-2: 内容底部预留 padding（不遮挡内容与安全区），PC 不受影响', () => {
  // 非 capture 的 main 在手机端预留 32px 底部 padding；capture 保持 0（底栏输入框自己占位）
  assert.match(
    app,
    /\$\{view === 'capture' \? 'max-md:pb-0' : 'max-md:pb-8'\}/,
    '非 capture 页面底部预留 padding 避让凸起按钮'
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
