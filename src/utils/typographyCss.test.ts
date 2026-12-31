import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DESIGN_LINE_HEIGHTS,
  DESIGN_LINE_HEIGHT_EXCEPTIONS,
} from './typography';

/**
 * Item 150（design.md v3.0 §21.1.1 行高唯一映射 + 例外登记表）：`src/index.css` 静态扫描。
 *
 * 断言口径（与 §21.6 复核规则同源）：
 * ① 全站 `line-height` 计算结果 ∈ 默认映射（11→14 / 12→17 / 14→24 / 16→24 / 18→24 / 20→28）
 *    ∪ §21.1.1 例外登记表（仅落在对应家族：日历 / Markdown / `.sg-tag__mark`）；
 * ② `@media` / `@container` 内不得声明 `font-size` / `line-height`
 *    （唯一例外 = §21.5 #4 手机输入控件 16/24，按选择器白名单精确放行）；
 * ③ 禁止 em / rem 相对字号（仅 token 定义块可出现 px）；
 * ④ tag 11/14/500（`--text-tag`）、表头 12/17、`.sg-kbd` 死样式不得复活（kbd 走内联 12/17）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');

/** 注释替换为等长空白（保留换行与行号）。 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

interface Rule {
  line: number;
  selector: string;
  body: string;
  /** 祖先 at-rule 前奏（`@media (max-width: 767px) {` 等） */
  media: string[];
}

function parseRules(src: string): Rule[] {
  const clean = stripComments(src);
  const rules: Rule[] = [];
  const stack: { prelude: string; line: number }[] = [];
  let buf = '';
  let line = 1;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '\n') line += 1;
    if (ch === '{') {
      stack.push({ prelude: buf.trim().replace(/\s+/g, ' '), line });
      buf = '';
    } else if (ch === '}') {
      const body = buf;
      const top = stack.pop();
      if (top && top.prelude && !/^@(media|container|supports|keyframes)\b/.test(top.prelude)) {
        rules.push({ line: top.line, selector: top.prelude, body, media: stack.map((s) => s.prelude) });
      }
      buf = '';
    } else {
      buf += ch;
      if (ch === ';' && stack.length === 0) buf = '';
    }
  }
  return rules;
}

function declarations(body: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    map.set(key, [...(map.get(key) ?? []), value]);
  }
  return map;
}

const RULES = parseRules(css);

/** token 自定义属性表（仅非断点声明；断点内的 token 覆盖不参与静态解析，
   如右侧栏 `--sg-drawer-title` / `--sg-drawer-body` 在抽屉作用域块内声明）。 */
const VARS = new Map<string, string>();
for (const rule of RULES) {
  if (rule.media.length > 0) continue;
  for (const [key, values] of declarations(rule.body)) {
    if (key.startsWith('--')) VARS.set(key, values[values.length - 1]);
  }
}

function resolveVar(value: string, depth = 0): string {
  const trimmed = value.trim();
  const m = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(trimmed);
  if (!m) return trimmed;
  const raw = VARS.get(m[1]);
  if (!raw || depth > 12) return `unresolved(${m[1]})`;
  return resolveVar(raw, depth + 1);
}

function pxOf(value: string): number | null {
  const m = /^(-?[0-9.]+)px$/i.exec(value.trim());
  return m ? Number(m[1]) : null;
}

function ratioOf(value: string): number | null {
  const m = /^([0-9.]+)$/.exec(value.trim());
  return m ? Number(m[1]) : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => String(round2(n));

const DEFAULT_LEADINGS = new Map<number, number>(
  Object.entries(DESIGN_LINE_HEIGHTS).map(([size, leading]) => [Number(size), Number(leading)]),
);

/** §21.1 允许的 6 档字号（11 / 12 / 14 / 16 / 18 / 20）。 */
const ALLOWED_SIZES = new Set<number>([11, 12, 14, 16, 18, 20]);

function familiesOf(selector: string): Set<string> {
  const families = new Set<string>();
  if (/sg-calendar|sg-week-block/.test(selector)) families.add('calendar');
  if (/markdown-body|doc-title/.test(selector)) families.add('markdown');
  if (selector.includes('sg-tag__mark')) families.add('tagMark');
  return families;
}

function exceptionMatches(size: number, leading: number, selector: string): boolean {
  const families = familiesOf(selector);
  return DESIGN_LINE_HEIGHT_EXCEPTIONS.some(
    (e) => e.size === size && Math.abs(e.leading - leading) < 0.001 && families.has(e.family),
  );
}

/** §21.2 表格单元格包装层 `line-height: 1`（行高由 `--table-row-height` 36 决定）。 */
const STRUCTURAL_LINE_HEIGHT_ONE = ['[data-object-table] tbody td > div'];

interface Classified {
  line: number;
  selector: string;
  size: number | null;
  leading: number;
  kind: string;
}

const CLASSIFIED: Classified[] = [];
const VIOLATIONS: string[] = [];

for (const rule of RULES) {
  if (rule.media.length > 0) continue; // 断点内规则另见「断点覆盖」断言
  if (
    rule.selector === ':root' ||
    rule.selector.startsWith('@theme') ||
    rule.selector.startsWith('.dark') ||
    rule.selector.startsWith('@font-face')
  ) {
    continue;
  }
  const decls = declarations(rule.body);
  const rawLeading = decls.get('line-height')?.slice(-1)[0];
  if (!rawLeading) continue;
  const leadingResolved = resolveVar(rawLeading);

  // 结构例外：表格单元格包装层 line-height: 1
  if (leadingResolved === '1' && STRUCTURAL_LINE_HEIGHT_ONE.includes(rule.selector)) {
    CLASSIFIED.push({ line: rule.line, selector: rule.selector, size: null, leading: 1, kind: '结构例外 §21.2（表格单元格包装 line-height:1）' });
    continue;
  }

  const rawSize = decls.get('font-size')?.slice(-1)[0];
  if (!rawSize) {
    // 仅声明 line-height（继承正文 14）：允许 token 化默认行高值
    const leadingPx = pxOf(leadingResolved);
    if (leadingPx === null) {
      VIOLATIONS.push(`L${rule.line} ${rule.selector}: 无可解析 font-size 且 line-height=${rawLeading}（${leadingResolved}）`);
      continue;
    }
    const leadingText = fmt(leadingPx);
    const isDefaultLeading = [14, 17, 24, 28].some((v) => Math.abs(v - leadingPx) < 0.001);
    if (!isDefaultLeading) {
      VIOLATIONS.push(`L${rule.line} ${rule.selector}: 继承正文 14 的行高 ${leadingText} 非默认档`);
      continue;
    }
    CLASSIFIED.push({ line: rule.line, selector: rule.selector, size: null, leading: leadingPx, kind: `默认档（继承 14/${leadingText}）` });
    continue;
  }

  const sizeResolved = resolveVar(rawSize);
  const sizePx = pxOf(sizeResolved);
  if (sizePx === null) {
    VIOLATIONS.push(`L${rule.line} ${rule.selector}: font-size=${rawSize} 无法解析为绝对 px（${sizeResolved}）`);
    continue;
  }
  if (!ALLOWED_SIZES.has(sizePx)) {
    VIOLATIONS.push(`L${rule.line} ${rule.selector}: font-size=${sizePx}px 越出 6 档`);
    continue;
  }

  const leadingPxExplicit = pxOf(leadingResolved);
  const leadingRatio = ratioOf(leadingResolved);
  let leadingPx: number;
  if (leadingPxExplicit !== null) leadingPx = leadingPxExplicit;
  else if (leadingRatio !== null) leadingPx = sizePx * leadingRatio;
  else {
    VIOLATIONS.push(`L${rule.line} ${rule.selector}: line-height=${rawLeading}（${leadingResolved}）无法解析`);
    continue;
  }
  leadingPx = round2(leadingPx);

  const defaultLeading = DEFAULT_LEADINGS.get(sizePx);
  if (defaultLeading !== undefined && Math.abs(defaultLeading - leadingPx) < 0.001) {
    CLASSIFIED.push({ line: rule.line, selector: rule.selector, size: sizePx, leading: leadingPx, kind: '默认档' });
    continue;
  }
  if (exceptionMatches(sizePx, leadingPx, rule.selector)) {
    CLASSIFIED.push({ line: rule.line, selector: rule.selector, size: sizePx, leading: leadingPx, kind: '登记例外' });
    continue;
  }
  VIOLATIONS.push(`L${rule.line} ${rule.selector}: ${sizePx}/${fmt(leadingPx)} 不在 §21.1.1 默认映射或登记例外表内`);
}

test('typographyCss: 全站行高 ∈ §21.1.1 默认映射 + 例外登记表（逐条可复核，零未登记值）', () => {
  assert.deepEqual(VIOLATIONS, [], `存在未登记行高/字号：\n${VIOLATIONS.join('\n')}`);
  // 报告分类（供后续 worker / 审计查看）
  const counts: Record<string, number> = {};
  for (const item of CLASSIFIED) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  console.log('[typographyCss] line-height 分类统计：', counts);
  const report = CLASSIFIED.map((c) => `L${c.line} ${c.selector} → ${c.size ?? '继承'}/${fmt(c.leading)} [${c.kind}]`);
  console.log(`[typographyCss] 共 ${report.length} 条声明：\n${report.join('\n')}`);

  // 12px 行高值集合 ∈ {17, 登记例外}
  const twelve = CLASSIFIED.filter((c) => c.size === 12);
  assert.ok(twelve.length > 0, '应存在 12px 声明');
  for (const item of twelve) {
    const ok = item.kind === '默认档' ? item.leading === 17 : true;
    if (item.kind === '登记例外') {
      assert.ok(
        [13.2, 16.2, 16.8, 17.4, 18, 19.2].includes(round2(item.leading)),
        `12px 行高例外越出登记表：L${item.line} ${item.selector} ${item.leading}`,
      );
    }
    assert.ok(ok, `12px 必须 17（或登记例外）：L${item.line} ${item.selector} ${item.leading}`);
  }
  // tag / mark 11 档：唯一 11/14 与 mark 11/11
  const eleven = CLASSIFIED.filter((c) => c.size === 11);
  for (const item of eleven) {
    assert.ok(
      (item.leading === 14 && item.kind === '默认档') || (item.leading === 11 && item.kind === '登记例外'),
      `11px 行高只允许 14（或 .sg-tag__mark 11）：L${item.line} ${item.selector} ${item.leading}`,
    );
  }
});

test('typographyCss: §21.1.1 硬规则 1 — 未登记行高（对象总览 19.5/20、composer 22.75/26、表头 1.4=16.8 等）不得出现在 CSS', () => {
  const clean = stripComments(css);
  for (const banned of ['1.05rem', '0.95rem', '1.06em']) {
    assert.ok(!new RegExp(`(?:^|[;{]\\s*)(?:font-size|line-height):\\s*${banned.replace('.', '\\.')}\\s*;`).test(clean), `CSS 仍出现相对字号/行高 ${banned}`);
  }
  // 表头必须写 12/17 token（不再写 1.4 近似值）
  assert.match(clean, /\.sg-table-head-cell\s*\{[\s\S]*?line-height:\s*var\(--sg-leading-label\);/);
  assert.match(clean, /\.markdown-body thead th\s*\{[\s\S]*?line-height:\s*var\(--sg-leading-label\);/);
});

test('typographyCss: §21.1.1 硬规则 2 — @media / @container 内不得声明 font-size / line-height（唯一例外 = 手机输入控件 16/24 白名单）', () => {
  const MOBILE_INPUT_WHITELIST = new Set([
    // iOS 防缩放：表单原生控件 16（行高继承 24）
    "input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file']), textarea, select",
    // CaptureComposer textarea + @ 提及镜像层同步
    '.sg-composer-shell .sg-composer-textarea, .sg-composer-shell .sg-composer-mirror',
    // 设置页共享输入 + 原生输入/下拉/文本域
    '.sg-settings-input',
    "[data-settings-root] input[type='text'], [data-settings-root] input[type='url'], [data-settings-root] input[type='number'], [data-settings-root] select, [data-settings-root] textarea",
    // 右侧栏 / 手机 Sheet 字段输入
    "[data-object-detail-drawer] .sg-detail-prop input:not([type='checkbox']):not([type='radio']), [data-object-detail-drawer] .sg-detail-prop select, [data-object-detail-drawer] .sg-detail-prop textarea, [data-object-detail-sheet] .sg-detail-prop input:not([type='checkbox']):not([type='radio']), [data-object-detail-sheet] .sg-detail-prop select, [data-object-detail-sheet] .sg-detail-prop textarea",
    "[data-object-detail-drawer] .sg-detail-prop .sg-detail-prop__value textarea, [data-object-detail-sheet] .sg-detail-prop .sg-detail-prop__value textarea",
  ]);

  const offenders: string[] = [];
  for (const rule of RULES) {
    if (rule.media.length === 0) continue;
    if (!rule.media.some((m) => /^@(media|container)\b/.test(m))) continue;
    const decls = declarations(rule.body);
    const hasType = decls.has('font-size') || decls.has('line-height');
    if (!hasType) continue;
    if (!MOBILE_INPUT_WHITELIST.has(rule.selector)) {
      offenders.push(`L${rule.line} ${rule.selector}（${rule.media[rule.media.length - 1]}）`);
      continue;
    }
    // 白名单内只允许 16/24 平台例外
    const size = decls.get('font-size')?.slice(-1)[0];
    const leading = decls.get('line-height')?.slice(-1)[0];
    if (size !== undefined) {
      assert.equal(size, 'var(--sg-text-strong)', `L${rule.line} ${rule.selector}: 手机输入例外只允许 16px（--sg-text-strong）`);
      assert.equal(pxOf(resolveVar(size)), 16);
    }
    if (leading !== undefined) {
      assert.equal(leading, 'var(--sg-leading-strong)', `L${rule.line} ${rule.selector}: 手机输入例外行高只允许 24（--sg-leading-strong）`);
      assert.equal(pxOf(resolveVar(leading)), 24);
    }
  }
  assert.deepEqual(offenders, [], `断点内出现字号/行高覆盖（§21.5 #4/#6 禁止）：\n${offenders.join('\n')}`);

  // 断点外同样不得出现「手机专属降档」：页头大字标题 / Tab Bar 文案均 20/28、12/17
  const mediaStart = css.indexOf('Item 117 手机断点');
  assert.ok(mediaStart > 0, '缺少 Item 117 手机断点区段');
  const tailBeforeMedia = css.slice(mediaStart, css.indexOf('@media', mediaStart));
  assert.match(tailBeforeMedia, /\.sg-large-title\s*\{[\s\S]*?font-size:\s*var\(--sg-text-hero\);[\s\S]*?line-height:\s*var\(--sg-leading-hero\);/);
  assert.match(tailBeforeMedia, /\[data-mobile-tabbar\] button > span:last-child\s*\{[\s\S]*?font-size:\s*var\(--sg-text-meta\);[\s\S]*?line-height:\s*var\(--sg-leading-meta\);/);
});

test('typographyCss: §21.1.1 硬规则 3 — 禁止 em / rem 相对字号（token 定义块之外零字面量）', () => {
  const literals: string[] = [];
  for (const rule of RULES) {
    if (rule.selector === ':root' || rule.selector.startsWith('@theme') || rule.selector.startsWith('.dark')) continue;
    for (const value of declarations(rule.body).get('font-size') ?? []) {
      if (/^[0-9.]+(px|em|rem|%|v[wh])$/i.test(value)) literals.push(`L${rule.line} ${rule.selector}: font-size: ${value}`);
      assert.ok(!/(?<![a-z-])[0-9.]+(em|rem)\b/i.test(value), `L${rule.line} ${rule.selector}: 相对字号 ${value}`);
    }
  }
  assert.deepEqual(literals, [], `CSS 出现游离字号字面量（应走 --fs-* / 语义档 token）：\n${literals.join('\n')}`);
  // katex 走绝对档 14（正文基准），不再 1.06em
  assert.match(stripComments(css), /\.sg-md \.katex\s*\{\s*font-size:\s*var\(--fs-14\);\s*\}/);
});

test('typographyCss: §21.1.1 硬规则 4 — tag 走 --text-tag 11/14/500；mark 11/11；kbd 12/17（已无 .sg-kbd 死样式）', () => {
  const clean = stripComments(css);
  assert.match(clean, /--text-tag:\s*11px;/);
  assert.match(clean, /--text-tag--line-height:\s*14px;/);
  assert.match(clean, /--sg-leading-tag:\s*14px;/);
  const tagBlock = /\.sg-tag\s*\{([\s\S]*?)\}/.exec(clean)?.[1] ?? '';
  assert.match(tagBlock, /font-size:\s*var\(--text-tag\);/);
  assert.match(tagBlock, /line-height:\s*var\(--text-tag--line-height\);/);
  assert.match(tagBlock, /font-weight:\s*500;/);
  assert.ok(!/\.sg-tag\s*\{[^}]*line-height:\s*0\.95rem/.test(clean), '移动断点不得覆盖 .sg-tag 行高');
  // 装饰标记 11/11（登记例外）
  assert.match(clean, /\.sg-tag__mark\s*\{[\s\S]*?font-size:\s*var\(--sg-text-tag-mark\);[\s\S]*?line-height:\s*1;/);

  // .sg-kbd 死样式已删不得恢复；快捷键帽走内联 <kbd> 12/17（text-meta）
  assert.ok(!/\.sg-kbd\s*\{/.test(clean), '死样式 .sg-kbd 不得恢复');
  assert.ok(!/--sg-leading-kbd/.test(clean));
  const shortcut = read('src/components/shared/ShortcutHelp.tsx');
  assert.match(shortcut, /<kbd className="[^"]*font-mono text-meta text-ink-muted"/, '内联 kbd 走 12/17（text-meta）');
  assert.equal(resolveVar('var(--text-meta)'), '12px');
  assert.equal(resolveVar('var(--text-meta--line-height)'), '17px');
});

test('typographyCss: --sg-leading-* 六档唯一映射与 DESIGN_LINE_HEIGHTS 双向同源', () => {
  assert.deepEqual(DESIGN_LINE_HEIGHTS, { 11: 14, 12: 17, 14: 24, 16: 24, 18: 24, 20: 28 });
  const expectedAliases: [string, string][] = [
    ['--sg-leading-2xs', '14px'],
    ['--sg-leading-meta', '17px'],
    ['--sg-leading-label', '17px'],
    ['--sg-leading-body', '24px'],
    ['--sg-leading-ui', '24px'],
    ['--sg-leading-reading', '24px'],
    ['--sg-leading-title', '24px'],
    ['--sg-leading-brand', '24px'],
    ['--sg-leading-strong', '24px'],
    ['--sg-leading-section', '24px'],
    ['--sg-leading-display', '24px'],
    ['--sg-leading-hero', '28px'],
  ];
  for (const [name, value] of expectedAliases) {
    assert.equal(resolveVar(`var(${name})`), value, `${name} 应为 ${value}`);
  }
  for (const sizeStr of Object.keys(DESIGN_LINE_HEIGHTS)) {
    const size = Number(sizeStr);
    assert.ok(ALLOWED_SIZES.has(size), `行高映射字号越档：${size}`);
  }
  // 例外登记表逐项唯一且落在已知家族
  const seen = new Set<string>();
  for (const e of DESIGN_LINE_HEIGHT_EXCEPTIONS) {
    assert.ok(['calendar', 'markdown', 'tagMark'].includes(e.family), `未知例外家族 ${e.family}`);
    assert.ok(ALLOWED_SIZES.has(e.size), `例外字号越档 ${e.size}`);
    assert.notEqual(DEFAULT_LEADINGS.get(e.size), e.leading, `例外 ${e.size}/${e.leading} 与默认档重复`);
    const key = `${e.size}/${e.leading}/${e.family}`;
    assert.ok(!seen.has(key), `例外重复登记 ${key}`);
    seen.add(key);
  }
});

test('typographyCss: 注释与规范一致（无旧值/旧档叙述残留）', () => {
  const comments = [...css.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => m[0]).join('\n');
  assert.ok(comments.includes('§21.1.1'), 'CSS 注释须登记 §21.1.1 行高唯一映射');
  assert.ok(/日历例外 §21\.1\.1 E1/.test(comments), '日历区段须注明「日历例外 §21.1.1 E1」');
  for (const stale of ['Tab 文案 13/500', '12/17(1.4)', '11/16（meta 档）', '11/16 subtle', '表头 12/600/1.4']) {
    assert.ok(!comments.includes(stale), `CSS 注释仍含旧档叙述：${stale}`);
  }
  assert.ok(!/line-height:\s*1\.05rem/.test(comments), '注释不得再以 1.05rem 作为现行值');
});
