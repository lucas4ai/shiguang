/**
 * Item 147 验收基线 · 共享样式扫描（styleScan.mjs）。
 *
 * 供 verify-v3-typography-cdp.mjs 使用（也供后续验收脚本复用）：
 *  - `SCAN_EXPR`：在页面内遍历所有「含直接文本节点且可见」的元素，采集
 *    fontSize / fontFamily / fontWeight / lineHeight / letterSpacing / textTransform，
 *    并带上上下文（表格标题、卡片/列表/看板首行文本、总览卡、tag、Markdown、katex、
 *    按钮高度、composer、日历、表头、占位符）与「文件猜测」；
 *    结果按签名聚合（count + 最多 3 个样本文本 + 选择器 + 类名 + 文件猜测），控制 metrics 体积。
 *  - `analyzeScan(items, rules)`：按 TYPOGRAPHY_RULES 允许集合产出违规明细。
 *  - `COMPOSER_PROBE` / `KATEX_PROBE` / `PLACEHOLDER_PROBE` 等专用探针。
 */
import { TYPOGRAPHY_RULES } from './contract.mjs';

export const SCAN_EXPR = `(options) => {
  const visible = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    if (el.closest('[hidden]')) return false;
    return true;
  };
  const shortEl = (el) => {
    const cls = typeof el.className === 'string' ? el.className.split(/\\s+/).filter(Boolean).slice(0, 3).join('.') : '';
    const dataAttrs = [...el.attributes].filter((a) => a.name.startsWith('data-')).slice(0, 1).map((a) => '[' + a.name + ']').join('');
    return el.tagName.toLowerCase() + (dataAttrs || '') + (cls ? '.' + cls : '');
  };
  const guessSource = (el) => {
    if (el.closest('.katex')) return 'src/index.css(.katex)';
    if (el.closest('.sg-md, .markdown-body')) return 'src/index.css(.sg-md)/src/components/MarkdownRenderer.tsx';
    if (el.closest('[data-overview-card]')) return 'src/components/ObjectOverviewCard.tsx';
    if (el.closest('[data-dataview-header]')) return 'src/components/dataview/DataViewTable.tsx(header)';
    if (el.closest('[data-dataview-table]')) return 'src/components/dataview/DataViewFieldCells.tsx';
    if (el.closest('[data-dataview-gallery]')) return 'src/components/dataview/DataViewGallery.tsx';
    if (el.closest('[data-dataview-board]')) return 'src/components/dataview/DataViewBoard.tsx';
    if (el.closest('[data-dataview-list]')) return 'src/components/dataview/DataViewList.tsx';
    if (el.closest('[data-dataview-feed]')) return 'src/components/dataview/DataViewFeed.tsx';
    if (el.closest('[data-dataview-timeline]')) return 'src/components/dataview/DataViewTimeline.tsx';
    if (el.closest('[data-dataview-tabs-wrap]')) return 'src/components/dataview/DataViewTabs.tsx';
    if (el.closest('[data-dataview-toolbar-wrap]')) return 'src/components/dataview/DataViewToolbar.tsx';
    if (el.closest('[data-dataview-field-config]')) return 'src/components/dataview/DataViewFieldConfig.tsx';
    if (el.closest('[data-dataview]')) return 'src/components/dataview/(view)';
    if (el.closest('.sg-tag')) return 'src/index.css(.sg-tag)';
    if (el.closest('.sg-composer-card, .sg-composer-stack, [data-home-composer]')) return 'src/features/CaptureComposer.tsx';
    if (el.closest('[data-settings-root]')) return 'src/features/settings/SettingsView.tsx';
    if (el.closest('.sg-calendar, [data-calendar-root]')) return 'src/index.css(.sg-calendar)/src/features/calendar/Calendar.tsx';
    if (el.closest('[data-progressive-sidebar], aside')) return 'src/components/ProgressiveSidebar.tsx';
    if (el.closest('[data-mobile-tab], [data-mobile-tabbar]')) return 'src/components/MobileTabBar.tsx';
    return 'src/(unknown)';
  };
  const firstTextParent = (card) => {
    if (!card) return null;
    const w = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (!n.nodeValue || !n.nodeValue.trim()) continue;
      const p = n.parentElement;
      if (!p) continue;
      // 跳过封面首字等 aria-hidden 装饰（画廊 cover = 18/600 首字，不是卡片标题）
      if (p.closest('[aria-hidden="true"]')) continue;
      return p;
    }
    return null;
  };
  const cardCache = new WeakMap();
  const isFirstInCard = (card, el) => {
    if (!card) return false;
    if (!cardCache.has(card)) cardCache.set(card, firstTextParent(card));
    return cardCache.get(card) === el;
  };
  const items = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = (node.nodeValue || '').replace(/\\s+/g, ' ').trim();
    if (!text) continue;
    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    const tag = el.tagName;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE'].includes(tag)) continue;
    if (!visible(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    const lhRaw = cs.lineHeight;
    const lsRaw = cs.letterSpacing;
    const btn = el.closest('button');
    const td = el.closest('td');
    const card = el.closest('[data-gallery-card],[data-list-row],[data-board-card]');
    const overview = el.closest('[data-overview-card]');
    const sheet = el.closest('[role="dialog"]');
    const composer = el.closest('.sg-composer-card, .sg-composer-stack');
    const inDataviewTable = Boolean(el.closest('[data-dataview-table]'));
    // Item 161 口径校准：tableTitle 只认「标题单元格正文」。标题前导/徽标/头像/勾选等 hooks 子树
    // （[data-title-leading] / [data-title-badge] / [data-title-check] / ContactAvatar）有自己的角色规范
    // （徽标 12/500、头像首字 11/600 装饰档），不得按主列标题 14/500 判；
    // 标题本体（含完成态 [data-field-affix="title-closed"]）仍由 tableTitle 覆盖。
    const titleHook = el.closest(
      '[data-title-badge],[data-title-leading],[data-title-leading-wrap],[data-title-check],[data-contact-avatar]'
    );
    const tableTitleCell = Boolean(
      td &&
        inDataviewTable &&
        (td.getAttribute('data-cell-key') === 'title' || td === td.parentElement.querySelector('td')) &&
        !titleHook
    );
    const cellKey = td ? td.getAttribute('data-cell-key') : null;
    const placeholder = text === '—';
    const ctx = {
      tableTitle: Boolean(tableTitleCell && !card),
      cellKey: cellKey || '',
      cardFirst: Boolean(card && isFirstInCard(card, el)),
      card: Boolean(card),
      overview: Boolean(overview),
      overviewFirst: Boolean(overview && isFirstInCard(overview, el)),
      tag: Boolean(el.closest('.sg-tag')),
      md: Boolean(el.closest('.sg-md, .markdown-body')),
      katex: Boolean(el.closest('.katex')),
      button: Boolean(btn),
      buttonH: btn ? Math.round(btn.getBoundingClientRect().height) : 0,
      composer: Boolean(composer),
      header: Boolean(el.closest('[data-dataview-header]')),
      calendar: Boolean(el.closest('.sg-calendar, [data-calendar-root]')),
      sheet: Boolean(sheet),
      sidebar: Boolean(el.closest('aside, [data-progressive-sidebar]')),
      placeholder,
      uppercase: cs.textTransform === 'uppercase',
      menuItem: Boolean(el.closest('[role="menu"] [role="menuitem"], [data-dataview-tab-menu], [data-dataview-views-menu], [data-dataview-panel]')),
      tabItem: Boolean(el.closest('[role="tablist"] [role="tab"], [role="tab"][data-mobile-tab], [data-calendar-tier] button')),
    };
    const ctxKey = [
      ctx.tableTitle ? 'tTitle' : '',
      ctx.cardFirst ? 'cardFirst' : '',
      ctx.overview ? 'ov' : '',
      ctx.tag ? 'tag' : '',
      ctx.md ? 'md' : '',
      ctx.katex ? 'katex' : '',
      ctx.button ? 'btn' + ctx.buttonH : '',
      ctx.composer ? 'composer' : '',
      ctx.header ? 'thead' : '',
      ctx.calendar ? 'cal' : '',
      ctx.placeholder ? 'ph' : '',
      ctx.uppercase ? 'up' : '',
      ctx.menuItem ? 'menuItem' : '',
      ctx.tabItem ? 'tabItem' : '',
    ].filter(Boolean).join(',');
    items.push({
      text: text.slice(0, 24),
      tag,
      cls: (typeof el.className === 'string' ? el.className : '').replace(/\\s+/g, ' ').trim().slice(0, 96),
      selector: shortEl(el),
      sourceGuess: guessSource(el),
      fontFamily: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      fontSize: Math.round(parseFloat(cs.fontSize) * 100) / 100,
      fontWeight: parseInt(cs.fontWeight, 10) || 400,
      lineHeight: lhRaw === 'normal' ? null : Math.round(parseFloat(lhRaw) * 100) / 100,
      letterSpacing: lsRaw === 'normal' ? 0 : Math.round(parseFloat(lsRaw) * 100) / 100,
      textTransform: cs.textTransform,
      ctx,
      ctxKey,
    });
  }
  // 聚合：签名去重
  const map = new Map();
  for (const it of items) {
    const key = [it.fontSize, it.lineHeight, it.fontWeight, it.letterSpacing, it.textTransform, it.ctxKey, it.cls, it.sourceGuess, it.tag].join('|');
    const cur = map.get(key);
    if (cur) {
      cur.count += 1;
      if (cur.samples.length < 3 && !cur.samples.includes(it.text)) cur.samples.push(it.text);
    } else {
      map.set(key, { ...it, text: undefined, samples: [it.text], count: 1 });
    }
  }
  return {
    surface: options && options.surface ? options.surface : '',
    elementCount: items.length,
    items: [...map.values()],
    fontFamilies: [...new Set(items.map((i) => i.fontFamily))],
  };
}`;

export const COMPOSER_PROBE = `(() => {
  const tas = [...document.querySelectorAll('.sg-composer-textarea, .sg-composer-card textarea, [data-home-composer] textarea, [data-mobile-composer-sheet] textarea')].filter(__vis);
  const ta = tas[0] || null;
  if (!ta) return { found: false };
  const cs = getComputedStyle(ta);
  const card = ta.closest('.sg-composer-card');
  const rect = ta.getBoundingClientRect();
  return {
    found: true,
    fontSize: parseFloat(cs.fontSize),
    lineHeight: cs.lineHeight === 'normal' ? null : parseFloat(cs.lineHeight),
    fontWeight: parseInt(cs.fontWeight, 10),
    placeholderFontSize: (() => {
      const ph = document.createElement('textarea');
      ph.className = ta.className;
      ph.style.cssText = 'position:fixed;left:-9999px;top:0;width:200px;height:40px;';
      ph.placeholder = 'placeholder';
      document.body.appendChild(ph);
      const pf = parseFloat(getComputedStyle(ph).fontSize);
      ph.remove();
      return pf;
    })(),
    variant: card ? (card.className.includes('bottom') ? 'bottom' : 'full') : 'unknown',
    width: Math.round(rect.width),
  };
})()`;

export const KATEX_PROBE = `(() => {
  const root = document.querySelector('.sg-md, .markdown-body');
  if (!root) return { found: false };
  const kats = [...root.querySelectorAll('.katex')];
  return {
    found: kats.length > 0,
    count: kats.length,
    items: kats.slice(0, 12).map((k) => {
      const cs = getComputedStyle(k);
      return {
        fontSize: Math.round(parseFloat(cs.fontSize) * 100) / 100,
        lineHeight: cs.lineHeight === 'normal' ? null : Math.round(parseFloat(cs.lineHeight) * 100) / 100,
        cls: (k.className || '').slice(0, 60),
      };
    }),
  };
})()`;

/** 表格占位符 vs 实值字号/行高（同列）。 */
export const PLACEHOLDER_PROBE = `(() => {
  const cols = [...document.querySelectorAll('[data-dataview-header] th[data-column-key]')].map((t) => t.getAttribute('data-column-key'));
  const rows = [...document.querySelectorAll('[data-dataview-row]')];
  const valOf = (cell) => {
    if (!cell) return null;
    const w = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeValue && n.nodeValue.trim()) {
        const cs = getComputedStyle(n.parentElement);
        return { text: n.nodeValue.trim(), fontSize: parseFloat(cs.fontSize), lineHeight: cs.lineHeight };
      }
    }
    return null;
  };
  const mismatch = [];
  for (const key of cols) {
    const cells = rows.map((r) => valOf(r.querySelector('td[data-cell-key="' + key + '"]'))).filter(Boolean);
    const ph = cells.filter((c) => c.text === '—');
    const real = cells.filter((c) => c.text !== '—');
    if (!ph.length || !real.length) continue;
    const pf = [...new Set(ph.map((c) => c.fontSize))].sort();
    const rf = [...new Set(real.map((c) => c.fontSize))].sort();
    const pl = [...new Set(ph.map((c) => c.lineHeight))].sort();
    const rl = [...new Set(real.map((c) => c.lineHeight))].sort();
    if (pf.join() !== rf.join() || pl.join() !== rl.join()) {
      mismatch.push({ key, placeholder: { fontSize: pf, lineHeight: pl }, real: { fontSize: rf, lineHeight: rl } });
    }
  }
  return { mismatch, columnCount: cols.length };
})()`;

const near = (a, b, tol = 0.65) => Math.abs(a - b) <= tol;

export function analyzeScan(surface, scan, rules = TYPOGRAPHY_RULES) {
  const items = scan?.items ?? [];
  const badSize = [];
  const badWeight = [];
  const badSpacing = [];
  const badLineHeight = [];
  const badFamily = [];
  let katexExempt = 0;
  for (const it of items) {
    // Item 161 口径裁定：KaTeX 内部排版节点（scriptlevel/相对 em 字号 + 1.2 行高，如
    // 10.22px mn / 9.8px mord tgtight）不属于 UI 字阶体系；其绝对档由专用 KATEX_PROBE
    // 断言「.katex 根 ∈ 六档」（design.md §21.1.3）覆盖。笔记内容页探针修复前未扫到该表面，
    // 本例外使正文/标题/行高断言保持原强度。
    if (it.ctx?.katex) {
      katexExempt += it.count ?? 1;
      continue;
    }
    const where = {
      surface,
      text: it.samples?.[0] ?? '',
      samples: it.samples,
      count: it.count,
      selector: it.selector,
      cls: it.cls,
      sourceGuess: it.sourceGuess,
      ctxKey: it.ctxKey,
      fontSize: it.fontSize,
      lineHeight: it.lineHeight,
      fontWeight: it.fontWeight,
      letterSpacing: it.letterSpacing,
    };
    if (!rules.fontSizes.some((s) => near(it.fontSize, s, 0.3))) badSize.push(where);
    const isBrand = (it.samples ?? []).some((s) => s.includes(rules.brandWeightWhitelistText));
    if (!rules.fontWeights.includes(it.fontWeight) && !(isBrand && it.fontWeight === 700)) badWeight.push(where);
    // 字距：0 或 uppercase 微标签 0.02em
    const lsOk =
      Math.abs(it.letterSpacing) <= 0.051 ||
      (it.ctx?.uppercase === true && it.letterSpacing <= it.fontSize * rules.maxUppercaseLetterSpacingEm + 0.06);
    if (!lsOk) badSpacing.push(where);
    // 行高
    const sizeKey = rules.fontSizes.find((s) => near(it.fontSize, s, 0.3));
    if (it.lineHeight === null) {
      // normal 行高：仅 icon/装饰允许，含文本一律违规
      badLineHeight.push({ ...where, allowed: rules.allowedLineHeights[sizeKey] ?? [], issue: 'line-height: normal' });
    } else if (sizeKey) {
      const allowed = rules.allowedLineHeights[sizeKey] ?? [];
      if (!allowed.some((a) => near(it.lineHeight, a, 0.65))) {
        badLineHeight.push({ ...where, allowed, issue: `lineHeight ${it.lineHeight} not in [${allowed.join(', ')}]` });
      }
    }
  }
  return { surface, elementCount: scan?.elementCount ?? 0, fontFamilies: scan?.fontFamilies ?? [], katexExempt, badSize, badWeight, badSpacing, badLineHeight };
}

export function tagViolations(surface, scan) {
  const out = [];
  for (const it of scan?.items ?? []) {
    if (!it.ctx?.tag) continue;
    if (!near(it.fontSize, 11, 0.3) || it.lineHeight === null || !near(it.lineHeight, 14, 0.65)) {
      out.push({
        surface,
        text: it.samples?.[0] ?? '',
        samples: it.samples,
        count: it.count,
        cls: it.cls,
        sourceGuess: it.sourceGuess,
        fontSize: it.fontSize,
        lineHeight: it.lineHeight,
        issue: 'tag 必须 11/14',
      });
    }
  }
  return out;
}

export function roleViolations(surfaces, scans) {
  const cardTitle = [];
  const tableTitle = [];
  const overviewBad = [];
  const buttonBad = [];
  for (const surface of surfaces) {
    const scan = scans[surface];
    for (const it of scan?.items ?? []) {
      if (it.ctx?.cardFirst) {
        if (!near(it.fontSize, 14, 0.3) || it.fontWeight !== 500) {
          cardTitle.push({ surface, text: it.samples?.[0], count: it.count, cls: it.cls, sourceGuess: it.sourceGuess, fontSize: it.fontSize, fontWeight: it.fontWeight, lineHeight: it.lineHeight });
        }
      }
      if (it.ctx?.tableTitle) {
        if (!near(it.fontSize, 14, 0.3) || it.fontWeight !== 500) {
          tableTitle.push({ surface, text: it.samples?.[0], count: it.count, cls: it.cls, sourceGuess: it.sourceGuess, fontSize: it.fontSize, fontWeight: it.fontWeight });
        }
      }
      if (it.ctx?.overview) {
        if (near(it.fontSize, 16, 0.3)) {
          overviewBad.push({ surface, text: it.samples?.[0], count: it.count, cls: it.cls, sourceGuess: it.sourceGuess, fontSize: it.fontSize, fontWeight: it.fontWeight, issue: '对象总览卡内不得出现 16（卡标题应 14/500）' });
        }
      }
      if (it.ctx?.button && !it.ctx?.menuItem && !it.ctx?.tabItem) {
        const h = it.ctx.buttonH;
        if (h >= 27 && h <= 29) {
          if (!near(it.fontSize, 12, 0.3) || !near(it.lineHeight ?? 0, 17, 0.7) || it.fontWeight !== 500) {
            buttonBad.push({ surface, buttonH: h, text: it.samples?.[0], count: it.count, cls: it.cls, sourceGuess: it.sourceGuess, fontSize: it.fontSize, lineHeight: it.lineHeight, fontWeight: it.fontWeight, expected: '28 高按钮 = 12/17/500' });
          }
        } else if (h >= 31 && h <= 35) {
          if (!near(it.fontSize, 14, 0.3) || !near(it.lineHeight ?? 0, 24, 0.7) || it.fontWeight !== 500) {
            buttonBad.push({ surface, buttonH: h, text: it.samples?.[0], count: it.count, cls: it.cls, sourceGuess: it.sourceGuess, fontSize: it.fontSize, lineHeight: it.lineHeight, fontWeight: it.fontWeight, expected: '32/34 高按钮 = 14/24/500' });
          }
        }
      }
    }
  }
  return { cardTitle, tableTitle, overviewBad, buttonBad };
}
