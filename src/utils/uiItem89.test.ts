import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { UNIFIED_SIZE_TOKENS } from '../design/designTokens';
import { TYPE_SCALE } from '../utils/typography';
import { DESIGN_TYPE_SCALE } from '../design/designTokens';
import { UI_TYPOGRAPHY } from '../design/uiKit';

/**
 * Item 89 全项目字体与排版统一规范回归锁定：
 * - `@theme --text-*` 是字号 / 行高唯一数值来源；`:root --sg-text-*` / `--sg-leading-*`
 *   全部为别名；手机断点只覆盖这一组数值，杜绝双源漂移；
 * - 与 `UNIFIED_SIZE_TOKENS.typography` 完全一致（PC + 手机）；
 * - 全站禁止 Tailwind 裸字号 / `text-[Npx]` / 零散 `font-size: Npx` /
 *   与字号档冲突的 `leading-*` / 混用 `font-bold`；
 * - 保留 Item 81 标签胶囊 11px 与 §4.5 composer 镜像度量铁律。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');

const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('/* docs/design/design.md v1.1 §8'));
const rootIdx = css.indexOf(':root {');
const rootBlock = css.slice(rootIdx, css.indexOf('.dark,', rootIdx));
const mobileIdx = css.indexOf('Item 117 手机断点');
const mobileBlock = css.slice(mobileIdx, css.indexOf('底部 Tab Bar', mobileIdx));

const tsxFiles = (() => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) out.push(rel);
    }
  };
  walk('src');
  return out;
})();

test('89-1（Item 117 校准）: 字号阶梯唯一数值来源 — @theme / :root 别名 / UNIFIED_SIZE_TOKENS 三向一致，手机不另起一套', () => {
  for (const [tier, pair] of Object.entries(UNIFIED_SIZE_TOKENS.typography)) {
    const [dSize, dLead] = pair.desktop;
    if (tier === 'tag') {
      // Item 133：tag / 数字徽标 / 头像首字并入 11 档（--sg-text-2xs → --fs-11），不再是 @theme 独立档
      assert.equal(dSize, 11);
      assert.match(themeBlock, /--text-tag:\s*11px;/);
      assert.match(rootBlock, /--sg-text-2xs:\s*var\(--fs-11\);/);
      assert.match(rootBlock, /--sg-leading-2xs:\s*14px;/);
      assert.deepEqual(pair.mobile, pair.desktop, 'tag 手机与桌面同值');
      continue;
    }
    assert.match(themeBlock, new RegExp(`--text-${tier}:\\s*${dSize}px;`), `@theme 缺少 ${tier} 字号`);
    assert.match(themeBlock, new RegExp(`--text-${tier}--line-height:\\s*${dLead}px;`), `@theme 缺少 ${tier} 行高`);
    // design.md v1.1：手机与桌面同一套阶梯（不再在断点覆盖数值）
    assert.deepEqual(pair.mobile, pair.desktop, `${tier} 手机与桌面同值`);
    assert.ok(!new RegExp(`--text-${tier}:\\s*\\d+px`).test(mobileBlock), `手机断点不得覆盖 ${tier} 字号`);
    assert.match(
      rootBlock,
      new RegExp(`--sg-text-${tier}:\\s*var\\(--text-${tier}\\);`),
      `--sg-text-${tier} 必须是 @theme 别名`
    );
    assert.match(
      rootBlock,
      new RegExp(`--sg-leading-${tier}:\\s*var\\(--text-${tier}--line-height\\);`),
      `--sg-leading-${tier} 必须是 @theme 别名`
    );
  }
  // 手机断点不得重复定义 --sg-text-* / --sg-leading-* 数值（别名自动跟随）
  assert.ok(!/--sg-text-[a-z0-9-]+:\s*\d+px/.test(mobileBlock), '手机端不重复字号数值');
  assert.ok(!/--sg-leading-[a-z0-9-]+:\s*\d+px/.test(mobileBlock), '手机端不重复行高数值');
  // 字距：design.md §2.2 统一 0；tracking-wide 仅保留给 uppercase 英文微标签
  assert.match(themeBlock, /--tracking-tight:\s*0em;\s*--tracking-normal:\s*0em;\s*--tracking-wide:\s*0\.02em;/);
  assert.match(rootBlock, /--sg-weight-regular:\s*400;[\s\S]*?--sg-weight-bold:\s*700;/);
  assert.match(rootBlock, /--sg-space-1:\s*4px;[\s\S]*?--sg-space-5:\s*20px;[\s\S]*?--sg-space-6:\s*24px;[\s\S]*?--sg-space-8:\s*32px;/);
  // design.md v2.1 primitive token 同值落库（Item 123：正文 14 基准，删除 --fs-13 / --fs-15；表格 34/12/36）
  for (const [name, value] of [['--fs-11', '11px'], ['--fs-14', '14px'], ['--fs-20', '20px'], ['--weight-regular', '400'], ['--weight-medium', '500'], ['--weight-semibold', '600'], ['--space-8', '32px'], ['--radius-pill', '999px'], ['--control-height-sm', '28px'], ['--control-height-md', '32px'], ['--control-height-lg', '34px'], ['--table-header-height', '34px'], ['--table-header-px', '12px'], ['--table-row-height', '36px']] as const) {
    assert.match(rootBlock, new RegExp(`${name}:\\s*${value};`), `缺少 design.md primitive ${name}`);
  }
});

test('89-2: 零游离硬编码字号（CSS 仅在 token 声明与 Item 81 锁定装饰例外中出现 px）', () => {
  const declarations = [...css.matchAll(/--[a-z0-9-]+:\s*[^;]+;/g)].map((m) => m[0]).join('\n');
  const withoutDeclarations = css.replace(/--[a-z0-9-]+:\s*[^;]+;/g, '');
  const literals = [...withoutDeclarations.matchAll(/font-size:\s*(\d+(?:\.\d+)?)(px|rem|em)/g)];
  // Item 81 锁定：.sg-tag 11px；Item 133：.sg-tag__mark 并入 11（走 token）；KaTeX 数学式为相对 em
  const allowed = ['11px', '1.06em'];
  for (const [, value, unit] of literals) {
    assert.ok(allowed.includes(`${value}${unit}`), `CSS 出现未收口字号 font-size: ${value}${unit}`);
  }
  assert.match(declarations, /--sg-text-tag:\s*11px;/);
  assert.match(declarations, /--sg-text-tag-mark:\s*11px;/);
  for (const file of tsxFiles) {
    const src = read(file);
    assert.ok(!/text-\[[^\]]*px\]/.test(src), `${file} 不得出现 text-[Npx] 硬编码字号`);
    assert.ok(!/\btext-(xs|sm|base|lg|xl|2xl|3xl)\b/.test(src), `${file} 不得使用 Tailwind 裸字号`);
    if (file === 'src/components/ProgressiveSidebar.tsx') {
      assert.equal((src.match(/\bfont-bold\b/g) ?? []).length, 1, '仅品牌字标保留 font-bold');
    } else {
      assert.ok(!/\bfont-bold\b/.test(src), `${file} 标题字重统一 font-semibold`);
    }
  }
});

test('89-3: 行高只用字号档自带值或两种显式变体；无冲突搭配', () => {
  // 允许：默认（字号档自带）、单行 meta leading-4、多行 helper/正文 leading-5、composer 四层 leading-relaxed
  // 禁止：与字号档冲突的 leading-tight/snug/任意 px 或任意倍数
  const forbidden = new RegExp(
    '\\btext-(meta|body|ui|title|strong|reading|section|display|hero|2xs)\\b[\\s\\S]{0,120}' +
      '\\bleading-(tight|snug|loose|3|8|9|10|\\[[^\\]]+\\])',
    'g'
  );
  for (const file of tsxFiles) {
    const src = read(file);
    const hits = src.match(forbidden);
    assert.equal(hits, null, `${file} 存在与字号档冲突的行高: ${hits?.join(' | ')}`);
  }
  // text-meta 只允许 leading-4（单行）或 leading-5（多行说明），不允许 leading-relaxed / leading-tight
  for (const file of tsxFiles) {
    const src = read(file);
    assert.ok(
      !/text-meta[^\n]*leading-(relaxed|tight|6|7)/.test(src),
      `${file} text-meta 行高应收敛为 leading-4 / leading-5`
    );
  }
});

test('89-4: 共享 typography token 模块无过时注释 / 硬编码行高，且同源组合语义档', () => {
  for (const [name, mod] of [
    ['TYPE_SCALE', TYPE_SCALE],
    ['DESIGN_TYPE_SCALE', DESIGN_TYPE_SCALE],
    ['UI_TYPOGRAPHY', UI_TYPOGRAPHY],
  ] as const) {
    const values = Object.values(mod).join(' ');
    assert.ok(!/leading-\[/.test(values), `${name} 不再手写任意行高`);
    assert.ok(!/text-\[[0-9]/.test(values), `${name} 不再手写任意字号`);
    assert.ok(!/13\.5px|11-12px|11px mobile/.test(read(name === 'TYPE_SCALE' ? 'src/utils/typography.ts' : 'src/design/designTokens.ts')));
  }
  assert.ok(UI_TYPOGRAPHY.title.includes('text-title'));
  assert.ok(UI_TYPOGRAPHY.reading.includes('text-reading'));
  assert.ok(DESIGN_TYPE_SCALE.detailTitle.includes('text-display'));
});

test('89-5: 不变量 — composer 四层输入共享 14/24（text-body，删除 leading-relaxed）；Item 150 标签胶囊走 --text-tag 11/14', () => {
  const composer = read('src/features/CaptureComposer.tsx');
  for (const hook of ['sg-mention-layer', 'sg-composer-textarea', 'mirrorRef', 'showAnimatedHint']) {
    assert.ok(composer.includes(hook), `composer 保留 ${hook}`);
  }
  // Item 159（design.md §21.1.1 硬规则）：AI 输入框桌面 14/24，leading-relaxed（22.75）不得再出现；
  // 四层统一由字号档 text-body（14/24）提供行高（手机由断点平台例外 16/24 接管）。
  assert.equal((composer.match(/leading-relaxed/g) ?? []).length, 0, 'composer 四层不得再使用 leading-relaxed（22.75 未登记行高）');
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?font-size:\s*var\(--text-tag\);[\s\S]*?line-height:\s*var\(--text-tag--line-height\)/, '标签胶囊 11/14（§21.1.1 硬规则 4）');
  assert.ok(!/\.sg-tag\s*\{[^}]*line-height:\s*0\.95rem/.test(css), '移动断点不得覆盖 .sg-tag 行高（§21.5 #6）');
  assert.match(css, /\.sg-tag__mark\s*\{[\s\S]*?font-size:\s*var\(--sg-text-tag-mark\);/);
});
