/**
 * Item 147 验收基线 · 脚本 1：默认视图集合 & 可增删（verify-v3-viewset-cdp.mjs）。
 *
 * 冻结断言（对现 main 应先红，实现修复后转绿）：
 *  A. 9 内置对象 + 自定义对象（书单）：默认视图集合 == contract.OBJECTS.defaultViews；
 *     默认激活 == defaultActive；标签数 ≤ 2；不存在未请求的 board/feed/timeline 标签。
 *  B. 「+ 新增视图」可创建任意类型；无状态字段对象（纯文本清单）board 置灰且有说明；
 *     新增后可重命名、可删除；默认视图也可删除但至少保留 1 个（最后 1 个删除禁用 + 提示）；
 *     刷新后持久化。
 *  C. 旧持久化数据迁移：预置 data_views_v2 旧 6 内置（含用户排序/筛选/字段配置/看板折叠）
 *     + 旧 shiguang_columns_* / shiguang_sort_* / shiguang_view_* → 加载后用户配置不丢、
 *     多余默认视图收敛（不出现或可删）；note card→gallery、media grid→gallery、
 *     todo list→table 别名映射。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-v3-viewset-cdp.mjs [--out docs/design/ui-item147-baseline-shots/viewset] [--fail-baseline]
 */
import { createHarness, step } from './acceptance/harness.mjs';
import { OBJECTS, PLAIN_OBJECT, SPEC_URNS, VIEW_TYPES } from './acceptance/contract.mjs';

const h = await createHarness({
  key: 'viewset',
  accKey: 'acc147-viewset',
  outDir: 'docs/design/ui-item147-baseline-shots/viewset',
});
const { browser, report, baseUrl } = h;

async function metaGet(key) {
  const res = await fetch(`${baseUrl}/api/repo/meta/${key}`);
  if (!res.ok) return null;
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
async function metaPut(key, value) {
  const res = await fetch(`${baseUrl}/api/repo/meta/${key}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ value }),
  });
  if (!res.ok) throw new Error(`PUT meta ${key} ${res.status} ${await res.text()}`);
}

const TAB_INFO = `(() => {
  const tabs = __qa('[data-dataview-tab]').filter((e) => !e.hasAttribute('data-extra-view') || e.getAttribute('data-extra-view') !== 'true');
  const extras = __qa('[data-dataview-tab][data-extra-view="true"]');
  const root = __q('[data-dataview]');
  return {
    rootSpec: root ? root.getAttribute('data-dataview-spec') : null,
    ids: tabs.map((t) => t.getAttribute('data-dataview-tab')),
    types: tabs.map((t) => t.getAttribute('data-view-type')),
    labels: tabs.map((t) => (t.getAttribute('title') || t.textContent || '').trim()),
    activeId: (__qa('[data-dataview-tab][data-active="true"]')[0] || {}).getAttribute
      ? __qa('[data-dataview-tab][data-active="true"]')[0].getAttribute('data-dataview-tab')
      : null,
    extras: extras.map((t) => t.getAttribute('data-dataview-tab')),
    totalTabs: __qa('[data-dataview-tab]').length,
  };
})()`;

// ══ A. 默认视图集合 ═════════════════════════════════════════════════════════
await browser.setViewport(1440, 900, false);
await browser.navigate('viewset-defaults');
report.writeExtra('viewsetByObject', {});

for (const object of [...OBJECTS, PLAIN_OBJECT]) {
  const group = 'defaults';
  const opened = await browser.openObject(object);
  if (opened !== 'clicked') {
    report.fail(group, `${object.label}：打开对象页`, `nav ${opened}`);
    continue;
  }
  const info = await browser.evaluate(TAB_INFO);
  report.writeExtra('viewsetByObject', {
    ...report.extra.viewsetByObject,
    [object.key]: info,
  });
  const expected = object.defaultViews;
  const extrasAllowed = object.key === 'idea' ? ['graph'] : [];
  const idSet = [...info.ids].sort();
  const expectedSet = [...expected].sort();
  const exact = JSON.stringify(idSet) === JSON.stringify(expectedSet);
  await step(report, group, `${object.label}：默认视图集合 == [${expected.join(', ')}]`, async () => ({
    ok: exact,
    detail: `actual=[${info.ids.join(', ')}] extras=[${info.extras.join(', ')}]`,
  }));
  await step(report, group, `${object.label}：默认激活 == ${object.defaultActive}`, async () => ({
    ok: info.activeId === object.defaultActive,
    detail: `active=${info.activeId}`,
  }));
  await step(report, group, `${object.label}：视图标签数 ≤ 2`, async () => ({
    ok: info.totalTabs <= 2,
    detail: `totalTabs=${info.totalTabs} ids=[${[...info.ids, ...info.extras].join(', ')}]`,
  }));
  const extraAllowed = info.extras.every((e) => extrasAllowed.includes(e));
  await step(report, group, `${object.label}：额外视图标签仅允许约定例外（${extrasAllowed.join('/') || '无'}）`, async () => ({
    ok: extraAllowed,
    detail: `extras=[${info.extras.join(', ')}]`,
  }));
  const unrequested = [...info.ids, ...info.extras].filter(
    (id) => !expected.includes(id) && !extrasAllowed.includes(id)
  );
  await step(report, group, `${object.label}：无未请求的 board/feed/timeline 标签`, async () => ({
    ok: unrequested.length === 0,
    detail: unrequested.length ? `unexpected=[${unrequested.join(', ')}]` : 'ok',
  }));
  await browser.shot(`viewset-${object.key}-default`, `${object.label} 默认视图集合`);
}

// ══ B. 新增 / 重命名 / 删除 / 保底 / 持久化 ═══════════════════════════════════
report.writeExtra('manage', {});
await browser.navigate('viewset-manage');
await browser.openObject(OBJECTS[0]); // 待办

// B1. 新增视图面板：6 类型可见
await browser.clickSelector('[data-dataview-tab-add]', { settle: 340 });
const createOptions = await browser.evaluate(
  `__qa('[data-create-view-type]').map((b) => ({ type: b.getAttribute('data-create-view-type'), disabled: b.disabled === true || b.getAttribute('aria-disabled') === 'true', text: (b.textContent || '').trim().replace(/\\s+/g, ' ') }))`
);
await step(report, 'manage', '新增视图面板提供 6 种类型', async () => ({
  ok: VIEW_TYPES.every((t) => createOptions.some((o) => o.type === t)),
  detail: createOptions.map((o) => o.type).join(','),
}));
await browser.shot('viewset-todo-create-panel', '新增视图面板（6 类型）');
// 关掉面板，后续 createViewType 从关闭态开始
await browser.clickSelector('[data-dataview-tab-add]', { settle: 260 });

// 创建 gallery
const created = await browser.createViewType('gallery', '验收画廊');
report.writeExtra('manage', { ...report.extra.manage, created });
await step(report, 'manage', '「+ 新增视图」可创建任意类型（待办 → 画廊）', async () => ({
  ok: created.ok,
  detail: created.ok ? `id=${created.id} active=${created.active}` : created.reason,
}));
const afterCreate = await browser.evaluate(TAB_INFO);
await step(report, 'manage', '创建后新视图出现在标签条', async () => ({
  ok: afterCreate.ids.length >= 2 && afterCreate.ids.some((id) => id === created.id),
  detail: `ids=[${afterCreate.ids.join(', ')}]`,
}));
await browser.reload();
await browser.openObject(OBJECTS[0]);
const afterReloadCreate = await browser.evaluate(TAB_INFO);
await step(report, 'manage', '新增视图刷新后持久化', async () => ({
  ok: created.ok && afterReloadCreate.ids.includes(created.id),
  detail: `afterReload=[${afterReloadCreate.ids.join(', ')}]`,
}));

// 重命名新视图
let renamedName = null;
if (created.ok) {
  const moreId = created.id;
  await browser.clickSelector(`[data-dataview-tab-more="${moreId}"]`, { settle: 260 });
  const menuOk = await browser.clickSelector('[data-tab-action="rename"]', { settle: 260 });
  if (menuOk) {
    await browser.setInput('[data-dataview-tab-rename]', '验收画廊改');
    await browser.evaluate(`(() => { const el = __q('[data-dataview-tab-rename]'); if (el) el.blur(); return true; })()`);
    await h.sleep(420);
  }
  const labels = await browser.evaluate(TAB_INFO);
  renamedName = labels.labels[labels.ids.indexOf(created.id)] ?? null;
  await step(report, 'manage', '新增视图可重命名', async () => ({
    ok: menuOk && renamedName === '验收画廊改',
    detail: `name=${renamedName}`,
  }));
  await browser.reload();
  await browser.openObject(OBJECTS[0]);
  const labels2 = await browser.evaluate(TAB_INFO);
  const name2 = labels2.labels[labels2.ids.indexOf(created.id)] ?? null;
  await step(report, 'manage', '重命名刷新后持久化', async () => ({
    ok: name2 === '验收画廊改',
    detail: `name=${name2}`,
  }));
}

// 删除新增视图
if (created.ok) {
  await browser.clickSelector(`[data-dataview-tab-more="${created.id}"]`, { settle: 260 });
  const delInfo = await browser.evaluate(
    `(() => { const b = __q('[data-tab-action="delete"]'); return b ? { found: true, disabled: b.disabled === true, title: b.getAttribute('title') || '' } : { found: false }; })()`
  );
  if (delInfo.found && !delInfo.disabled) await browser.clickSelector('[data-tab-action="delete"]', { settle: 620 });
  const afterDel = await browser.evaluate(TAB_INFO);
  await step(report, 'manage', '新增视图可删除', async () => ({
    ok: delInfo.found && !delInfo.disabled && !afterDel.ids.includes(created.id),
    detail: `deleteBtn=${JSON.stringify(delInfo)} ids=[${afterDel.ids.join(', ')}]`,
  }));
  await browser.reload();
  await browser.openObject(OBJECTS[0]);
  const afterDelReload = await browser.evaluate(TAB_INFO);
  await step(report, 'manage', '删除刷新后持久化', async () => ({
    ok: !afterDelReload.ids.includes(created.id),
    detail: `ids=[${afterDelReload.ids.join(', ')}]`,
  }));
}

// 默认视图删除 + 至少保留 1 个守卫
// 重置该对象视图为干净默认态后再测（避免前面创建/删除残留）
await metaPut('data_views_v2', { version: 2, views: {} });
await browser.evaluate(`(() => {
  for (const k of Object.keys(window.localStorage)) if (k.startsWith('shiguang_view_')) window.localStorage.removeItem(k);
  return true;
})()`);
await browser.reload();
await browser.openObject(OBJECTS[0]);
const cleanTabs = await browser.evaluate(TAB_INFO);
await step(report, 'manage', '待办干净默认态（删除守卫前置）', async () => ({
  ok: cleanTabs.ids.length === 1 && cleanTabs.ids[0] === 'table',
  detail: `ids=[${cleanTabs.ids.join(', ')}]`,
}));

// 在仅有 1 个视图时：删除按钮应禁用 + 提示至少保留 1 个
let lastGuard = { checked: false };
if (cleanTabs.ids.length >= 1) {
  const onlyId = cleanTabs.ids[0];
  await browser.clickSelector(`[data-dataview-tab-more="${onlyId}"]`, { settle: 260 });
  const delBtn = await browser.evaluate(`(() => {
    const b = __q('[data-tab-action="delete"]');
    if (!b) return { found: false };
    const wrap = b.closest('[data-dataview-tab-menu]');
    const hint = wrap ? (wrap.textContent || '') : '';
    return { found: true, disabled: b.disabled === true, title: b.getAttribute('title') || '', hint };
  })()`);
  lastGuard = { checked: true, onlyId, delBtn };
  report.writeExtra('manage', { ...report.extra.manage, lastGuard });
  await step(report, 'manage', '仅剩 1 个视图时删除按钮禁用 + 提示至少保留 1 个', async () => ({
    ok:
      delBtn.found &&
      delBtn.disabled === true &&
      /至少保留\s*1/.test(`${delBtn.title} ${delBtn.hint}`) === true,
    detail: `btn=${JSON.stringify(delBtn)}`,
  }));
  // 关闭菜单
  await browser.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
  await h.sleep(200);
}

// 先新增一个视图 → 默认视图应可删（删默认后仍 ≥1）
const extraCreated = await browser.createViewType('list', '验收列表');
const withTwo = await browser.evaluate(TAB_INFO);
if (!extraCreated.ok) report.fail('manage', '（前置）新增列表视图', extraCreated.reason);
if (withTwo.ids.includes('table') && withTwo.ids.length >= 2) {
  await browser.clickSelector('[data-dataview-tab-more="table"]', { settle: 260 });
  const delDefault = await browser.evaluate(
    `(() => { const b = __q('[data-tab-action="delete"]'); return b ? { found: true, disabled: b.disabled === true, title: b.getAttribute('title') || '' } : { found: false }; })()`
  );
  if (delDefault.found && !delDefault.disabled) await browser.clickSelector('[data-tab-action="delete"]', { settle: 640 });
  const afterDefaultDel = await browser.evaluate(TAB_INFO);
  await step(report, 'manage', '默认视图也可删除（删后仍 ≥1）', async () => ({
    ok: delDefault.found && !delDefault.disabled && !afterDefaultDel.ids.includes('table') && afterDefaultDel.ids.length >= 1,
    detail: `delBtn=${JSON.stringify(delDefault)} ids=[${afterDefaultDel.ids.join(', ')}]`,
  }));
  await browser.shot('viewset-todo-after-delete-default', '删除默认视图后（至少保留 1 个）');
  await browser.reload();
  await browser.openObject(OBJECTS[0]);
  const afterDefaultReload = await browser.evaluate(TAB_INFO);
  await step(report, 'manage', '默认视图删除刷新后持久化', async () => ({
    ok: !afterDefaultReload.ids.includes('table') && afterDefaultReload.ids.length >= 1,
    detail: `ids=[${afterDefaultReload.ids.join(', ')}]`,
  }));
} else {
  report.fail('manage', '默认视图也可删除（删后仍 ≥1）', `could not create second view: ids=[${withTwo.ids.join(', ')}]`);
}

// 无状态字段对象：board 置灰且有说明
await metaPut('data_views_v2', { version: 2, views: {} });
await browser.reload();
await browser.openObject(PLAIN_OBJECT);
await browser.clickSelector('[data-dataview-tab-add]', { settle: 340 });
const plainBoard = await browser.evaluate(`(() => {
  const b = __q('[data-create-view-type="board"]');
  if (!b) return { found: false };
  return {
    found: true,
    disabled: b.disabled === true || b.getAttribute('aria-disabled') === 'true',
    text: (b.textContent || '').trim().replace(/\\s+/g, ' '),
    title: b.getAttribute('title') || '',
  };
})()`);
await step(report, 'manage', '无状态字段对象：board 类型置灰且有说明', async () => ({
  ok: plainBoard.found && plainBoard.disabled && `${plainBoard.text} ${plainBoard.title}`.trim().length > 0,
  detail: JSON.stringify(plainBoard),
}));
await browser.shot('viewset-plaincustom-board-disabled', '纯文本清单：board 类型置灰 + 说明');

// ══ C. 旧持久化数据迁移 ═══════════════════════════════════════════════════════
const TODO = SPEC_URNS.todo;
const NOTE = SPEC_URNS.note;
const MEDIA = SPEC_URNS.media;

const pristine = (urn, id, type, name, extra = {}) => ({
  id,
  name,
  type,
  schemaUrn: urn,
  sort: [],
  filter: null,
  groupBy: null,
  fields: { order: [], hidden: [], widths: {} },
  density: 'default',
  cardSize: 'm',
  dateField: null,
  pageSize: 60,
  ...extra,
});

const legacyState = {
  version: 2,
  views: {
    [TODO]: [
      {
        ...pristine(TODO, 'table', 'table', '表格'),
        // 用户改过的 table：字段顺序 / 隐藏 / 宽度 / 排序 / 筛选
        fields: { order: ['title', 'priority', 'due_at', 'status', 'subtasks'], hidden: ['notes', 'updated_at'], widths: { title: 320 } },
        sort: [{ field: 'priority', direction: 'desc' }],
        filter: { combinator: 'and', conditions: [{ id: 'fc1', field: 'status', op: 'eq', value: 'open' }] },
        density: 'compact',
      },
      {
        ...pristine(TODO, 'board', 'board', '看板', { groupBy: 'status' }),
        // 用户改过的 board：折叠列 + 卡片尺寸
        collapsedColumns: ['done'],
        cardSize: 'l',
      },
      pristine(TODO, 'gallery', 'gallery', '画廊'),
      pristine(TODO, 'list', 'list', '列表'),
      pristine(TODO, 'feed', 'feed', '动态', { dateField: 'updated_at' }),
      pristine(TODO, 'timeline', 'timeline', '时间线', { dateField: 'due_at' }),
    ],
    [NOTE]: [
      pristine(NOTE, 'table', 'table', '表格'),
      pristine(NOTE, 'board', 'board', '看板', { groupBy: 'status' }),
      pristine(NOTE, 'gallery', 'gallery', '画廊'),
      pristine(NOTE, 'list', 'list', '列表'),
      pristine(NOTE, 'feed', 'feed', '动态', { dateField: 'updated_at' }),
      pristine(NOTE, 'timeline', 'timeline', '时间线', { dateField: 'updated_at' }),
    ],
    [MEDIA]: [
      pristine(MEDIA, 'table', 'table', '表格'),
      pristine(MEDIA, 'board', 'board', '看板', { groupBy: 'media_kind' }),
      pristine(MEDIA, 'gallery', 'gallery', '画廊'),
      pristine(MEDIA, 'list', 'list', '列表'),
      pristine(MEDIA, 'feed', 'feed', '动态', { dateField: 'captured_at' }),
      pristine(MEDIA, 'timeline', 'timeline', '时间线', { dateField: 'captured_at' }),
    ],
  },
};

// 预置旧偏好 localStorage：真实旧键（due/permission/中文笔记列键等）
await browser.navigate('viewset-legacy');
await browser.evaluate(`(() => {
  window.localStorage.clear();
  window.localStorage.setItem('shiguang_columns_todo', JSON.stringify({ order: ['title', 'priority', 'due', 'status', 'tags'], hidden: ['notes'] }));
  window.localStorage.setItem('shiguang_board_todo', JSON.stringify({ collapsedColumns: ['done'] }));
  window.localStorage.setItem('shiguang_sort_todo', 'priority');
  window.localStorage.setItem('shiguang_view_${TODO}', 'list');
  window.localStorage.setItem('shiguang_view_${NOTE}', 'card');
  window.localStorage.setItem('shiguang_view_${MEDIA}', 'grid');
  return true;
})()`);
await metaPut('data_views_v2', legacyState);
await metaPut('appflowy_views_v1', null);

// C1. 待办迁移
await browser.navigate('viewset-legacy-todo');
await browser.openObject(OBJECTS[0]);
const todoTabs = await browser.evaluate(TAB_INFO);
const todoMeta = await metaGet('data_views_v2');
const todoViews = todoMeta?.value?.views?.[TODO] ?? [];
const todoTable = todoViews.find((v) => v.id === 'table');
const todoBoard = todoViews.find((v) => v.id === 'board');
report.writeExtra('migration', { todoTabs, todoViewIds: todoViews.map((v) => v.id), todoTable, todoBoard });

await step(report, 'migration', '待办：旧 6 内置收敛为 table + 被改过的 board（其余不出现）', async () => ({
  ok:
    todoTabs.ids.includes('table') &&
    todoTabs.ids.includes('board') &&
    !todoTabs.ids.includes('gallery') &&
    !todoTabs.ids.includes('feed') &&
    !todoTabs.ids.includes('timeline'),
  detail: `tabs=[${todoTabs.ids.join(', ')}]`,
}));
await step(report, 'migration', '待办：未改内置视图不再作为标签出现（标签数 ≤ 2）', async () => ({
  ok: todoTabs.totalTabs <= 2,
  detail: `totalTabs=${todoTabs.totalTabs}`,
}));
await step(report, 'migration', '待办：旧 table 排序保留（priority desc）', async () => ({
  ok:
    JSON.stringify(todoTable?.sort ?? []) === JSON.stringify([{ field: 'priority', direction: 'desc' }]),
  detail: JSON.stringify(todoTable?.sort),
}));
await step(report, 'migration', '待办：旧 table 筛选保留（status=open）', async () => ({
  ok: todoTable?.filter?.conditions?.some((c) => c.field === 'status' && c.value === 'open') === true,
  detail: JSON.stringify(todoTable?.filter ?? null),
}));
await step(report, 'migration', '待办：旧 table 字段配置保留（order/widths/hidden）', async () => ({
  ok:
    todoTable?.fields?.widths?.title === 320 &&
    Array.isArray(todoTable?.fields?.order) &&
    todoTable.fields.order.includes('due_at') &&
    todoTable.fields.hidden.includes('notes'),
  detail: JSON.stringify(todoTable?.fields ?? null),
}));
await step(report, 'migration', '待办：被改过的 board 保留且折叠列不丢', async () => ({
  ok:
    todoTabs.ids.includes('board') &&
    JSON.stringify(todoBoard?.collapsedColumns ?? []) === JSON.stringify(['done']) &&
    todoBoard?.cardSize === 'l',
  detail: JSON.stringify({ collapsed: todoBoard?.collapsedColumns, cardSize: todoBoard?.cardSize }),
}));
// 旧列偏好（真实旧键 due）别名迁移后列顺序（先切到 table 视图读数）
if (todoTabs.ids.includes('table') && todoTabs.activeId !== 'table') {
  await browser.clickViewTab('table');
}
const todoHeaders = await browser.evaluate(`__qa('[data-dataview-header] th[data-column-key]').map((t) => t.getAttribute('data-column-key'))`);
report.writeExtra('migration', { ...report.extra.migration, todoHeaders });
await step(report, 'migration', '待办：旧 shiguang_columns_todo 真旧键 due→due_at 顺序保留（tags 可见）', async () => ({
  ok:
    todoHeaders[0] === 'title' &&
    todoHeaders.indexOf('priority') === 1 &&
    todoHeaders.includes('due_at') &&
    todoHeaders.includes('tags') &&
    !todoHeaders.includes('notes'),
  detail: `headers=[${todoHeaders.join(', ')}]`,
}));
await step(report, 'migration', '待办：旧 shiguang_view_todo=list 回退到默认视图（无未请求 list 标签）', async () => ({
  ok: todoTabs.activeId === 'table' && !todoTabs.ids.includes('list'),
  detail: `active=${todoTabs.activeId} ids=[${todoTabs.ids.join(', ')}]`,
}));
const delBoard = await (async () => {
  if (!todoTabs.ids.includes('board')) return { found: false };
  await browser.clickSelector('[data-dataview-tab-more="board"]', { settle: 260 });
  const btn = await browser.evaluate(
    `(() => { const b = __q('[data-tab-action="delete"]'); return b ? { found: true, disabled: b.disabled === true, title: b.getAttribute('title') || '' } : { found: false }; })()`
  );
  await browser.evaluate(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
  return btn;
})();
await step(report, 'migration', '待办：迁移保留的 board 视图可删除', async () => ({
  ok: delBoard.found && !delBoard.disabled,
  detail: JSON.stringify(delBoard),
}));
await browser.shot('viewset-todo-legacy-migrated', '待办旧 6 内置迁移后');

// C2. 笔记迁移（默认 list+gallery；旧 shiguang_view_note=card → gallery）
await browser.openObject(OBJECTS[3]); // 笔记
const noteTabs = await browser.evaluate(TAB_INFO);
report.writeExtra('migration', { ...report.extra.migration, noteTabs });
await step(report, 'migration', '笔记：旧 6 内置收敛为 list+gallery', async () => ({
  ok:
    noteTabs.ids.length === 2 &&
    noteTabs.ids.includes('list') &&
    noteTabs.ids.includes('gallery') &&
    !noteTabs.ids.includes('table') &&
    !noteTabs.ids.includes('board'),
  detail: `ids=[${noteTabs.ids.join(', ')}]`,
}));
await step(report, 'migration', '笔记：旧 shiguang_view_note=card → gallery', async () => ({
  ok: noteTabs.activeId === 'gallery',
  detail: `active=${noteTabs.activeId}`,
}));
await browser.shot('viewset-note-legacy-migrated', '笔记旧 6 内置迁移后（list+gallery）');

// C3. 视觉迁移（默认 gallery；旧 shiguang_view_media=grid → gallery）
await browser.openObject(OBJECTS[4]);
const mediaTabs = await browser.evaluate(TAB_INFO);
await step(report, 'migration', '视觉：旧 6 内置收敛为 gallery 且旧 grid→gallery', async () => ({
  ok: mediaTabs.ids.length === 1 && mediaTabs.ids[0] === 'gallery' && mediaTabs.activeId === 'gallery',
  detail: `ids=[${mediaTabs.ids.join(', ')}] active=${mediaTabs.activeId}`,
}));

// C4. 迁移结果幂等：刷新后重复加载不恢复多余默认视图
await browser.reload();
await browser.openObject(OBJECTS[0]);
const todoTabsAfterReload = await browser.evaluate(TAB_INFO);
const todoMetaAfterReload = await metaGet('data_views_v2');
report.writeExtra('migration', { ...report.extra.migration, todoTabsAfterReload });
const reloadViews = todoMetaAfterReload?.value?.views?.[TODO] ?? [];
await step(report, 'migration', '迁移幂等：刷新后待办视图收敛结果保持', async () => ({
  ok:
    todoTabsAfterReload.ids.length <= 2 &&
    todoTabsAfterReload.ids.includes('table') &&
    !todoTabsAfterReload.ids.includes('gallery') &&
    reloadViews.filter((v) => ['gallery', 'feed', 'timeline'].includes(v.id)).length === 0,
  detail: `tabs=[${todoTabsAfterReload.ids.join(', ')}] stored=[${reloadViews.map((v) => v.id).join(', ')}]`,
}));

await browser.shot('viewset-final', '迁移幂等复查');
const summary = await h.finish();
process.exitCode = summary.fail > 0 && !h.failBaseline ? 1 : 0;
