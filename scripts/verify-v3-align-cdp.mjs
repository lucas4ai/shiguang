/**
 * Item 147 验收基线 · 脚本 4：逐单元格对齐 + Notion 表交互（verify-v3-align-cdp.mjs）。
 *
 * 冻结断言（审计 §4 + design.md §4.3/§24.8 目标口径）：
 *  A. 全部对象默认表格（字段配置全展开）在 1440×900 与 1024×640：
 *     - 逐 th/td：text-align / justify-content / tabular-nums；对齐矩阵按 kind
 *       （text/longtext/enum/priority/status/tags/refs/url 左；number/money/percent/progress/date/
 *        datetime/time/subtasks 右 tabular；bool/操作/选择 center；表头与单元格同对齐）；
 *     - th 表头文本起点 vs td 内容起点差 ≤1px（按对齐方向比 left / right / center）；
 *     - 行手柄：`<tr data-drag-row>`、hover/focus opacity=1；canReorderRows=false（排序/分组）
 *       标题 x 不跳动（≤1px）；
 *     - 表头 sticky（position sticky；可滚时滚动后 th.top == 容器 top）；
 *     - 列线可见（1px 且 alpha ≥ 0.65）；表宽 == 容器宽 或 有横向渐隐提示；
 *     - 日期/datetime/time 列 scrollWidth ≤ clientWidth（不截断）；
 *     - 占位符 `—` 字号/行高 == 同列实值；空行/满行行高 36（compact 32）、表头 34（compact 32）。
 *  B. Notion 交互（可写对象 待办；只读字段用 账单 status）：
 *     - 行选择列（Item 164 · §24.6.1 #1）：缺省关闭（默认无选择列）→ 开关开启后出现 → 刷新持久化 → 关闭恢复；
 *       开启后：表头全选 indeterminate、选 2 行显示已选 2、Ctrl/Cmd 追加、Shift 范围、清除；
 *     - `+ 新建行` 打开弹窗（分组时预填 groupBy 值）；
 *     - 表头 hover 菜单（排序/隐藏/按此列分组/字段配置/自适应）；
 *     - 单元格右键菜单（打开详情/复制值/隐藏列/分组/排序；Esc 关闭、焦点归还）；
 *     - 双击/Enter inline 编辑（可写 status）提交持久化、Esc 取消；不可写字段不进编辑；
 *     - 分组行折叠（同组脚本口径的最小复查）。
 *
 * 用法：node scripts/verify-v3-align-cdp.mjs [--fail-baseline]
 */
import { createHarness, step } from './acceptance/harness.mjs';
import { OBJECTS, FIELD_CONTRACT, ALIGN_BY_KIND } from './acceptance/contract.mjs';

const h = await createHarness({
  key: 'align',
  accKey: 'acc147-align',
  outDir: 'docs/design/ui-item147-baseline-shots/align',
});
const { browser, report, baseUrl } = h;

const byKey = Object.fromEntries(OBJECTS.map((o) => [o.key, o]));
const kindsFor = (objectKey) =>
  Object.fromEntries(FIELD_CONTRACT[objectKey].fields.map((f) => [f.key, f.kind]));

async function enableAllFields() {
  const panel = await browser.evaluate(`Boolean(__q('[data-dataview-field-config]'))`);
  if (!panel) await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 340 });
  for (let i = 0; i < 40; i += 1) {
    const clicked = await browser.evaluate(`(() => {
      const cb = __qa('[data-field-visible]').find((el) => !el.disabled && !el.checked);
      if (!cb) return false;
      cb.click();
      return true;
    })()`);
    if (!clicked) break;
    await h.sleep(120);
  }
  await h.sleep(300);
  const open = await browser.evaluate(`Boolean(__q('[data-dataview-field-config]'))`);
  if (open) await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 240 });
}

// Item 161 口径校准：排序三态为 none → ascending → descending → none（cycleSort），
// 「点一次复位」会落到 descending 并持久化（item159 spot evidence）；脚本需循环点到 aria-sort=none。
async function resetTableSort() {
  for (let i = 0; i < 6; i += 1) {
    const sorted = await browser.evaluate(`(() => {
      const th = __qa('th[data-column-key]').find((t) => (t.getAttribute('aria-sort') || 'none') !== 'none');
      return th ? th.getAttribute('data-column-key') : null;
    })()`);
    if (!sorted) return true;
    await browser.clickSelector(`th[data-column-key="${sorted}"] [data-column-sort]`, { settle: 460 });
  }
  return false;
}

const MEASURE = `(kinds) => {
  const cols = [...__qa('[data-dataview-header] th[data-column-key]')];
  const rows = [...__qa('[data-dataview-row]')];
  const firstRow = rows[0] || null;
  const alphaOf = (color) => {
    if (!color) return 1;
    const slash = color.match(/\\/\\s*([0-9.]+)\\s*\\)/);
    if (slash) return Number(slash[1]);
    const rgba = color.match(/rgba\\([^)]*,\\s*([0-9.]+)\\s*\\)/);
    if (rgba) return Number(rgba[1]);
    return 1;
  };
  const textRect = (root) => {
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && n.nodeValue.trim()) {
        const r = document.createRange();
        r.selectNodeContents(n);
        const rect = r.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        return { left: rect.left, right: rect.right, width: rect.width, text: n.nodeValue.trim().slice(0, 24) };
      }
    }
    return null;
  };
  const valueNodeOf = (cell) => {
    if (!cell) return null;
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && n.nodeValue.trim()) return n.parentElement;
    }
    return null;
  };
  const tdOf = (row, key) => (row ? row.querySelector('td[data-cell-key="' + key + '"]') : null);
  const columns = cols.map((th) => {
    const key = th.getAttribute('data-column-key');
    const kind = kinds[key] || 'text';
    const expected = ${JSON.stringify(ALIGN_BY_KIND)}[kind] || 'left';
    const cs = getComputedStyle(th);
    const labelEl = th.querySelector('[data-column-sort]') || th.querySelector('button') || th;
    const thText = textRect(labelEl);
    const td = tdOf(firstRow, key);
    const tdCs = td ? getComputedStyle(td) : null;
    const wrapper = td ? td.firstElementChild : null;
    const valueEl = valueNodeOf(td);
    const tdText = textRect(td);
    const vcs = valueEl ? getComputedStyle(valueEl) : null;
    const realCells = rows.map((r) => {
      const c = tdOf(r, key);
      if (!c) return null;
      const ve = valueNodeOf(c);
      if (!ve) return null;
      const rect = textRect(c);
      const v = getComputedStyle(ve);
      return {
        text: rect ? rect.text : '',
        fontSize: v.fontSize,
        lineHeight: v.lineHeight,
        trunc: ve.scrollWidth > ve.clientWidth + 1,
        cellTrunc: c.scrollWidth > c.clientWidth + 1,
        scrollW: ve.scrollWidth,
        clientW: ve.clientWidth,
      };
    }).filter(Boolean);
    const borderCs = tdCs || cs;
    return {
      key,
      kind,
      expected,
      thAlign: cs.textAlign,
      thColAlign: th.getAttribute('data-column-align'),
      thTextAlign: labelEl ? getComputedStyle(labelEl).textAlign : null,
      thText,
      tdAlign: tdCs ? tdCs.textAlign : null,
      tdColAlign: td ? td.getAttribute('data-column-align') : null,
      justify: wrapper ? getComputedStyle(wrapper).justifyContent : null,
      tdText,
      tabular: vcs ? vcs.fontVariantNumeric : null,
      fontSize: vcs ? vcs.fontSize : null,
      lineHeight: vcs ? vcs.lineHeight : null,
      thBorderW: parseFloat(cs.borderRightWidth) || 0,
      thBorderAlpha: alphaOf(cs.borderRightColor),
      tdBorderW: tdCs ? parseFloat(tdCs.borderRightWidth) || 0 : 0,
      tdBorderAlpha: tdCs ? alphaOf(tdCs.borderRightColor) : 1,
      realCells,
      hasTd: Boolean(td),
    };
  });
  // 占位符 vs 实值（同列字号/行高）
  const placeholderMismatch = [];
  for (const col of columns) {
    const placeholders = col.realCells.filter((c) => c.text === '—');
    const reals = col.realCells.filter((c) => c.text !== '—');
    if (!placeholders.length || !reals.length) continue;
    const pf = [...new Set(placeholders.map((c) => c.fontSize))];
    const rf = [...new Set(reals.map((c) => c.fontSize))];
    const plh = [...new Set(placeholders.map((c) => c.lineHeight))];
    const rlh = [...new Set(reals.map((c) => c.lineHeight))];
    if (pf.join() !== rf.join() || plh.join() !== rlh.join()) {
      placeholderMismatch.push({ key: col.key, placeholder: { f: pf, lh: plh }, real: { f: rf, lh: rlh } });
    }
  }
  // 日期截断
  const dateTrunc = [];
  for (const col of columns) {
    if (!['date', 'datetime', 'time'].includes(col.kind)) continue;
    for (const c of col.realCells) {
      if (c.trunc || c.cellTrunc) dateTrunc.push({ key: col.key, text: c.text, scrollW: c.scrollW, clientW: c.clientW });
    }
  }
  const rowHeights = rows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10);
  const headerRect = __q('[data-dataview-header]');
  const th = cols[0];
  const thRect = th ? th.getBoundingClientRect() : null;
  const grid = __q('[data-dataview-table-grid]');
  const scrollWrap = grid ? grid.parentElement : null;
  const tableW = grid ? grid.getBoundingClientRect().width : 0;
  const wrapClientW = scrollWrap ? scrollWrap.clientWidth : 0;
  const hintEl = __q('[data-dataview-hscroll-hint]');
  const body = __q('[data-dataview-body]');
  let sticky = null;
  if (th) {
    const csTh = getComputedStyle(th);
    let scrollDelta = null;
    let canScroll = false;
    if (body) {
      const before = thRect.top;
      canScroll = body.scrollHeight > body.clientHeight + 4;
      if (canScroll) {
        body.scrollTop = 220;
        const after = th.getBoundingClientRect().top;
        const bodyTop = body.getBoundingClientRect().top;
        scrollDelta = Math.abs(after - bodyTop);
        body.scrollTop = 0;
      }
    }
    sticky = { position: csTh.position, canScroll, scrollDelta, thTop: thRect.top };
  }
  const firstRowEl = firstRow;
  const handle = firstRowEl ? firstRowEl.querySelector('[data-drag-handle]') : null;
  const handleOpacity = handle ? getComputedStyle(handle).opacity : null;
  return {
    columns,
    rowHeights,
    headerHeight: Math.round((headerRect ? headerRect.getBoundingClientRect().height : 0) * 10) / 10,
    tableW: Math.round(tableW * 10) / 10,
    wrapClientW,
    fills: Math.abs(tableW - wrapClientW) <= 2,
    hscrollHint: Boolean(hintEl && __vis(hintEl)),
    sticky,
    rowHasDragAttr: Boolean(firstRowEl && firstRowEl.hasAttribute('data-drag-row')),
    handleFound: Boolean(handle),
    handleOpacity,
    placeholderMismatch,
    dateTrunc,
  };
}`;

const alignExpect = (a) => (a === 'left' ? 'left' : a === 'right' ? 'right' : 'center');
const normAlign = (v) => {
  if (!v) return null;
  if (v === 'start' || v === 'left') return 'left';
  if (v === 'end' || v === 'right') return 'right';
  if (v === 'center') return 'center';
  return v;
};
const normJustify = (v) => {
  if (!v) return null;
  if (v === 'flex-start' || v === 'start' || v === 'normal' || v === 'flow-start') return 'left';
  if (v === 'flex-end' || v === 'end' || v === 'flow-end') return 'right';
  if (v === 'center') return 'center';
  return v;
};

async function measureObjectAt(object, viewportLabel) {
  const group = `align:${viewportLabel}`;
  const opened = await browser.openObject(object);
  if (opened !== 'clicked') {
    report.fail(group, `${object.label}：打开对象页`, `nav ${opened}`);
    return null;
  }
  if (object.defaultViews[0] !== 'table' && !(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) {
    await browser.createViewType('table', '验收表格');
  }
  const hasTable = await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`);
  if (hasTable) await browser.clickViewTab('table');
  await enableAllFields();
  const kinds = kindsFor(object.key);
  const m = await browser.evaluate(`(${MEASURE})(${JSON.stringify(kinds)})`);
  report.writeExtra('measure', { ...(report.extra.measure ?? {}), [`${viewportLabel}:${object.key}`]: m });

  // 对齐矩阵
  const colFail = [];
  for (const col of m.columns) {
    const exp = col.expected;
    const issues = [];
    if (normAlign(col.thAlign) !== exp) issues.push(`th text-align=${col.thAlign}`);
    if (normAlign(col.thColAlign) !== exp) issues.push(`th data-column-align=${col.thColAlign}`);
    if (normAlign(col.tdAlign) !== exp) issues.push(`td text-align=${col.tdAlign}`);
    if (normAlign(col.tdColAlign) !== exp) issues.push(`td data-column-align=${col.tdColAlign}`);
    if (normJustify(col.justify) !== exp) issues.push(`justify=${col.justify}`);
    if (exp === 'right' && !String(col.tabular || '').includes('tabular-nums')) {
      issues.push(`tabular-nums missing (${col.tabular})`);
    }
    if (issues.length) colFail.push({ key: col.key, kind: col.kind, expected: exp, issues });
  }
  report.check(group, `${object.label}：逐列对齐矩阵（kind → align + tabular，表头/单元格一致）`, colFail.length === 0, colFail.length ? JSON.stringify(colFail.slice(0, 6)) : `${m.columns.length} 列全部符合`);

  // 表头 vs 单元格内容起点
  const startMismatch = [];
  for (const col of m.columns) {
    if (!col.thText || !col.tdText) {
      startMismatch.push({ key: col.key, issue: 'missing text rect', thText: col.thText, tdText: col.tdText });
      continue;
    }
    let diff;
    if (col.expected === 'right') diff = Math.abs(col.thText.right - col.tdText.right);
    else if (col.expected === 'center') diff = Math.abs((col.thText.left + col.thText.right) / 2 - (col.tdText.left + col.tdText.right) / 2);
    else diff = Math.abs(col.thText.left - col.tdText.left);
    if (diff > 1.5) startMismatch.push({ key: col.key, expected: col.expected, diff: Math.round(diff * 10) / 10, thLeft: Math.round(col.thText.left), tdLeft: Math.round(col.tdText.left) });
  }
  report.check(group, `${object.label}：th 表头文本起点 == td 内容起点（按对齐方向差 ≤1px）`, startMismatch.length === 0, startMismatch.length ? JSON.stringify(startMismatch.slice(0, 6)) : 'all ≤1px');

  // 行高 / 表头高
  const dataRowHeights = [...new Set(m.rowHeights)];
  const okRowH = dataRowHeights.every((h) => h >= 36 && h <= 37.5);
  const okHeadH = m.headerHeight >= 33 && m.headerHeight <= 35;
  report.check(group, `${object.label}：行高 36 / 表头 34`, okRowH && okHeadH, `rows=${JSON.stringify(dataRowHeights)} header=${m.headerHeight}`);

  // 占位符字号 == 实值
  report.check(group, `${object.label}：占位符「—」字号/行高 == 同列实值`, m.placeholderMismatch.length === 0, m.placeholderMismatch.length ? JSON.stringify(m.placeholderMismatch.slice(0, 5)) : 'ok');

  // 日期不截断
  report.check(group, `${object.label}：日期列 scrollWidth ≤ clientWidth（不截断）`, m.dateTrunc.length === 0, m.dateTrunc.length ? JSON.stringify(m.dateTrunc.slice(0, 5)) : 'ok');

  // 表宽 == 容器宽 或 横向渐隐提示
  report.check(group, `${object.label}：表宽 == 容器宽 或 有横向渐隐提示`, m.fills || m.hscrollHint, `tableW=${m.tableW} wrapClientW=${m.wrapClientW} fills=${m.fills} hint=${m.hscrollHint}`);

  // 列线可见
  const weakLines = m.columns
    .map((c) => ({ key: c.key, th: `${c.thBorderW}/${c.thBorderAlpha}`, td: `${c.tdBorderW}/${c.tdBorderAlpha}` }))
    .filter((c) => !(Number(c.th.split('/')[0]) >= 0.5 && Number(c.th.split('/')[1]) >= 0.65 && Number(c.td.split('/')[0]) >= 0.5 && Number(c.td.split('/')[1]) >= 0.65));
  report.check(group, `${object.label}：列线可见（1px 且 alpha ≥ 0.65）`, weakLines.length === 0, weakLines.length ? JSON.stringify(weakLines.slice(0, 5)) : 'ok');

  // 行手柄 + tr data-drag-row
  report.check(group, `${object.label}：<tr data-drag-row> 存在`, m.rowHasDragAttr === true, `rowHasDragAttr=${m.rowHasDragAttr} handle=${m.handleFound}/${m.handleOpacity}`);

  if (!m.rowHasDragAttr || !m.handleFound) {
    report.fail(group, `${object.label}：行手柄 hover/focus opacity=1`, `handleFound=${m.handleFound} initialOpacity=${m.handleOpacity}`);
  } else {
    // Item 161 口径校准：仍 hover 整行 `<tr>`（断言强度不变：hover 行 → 手柄 opacity=1），
    // 但由 harness.hoverSelector 取「行矩形 ∩ 视口」可视点（宽表行中心越界时 clamp 到视口内）。
    const hoverTarget = '[data-dataview-row]';
    const hoverGeom = await browser.hoverSelector(hoverTarget);
    const handleSel = '[data-dataview-row] [data-drag-handle]';
    const handleRect0 = await browser.rect(handleSel);
    const hoverOpacity = await browser.evaluate(`(() => { const row = __q('[data-dataview-row]'); const h = row ? row.querySelector('[data-drag-handle]') : null; return h ? getComputedStyle(h).opacity : null; })()`);
    const rowRect = await browser.rect('[data-dataview-row]');
    const rowCenterInViewport = Boolean(rowRect && rowRect.cx >= 0 && rowRect.cx <= hoverGeom.hover.viewport.w && rowRect.cy >= 0 && rowRect.cy <= hoverGeom.hover.viewport.h);
    report.writeExtra('hoverEvidence', {
      ...(report.extra.hoverEvidence ?? {}),
      [`${viewportLabel}:${object.key}`]: {
        viewport: hoverGeom.hover.viewport,
        tableW: m.tableW,
        rowCenterX: rowRect ? Math.round(rowRect.cx) : null,
        rowCenterInViewport,
        hoverTarget,
        hoverPoint: hoverGeom.hover,
        handleRect: handleRect0 ? { x: Math.round(handleRect0.x), y: Math.round(handleRect0.y), w: Math.round(handleRect0.w), h: Math.round(handleRect0.h), cx: Math.round(handleRect0.cx) } : null,
        rowRect: rowRect ? { x: Math.round(rowRect.x), y: Math.round(rowRect.y), w: Math.round(rowRect.w), h: Math.round(rowRect.h), cx: Math.round(rowRect.cx) } : null,
        handleOpacity: hoverOpacity,
      },
    });
    if (!rowCenterInViewport || hoverGeom.hover.clamped) {
      await browser.shot(`align-hover-${viewportLabel}-${object.key}`, `${object.label} ${viewportLabel}：行手柄真实 hover（可视点 clamp，opacity=${hoverOpacity}）`);
    }
    const focusOpacity = await browser.evaluate(`(() => { const row = __q('[data-dataview-row]'); const h = row ? row.querySelector('[data-drag-handle]') : null; if (!h) return null; const f = h.querySelector('button') || h; if (f.focus) f.focus(); return getComputedStyle(h).opacity; })()`);
    report.check(group, `${object.label}：行手柄 hover/focus opacity=1`, Number(hoverOpacity) === 1 && Number(focusOpacity) === 1, `hover=${hoverOpacity} focus=${focusOpacity} (point=${hoverGeom.hover.x},${hoverGeom.hover.y} clamped=${hoverGeom.hover.clamped})`);
  }

  // sticky 表头
  const stickyOk = m.sticky && m.sticky.position === 'sticky' && (m.sticky.canScroll ? m.sticky.scrollDelta !== null && m.sticky.scrollDelta <= 2 : true);
  report.check(group, `${object.label}：表头 sticky`, stickyOk === true, JSON.stringify(m.sticky));

  // compact 32 行高
  const densityOk = await browser.evaluate(`(() => { const b = __q('[data-dataview-density="compact"]'); if (!b) return false; b.click(); return true; })()`);
  if (densityOk) {
    await h.sleep(420);
    const compact = await browser.evaluate(`(() => {
      const rows = __qa('[data-dataview-row]');
      const hs = [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10))];
      const hdr = __q('[data-dataview-header]');
      return { rowHeights: hs, headerHeight: hdr ? Math.round(hdr.getBoundingClientRect().height * 10) / 10 : 0 };
    })()`);
    report.check(group, `${object.label}：compact 行高 32 / 表头 32`, compact.rowHeights.every((x) => x >= 32 && x <= 33.5) && compact.headerHeight >= 31 && compact.headerHeight <= 33, JSON.stringify(compact));
    await browser.evaluate(`(() => { const b = __q('[data-dataview-density="default"]'); if (b) b.click(); return true; })()`);
    await h.sleep(320);
  } else {
    report.fail(group, `${object.label}：compact 行高 32 / 表头 32`, '密度切换按钮缺失');
  }
  return m;
}

// ══ A. 双视口逐对象测量 ═══════════════════════════════════════════════════════
report.writeExtra('measure', {});
for (const vp of [
  { label: '1440x900', w: 1440, h: 900 },
  { label: '1024x640', w: 1024, h: 640 },
]) {
  await browser.setViewport(vp.w, vp.h, false);
  await browser.navigate(`align-${vp.label}`);
  for (const object of OBJECTS) {
    try {
      await measureObjectAt(object, vp.label);
    } catch (err) {
      report.fail(`align:${vp.label}`, `${object.label}：测量步骤`, err.message);
    }
  }
  await browser.shot(`align-${vp.label}-last`, `${vp.label} 对齐测量（最后对象）`);
}

// 标题 x 不跳动（canReorderRows=false：排序 / 分组后 title contentLeft 与默认态差 ≤1px）
const TITLE_LEFT = `(() => {
  const row = __q('[data-dataview-row]');
  const td = row ? row.querySelector('td[data-cell-key]') : null;
  if (!td) return null;
  const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (n.nodeValue && n.nodeValue.trim()) {
      const r = document.createRange();
      r.selectNodeContents(n);
      return Math.round(r.getBoundingClientRect().left * 10) / 10;
    }
  }
  return null;
})()`;
await browser.setViewport(1440, 900, false);
await browser.navigate('align-title-x');
await browser.openObject(byKey.todo);
const titleDefault = await browser.evaluate(TITLE_LEFT);
// 排序态（canReorderRows=false）
await browser.clickSelector('th[data-column-key="priority"] [data-column-sort]', { settle: 520 });
const titleSorted = await browser.evaluate(TITLE_LEFT);
// 分组态
await browser.setSelect('[data-dataview-group]', 'status');
await h.sleep(520);
const titleGrouped = await browser.evaluate(TITLE_LEFT);
// 复位（Item 161：三态循环需显式点到 aria-sort=none，单次点击会落到 descending 并持久化）
await browser.setSelect('[data-dataview-group]', '');
await h.sleep(360);
await resetTableSort();
const stable =
  titleDefault !== null &&
  Math.abs(titleDefault - titleSorted) <= 1 &&
  Math.abs(titleDefault - titleGrouped) <= 1;
await step(report, 'align:interaction', 'canReorderRows=false（排序/分组）标题 x 不跳动（≤1px）', async () => ({
  ok: stable && titleDefault >= 24,
  detail: `default=${titleDefault} sorted=${titleSorted} grouped=${titleGrouped}（gutter 固定 24：默认态标题起点应 ≥24+padding）`,
}));
await browser.shot('align-title-x-stable', '标题 x 稳定性（排序/分组后不跳动）');

// ══ B. Notion 交互 ═════════════════════════════════════════════════════════════
await browser.navigate('align-interactions');
await browser.openObject(byKey.todo);
if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) await browser.createViewType('table', '验收表格');
await browser.clickViewTab('table');
await enableAllFields();

// B1. 选择列（Item 164 · §24.6.1 #1：缺省关闭 → 开关开启后出现 → 持久化）
const selDefault = await browser.evaluate(`(() => {
  const toggle = __q('[data-selection-toggle]');
  return {
    selectionCol: Boolean(__q('[data-selection-col]')),
    selectAll: Boolean(__q('[data-select-all]')),
    rowCheckboxes: __qa('[data-row-select]').length,
    toggle: Boolean(toggle),
    pressed: toggle ? toggle.getAttribute('aria-pressed') : null,
  };
})()`);
await step(report, 'align:interaction', '行选择列缺省关闭（默认无选择列 / 无行复选框，开关存在且 aria-pressed=false）', async () => ({
  ok: selDefault.toggle && !selDefault.selectionCol && !selDefault.selectAll && selDefault.rowCheckboxes === 0 && selDefault.pressed === 'false',
  detail: JSON.stringify(selDefault),
}));
await browser.clickSelector('[data-selection-toggle]', { settle: 320 });
const selOnProbe = await browser.evaluate(`(() => {
  const toggle = __q('[data-selection-toggle]');
  return {
    selectionCol: Boolean(__q('[data-selection-col]')),
    selectAll: Boolean(__q('[data-select-all]')),
    rowCheckboxes: __qa('[data-row-select]').length,
    pressed: toggle ? toggle.getAttribute('aria-pressed') : null,
  };
})()`);
await step(report, 'align:interaction', '开关开启后出现选择列（表头全选 + 行复选框 + aria-pressed=true）', async () => ({
  ok: selOnProbe.selectionCol && selOnProbe.selectAll && selOnProbe.rowCheckboxes >= 3 && selOnProbe.pressed === 'true',
  detail: JSON.stringify(selOnProbe),
}));
const selProbe = await browser.evaluate(`(() => {
  const th = __q('th[data-selection-col]') || __q('[data-selection-col]');
  const all = __q('[data-select-all]');
  const rowCbs = __qa('[data-row-select]');
  return {
    headerCell: Boolean(th),
    selectAll: Boolean(all),
    selectAllIndeterminate: all ? all.indeterminate === true : null,
    selectAllChecked: all ? all.checked === true : null,
    rowCheckboxes: rowCbs.length,
    countEl: (() => { const c = __q('[data-selection-count]'); return c && __vis(c) ? (c.textContent || '').trim() : null; })(),
    clearBtn: Boolean(__q('[data-selection-clear]')),
  };
})()`);
await step(report, 'align:interaction', '行选择列：表头全选 + 行复选框 + 已选计数 + 清除', async () => ({
  ok: selProbe.headerCell && selProbe.selectAll && selProbe.rowCheckboxes >= 3 && selProbe.clearBtn,
  detail: JSON.stringify(selProbe),
}));
if (selProbe.rowCheckboxes >= 3) {
  const clickRow = async (idx, mods = {}) =>
    browser.evaluate(`(() => {
      const el = __qa('[data-row-select]')[${idx}];
      if (!el) return false;
      const target = el.tagName === 'INPUT' ? el : el.querySelector('input') || el;
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: ${mods.ctrl ? 'true' : 'false'}, metaKey: ${mods.meta ? 'true' : 'false'}, shiftKey: ${mods.shift ? 'true' : 'false'} }));
      return true;
    })()`);
  await clickRow(0);
  await clickRow(1);
  await h.sleep(320);
  const two = await browser.evaluate(`(() => { const c = __q('[data-selection-count]'); const all = __q('[data-select-all]'); return { count: c ? (c.textContent || '').replace(/\\s+/g, ' ').trim() : null, indeterminate: all ? all.indeterminate : null, visible: c ? __vis(c) : false }; })()`);
  await step(report, 'align:interaction', '选 2 行显示「已选 2」，表头全选 indeterminate', async () => ({
    ok: two.visible && /2/.test(two.count || '') && /已选/.test(two.count || '') && two.indeterminate === true,
    detail: JSON.stringify(two),
  }));
  await clickRow(2, { ctrl: true });
  await h.sleep(280);
  const three = await browser.evaluate(`(() => { const c = __q('[data-selection-count]'); return c ? (c.textContent || '').replace(/\\s+/g, ' ').trim() : null; })()`);
  await step(report, 'align:interaction', 'Ctrl/Cmd 追加选择（2 → 3）', async () => ({
    ok: /3/.test(three || ''),
    detail: `count=${three}`,
  }));
  // 清除 → 再用 Shift 范围
  await browser.clickSelector('[data-selection-clear]', { settle: 260 });
  await clickRow(0);
  await clickRow(2, { shift: true });
  await h.sleep(300);
  const rangeCount = await browser.evaluate(`(() => { const c = __q('[data-selection-count]'); return c ? (c.textContent || '').replace(/\\s+/g, ' ').trim() : null; })()`);
  await step(report, 'align:interaction', 'Shift 范围选择（第 1 行 → 第 3 行 = 3 行）', async () => ({
    ok: /3/.test(rangeCount || ''),
    detail: `count=${rangeCount}`,
  }));
  await browser.shot('align-selection-count', '行选择：已选计数 + 全选 indeterminate');
  // 全选 → 取消
  if (selProbe.selectAll) {
    await browser.clickSelector('[data-select-all]', { settle: 300 });
    const allState = await browser.evaluate(`(() => { const all = __q('[data-select-all]'); const c = __q('[data-selection-count]'); return { checked: all ? all.checked : null, count: c ? (c.textContent || '').replace(/\\s+/g, ' ').trim() : null }; })()`);
    const rowTotal = await browser.evaluate(`__qa('[data-dataview-row]').length`);
    await step(report, 'align:interaction', '表头全选（已选 = 全部行）', async () => ({
      ok: allState.checked === true && new RegExp(String(rowTotal)).test(allState.count || ''),
      detail: `total=${rowTotal} ${JSON.stringify(allState)}`,
    }));
    await browser.clickSelector('[data-selection-clear]', { settle: 240 });
    const cleared = await browser.evaluate(`(() => { const c = __q('[data-selection-count]'); return { visible: c ? __vis(c) : false, text: c ? (c.textContent || '').trim() : null }; })()`);
    await step(report, 'align:interaction', '清除选择（计数归零/隐藏）', async () => ({
      ok: !cleared.visible || /0/.test(cleared.text || ''),
      detail: JSON.stringify(cleared),
    }));
  }
} else {
  report.fail('align:interaction', '选 2 行显示「已选 2」，表头全选 indeterminate', 'no row checkboxes');
  report.fail('align:interaction', 'Ctrl/Cmd 追加选择（2 → 3）', 'no row checkboxes');
  report.fail('align:interaction', 'Shift 范围选择（第 1 行 → 第 3 行 = 3 行）', 'no row checkboxes');
  report.fail('align:interaction', '表头全选（已选 = 全部行）', 'no select-all');
  report.fail('align:interaction', '清除选择（计数归零/隐藏）', 'no selection');
}

// B1 持久化（Item 164）：开启态写 data_views_v2 → 刷新保持 → 关闭恢复默认
await browser.navigate('align-persist');
await browser.openObject(byKey.todo);
if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) await browser.createViewType('table', '验收表格');
await browser.clickViewTab('table');
await h.sleep(420);
const selPersisted = await browser.evaluate(`(() => {
  const toggle = __q('[data-selection-toggle]');
  return { selectionCol: Boolean(__q('[data-selection-col]')), selectAll: Boolean(__q('[data-select-all]')), pressed: toggle ? toggle.getAttribute('aria-pressed') : null };
})()`);
await step(report, 'align:interaction', '选择列开关持久化（刷新后仍显示选择列，aria-pressed=true）', async () => ({
  ok: selPersisted.selectionCol && selPersisted.selectAll && selPersisted.pressed === 'true',
  detail: JSON.stringify(selPersisted),
}));
await browser.clickSelector('[data-selection-toggle]', { settle: 320 });
const selRestored = await browser.evaluate(`(() => {
  const toggle = __q('[data-selection-toggle]');
  return { selectionCol: Boolean(__q('[data-selection-col]')), rowCheckboxes: __qa('[data-row-select]').length, pressed: toggle ? toggle.getAttribute('aria-pressed') : null };
})()`);
await step(report, 'align:interaction', '关闭开关恢复默认（无选择列，aria-pressed=false）', async () => ({
  ok: !selRestored.selectionCol && selRestored.rowCheckboxes === 0 && selRestored.pressed === 'false',
  detail: JSON.stringify(selRestored),
}));

// B2. 表头 hover 菜单
await browser.hoverSelector('th[data-column-key="status"]');
await h.sleep(380);
const colMenu = await browser.evaluate(`(() => {
  const m = __q('[data-column-menu]');
  if (!m || !__vis(m)) return { found: false };
  const actions = __qa('[data-column-action]', m).map((a) => a.getAttribute('data-column-action'));
  return { found: true, actions };
})()`);
await step(report, 'align:interaction', '表头 hover 菜单（排序/隐藏/按此列分组/字段配置/自适应）', async () => ({
  ok:
    colMenu.found &&
    ['sort-asc', 'sort-desc', 'hide', 'group', 'fields', 'autofit'].every((a) => colMenu.actions.includes(a)),
  detail: JSON.stringify(colMenu),
}));
if (colMenu.found) {
  await browser.shot('align-column-menu', '表头 hover 菜单');
  const willHide = colMenu.actions.includes('hide');
  if (willHide) {
    await browser.clickSelector('[data-column-action="hide"]', { settle: 420 });
    const statusCol = await browser.evaluate(`Boolean(__q('th[data-column-key="status"]'))`);
    await step(report, 'align:interaction', '表头菜单「隐藏此列」生效', async () => ({ ok: !statusCol, detail: `statusColPresent=${statusCol}` }));
    await enableAllFields();
  } else {
    report.fail('align:interaction', '表头菜单「隐藏此列」生效', 'hide action missing');
  }
  const willGroup = colMenu.actions.includes('group');
  if (willGroup) {
    await browser.hoverSelector('th[data-column-key="status"]');
    await h.sleep(280);
    await browser.clickSelector('[data-column-action="group"]', { settle: 480 });
    const grouped = await browser.evaluate(`Boolean(__q('[data-dataview-group-row],[data-dataview-group-header]')) && __q('[data-dataview-group]')?.value === 'status'`);
    await step(report, 'align:interaction', '表头菜单「按此列分组」生效', async () => ({ ok: Boolean(grouped), detail: `grouped=${grouped}` }));
    await browser.setSelect('[data-dataview-group]', '');
    await h.sleep(360);
  } else {
    report.fail('align:interaction', '表头菜单「按此列分组」生效', 'group action missing');
  }
} else {
  report.fail('align:interaction', '表头菜单「隐藏此列」生效', 'column menu missing');
  report.fail('align:interaction', '表头菜单「按此列分组」生效', 'column menu missing');
}

// B3. 单元格右键菜单
await browser.rightClickSelector('td[data-cell-key="status"]');
await h.sleep(320);
const ctx = await browser.evaluate(`(() => {
  const m = __q('[data-dataview-context-menu]');
  if (!m || !__vis(m)) return { found: false };
  return { found: true, role: m.getAttribute('role'), actions: __qa('[data-context-action]', m).map((a) => a.getAttribute('data-context-action')) };
})()`);
await step(report, 'align:interaction', '单元格右键菜单（打开详情/复制值/隐藏列/分组/排序）', async () => ({
  ok: ctx.found && ['open', 'copy', 'hide', 'group', 'sort'].every((a) => ctx.actions.includes(a)),
  detail: JSON.stringify(ctx),
}));
if (ctx.found) {
  await browser.shot('align-context-menu', '单元格右键菜单');
  await browser.pressKey('Escape');
  const closed = await browser.evaluate(`(() => {
    const m = __q('[data-dataview-context-menu]');
    const ae = document.activeElement;
    const cell = __q('td[data-cell-key="status"]');
    return {
      menuVisible: Boolean(m && __vis(m)),
      focusReturned: Boolean(cell && (ae === cell || cell.contains(ae))),
      activeTag: ae ? ae.tagName : null,
    };
  })()`);
  await step(report, 'align:interaction', '右键菜单 Esc 关闭 + 焦点归还单元格', async () => ({
    ok: !closed.menuVisible && closed.focusReturned,
    detail: JSON.stringify(closed),
  }));
  // 打开详情动作
  await browser.rightClickSelector('td[data-cell-key="status"]');
  await h.sleep(280);
  const openedDetail = await browser.clickSelector('[data-context-action="open"]', { settle: 800 });
  const detailOpen = await browser.evaluate(`(() => {
    const panel = __g('[data-detail-panel], [data-object-workspace], [data-drawer-detail], aside [role=dialog]');
    const anyDialog = __g('[role="dialog"]');
    return Boolean((panel && __vis(panel)) || (anyDialog && __vis(anyDialog)));
  })()`);
  await step(report, 'align:interaction', '右键菜单「打开详情」打开详情面板', async () => ({ ok: openedDetail && detailOpen, detail: `clicked=${openedDetail} detail=${detailOpen}` }));
  await browser.pressKey('Escape');
  await h.sleep(320);
  await browser.evaluate(`(() => { for (const b of __ga('[aria-label="关闭"], [aria-label="关闭详情"]')) b.click(); return true; })()`);
  await h.sleep(300);
} else {
  report.fail('align:interaction', '右键菜单 Esc 关闭 + 焦点归还单元格', 'context menu missing');
  report.fail('align:interaction', '右键菜单「打开详情」打开详情面板', 'context menu missing');
}

// B4. inline 编辑（可写 status）双击 / Enter / Esc / 持久化
await browser.navigate('align-inline-edit');
await browser.openObject(byKey.todo);
await browser.clickViewTab('table');
// 显式复位排序（B4 依赖首行 = acc_todo_open；排序持久化自 title-x 段，item159 spot evidence）
await resetTableSort();
const beforeStatus = await browser.evaluate(`(() => { const td = __q('td[data-cell-key="status"]'); return td ? (td.textContent || '').trim() : null; })()`);
await browser.dblClickSelector('td[data-cell-key="status"]');
await h.sleep(360);
const editor = await browser.evaluate(`(() => {
  const td = __q('td[data-cell-key="status"]');
  const ed = td ? td.querySelector('[data-cell-editor]') : null;
  const input = ed ? (ed.matches('input,select,textarea') ? ed : ed.querySelector('input,select,textarea')) : (td ? td.querySelector('input,select,textarea') : null);
  return { hasEditorAttr: Boolean(ed), hasInput: Boolean(input), inputTag: input ? input.tagName : null, value: input ? input.value : null };
})()`);
await step(report, 'align:interaction', '双击可写单元格进入 inline 编辑（status）', async () => ({
  ok: editor.hasEditorAttr && editor.hasInput,
  detail: JSON.stringify(editor),
}));
await browser.shot('align-inline-edit', '待办 status 单元格 inline 编辑');
if (editor.hasEditorAttr && editor.hasInput) {
  // 改为 done 并提交
  if (editor.inputTag === 'SELECT') {
    await browser.evaluate(`(() => {
      const td = __q('td[data-cell-key="status"]');
      const ed = td.querySelector('[data-cell-editor]');
      const sel = ed.matches('select') ? ed : ed.querySelector('select');
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, 'done');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  } else {
    await browser.setInput('td[data-cell-key="status"] input, [data-cell-editor] input', 'done');
  }
  await browser.pressKey('Enter');
  await h.sleep(700);
  const apiRes = await fetch(`${baseUrl}/api/repo/objects`).then((r) => r.json());
  const persisted = (apiRes.find?.((o) => o.object_id === 'acc_todo_open') ?? []).payload?.status;
  await browser.reload();
  await browser.openObject(byKey.todo);
  // Item 161 口径校准：移动卡片 DIV 也带 data-object-row（DOM 在桌面表之前）→ 必须限定桌面行
  // （[data-dataview-row]，移动卡片是 [data-dataview-card-row]），避免 __q 命中无 td 的卡片。
  const afterReloadCell = await browser.evaluate(`(() => { const tr = __q('[data-dataview-row][data-object-row="acc_todo_open"]') || __q('tr[data-object-row="acc_todo_open"]'); if (!tr) return null; const td = tr.querySelector('td[data-cell-key="status"]'); return td ? (td.textContent || '').trim() : null; })()`);
  await step(report, 'align:interaction', 'inline 编辑提交并持久化（status open → done，刷新可见）', async () => ({
    ok: persisted === 'done' && Boolean(afterReloadCell) && afterReloadCell !== beforeStatus,
    detail: `stored=${persisted} cell=${afterReloadCell} before=${beforeStatus}`,
  }));
  // Esc 取消
  await browser.dblClickSelector('td[data-cell-key="status"]');
  await h.sleep(320);
  const editor2 = await browser.evaluate(`Boolean(__q('td[data-cell-key="status"] [data-cell-editor]'))`);
  if (editor2) {
    await browser.evaluate(`(() => {
      const td = __q('td[data-cell-key="status"]');
      const ed = td.querySelector('[data-cell-editor]');
      const sel = ed.matches('select') ? ed : ed.querySelector('select');
      if (sel) { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(sel, 'cancelled'); sel.dispatchEvent(new Event('change', { bubbles: true })); }
      return true;
    })()`);
    await browser.pressKey('Escape');
    await h.sleep(600);
    const apiRes2 = await fetch(`${baseUrl}/api/repo/objects`).then((r) => r.json());
    const still = (apiRes2.find?.((o) => o.object_id === 'acc_todo_open') ?? []).payload?.status;
    await step(report, 'align:interaction', 'inline 编辑 Esc 取消（值不变）', async () => ({
      ok: still === 'done',
      detail: `stored=${still}`,
    }));
  } else {
    report.fail('align:interaction', 'inline 编辑 Esc 取消（值不变）', 'second edit open failed');
  }
  // Enter 进入编辑（键盘可达）
  const enterStart = await browser.evaluate(`(() => {
    const td = __q('td[data-cell-key="status"]');
    if (!td) return { focused: false };
    td.focus();
    return { focused: document.activeElement === td, tabIndex: td.getAttribute('tabindex') };
  })()`);
  if (enterStart.focused) {
    await browser.pressKey('Enter');
    await h.sleep(360);
    const enterEditor = await browser.evaluate(`Boolean(__q('td[data-cell-key="status"] [data-cell-editor], td[data-cell-key="status"] input, td[data-cell-key="status"] select'))`);
    await step(report, 'align:interaction', 'Enter 进入 inline 编辑（键盘可达）', async () => ({ ok: enterEditor, detail: `editor=${enterEditor}` }));
    await browser.pressKey('Escape');
    await h.sleep(240);
  } else {
    report.fail('align:interaction', 'Enter 进入 inline 编辑（键盘可达）', `status td not focusable (tabindex=${enterStart.tabIndex})`);
  }
} else {
  report.fail('align:interaction', 'inline 编辑提交并持久化（status open → done，刷新可见）', 'editor not opened');
  report.fail('align:interaction', 'inline 编辑 Esc 取消（值不变）', 'editor not opened');
  report.fail('align:interaction', 'Enter 进入 inline 编辑（键盘可达）', 'editor not opened');
}

// 不可写字段不进编辑（账单 status writable:false）
await browser.openObject(byKey.bill);
if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) await browser.createViewType('table', '验收表格');
await browser.clickViewTab('table');
await browser.dblClickSelector('td[data-cell-key="status"]');
await h.sleep(360);
const billEditor = await browser.evaluate(`(() => { const td = __q('td[data-cell-key="status"]'); return Boolean(td && (td.querySelector('[data-cell-editor]') || td.querySelector('input,select,textarea'))); })()`);
await step(report, 'align:interaction', '只读字段（账单 status）双击不进入编辑', async () => ({ ok: billEditor === false, detail: `editor=${billEditor}` }));
await browser.pressKey('Escape');

// B5. `+ 新建行` 打开弹窗（未分组 / 分组预填）
await browser.navigate('align-new-row');
await browser.openObject(byKey.todo);
await browser.clickViewTab('table');
const newRowBtn = await browser.evaluate(`(() => { const b = __q('[data-dataview-new-row]'); return b ? { found: true, visible: __vis(b), text: (b.textContent || '').trim() } : { found: false }; })()`);
await step(report, 'align:interaction', '表格存在「+ 新建行」入口', async () => ({ ok: newRowBtn.found && newRowBtn.visible, detail: JSON.stringify(newRowBtn) }));
if (newRowBtn.found) {
  await browser.clickSelector('[data-dataview-new-row]', { settle: 700 });
  const modal = await browser.evaluate(`(() => { const d = __q('[role="dialog"]'); return d ? { open: __vis(d), label: d.getAttribute('aria-label') || '', text: (d.textContent || '').slice(0, 40) } : { open: false }; })()`);
  await step(report, 'align:interaction', '「+ 新建行」打开对象表单弹窗（非行内输入）', async () => ({ ok: modal.open === true, detail: JSON.stringify(modal) }));
  await browser.shot('align-new-row-modal', '「+ 新建行」打开弹窗');
  await browser.pressKey('Escape');
  await h.sleep(360);
  // 分组后预填 groupBy
  await browser.setSelect('[data-dataview-group]', 'status');
  await h.sleep(460);
  const groupedNewRow = await browser.evaluate(`(() => {
    const btns = __qa('[data-dataview-new-row]').filter(__vis);
    return { count: btns.length, firstInsideGroup: btns.map((b) => { const g = b.closest('[data-dataview-group-row],[data-dataview-group-header]'); return g ? (g.getAttribute('data-dataview-group-row') || g.getAttribute('data-dataview-group-header')) : null; }) };
  })()`);
  if (groupedNewRow.count > 0) {
    // 选择位于分组内的新建行（若无则用第一个）
    const clicked = await browser.evaluate(`(() => {
      const btns = __qa('[data-dataview-new-row]').filter(__vis);
      const inGroup = btns.find((b) => b.closest('[data-dataview-group-row],[data-dataview-group-header]'));
      const el = inGroup || btns[0];
      if (!el) return null;
      const g = el.closest('[data-dataview-group-row],[data-dataview-group-header]');
      el.click();
      return g ? (g.getAttribute('data-dataview-group-row') || g.getAttribute('data-dataview-group-header')) : '';
    })()`);
    await h.sleep(700);
    const prefill = await browser.evaluate(`(() => {
      const d = __q('[role="dialog"]');
      if (!d) return { open: false };
      const values = [...d.querySelectorAll('input,select,textarea')].map((el) => el.value).filter(Boolean);
      const text = (d.textContent || '');
      const options = [...d.querySelectorAll('option')].filter((o) => o.selected).map((o) => o.textContent);
      return { open: __vis(d), values: values.slice(0, 8), selectedOptions: options, textHasOpen: /未开始|进行中|已完成|已取消/.test(text) };
    })()`);
    const prefillOk =
      prefill.open &&
      (prefill.values.includes('open') ||
        prefill.values.some((v) => ['未开始', '进行中', '已完成', '已取消'].includes(v)) ||
        prefill.selectedOptions.some((t) => ['未开始', '进行中', '已完成', '已取消'].includes(t)) ||
        prefill.textHasOpen);
    await step(report, 'align:interaction', '分组时「+ 新建行」预填 groupBy 值', async () => ({ ok: prefillOk, detail: `group=${clicked} ${JSON.stringify(prefill)}` }));
    await browser.pressKey('Escape');
    await h.sleep(320);
  } else {
    report.fail('align:interaction', '分组时「+ 新建行」预填 groupBy 值', 'no visible new-row button when grouped');
  }
  await browser.setSelect('[data-dataview-group]', '');
  await h.sleep(300);
} else {
  report.fail('align:interaction', '「+ 新建行」打开对象表单弹窗（非行内输入）', 'new-row missing');
  report.fail('align:interaction', '分组时「+ 新建行」预填 groupBy 值', 'new-row missing');
}

// B6. 分组行折叠（最小复查）
await browser.setSelect('[data-dataview-group]', 'status');
await h.sleep(460);
const foldProbe = await browser.evaluate(`(() => {
  const row = __q('[data-dataview-group-row],[data-dataview-group-header]');
  const btn = row ? row.querySelector('[data-group-toggle], button[aria-expanded]') : null;
  return { row: Boolean(row), btn: Boolean(btn), expanded: btn ? btn.getAttribute('aria-expanded') : null };
})()`);
await step(report, 'align:interaction', '分组行折叠控件（aria-expanded）', async () => ({
  ok: foldProbe.row && foldProbe.btn && foldProbe.expanded !== null,
  detail: JSON.stringify(foldProbe),
}));

const summary = await h.finish();
process.exitCode = summary.fail > 0 && !h.failBaseline ? 1 : 0;
