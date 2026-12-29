import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/**
 * 检索页交互（owner 需求 8）：输入框位置在检索全过程中稳定不动。
 *
 * 源码级不变量（与 R9/R10/R12 布局不变量测试同一手段）：标题、输入框、
 * 类型筛选条不得随 `hasQuery` 条件挂载/卸载；空态（推荐）与结果态共用同一
 * 内容宽度锚点；结果态不再另起第二条类型 tab 栏。
 */
const SRC_PATH = new URL('../features/SearchView.tsx', import.meta.url);
const src = fs.readFileSync(SRC_PATH, 'utf8');

test('检索页：标题 / 输入框 / 类型筛选条常驻（不被 hasQuery 条件包裹）', () => {
  // 输入框永远是同一个 DOM 位置：标题不再形如 `{!hasQuery && (<h1 ...>`
  assert.equal(/\{!hasQuery && \(\s*<h1/.test(src), false, '标题不能随 hasQuery 挂载/卸载');
  assert.ok(src.includes('检索全部拾光'), '标题应始终渲染');
  // 类型筛选条（scope bar）常驻；常搜建议可以保留在空态（位于输入框下方，不影响锚点）
  assert.equal(
    /\{!hasQuery && \(\s*<div className="flex flex-col items-center gap-2\.5 pt-0\.5">/.test(src),
    false,
    'scope bar 不能随 hasQuery 卸载'
  );
  assert.ok(src.includes('data-search-filter-tab'), 'scope bar 应常驻渲染');
  // 只有一个输入框（unified-search-input），消息里不再出现第二个顶部字段
  assert.equal((src.match(/id="unified-search-input"/g) ?? []).length, 1);
});

test('检索页：空态与结果态共用 max-w-3xl 内容锚点，结果态不再另起 tab 栏', () => {
  const anchors = src.match(/mx-auto max-w-3xl/g) ?? [];
  assert.ok(anchors.length >= 2, '空态推荐区与结果区应共用同一宽度锚点');
  assert.equal(src.includes('UnderlineTabBar'), false, '结果态不应再挂载第二条类型 tab 栏');
  assert.ok(src.includes('检索结果'), '结果态应有稳定的区块标题');
});

test('检索页：空态与结果态头部同构（标题 + 计数 + 右侧操作）', () => {
  // 推荐内容 与 检索结果 头部都使用同一行容器类
  const headers = src.match(/flex items-center justify-between gap-4 border-b border-line pb-2/g) ?? [];
  assert.ok(headers.length >= 2, '两个态的内容区头部应使用同一行结构');
});
