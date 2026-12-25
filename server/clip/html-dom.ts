/**
 * 轻量 HTML 解析器（服务端剪藏抓取专用，零依赖）。
 *
 * 不做完整 HTML5 规范解析，只求「剪藏正文提取」够用的容错子集：
 * - 标签 / 属性 / 自闭合 / 注释 / 指令的扫描器（容忍畸形输入）；
 * - 隐式闭合（`<p>` 遇块级标签自动闭合、`<li>` 遇 `<li>` 等），贴近浏览器行为；
 * - `<script>` / `<style>` 内容按原始文本消费（内部 `<` `>` 不当标签）；
 * - 常用 HTML 实体解码（命名 + 数字）。
 *
 * 解析结果是一棵极简 DOM（元素 + 文本），供 `extract.ts` 做可读性提取与
 * Markdown 转换。恶意 / 畸形输入永不抛错，最多产出空树。
 */

export interface HtmlElementNode {
  type: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

export interface HtmlTextNode {
  type: 'text';
  text: string;
}

export type HtmlNode = HtmlElementNode | HtmlTextNode;

/** 无闭合标签的 void 元素。 */
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

/** 内容按原始文本消费的元素（内部不会出现有效子标签）。 */
const RAW_TEXT_TAGS = new Set(['script', 'style', 'xmp', 'plaintext']);

/** 打开 `key` 标签时会被隐式闭合的栈顶标签集合。 */
const IMPLICIT_CLOSE_ON_OPEN: Record<string, ReadonlySet<string>> = {
  p: new Set(['p']),
  li: new Set(['li']),
  dt: new Set(['dt', 'dd']),
  dd: new Set(['dt', 'dd']),
  td: new Set(['td', 'th']),
  th: new Set(['td', 'th']),
  tr: new Set(['tr', 'td', 'th']),
  option: new Set(['option']),
  // 浏览器在块级标签前自动闭合 <p>。
  div: new Set(['p']),
  section: new Set(['p']),
  article: new Set(['p']),
  header: new Set(['p']),
  footer: new Set(['p']),
  nav: new Set(['p']),
  aside: new Set(['p']),
  main: new Set(['p']),
  blockquote: new Set(['p']),
  ul: new Set(['p']),
  ol: new Set(['p']),
  dl: new Set(['p']),
  table: new Set(['p']),
  form: new Set(['p']),
  h1: new Set(['p']),
  h2: new Set(['p']),
  h3: new Set(['p']),
  h4: new Set(['p']),
  h5: new Set(['p']),
  h6: new Set(['p']),
  hr: new Set(['p']),
  pre: new Set(['p']),
  figure: new Set(['p']),
};

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'dialog', 'dd',
  'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'li',
  'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '\u200c', zwj: '\u200d',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201c', rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb',
  copy: '\u00a9', reg: '\u00ae', trade: '\u2122', deg: '\u00b0',
  plusmn: '\u00b1', times: '\u00d7', divide: '\u00f7', middot: '\u00b7',
  bull: '\u2022', dagger: '\u2020', prime: '\u2032', Prime: '\u2033',
  euro: '\u20ac', pound: '\u00a3', yen: '\u00a5', cent: '\u00a2',
  sect: '\u00a7', para: '\u00b6', larr: '\u2190', uarr: '\u2191',
  rarr: '\u2192', darr: '\u2193', harr: '\u2194', ne: '\u2260', le: '\u2264',
  ge: '\u2265', minus: '\u2212', infin: '\u221e', radic: '\u221a',
  fnof: '\u0192', alpha: '\u03b1', beta: '\u03b2', pi: '\u03c0',
  larrceil: '\u2308', oline: '\u203e', frasl: '\u2044',
  'amp;': '&', 'lt;': '<', 'gt;': '>', 'quot;': '"', 'nbsp;': ' ',
};

/** 解码常用 HTML 实体（命名 / 十进制 / 十六进制）；未知实体原样保留。 */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);?/g, (whole, body: string) => {
    if (body.startsWith('#')) {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    const named = NAMED_ENTITIES[body];
    if (named !== undefined) return named;
    return whole;
  });
}

function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

/** 解析 `<tag a="1" b=2 c>` 的属性段（已去掉 `<tag` 与 `>`）。 */
function parseAttributes(chunk: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const n = chunk.length;
  while (i < n) {
    while (i < n && (isSpace(chunk[i]) || chunk[i] === '/')) i += 1;
    if (i >= n) break;
    const start = i;
    while (i < n && !isSpace(chunk[i]) && chunk[i] !== '=' && chunk[i] !== '/') i += 1;
    const name = chunk.slice(start, i).toLowerCase();
    if (!name) {
      // 畸形输入（如孤立的 '=' / '/'）：丢弃当前字符，绝不原地打转。
      i += 1;
      continue;
    }
    while (i < n && isSpace(chunk[i])) i += 1;
    if (chunk[i] !== '=') {
      attrs[name] = '';
      continue;
    }
    i += 1;
    while (i < n && isSpace(chunk[i])) i += 1;
    if (i >= n) {
      attrs[name] = '';
      break;
    }
    let value: string;
    const quote = chunk[i];
    if (quote === '"' || quote === "'") {
      i += 1;
      const vStart = i;
      while (i < n && chunk[i] !== quote) i += 1;
      value = chunk.slice(vStart, i);
      if (i < n) i += 1;
    } else {
      const vStart = i;
      while (i < n && !isSpace(chunk[i]) && chunk[i] !== '>') i += 1;
      value = chunk.slice(vStart, i);
    }
    attrs[name] = decodeHtmlEntities(value);
  }
  return attrs;
}

/**
 * 解析 HTML 字符串为极简 DOM。根节点是虚拟 `#root` 元素。
 * 永不抛错：无法解析的部分按纯文本处理。
 */
export function parseHtml(html: string): HtmlElementNode {
  const root: HtmlElementNode = { type: 'element', tag: '#root', attrs: {}, children: [] };
  const stack: HtmlElementNode[] = [root];
  let i = 0;
  const n = html.length;

  const appendText = (raw: string): void => {
    if (!raw) return;
    const decoded = decodeHtmlEntities(raw);
    const top = stack[stack.length - 1];
    if (top) top.children.push({ type: 'text', text: decoded });
  };

  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      appendText(html.slice(i));
      break;
    }
    if (lt > i) appendText(html.slice(i, lt));
    i = lt + 1;
    if (i >= n) break;

    // Comments and markup declarations.
    if (html.startsWith('!--', i)) {
      const end = html.indexOf('-->', i + 3);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (html[i] === '!') {
      const end = html.indexOf('>', i);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (html[i] === '?') {
      const end = html.indexOf('>', i);
      i = end === -1 ? n : end + 1;
      continue;
    }

    const closing = html[i] === '/';
    if (closing) i += 1;
    const nameStart = i;
    while (i < n && /[a-zA-Z0-9:._-]/.test(html[i])) i += 1;
    const tag = html.slice(nameStart, i).toLowerCase();
    if (!tag) {
      // 畸形输入：当作普通文本（保留 '<'）。
      appendText('<');
      i = nameStart;
      continue;
    }

    if (closing) {
      const end = html.indexOf('>', i);
      i = end === -1 ? n : end + 1;
      // 向上寻找匹配的开标签；找不到则忽略该闭合标签。
      let idx = -1;
      for (let s = stack.length - 1; s > 0; s -= 1) {
        if (stack[s].tag === tag) {
          idx = s;
          break;
        }
      }
      if (idx > 0) stack.length = idx;
      continue;
    }

    // 扫描属性直到未加引号的 '>'（引号内不算）。
    // 畸形页面可能出现落单引号（如 `href="x"">`），扫描距离封顶，
    // 超过上限则退回「下一个 '>'」截断，避免一个标签吞掉整页。
    let j = i;
    let quoted: string | null = null;
    const attrScanStart = i;
    while (j < n) {
      const ch = html[j];
      if (quoted) {
        if (ch === quoted) quoted = null;
      } else if (ch === '"' || ch === "'") {
        quoted = ch;
      } else if (ch === '>') {
        break;
      }
      if (j - attrScanStart > 8192) {
        const gt = html.indexOf('>', j);
        j = gt === -1 ? n : gt;
        break;
      }
      j += 1;
    }
    const attrChunk = html.slice(i, j);
    const selfClosing = /\/\s*$/.test(attrChunk);
    const attrs = parseAttributes(attrChunk.replace(/\/\s*$/, ''));
    i = j < n ? j + 1 : n;

    if (RAW_TEXT_TAGS.has(tag)) {
      // 原始文本元素：吞到对应闭合标签（脚本/样式内容不进 DOM）。
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const rest = html.slice(i);
      const match = closeRe.exec(rest);
      const rawEnd = match ? i + match.index : n;
      const rawText = html.slice(i, rawEnd);
      i = match ? i + match.index + match[0].length : n;
      const top = stack[stack.length - 1];
      if (top) top.children.push({ type: 'element', tag, attrs, children: rawText ? [{ type: 'text', text: rawText }] : [] });
      continue;
    }

    const element: HtmlElementNode = { type: 'element', tag, attrs, children: [] };
    const top = stack[stack.length - 1];
    if (top) top.children.push(element);

    if (!VOID_TAGS.has(tag) && !selfClosing) {
      // 隐式闭合：打开块级标签前弹出会被浏览器自动闭合的栈顶标签。
      const closes = IMPLICIT_CLOSE_ON_OPEN[tag];
      if (closes) {
        while (stack.length > 1 && closes.has(stack[stack.length - 1].tag)) {
          stack.pop();
        }
      }
      stack.push(element);
    }
  }

  return root;
}

/** 元素 class + id 归一化小写拼接（噪音识别 / 候选打分用）。 */
export function elementSignature(el: HtmlElementNode): string {
  const cls = el.attrs.class ?? '';
  const id = el.attrs.id ?? '';
  return `${cls} ${id}`.toLowerCase();
}

export function isElement(node: HtmlNode): node is HtmlElementNode {
  return node.type === 'element';
}

export function isBlockTag(tag: string): boolean {
  return BLOCK_TAGS.has(tag);
}

/** 深度优先遍历元素树（含根）。 */
export function walkElements(node: HtmlNode, visit: (el: HtmlElementNode) => void): void {
  if (node.type === 'text') return;
  visit(node);
  for (const child of node.children) walkElements(child, visit);
}

/** 拼接可见文本（script/style 等原始文本元素与 `skipTags` 均整体跳过）。 */
export function collectText(node: HtmlNode, options?: { skipTags?: ReadonlySet<string>; collapse?: boolean }): string {
  const parts: string[] = [];
  const skip = options?.skipTags;
  const walk = (current: HtmlNode): void => {
    if (current.type === 'text') {
      parts.push(current.text);
      return;
    }
    if (current.tag === 'script' || current.tag === 'style') return;
    if (skip?.has(current.tag)) return;
    for (const child of current.children) walk(child);
  };
  walk(node);
  const joined = parts.join('');
  if (options?.collapse === false) return joined;
  return joined.replace(/\s+/g, ' ').trim();
}
