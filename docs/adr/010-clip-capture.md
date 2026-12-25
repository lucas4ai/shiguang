# ADR-010：剪存档 —— 服务端抓取网页原始内容（正文 Markdown + HTML Blob）

- 状态：Accepted（已实现，2026-12-25）
- 代码依据：
  - `server/clip/url-guard.ts`（SSRF 防护：协议 / 回环 / 私网 / 云元数据校验）
  - `server/clip/html-dom.ts`（零依赖轻量 HTML 解析器：容错扫描 + 隐式闭合 + 实体解码）
  - `server/clip/extract.ts`（Readability 启发式正文提取 + HTML→Markdown 转换）
  - `server/clip/capture.ts`（fetch 抓取：15s 超时 / 2MB 上限 / 逐跳重定向复验 / charset 解码）
  - `server/clip/routes.ts`（`POST /api/clip/capture` 端点 + HTML Blob 存档）
  - `server/ai/app.ts`（路由挂载，与 `/api/repo` 共享 repository 实例）
  - `src/services/clipCaptureClient.ts`（客户端封装：成功 / 业务失败 / 请求异常三态 + 降级警告行）
  - `src/features/clip/scopeHandler.ts`（新建剪藏自动抓取回填）
  - `src/App.tsx`（AI triage / agent 新建 clip 后自动补抓正文）
  - `src/components/clip/{ClipDetailView,ClipListRow,ClipCard}.tsx`（已存档/仅链接徽标 + 重新抓取按钮）
  - `src/features/clip/clipUtils.ts`（`clipArchiveStatusOf` / `isClipArchived`）
  - `server/clip/{extract,capture}.test.ts`、`src/features/clip/{clipUtils,scopeHandler}.test.ts`
- 关联：`docs/adr/008-server-side-persistence.md`（服务端 / 数据目录 / Blob 存储）、`docs/api-contract.md`（§2 路由清单新增 `/api/clip/capture`）、`docs/object-ui-contract.md`（clip 段：徽标与重新抓取）、`packages/spec/schemas/clip.v1.json`（`content` / `site_name` / `captured_at` 字段契约不变）
- 日期：2026-12-25

---

## 0. 问题（owner 反馈）

> 「剪藏的功能需要优化一下，主要是原始网页无法被正确获取，这个需要参考一些剪藏项目将原始数据保存下来，而不是一个链接」

### 0.1 现状（改造前）

- 输入 URL（modality `url` 或文本含链接）→ AI triage 建 clip 对象，但 `content`（离线快照 Markdown）**基本为空或被模型编造**——因为服务端与客户端都**没有真正抓取网页**。
- clip 只有 `source_url`（immutable）；原网页后来变更或下线，剪藏条目就退化成一个死链接。
- schema 侧不缺字段：`content`（crdt）、`site_name`、`captured_at`、`key_points`、`progress` 已就位——缺的是「抓取 + 存档」链路。

## 0.2 目标

把「链接收藏」升级为「**原始内容存档**」：抓取网页 → 提取可读正文（Markdown）→ 存进 `payload.content`；原始 HTML 作为 Blob 留档；抓不到时明确降级为「仅链接 + 警告」，永不静默失败。

---

## 1. 主流剪藏项目对标

| 项目 | 保存什么 | 可离线阅读 | 备注 |
| --- | --- | --- | --- |
| **SingleFile** | 完整单文件 HTML（资源内联 base64） | ✓ | 浏览器扩展；体积大，资源内联复杂 |
| **Wallabag** | 正文提取（Graby/Readability）+ 原文 URL | ✓ | 自托管服务端抓取，与本方案最接近 |
| **Omnivore**（已停服） | 正文提取 + 原始 HTML + PDF/EPUB 导出 | ✓ | 客户端阅读进度同步 |
| **Readwise Reader** | 正文 + 高亮 + 元数据（标题/作者/封面） | ✓ | 商业产品，强调回看 |
| **Cubox / Pocket** | 正文 + 元数据（标题/站点/发布时间/作者） | ✓ | 稍后读定位 |
| **Notion Web Clipper** | 正文选择器提取 + 图片本地化 | ✓ | 浏览器扩展 |

**取舍（本 ADR）**：

1. **必做：可读性正文 Markdown**（对应 `payload.content`，离线可读、可检索进 `search_docs`）——所有主流方案的核心。
2. **必做：原始 HTML Blob 存档**（截断 ≤2MB，`mime_type: text/html`，复用 `putBlob`）——SingleFile 思路的轻量版；正文提取失败（反爬 / 非文章页）时原文仍可追溯。
3. **不做（本阶段）**：整页截图、资源内联（图片本地化）、PDF/EPUB 导出——依赖 headless 浏览器或重度资源管道，超出零依赖约束；留待后续按需评估（§7）。

---

## 2. 架构与数据流

```
用户输入 URL（type scope 确定性命令 / home+AI triage / agent steps）
        │
        ▼
剪藏创建（clip 对象落库，content 为空）
        │
        ▼
客户端调 POST /api/clip/capture { url }          ───── 服务端
   │                                              url-guard（SSRF：协议/回环/私网/云元数据）
   │                                              fetch（UA=ShiguangClip/1.0，15s 超时，≤5 跳重定向逐跳复验）
   │                                              响应体 ≤2MB（超限截断）
   │                                              charset（响应头 > meta charset > BOM > utf-8）
   │                                              Readability 启发式正文提取 → Markdown
   │                                              原始 HTML → Blob（putBlob，data_url）
   │ ◄───────────────────────────────────────────  { ok, title, site_name, content_markdown,
   │                                                content_extracted, html_blob_id, fetched_at }
   ▼
成功：patchObject 回填 content / site_name / title（仅空白字段，crdt）→「已存档」
业务失败（HTTP 错误/超时/反爬/非 HTML）：content 头部写警告行 →「仅链接」
请求异常（服务不可达）：同上（network_error 原因）
```

### 2.1 触发时机（三条链路全部覆盖）

| 链路 | 触发点 | 实现 |
| --- | --- | --- |
| 剪藏页确定性命令（「新建剪藏 URL」「收藏 URL」/ 纯 URL） | `handleClipTypeScope` 创建后 | `enrichClipWithCapture`（scopeHandler.ts） |
| home / 任意作用域 AI triage 建 clip | `runAITriageForRaw` 返回后 | `enrichCreatedClipsWithCapture`（App.tsx，扫 `affectedIds` 里的空 content clip） |
| agent steps 建 clip（`create_object`） | `runAIAgentForRaw` 返回后 | 同上（共用 `outcome.affectedIds` 入口） |
| 详情页手动刷新 | 用户点「重新抓取」 | `ClipDetailView.refetchContent`（human patch） |

### 2.2 降级策略（不静默）

抓取失败（含反爬、404、超时、非 HTML）时 clip 仍然创建，`content` 写入两行警告：

```markdown
> ⚠️ 原文抓取失败（{reason}）：{message}
> 此条仅存链接；建议手动粘贴正文，或在详情页点「重新抓取」。
```

- `clipArchiveStatusOf` 把该警告前缀识别为 `link_only`，列表/卡片/详情的徽标不会误点亮「已存档」。
- 警告行用 blockquote，`MarkdownRenderer` 直接可渲染，用户一眼可见。

---

## 3. 抓取与提取设计（零依赖）

### 3.1 SSRF 防护（`url-guard.ts`）

- 仅 http/https（与前端 `safeExternalUrl` 同规则）；拒绝 `javascript:` / `data:` / `file:`。
- 拒绝：`localhost` / `*.localhost` / `::1` / `0.0.0.0`；IPv4 回环（127/8）、私网（10/8、192.168/16、172.16-31/12）、链路本地（169.254/16，含云元数据 169.254.169.254）、CGNAT（100.64/10）、`metadata.google.internal`。
- **逐跳重定向复验**：`fetch` 用 `redirect: 'manual'` 手动跟随（≤5 跳），每一跳的 `Location` 重新过 `guardFetchUrl`，防「公开 URL 302 跳内网」。
- 剩余风险：DNS rebinding（域名解析期内网 IP）——阶段 1 本机单用户部署可接受（`HOST=127.0.0.1` 默认绑定 + Origin 白名单仍是第一道防线），后续可加 DNS 解析后 IP 复验。

### 3.2 抓取约束（`capture.ts`）

- `User-Agent: Mozilla/5.0 (compatible; ShiguangClip/1.0; +…)`（标识自身、礼貌抓取）。
- 超时 15s（`AbortSignal.timeout`），可注入（测试）。
- 响应体 ≤2MB，超限**截断**（而不是失败——存档价值优先于完整性；截断的 HTML 仍可追溯大半正文）。
- 非 HTML（JSON / 图片 / PDF 等 content-type）→ 明确 `non_html_content` 失败。

### 3.3 charset 解码

响应体先按 `latin1` 读成字节保真 Buffer，再按推断编码解码：**响应头 `charset=` > `<meta charset>` / `http-equiv` > BOM（UTF-16LE/BE）> utf-8**。GBK/Big5 等经 Node `TextDecoder`（全平台内置）解码，不支持的编码名回退 utf-8，不抛错。

### 3.4 正文提取启发式（`extract.ts`，Readability 精简版）

1. **元数据**：`og:title` / `twitter:title` → `<title>` → `h1`；`og:site_name` / `twitter:site` → hostname（去 `www.`）；`author`、`article:published_time`、`description` 抽取（现放入响应，前端可扩展展示）。
2. **噪音剪除**：`script/style/noscript/iframe/svg/form/nav/header/footer/aside/button` + 广告语义 class/id（`ad|banner|promo|sidebar|comment|share|related|recommend|breadcrumb|pagination|menu|cookie|…`）+ `hidden` / `aria-hidden` / `display:none`。
3. **候选容器**：语义优先序 `article` > `main` > `[role=main]` > `[itemprop=articleBody]`；命中且文本 ≥80 字符直接采用（strategy=`semantic`）。否则对 `div/section/article/main/td/body` 块打分：文本长度 + 段落数×30 + 标点密度 + 语义 class 加分 − 噪音 class 减分，最高分胜出（strategy=`text_density`）。都没有则 `body_fallback`（由 `content_extracted=false` 前端降级）。
4. **HTML→Markdown**：h1-h6→`#`；p→段落；`strong/b`→`**`、`em/i`→`*`、`del/s`→`~~`；`a`→`[text](绝对化href)`（`javascript:` 丢弃）；`img`→`![alt](绝对化src)`；ul/ol/li→`-`/`1.`（嵌套缩进）；blockquote→`>`（逐行）；pre/code→围栏代码块（语言名取 `language-*` class）；table→管道表格（列补齐）；dl→列表。相对 URL 基于 `final_url` 转绝对。行级过滤：丢过短碎片（CJK/数字豁免），多余空行收敛。

### 3.5 原始 HTML 存档（SingleFile 轻量版）

抓取成功且 `save_archive`（默认 true）时，截断后的 HTML 以 `blob:sha256:<hex>` 存入 `blobs`（`text/html`、`filename: <slug>.html`、`data_url` base64）——与现有 `putBlob` 契约一致，落 `SHIGUANG_DATA_DIR/blobs.json`。`html_blob_id` 回传给前端（当前版本未写入 `media_refs`：schema `additionalProperties: true` 允许后续按需挂引用；先保持 clip payload 与 schema 文档一致，Blob 通过 id 可检索）。

> 与 `/api/repo` 的关系：共享同一 repository 实例（`createApp` 内 `getRepository()`），存档 Blob 与其它数据同目录同生命周期。重复抓取同页 → 同 sha256 blob 幂等覆盖，无冗余。

---

## 4. HTTP 契约（`POST /api/clip/capture`）

请求：`{ "url": string, "save_archive"?: boolean }`（默认 true）。

- **入参非法 / SSRF 拦截**（空 URL、非 http 协议、内网/回环/元数据端点）→ `400 invalid_request`，`details.reason` 给机器可读原因。
- **业务失败**（HTTP 4xx/5xx、超时、网络错误、非 HTML、重定向被拒、跳数超限）→ **HTTP 200** + `{ ok:false, url, reason, message, status? }`。保持 200 是刻意的：网络失败不该打断剪藏创建流程，前端降级为「仅链接 + 警告」。
- **成功** → `{ ok:true, url, final_url, title, site_name, author, published_time, description, content_markdown, content_chars, strategy, content_extracted, html_blob_id, fetched_at }`。`content_extracted=false` 表示「抓到页面但正文太短」（非文章页），前端同样降级但不写失败警告，写「无正文」提示。

详细表格见 `docs/api-contract.md` §2。

---

## 5. 数据与 schema 影响

- **零 schema 变更**：`content`（crdt）、`site_name`（lww）、`title`（lww）、`captured_at`（lww）全部复用现有字段与合并规则。`source_url` 保持 immutable（抓取用原 URL，不用 final_url 覆盖）。
- **写路径**：自动回填与「重新抓取」都走 `applyHumanFieldPatch`（`actor_kind: human`，`merge_hint: lww`）——crdt 语义下 lww set 合法（服务端抓取结果被视为用户确认的数据）；仅填空白字段，AI 编造的 content 不会被服务端结果覆盖（详见 §2.2 例外：重新抓取是用户显式触发，允许覆盖）。
- **检索**：`content` 已在 `search_index.body_fields`（clip.v1.json），存档后自然进入倒排索引；`site_name` 是 facet。
- **原始 HTML Blob 不进检索**（`text/html` blob 无 ocr/embedding 路径），仅供存档追溯。

## 6. 风险与限制

| 风险 | 缓解 |
| --- | --- |
| 反爬站点（Cloudflare 挑战、登录墙）抓不到正文 | 降级链路：仅链接 + 警告行 + 用户手动粘贴；HTML Blob 可能只存到挑战页 |
| 正文提取启发式对复杂布局误判（SPA 空壳、动态渲染） | `content_extracted=false` 降级 + 原始 HTML Blob 兜底；后续可评估 headless 渲染（§7） |
| 2MB 截断丢失尾部内容 | 正文 Markdown 通常远小于该限；截断仅影响 Blob 追溯完整性 |
| DNS rebinding 绕过 URL 守卫 | 阶段 1 本机单用户信任模型（HOST 回环绑定）；后续可加解析后 IP 复验 |
| 抓取隐私（URL 发给谁？） | 抓取发生在**本机服务端**，不出局域网；无第三方依赖 |
| AI 编造 content 与真实抓取冲突 | 自动回填只写空白；prompt 已加「严禁凭链接编造网页内容」硬规则 |

## 7. 未来工作（不在本阶段）

- 图片本地化（正文图片下载进 blobs，`content` 引用替换）——Notion Web Clipper 思路。
- 整页截图 / PDF 存档（需 headless 浏览器，违背零依赖约束）。
- 全文重抓 diff（对比两次抓取的 content 差异，标记「原文已变更」）。
- paywall / 登录态抓取（浏览器扩展或 cookie 注入）。
- `media_refs` 挂接 HTML Blob（等 `media_refs` 语义扩展到非图片 mime 后再启用）。
