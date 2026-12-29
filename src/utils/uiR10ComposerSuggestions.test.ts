import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R10 回归锁定：输入框上方快捷推荐样式收敛（owner 第九轮反馈）——
 * 推荐区与 chip 不得再有外框 / 卡片底 / 高亮主按钮观感；
 * 字号只用既有最小档 text-meta（12/16），字重 400 + 弱化色；
 * 位置、aria/测试钩子、点击填模板不提交、R9 移动端 32px 视觉 + 44px 热区保持不变。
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

test('R10: 推荐区去框 —— 容器与 chip 均无 border / 卡片底 / 圆角卡片', () => {
  const block = suggestionBlock();
  const container = block.slice(block.indexOf('data-composer-suggestions="true"'), block.indexOf('{suggestions.map'));
  assert.ok(!/\bborder\b|\bborder-\[|\bborder-\(/.test(container), '推荐区容器不得有描边');
  assert.ok(!/\bbg-[a-z]/.test(container), '推荐区容器不得有卡片底色');
  assert.ok(!/\brounded-/.test(container), '推荐区容器不得有圆角卡片观感');

  assert.ok(/\bsg-composer-suggestions\b/.test(container), '保留 sg-composer-suggestions 钩子类');
  assert.ok(/role="group"/.test(block) && /aria-label="快捷指令推荐"/.test(block), '保留 aria 语义');

  const chipClassLine = block.split('\n').find((line) => line.includes('className=') && line.includes('text-meta'));
  assert.ok(chipClassLine, '找不到 chip 样式行');
  const chipTokens = (chipClassLine.match(/className="([^"]+)"/)?.[1] ?? '').split(/\s+/).filter(Boolean);
  assert.ok(!chipTokens.some((t) => /^border(?:-|$)/.test(t)), 'chip 不得有描边');
  const bgTokens = chipTokens.filter((t) => /(?:^|:)bg-/.test(t));
  assert.ok(bgTokens.length > 0 && bgTokens.every((t) => /^(hover|focus-visible):/.test(t)), 'chip 底色只允许出现在 hover/focus-visible 状态');
  assert.ok(/hover:bg-/.test(chipClassLine) && /focus-visible:bg-/.test(chipClassLine), 'hover/focus 才出现轻微底色反馈');
  assert.ok(!/SUGGESTION_ICON_VISUAL/.test(block), '不得再渲染彩色描边 icon 盒');
  assert.ok(!/className=\{`[^`]*\bprimary\b/.test(block), 'primary 不得再走单独高亮分支');
});

test('R10: 小字与弱化 —— text-meta 最小档、常规字重、弱化 token 色', () => {
  const block = suggestionBlock();
  const chipClassLine = block.split('\n').find((line) => line.includes('className=') && line.includes('text-meta')) ?? '';
  assert.ok(/\btext-meta\b/.test(chipClassLine), 'chip 文案必须走既有最小档 text-meta');
  assert.ok(/\bfont-normal\b/.test(chipClassLine), 'chip 文案必须常规字重 400');
  assert.ok(!/\bfont-(medium|semibold|bold)\b/.test(chipClassLine), 'chip 文案不得加粗');
  assert.ok(/\btext-ink-muted\b/.test(chipClassLine), 'chip 文案用弱化文字色');
  assert.ok(!/text-\[[^\]]*px\]/.test(block), '不得出现 text-[Npx] 硬编码字号');
  assert.ok(/text-left/.test(chipClassLine), 'chip 文案保持左对齐');
});

test('R10: 位置 / 交互 / 测试钩子不变', () => {
  const block = suggestionBlock();
  // 位置：推荐区在 .sg-composer-shell 之前、外部上方
  const suggestionIdx = composer.indexOf('data-composer-suggestions="true"');
  const shellIdx = composer.indexOf('className="sg-composer-shell"');
  assert.ok(suggestionIdx > 0 && shellIdx > suggestionIdx, '推荐区必须仍是 shell 的前一个兄弟（外部上方）');
  assert.ok(/mb-1\.5/.test(block), '保持 mb-1.5 紧贴输入框上沿');
  // 横向排布 / 移动端不换行 / 隐藏滚动条
  const container = block.slice(block.indexOf('data-composer-suggestions="true"'), block.indexOf('{suggestions.map'));
  assert.ok(/flex-nowrap/.test(container) && /overflow-x-auto/.test(container) && /no-scrollbar/.test(container), '单行横向滚动 + 隐藏滚动条');
  // 点击只填模板并聚焦，不自动提交
  assert.ok(/onClick=\{\(\) => applySuggestion\(item\.template\)\}/.test(block), '点击只调用 applySuggestion');
  assert.ok(/onMouseDown=\{\(e\) => \{[\s\S]*?e\.preventDefault\(\);/.test(block), 'mousedown 不抢 textarea 焦点');
  assert.ok(!/onSubmit|handleSubmit/.test(block), '推荐区不得触发提交');
  for (const hook of ['data-suggestion=', 'data-suggestion-template=', 'data-suggestion-primary=', 'title={`填入：${item.template}`}']) {
    assert.ok(block.includes(hook), `保留测试钩子 ${hook}`);
  }
});

test('R10: R9 不变量 —— 移动端视觉 32px + ::before 44px 热区（视觉与热区解耦）', () => {
  const marker = css.indexOf('信息密度 v2：手机端 composer 推荐 chips 紧凑档');
  assert.ok(marker > 0, '找不到移动端 composer 推荐 chips 紧凑档 CSS');
  const mobileCss = css.slice(marker);
  assert.match(mobileCss, /\.sg-composer-suggestions button\s*\{[\s\S]*?min-height:\s*32px\s*!important;[\s\S]*?height:\s*32px;/, '移动端 chip 视觉高度保持 32px');
  assert.match(mobileCss, /\.sg-composer-suggestions button::before\s*\{[\s\S]*?inset:\s*-6px 0;/, '::before 上下外扩 6px 保持 44px 热区');
  assert.match(mobileCss, /\.sg-composer-suggestions\s*\{[\s\S]*?padding-top:\s*6px;[\s\S]*?padding-bottom:\s*6px;[\s\S]*?margin-top:\s*-6px;/, '移动端容器为热区留白且不撑高 composer');
  assert.match(css, /\.sg-composer-suggestions::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/, '移动端隐藏横向滚动条');
});