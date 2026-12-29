import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCustomSpecRow } from '@shiguang/core';
import {
  BUILTIN_SPEC_URNS,
  buildCustomSpecUrn,
  buildSidebarNavSkeleton,
  deriveObjectMenu,
  isValidSavedNavView,
  isValidSpecFilterValue,
} from './objectMenu';
import {
  CUSTOM_FIELD_TYPES,
  generateCustomSpec,
  slugifyCustomSpecName,
} from '../features/custom/customSpec';

test('deriveObjectMenu covers 9 built-in specs and registered custom specs', () => {
  const menu = deriveObjectMenu();
  // 9 个内置对象（含账单 / 日程 / 联系人）+ 全部对象。
  assert.equal(menu.navSpecViews.length, 9);
  assert.ok(menu.navSpecViews.some((entry) => entry.id === 'bill'));
  assert.equal(menu.objectViewSpec['bill'], 'urn:shiguang:object:bill:1');
  assert.equal(menu.objectViewSpec['event'], 'urn:shiguang:object:event:1');
  assert.equal(menu.objectViewSpec['contact'], 'urn:shiguang:object:contact:1');
  assert.ok(menu.specFilters.some((f) => f.id === 'urn:shiguang:object:bill:1'));
  assert.ok(menu.specFilters.some((f) => f.id === 'urn:shiguang:object:event:1'));
  assert.ok(menu.specFilters.some((f) => f.id === 'urn:shiguang:object:contact:1'));
  // scope 范围包含全部内置 URN。
  for (const urn of BUILTIN_SPEC_URNS) {
    assert.ok(menu.knownSpecUrns.has(urn));
    assert.ok(menu.scopeSpecUrns.includes(urn));
  }
});

test('deriveObjectMenu appends custom specs after the built-in group', () => {
  const custom = generateCustomSpec({
    name: '书单',
    fields: [{ name: 'author', label: '作者', type: 'text' }],
  });
  const menu = deriveObjectMenu([custom]);
  assert.equal(menu.navSpecViews.length, 10);
  const last = menu.navSpecViews[menu.navSpecViews.length - 1];
  assert.equal(last.custom, true);
  assert.equal(last.specUrn, custom.spec_urn);
  assert.equal(menu.specToView[custom.spec_urn], `custom:${custom.spec_urn}`);
  assert.ok(menu.knownSpecUrns.has(custom.spec_urn));
});

test('buildSidebarNavSkeleton nests object types under the 对象 parent (no top-level types, no custom-create)', () => {
  const custom = generateCustomSpec({
    name: '书单',
    fields: [{ name: 'author', label: '作者', type: 'text' }],
  });
  const menu = deriveObjectMenu([custom]);
  const skeleton = buildSidebarNavSkeleton(menu.navSpecViews);

  // 一级：记录 → 日历（对象 UI 反馈 R5：全 app 日历）→ 对象（带 children）→ 工具区。
  assert.deepEqual(
    skeleton.map((item) => item.id),
    ['capture', 'calendar', 'pending', 'objects', 'search', 'history', 'trash', 'settings']
  );
  assert.equal(skeleton[0].label, '记录');
  assert.equal(skeleton[1].label, '日历');
  assert.equal(skeleton[2].label, '待确认');
  assert.equal(skeleton[3].label, '对象');
  assert.equal(skeleton[3].section, undefined);
  assert.equal(skeleton[4].section, '工具');
  // 具体对象类型不再平铺为一级项，也不再有「+ 新建对象」命令项。
  for (const legacyId of ['todo', 'note', 'bill', 'custom-create']) {
    assert.equal(
      skeleton.some((item) => item.id === legacyId),
      false,
      legacyId
    );
  }

  // 二级：9 内置 + 自定义，顺序与 deriveObjectMenu 一致。
  const children = skeleton[3].children ?? [];
  assert.equal(children.length, 10);
  assert.deepEqual(
    children.map((child) => child.id),
    menu.navSpecViews.map((entry) => entry.id)
  );
  assert.deepEqual(
    children.slice(0, 9).map((child) => child.label),
    ['待办', '笔记', '视觉', '灵感', '任务', '剪藏', '账单', '日程', '联系人']
  );
  assert.deepEqual(
    children.slice(0, 9).map((child) => child.custom),
    Array(9).fill(false)
  );
  const customChild = children[9];
  assert.equal(customChild.id, `custom:${custom.spec_urn}`);
  assert.equal(customChild.label, '书单');
  assert.equal(customChild.custom, true);
  // 只有「对象」父项带 children。
  assert.equal(
    skeleton.filter((item) => item.children && item.children.length > 0).length,
    1
  );
});

test('saved-view / spec-filter whitelists validate against the registry', () => {
  const custom = generateCustomSpec({
    name: '书单',
    fields: [{ name: 'author', label: '作者', type: 'text' }],
  });
  const specs = [custom];
  // 固定视图与内置视图始终合法。
  for (const view of ['capture', 'objects', 'search', 'history', 'settings', 'todo', 'bill', 'event', 'contact']) {
    assert.equal(isValidSavedNavView(view, specs), true, view);
  }
  // 自定义视图：注册后合法，注销后非法（registry 成员校验，非前缀判断）。
  assert.equal(isValidSavedNavView(`custom:${custom.spec_urn}`, specs), true);
  assert.equal(isValidSavedNavView(`custom:${custom.spec_urn}`, []), false);
  assert.equal(isValidSavedNavView('custom:urn:shiguang:object:custom:ghost:1', specs), false);
  // spec filter：all / unknown / 已注册 URN 合法。
  assert.equal(isValidSpecFilterValue('all', specs), true);
  assert.equal(isValidSpecFilterValue('unknown', specs), true);
  assert.equal(isValidSpecFilterValue(custom.spec_urn, specs), true);
  assert.equal(isValidSpecFilterValue(custom.spec_urn, []), false);
  assert.equal(isValidSpecFilterValue('urn:shiguang:object:ghost:1', specs), false);
});

test('generateCustomSpec emits the six-type contract with body/facet partition', () => {
  assert.deepEqual([...CUSTOM_FIELD_TYPES], ['text', 'number', 'money', 'date', 'enum', 'boolean']);
  const spec = generateCustomSpec({
    name: '书单',
    fields: [
      { name: 'author', label: '作者', type: 'text' },
      { name: 'pages', label: '页数', type: 'number' },
      { name: 'price', label: '价格', type: 'money' },
      { name: 'finished_at', label: '读完日', type: 'date' },
      { name: 'shelf', label: '书架', type: 'enum', options: ['想读', '在读', '已读'] },
      { name: 'favorite', label: '最爱', type: 'boolean' },
    ],
  });
  assert.equal(validateCustomSpecRow(spec, BUILTIN_SPEC_URNS).valid, true);
  assert.match(spec.spec_urn, /^urn:shiguang:object:custom:[a-z0-9-]+:1$/);
  assert.equal(buildCustomSpecUrn('books'), 'urn:shiguang:object:custom:books:1');
  // 文本/枚举 → body_fields；数值/金额/日期/布尔 → 仅 facet_fields。
  assert.deepEqual(spec.search_index.body_fields, ['author', 'shelf']);
  assert.deepEqual(spec.search_index.facet_fields, ['pages', 'price', 'finished_at', 'favorite']);
  // merge_rules 全覆盖。
  assert.deepEqual(
    Object.keys(spec.merge_rules).sort(),
    Object.keys(spec.payload_schema.properties).sort()
  );
  // 无 events 声明（未被消费，按仲裁砍除）。
  assert.equal(spec.events, undefined);
});

test('generateCustomSpec enforces caps and rejects the removed field types', () => {
  assert.match(slugifyCustomSpecName('书单'), /^obj-/);
  assert.equal(slugifyCustomSpecName('Books & Notes'), 'books-notes');
  assert.throws(
    () => generateCustomSpec({ name: '书单', fields: [{ name: 'body', label: '正文', type: 'markdown' as never }] }),
    /类型无效/
  );
  assert.throws(
    () => generateCustomSpec({ name: '', fields: [{ name: 'a', label: 'A', type: 'text' }] }),
    /显示名/
  );
  assert.throws(
    () => generateCustomSpec({ name: '长'.repeat(41), fields: [{ name: 'a', label: 'A', type: 'text' }] }),
    /40/
  );
  assert.throws(
    () => generateCustomSpec({ name: '重复', fields: [{ name: 'a', label: 'A', type: 'text' }, { name: 'a', label: 'A2', type: 'text' }] }),
    /重复/
  );
  assert.throws(
    () => generateCustomSpec({ name: '保留字', fields: [{ name: 'title', label: 'T', type: 'text' }] }),
    /title/
  );
  // 32 个业务字段（+ title = 33 个属性）超过 ≤32 上限。
  const many = Array.from({ length: 32 }, (_, i) => ({ name: `f${i}`, label: `F${i}`, type: 'text' as const }));
  assert.throws(
    () => generateCustomSpec({ name: '超限', fields: many }),
    /31/
  );
});

test('slug collision gets a deterministic numeric suffix', () => {
  const first = generateCustomSpec({ name: 'books', fields: [{ name: 'a', label: 'A', type: 'text' }] });
  assert.equal(first.spec_urn, 'urn:shiguang:object:custom:books:1');
  const second = generateCustomSpec(
    { name: 'books', fields: [{ name: 'a', label: 'A', type: 'text' }] },
    [first.spec_urn]
  );
  assert.equal(second.spec_urn, 'urn:shiguang:object:custom:books-2:1');
});
