import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R10 回归锁定（**R12 修订**）：输入框上方快捷推荐样式。
 *
 * R10（owner 第九轮）把推荐区从「带框卡片块」收敛为「无框小字」；
 * R12（owner 第十一轮「推荐为啥有点过于普通」）在不恢复卡片块的前提下
 * 把每个 chip 升级为「发丝线小胶囊 + 对象语义小圆点 + 双色调 12px 文案」。
 *
 * 仍锁定的不变量：
 * - 推荐区容器不得有 border / 卡片底 / 圆角卡片观感（外层永远不做卡片）；
 * - chip 不得是卡片：只有 1px hairline（border-line）+ rounded-lg，无常驻底色，
 *   hover / focus-visible 才出现轻填充；
 * - 文案走 12/17/500（design.md §21.3.1：28 高按钮 = 12/17/500；Item 159 由旧 font-normal 收口），不新增字号档；
 * - primary 不做主按钮式高亮分支；
 * - 位置、aria/测试钩子、点击填模板不提交、R9 移动端 32px 视觉 + 44px 热区保持不变。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const composer = read('src/features/CaptureComposer.tsx');
const css = read('src/index.css');

/** 截取 [data-composer-suggestions] 所在 JSX 片段，避免把文件其它地方的样式算进来。 */
function suggestionBlock(): string {
  const start = composer.indexOf('data-composer-suggestions="true"');
  assert.ok(start > 0, '找不到 data-composer-suggestions 渲染区');
  const from = composer.lastIndexOf('{suggestions && suggestions.length > 0 && (', start);
  const end = composer.indexOf('ref={shellRef}', start);
  assert.ok(from > 0 && end > start, '无法截取推荐区 JSX 片段');
  return composer.slice(from, end);
}

test('R10/R12: 推荐区容器仍然去框 —— 无 border / 卡片底 / 圆角卡片', () => {
  const block = suggestionBlock();
  const container = block.slice(block.indexOf('data-composer-suggestions="true"'), block.indexOf('{suggestions.map'));
  assert.ok(!/\bborder\b|\bborder-\[|\bborder-\(/.test(container), '推荐区容器不得有描边');
  assert.ok(!/\bbg-[a-z]/.test(container), '推荐区容器不得有卡片底色');
  assert.ok(!/\brounded-/.test(container), '推荐区容器不得有圆角卡片观感');

  assert.ok(/\bsg-composer-suggestions\b/.test(container), '保留 sg-composer-suggestions 钩子类');
  assert.ok(/role="group"/.test(block) && /aria-label="快捷指令推荐"/.test(block), '保留 aria 语义');
});

test('R12: chip = 发丝线小胶囊 —— 仅 1px hairline、无常驻底色、无卡片化/高亮分支', () => {
  const block = suggestionBlock();
  const chipClassLine = block.split('\n').find((line) => line.includes('className=') && line.includes('text-label'));
  assert.ok(chipClassLine, '找不到 chip 样式行');
  const chipTokens = (chipClassLine.match(/className="([^"]+)"/)?.[1] ?? '').split(/\s+/).filter(Boolean);

  // hairline：只有 1px、走 line token，且只在 chip 上（容器层仍无 border）
  const borderTokens = chipTokens.filter((t) => /^border(?:-|$)/.test(t));
  assert.deepEqual(borderTokens.sort(), ['border', 'border-line'], 'chip 只允许 1px hairline（border + border-line）');
  assert.ok(!chipTokens.some((t) => /^border-(2|4|8)$/.test(t)), 'chip 不得加粗描边（不做卡片边框）');

  // 形状：既有 rounded-lg（12px）档位，近似柔和胶囊；不得用卡片级圆角块
  assert.ok(chipTokens.includes('rounded-lg'), 'chip 用既有圆角档位 rounded-lg');
  assert.ok(!chipTokens.some((t) => /^rounded-(xl|2xl|3xl)$/.test(t)), 'chip 不得是卡片级圆角块');

  // 底色：常驻透明，只有 hover / focus-visible 才有轻填充
  assert.ok(chipTokens.includes('bg-transparent'), 'chip 常驻无底色');
  const bgTokens = chipTokens.filter((t) => /(?:^|:)bg-/.test(t) && t !== 'bg-transparent');
  assert.ok(bgTokens.length > 0 && bgTokens.every((t) => /^(hover|focus-visible):/.test(t)), 'chip 底色只允许出现在 hover/focus-visible 状态');
  assert.ok(/hover:bg-/.test(chipClassLine) && /focus-visible:bg-/.test(chipClassLine), 'hover/focus 才出现轻微底色反馈');
  assert.ok(/hover:border-line-strong/.test(chipClassLine), 'hover 时发丝线加深（替代位移/缩放）');

  // 无位移/缩放动画（HIG Motion：只走颜色过渡）
  assert.ok(chipTokens.includes('transition-colors'), '只允许 transition-colors');
  assert.ok(!/hover:-?translate|hover:scale|\banimate-/.test(chipClassLine), 'chip 不得有位移动画 / 缩放');

  // primary 不再有单独高亮分支；不再有彩色描边 icon 盒
  assert.ok(!/className=\{`[^`]*\bprimary\b/.test(block), 'primary 不得再走单独高亮分支');
  assert.ok(!/SUGGESTION_ICON_VISUAL/.test(block), '不得再渲染彩色描边 icon 盒');
  assert.ok(!/<(CheckSquare|Wallet|CalendarDays|FileText|Lightbulb|Cpu|Bookmark|ImageIcon)\b/.test(block), 'chip 不得内嵌大图标（只保留小圆点）');
});

test('R12: 小字 + 双色调层级 —— label 12/17 档 / 500 / 两段同源文案', () => {
  const block = suggestionBlock();
  const chipClassLine = block.split('\n').find((line) => line.includes('className=') && line.includes('text-label')) ?? '';
  assert.ok(/\btext-label\b/.test(chipClassLine), 'chip 文案必须走 12/17 档 text-label');
  assert.ok(/\bfont-medium\b/.test(chipClassLine), 'chip 按钮 28 高 → 12/17/500（§21.3.1）');
  assert.ok(!/\bfont-(semibold|bold)\b/.test(block), '推荐区任何位置不得加粗到 600+');
  assert.ok(/\btext-ink-muted\b/.test(chipClassLine), 'chip 基准文字色为弱化 token');
  assert.ok(!/text-\[[^\]]*px\]/.test(block), '不得出现 text-[Npx] 硬编码字号');
  assert.ok(/text-left/.test(chipClassLine), 'chip 文案保持左对齐');

  // 双色调层级：head = text-ink-secondary，tail = text-ink-muted，均由 splitSuggestionSentence 拆分
  assert.ok(/splitSuggestionSentence\(item\.sentence\)/.test(block), '文案必须经 splitSuggestionSentence 拆成两段');
  assert.ok(/<span className="text-ink-secondary">\{head\}<\/span>/.test(block), '指令标签段用 text-ink-secondary');
  assert.ok(/<span className="text-ink-muted">\{tail\}<\/span>/.test(block), '说明段用 text-ink-muted');
  // 语义圆点
  assert.ok(/data-suggestion-dot/.test(block) && /aria-hidden="true"[\s\S]*?rounded-full bg-current \$\{suggestionAccentClass\(item\.icon\)\}/.test(block), '语义圆点：aria-hidden + rounded-full + bg-current + suggestionAccentClass(item.icon)');
  assert.ok(/h-1\.5 w-1\.5/.test(block), '圆点尺寸 6px（低饱和小尺寸，不做色块）');
});

test('R10: 位置 / 交互 / 测试钩子不变', () => {
  const block = suggestionBlock();
  // 位置：推荐区在 .sg-composer-shell 之前、外部上方
  const suggestionIdx = composer.indexOf('data-composer-suggestions="true"');
  const shellIdx = composer.indexOf('className="sg-composer-shell"');
  assert.ok(suggestionIdx > 0 && shellIdx > suggestionIdx, '推荐区必须仍是 shell 的前一个兄弟（外部上方）');
  assert.ok(/mb-2/.test(block), '推荐区与输入框之间留出明显间隔（不再紧贴）');
  // 横向排布 / 移动端不换行 / 隐藏滚动条
  const container = block.slice(block.indexOf('data-composer-suggestions="true"'), block.indexOf('{suggestions.map'));
  assert.ok(/flex-nowrap/.test(container) && /overflow-x-auto/.test(container) && /no-scrollbar/.test(container), '单行横向滚动 + 隐藏滚动条');
  // 点击只填模板并聚焦，不自动提交
  assert.ok(/onClick=\{\(\) => applySuggestion\(item\.template\)\}/.test(block), '点击只调用 applySuggestion');
  assert.ok(/onMouseDown=\{\(e\) => \{[\s\S]*?e\.preventDefault\(\);/.test(block), 'mousedown 不抢 textarea 焦点');
  assert.ok(!/onSubmit|handleSubmit/.test(block), '推荐区不得触发提交');
  for (const hook of ['data-suggestion=', 'data-suggestion-template=', 'data-suggestion-primary=', 'data-suggestion-icon=', 'title={`填入：${item.template}`}']) {
    assert.ok(block.includes(hook), `保留测试钩子 ${hook}`);
  }
});

test('R10/R12: R9 不变量（Item 164 校准 §22.5）—— 移动端视觉 24px + ::before 40px 热区（视觉与热区解耦）', () => {
  const marker = css.indexOf('手机端 composer 推荐 chips 紧凑档');
  assert.ok(marker > 0, '找不到移动端 composer 推荐 chips 紧凑档 CSS');
  const mobileCss = css.slice(marker);
  assert.match(mobileCss, /\.sg-composer-suggestions button\s*\{[\s\S]*?min-height:\s*24px\s*!important;[\s\S]*?height:\s*24px;/, '移动端 chip 视觉高度 24px（§22.5 --chip-height）');
  // Item 164：视觉 24，伪元素上下外扩 10px → 44px 热区（≥ §22.5 40 下限；与 10px 间隔齐平）
  assert.match(mobileCss, /\.sg-composer-suggestions button::before\s*\{[\s\S]*?inset:\s*-10px -1px;/, '::before 外扩 10px（24 + 10×2 = 44px 热区，不越过 10px 间隔）');
  assert.match(mobileCss, /\.sg-composer-suggestions\s*\{[\s\S]*?padding-top:\s*0;[\s\S]*?padding-bottom:\s*0;[\s\S]*?margin-top:\s*0;/, '移动端去掉负 margin 与内边距，避免与输入框贴住/重叠');
  assert.match(mobileCss, /\.sg-composer-suggestions\s*\{[\s\S]*?margin-bottom:\s*10px;/, '移动端推荐 chips 与输入框留 10px 明显间隔');
  assert.match(css, /\.sg-composer-suggestions::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/, '移动端隐藏横向滚动条');
});
