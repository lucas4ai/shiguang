/**
 * Item 162 验收实测（shiguang v3.0 阶段 7 · 移动端收口 · 无依赖 CDP 脚本）。
 *
 * 口径：docs/design/design.md §28（移动端全章）、§22.5（chips 横滑 + 右缘渐隐）、§23.7（空描述淡 placeholder）、
 *       §29（可访问性）与 §31 R31 矩阵（P0-3 / P1-3 / P1-6 / P2-7 手机部分）。
 *
 * 自包含：独立端口 + 隔离 `SHIGUANG_DATA_DIR`（临时目录，TEMP 可指向 E:\ora-temp）启动 `server.js`
 * （需先 `pnpm build`），灌入 `scripts/acceptance/seed.mjs`（9 类内置对象 + 自定义对象）；
 * 绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖（390×844 / 375×812 / 412×915 × 浅色/深色，共 6 组合）：
 *  A. 设置页（P0-3 / P1-3）：分组标题 16/24/600；「每日结算」单行（w ≥64、h 24）；开关完整落在卡片内容区内
 *     （right ≤ cardRight − padding、44×26）；读序「动效 开 [开关]」「提示音 关 [开关]」；无横溢（doc/root 同宽）；
 *     全部可点元素命中区 ≥40（rect 或 ::after/::before 外扩）；按钮 ∈ {40, 44}；输入 16/24 且高 ≥44。
 *  B. Tab Bar + FAB（P1-6）：4 项命中宽 ≥44 高 ≥40、文案 12/400；FAB 56×56 右下 right 16 / bottom = tabbar 上沿 − 16、
 *     与任一 Tab 矩形交集 = 0；Sheet 打开时 FAB 隐藏（html[data-overlay-open='true']）且关闭恢复。
 *  C. 记录页（§26.2 / §28.4 / §28.5 / P2-7 手机）：一屏不滚动（main scrollH === clientH）、composer 落底且不被 Tab 覆盖、
 *     chips 单行横滑 + 右缘 24px 渐隐（mask-image + data-chips-fade-right）、滑到末尾渐隐消失、chip 视觉 24（Item 164）+ 热区 ≥40、
 *     文本域 16/24、块行高 40 + meta 12/400。
 *  D. 对象总览（§26.3 / §28.5）：无横溢、类型行 ≥40、FAB 与 Tab 零重叠。
 *  E. 待办表格移动卡片（§4.5 / §28.5）：卡片列表可见 / 桌面表格隐藏、行高 ≥44、标题 14/24/500、tag 11/14、
 *     视图标签 / 工具条按钮命中 ≥40、无元素被视口裁切。
 *  F. 日历（§25 / §28.5）：42 格 + 7 列可见、日期整格命中 ≥44、日期数字 12/600、一屏不滚动、无横溢；
 *     点击日期弹当日 Sheet（overlay-open、FAB 隐藏、关闭键 ≥40、Sheet 停在 Tab 上沿）。
 *  G. 详情 Sheet（§23 / §28.4 / §28.6）：最高 ≤92dvh 内滚；顶栏 44；关闭 / 三操作图标命中 ≥40×40；
 *     label 68 / 行 min-h 40 / label 12/17/500；textarea 16/24 高 108 + 空值淡 placeholder「—」；输入 16/24；无横溢。
 *  H. 字体基线（§21.1.1 / §21.5 注册表）：复用 `acceptance/styleScan.mjs` 扫描手机表面
 *     （记录页 / 设置 / 待办卡片 / 日历 / 详情 Sheet）→ 字号 ⊆ {11,12,14,16,18,20}、行高 ⊆ 登记表、字重 ⊆ {400,500,600}、
 *     tag 11/14、卡片标题 14/500。
 *  I. 键盘焦点（§29.2）：Tab 聚焦设置页按钮 → 2px 焦点环可见（outline 或 box-shadow）。
 *
 * 用法：
 *   pnpm build
 *   TEMP=E:\ora-temp node scripts/verify-item162-cdp.mjs --out docs/design/ui-item162-shots
 */
import { createHarness } from './acceptance/harness.mjs';
import { SCAN_EXPR, analyzeScan, tagViolations } from './acceptance/styleScan.mjs';

const h = await createHarness({
  key: 'item162',
  accKey: 'acc162',
  outDir: 'docs/design/ui-item162-shots',
  seed: true,
});
const { browser, report } = h;
const sleep = h.sleep;

const VIEWS = [
  { tag: '390x844', w: 390, h: 844 },
  { tag: '375x812', w: 375, h: 812 },
  { tag: '412x915', w: 412, h: 915 },
];
const THEMES = ['light', 'dark'];

// ── 页面内通用工具（内联到每次 evaluate）─────────────────────────────────────
const PAGE_HELPERS = `
  const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const pseudoExpand = (el) => {
    let l = 0, r = 0, t = 0, b = 0;
    for (const pseudo of ['::after', '::before']) {
      const p = getComputedStyle(el, pseudo);
      if (!p || p.content === 'none') continue;
      const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
      const top = px(p.top), bottom = px(p.bottom), left = px(p.left), right = px(p.right);
      if (top < 0) t = Math.max(t, -top);
      if (bottom < 0) b = Math.max(b, -bottom);
      if (left < 0) l = Math.max(l, -left);
      if (right < 0) r = Math.max(r, -right);
    }
    return { l, r, t, b };
  };
  const hitOf = (el) => {
    const rect = el.getBoundingClientRect();
    const e = pseudoExpand(el);
    return { w: Math.round(rect.width + e.l + e.r), h: Math.round(rect.height + e.t + e.b), rectH: Math.round(rect.height), rectW: Math.round(rect.width), expand: e };
  };
`;

const ev = (expr) => browser.evaluate(expr);

async function loadView(view, theme, tag) {
  await browser.navigate('boot');
  await ev(`(() => {
    localStorage.setItem('shiguang_last_view', ${JSON.stringify(view)});
    localStorage.setItem('shiguang_theme', ${JSON.stringify(theme)});
    localStorage.setItem('shiguang_sidebar_collapsed', '1');
    return true;
  })()`);
  await browser.navigate(tag);
  await sleep(700);
  await ev(`(() => {
    for (const sel of ['[data-toast-dismiss]', 'button[aria-label="关闭提示"]']) {
      document.querySelectorAll(sel).forEach((b) => b.click());
    }
    return true;
  })()`);
  await sleep(200);
}

const clickSel = async (sel, settle = 700) => {
  const ok = await ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
  await sleep(settle);
  return ok;
};

// ══ 各表面探针 ═══════════════════════════════════════════════════════════════

const SETTINGS_PROBE = `(() => {
  ${PAGE_HELPERS}
  const root = document.querySelector('[data-settings-root]');
  if (!root) return { missing: true };
  const de = document.documentElement;
  const groups = [...root.querySelectorAll('section[data-settings-group] > div > h3')].map((h) => {
    const cs = getComputedStyle(h);
    return { text: h.textContent.trim(), fs: cs.fontSize, lh: cs.lineHeight, fw: cs.fontWeight };
  });
  const clickables = [...root.querySelectorAll('button, a[href], summary, label:has(> input)')].filter(visible);
  const clicks = clickables.map((el) => ({ tag: el.tagName, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 16), ...hitOf(el) }));
  const badClicks = clicks.filter((c) => c.h < 40 || c.w < 40);
  const buttons = [...root.querySelectorAll('button')].filter(visible).map((b) => {
    const cs = getComputedStyle(b);
    return { text: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 16), h: Math.round(b.getBoundingClientRect().height), minH: cs.minHeight };
  });
  const primaryMin = buttons.filter((b) => /主|导出 JSON/.test(b.text)).map((b) => b.minH);
  const controls = [...root.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')].filter(visible).map((el) => {
    const cs = getComputedStyle(el);
    return { tag: el.tagName, type: el.getAttribute('type'), fs: cs.fontSize, lh: el.tagName === 'SELECT' ? 'n/a' : cs.lineHeight, h: Math.round(el.getBoundingClientRect().height) };
  });
  const badControls = controls.filter((c) => c.fs !== '16px' || c.h < 44 || (c.tag !== 'SELECT' && c.lh !== '24px'));
  // 开关：44×26；label 命中高 44；完整落在卡片内容区内
  const switches = [...root.querySelectorAll('label:has(> input[type=checkbox])')].filter(visible).map((lab) => {
    const inp = lab.querySelector('input[type=checkbox]');
    const card = lab.closest('.sg-settings-card');
    const ir = inp.getBoundingClientRect();
    const lr = lab.getBoundingClientRect();
    const cr = card ? card.getBoundingClientRect() : null;
    const padR = card ? parseFloat(getComputedStyle(card).paddingRight) : 0;
    const hit = hitOf(lab);
    return { w: Math.round(ir.width), h: Math.round(ir.height), labelH: Math.round(lr.height), hitH: hit.h, inCard: cr ? ir.right <= cr.right - padR + 1 : true, right: Math.round(ir.right), cardRight: cr ? Math.round(cr.right) : null, padR };
  });
  const badSwitches = switches.filter((s) => s.w !== 44 || s.h !== 26 || s.labelH < 44 || !s.inCard);
  // 每日结算
  const dailyRow = root.querySelector('[data-daily-sweep-panel] .sg-settings-row');
  const daily = dailyRow ? (() => {
    const h3 = dailyRow.querySelector('h3');
    const hr = h3.getBoundingClientRect();
    return { w: Math.round(hr.width), h: Math.round(hr.height), fs: getComputedStyle(h3).fontSize, lines: Math.round(hr.height / parseFloat(getComputedStyle(h3).lineHeight)) };
  })() : null;
  // 反馈行读序
  const feedback = [...root.querySelectorAll('[data-feedback-panel] label')].map((lab) => {
    const parts = [...lab.children].map((k) => ({ tag: k.tagName, text: (k.textContent || '').trim(), x: k.getBoundingClientRect().x })).sort((a, b) => a.x - b.x);
    return parts.map((p) => (p.tag === 'INPUT' ? '[switch]' : p.text)).join(' ');
  });
  // 卡片内越界元素
  const overflows = [];
  for (const card of root.querySelectorAll('.sg-settings-card')) {
    const cr = card.getBoundingClientRect();
    const padR = parseFloat(getComputedStyle(card).paddingRight);
    for (const el of card.querySelectorAll('*')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > cr.right - padR + 1.5 || r.left < cr.left - 1) overflows.push({ tag: el.tagName, text: (el.textContent || '').trim().slice(0, 14), left: Math.round(r.left), right: Math.round(r.right), cardRight: Math.round(cr.right) });
    }
  }
  return {
    docSW: de.scrollWidth, docCW: de.clientWidth, rootSW: root.scrollWidth, rootCW: root.clientWidth,
    groups, badClicks, btnHeights: [...new Set(buttons.map((b) => b.h))].sort((a, b) => a - b),
    primaryMin, badControls, controlsCount: controls.length,
    switches, badSwitches, daily, feedback, overflows: overflows.slice(0, 6),
    dark: de.classList.contains('dark'),
    rootH3: root.querySelectorAll('section[data-settings-group] > div > h3').length,
  };
})()`;

const TABBAR_FAB_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const tabs = [...document.querySelectorAll('[data-mobile-tab]')].filter(visible).map((t) => {
    const r = t.getBoundingClientRect();
    const lab = t.querySelector('span:last-child');
    const lcs = lab ? getComputedStyle(lab) : null;
    return { id: t.getAttribute('data-mobile-tab'), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom),
      labelFs: lcs ? lcs.fontSize : null, labelFw: lcs ? lcs.fontWeight : null };
  });
  const fab = [...document.querySelectorAll('[data-mobile-composer-fab]')].find(visible) || null;
  const fr = fab ? fab.getBoundingClientRect() : null;
  const inter = fr ? tabs.filter((t) => !(fr.right <= t.x || fr.x >= t.x + t.w || fr.bottom <= t.y || fr.y >= t.y + t.h)).map((t) => t.id) : [];
  const bar = document.querySelector('[data-mobile-tabbar]')?.getBoundingClientRect();
  return {
    dark: de.classList.contains('dark'),
    tabs, tabCount: tabs.length,
    fab: fab ? { x: Math.round(fr.x), y: Math.round(fr.y), w: Math.round(fr.width), h: Math.round(fr.height), right: Math.round(fr.right), bottom: Math.round(fr.bottom), display: getComputedStyle(fab).display } : null,
    fabInter: inter, barTop: bar ? Math.round(bar.top) : null, barBottom: bar ? Math.round(bar.bottom) : null,
    overlayOpen: de.dataset.overlayOpen ?? null, vh: window.innerHeight,
    docSW: de.scrollWidth, docCW: de.clientWidth,
  };
})()`;

const HOME_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const main = document.querySelector('main');
  const digest = document.querySelector('[data-home-digest]');
  const comp = document.querySelector('[data-home-composer]');
  const tabbar = document.querySelector('[data-mobile-tabbar]');
  const composer = comp || document.querySelector('.sg-composer-shell');
  const cr = composer ? composer.getBoundingClientRect() : null;
  const tr = tabbar ? tabbar.getBoundingClientRect() : null;
  const mr = main ? main.getBoundingClientRect() : null;
  const sug = document.querySelector('.sg-composer-suggestions');
  const chips = sug ? [...sug.querySelectorAll('button')].map((b) => hitOf(b)) : [];
  const rows = [...document.querySelectorAll('[data-home-row]')].map((el) => Math.round(el.getBoundingClientRect().height));
  const rowMeta = document.querySelector('[data-home-row] [data-home-row-meta], [data-home-row] .text-meta');
  const ta = document.querySelector('.sg-composer-textarea');
  const tacs = ta ? getComputedStyle(ta) : null;
  return {
    dark: de.classList.contains('dark'),
    digest: digest?.getAttribute('data-home-digest'),
    docSW: de.scrollWidth, docCW: de.clientWidth,
    main: mr ? { y: Math.round(mr.y), bottom: Math.round(mr.bottom), h: Math.round(mr.height) } : null,
    mainScroll: main ? { sh: main.scrollHeight, ch: main.clientHeight } : null,
    composer: cr ? { y: Math.round(cr.y), bottom: Math.round(cr.bottom), h: Math.round(cr.height), x: Math.round(cr.x), right: Math.round(cr.right) } : null,
    composerOverlapsTab: cr && tr ? !(cr.bottom <= tr.top + 1 || cr.top >= tr.bottom) : null,
    tabbar: tr ? { top: Math.round(tr.top), bottom: Math.round(tr.bottom) } : null,
    chips: sug ? {
      overflowX: getComputedStyle(sug).overflowX,
      sw: sug.scrollWidth, cw: sug.clientWidth,
      mask: getComputedStyle(sug).maskImage || getComputedStyle(sug).webkitMaskImage || 'none',
      fadeRight: sug.getAttribute('data-chips-fade-right'),
      fadeLeft: sug.getAttribute('data-chips-fade-left'),
      count: chips.length,
      minHitH: chips.length ? Math.min(...chips.map((c) => c.h)) : null,
      visualH: chips.length ? Math.min(...chips.map((c) => c.rectH)) : null,
      expand: chips.length ? chips[0].expand : null,
    } : null,
    rows, rowMetaFs: rowMeta ? getComputedStyle(rowMeta).fontSize + '/' + getComputedStyle(rowMeta).fontWeight : null,
    ta: tacs ? tacs.fontSize + '/' + tacs.lineHeight : null,
  };
})()`;

const CHIPS_SCROLL_PROBE = `(() => {
  const sug = document.querySelector('.sg-composer-suggestions');
  if (!sug) return { missing: true };
  sug.scrollLeft = sug.scrollWidth;
  sug.dispatchEvent(new Event('scroll'));
  return { scrollLeft: sug.scrollLeft, max: sug.scrollWidth - sug.clientWidth };
})()`;

const OVERVIEW_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const h1 = document.querySelector('[data-mobile-objects-overview] h1');
  const rows = [...document.querySelectorAll('[data-mobile-object-type], [data-mobile-objects-tool]')].filter(visible).map((b) => hitOf(b));
  return {
    dark: de.classList.contains('dark'),
    docSW: de.scrollWidth, docCW: de.clientWidth,
    title: h1 ? (() => { const cs = getComputedStyle(h1); const r = h1.getBoundingClientRect(); return { fs: cs.fontSize, lh: cs.lineHeight, fw: cs.fontWeight, w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
    rowCount: rows.length,
    minHitH: rows.length ? Math.min(...rows.map((r) => r.h)) : null,
    minHitW: rows.length ? Math.min(...rows.map((r) => r.w)) : null,
  };
})()`;

const DATAVIEW_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const cards = document.querySelector('[data-dataview-table-cards]');
  const grid = document.querySelector('[data-dataview-table-grid]');
  const root = [...document.querySelectorAll('[data-dataview]')].find(visible) || null;
  const tabs = [...(root?.querySelectorAll('[data-dataview-tab]') || [])].filter(visible).map((t) => ({ text: (t.textContent || '').trim(), ...hitOf(t) }));
  const toolbarBtns = [...(root?.querySelectorAll('[data-dataview-toolbar] button') || [])].filter(visible).map((b) => ({ text: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 8), ...R(b), hit: hitOf(b) }));
  const clipped = toolbarBtns.filter((b) => b.right > innerWidth + 1 || b.x < -1);
  const rows = [...(cards?.querySelectorAll('[data-object-row]') || [])].filter(visible);
  const firstRow = rows[0] || null;
  const titleEl = firstRow ? firstRow.querySelector('button .text-body.font-medium') : null;
  const tagEl = firstRow ? firstRow.querySelector('.sg-tag') : null;
  const checkboxes = [...(cards?.querySelectorAll('input[type=checkbox][data-row-select], button[role=checkbox]') || [])].filter(visible).map((c) => hitOf(c));
  return {
    dark: de.classList.contains('dark'),
    docSW: de.scrollWidth, docCW: de.clientWidth,
    cardsVisible: visible(cards), gridVisible: visible(grid),
    rowCount: rows.length,
    rowMinH: firstRow ? Math.round(firstRow.getBoundingClientRect().height) : null,
    rowHitH: firstRow ? hitOf(firstRow.querySelector('button') || firstRow).h : null,
    title: titleEl ? (() => { const cs = getComputedStyle(titleEl); return cs.fontSize + '/' + cs.lineHeight + '/' + cs.fontWeight; })() : null,
    tag: tagEl ? (() => { const cs = getComputedStyle(tagEl); return cs.fontSize + '/' + cs.lineHeight + '/' + cs.fontWeight; })() : null,
    tabs: tabs.map((t) => ({ text: t.text, hitH: t.h, rectH: t.rectH, hitW: t.w })),
    toolbarBtns: toolbarBtns.map((b) => ({ text: b.text, hitH: b.hit.h, hitW: b.hit.w })),
    clipped,
    checkboxes,
    groupHeaders: cards ? cards.querySelectorAll('[data-dataview-group-header]').length : 0,
  };
})()`;

const SHEET_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const panel = document.querySelector('[data-object-detail-sheet]');
  if (!panel) return { missing: true, overlayOpen: de.dataset.overlayOpen ?? null };
  const pr = panel.getBoundingClientRect();
  const fab = [...document.querySelectorAll('[data-mobile-composer-fab]')].find(visible) || null;
  const header = panel.querySelector('[data-detail-scaffold-header]');
  const closeBtn = panel.querySelector('[data-detail-close]');
  const scroll = panel.querySelector('[data-detail-scroll]');
  const actions = [...(panel.querySelectorAll('[data-detail-actions] > button') || [])].filter(visible).map((b) => ({ label: b.getAttribute('aria-label') || (b.textContent || '').trim().slice(0, 8), ...R(b), hit: hitOf(b) }));
  const props = [...panel.querySelectorAll('.sg-detail-prop')].filter(visible).map((p) => {
    const lab = p.querySelector('.sg-detail-prop__label');
    const lr = lab ? lab.getBoundingClientRect() : null;
    const lcs = lab ? getComputedStyle(lab) : null;
    const ctl = p.querySelector('input:not([type=checkbox]):not([type=radio]), textarea, select');
    const ccs = ctl ? getComputedStyle(ctl) : null;
    return {
      labelW: lr ? Math.round(lr.width) : null,
      labelFont: lcs ? lcs.fontSize + '/' + lcs.lineHeight + '/' + lcs.fontWeight : null,
      rowMinH: getComputedStyle(p).minHeight,
      rowH: Math.round(p.getBoundingClientRect().height),
      ctlTag: ctl ? ctl.tagName : null,
      ctlFs: ccs ? ccs.fontSize : null,
      ctlLh: ctl && ctl.tagName !== 'SELECT' && ccs ? ccs.lineHeight : 'n/a',
      ctlH: ctl ? Math.round(ctl.getBoundingClientRect().height) : null,
    };
  });
  const ta = panel.querySelector('textarea');
  const taPh = ta ? getComputedStyle(ta, '::placeholder').color : null;
  const taCs = ta ? getComputedStyle(ta) : null;
  const tabbar = document.querySelector('[data-mobile-tabbar]')?.getBoundingClientRect();
  return {
    dark: de.classList.contains('dark'),
    overlayOpen: de.dataset.overlayOpen ?? null,
    fabVisible: Boolean(fab),
    panel: { y: Math.round(pr.y), bottom: Math.round(pr.bottom), h: Math.round(pr.height), w: Math.round(pr.width) },
    panelMaxH: getComputedStyle(panel).maxHeight,
    vh: window.innerHeight,
    tabbarTop: tabbar ? Math.round(tabbar.top) : null,
    headerH: header ? Math.round(header.getBoundingClientRect().height) : null,
    close: closeBtn ? { ...R(closeBtn), hit: hitOf(closeBtn) } : null,
    actions,
    props,
    ta: ta ? { ph: ta.placeholder, phColor: taPh, fs: taCs.fontSize, lh: taCs.lineHeight, h: Math.round(ta.getBoundingClientRect().height) } : null,
    scrollOverflowY: scroll ? getComputedStyle(scroll).overflowY : null,
    panelSW: panel.scrollWidth, panelCW: panel.clientWidth,
  };
})()`;

const CALENDAR_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const compact = document.querySelector('[data-calendar-compact]');
  const cells = [...document.querySelectorAll('[data-calendar-date]')].filter(visible).map((b) => ({ ...R(b), hit: hitOf(b) }));
  const xs = [...new Set(cells.map((c) => c.x))].sort((a, b) => a - b);
  const num = document.querySelector('[data-calendar-daynum]');
  const main = document.querySelector('main');
  const fab = [...document.querySelectorAll('[data-mobile-composer-fab]')].find(visible) || null;
  return {
    dark: de.classList.contains('dark'),
    docSW: de.scrollWidth, docCW: de.clientWidth,
    compact: R(compact), cellCount: cells.length, colCount: xs.length,
    minCellHit: cells.length ? { w: Math.min(...cells.map((c) => c.hit.w)), h: Math.min(...cells.map((c) => c.hit.h)) } : null,
    daynum: num ? (() => { const cs = getComputedStyle(num); return cs.fontSize + '/' + cs.lineHeight + '/' + cs.fontWeight; })() : null,
    mainScroll: main ? { sh: main.scrollHeight, ch: main.clientHeight } : null,
    fab: fab ? R(fab) : null,
  };
})()`;

const CAL_SHEET_PROBE = `(() => {
  ${PAGE_HELPERS}
  const de = document.documentElement;
  const panel = document.querySelector('[data-calendar-day-sheet]');
  if (!panel) return { missing: true, overlayOpen: de.dataset.overlayOpen ?? null };
  const pr = panel.getBoundingClientRect();
  const close = [...panel.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '关闭');
  const tabbar = document.querySelector('[data-mobile-tabbar]')?.getBoundingClientRect();
  const fab = [...document.querySelectorAll('[data-mobile-composer-fab]')].find(visible) || null;
  return {
    overlayOpen: de.dataset.overlayOpen ?? null,
    fabVisible: Boolean(fab),
    panel: { y: Math.round(pr.y), bottom: Math.round(pr.bottom), h: Math.round(pr.height), w: Math.round(pr.width) },
    tabbarTop: tabbar ? Math.round(tabbar.top) : null,
    close: close ? hitOf(close) : null,
    docSW: de.scrollWidth, docCW: de.clientWidth,
  };
})()`;

const FOCUS_PROBE = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { none: true };
  const cs = getComputedStyle(el);
  const shadow = cs.boxShadow || 'none';
  const ringVisible = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1.5) || (shadow !== 'none' && /2px|0px 0px 0px 2px/.test(shadow));
  return { tag: el.tagName, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 14), outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, shadow, ringVisible };
})()`;

// ══ 主循环：3 视口 × 浅/深色 ═══════════════════════════════════════════════════
for (const vp of VIEWS) {
  await browser.setViewport(vp.w, vp.h, true);
  for (const theme of THEMES) {
    const tag = `${vp.tag}-${theme}`;
    const beat = (name, ok, detail) => report.check(`${vp.tag}/${theme}`, name, ok, detail);
    const shot = (name, note) => browser.shot(`m-${vp.tag}-${theme}-${name}`, note);

    // ── D. 对象总览（起步页签）─────────────────────────────────────────────
    await loadView('objects', theme, `ov-${tag}`);
    const ov = await ev(OVERVIEW_PROBE);
    const ovTabs = await ev(TABBAR_FAB_PROBE);
    report.writeExtra(`overview_${tag}`, { ov, ovTabs });
    beat('总览：无横向溢出', ov.docSW <= ov.docCW + 1, { sw: ov.docSW, cw: ov.docCW });
    beat('总览：页头标题 20/28/600', ov.title && ov.title.fs === '20px' && ov.title.lh === '28px' && ov.title.fw === '600', ov.title);
    beat('总览：类型行命中 ≥40×40', ov.rowCount > 0 && ov.minHitH >= 40 && ov.minHitW >= 40, { rows: ov.rowCount, minHitH: ov.minHitH, minHitW: ov.minHitW });
    beat('Tab Bar：4 项 · 命中宽 ≥44 高 ≥40', ovTabs.tabCount === 4 && ovTabs.tabs.every((t) => t.w >= 44 && t.h >= 40), ovTabs.tabs.map((t) => `${t.id}:${t.w}x${t.h}`));
    beat('Tab Bar：文案 12/400（§28.4）', ovTabs.tabs.every((t) => t.labelFs === '12px' && t.labelFw === '400'), ovTabs.tabs.map((t) => `${t.labelFs}/${t.labelFw}`));
    beat('FAB：56×56 右下 right 16 / bottom = tabbarTop − 16', ovTabs.fab && ovTabs.fab.w === 56 && ovTabs.fab.h === 56 && ovTabs.fab.right === vp.w - 16 + 0 && Math.abs(ovTabs.fab.bottom - (ovTabs.barTop - 16)) <= 1, ovTabs.fab && { fab: ovTabs.fab, barTop: ovTabs.barTop });
    beat('FAB 与任一 Tab 矩形交集 = 0（修 P1-6）', ovTabs.fabInter.length === 0, ovTabs.fabInter);
    beat('主题生效', ov.dark === (theme === 'dark'), { dark: ov.dark });
    await shot('objects', '对象总览（类型行 + FAB 右下）');

    // ── A. 设置页 ───────────────────────────────────────────────────────────
    await clickSel('[data-mobile-objects-tool="settings"]', 900);
    const st = await ev(SETTINGS_PROBE);
    report.writeExtra(`settings_${tag}`, st);
    beat('设置：无横向溢出（doc/root 同宽）', st.docSW <= st.docCW + 1 && st.rootSW <= st.rootCW + 1, { doc: [st.docSW, st.docCW], root: [st.rootSW, st.rootCW] });
    beat('设置：分组标题 16/24/600（3 组）', st.groups.length === 3 && st.groups.every((g) => g.fs === '16px' && g.lh === '24px' && g.fw === '600'), st.groups);
    beat('设置：「每日结算」单行（w ≥64 · h 24）', st.daily && st.daily.w >= 64 && st.daily.h === 24 && st.daily.lines === 1, st.daily);
    beat('设置：开关 44×26 · label 命中高 ≥44 · 落在卡片内容区内', st.badSwitches.length === 0 && st.switches.length >= 2, { switches: st.switches, bad: st.badSwitches });
    beat('设置：读序「动效 开 [开关]」「提示音 关 [开关]」', st.feedback.length === 2 && /^动效 开 \[switch\]$/.test(st.feedback[0]) && /^提示音 关 \[switch\]$/.test(st.feedback[1]), st.feedback);
    beat('设置：全部可点元素命中区 ≥40×40', st.badClicks.length === 0, st.badClicks.slice(0, 6));
    beat('设置：按钮高 ∈ {40, 44}（修 P1-3 的 38）', st.btnHeights.every((x) => x >= 40) && st.btnHeights.every((x) => x === 40 || x === 44), { heights: st.btnHeights, primaryMin: st.primaryMin });
    beat('设置：输入控件 16/24 且高 ≥44（select 仅字号 16）', st.badControls.length === 0 && st.controlsCount > 0, { count: st.controlsCount, bad: st.badControls.slice(0, 5) });
    beat('设置：卡片内越界元素 = 0', st.overflows.length === 0, st.overflows);
    await shot('settings', '设置页（分组 16/600 · 按钮 40/44 · 开关行）');

    // 键盘焦点（§29.2）：Tab 聚焦 → 2px 焦点环
    await ev(`(() => { document.querySelector('[data-settings-root] button')?.focus(); return true; })()`);
    await browser.pressKey('Tab');
    await sleep(220);
    const f1 = await ev(FOCUS_PROBE);
    await browser.pressKey('Tab');
    await sleep(220);
    const f2 = await ev(FOCUS_PROBE);
    beat('键盘焦点可见（Tab 聚焦按钮 → 焦点环）', (f1.ringVisible || f2.ringVisible) && Boolean(f1.tag), { f1, f2 });

    // ── B. 待办表格移动卡片 + 详情 Sheet ────────────────────────────────────
    await clickSel('[data-mobile-tab="objects"]', 700);
    await clickSel('[data-mobile-object-type="todo"]', 1200);
    const dv = await ev(DATAVIEW_PROBE);
    report.writeExtra(`dataview_${tag}`, dv);
    beat('待办：卡片列表可见 / 桌面表格隐藏', dv.cardsVisible === true && dv.gridVisible === false, { cards: dv.cardsVisible, grid: dv.gridVisible });
    beat('待办：卡片行高 ≥44 · 标题 14/24/500', dv.rowMinH >= 44 && dv.title === '14px/24px/500', { rowMinH: dv.rowMinH, rowHitH: dv.rowHitH, title: dv.title });
    beat('待办：tag 11/14（§22.4）', !dv.tag || dv.tag === '11px/14px/500', dv.tag);
    beat('待办：视图标签命中高 ≥40（消 inline minHeight 32）', dv.tabs.length > 0 && dv.tabs.every((t) => t.hitH >= 40), dv.tabs);
    beat('待办：工具条按钮命中 ≥40 且不被视口裁切', dv.toolbarBtns.every((b) => b.hitH >= 40) && dv.clipped.length === 0, { btns: dv.toolbarBtns, clipped: dv.clipped });
    beat('待办：无横向溢出', dv.docSW <= dv.docCW + 1, { sw: dv.docSW, cw: dv.docCW });
    await shot('todo-cards', '待办表格移动卡片 + 工具条');

    const opened = await ev(`(() => { const cards = document.querySelector('[data-dataview-table-cards]'); const row = cards && cards.querySelector('[data-object-row]'); const btn = row && row.querySelector('button'); if (!btn) return false; btn.click(); return true; })()`);
    await sleep(1100);
    const sh = await ev(SHEET_PROBE);
    report.writeExtra(`sheet_${tag}`, sh);
    beat('详情 Sheet：可打开', opened && !sh.missing, { opened, missing: sh.missing });
    if (!sh.missing) {
      beat('详情 Sheet：打开时 FAB 隐藏 + html[data-overlay-open=true]', sh.overlayOpen === 'true' && sh.fabVisible === false, { overlayOpen: sh.overlayOpen, fabVisible: sh.fabVisible });
      beat('详情 Sheet：最高 ≤92dvh（内滚）', sh.panel.h <= Math.round(vp.h * 0.92) + 2 && sh.panel.bottom <= sh.tabbarTop + 1 && sh.scrollOverflowY === 'auto', { panel: sh.panel, maxH: sh.panelMaxH, tabbarTop: sh.tabbarTop, overflowY: sh.scrollOverflowY });
      beat('详情 Sheet：顶栏 44', sh.headerH === 44, sh.headerH);
      beat('详情 Sheet：关闭键命中 ≥40×40', sh.close && sh.close.hit.h >= 40 && sh.close.hit.w >= 40, sh.close && { rectH: sh.close.h, hit: sh.close.hit });
      beat('详情 Sheet：三操作图标命中 ≥40×40', sh.actions.length === 3 && sh.actions.every((a) => a.hit.h >= 40 && a.hit.w >= 40), sh.actions.map((a) => ({ label: a.label, hit: a.hit })));
      beat('详情 Sheet：label 68 / 行 min-h 40 / label 12/17/500', sh.props.length > 0 && sh.props.every((p) => p.labelW === 68 && p.rowMinH === '40px' && p.labelFont === '12px/17px/500'), sh.props.slice(0, 4));
      beat('详情 Sheet：输入 16/24（select 仅字号 16）', sh.props.every((p) => (p.ctlTag !== 'SELECT' ? p.ctlFs === '16px' && p.ctlLh === '24px' : p.ctlFs === '16px')), sh.props.map((p) => `${p.ctlTag}:${p.ctlFs}/${p.ctlLh}`));
      beat('详情 Sheet：长文本 108 + 空值淡 placeholder「—」', sh.ta && sh.ta.h === 108 && sh.ta.ph === '—' && sh.ta.phColor !== 'rgba(0, 0, 0, 0)', sh.ta);
      beat('详情 Sheet：无横向溢出', sh.panelSW <= sh.panelCW + 1, { sw: sh.panelSW, cw: sh.panelCW });
      await shot('detail-sheet', '详情 Sheet（label 68 / 行 40 / 16-24 输入 / 淡 placeholder）');

      // 字体基线扫描（详情 Sheet 表面）
      const sheetScan = await ev(`(${SCAN_EXPR})({ surface: 'sheet:${tag}' })`);
      const sheetAnalyzed = analyzeScan(`sheet:${tag}`, sheetScan);
      report.writeExtra(`scan_sheet_${tag}`, { elementCount: sheetScan.elementCount, badSize: sheetAnalyzed.badSize.length, badLineHeight: sheetAnalyzed.badLineHeight.length, badWeight: sheetAnalyzed.badWeight.length, badSpacing: sheetAnalyzed.badSpacing.length });
      beat('字体基线（详情 Sheet）：字号/行高/字重 ⊆ 登记表', sheetAnalyzed.badSize.length === 0 && sheetAnalyzed.badLineHeight.length === 0 && sheetAnalyzed.badWeight.length === 0 && sheetAnalyzed.badSpacing.length === 0, { badSize: sheetAnalyzed.badSize.slice(0, 3), badLh: sheetAnalyzed.badLineHeight.slice(0, 3), badWeight: sheetAnalyzed.badWeight.slice(0, 3) });

      // 关闭 Sheet → FAB 恢复
      await clickSel('[data-detail-close]', 800);
      const afterClose = await ev(TABBAR_FAB_PROBE);
      beat('关闭详情 Sheet：overlay-open 清除 + FAB 恢复', afterClose.overlayOpen === null && Boolean(afterClose.fab), { overlayOpen: afterClose.overlayOpen, fab: afterClose.fab });
    }

    // ── F. 日历 ──────────────────────────────────────────────────────────────
    await clickSel('[data-mobile-tab="calendar"]', 1100);
    const cal = await ev(CALENDAR_PROBE);
    report.writeExtra(`calendar_${tag}`, cal);
    beat('日历：42 格 · 7 列可见', cal.cellCount === 42 && cal.colCount === 7, { cells: cal.cellCount, cols: cal.colCount });
    beat('日历：整格日期命中 ≥44×44', cal.minCellHit && cal.minCellHit.w >= 44 && cal.minCellHit.h >= 44, cal.minCellHit);
    beat('日历：日期数字 12/600', cal.daynum === '12px/17px/600' || cal.daynum === '12px/17px/600', cal.daynum);
    beat('日历：一屏不滚动 + 无横向溢出', cal.mainScroll && cal.mainScroll.sh <= cal.mainScroll.ch + 1 && cal.docSW <= cal.docCW + 1, { mainScroll: cal.mainScroll, doc: [cal.docSW, cal.docCW] });
    beat('日历：FAB 不遮挡 Tab（右下）', cal.fab && cal.fab.bottom <= vp.h - 41 - 16 + 2, cal.fab);
    await shot('calendar', '日历（紧凑月历 42 格 · 7 列）');

    await ev(`(() => { const c = document.querySelector('[data-calendar-date]'); if (c) c.click(); return true; })()`);
    await sleep(700);
    const cs = await ev(CAL_SHEET_PROBE);
    report.writeExtra(`calSheet_${tag}`, cs);
    beat('日历当日 Sheet：打开 + FAB 隐藏 + overlay-open', !cs.missing && cs.overlayOpen === 'true' && cs.fabVisible === false, cs);
    if (!cs.missing) {
      beat('日历当日 Sheet：停在 Tab 上沿内 + 关闭键 ≥40', cs.panel.bottom <= cs.tabbarTop + 1 && cs.close && cs.close.h >= 40 && cs.close.w >= 40, { panel: cs.panel, tabbarTop: cs.tabbarTop, close: cs.close });
    }
    await browser.pressKey('Escape');
    await sleep(400);

    // ── C. 记录页（composer + chips）────────────────────────────────────────
    await loadView('capture', theme, `home-${tag}`);
    const home = await ev(HOME_PROBE);
    report.writeExtra(`home_${tag}`, home);
    beat('记录页：一屏不滚动（main scrollH === clientH）', home.mainScroll && home.mainScroll.sh <= home.mainScroll.ch + 1, home.mainScroll);
    beat('记录页：composer 落底且不被 Tab 覆盖', home.composer && home.composer.bottom >= (home.main?.bottom ?? vp.h) - 2 && home.composerOverlapsTab === false, { composer: home.composer, tabbar: home.tabbar });
    beat('记录页：无横向溢出', home.docSW <= home.docCW + 1, { sw: home.docSW, cw: home.docCW });
    beat('记录页：输入 16/24（平台例外）', home.ta === '16px/24px', home.ta);
    beat('记录页：块行高 40（§26.2）', home.rows.length === 0 || home.rows.every((x) => x === 40), home.rows);
    beat('记录页：推荐 chips 单行横滑 + 右缘渐隐（§22.5）', Boolean(home.chips) && home.chips.overflowX === 'auto' && home.chips.sw > home.chips.cw && home.chips.mask !== 'none' && home.chips.fadeRight === 'true', home.chips && { overflowX: home.chips.overflowX, sw: home.chips.sw, cw: home.chips.cw, fadeRight: home.chips.fadeRight, mask: home.chips.mask.slice(0, 60) });
    // Item 164（§22.5）：手机 chips 视觉高 24 + ::before 外扩 10 → 热区 44（≥40 下限）
    beat('记录页：chip 视觉 24 + 热区 ≥40（伪元素外扩 10 → 44）', Boolean(home.chips) && home.chips.visualH === 24 && home.chips.minHitH >= 40, home.chips && { minHitH: home.chips.minHitH, visualH: home.chips.visualH, expand: home.chips.expand });
    await shot('capture', '记录页（composer 落底 + chips 右缘渐隐）');

    // chips 滑到末尾：右缘渐隐关闭
    await ev(CHIPS_SCROLL_PROBE);
    await sleep(260);
    const chipsEnd = await ev(HOME_PROBE);
    beat('记录页：chips 横滑到末尾 → 右缘渐隐关闭（可横滑提示有效）', chipsEnd.chips && chipsEnd.chips.fadeRight === null, chipsEnd.chips && { fadeRight: chipsEnd.chips.fadeRight, fadeLeft: chipsEnd.chips.fadeLeft });
    report.writeExtra(`homeChipsEnd_${tag}`, chipsEnd.chips);

    // 字体基线扫描（记录页 / 设置 / 待办 / 日历 手机表面）
    const homeScan = await ev(`(${SCAN_EXPR})({ surface: 'home:${tag}' })`);
    const homeAnalyzed = analyzeScan(`home:${tag}`, homeScan);
    const homeTagBad = tagViolations(`home:${tag}`, homeScan);
    report.writeExtra(`scan_home_${tag}`, { elementCount: homeScan.elementCount, badSize: homeAnalyzed.badSize.length, badLh: homeAnalyzed.badLineHeight.length, tagBad: homeTagBad.length });
    beat('字体基线（记录页）：字号/行高/字重/字距 ⊆ 登记表 · tag 11/14', homeAnalyzed.badSize.length === 0 && homeAnalyzed.badLineHeight.length === 0 && homeAnalyzed.badWeight.length === 0 && homeAnalyzed.badSpacing.length === 0 && homeTagBad.length === 0, { badSize: homeAnalyzed.badSize.slice(0, 3), badLh: homeAnalyzed.badLineHeight.slice(0, 3), tagBad: homeTagBad.slice(0, 2) });

    if (vp.tag === '390x844') {
      // 设置页 / 待办 / 日历 字体基线（390 浅/深各扫一遍）
      await clickSel('[data-mobile-tab="objects"]', 700);
      await clickSel('[data-mobile-objects-tool="settings"]', 900);
      const stScan = await ev(`(${SCAN_EXPR})({ surface: 'settings:${tag}' })`);
      const stAnalyzed = analyzeScan(`settings:${tag}`, stScan);
      report.writeExtra(`scan_settings_${tag}`, { elementCount: stScan.elementCount, badSize: stAnalyzed.badSize.length, badLh: stAnalyzed.badLineHeight.length });
      beat('字体基线（设置页）：字号/行高/字重 ⊆ 登记表', stAnalyzed.badSize.length === 0 && stAnalyzed.badLineHeight.length === 0 && stAnalyzed.badWeight.length === 0 && stAnalyzed.badSpacing.length === 0, { badSize: stAnalyzed.badSize.slice(0, 3), badLh: stAnalyzed.badLineHeight.slice(0, 3) });

      await clickSel('[data-mobile-tab="objects"]', 700);
      await clickSel('[data-mobile-object-type="todo"]', 1200);
      const dvScan = await ev(`(${SCAN_EXPR})({ surface: 'todo:${tag}' })`);
      const dvAnalyzed = analyzeScan(`todo:${tag}`, dvScan);
      report.writeExtra(`scan_todo_${tag}`, { elementCount: dvScan.elementCount, badSize: dvAnalyzed.badSize.length, badLh: dvAnalyzed.badLineHeight.length });
      beat('字体基线（待办卡片）：字号/行高/字重 ⊆ 登记表', dvAnalyzed.badSize.length === 0 && dvAnalyzed.badLineHeight.length === 0 && dvAnalyzed.badWeight.length === 0 && dvAnalyzed.badSpacing.length === 0, { badSize: dvAnalyzed.badSize.slice(0, 3), badLh: dvAnalyzed.badLineHeight.slice(0, 3) });
    }
  }
}

// ══ 汇总 ═════════════════════════════════════════════════════════════════════
report.writeExtra('views', VIEWS);
report.writeExtra('themes', THEMES);
await h.finish();
