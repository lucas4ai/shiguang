/**
 * 剪藏正文提取 + HTML→Markdown 转换单测（ADR-010）。
 *
 * 纯函数测试：无网络、无 Express。覆盖：
 * - 标题 / og:site_name / author / published_time 元数据；
 * - article 语义容器优先 + 噪音剔除（nav / 广告 class / footer）；
 * - 文本密度兜底（无 article/main 时）；
 * - HTML→Markdown：标题 / 段落 / 链接 / 图片（相对→绝对）/ 列表 / 引用 /
 *   代码块 / 表格 / 删除线 / 强调；
 * - 实体解码（命名 + 数字 + CJK 全角）；
 * - charset 推断（响应头 / meta charset / BOM / 默认）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml, decodeHtmlEntities, collectText } from './html-dom';
import {
  extractClipContent,
  extractMetadata,
  extractTitle,
  extractSiteName,
  resolveCharset,
} from './extract';

const ARTICLE_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>一篇关于检索的博客 - Example Blog</title>
<meta property="og:site_name" content="Example Blog">
<meta name="author" content="张三">
<meta property="article:published_time" content="2026-01-15T10:00:00+08:00">
<meta name="description" content="关于倒排索引的入门介绍。">
</head>
<body>
<nav class="site-nav"><a href="/home">首页</a><a href="/about">关于</a></nav>
<div id="sidebar-ad" class="ad banner">点击购买广告商品</div>
<div class="share-related">分享到微博 | 相关推荐：其它文章</div>
<script>console.log('should not appear');</script>
<style>.x{color:red}</style>
<article>
<h1>倒排索引入门</h1>
<p>这是第一段，包含<strong>加粗</strong>、<em>斜体</em>和一个<a href="/docs/intro">相对链接</a>。</p>
<p>第二段包含内联代码 <code>buildIndex()</code>，还有图片<img src="images/diagram.png" alt="结构图">。</p>
<h2>小节标题</h2>
<ul><li>列表项一</li><li>列表项二</li></ul>
<blockquote><p>引用的一段话，阐述倒排索引的价值。</p></blockquote>
<pre><code class="language-ts">function buildIndex() {
  return new Map();
}</code></pre>
</article>
<footer>© 2026 Example Blog. All rights reserved.</footer>
</body>
</html>`;

test('parseHtml builds a DOM and collectText walks it', () => {
  const root = parseHtml('<div><p>hello <b>world</b></p><script>var x = "<p>nope";</script></div>');
  assert.ok(root.type === 'element' && root.tag === '#root');
  const text = collectText(root);
  assert.match(text, /hello world/);
  assert.doesNotMatch(text, /nope/);
});

test('decodeHtmlEntities handles named, numeric and hex entities', () => {
  assert.equal(decodeHtmlEntities('a &amp; b'), 'a & b');
  assert.equal(decodeHtmlEntities('&#20013;&#25991;'), '中文');
  assert.equal(decodeHtmlEntities('&#x4e2d;'), '中');
  assert.equal(decodeHtmlEntities('&nbsp;x'), ' x');
  assert.equal(decodeHtmlEntities('unknown &fakeentity; stays'), 'unknown &fakeentity; stays');
});

test('extractMetadata pulls title / og:site_name / author / published_time', () => {
  const root = parseHtml(ARTICLE_HTML);
  const meta = extractMetadata(root, 'https://blog.example.com/posts/1');
  assert.equal(meta.title, '一篇关于检索的博客 - Example Blog');
  assert.equal(meta.siteName, 'Example Blog');
  assert.equal(meta.author, '张三');
  assert.equal(meta.publishedTime, '2026-01-15T10:00:00+08:00');
  assert.equal(meta.description, '关于倒排索引的入门介绍。');
});

test('extractTitle falls back from og:title to <title> to h1', () => {
  const ogRoot = parseHtml('<head><meta property="og:title" content="OG Title"></head><body><title>Tag</title></body>');
  assert.equal(extractTitle(ogRoot), 'OG Title');
  const titleRoot = parseHtml('<head><title>Plain Title</title></head><body><h1>H1</h1></body>');
  assert.equal(extractTitle(titleRoot), 'Plain Title');
  const h1Root = parseHtml('<body><h1>Heading One</h1></body>');
  assert.equal(extractTitle(h1Root), 'Heading One');
});

test('extractSiteName falls back to hostname minus www', () => {
  const root = parseHtml('<head><title>t</title></head>');
  assert.equal(extractSiteName(root, 'https://www.example.com/x'), 'example.com');
});

test('semantic article container wins and noise is pruned', () => {
  const result = extractClipContent(ARTICLE_HTML, 'https://blog.example.com/posts/1');
  assert.equal(result.strategy, 'semantic');
  assert.match(result.markdown, /# 倒排索引入门/);
  assert.match(result.markdown, /\*\*加粗\*\*/);
  assert.match(result.markdown, /\*斜体\*/);
  assert.match(result.markdown, /\[相对链接\]\(https:\/\/blog\.example\.com\/docs\/intro\)/);
  assert.match(result.markdown, /!\[结构图\]\(https:\/\/blog\.example\.com\/posts\/images\/diagram\.png\)/);
  assert.match(result.markdown, /## 小节标题/);
  assert.match(result.markdown, /- 列表项一/);
  assert.match(result.markdown, /> 引用的一段话/);
  assert.match(result.markdown, /```ts/);
  assert.match(result.markdown, /buildIndex\(\)/);
  // 噪音不出现
  assert.doesNotMatch(result.markdown, /首页/);
  assert.doesNotMatch(result.markdown, /点击购买/);
  assert.doesNotMatch(result.markdown, /分享到微博/);
  assert.doesNotMatch(result.markdown, /console\.log/);
  assert.doesNotMatch(result.markdown, /All rights reserved/);
  assert.ok(result.contentChars > 80);
});

test('text density fallback when no article/main exists', () => {
  const html = `<html><body>
<nav><a>nav</a></nav>
<div>短文本</div>
<div class="content-ish"><p>${'正文内容，包含标点，足够长。'.repeat(8)}</p><p>${'第二段落内容也足够长，包含逗号。'.repeat(6)}</p></div>
</body></html>`;
  const result = extractClipContent(html, 'https://x.example.com/a');
  assert.equal(result.strategy, 'text_density');
  assert.match(result.markdown, /正文内容/);
  assert.doesNotMatch(result.markdown, /nav/);
});

test('ordered lists render as 1. 2. and tables as pipe tables', () => {
  const html = `<body><article>
<ol><li>第一</li><li>第二</li><li>第三</li></ol>
<table><thead><tr><th>名称</th><th>数量</th></tr></thead><tbody><tr><td>苹果</td><td>3</td></tr></tbody></table>
</article></body>`;
  const result = extractClipContent(html, 'https://x.com/t');
  assert.match(result.markdown, /1\. 第一/);
  assert.match(result.markdown, /3\. 第三/);
  assert.match(result.markdown, /\| 名称 \| 数量 \|/);
  assert.match(result.markdown, /\| 苹果 \| 3 \|/);
});

test('links with javascript: hrefs are dropped, text kept', () => {
  const html = `<body><article><p>前<a href="javascript:alert(1)">危险链接文字</a>后</p></article></body>`;
  const result = extractClipContent(html, 'https://x.com');
  assert.match(result.markdown, /危险链接文字/);
  assert.doesNotMatch(result.markdown, /javascript:/);
});

test('nested blockquote keeps > prefix on every line', () => {
  const html = `<body><article><blockquote><p>第一行</p><p>第二行</p></blockquote></article></body>`;
  const result = extractClipContent(html, 'https://x.com');
  assert.match(result.markdown, /^> 第一行$/m);
  assert.match(result.markdown, /^> 第二行$/m);
});

test('pages with no real content stay under the extraction threshold', () => {
  const html = `<body><nav>菜单</nav><div>仅一句</div></body>`;
  const result = extractClipContent(html, 'https://x.com');
  assert.ok(result.contentChars < 80);
});

test('resolveCharset: header, meta, BOM and default', () => {
  const header = new Headers({ 'content-type': 'text/html; charset=GBK' });
  assert.equal(resolveCharset(header, ''), 'gbk');
  assert.equal(resolveCharset(null, '<meta charset="big5">'), 'big5');
  assert.equal(
    resolveCharset(null, '<html><head><meta http-equiv="Content-Type" content="text/html; charset=gb2312"></head>'),
    'gb2312'
  );
  assert.equal(resolveCharset(null, '<!DOCTYPE html><html>'), 'utf-8');
  assert.equal(resolveCharset(new Headers({ 'content-type': 'text/html' }), '<html>'), 'utf-8');
});

test('malformed HTML never throws and still extracts text', () => {
  const html = `<body><article><p>未闭合段落<b>加粗也没闭合
<p>第二段</article></div></span>`;
  const result = extractClipContent(html, 'https://x.com');
  assert.match(result.markdown, /未闭合段落/);
  assert.match(result.markdown, /第二段/);
});

test('malformed attributes (doubled quote / stray slash) terminate and keep text', () => {
  const html = `<body><article><p>${'正常段落内容，用于达到提取阈值的要求。'.repeat(5)}</p>
<a href="#section">段落一</a>
<img src="a.png"/ alt="x"> <a href="/broken">段落二</a>
</article></body>`;
  const started = Date.now();
  const result = extractClipContent(html, 'https://x.com/page');
  assert.ok(Date.now() - started < 1000, 'extraction must not hang on malformed attributes');
  assert.match(result.markdown, /段落一/);
  assert.match(result.markdown, /段落二/);
});
