/**
 * Item 147 验收基线 · 脚本 2：字段完整性与搜索（verify-v3-fields-cdp.mjs）。
 *
 * 冻结断言（审计 §2.2 对照表 + `git show 1fa6bba` 旧实现 + 目标恢复清单，见 contract.FIELD_CONTRACT）：
 *  A. 每对象（9 内置 + 自定义）：字段配置面板（全字段列表）∪ 表格列（全展开）∪ 筛选字段
 *     覆盖 FIELD_CONTRACT；每项标明出口（config/table/filter/any）；派生筛选项选项正确
 *     （待办 overdue 3 态、日程 time_bucket 3 态）；自定义非 string array 列可读不丢。
 *  B. defaultHidden 不得隐藏 owner 点名可见字段（contract defaultVisible）。
 *  C. 搜索命中：任务产物名 / 日志 / 权限；剪藏第 2–10 个 key_point；视觉 payload.text；
 *     自定义数字 / 布尔 / 枚举 / 日期 / 非 string array；账单 billing_cycle 中文「每月」。
 *  D. 旧偏好键别名迁移：真实旧键写 localStorage（task permission/updated、bill cycle/due、
 *     idea summary/trigger/updated）→ 列顺序保留；旧筛选键别名（permission→permission_scope）
 *     在 v2 迁移后保留并生效。
 *
 * 用法：node scripts/verify-v3-fields-cdp.mjs [--fail-baseline]
 */
import { createHarness, step } from './acceptance/harness.mjs';
import { OBJECTS, FIELD_CONTRACT, SPEC_URNS } from './acceptance/contract.mjs';

const h = await createHarness({
  key: 'fields',
  accKey: 'acc147-fields',
  outDir: 'docs/design/ui-item147-baseline-shots/fields',
});
const { browser, report, baseUrl } = h;

async function metaPut(key, value) {
  const res = await fetch(`${baseUrl}/api/repo/meta/${key}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ value }),
  });
  if (!res.ok) throw new Error(`PUT meta ${key} ${res.status}`);
}
async function metaGet(key) {
  const res = await fetch(`${baseUrl}/api/repo/meta/${key}`);
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

const READ_CONFIG = `(() => {
  const rows = __qa('[data-field-config-row]');
  return rows.map((r) => {
    const key = r.getAttribute('data-field-config-row');
    const cb = __q('[data-field-visible="' + key + '"]');
    return { key, checked: cb ? cb.checked === true : null };
  });
})()`;

const READ_HEADERS = `__qa('[data-dataview-header] th[data-column-key]').map((t) => t.getAttribute('data-column-key'))`;

const READ_FILTERS = `(() => {
  const sel = __q('[data-filter-field="0"]');
  if (!sel) return { found: false, keys: [], groups: {} };
  const groups = {};
  for (const opt of [...sel.options]) {
    const g = opt.parentElement && opt.parentElement.tagName === 'OPTGROUP' ? opt.parentElement.getAttribute('label') || '' : '';
    (groups[g] ??= []).push(opt.value);
  }
  return { found: true, keys: [...sel.options].map((o) => o.value), groups };
})()`;

const openFields = async () => {
  const panel = await browser.evaluate(`Boolean(__q('[data-dataview-field-config]'))`);
  if (!panel) await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 340 });
};
const closeFields = async () => {
  const panel = await browser.evaluate(`Boolean(__q('[data-dataview-field-config]'))`);
  if (panel) await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 260 });
};
const openFilters = async () => {
  const panel = await browser.evaluate(`Boolean(__q('[data-dataview-filter-panel]'))`);
  if (!panel) await browser.clickSelector('[data-dataview-toolbar-btn="filter"]', { settle: 340 });
  const hasCond = await browser.evaluate(`Boolean(__q('[data-filter-field="0"]'))`);
  if (!hasCond) await browser.clickSelector('[data-filter-add]', { settle: 360 });
};
const closeFilters = async () => {
  const panel = await browser.evaluate(`Boolean(__q('[data-dataview-filter-panel]'))`);
  if (panel) await browser.clickSelector('[data-dataview-toolbar-btn="filter"]', { settle: 260 });
};

const enableAllFields = async () => {
  for (let i = 0; i < 40; i += 1) {
    const clicked = await browser.evaluate(`(() => {
      const cb = __qa('[data-field-visible]').find((el) => !el.disabled && !el.checked);
      if (!cb) return false;
      cb.click();
      return true;
    })()`);
    if (!clicked) break;
    await h.sleep(140);
  }
  await h.sleep(360);
};

report.writeExtra('fieldsByObject', {});
report.writeExtra('search', {});
report.writeExtra('aliases', {});

// ══ A + B. 字段清单 / 默认可见 / 各出口 ══════════════════════════════════════
for (const object of OBJECTS) {
  const group = 'fields';
  const contract = FIELD_CONTRACT[object.key];
  const opened = await browser.openObject(object);
  if (opened !== 'clicked') {
    report.fail(group, `${object.label}：打开对象页`, `nav ${opened}`);
    continue;
  }

  // B. 默认视图下字段配置的默认可见性
  await openFields();
  const defaultConfig = await browser.evaluate(READ_CONFIG);
  await closeFields();
  const defaultChecked = Object.fromEntries(defaultConfig.map((r) => [r.key, r.checked]));
  const missingDefaultVisible = contract.fields
    .filter((f) => f.defaultVisible === true)
    .filter((f) => defaultChecked[f.key] !== true)
    .map((f) => f.key);
  await step(report, group, `${object.label}：defaultHidden 不隐藏 owner 点名可见字段`, async () => ({
    ok: defaultConfig.length > 0 && missingDefaultVisible.length === 0,
    detail: missingDefaultVisible.length
      ? `hidden/missing=[${missingDefaultVisible.join(', ')}] configKeys=[${defaultConfig.map((r) => r.key).join(', ')}]`
      : `checked=${defaultConfig.filter((r) => r.checked).map((r) => r.key).join(',')}`,
  }));

  // 表格视图：不存在则通过「+ 新增视图」创建
  let tabs = await browser.evaluate(`__qa('[data-dataview-tab]').map((t) => t.getAttribute('data-dataview-tab'))`);
  if (!tabs.includes('table')) {
    const created = await browser.createViewType('table', '验收表格');
    if (!created.ok) report.fail(group, `${object.label}：表格视图可用（+新增视图 table）`, created.reason);
    tabs = await browser.evaluate(`__qa('[data-dataview-tab]').map((t) => t.getAttribute('data-dataview-tab'))`);
  }
  if (tabs.includes('table')) await browser.clickViewTab('table');

  // 字段配置全字段列表 + 全展开
  await openFields();
  const configRows = await browser.evaluate(READ_CONFIG);
  await enableAllFields();
  const configAfter = await browser.evaluate(READ_CONFIG);
  await closeFields();
  const headers = await browser.evaluate(READ_HEADERS);
  await browser.shot(`fields-${object.key}-all-visible`, `${object.label} 字段配置全展开表格`);

  // 筛选字段
  await openFilters();
  const filterInfo = await browser.evaluate(READ_FILTERS);
  await closeFilters();

  const configKeys = configRows.map((r) => r.key);
  const filterKeys = filterInfo.keys ?? [];
  const reachable = (outlet) => {
    if (outlet === 'config') return (k) => configKeys.includes(k) && headers.includes(k);
    if (outlet === 'filter') return (k) => filterKeys.includes(k);
    return (k) => configKeys.includes(k) || filterKeys.includes(k);
  };
  const fieldResults = contract.fields.map((f) => {
    const outlet = Array.isArray(f.outlets) ? f.outlets[0] : f.outlets;
    const test = reachable(outlet);
    const inConfig = configKeys.includes(f.key);
    const inTable = headers.includes(f.key);
    const inFilter = filterKeys.includes(f.key);
    const ok = Array.isArray(f.outlets)
      ? f.outlets.some((o) => reachable(o)(f.key))
      : test(f.key);
    return { key: f.key, outlet, ok, inConfig, inTable, inFilter };
  });
  const missing = fieldResults.filter((r) => !r.ok);
  report.writeExtra('fieldsByObject', {
    ...report.extra.fieldsByObject,
    [object.key]: {
      configKeys,
      headers,
      filterKeys,
      allEnabled: configAfter.every((r) => r.checked !== false),
      missing,
    },
  });
  await step(report, group, `${object.label}：字段清单可达（config/table/filter 出口 ⊇ 契约）`, async () => ({
    ok: configRows.length > 0 && missing.length === 0,
    detail: missing.length
      ? `missing=[${missing.map((m) => `${m.key}(${m.outlet})`).join(', ')}] config=[${configKeys.join(',')}] filter=[${filterKeys.join(',')}]`
      : `${fieldResults.length} 项全部可达`,
  }));

  // 派生筛选项
  for (const derived of contract.derivedFilters ?? []) {
    const hasDerived = filterKeys.includes(derived.key);
    let optionsOk = hasDerived;
    let optionDetail = hasDerived ? derived.key : `missing ${derived.key}`;
    if (derived.expectOptions && hasDerived) {
      await browser.clickSelector('[data-dataview-toolbar-btn="filter"]', { settle: 320 });
      const panelOpen = await browser.evaluate(`Boolean(__q('[data-dataview-filter-panel]'))`);
      if (!panelOpen) await browser.clickSelector('[data-dataview-toolbar-btn="filter"]', { settle: 340 });
      if (!(await browser.evaluate(`Boolean(__q('[data-filter-field="0"]'))`))) {
        await browser.clickSelector('[data-filter-add]', { settle: 360 });
      }
      await browser.evaluate(`(() => {
        const sel = __q('[data-filter-field="0"]');
        if (!sel) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, ${JSON.stringify(derived.key)});
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await h.sleep(520);
      const opts = await browser.evaluate(`(() => {
        const selects = __qa('[data-dataview-filter-panel] select');
        const valueSel = selects.find((s2) => /取值$/.test(s2.getAttribute('aria-label') || '')) || selects[selects.length - 1];
        return valueSel ? [...valueSel.options].map((o) => o.value).filter(Boolean) : [];
      })()`);
      optionsOk = derived.expectOptions.every((v) => opts.includes(v));
      optionDetail = `opts=[${opts.join(', ')}] expected=[${derived.expectOptions.join(', ')}]`;
      await browser.evaluate(`(() => { const b = __q('[data-filter-remove="0"]'); if (b) b.click(); return true; })()`);
      await h.sleep(260);
      await closeFilters();
    }
    await step(report, group, `${object.label}：派生筛选项「${derived.key}」可用${derived.expectOptions ? '且选项完整' : ''}`, async () => ({
      ok: hasDerived && optionsOk,
      detail: optionDetail,
    }));
  }

  // 自定义：非 string array 字段列可读（不丢、不 [object Object]）
  if (contract.nonStringArrayField) {
    const key = contract.nonStringArrayField;
    const cell = await browser.evaluate(`(() => {
      const td = __q('td[data-cell-key="${key}"]');
      if (!td) return { found: false };
      return { found: true, text: (td.textContent || '').trim().slice(0, 40) };
    })()`);
    await step(report, group, `${object.label}：非 string array 字段「${key}」保留为可读列`, async () => ({
      ok:
        headers.includes(key) &&
        cell.found &&
        cell.text !== '' &&
        cell.text !== '—' &&
        !cell.text.includes('[object Object]'),
      detail: JSON.stringify({ inHeaders: headers.includes(key), cell }),
    }));
  }
}

// ══ C. 搜索命中矩阵 ═══════════════════════════════════════════════════════════
async function searchRows(object, query) {
  const opened = await browser.openObject(object);
  if (opened !== 'clicked') return { opened, count: -1 };
  let tabs = await browser.evaluate(`__qa('[data-dataview-tab]').map((t) => t.getAttribute('data-dataview-tab'))`);
  if (!tabs.includes('table')) {
    await browser.createViewType('table', '验收表格');
  }
  const el = await browser.setInput('[data-dataview-search]', query);
  if (!el) return { opened, count: -2 };
  await h.sleep(460);
  const count = await browser.evaluate(`__qa('[data-dataview-row]').length`);
  const texts = await browser.evaluate(
    `__qa('[data-dataview-row]').slice(0, 3).map((r) => (r.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60))`
  );
  await browser.setInput('[data-dataview-search]', '');
  await h.sleep(260);
  return { opened, count, texts };
}

const searchCases = [
  { object: OBJECTS[0], group: 'search', label: '待办：标题搜索命中', query: '整理默认视图集合', min: 1 },
  { object: OBJECTS[1], group: 'search', label: '任务：产物名「设计稿输出-终版」命中', query: '设计稿输出-终版', min: 1 },
  { object: OBJECTS[1], group: 'search', label: '任务：日志「读取字段契约」命中', query: '读取字段契约', min: 1 },
  { object: OBJECTS[1], group: 'search', label: '任务：权限 local_write 命中', query: 'local_write', min: 1 },
  { object: OBJECTS[8], group: 'search', label: '剪藏：第 2 个 key_point 命中', query: 'alpha-keypoint-02', min: 1 },
  { object: OBJECTS[8], group: 'search', label: '剪藏：第 10 个 key_point 命中', query: 'iota-keypoint-10', min: 1 },
  { object: OBJECTS[4], group: 'search', label: '视觉：payload.text 命中', query: 'payload-text-needle', min: 1 },
  { object: OBJECTS[5], group: 'search', label: '账单：billing_cycle 中文「每月」命中', query: '每月', min: 1 },
  { object: OBJECTS[9], group: 'search', label: '自定义：数字 4.5 命中', query: '4.5', min: 1 },
  { object: OBJECTS[9], group: 'search', label: '自定义：布尔关键字「是」命中', query: '是', min: 1 },
  { object: OBJECTS[9], group: 'search', label: '自定义：枚举「技术」命中', query: '技术', min: 1 },
  { object: OBJECTS[9], group: 'search', label: '自定义：日期 03-15 命中', query: '03-15', min: 1 },
  { object: OBJECTS[9], group: 'search', label: '自定义：非 string array 元素 22 命中', query: '22', min: 1 },
  { object: OBJECTS[0], group: 'search', label: '待办：备注 notes 命中', query: '逾期红', min: 1 },
  { object: OBJECTS[6], group: 'search', label: '日程：备注 notes/content 命中', query: '时间桶分组今天', min: 1 },
  { object: OBJECTS[3], group: 'search', label: '笔记：aliases 中文命中', query: '排版样本', min: 1 },
  { object: OBJECTS[2], group: 'search', label: '灵感：触发场景命中', query: 'owner 五次反馈', min: 1 },
  { object: OBJECTS[7], group: 'search', label: '联系人：组织搜索命中', query: '拾光实验室', min: 1 },
];

for (const c of searchCases) {
  const res = await searchRows(c.object, c.query);
  await step(report, c.group, c.label, async () => ({
    ok: res.count >= c.min,
    detail: `count=${res.count}${res.count === 0 ? ` query=${c.query}` : ''}${res.count < 0 ? ` err=${res.opened}` : ''}`,
  }));
  report.writeExtra('search', { ...report.extra.search, [c.label]: res });
}

// 搜索后再截一张任务搜索命中图
await browser.openObject(OBJECTS[1]);
await browser.setInput('[data-dataview-search]', '设计稿输出-终版');
await h.sleep(460);
await browser.shot('fields-task-search-artifact', '任务搜索产物名命中（目标态）');
await browser.setInput('[data-dataview-search]', '');
await h.sleep(200);

// ══ D. 旧偏好键别名迁移 ═══════════════════════════════════════════════════════
// D1. 真实旧列键 → 别名 → 列顺序保留
await metaPut('data_views_v2', { version: 2, views: {} });
await browser.navigate('fields-alias');
await browser.evaluate(`(() => {
  window.localStorage.clear();
  window.localStorage.setItem('shiguang_columns_task', JSON.stringify({ order: ['title', 'permission', 'artifacts', 'logs', 'content', 'updated'], hidden: ['summary'] }));
  window.localStorage.setItem('shiguang_columns_bill', JSON.stringify({ order: ['title', 'status', 'amount', 'cycle', 'account', 'due'], hidden: [] }));
  window.localStorage.setItem('shiguang_columns_idea', JSON.stringify({ order: ['title', 'status', 'trigger', 'summary', 'updated'], hidden: [] }));
  return true;
})()`);
await browser.reload();

const aliasCases = [
  {
    object: OBJECTS[1],
    oldKey: 'shiguang_columns_task',
    expectOrder: ['title', 'permission_scope', 'artifacts', 'logs', 'content', 'updated_at'],
    expectHidden: ['summary'],
  },
  {
    object: OBJECTS[5],
    oldKey: 'shiguang_columns_bill',
    expectOrder: ['title', 'status', 'amount', 'billing_cycle', 'account', 'due_at'],
    expectHidden: [],
  },
  {
    object: OBJECTS[2],
    oldKey: 'shiguang_columns_idea',
    expectOrder: ['title', 'status', 'trigger_context', 'content', 'updated_at'],
    expectHidden: [],
  },
];
for (const c of aliasCases) {
  await browser.openObject(c.object);
  if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) {
    await browser.createViewType('table', '验收表格');
  } else {
    await browser.clickViewTab('table');
  }
  const headers = await browser.evaluate(READ_HEADERS);
  await openFields();
  const cfg = await browser.evaluate(READ_CONFIG);
  await closeFields();
  const hidden = cfg.filter((r) => r.checked === false).map((r) => r.key);
  const meta = await metaGet('data_views_v2');
  const stored = (meta?.value?.views?.[c.object.urn] ?? []).find((v) => v.id === 'table');
  const headOk =
    headers.length >= c.expectOrder.length &&
    c.expectOrder.every((k, i) => headers[i] === k);
  await step(report, 'aliases', `${c.object.label}：旧列键别名迁移后列顺序保留（${c.oldKey}）`, async () => ({
    ok: headOk && headers.length > 0,
    detail: `headers=[${headers.join(', ')}] expected=[${c.expectOrder.join(', ')}] storedOrder=[${(stored?.fields?.order ?? []).join(', ')}]`,
  }));
  await step(report, 'aliases', `${c.object.label}：旧列隐藏项保留`, async () => ({
    ok: c.expectHidden.every((k) => hidden.includes(k)),
    detail: `hidden=[${hidden.join(', ')}] expectedSubset=[${c.expectHidden.join(', ')}]`,
  }));
  report.writeExtra('aliases', { ...report.extra.aliases, [`${c.object.key}Columns`]: { headers, hidden, stored } });
}

// D2. 旧筛选键别名（v2 里 permission → permission_scope）迁移后保留并生效
const legacyFilterState = {
  version: 2,
  views: {
    [SPEC_URNS.task]: [
      {
        id: 'table',
        name: '表格',
        type: 'table',
        schemaUrn: SPEC_URNS.task,
        sort: [],
        filter: {
          combinator: 'and',
          conditions: [{ id: 'fc_perm', field: 'permission', op: 'eq', value: 'local_write' }],
        },
        groupBy: null,
        fields: { order: [], hidden: [], widths: {} },
        density: 'default',
        cardSize: 'm',
        dateField: null,
        pageSize: 60,
      },
    ],
  },
};
await metaPut('data_views_v2', legacyFilterState);
await browser.evaluate(`(() => { window.localStorage.removeItem('shiguang_columns_task'); return true; })()`);
await browser.reload();
await browser.openObject(OBJECTS[1]);
const filterBadge = await browser.evaluate(`(() => { const b = __q('[data-dataview-filter-count]'); return b ? (b.textContent || '').trim() : null; })()`);
const taskRows = await browser.evaluate(`__qa('[data-dataview-row]').length`);
const taskMeta = await metaGet('data_views_v2');
const storedFilter = (taskMeta?.value?.views?.[SPEC_URNS.task] ?? []).find((v) => v.id === 'table')?.filter;
await step(report, 'aliases', '任务：旧筛选键 permission → permission_scope 保留并生效', async () => ({
  ok:
    storedFilter?.conditions?.some((c) => c.field === 'permission_scope' && c.value === 'local_write') === true &&
    filterBadge === '1' &&
    taskRows === 1,
  detail: `storedFilter=${JSON.stringify(storedFilter)} badge=${filterBadge} rows=${taskRows}`,
}));
await browser.shot('fields-alias-filter', '旧筛选键别名迁移后（permission_scope 生效）');

const summary = await h.finish();
process.exitCode = summary.fail > 0 && !h.failBaseline ? 1 : 0;
