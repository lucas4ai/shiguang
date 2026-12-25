# ADR-016：本地文档解析与在线阅读办公文件（P1）

- 状态：已采纳（阶段 1 实现）
- 日期：2026-12-25
- 相关：`docs/api-contract.md` §2/§4、`docs/adr/008-server-side-persistence.md`、`docs/adr/013-controlled-fetch.md`
- 代码：`server/doc/parse.ts`、`server/doc/routes.ts`、`server/ai/triage.ts`、`src/services/docParseClient.ts`、`src/components/shared/DocPreviewModal.tsx`

## 1. 背景与问题

上传 PDF / Word / Excel / PowerPoint / Markdown / 代码文件时，过去只保存原始 Blob，AI 分流只看到「附件清单：文件名（类型）」，读不到正文，无法对合同、报表、会议纪要等内容做理解与结构化。

约束：

1. **本地优先**：原始输入与解析正文不得主动调公网接口（可调用本机外部工具，但不能把内容发到公网）。
2. **零新 npm 依赖**：只用现有 React / Express / Node 内置能力。
3. **优雅降级**：本机解析工具不存在时绝不报错阻断主流程，仍保留原始附件。
4. **最小前端接线**：本任务以后端架构为主，不重做界面设计。

## 2. 官方/成熟库选型与「CLI 而非服务」的澄清

| 方案 | 定位 | 调用方式 | 阶段 1 采用 |
| --- | --- | --- | --- |
| **Microsoft MarkItDown**（github.com/microsoft/markitdown，MIT，Python ≥3.10） | Microsoft 官方，PDF / DOCX / XLSX / PPTX / HTML / EPUB 等 → Markdown | `pip install "markitdown[all]"` 后就是**本机一次性命令行工具**：`markitdown <file>` 或 `python -m markitdown <file>`；后端 `execFile` 调一次、读 stdout | ✅ 可选本机外部解析器（首选） |
| **LibreOffice headless**（`soffice`） | 官方办公引擎，兼容旧版 `.doc/.xls/.ppt` 与 ODF，可 `--convert-to txt/pdf` | `soffice --headless --convert-to txt --outdir <dir> <file>`，同样是**一次性 CLI，不是常驻服务** | ✅ 兜底文本解析 + 可选 Office→PDF 增强 |
| **Collabora Online / ONLYOFFICE Docs**（WOPI / Conversion API） | 在线协同编辑套件 | 需部署 WOPI/转换服务 | ❌ 阶段 1 不部署；**阶段 3 若要真在线协同编辑再评估** |
| Node 内置解码与文本规范化 | 纯文本 / Markdown / CSV / TSV / JSON / XML / YAML / 代码 | UTF-8 / GBK / UTF-16 BOM / HTML charset 头解码 + 规范化 Markdown | ✅ 默认路径，零依赖、零外部进程 |

> **重要澄清**：MarkItDown 与 `soffice --headless` 都是「调一次命令、拿一次结果」的本机 CLI 工具，**不需要起任何常驻服务，也不需要部署 WOPI / 转换服务**。可选依赖只通过两个环境变量配置可执行命令：`SHIGUANG_MARKITDOWN_CMD`、`SHIGUANG_SOFFICE_CMD`（未设置时按 PATH 与常见安装路径探测）。

图片沿用已有 `ocr_text` 机制，音频沿用 `/api/ai/transcribe`，本 ADR 不重复实现。

## 3. 解析内核（`server/doc/parse.ts`）

`parseDocument({ data, filename?, mime_type? }) -> Promise<DocParseResult>`：

- **纯文本类（native）**：直接读 bytes → BOM / charset 头 / UTF-8→GBK 解码 → 规范化 Markdown（CSV/TSV 转表格、JSON 美化、代码加围栏、HTML 去脚本标签）。
- **PDF / Office 类**：优先 MarkItDown（`python -m markitdown <tmpfile>`），检测不到或失败则尝试 `soffice --headless --convert-to txt`；两者皆不可用返回 `{ ok:false, reason:"parser_unavailable" }`。
- **拒绝项**：不支持格式（`unsupported_format`）、>25MB（`too_large`）、加密文档（`encrypted`）、空文件（`empty_file`），均返回 HTTP 200 + `{ ok:false, reason, message }`。
- **输出**：`{ ok:true, text_markdown, chars, truncated, parser: "native"|"markitdown"|"libreoffice", title?, pages?, warnings[] }`；正文上限 **100,000 字符**，超出截断并标记 `truncated: true` 与 warning。

### 降级矩阵

| 文件类型 | MarkItDown | soffice | 解析结果 | 在线预览 |
| --- | --- | --- | --- | --- |
| 纯文本 / Markdown / CSV / JSON / 代码 | 不需要 | 不需要 | `native` 直接解析 | 安全转义 HTML 阅读版 |
| PDF | 任意 | 任意 | 有 MarkItDown 时 `markitdown`，否则 `parser_unavailable` | **原件直接 inline `application/pdf`**（零转换） |
| DOCX / XLSX / PPTX / ODT / ODS / ODP / RTF / EPUB | 有 | 任意 | `markitdown` | 有解析文本 → HTML 阅读版；配置 `SHIGUANG_SOFFICE_CMD` 或 `?format=pdf` 时尝试 Office→PDF，失败静默降级 HTML |
| 旧版 DOC / XLS / PPT | 无/有 | 有/无 | MarkItDown 优先，失败回退 `libreoffice`；都无 → `parser_unavailable` | 同上 |
| 图片 / 音视频 | 不走本链 | 不走本链 | 返回 `unsupported_format` 提示走 OCR/ASR | `preview_unavailable` |

## 4. 在线阅读实现（PDF 优先，浏览器原生）

- **主路径（PDF）**：`GET /api/doc/preview/:blob_id` 若原件是 PDF，**直接 inline 返回 `application/pdf`**，零转换、最快最稳。
- **非 PDF**：有解析文本（含 MarkItDown / soffice 产物）→ 返回 `text/html; charset=utf-8` 的安全转义 HTML 阅读版（标题 + `<pre>` 正文 + 最小可读样式 + CSP `default-src 'none'`），绝不执行文档里的脚本。
- **可选增强（默认关闭）**：Office → PDF 的 `soffice --headless --convert-to pdf` 仅在显式配置 `SHIGUANG_SOFFICE_CMD` 或请求 `?format=pdf` 时尝试；转换结果以临时文件缓存 ≤24h，失败不报错、自动降级 HTML 阅读版。
- **无可用预览器**：HTTP 200 + `{ ok:false, reason:"preview_unavailable", parsed_preview?: html }`。
- **前端查看器（零新依赖）**：用浏览器原生能力 `<iframe src="/api/doc/preview/<blob_id>">` / `<embed type="application/pdf">`（Chrome / Edge 内置 PDF 阅读器），配「全屏 / 新窗口 / 下载原始文件」按钮（`src/components/shared/DocPreviewModal.tsx`）。媒体详情附件行与 composer 文档附件均可打开预览。**不引入 pdfjs**；后续若要文本选择 + 批注再考虑 `pdfjs-dist`。

## 5. 缓存与环境配置

- 解析缓存写入 `/api/repo` meta `doc_parse_cache_v1`（`{ [blob_id]: { result, cached_at, fingerprint } }`）：最多 **64 条**，按 `cached_at` 淘汰最旧；用 `data_url` 指纹校验 Blob 内容是否变化。失败结果只缓存 10 分钟，安装工具后可自动重试。
- Office→PDF 可选转换结果缓存到系统 tmp（`shiguang-doc-preview`），TTL **≤24h**，过期文件顺带清理。
- 环境变量：
  - `SHIGUANG_MARKITDOWN_CMD`：如 `"C:\Python310\python.exe" -m markitdown` 或 `markitdown`；
  - `SHIGUANG_SOFFICE_CMD`：如 `"C:\Program Files\LibreOffice\program\soffice.exe"`。

## 6. 安全边界

1. **零主动联网**：解析只读本机 `SHIGUANG_DATA_DIR` 中的 Blob；外部工具环境变量剔除所有 `*proxy*` 并强制 `NO_PROXY=*`，只传本机临时文件路径给工具；`/api/doc/*` 不调用任何公网接口。
2. **无 shell 注入**：全部用 `execFile(cmd, args[])`，不经 shell；临时文件放 `os.tmpdir()` 下 `mkdtemp` 随机目录 + 随机文件名，finally 必删；外部工具 stdout 上限 **2MB**，超时 **30s**。
3. **HTML 阅读版**：标题与正文全部 HTML 实体转义，附 CSP `default-src 'none'; style-src 'unsafe-inline'` 与 `X-Content-Type-Options: nosniff`，不执行脚本、不加载外链资源。
4. **错误契约**：业务失败 HTTP 200 `{ ok:false, reason }`；入参非法 400 `invalid_request`；blob 不存在 404 `not_found`；统一受 Origin 白名单保护。
5. **不把本地文档发到公网**：`TriageAttachmentInput.extracted_text` 仅由服务端形状清洗（字符串、trim、≤100,000 字符）后注入 `【文档正文】` 块，明确「这是用户上传的本地文件内容，禁止联网，基于正文作答」。同时 `decideControlledFetch` / `resolveAgentPermissionScopes` 在 `hasAttachments=true` 时拒绝授予 `network_read`，与 `TRIAGE_SYSTEM_INSTRUCTION` / `AGENT_SYSTEM_INSTRUCTION` 的「本地数据不外发」「`fetch_page` 与上传本地数据不能同时发生」硬规则双保险。

## 7. 后续演进

- 阶段 2：按用户偏好把解析正文并入检索索引（`search_docs`），支持全文搜文档；更强的表格/幻灯片版式还原。
- 阶段 3：真在线协同编辑再评估 Collabora Online / ONLYOFFICE Docs（WOPI）；需要文本选择与批注再评估 `pdfjs-dist`。
