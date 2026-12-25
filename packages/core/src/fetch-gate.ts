/**
 * 受控联网抓取的出站门禁（ADR-013，纯函数）。
 *
 * 两条硬规则都在这里落成可单测的纯函数：
 *
 * 1. **URL 必须在用户原文里**（`isUrlInSourceText`）：模型凭空编造的 URL
 *    一律拒绝，服务端返回 400 `invalid_request`。比较前做大小写 / 首尾空白 /
 *    百分号编码大小写 / 末尾斜杠规范化，但**不做模糊匹配**（不做子串包含以外
 *    的近似、不去掉 query 参数、不接受裸域名推断）。
 *
 * 2. **出站请求只带 URL**（`buildFetchPageRequestBody`）：请求体只有 `url`
 *    与 `expected_text`（后者只用于服务端本地校验），不含任何本地对象字段 /
 *    文件名 / prompt / 候选块 / 用户信息。服务端拿 `url` 发抓取请求时也只带
 *    URL 与固定 UA / Accept 头（见 `server/clip/capture.ts`）。
 *
 * 本模块是「模型侧 fetch_page 步骤 → 执行器调用」的单一转换点，客户端与服务端
 * 共用，保证两端对外发内容的理解一致。
 */

/** `fetch_page` 工具入参（sanitizeAgentSteps 清洗后的形状）。 */
export interface FetchPageStepArgs {
  url: string;
  purpose?: string;
}

/** 客户端 → `/api/ai/fetch-page` 的请求体（出站门禁白名单，只有这两个字段）。 */
export interface FetchPageRequestBody {
  url: string;
  /** 用户原始输入：服务端**仅本地**校验 URL 是否真的出现在原文里。 */
  expected_text: string;
}

/** 抓取成功的服务端响应（`POST /api/ai/fetch-page`）。 */
export interface FetchPageSuccess {
  ok: true;
  url: string;
  final_url: string;
  title: string;
  site_name: string;
  content_markdown: string;
  content_chars: number;
  fetched_at: string;
}

/** 业务失败（HTTP 200 + ok:false，网络 / 404 / 非 HTML …）。 */
export interface FetchPageFailure {
  ok: false;
  url: string;
  reason: string;
  message: string;
  status?: number;
}

export type FetchPageResponse = FetchPageSuccess | FetchPageFailure;

/** 拒绝原因（服务端 400 `invalid_request` 的 `details.reason`）。 */
export type FetchPageRejectReason = 'empty_url' | 'malformed_url' | 'url_not_in_source';

/** 与 URL 比较时去掉末尾多余的 `/`（`/Path/` ≡ `/Path`）。 */
function stripTrailingSlash(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '');
  return pathname === '/' ? '' : pathname;
}

/**
 * URL 规范化（只用于**比较**，不改写实际请求的 URL 语义）：
 * - 去掉首尾空白；
 * - scheme / host 小写（路径与 query 大小写保留）；
 * - 去掉末尾多余的 `/`（`https://a.com/` ≡ `https://a.com`）；
 * - 百分号编码统一为大写（`%2f` ≡ `%2F`）。
 *
 * 非 URL 文本原样返回，交给 `guardFetchUrl` 给结构化拒绝原因。
 */
export function normalizeUrlForCompare(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const withUpperEscapes = trimmed.replace(/%[0-9a-fA-F]{2}/g, (match) => match.toUpperCase());
  try {
    const parsed = new URL(withUpperEscapes);
    const host = parsed.host.toLowerCase();
    const pathname = stripTrailingSlash(parsed.pathname);
    const search = parsed.search;
    const hash = parsed.hash;
    return `${parsed.protocol.toLowerCase()}//${host}${pathname}${search}${hash}`;
  } catch {
    return withUpperEscapes;
  }
}

/** URL 允许的延续字符（用于判断“URL 是否在此处结束”，防前缀命中）。 */
const URL_CONTINUATION = /[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]/;

/**
 * `url` 是否逐字出现在用户原文里（规范化后）。
 *
 * 只做「原文子串」判定，并额外要求 命中的 URL 在原文里**自然结束**（后面不是
 * 又一个 URL 字符）：这样 `https://a.com/blog` 不会命中原文里的
 * `https://a.com/blog/agent-loop`（不得截短 / 改写用户给的链接）。
 *
 * 模型必须从用户输入里复制 URL，不能自行拼接 / 猜测 / 改写域名；原文为空 →
 * 恒 false（没有原文就没有授权）。
 */
export function isUrlInSourceText(url: string, sourceText: string): boolean {
  const normalizedUrl = normalizeUrlForCompare(url);
  const normalizedSource = normalizeUrlForCompare(sourceText);
  if (!normalizedUrl || !normalizedSource) return false;
  const haystack = normalizedSource.toLowerCase();
  const needle = normalizedUrl.toLowerCase();
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) return false;
    const after = haystack[index + needle.length];
    if (after === undefined || !URL_CONTINUATION.test(after)) return true;
    // 末尾斜杠等价：原文是 `https://a.com/x/`、URL 是 `https://a.com/x` 时，
    // 命中的下一个字符恰好是路径末尾的那一个 `/`。
    if (after === '/') {
      const afterSlash = haystack[index + needle.length + 1];
      if (afterSlash === undefined || !URL_CONTINUATION.test(afterSlash)) return true;
    }
    from = index + 1;
  }
}

/**
 * 服务端校验：URL 合法 + 出现在用户原文里。
 * 返回结构化拒绝原因，供 HTTP 层映射为 400 `invalid_request`。
 */
export function checkFetchPageRequest(input: {
  url: unknown;
  expectedText: unknown;
}): { ok: true; url: string; expectedText: string } | { ok: false; reason: FetchPageRejectReason; message: string } {
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  const expectedText = typeof input.expectedText === 'string' ? input.expectedText : '';
  if (!url) {
    return { ok: false, reason: 'empty_url', message: '请提供要抓取的 URL。' };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: 'malformed_url', message: '仅支持 http/https 链接。' };
    }
  } catch {
    return { ok: false, reason: 'malformed_url', message: 'URL 格式无效。' };
  }
  if (!isUrlInSourceText(url, expectedText)) {
    return {
      ok: false,
      reason: 'url_not_in_source',
      message:
        '这个 URL 不在本次用户原文里：fetch_page 只能抓取用户原文中出现的链接，不能自行拼出网址。请在纯文本里回答，或请用户把链接发出来（correction: 只能抓用户原文里逐字出现的 URL）。',
    };
  }
  return { ok: true, url, expectedText };
}

/**
 * 构造出站请求体（**白名单**，其它任何字段都被丢弃）：
 * 只有 `url` 与 `expected_text`。本地对象标题 / 正文 / 文件名 / prompt /
 * 候选块 / 用户信息一律不进来（单测断言键集合恰好是这两个）。
 */
export function buildFetchPageRequestBody(url: string, expectedText: string): FetchPageRequestBody {
  return { url: String(url ?? '').trim(), expected_text: String(expectedText ?? '') };
}

/** 步骤 args → 出站请求体（模型侧 `purpose` 只进本地日志，不出站）。 */
export function buildFetchPageRequestBodyFromStep(
  args: FetchPageStepArgs,
  sourceText: string
): FetchPageRequestBody {
  return buildFetchPageRequestBody(args.url, sourceText);
}

/**
 * 用户原文里首个 URL 候选（`http(s)://…` 或裸 `www.…`，补上 `https://`）。
 * 这里只做**文本抽取**，不保证安全：调用方必须再用
 * `guardFetchUrl`（`server/clip/url-guard.ts`，同一套 SSRF 红线）复验。
 */
export function extractSourceUrl(text: string): string | null {
  const match = /https?:\/\/[^\s"'《》<>（）()【】，。；、）]+/i.exec(text ?? '');
  if (match) {
    const candidate = match[0].replace(/[.,;:!?、。，；：！？]+$/, '');
    if (candidate) return candidate;
  }
  const bare = /www\.[A-Za-z0-9.-]+(?:\/[^\s"'《》<>（）()【】，。；、]+)?/i.exec(text ?? '');
  return bare ? `https://${bare[0].replace(/[.,;:!?、。，；：！？]+$/, '')}` : null;
}

/**
 * 用户是否**明确**要求从网络获取内容。只认两类表达：
 * 1. 「取网页」动作词：获取 / 抓取 / 打开 / 看看 / 查 / 阅读 / 总结 / 摘要 / 翻译 / 剪藏…；
 * 2. 「指网页的词（这篇 / 这个链接 / 网页 / 页面 / 文章）+ 写成 / 整理成 / 笔记」——
 *    「把本地文档整理成笔记」这种**不提网页**的本地处理不算。
 */
export function looksLikeFetchIntent(text: string): boolean {
  const clean = (text ?? '').trim();
  if (!clean) return false;
  if (
    /(?:获取|抓取|抓下来|抓一下|拉取|打开|看看|看一下|看下|查一下|查查|查阅|阅读|念一下|总结|摘要|提取|翻译|剪藏|收录|稍后读)/i.test(
      clean
    )
  ) {
    return true;
  }
  return (
    /(?:这篇|这个链接|这条链接|这个页面|这个网页|网页|页面|文章|博客|链接)/i.test(clean) &&
    /(?:写成|整理成|做成|转成|笔记|总结|摘要|标签|要点)/i.test(clean)
  );
}

export type ControlledFetchReason =
  | 'no_url'
  | 'long_task'
  | 'has_attachments'
  | 'not_explicitly_requested'
  | 'unsafe_url';

/**
 * **唯一**的“本次对话能不能联网抓取”判定（服务端 prompt 规则与客户端权限档位共用）：
 * 1. 用户原文里必须有一个安全的 http(s) URL（不当参数 / 本地路径不接受）；
 * 2. 用户必须明确表达「获取 / 查 / 看 / 总结 / 写笔记 …」意图；
 * 3. task 运行时（长任务）或本次输入带附件（本地数据不外发）一律不授予。
 *
 * 任一不成立 → 不调任何接口（尤其是「上传本地数据做处理」的路径）。
 */
export function decideControlledFetch(
  text: string,
  options: { longTask?: boolean; hasAttachments?: boolean; isSafeUrl?: (url: string) => boolean } = {}
): { allowed: boolean; url?: string; reason?: ControlledFetchReason } {
  if (options.longTask) return { allowed: false, reason: 'long_task' };
  if (options.hasAttachments) return { allowed: false, reason: 'has_attachments' };
  const clean = (text ?? '').trim();
  if (!clean) return { allowed: false, reason: 'no_url' };
  const url = extractSourceUrl(clean);
  if (!url) return { allowed: false, reason: 'no_url' };
  const isSafe = options.isSafeUrl ?? (() => true);
  if (!isSafe(url) || !isUrlInSourceText(url, clean)) {
    return { allowed: false, url, reason: 'unsafe_url' };
  }
  if (!looksLikeFetchIntent(clean)) {
    return { allowed: false, url, reason: 'not_explicitly_requested' };
  }
  return { allowed: true, url };
}

/**
 * 抓取结果 → 观察 / 日志摘要（ADR-013）。
 *
 * 摘要**必须**先给出标题与来源 URL（模型必须能在一轮之后确认「这个 URL 已经抓过了」
 * 并在输出里标注来源），剩余长度再给正文；总长 ≤ `maxChars`（默认 600，
 * 与 `AGENT_MAX_OBSERVATION_CHARS` 一致）。正文不会是完整的（也不应完整），
 * 完整原文留给本地 `applyFetchedContentFallback` 回填 / 模型后续步骤使用。
 */
export function summarizeFetchedPage(
  page: Pick<FetchPageSuccess, 'title' | 'site_name' | 'content_markdown'> &
    Partial<Pick<FetchPageSuccess, 'final_url'>>,
  maxChars = 600
): string {
  const title = (page.title ?? '').trim();
  const site = (page.site_name ?? '').trim();
  const sourceUrl = (page.final_url ?? '').trim();
  const source = sourceUrl ? `来源：${sourceUrl}` : '';
  const body = (page.content_markdown ?? '').replace(/\s+/g, ' ').trim();
  const head =
    [source || `抓取「${title || '网页'}」`, title ? `（${title}${site ? ` · ${site}` : ''}）` : '']
      .filter(Boolean)
      .join('') || '抓取网页';
  const limit = Math.max(0, Math.floor(maxChars));
  if (!body) return head.length <= limit ? head : `${head.slice(0, Math.max(0, limit - 1))}…`;
  const separator = '；正文：';
  const room = limit - head.length - separator.length - 1;
  if (room <= 0) return head.length <= limit ? head : `${head.slice(0, Math.max(0, limit - 1))}…`;
  const clipped = body.length <= room ? body : `${body.slice(0, room)}…`;
  return `${head}${separator}${clipped}`;
}
