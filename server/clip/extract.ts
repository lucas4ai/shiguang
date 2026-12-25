/**
 * 剪藏正文提取 + HTML→Markdown 转换（服务端，零依赖，Readability 启发式）。
 *
 * 链路：`parseHtml`（html-dom.ts）→ 元数据抽取（title / og:site_name /
 * author / published_time / charset）→ 噪音剪除 → 正文候选打分（article/
 * main/[role=main]/语义 class 优先，文本密度兜底）→ HTML→Markdown 轻量转换。
 *
 * 设计取舍（ADR-010）：不求精确复刻 Readability；目标是「抓到正文段落、
 * 保留标题/链接/图片/列表/引用/代码结构、剔除导航与广告」，剩余损失由
 * 原始 HTML Blob 存档兜底（正文提取失败仍有原文留档）。
 */

import {
  collectText,
  decodeHtmlEntities,
  elementSignature,
  isElement,
  parseHtml,
  walkElements,
  type HtmlElementNode,
  type HtmlNode,
} from './html-dom';

export interface ExtractedMetadata {
  title: string;
  siteName: string;
  author: string | null;
  publishedTime: string | null;
  description: string | null;
}

export interface ExtractResult {
  metadata: ExtractedMetadata;
  markdown: string;
  /** 去噪后的正文纯文本长度（打分与「提取失败」判定用）。 */
  contentChars: number;
  /** 兜底策略命中的正文容器描述（调试 / reason 字段用）。 */
  strategy: 'semantic' | 'text_density' | 'body_fallback';
}

/** 剪藏正文提取失败的最小阈值：低于该长度视为「没提到正文」。 */
const MIN_CONTENT_CHARS = 80;

/** 广告 / 导航 / 杂音的 class/id 关键词（与 Readability unlikelyCandidates 同源精简）。 */
const NOISE_SIGNATURE_RE =
  /(?:^|[\s_-])(?:ad|ads|advert|advertisement|banner|promo|sponsor|sidebar|comment|comments|share|sharing|related|recommend|recommended|popup|modal|subscribe|newsletter|breadcrumb|pagination|nav|navbar|navigation|menu|toc|footer|copyright|cookie|consent|widget|social|toolbar|popup|pebble|hidden|offscreen|noprint)(?:[\s_-]|$)/u;

/** 候选正文容器的语义优先序（article > main > [role=main] > 语义 class/id）。 */
const CONTENT_CONTAINER_SELECTORS: ReadonlyArray<{ tag: string; attr?: string; value?: string }> = [
  { tag: 'article' },
  { tag: 'main' },
  { tag: 'div', attr: 'role', value: 'main' },
  { tag: 'section', attr: 'role', value: 'main' },
  { tag: 'div', attr: 'itemprop', value: 'articleBody' },
  { tag: 'article', attr: 'itemprop', value: 'articleBody' },
];

/** 语义 class/id 命中的正文容器关键词（.article / .post / #content…）。 */
const CONTENT_CLASS_RE =
  /(?:^|[\s_-])(?:article|post|entry|content|main|story|page|markdown|prose)(?:[\s_-]|$)/u;

const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'iframe', 'svg', 'canvas', 'form',
  'nav', 'header', 'footer', 'aside', 'button', 'select', 'input',
  'template', 'audio', 'video', 'object', 'embed',
]);

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

function metaContent(root: HtmlElementNode, keys: ReadonlyArray<{ attr: string; value: string }>): string | null {
  let found: string | null = null;
  walkElements(root, (el) => {
    if (found !== null || el.tag !== 'meta') return;
    const attrs = el.attrs;
    for (const key of keys) {
      if (attrs[key.attr]?.toLowerCase() === key.value) {
        const content = attrs.content ?? '';
        if (content.trim()) {
          found = content.trim();
          return;
        }
      }
    }
  });
  return found;
}

function extractTitleTag(root: HtmlElementNode): string | null {
  let title: string | null = null;
  walkElements(root, (el) => {
    if (el.tag === 'title' && title === null) {
      const text = collectText(el);
      if (text.trim()) title = text.trim();
    }
  });
  return title;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** og:title → twitter:title → <title> → h1。 */
export function extractTitle(root: HtmlElementNode): string {
  const og = metaContent(root, [
    { attr: 'property', value: 'og:title' },
    { attr: 'name', value: 'og:title' },
    { attr: 'name', value: 'twitter:title' },
  ]);
  if (og) return normalizeWhitespace(og);
  const titleTag = extractTitleTag(root);
  if (titleTag) return normalizeWhitespace(titleTag);
  let h1: string | null = null;
  walkElements(root, (el) => {
    if (h1 === null && el.tag === 'h1') {
      const text = collectText(el);
      if (text.trim()) h1 = text.trim();
    }
  });
  return h1 ? normalizeWhitespace(h1) : '';
}

/** og:site_name > twitter:site > hostname 兜底。 */
export function extractSiteName(root: HtmlElementNode, baseUrl: string): string {
  const og = metaContent(root, [
    { attr: 'property', value: 'og:site_name' },
    { attr: 'name', value: 'og:site_name' },
    { attr: 'name', value: 'twitter:site' },
  ]);
  if (og) return normalizeWhitespace(og);
  try {
    return new URL(baseUrl).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function extractMetadata(root: HtmlElementNode, baseUrl: string): ExtractedMetadata {
  const author =
    metaContent(root, [
      { attr: 'name', value: 'author' },
      { attr: 'property', value: 'article:author' },
    ]) ?? null;
  const publishedTime =
    metaContent(root, [
      { attr: 'property', value: 'article:published_time' },
      { attr: 'name', value: 'article:published_time' },
      { attr: 'name', value: 'date' },
      { attr: 'name', value: 'pubdate' },
    ]) ?? null;
  const description =
    metaContent(root, [
      { attr: 'name', value: 'description' },
      { attr: 'property', value: 'og:description' },
    ]) ?? null;
  return {
    title: extractTitle(root),
    siteName: extractSiteName(root, baseUrl),
    author: author ? normalizeWhitespace(author) : null,
    publishedTime: publishedTime ? normalizeWhitespace(publishedTime) : null,
    description: description ? normalizeWhitespace(description) : null,
  };
}

// ---------------------------------------------------------------------------
// Charset
// ---------------------------------------------------------------------------

/**
 * 从响应头 / HTML meta / BOM 推断解码用的 charset 标签。
 * 返回 Node `TextDecoder` 可接受的编码名（小写）。
 */
export function resolveCharset(responseHeaders: Headers | null, htmlHead: string): string {
  const contentType = responseHeaders?.get('content-type');
  if (contentType) {
    const m = /charset\s*=\s*"?([\w-]+)"?/i.exec(contentType);
    if (m?.[1]) return m[1].toLowerCase();
  }
  const metaMatch =
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)["']?/i.exec(htmlHead) ??
    /<\?xml[^>]+encoding\s*=\s*["']([\w-]+)["']/i.exec(htmlHead);
  if (metaMatch?.[1]) return metaMatch[1].toLowerCase();
  const head = htmlHead.slice(0, 4);
  if (head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xfe) return 'utf-16le';
  if (head.charCodeAt(0) === 0xfe && head.charCodeAt(1) === 0xff) return 'utf-16be';
  return 'utf-8';
}

// ---------------------------------------------------------------------------
// Noise pruning + content scoring
// ---------------------------------------------------------------------------

function isNoiseElement(el: HtmlElementNode): boolean {
  if (SKIP_TAGS.has(el.tag)) return true;
  if (el.attrs.hidden !== undefined) return true;
  if ((el.attrs['aria-hidden'] ?? '').toLowerCase() === 'true') return true;
  if (el.attrs.role === 'navigation' || el.attrs.role === 'banner' || el.attrs.role === 'complementary') {
    return true;
  }
  if (NOISE_SIGNATURE_RE.test(el.attrs.id ?? '') || NOISE_SIGNATURE_RE.test(el.attrs.class ?? '')) {
    return true;
  }
  if ((el.attrs.style ?? '').includes('display:none') || (el.attrs.style ?? '').includes('display: none')) {
    return true;
  }
  return false;
}

/** 判定一个块级元素是否可作为正文候选容器。 */
function isBlockContainer(tag: string): boolean {
  return (
    tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' ||
    tag === 'td' || tag === 'body'
  );
}

function scoreElement(el: HtmlElementNode): { score: number; text: string; paragraphCount: number } {
  const parts: string[] = [];
  let paragraphs = 0;
  let commas = 0;
  const visit = (node: HtmlNode): void => {
    if (node.type === 'text') return;
    if (isNoiseElement(node)) return;
    if (node.tag === 'p' || node.tag === 'pre' || node.tag === 'blockquote') paragraphs += 1;
    for (const child of node.children) {
      if (child.type === 'text') {
        parts.push(child.text);
      } else {
        visit(child);
      }
    }
  };
  visit(el);
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  for (const ch of text) if (ch === ',' || ch === '，' || ch === '、') commas += 1;
  // Readability 风格：文本长度为主，标点密度与段落结构加分。
  let score = text.length + Math.min(paragraphs * 30, 300) + Math.min(commas * 4, 120);
  const sig = elementSignature(el);
  if (CONTENT_CLASS_RE.test(sig)) score += 120;
  if (NOISE_SIGNATURE_RE.test(sig)) score -= 400;
  if (el.tag === 'article' || el.tag === 'main') score += 150;
  return { score, text, paragraphCount: paragraphs };
}

function isUnlikelyCandidate(el: HtmlElementNode): boolean {
  const sig = elementSignature(el);
  if (NOISE_SIGNATURE_RE.test(sig)) return true;
  if (el.tag === 'ul' || el.tag === 'ol' || el.tag === 'table') return false;
  return false;
}

interface ContentCandidate {
  el: HtmlElementNode;
  score: number;
  text: string;
  paragraphCount: number;
}

function findCandidates(root: HtmlElementNode): ContentCandidate[] {
  const candidates: ContentCandidate[] = [];
  walkElements(root, (el) => {
    if (!isBlockContainer(el.tag)) return;
    if (isUnlikelyCandidate(el)) return;
    if (SKIP_TAGS.has(el.tag)) return;
    const { score, text, paragraphCount } = scoreElement(el);
    if (text.length < MIN_CONTENT_CHARS && paragraphCount === 0) return;
    candidates.push({ el, score, text, paragraphCount });
  });
  return candidates;
}

function pickContentContainer(root: HtmlElementNode): { el: HtmlElementNode; strategy: ExtractResult['strategy'] } {
  // 1. 语义容器优先：article / main / [role=main] / itemprop=articleBody。
  for (const selector of CONTENT_CONTAINER_SELECTORS) {
    let found: HtmlElementNode | null = null;
    walkElements(root, (el) => {
      if (found) return;
      if (el.tag !== selector.tag) return;
      if (selector.attr && (el.attrs[selector.attr] ?? '').toLowerCase() !== selector.value) return;
      if (el.tag === 'article' && NOISE_SIGNATURE_RE.test(elementSignature(el))) return;
      const text = collectText(el);
      if (text.replace(/\s+/g, ' ').trim().length >= MIN_CONTENT_CHARS) found = el;
    });
    if (found) return { el: found, strategy: 'semantic' };
  }
  // 2. 文本密度兜底：所有块级候选里分数最高者。
  const candidates = findCandidates(root);
  if (candidates.length > 0) {
    let best = candidates[0];
    for (const c of candidates) {
      if (c.score > best.score) best = c;
    }
    return { el: best.el, strategy: 'text_density' };
  }
  // 3. body 直接兜底（由调用方按 contentChars 判定成败）。
  let body: HtmlElementNode | null = null;
  walkElements(root, (el) => {
    if (!body && el.tag === 'body') body = el;
  });
  return { el: body ?? root, strategy: 'body_fallback' };
}

// ---------------------------------------------------------------------------
// HTML -> Markdown
// ---------------------------------------------------------------------------

function resolveUrl(raw: string | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(?:javascript|data|vbscript):/i.test(trimmed)) return null;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

function escapeTableCell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/** 收集元素「直接行内文本」（含行内子元素，跳过块级子元素之后的部分）。 */
function inlineText(node: HtmlNode): string {
  if (node.type === 'text') return node.text.replace(/\s+/g, ' ');
  if (SKIP_TAGS.has(node.tag)) return '';
  if (node.tag === 'br') return ' ';
  let out = '';
  for (const child of node.children) out += inlineText(child);
  return out;
}

class MarkdownBuilder {
  private lines: string[] = [];
  private listDepth = 0;

  push(line: string): void {
    this.lines.push(line);
  }

  pushBlank(): void {
    if (this.lines.length > 0 && this.lines[this.lines.length - 1] !== '') this.lines.push('');
  }

  get depth(): number {
    return this.listDepth;
  }
  set depth(v: number) {
    this.listDepth = v;
  }

  toString(): string {
    return this.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
}

function renderInlineChildren(children: readonly HtmlNode[], baseUrl: string, out: MarkdownBuilder): string {
  let text = '';
  for (const child of children) {
    if (child.type === 'text') {
      text += child.text.replace(/\s+/g, ' ');
      continue;
    }
    if (SKIP_TAGS.has(child.tag)) continue;
    switch (child.tag) {
      case 'br':
        text += ' ';
        break;
      case 'a': {
        const label = normalizeWhitespace(inlineText(child));
        const href = resolveUrl(child.attrs.href, baseUrl);
        if (!label && child.children.length > 0) {
          // 链接内容全是图片等非文本：保留子元素处理。
          const nested = renderInlineChildren(child.children, baseUrl, out);
          text += nested || (href ? `[${href}](${href})` : '');
          break;
        }
        if (!label) {
          if (href) text += href;
          break;
        }
        text += href ? `[${label}](${href})` : label;
        break;
      }
      case 'img': {
        const src = resolveUrl(child.attrs.src, baseUrl);
        const alt = normalizeWhitespace(child.attrs.alt ?? '').replace(/[[\]]/g, '');
        if (src) text += `![${alt}](${src})`;
        break;
      }
      case 'strong':
      case 'b': {
        const inner = normalizeWhitespace(inlineText(child));
        if (inner) text += `**${inner}**`;
        break;
      }
      case 'em':
      case 'i': {
        const inner = normalizeWhitespace(inlineText(child));
        if (inner) text += `*${inner}*`;
        break;
      }
      case 'del':
      case 's': {
        const inner = normalizeWhitespace(inlineText(child));
        if (inner) text += `~~${inner}~~`;
        break;
      }
      case 'code': {
        const inner = (collectText(child, { collapse: false }) || '').replace(/\s+/g, ' ').trim();
        if (inner) text += `\`${inner}\``;
        break;
      }
      case 'sub':
      case 'sup': {
        text += normalizeWhitespace(inlineText(child));
        break;
      }
      default: {
        if (HEADINGS.has(child.tag) || isBlockContainer(child.tag) || child.tag === 'p' || child.tag === 'blockquote' || child.tag === 'pre' || child.tag === 'table' || child.tag === 'figure') {
          // 行内上下文里遇到块级子元素：先渲染已积累文本，再块级渲染。
          if (text.trim()) {
            out.push(normalizeWhitespace(text));
            out.pushBlank();
          } else if (text) {
            text = '';
          }
          renderBlock(child, baseUrl, out);
          continue;
        }
        text += inlineText(child);
        break;
      }
    }
  }
  return text;
}

function renderBlock(node: HtmlElementNode, baseUrl: string, out: MarkdownBuilder): void {
  const tag = node.tag;
  if (SKIP_TAGS.has(tag) || isNoiseElement(node)) return;

  if (HEADINGS.has(tag)) {
    const level = Number(tag[1]);
    const text = normalizeWhitespace(inlineText(node));
    if (text) {
      out.push(`${'#'.repeat(Math.min(level, 6))} ${text}`);
      out.pushBlank();
    }
    return;
  }

  if (tag === 'p' || tag === 'figcaption') {
    const text = renderInlineChildren(node.children, baseUrl, out).trim();
    if (text.trim()) {
      out.push(normalizeWhitespace(text));
      out.pushBlank();
    }
    return;
  }

  if (tag === 'pre') {
    const raw = collectText(node, { collapse: false });
    const codeText = raw.replace(/\u00a0/g, ' ');
    if (codeText.trim()) {
      const lang = (node.children.find(isElement)?.attrs.class ?? '').match(/language-([\w-]+)/)?.[1] ?? '';
      out.push('```' + lang);
      out.push(codeText.replace(/^\n+|\n+$/g, ''));
      out.push('```');
      out.pushBlank();
    }
    return;
  }

  if (tag === 'blockquote') {
    const inner = new MarkdownBuilder();
    renderBlocks(node.children, baseUrl, inner);
    const text = inner.toString();
    if (text.trim()) {
      for (const line of text.split('\n')) {
        out.push(line.trim() ? `> ${line}` : '>');
      }
      out.pushBlank();
    }
    return;
  }

  if (tag === 'ul' || tag === 'ol') {
    renderList(node, baseUrl, out);
    return;
  }

  if (tag === 'table') {
    renderTable(node, out);
    return;
  }

  if (tag === 'hr') {
    out.push('---');
    out.pushBlank();
    return;
  }

  if (tag === 'img') {
    const src = resolveUrl(node.attrs.src, baseUrl);
    const alt = normalizeWhitespace(node.attrs.alt ?? '').replace(/[[\]]/g, '');
    if (src) {
      out.push(`![${alt}](${src})`);
      out.pushBlank();
    }
    return;
  }

  if (tag === 'figure') {
    renderBlocks(node.children, baseUrl, out);
    return;
  }

  if (tag === 'a' || tag === 'span' || tag === 'abbr' || tag === 'time' || tag === 'small' || tag === 'label' || tag === 'cite') {
    const text = renderInlineChildren(node.children, baseUrl, out);
    if (text.trim()) {
      out.push(normalizeWhitespace(text));
      out.pushBlank();
    }
    return;
  }

  if (tag === 'dl') {
    for (const child of node.children) {
      if (child.type === 'text') continue;
      if (child.tag === 'dt' || child.tag === 'dd') {
        const text = normalizeWhitespace(inlineText(child));
        if (text) out.push(`- ${text}`);
      }
    }
    out.pushBlank();
    return;
  }

  // 通用容器（div / section / article / main / body / td…）：递归块级渲染。
  renderBlocks(node.children, baseUrl, out);
}

function renderBlocks(children: readonly HtmlNode[], baseUrl: string, out: MarkdownBuilder): void {
  // 把「行内节点序列」合并成隐式段落：连续行内子元素被拼成一段。
  let inlineBuffer: HtmlNode[] = [];
  const flushInline = (): void => {
    if (inlineBuffer.length === 0) return;
    const text = renderInlineChildren(inlineBuffer, baseUrl, out);
    if (text.trim()) {
      out.push(normalizeWhitespace(text));
      out.pushBlank();
    }
    inlineBuffer = [];
  };
  for (const child of children) {
    if (child.type === 'text') {
      inlineBuffer.push(child);
      continue;
    }
    if (SKIP_TAGS.has(child.tag) || isNoiseElement(child)) continue;
    if (
      child.tag === 'p' || child.tag === 'div' || child.tag === 'section' || child.tag === 'article' ||
      child.tag === 'main' || child.tag === 'ul' || child.tag === 'ol' || child.tag === 'table' ||
      HEADINGS.has(child.tag) || child.tag === 'pre' || child.tag === 'blockquote' ||
      child.tag === 'hr' || child.tag === 'figure' || child.tag === 'figcaption' ||
      child.tag === 'dl' || child.tag === 'img'
    ) {
      flushInline();
      renderBlock(child, baseUrl, out);
      continue;
    }
    inlineBuffer.push(child);
  }
  flushInline();
}

function renderList(node: HtmlElementNode, baseUrl: string, out: MarkdownBuilder): void {
  const ordered = node.tag === 'ol';
  let index = 1;
  let pushed = false;
  for (const child of node.children) {
    if (child.type === 'text') continue;
    if (child.tag === 'li') {
      const inner = new MarkdownBuilder();
      inner.depth = out.depth + 1;
      renderBlocks(child.children, baseUrl, inner);
      const text = inner.toString();
      if (text.trim()) {
        const indent = '  '.repeat(Math.min(out.depth, 4));
        out.push(`${indent}${ordered ? `${index}. ` : '- '}${text.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim()}`);
        pushed = true;
      }
      if (ordered) index += 1;
      continue;
    }
    if (child.tag === 'ul' || child.tag === 'ol') {
      renderList(child, baseUrl, out);
      pushed = true;
    }
  }
  if (pushed) out.pushBlank();
}

function renderTable(node: HtmlElementNode, out: MarkdownBuilder): void {
  const rows: string[][] = [];
  const collectRow = (tr: HtmlElementNode): void => {
    const cells: string[] = [];
    for (const cell of tr.children) {
      if (cell.type === 'text') continue;
      if (cell.tag === 'td' || cell.tag === 'th') {
        cells.push(escapeTableCell(normalizeWhitespace(inlineText(cell))));
      }
    }
    if (cells.length > 0) rows.push(cells);
  };
  const walkTable = (el: HtmlElementNode): void => {
    for (const child of el.children) {
      if (child.type === 'text') continue;
      if (child.tag === 'tr') collectRow(child);
      else if (child.tag === 'thead' || child.tag === 'tbody' || child.tag === 'tfoot') walkTable(child);
    }
  };
  walkTable(node);
  if (rows.length === 0) return;
  const width = Math.max(...rows.map((r) => r.length));
  const normalized = rows.map((r) => {
    const next = [...r];
    while (next.length < width) next.push('');
    return next;
  });
  out.push(`| ${normalized[0].join(' | ')} |`);
  out.push(`| ${Array.from({ length: width }, () => '---').join(' | ')} |`);
  for (let i = 1; i < normalized.length; i += 1) {
    out.push(`| ${normalized[i].join(' | ')} |`);
  }
  out.pushBlank();
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * 从 HTML 字符串提取剪藏正文并转换为 Markdown。
 * `baseUrl` 用于相对链接 / 图片转绝对地址。
 */
export function extractClipContent(html: string, baseUrl: string): ExtractResult {
  const root = parseHtml(html);
  const metadata = extractMetadata(root, baseUrl);
  const { el: container, strategy } = pickContentContainer(root);

  const out = new MarkdownBuilder();
  renderBlock(container, baseUrl, out);
  let markdown = out.toString();

  // 过滤过短行（单词碎片、残留 label 等）。CJK 一字即有效，阈值放宽。
  if (markdown) {
    markdown = markdown
      .split('\n')
      .filter((line) => {
        const trimmed = line.trim();
        if (!trimmed) return true;
        if (trimmed.startsWith('#') || trimmed.startsWith('> ') || trimmed === '>' ||
          trimmed.startsWith('```') || trimmed.startsWith('---') || trimmed.startsWith('|')) {
          return true;
        }
        const stripped = trimmed.replace(/^[-*]\s+|^\d+[.)]\s+/, '');
        // 纯 ASCII 碎片（“a”、“x”类）丢弃；含 CJK 或长度 ≥3 保留。
        return /\p{Script=Han}|\d/u.test(stripped) || stripped.length >= 3 || /^!/.test(trimmed);
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const plainChars = markdown
    .split('\n')
    .filter((l) => !/^\s*(?:>|\||#{1,6}\s|```|-{3,})/.test(l))
    .join('')
    .replace(/\s+/g, '')
    .length;

  return { metadata, markdown, contentChars: plainChars, strategy };
}

export { MIN_CONTENT_CHARS, decodeHtmlEntities };
