/**
 * 本地文档解析内核（ADR-016）：零新 npm 依赖，本地优先，绝不主动联网。
 *
 * 分层：
 * 1. native：纯文本 / Markdown / CSV / TSV / JSON / XML / YAML / 代码，直接解码 +
 *    规范化 Markdown（UTF-8 / GBK / UTF-16 BOM / HTML charset 头）；
 * 2. markitdown：Microsoft 官方 MarkItDown（可选本机 Python 工具，30s 超时、
 *    仅传临时文件路径、禁网络 env）；
 * 3. libreoffice：可选本机 `soffice --headless --convert-to txt`（同样仅传路径）；
 * 4. 图片沿用已有 `ocr_text` 链路，不在此重复；不支持 / >25MB / 加密返回结构化失败。
 *
 * 安全边界：
 * - 临时目录用 `os.tmpdir()` + `mkdtemp` 随机名，finally 必删；
 * - `execFile` 参数数组（无 shell，杜绝文件名注入），stdout 上限 2MB；
 * - 环境变量清除代理变量并置 `NO_PROXY=*`，外部工具只碰本机临时文件。
 */

import crypto from 'crypto';
import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export const DOC_MAX_BYTES = 25 * 1024 * 1024;
export const DOC_MAX_CHARS = 100_000;
export const DOC_TOOL_TIMEOUT_MS = 30_000;
export const DOC_TOOL_MAX_STDOUT_BYTES = 2 * 1024 * 1024;
export const DOC_PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;

export type DocParserKind = 'native' | 'markitdown' | 'libreoffice';

export type DocParseFailureReason =
  | 'parser_unavailable'
  | 'unsupported_format'
  | 'too_large'
  | 'encrypted'
  | 'empty_file'
  | 'parse_failed'
  | 'timeout'
  | 'output_too_large'
  | 'invalid_blob';

export interface DocParseSuccess {
  ok: true;
  text_markdown: string;
  chars: number;
  truncated: boolean;
  parser: DocParserKind;
  title?: string;
  pages?: number;
  warnings: string[];
}

export interface DocParseFailure {
  ok: false;
  reason: DocParseFailureReason | string;
  message: string;
  warnings?: string[];
}

export type DocParseResult = DocParseSuccess | DocParseFailure;

export interface DocParseInput {
  data: Buffer;
  filename?: string;
  mime_type?: string;
}

interface ExternalCommand {
  cmd: string;
  args: string[];
  label: string;
}

// ---- format classification -------------------------------------------------

/** 直接本地解码的格式（扩展名 → 代码高亮语言 / 处理策略）。 */
const NATIVE_EXTENSIONS = new Set([
  'txt', 'text', 'log', 'md', 'markdown', 'mdx', 'csv', 'tsv', 'json', 'jsonl',
  'ndjson', 'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'html', 'htm',
  'css', 'scss', 'less', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'java',
  'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'scala',
  'sh', 'bash', 'ps1', 'bat', 'cmd', 'sql', 'graphql', 'vue', 'svelte', 'dockerfile',
  'makefile', 'env', 'gitignore',
]);

/** 需要外部本机解析器的格式（PDF / Office / 电子书）。 */
const EXTERNAL_EXTENSIONS = new Set([
  'pdf', 'docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt',
  'odt', 'ods', 'odp', 'rtf', 'epub',
]);

const IMAGE_OR_MEDIA_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'tif', 'tiff', 'heic',
  'mp3', 'wav', 'm4a', 'ogg', 'flac', 'webm', 'mp4', 'mov', 'avi', 'mkv',
  'zip', 'rar', '7z', 'gz', 'tar', 'exe', 'dll', 'bin',
]);

const FENCE_LANG: Record<string, string> = {
  json: 'json', jsonl: 'json', ndjson: 'json', xml: 'xml', yaml: 'yaml', yml: 'yaml',
  toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini', css: 'css', scss: 'css',
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', py: 'python',
  java: 'java', kt: 'kotlin', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp',
  go: 'go', rs: 'rust', rb: 'ruby', php: 'php', swift: 'swift', scala: 'scala',
  sh: 'bash', bash: 'bash', ps1: 'powershell', bat: 'bat', cmd: 'bat', sql: 'sql',
  graphql: 'graphql', vue: 'vue', svelte: 'svelte', env: 'dotenv',
};

function getExtension(filename?: string): string {
  const base = (filename ?? '').trim().replace(/^.*[\\/]/, '');
  const dot = base.lastIndexOf('.');
  if (dot < 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

function getStem(filename?: string): string {
  const base = (filename ?? '').trim().replace(/^.*[\\/]/, '');
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).trim();
}

function safeExt(ext: string): string {
  return /^[a-z0-9]{1,8}$/.test(ext) ? `.${ext}` : '';
}

function isNativeFormat(ext: string, mimeType?: string): boolean {
  if (ext && NATIVE_EXTENSIONS.has(ext)) return true;
  if (ext && (EXTERNAL_EXTENSIONS.has(ext) || IMAGE_OR_MEDIA_EXTENSIONS.has(ext))) return false;
  const mime = (mimeType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  if (mime.startsWith('text/')) return true;
  return (
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/x-ndjson' ||
    mime === 'application/x-yaml' ||
    mime === 'application/toml'
  );
}

function isExternalFormat(ext: string, mimeType?: string): boolean {
  if (ext && EXTERNAL_EXTENSIONS.has(ext)) return true;
  if (ext && (NATIVE_EXTENSIONS.has(ext) || IMAGE_OR_MEDIA_EXTENSIONS.has(ext))) return false;
  const mime = (mimeType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  return (
    mime === 'application/pdf' ||
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.ms-powerpoint' ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    mime === 'application/vnd.oasis.opendocument.text' ||
    mime === 'application/vnd.oasis.opendocument.spreadsheet' ||
    mime === 'application/vnd.oasis.opendocument.presentation' ||
    mime === 'application/rtf' ||
    mime === 'application/epub+zip'
  );
}

// ---- decoding & native normalization --------------------------------------

/** 从 HTML meta / XML 声明里读 charset（仅用于本地解码，不发起任何请求）。 */
function sniffCharset(text: string): string | null {
  const meta = /<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_-]+)/i.exec(text.slice(0, 8192));
  if (meta) return meta[1] ?? null;
  const xml = /<\?xml[^>]+encoding\s*=\s*["']([A-Za-z0-9_-]+)["']/i.exec(text.slice(0, 8192));
  return xml?.[1] ?? null;
}

export function decodeDocumentBytes(data: Buffer): string {
  if (data.length === 0) return '';
  // BOM priority: UTF-8 / UTF-16LE / UTF-16BE
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    return new TextDecoder('utf-8', { fatal: false }).decode(data.subarray(3));
  }
  if (data[0] === 0xff && data[1] === 0xfe) {
    return new TextDecoder('utf-16le', { fatal: false }).decode(data.subarray(2));
  }
  if (data[0] === 0xfe && data[1] === 0xff) {
    return new TextDecoder('utf-16be', { fatal: false }).decode(data.subarray(2));
  }
  const head = data.subarray(0, 8192).toString('latin1');
  const declared = sniffCharset(head);
  if (declared) {
    try {
      return new TextDecoder(declared, { fatal: false }).decode(data);
    } catch {
      // 未知/非法 charset 走下面自动探测
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    try {
      return new TextDecoder('gbk', { fatal: false }).decode(data);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(data);
    }
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16) || 32));
}

/** 极简 HTML → 可读文本/Markdown（不执行脚本、不加载资源、无 DOM 依赖）。 */
function htmlToMarkdown(html: string): string {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|iframe|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_m, level: string, inner: string) =>
      `\n\n${'#'.repeat(Number(level))} ${decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim()}\n\n`
    )
    .replace(/<li[^>]*>([\s\S]*?)<\/li\s*>/gi, (_m, inner: string) =>
      `\n- ${decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim()}`
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|section|article|table|ul|ol)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(cleaned)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseDelimited(text: string, delimiter: string): string {
  const rows: string[][] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const cells: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"' && quoted && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = !quoted;
      } else if (ch === delimiter && !quoted) {
        cells.push(cell.trim());
        cell = '';
      } else {
        cell += ch;
      }
    }
    cells.push(cell.trim());
    rows.push(cells);
    if (rows.length >= 500) break;
  }
  if (rows.length === 0) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const normalized = rows.map((r) => {
    const padded = [...r];
    while (padded.length < width) padded.push('');
    return padded.map((c) => c.replace(/\|/g, '\\|').replace(/\n/g, ' '));
  });
  const escape = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [escape(normalized[0]!), `| ${Array(width).fill('---').join(' | ')} |`, ...normalized.slice(1).map(escape)].join('\n');
}

export function firstMarkdownHeading(text: string): string | undefined {
  const match = /^#\s+(.+)$/m.exec(text);
  return match?.[1]?.trim().slice(0, 120) || undefined;
}

export interface NativeNormalizeResult {
  text: string;
  title?: string;
  warnings: string[];
}

/** 把本机直接可读的字节规范化为 Markdown。 */
export function normalizeNativeDocument(
  data: Buffer,
  filename?: string,
  mimeType?: string
): NativeNormalizeResult {
  const ext = getExtension(filename);
  const warnings: string[] = [];
  const decoded = decodeDocumentBytes(data).replace(/\0/g, '').replace(/\r\n?/g, '\n');

  let text = decoded.trim();
  if (ext === 'html' || ext === 'htm' || (mimeType ?? '').toLowerCase().includes('html')) {
    text = htmlToMarkdown(decoded);
  } else if (ext === 'csv' || ext === 'tsv') {
    text = parseDelimited(decoded, ext === 'tsv' ? '\t' : ',');
  } else if (ext === 'json' || ext === 'jsonl' || ext === 'ndjson') {
    try {
      const parsed = ext === 'json' ? JSON.parse(text) : text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
      text = `\`\`\`json\n${JSON.stringify(parsed, null, 2)}\n\`\`\``;
    } catch {
      warnings.push('JSON 解析失败，已按纯文本保留。');
      text = `\`\`\`json\n${text}\n\`\`\``;
    }
  } else if (ext === 'md' || ext === 'markdown' || ext === 'mdx') {
    // Markdown 原样保留
  } else if (FENCE_LANG[ext]) {
    text = `\`\`\`${FENCE_LANG[ext]}\n${text}\n\`\`\``;
  }

  return {
    text,
    title: firstMarkdownHeading(text) ?? (getStem(filename) || undefined),
    warnings,
  };
}

// ---- encryption detection --------------------------------------------------

const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function looksEncrypted(data: Buffer, ext: string): boolean {
  if (ext === 'pdf') {
    const head = data.subarray(0, 4096).toString('latin1');
    const tail = data.subarray(Math.max(0, data.length - 4096)).toString('latin1');
    return /\/Encrypt\s+\d+\s+\d+\s+R\b/.test(head) || /\/Encrypt\s+\d+\s+\d+\s+R\b/.test(tail);
  }
  if (EXTERNAL_EXTENSIONS.has(ext)) {
    if (data.includes(Buffer.from('EncryptedPackage', 'utf16le'))) return true;
    if (data.includes(Buffer.from('EncryptedPackage', 'latin1'))) return true;
    // OOXML / ODF / EPUB 正常应为 ZIP（PK）；OLE 头通常表示加密包或旧版二进制格式。
    if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub'].includes(ext)) {
      return data.length >= 8 && data.subarray(0, 8).equals(OLE_MAGIC);
    }
  }
  return false;
}

// ---- external local tools (no shell, no network) ---------------------------

let commandProbeCache: Map<string, boolean> | null = null;

/** 单测切换环境变量后可调用，清空本机工具探测缓存。 */
export function resetDocParserProbe(): void {
  commandProbeCache = null;
}

/** 拆分环境变量命令（支持单/双引号，绝不经过 shell）。 */
export function splitCommandString(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function commandFromEnv(envValue: string | undefined, defaultArgs: string[]): ExternalCommand | null {
  if (typeof envValue !== 'string' || !envValue.trim()) return null;
  const tokens = splitCommandString(envValue.trim());
  if (tokens.length === 0) return null;
  const cmd = tokens[0]!;
  const rest = tokens.slice(1);
  const isPython = /(?:^|[\\/])python(?:\d+(?:\.\d+)?)?(?:\.exe)?$/i.test(cmd) || /^python\d*$/i.test(cmd);
  const args = rest.length > 0 ? rest : isPython ? defaultArgs : [];
  return { cmd, args, label: `env:${envValue.trim()}` };
}

function candidatesForMarkitdown(): ExternalCommand[] {
  const fromEnv = commandFromEnv(process.env.SHIGUANG_MARKITDOWN_CMD, ['-m', 'markitdown']);
  if (fromEnv) return [fromEnv];
  const list: ExternalCommand[] = [
    { cmd: 'python', args: ['-m', 'markitdown'], label: 'python -m markitdown' },
    { cmd: 'python3', args: ['-m', 'markitdown'], label: 'python3 -m markitdown' },
  ];
  if (process.platform === 'win32') {
    list.push(
      { cmd: 'C:\\Python310\\python.exe', args: ['-m', 'markitdown'], label: 'C:\\Python310\\python.exe -m markitdown' },
      { cmd: 'py', args: ['-3', '-m', 'markitdown'], label: 'py -3 -m markitdown' }
    );
  }
  return list;
}

function candidatesForSoffice(): ExternalCommand[] {
  const fromEnv = commandFromEnv(process.env.SHIGUANG_SOFFICE_CMD, []);
  if (fromEnv) return [fromEnv];
  const list: ExternalCommand[] = [{ cmd: 'soffice', args: [], label: 'soffice' }];
  if (process.platform === 'win32') {
    list.push(
      { cmd: 'C:\\Program Files\\LibreOffice\\program\\soffice.exe', args: [], label: 'LibreOffice (x64)' },
      { cmd: 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe', args: [], label: 'LibreOffice (x86)' }
    );
  }
  return list;
}

/** 禁网络 env：剔除代理变量，强制 NO_PROXY=*。 */
export function localToolEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/proxy/i.test(key)) continue;
    env[key] = value;
  }
  env.HTTP_PROXY = '';
  env.HTTPS_PROXY = '';
  env.ALL_PROXY = '';
  env.http_proxy = '';
  env.https_proxy = '';
  env.all_proxy = '';
  env.NO_PROXY = '*';
  env.no_proxy = '*';
  env.PYTHONIOENCODING = 'utf-8';
  return env;
}

function probeKey(cmd: ExternalCommand): string {
  return `${cmd.cmd}\0${cmd.args.join('\0')}`;
}

async function isCommandAvailable(cmd: ExternalCommand, probeArgs: string[]): Promise<boolean> {
  commandProbeCache ??= new Map<string, boolean>();
  const key = probeKey(cmd);
  const cached = commandProbeCache.get(key);
  if (cached !== undefined) return cached;
  try {
    await execFileAsync(cmd.cmd, [...cmd.args, ...probeArgs], {
      timeout: 5000,
      maxBuffer: 256 * 1024,
      windowsHide: true,
      env: localToolEnv(),
    });
    commandProbeCache.set(key, true);
    return true;
  } catch {
    commandProbeCache.set(key, false);
    return false;
  }
}

export async function resolveMarkitdownCommand(): Promise<ExternalCommand | null> {
  for (const candidate of candidatesForMarkitdown()) {
    if (await isCommandAvailable(candidate, ['--help'])) return candidate;
  }
  return null;
}

export async function resolveSofficeCommand(): Promise<ExternalCommand | null> {
  for (const candidate of candidatesForSoffice()) {
    if (await isCommandAvailable(candidate, ['--headless', '--version'])) return candidate;
  }
  return null;
}

/** 供部署诊断 / 测试查询本机可选依赖状态（不发网络请求）。 */
export async function detectDocParsers(): Promise<{
  markitdown: boolean;
  libreoffice: boolean;
  markitdown_cmd: string | null;
  soffice_cmd: string | null;
}> {
  const [md, soffice] = await Promise.all([resolveMarkitdownCommand(), resolveSofficeCommand()]);
  return {
    markitdown: Boolean(md),
    libreoffice: Boolean(soffice),
    markitdown_cmd: md?.label ?? null,
    soffice_cmd: soffice?.label ?? null,
  };
}

interface ExecFailureLike {
  code?: string | number;
  killed?: boolean;
  signal?: string;
  message?: string;
  stderr?: string;
}

function classifyToolError(err: unknown): DocParseFailure {
  const e = (err ?? {}) as ExecFailureLike;
  const stderr = String(e.stderr ?? e.message ?? '').slice(0, 400);
  const combined = `${String(e.message ?? '')} ${stderr}`.toLowerCase();
  if (
    e.code === 'ENOENT' ||
    e.code === 'EACCES' ||
    /no module named markitdown|not recognized|command not found|no such file or directory/.test(combined)
  ) {
    return { ok: false, reason: 'parser_unavailable', message: '本机未安装 MarkItDown / LibreOffice 解析器。' };
  }
  if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || /maxbuffer/.test(combined)) {
    return { ok: false, reason: 'output_too_large', message: '解析输出超过 2MB 上限。' };
  }
  if (e.killed || e.signal === 'SIGTERM' || e.signal === 'SIGKILL' || /timeout|timed out|超时/.test(combined)) {
    return { ok: false, reason: 'timeout', message: '文档解析超过 30 秒超时。' };
  }
  if (/password|encrypted|encrypt|密码|加密/.test(combined)) {
    return { ok: false, reason: 'encrypted', message: '文档已加密或需要密码，无法解析。' };
  }
  return { ok: false, reason: 'parse_failed', message: `本机解析工具执行失败：${stderr || '未知错误'}` };
}

async function withTempDocument<T>(
  data: Buffer,
  ext: string,
  fn: (filePath: string, tmpDir: string, outDir: string, stem: string) => Promise<T>
): Promise<T> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sg-doc-'));
  const outDir = path.join(tmpDir, 'out');
  const stem = crypto.randomBytes(12).toString('hex');
  const filePath = path.join(tmpDir, `${stem}${safeExt(ext)}`);
  try {
    await fs.mkdir(outDir);
    await fs.writeFile(filePath, data);
    return await fn(filePath, tmpDir, outDir, stem);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function truncateResult(
  text: string,
  parser: DocParserKind,
  title?: string,
  pages?: number,
  warnings: string[] = []
): DocParseSuccess {
  const warningsOut = [...warnings];
  let finalText = text.replace(/\0/g, '').replace(/\r\n?/g, '\n').trim();
  let truncated = false;
  if (finalText.length > DOC_MAX_CHARS) {
    finalText = finalText.slice(0, DOC_MAX_CHARS);
    truncated = true;
    warningsOut.push(`正文超过 ${DOC_MAX_CHARS} 字符，已截断。`);
  }
  return {
    ok: true,
    text_markdown: finalText,
    chars: finalText.length,
    truncated,
    parser,
    ...(title ? { title } : {}),
    ...(pages && pages > 1 ? { pages } : {}),
    warnings: warningsOut,
  };
}

async function parseWithMarkitdown(input: DocParseInput, ext: string): Promise<DocParseResult> {
  const command = await resolveMarkitdownCommand();
  if (!command) return { ok: false, reason: 'parser_unavailable', message: '本机未安装 MarkItDown 解析器。' };
  return withTempDocument(input.data, ext, async (filePath) => {
    try {
      const { stdout } = await execFileAsync(command.cmd, [...command.args, filePath], {
        timeout: DOC_TOOL_TIMEOUT_MS,
        maxBuffer: DOC_TOOL_MAX_STDOUT_BYTES,
        windowsHide: true,
        env: localToolEnv(),
      });
      const text = String(stdout).trim();
      if (!text) return { ok: false, reason: 'parse_failed', message: 'MarkItDown 未返回任何正文。' };
      const pages = (text.match(/\f/g) ?? []).length + 1;
      return truncateResult(
        text,
        'markitdown',
        firstMarkdownHeading(text) ?? getStem(input.filename),
        pages
      );
    } catch (err) {
      return classifyToolError(err);
    }
  });
}

async function parseWithLibreOffice(input: DocParseInput, ext: string): Promise<DocParseResult> {
  const command = await resolveSofficeCommand();
  if (!command) return { ok: false, reason: 'parser_unavailable', message: '本机未安装 LibreOffice (soffice)。' };
  return withTempDocument(input.data, ext, async (filePath, _tmpDir, outDir, stem) => {
    try {
      await execFileAsync(
        command.cmd,
        [...command.args, '--headless', '--convert-to', 'txt', '--outdir', outDir, filePath],
        {
          timeout: DOC_TOOL_TIMEOUT_MS,
          maxBuffer: DOC_TOOL_MAX_STDOUT_BYTES,
          windowsHide: true,
          env: localToolEnv(),
        }
      );
      const txtPath = path.join(outDir, `${stem}.txt`);
      const produced = await fs.readFile(txtPath).catch(async () => {
        const files = (await fs.readdir(outDir)).filter((f) => f.toLowerCase().endsWith('.txt'));
        return files.length > 0 ? fs.readFile(path.join(outDir, files[0]!)) : null;
      });
      if (!produced) return { ok: false, reason: 'parse_failed', message: 'LibreOffice 未生成文本输出。' };
      const normalized = normalizeNativeDocument(produced, `${stem}.txt`, 'text/plain');
      if (!normalized.text) return { ok: false, reason: 'parse_failed', message: 'LibreOffice 输出为空。' };
      return truncateResult(normalized.text, 'libreoffice', normalized.title ?? getStem(input.filename), undefined, normalized.warnings);
    } catch (err) {
      return classifyToolError(err);
    }
  });
}

/** 将 PDF / Office 转为可在浏览器 inline 阅读的 PDF（供 `/api/doc/preview` 使用）。 */
export async function convertToPdfPreview(
  input: DocParseInput
): Promise<{ ok: true; data: Buffer } | { ok: false; reason: string; message: string }> {
  if (input.data.length > DOC_MAX_BYTES) {
    return { ok: false, reason: 'too_large', message: `文件超过 ${DOC_MAX_BYTES / (1024 * 1024)}MB 上限。` };
  }
  const command = await resolveSofficeCommand();
  if (!command) return { ok: false, reason: 'parser_unavailable', message: '本机未安装 LibreOffice (soffice)。' };
  const ext = getExtension(input.filename) || 'pdf';
  return withTempDocument(input.data, ext, async (filePath, _tmpDir, outDir, stem) => {
    try {
      await execFileAsync(
        command.cmd,
        [...command.args, '--headless', '--convert-to', 'pdf', '--outdir', outDir, filePath],
        {
          timeout: DOC_TOOL_TIMEOUT_MS,
          maxBuffer: DOC_TOOL_MAX_STDOUT_BYTES,
          windowsHide: true,
          env: localToolEnv(),
        }
      );
      const pdfPath = path.join(outDir, `${stem}.pdf`);
      const produced = await fs.readFile(pdfPath).catch(async () => {
        const files = (await fs.readdir(outDir)).filter((f) => f.toLowerCase().endsWith('.pdf'));
        return files.length > 0 ? fs.readFile(path.join(outDir, files[0]!)) : null;
      });
      if (!produced || produced.length === 0) {
        return { ok: false, reason: 'parse_failed', message: 'LibreOffice 未生成 PDF 预览。' };
      }
      if (produced.length > DOC_MAX_BYTES) {
        return { ok: false, reason: 'too_large', message: 'PDF 预览超过 25MB 上限。' };
      }
      return { ok: true, data: produced };
    } catch (err) {
      const failure = classifyToolError(err);
      return { ok: false, reason: failure.reason, message: failure.message };
    }
  });
}

// ---- public parse entry ----------------------------------------------------

/**
 * 解析一份本地文档。纯后端：不访问网络、不修改输入、失败返回结构化原因。
 */
export async function parseDocument(input: DocParseInput): Promise<DocParseResult> {
  const data = input.data;
  if (!data || data.length === 0) {
    return { ok: false, reason: 'empty_file', message: '文件内容为空。' };
  }
  if (data.length > DOC_MAX_BYTES) {
    return { ok: false, reason: 'too_large', message: `文件超过 ${DOC_MAX_BYTES / (1024 * 1024)}MB 上限。` };
  }
  const ext = getExtension(input.filename);
  const mime = input.mime_type;
  if (looksEncrypted(data, ext)) {
    return { ok: false, reason: 'encrypted', message: '文档已加密或需要密码，无法解析。' };
  }

  if (isNativeFormat(ext, mime)) {
    const normalized = normalizeNativeDocument(data, input.filename, mime);
    if (!normalized.text) {
      return { ok: false, reason: 'empty_file', message: '文件没有可读取的正文。' };
    }
    return truncateResult(normalized.text, 'native', normalized.title, undefined, normalized.warnings);
  }

  if (isExternalFormat(ext, mime)) {
    const warnings: string[] = [];
    const markitdown = await parseWithMarkitdown(input, ext);
    if (markitdown.ok) return markitdown;
    if (markitdown.reason === 'encrypted' || markitdown.reason === 'output_too_large' || markitdown.reason === 'timeout') {
      return markitdown;
    }
    if (markitdown.reason !== 'parser_unavailable') warnings.push(`MarkItDown 解析失败（${markitdown.reason}），尝试 LibreOffice。`);
    const libreoffice = await parseWithLibreOffice(input, ext);
    if (libreoffice.ok) {
      return { ...libreoffice, warnings: [...warnings, ...libreoffice.warnings] };
    }
    if (libreoffice.reason === 'encrypted') return libreoffice;
    return {
      ok: false,
      reason: 'parser_unavailable',
      message: '本机未检测到可用的 MarkItDown / LibreOffice 解析器，已保留原始附件。可在本地安装后重试（SHIGUANG_MARKITDOWN_CMD / SHIGUANG_SOFFICE_CMD）。',
      warnings: [...warnings, `markitdown: ${markitdown.reason}; libreoffice: ${libreoffice.reason}`],
    };
  }

  if (IMAGE_OR_MEDIA_EXTENSIONS.has(ext) || (mime ?? '').startsWith('image/') || (mime ?? '').startsWith('audio/') || (mime ?? '').startsWith('video/')) {
    return {
      ok: false,
      reason: 'unsupported_format',
      message: '图片 / 音视频请使用原有 OCR 或转写链路，不走文档解析。',
    };
  }
  return {
    ok: false,
    reason: 'unsupported_format',
    message: `暂不支持的文件格式${ext ? `（.${ext}）` : ''}，请转成 PDF / Office / 纯文本后重试。`,
  };
}
