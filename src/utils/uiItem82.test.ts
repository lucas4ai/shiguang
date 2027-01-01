import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 82 回归锁定（移动端日历页下拉/展开明细后底部导航栏消失）：
 * 根因：MobileSheet 面板相对 `.sg-mobile-sheet-root`（底边 = 底部 Tab 导航顶边）定位，
 *   下滑跟手（transform: translateY）与入场动画（sg-sheet-rise 从 +24px 起）会把面板
 *   推到 root 底边之外；root 原本没有裁剪，而 sheet root 是 z-[70] fixed，直接盖住
 *   流内（无 z-index）的底部导航 → 下拉时底栏整条消失。
 * 修复：`.sg-mobile-sheet-root` 加 `overflow: hidden`（越界部分从 Tab 顶边裁掉，
 *   面板像滑到导航栏后面），保留原「Sheet 停在 Tab 之上」与下滑关闭/遮罩/Esc。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const sheet = read('src/components/shared/MobileSheet.tsx');
const tabBar = read('src/components/MobileTabBar.tsx');
const calendar = read('src/components/calendar/Calendar.tsx');

const sheetRootBlock = (() => {
  const start = css.indexOf('.sg-mobile-sheet-root {');
  assert.ok(start >= 0, '存在 .sg-mobile-sheet-root 规则');
  return css.slice(start, css.indexOf('}', start) + 1);
})();

test('82-1: sheet root 停在底栏之上且裁剪越界——下拉/入场动画不再盖住底部导航', () => {
  // 原 item 76 层级要求保持不变：root 底边 = 底部 Tab 导航顶边。
  assert.match(sheetRootBlock, /bottom:\s*var\(--sg-mobile-tabbar-h/);
  // 新增裁剪：translateY / sg-sheet-rise 越出 root 底边的内容被裁掉，Tab 全程可见可点。
  assert.match(sheetRootBlock, /overflow:\s*hidden;/);
  // root 是 portal 到 body 的 fixed z-[70] 覆盖层；面板必须裁剪，不能靠调低 z-index（否则遮罩会漏到底栏）。
  assert.match(sheet, /sg-mobile-sheet-root fixed inset-x-0 top-0 z-\[70\]/);
  assert.match(css, /\.sg-mobile-sheet-root\s*\{[\s\S]*?overflow:\s*hidden;/);
  // 入场动画与拖拽位移仍然只作用在面板自身（由 root 裁剪）。
  assert.match(css, /\.sg-mobile-sheet\s*\{[\s\S]*?animation:\s*sg-sheet-rise/);
  assert.match(sheet, /transform:\s*dragY \? `translateY\(\$\{dragY\}px\)` : undefined/);
});

test('82-2: 下滑关闭 / 回弹 / 遮罩点击 / Esc / 右上关闭 全部保留', () => {
  assert.match(sheet, /offsetRef\.current > threshold \|\| d\.velocity > 0\.55/);
  assert.match(sheet, /setOffset\(0\);/, '未过阈值回弹');
  assert.match(sheet, /setOffset\(height \+ 40\);/, '关闭时继续下滑退场（越界部分被 root 裁掉）');
  assert.match(sheet, /onClick=\{onClose\}/, '遮罩点击关闭');
  assert.match(sheet, /event\.key !== 'Escape'/, 'Esc 关闭');
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-day-sheet/);
  assert.match(calendar, />\s*关闭\s*</, '保留右上「关闭」');
  // 遮罩是 root 内的 inset-0（root 底边在 Tab 顶边，遮罩不会盖住底栏）。
  assert.match(sheet, /className="absolute inset-0 bg-black\/35 dark:bg-black\/60"/);
});

test('82-3: 底部导航无条件渲染、位于主列最后一位——滚动/下拉/Sheet 均不隐藏', () => {
  // 唯一一处 <MobileTabBar>，直接挂在主列末尾（不受任何 view 条件包裹）。
  assert.equal((app.match(/<MobileTabBar/g) ?? []).length, 1);
  assert.match(app, /<\/div>\s*<MobileTabBar\s+items=\{navItems\}\s+activeId=\{view\}\s+onSelect=\{handleNavSelect\}\s*\/>/);
  // 底栏自身是 shrink-0 的固定高度成员（不随 main 滚动走），并保留安全区 padding。
  assert.match(tabBar, /md:hidden shrink-0 flex items-stretch sg-material border-t border-line pb-\[env\(safe-area-inset-bottom,0px\)\]/);
  // 底栏只在键盘弹出时按既有约定隐藏（item 76/80 行为），不存在按页面/滚动/Sheet 状态隐藏的规则。
  const tabbarHides: string[] = [];
  for (let i = css.indexOf('[data-mobile-tabbar]'); i >= 0; i = css.indexOf('[data-mobile-tabbar]', i + 1)) {
    const after = css.slice(i, i + 200);
    if (/display:\s*none/.test(after.slice(0, after.indexOf('}') + 1 || after.length))) {
      tabbarHides.push(css.slice(Math.max(0, i - 120), i + 200));
    }
  }
  assert.equal(tabbarHides.length, 1, '只有键盘态隐藏底栏');
  assert.match(tabbarHides[0], /html\[data-keyboard-open='true'\]\s*\[data-mobile-tabbar\]/);
});

test('82-4: 所有移动端底部 Sheet 共用 MobileSheet——同类页面同一修复', () => {
  // Item 164：旧 ListTools / TableConfigControl 已删；共享 Sheet 仍由以下页面复用
  const consumers = [
    'src/components/calendar/Calendar.tsx',
    'src/components/shared/MobileComposerDock.tsx',
    'src/components/shared/ObjectDetailDrawer.tsx',
    'src/features/SearchView.tsx',
  ];
  for (const rel of consumers) {
    const src = read(rel);
    assert.match(src, /from '[^']*MobileSheet'/, `${rel} 走共享 MobileSheet`);
    assert.match(src, /<MobileSheet/, `${rel} 渲染共享 MobileSheet`);
  }
  // Sheet 只有一份 root 样式（裁剪集中生效，不在各调用点重复打补丁）。
  assert.equal((css.match(/^\.sg-mobile-sheet-root \{$/gm) ?? []).length, 1);
});
