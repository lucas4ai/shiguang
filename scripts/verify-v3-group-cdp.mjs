/**
 * Item 147 验收基线 · 脚本 3：分组生效（verify-v3-group-cdp.mjs）。
 *
 * 冻结断言（审计 §3 + design.md §24.3/§24.8 目标口径）：
 *  A. 可分组对象 × table/list/gallery：设 groupBy 后出现分组头，组数正确、组内行数 = 对应数据、
 *     组头计数正确；只读对象（账单/日程/联系人/自定义/视觉 media_kind）分组控件不被
 *     writable:false 禁用。
 *  B. 分组折叠：点击分组头折叠/展开（button[data-group-toggle] + aria-expanded 切换、行隐藏/出现），
 *     刷新后折叠状态持久化。
 *  C. 移动端 390×844：表格卡片降级也分组（组头 + 每组件数正确）。
 *  D. 不支持分组的视图（feed / timeline）：分组控件为「禁用 + 可见说明」或已真正支持分组
 *     （二选一，按冻结口径）。
 *
 * 用法：node scripts/verify-v3-group-cdp.mjs [--fail-baseline]
 */
import { createHarness, step } from './acceptance/harness.mjs';
import { OBJECTS, DOM_CONTRACT } from './acceptance/contract.mjs';

const h = await createHarness({
  key: 'group',
  accKey: 'acc147-group',
  outDir: 'docs/design/ui-item147-baseline-shots/group',
});
const { browser, report } = h;

const byKey = Object.fromEntries(OBJECTS.map((o) => [o.key, o]));

const READ_GROUPS = `(scopeSel) => {
  const scope = scopeSel ? __q(scopeSel) : __ap();
  if (!scope) return { found: false, groups: [], loose: 0 };
  const headers = [...scope.querySelectorAll('[data-dataview-group-row],[data-dataview-group-header]')];
  const items = [...scope.querySelectorAll('[data-dataview-row],[data-list-row],[data-gallery-card]')];
  const seq = [...scope.querySelectorAll(
    '[data-dataview-group-row],[data-dataview-group-header],[data-dataview-row],[data-list-row],[data-gallery-card]'
  )].filter((el) => __vis(el));
  const groups = [];
  let cur = null;
  let loose = 0;
  for (const el of seq) {
    const hv = el.getAttribute('data-dataview-group-row') ?? el.getAttribute('data-dataview-group-header');
    if (hv !== null) {
      const toggle = el.querySelector('[data-group-toggle]') || el.querySelector('button[aria-expanded]');
      const text = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      const m = text.match(/(\\d+)\\s*$/);
      cur = {
        value: hv,
        text,
        countText: m ? Number(m[1]) : null,
        toggle: Boolean(toggle),
        expanded: toggle ? toggle.getAttribute('aria-expanded') : null,
        rows: 0,
      };
      groups.push(cur);
    } else if (cur) {
      cur.rows += 1;
    } else {
      loose += 1;
    }
  }
  return { found: true, groups, loose, headerCount: headers.length, itemCount: items.length };
}`;

async function ensureView(viewType, viewName) {
  const tabs = await browser.evaluate(`__qa('[data-dataview-tab]').map((t) => t.getAttribute('data-dataview-tab'))`);
  const existing = await browser.evaluate(`(() => {
    const t = __qa('[data-dataview-tab]').find((e) => e.getAttribute('data-view-type') === ${JSON.stringify(viewType)});
    return t ? t.getAttribute('data-dataview-tab') : null;
  })()`);
  if (existing) {
    await browser.clickViewTab(existing);
    return { ok: true, id: existing, created: false };
  }
  const created = await browser.createViewType(viewType, viewName ?? `验收${viewType}`);
  return { ok: created.ok, id: created.id, created: true, reason: created.reason, tabs };
}

async function readGroupControl() {
  return browser.evaluate(`(() => {
    const sel = __q('[data-dataview-group]');
    if (!sel) return { found: false };
    const wrap = sel.closest('[data-dataview-group-wrap]') || sel.parentElement;
    const toolbar = __q('[data-dataview-toolbar-wrap]');
    const hintEl = toolbar ? toolbar.querySelector('[data-dataview-group-hint]') : null;
    const visibleHintText = hintEl && __vis(hintEl) ? (hintEl.textContent || '').trim() : '';
    const toolbarText = toolbar ? (toolbar.textContent || '').replace(/\\s+/g, ' ').trim() : '';
    return {
      found: true,
      disabled: sel.disabled === true,
      options: [...sel.options].map((o) => o.value),
      value: sel.value,
      title: wrap ? wrap.getAttribute('title') || '' : '',
      hintText: visibleHintText,
      toolbarTextHasGroupHint: /分组.*(不支持|禁用)|不支持分组|仅时间线|泳道/.test(toolbarText),
      disabledCls: wrap ? wrap.className.includes('cursor-not-allowed') || wrap.className.includes('opacity-40') : false,
    };
  })()`);
}

async function setGroup(field) {
  return browser.setSelect('[data-dataview-group]', field);
}

/** 期望分组（来自 seed 数据）。 */
const MATRIX = [
  { object: 'todo', view: 'table', field: 'status', expect: { open: 2, in_progress: 1, done: 1, cancelled: 1 } },
  { object: 'todo', view: 'table', field: 'priority', expect: { high: 1, medium: 2, low: 2 } },
  { object: 'todo', view: 'list', field: 'status', expect: { open: 2, in_progress: 1, done: 1, cancelled: 1 } },
  { object: 'todo', view: 'gallery', field: 'status', expect: { open: 2, in_progress: 1, done: 1, cancelled: 1 } },
  { object: 'bill', view: 'table', field: 'billing_cycle', expect: { monthly: 2, yearly: 1, quarterly: 1 } },
  { object: 'bill', view: 'table', field: 'status', expect: { unpaid: 2, paid: 1, cancelled: 1 } },
  { object: 'media', view: 'gallery', field: 'review', expect: { unreviewed: 2, reviewed: 1 } },
  { object: 'media', view: 'gallery', field: 'media_kind', expect: null },
  { object: 'media', view: 'table', field: 'review', expect: { unreviewed: 2, reviewed: 1 } },
  { object: 'contact', view: 'table', field: 'category', expect: { 同事: 1, 朋友: 2 } },
  { object: 'contact', view: 'table', field: 'status', expect: { active: 2, archived: 1 } },
  { object: 'custom', view: 'table', field: 'genre', expect: { 技术: 1, 小说: 1 } },
  { object: 'event', view: 'table', field: 'time_bucket', expect: { today: 1, upcoming: 1, past: 1 } },
  { object: 'event', view: 'table', field: 'status', expect: { scheduled: 2, done: 1 } },
  { object: 'event', view: 'table', field: 'priority', expect: { high: 1, medium: 1, low: 1 } },
  { object: 'task', view: 'table', field: 'status', expect: { awaiting_approval: 1, completed: 1, failed: 1 } },
  { object: 'idea', view: 'table', field: 'status', expect: { spark: 1, growing: 1, ready: 1 } },
  { object: 'note', view: 'list', field: 'status', expect: { published: 2, draft: 1 } },
  { object: 'clip', view: 'table', field: 'review', expect: { unreviewed: 2, reviewed: 1 } },
];

report.writeExtra('matrix', {});

for (const cell of MATRIX) {
  const object = byKey[cell.object];
  const group = 'group';
  const label = `${object.label}/${cell.view}/${cell.field}`;
  const opened = await browser.openObject(object);
  if (opened !== 'clicked') {
    report.fail(group, `${label}：打开对象页`, `nav ${opened}`);
    continue;
  }
  const view = await ensureView(cell.view, `验收${cell.view}`);
  if (!view.ok) {
    report.fail(group, `${label}：${cell.view} 视图可用`, view.reason ?? 'view create failed');
    continue;
  }
  const control = await readGroupControl();
  await step(report, group, `${label}：分组控件可用（不被 writable:false 禁用）`, async () => ({
    ok: control.found && !control.disabled && control.options.includes(cell.field),
    detail: `disabled=${control.disabled} options=[${(control.options ?? []).join(',')}] title=${control.title}`,
  }));
  if (!control.found || control.disabled) {
    report.writeExtra('matrix', { ...report.extra.matrix, [label]: { control, groups: null } });
    continue;
  }
  if (!control.options.includes(cell.field)) {
    report.writeExtra('matrix', { ...report.extra.matrix, [label]: { control, groups: null } });
    continue;
  }
  await setGroup(cell.field);
  await h.sleep(460);
  const data = await browser.evaluate(`(${READ_GROUPS})(null)`);
  report.writeExtra('matrix', { ...report.extra.matrix, [label]: { control, groups: data.groups } });

  const foundValues = (data.groups ?? []).map((g) => g.value);
  const expectValues = cell.expect ? Object.keys(cell.expect) : null;
  await step(report, group, `${label}：出现分组头且分组齐全`, async () => ({
    ok:
      data.groups.length > 0 &&
      (expectValues ? expectValues.every((v) => foundValues.includes(v)) : data.groups.length >= 2),
    detail: `groups=[${foundValues.join(', ')}] expected=[${(expectValues ?? ['(any>=2)']).join(', ')}]`,
  }));
  if (cell.expect) {
    const countMismatch = data.groups
      .filter((g) => cell.expect[g.value] !== undefined)
      .map((g) => ({ value: g.value, rows: g.rows, expect: cell.expect[g.value], countText: g.countText }))
      .filter((x) => x.rows !== x.expect || x.countText !== x.expect);
    await step(report, group, `${label}：组内行数 = 对应数据 & 组头计数正确`, async () => ({
      ok: data.groups.length > 0 && countMismatch.length === 0,
      detail: countMismatch.length
        ? JSON.stringify(countMismatch)
        : data.groups.map((g) => `${g.value}:${g.rows}${g.countText !== null ? `/${g.countText}` : ''}`).join(' '),
    }));
  }
  await browser.shot(`group-${cell.object}-${cell.view}-${cell.field}`, `${label} 分组`);
}

// ══ B. 折叠 / 展开 / 持久化 ═══════════════════════════════════════════════════
const todo = byKey.todo;
await browser.openObject(todo);
const tableView = await ensureView('table', '验收table');
if (tableView.ok) await browser.clickViewTab(tableView.id);
await setGroup('status');
await h.sleep(460);

const before = await browser.evaluate(`(${READ_GROUPS})(null)`);
const openGroup = before.groups.find((g) => g.value === 'open');
await step(report, 'collapse', '分组头提供折叠按钮 [data-group-toggle]（含 aria-expanded）', async () => ({
  ok: Boolean(openGroup?.toggle) && openGroup?.expanded === 'true',
  detail: JSON.stringify(openGroup ?? null),
}));

let collapsedOk = false;
if (openGroup?.toggle) {
  await browser.clickSelector('[data-dataview-group-row="open"] [data-group-toggle], [data-dataview-group-header="open"] [data-group-toggle]', { settle: 420 }).catch(() => false);
  const afterCollapse = await browser.evaluate(`(${READ_GROUPS})(null)`);
  const openAfter = afterCollapse.groups.find((g) => g.value === 'open');
  const totalBefore = before.groups.reduce((s, g) => s + g.rows, 0);
  const totalAfter = afterCollapse.groups.reduce((s, g) => s + g.rows, 0);
  collapsedOk = openAfter?.expanded === 'false' && totalAfter === totalBefore - openGroup.rows;
  await step(report, 'collapse', '点击分组头折叠（aria-expanded→false，组内行隐藏）', async () => ({
    ok: collapsedOk,
    detail: `expanded=${openAfter?.expanded} rows ${totalBefore}→${totalAfter} (open 组=${openGroup.rows})`,
  }));
  await browser.shot('group-todo-collapsed', '待办表格：分组折叠');

  // 刷新后折叠状态持久化
  await browser.reload();
  await browser.openObject(todo);
  const afterReload = await browser.evaluate(`(${READ_GROUPS})(null)`);
  const openReload = afterReload.groups.find((g) => g.value === 'open');
  const totalReload = afterReload.groups.reduce((s, g) => s + g.rows, 0);
  await step(report, 'collapse', '折叠状态刷新后持久化（aria-expanded=false + 行仍隐藏）', async () => ({
    ok: openReload?.expanded === 'false' && totalReload === totalBefore - openGroup.rows,
    detail: `expanded=${openReload?.expanded} totalRows=${totalReload} expected=${totalBefore - openGroup.rows}`,
  }));

  // 再次点击展开
  if (openReload?.toggle) {
    await browser.clickSelector('[data-dataview-group-row="open"] [data-group-toggle], [data-dataview-group-header="open"] [data-group-toggle]', { settle: 420 }).catch(() => false);
    const afterExpand = await browser.evaluate(`(${READ_GROUPS})(null)`);
    const openExpanded = afterExpand.groups.find((g) => g.value === 'open');
    const totalExpanded = afterExpand.groups.reduce((s, g) => s + g.rows, 0);
    await step(report, 'collapse', '再次点击展开（aria-expanded→true，行恢复）', async () => ({
      ok: openExpanded?.expanded === 'true' && totalExpanded === totalBefore,
      detail: `expanded=${openExpanded?.expanded} totalRows=${totalExpanded}`,
    }));
  }
} else {
  report.fail('collapse', '点击分组头折叠（aria-expanded→false，组内行隐藏）', 'no toggle button');
  report.fail('collapse', '折叠状态刷新后持久化（aria-expanded=false + 行仍隐藏）', 'no toggle button');
}

// 读屏 / 分组头 aria
await step(report, 'collapse', '分组行可键盘/语义操作（button + aria-expanded）', async () => {
  const sem = await browser.evaluate(`(() => {
    const row = __q('[data-dataview-group-row]');
    if (!row) return { found: false };
    const btn = row.querySelector('button');
    return { found: true, tag: btn ? btn.tagName : null, ariaExpanded: btn ? btn.getAttribute('aria-expanded') : null };
  })()`);
  return { ok: sem.found && sem.tag === 'BUTTON' && sem.ariaExpanded !== null, detail: JSON.stringify(sem) };
});

// ══ C. 移动端 390×844 表格卡片分组 ════════════════════════════════════════════
await browser.setViewport(390, 844, true);
await browser.reload();
await browser.openObjectMobile(todo);
const mobileState = await browser.evaluate(`(() => {
  const cards = __q('[data-dataview-table-cards]');
  const grid = __q('[data-dataview-table-grid]');
  return {
    cardsVisible: Boolean(cards && __vis(cards)),
    gridVisible: Boolean(grid && __vis(grid)),
  };
})()`);
const mobileGroups = await browser.evaluate(`(${READ_GROUPS})('[data-dataview-table-cards]')`);
await step(report, 'mobile', '390×844 表格降级为卡片且卡片按分组渲染', async () => ({
  ok: mobileState.cardsVisible && !mobileState.gridVisible && mobileGroups.groups.length >= 2,
  detail: `cards=${mobileState.cardsVisible} grid=${mobileState.gridVisible} groups=[${mobileGroups.groups.map((g) => `${g.value}:${g.rows}`).join(' ')}] loose=${mobileGroups.loose}`,
}));
await step(report, 'mobile', '移动卡片分组：组头 + 组内卡片数正确（open=2）', async () => {
  const open = mobileGroups.groups.find((g) => g.value === 'open');
  return {
    ok: Boolean(open) && open.rows === 2 && mobileGroups.loose === 0,
    detail: JSON.stringify(mobileGroups.groups.map((g) => ({ v: g.value, rows: g.rows, text: g.text }))) + ` loose=${mobileGroups.loose}`,
  };
});
await browser.shot('group-mobile-todo-cards', '390×844 待办卡片分组');
await browser.setViewport(1440, 900, false);

// ══ D. feed / timeline 分组控件口径 ═══════════════════════════════════════════
await browser.navigate('group-feed-timeline');
for (const viewType of ['feed', 'timeline']) {
  const object = byKey.todo;
  await browser.openObject(object);
  const view = await ensureView(viewType, `验收${viewType}`);
  if (!view.ok) {
    report.fail('unsupported', `待办/${viewType}：视图可创建（验收前置）`, view.reason ?? 'create failed');
    continue;
  }
  const control = await readGroupControl();
  let supported = false;
  if (control.found && !control.disabled) {
    await setGroup('status');
    await h.sleep(460);
    const data = await browser.evaluate(`(${READ_GROUPS})(null)`);
    supported = data.groups.length > 0;
  }
  const disabledWithHint =
    control.found &&
    control.disabled &&
    (Boolean(control.hintText) || control.toolbarTextHasGroupHint === true) &&
    /不支持分组|不支持|仅.*泳道|分组不可用/.test(`${control.hintText} ${control.title}`) ;
  const disabledWithVisibleHint = disabledWithHint || (control.found && control.disabled && control.toolbarTextHasGroupHint === true);
  await step(report, 'unsupported', `待办/${viewType}：分组控件禁用 + 可见说明，或已支持分组`, async () => ({
    ok: supported || disabledWithVisibleHint,
    detail: JSON.stringify({
      supported,
      disabled: control.disabled,
      hintText: control.hintText,
      title: control.title,
      toolbarTextHasGroupHint: control.toolbarTextHasGroupHint,
    }),
  }));
  await browser.shot(`group-todo-${viewType}`, `待办 ${viewType} 分组控件口径`);
}

const summary = await h.finish();
process.exitCode = summary.fail > 0 && !h.failBaseline ? 1 : 0;
