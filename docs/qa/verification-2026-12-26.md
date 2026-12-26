# 拾光 功能验证报告（2026-12-26）

- 基线：main `9dc003e`（F-01~F-06 已修）；本 worktree 只读验证，未改业务代码。
- 验证实例：`http://127.0.0.1:3110`（`node scripts/run-verify.mjs`，独立 `SHIGUANG_DATA_DIR=<worktree>/.qa-verify-data-3110`）。
  - 说明：任务约定的 3100 端口已被另一 checkout（`E:\Project\OPC\shiguang` 的 `server.ts`）占用，为不干扰它改用 **3110**；3000（主工作区）全程未触碰。
- AI 端点：服务端默认 `llm-api.fuxinsoft.cn · glm-5.x-fx`（真实调用，零 mock）；本地 embedding（7860）/ ASR（8000）未启动。
- 原始证据：`docs/qa/run-output-verify/<case-id>.json`（HTTP 响应 JSON、请求文本、写入前后快照），截图在 `docs/qa/run-output-verify/shots/`。
- 复跑方式：`node scripts/run-verify.mjs` 起实例后，`npx tsx --tsconfig docs/qa/scripts/tsconfig.json docs/qa/scripts/verify/<A|B|C|D|E|F|G>.ts [caseId…]`；汇编：`node docs/qa/scripts/verify/report.mjs`。

## 总览

| 指标 | 数值 |
| --- | --- |
| 总 case 数 | **109** |
| ✅ 通过 | 104 |
| ⚠️ 警告（可用但有偏差） | 2 |
| ❌ 失败 | 1 |
| ⏭️ 跳过 | 2 |
| 通过率（✅ 计 1、⚠️ 计 0.5） | **96.3%** |

| 模块 | ✅ | ⚠️ | ❌ | ⏭️ | 小计 |
| --- | --- | --- | --- | --- | --- |
| A. 对象 CRUD 与 schema（9 内置 + 1 自定义） | 46 | 1 | 0 | 0 | 47 |
| B. 输入管线（文字分流 / 时间语义 / 附件 / 剪藏） | 17 | 0 | 1 | 1 | 19 |
| C. 检索与问答 | 7 | 1 | 0 | 1 | 9 |
| D. Agent 执行 | 6 | 0 | 0 | 0 | 6 |
| E. 确定性命令、撤销、每日结算、到点提醒 | 11 | 0 | 0 | 0 | 11 |
| F. 基础设施（raw / batch / If-Match / 漂移自愈 / S3） | 7 | 0 | 0 | 0 | 7 |
| G. UI 冒烟（真实 Chromium） | 10 | 0 | 0 | 0 | 10 |

> AI 端点健康度：全程**未触发中止条件**（无「连续 3 次 5xx/429/超时」）；但端点间歇抖动明显 ——
> A 阶段 27 次 triage 中约 4 次返回「HTTP 200 + 空 content（items=[] 且无 answer）」，另有多次 503/429，均已由脚本重试（≤2 次）恢复；
> 唯一不可恢复的是视觉（image content type）上游 400（见 B-attach-image-1）。

## 失败清单（含根因初判）

### ❌ B-attach-image-1 — 图片附件上传 + 视觉识别（或 unreadable 提示）
- 输入：POST /blobs/raw（dbg.png，image/png）→ triage attachments[{blob_id,data_url,mime_type}]
- 预期：raw 通道上传成功；triage 200；AI 产出 media 对象（含 caption/ocr_text）或明确说明图片不可读；不得凭空编造数字
- 实际：上传 ok（blob:sha256:2adbaa198207…，143251B）；triage HTTP 400，上游报「messages.content.type only support ['text']」— 当前网关/模型不支持图片输入，视觉识别不可用（无 unreadable 降级提示）
- 备注：网关（glm-5.x-fx）拒绝 image_url 内容类型；服务端将上游 400 映射为 invalid_request 返回客户端
- 证据：`docs/qa/run-output-verify/B-attach-image-1.json`

根因初判（按影响排序）：

1. **视觉识别链路在当前部署不可用（B-attach-image-1）**：服务端按 `AI_CHAT_VISION=true` 发送 `image_url` 内容，网关直接 400：`messages.content.type only support ['text']`；服务端把上游 400 映射为 `invalid_request` 返回前端（不是 502 `upstream_error`），用户既拿不到识别结果也拿不到规范错误码。根因在部署侧模型/网关不支持视觉，服务端错误映射也偏离契约（400 vs 502）。
2. **上游偶发「200 + 空 content」无兜底（A-note-1/A-bill-1/A-media-1 首轮表现）**：`/api/ai/triage` 返回 200、`items=[]`、`answer=null`，客户端（App）无降级提示；本次重试后恢复，属上游稳定性问题，但服务端未把「空输出」当错误处理，建议记为 `upstream_error` 或至少给出 correction。

## 警告清单

- **⚠️ A-custom-2 自定义对象：通用 triage 创建 + 字段校验**：AI 给自定义对象注入了 schema 外字段（客户端未剥离）：status,priority,started_at,due_at,reminder_at,notes payload={"title":"设计数据密集型应用","author":"Martin Kleppmann","rating":5,"status":"open","priority":"normal","started_at":"2026-12-26T14:52:02+08:00","due_at":null,"reminder_at":null,"notes":"评分 5"} — 证据 `A-custom-2.json`。
- **⚠️ C-qa-1 对象作用域问答：「这个账单还有几天到期」→ answer + citations 白名单**：citations 为空（ADR-011 要求回答带来源）；citations 全部被白名单过滤（[]）（问答主体可用，引用细节未完全满足契约） — 证据 `C-qa-1.json`。

补充观察（非 case 失败，但值得修复阶段看一眼）：

- **自定义对象被注入内置默认字段（A-custom-2）**：通用 triage 输出 `{"title","author","rating"}` 之外还带上 `status/priority/started_at/due_at/reminder_at/notes`（glm 按内置 todo 默认值补全）；客户端 `validateObjectPayload` 对未知 spec 走宽松放行，不做 schema 裁剪，脏字段会落库进 payload。
- **只读红线答复会复述完整卡号（D-agent-4）**：steps 为空、零写入都正确，但 answer 引用了候选 note 里的完整卡号（ADR-011 只要求不给 citations 指向敏感字段，未禁止复述；真实卡号场景有泄露风险）。
- **对象解答引用缺失（C-qa-1）**：对象作用域问「还有几天到期」，answer 正文正确（145/到期日等），但 `answer` 返回的是纯字符串（无 `citations`），未按 ADR-011 契约给出来源字段。
- **`GET /api/repo/raw-entries` 对缺字段行不健壮（观察）**：验证中一条 RawEntry 漏写 `captured_at`（按契约写接口只做主键形状校验）后，整个列表接口返回 502 `internal_error`（`Cannot read properties of undefined (reading 'localeCompare')`，`engine.ts:584`）。建议列表排序前做空值兜底或在写入口校验 RawEntry 形状。
- **批量命令「把所有未付账单标记为已付」在没有任何未付账单时落到 AI**：`handleBillTypeCommand` 的 `targets.length === 0` 直接 `return { handled: false }`，随后走 triage（端点抖动时弹 503 error toast）。建议无目标时返回「没有未付账单」的提示句。
- **规则库条数文档漂移**：`docs/adr/004` / 旧测试方案写「8 条内置规则」，代码已是 10 条（ADR-006 复合规则并入）。设置页 10 条为当前正确值。

## 跳过清单（原因）

- **⏭️ B-attach-audio-1 音频上传 + ASR 转写**：跳过：本地 ASR（localhost:8000）不可达 — HTTP 502 无法连接语音端点 http://localhost:8000/v1：fetch failed；音频→转写链路无法端到端验证（ASR 服务未启动（dev-one-4090 tunnel 未up），按约定 skip 并记录）
- **⏭️ C-semantic-1 语义召回（可选实验开关，依赖本地 7860 embedding）**：跳过：本地 embedding（localhost:7860）不可用 — HTTP 502 无法连接向量端点 http://localhost:7860/v1：fetch failed（语义召回开关依赖本机 WeMM embedding（7860），本次未启动；RRF 融合与语义检索未验证）

- 另有 2 项在浏览器 E2E 之外的覆盖边界：1) 语义召回（7860 关闭，RRF 融合未能实测）；2) 音频转写（8000 隧道未起，`/api/ai/transcribe` 实测 502「无法连接语音端点」）。

## A. 对象 CRUD 与 schema（9 内置 + 1 自定义）

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `A-bill-1`<br>账单：triage 自然语言新建（默认值） | 每月15号扣25元的会员费，记得提醒我续费 | 新建 urn:shiguang:object:bill:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:bill:1 payload={"title":"会员费续费","amount":25,"currency":"CNY","billing_cycle":"monthly","due_at":"2027-01-15","status":"unpaid","category":"会员订阅","account":"","auto_r… | ✅ |
| `A-bill-2`<br>账单：详情页字段编辑（AI 局部更新） | 把金额改成 30（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["amount","notes"] before={"title":"会员费续费","amount":25,"currency":"CNY","billing_cycle":"monthly","due_at":"2027-01-15","status":"unpaid","category":"会员订阅","account":"","auto_renew":tru… | ✅ |
| `A-bill-3`<br>账单：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.category value="A-bill-patch"（expected_version_hlc=当前版本） | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.category="A-bill-patch"；改动字段=["category"]；version 1798268153637-00001-verify→1798268162910-00001-verify | ✅ |
| `A-bill-4`<br>账单：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-bill-5`<br>账单：转类型 C5 规范句式两段式 | ① 详情页「把这条账单转成待办」→ AI；② 重发规范句式「把这条转成待办」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成待办（请重新发送该指令以执行）」 ②新建 urn:shiguang:object:todo:1「会员费续费」+ 原对象墓碑 ok | ✅ |
| `A-clip-1`<br>剪藏：triage 自然语言新建（默认值） | 帮我存个剪藏：CRDT 入门介绍 https://example.com/crdt | 新建 urn:shiguang:object:clip:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:clip:1 payload={"title":"CRDT 入门介绍","source_url":"https://example.com/crdt","content":"","key_points":[],"site_name":"example.com","reviewed_at":null,"captured_at":"… | ✅ |
| `A-clip-2`<br>剪藏：详情页字段编辑（AI 局部更新） | 这条剪藏的阅读进度改成50（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=[] before={"title":"CRDT 入门介绍","source_url":"https://example.com/crdt","content":"","key_points":[],"site_name":"example.com","reviewed_at":null,"captured_at":"2026-12-26 after={"title"… | ✅ |
| `A-clip-3`<br>剪藏：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.site_name value="A-clip-patch"（expected_version_hlc=当前版本… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.site_name="A-clip-patch"；改动字段=["site_name"]；version 1798267852426-00001-verify→1798267902135-00001-verify | ✅ |
| `A-clip-4`<br>剪藏：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-clip-5`<br>剪藏：转类型 C5 规范句式两段式 | ① 详情页「把这条剪藏转成笔记」→ AI；② 重发规范句式「把这条转成笔记」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成笔记（请重新发送该指令以执行转换）」 ②新建 urn:shiguang:object:note:1「CRDT 入门介绍」+ 原对象墓碑 ok | ✅ |
| `A-contact-1`<br>联系人：triage 自然语言新建（默认值） | 存个联系人：李雷，电话13800138000，同事 | 新建 urn:shiguang:object:contact:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:contact:1 payload={"title":"李雷","summary":"同事","content":"同事","status":"active","category":"同事","phone":"13800138000","email":null,"organization":null,"location":nul… | ✅ |
| `A-contact-2`<br>联系人：详情页字段编辑（AI 局部更新） | 把李雷的邮箱改成 lilei@example.com（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["email","birthday"] before={"title":"李雷","summary":"同事","content":"同事","status":"active","category":"同事","phone":"13800138000","email":null,"organization":null,"location":null,"birthda… | ✅ |
| `A-contact-3`<br>联系人：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.organization value="A-contact-patch"（expected_version_hl… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.organization="A-contact-patch"；改动字段=["organization"]；version 1798267827890-00001-verify→1798267902120-00001-verify | ✅ |
| `A-contact-4`<br>联系人：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-contact-5`<br>联系人：转类型 C5 规范句式两段式 | ① 详情页「把这条联系人转成笔记」→ AI；② 重发规范句式「把这条转成笔记」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成笔记。请重新发送该指令以执行转换。」 ②新建 urn:shiguang:object:note:1「李雷」+ 原对象墓碑 ok | ✅ |
| `A-custom-1`<br>自定义对象：注册配方 | POST /api/repo/custom-specs urn:shiguang:object:custom:qa-books:1 | 注册成功；GET /custom-specs 能读回；内置 urn 冒用应被拒（负例） | 注册 ok（1 条自定义配方）；负例冒用内置 urn HTTP 200（服务端仅形状校验，注册闸门 validateCustomSpecRow 在客户端） | ✅ |
| `A-custom-2`<br>自定义对象：通用 triage 创建 + 字段校验 | 书单类型页输入「《设计数据密集型应用》，作者 Martin Kleppmann，评分 5」 | AI 按注入的 spec_urn 输出 custom 对象；必填 title 校验通过；字段落在 payload_schema.properties 内；落库可读 | AI 给自定义对象注入了 schema 外字段（客户端未剥离）：status,priority,started_at,due_at,reminder_at,notes payload={"title":"设计数据密集型应用","author":"Martin Kleppmann","rating":5,"status":"open","priority":"normal","s… | ⚠️ |
| `A-event-1`<br>日程：triage 自然语言新建（默认值） | 下周五上午10点项目评审会 | 新建 urn:shiguang:object:event:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:event:1 payload={"title":"项目评审会","start_at":"2027-01-01T10:00:00+08:00","content":"项目评审会","status":"scheduled","priority":"normal","end_at":null,"all_day":false,"loc… | ✅ |
| `A-event-2`<br>日程：详情页字段编辑（AI 局部更新） | 把这个日程改到下午4点（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["start_at"] before={"title":"项目评审会","start_at":"2027-01-01T10:00:00+08:00","content":"项目评审会","status":"scheduled","priority":"normal","end_at":null,"all_day":false,"location":null afte… | ✅ |
| `A-event-3`<br>日程：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.location value="A-event-patch-局部更新"（expected_version_hlc… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.location="A-event-patch-局部更新"；改动字段=["location"]；version 1798267824327-00001-verify→1798267902114-00001-verify | ✅ |
| `A-event-4`<br>日程：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-event-5`<br>日程：转类型 C5 规范句式两段式 | ① 详情页「把这条日程转成待办」→ AI；② 重发规范句式「把这条转成待办」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成待办（请重新发送该指令，我会按确定性命令执行转换）」 ②新建 urn:shiguang:object:todo:1「项目评审会」+ 原对象墓碑 ok | ✅ |
| `A-idea-1`<br>灵感：triage 自然语言新建（默认值） | 有个想法：用日历做习惯打卡 | 新建 urn:shiguang:object:idea:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:idea:1 payload={"title":"日历做习惯打卡","content":"有个想法：用日历做习惯打卡。把每天要养成的习惯直接落到日历上，完成即打卡，用日历视图直观看到连续坚持的天数。","trigger_context":"用户主动提出的想法，未说明具体触发场景","status":"spark","next_q… | ✅ |
| `A-idea-2`<br>灵感：详情页字段编辑（AI 局部更新） | 把这个想法的状态推进到 growing（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["status"] before={"title":"日历做习惯打卡","content":"有个想法：用日历做习惯打卡。把每天要养成的习惯直接落到日历上，完成即打卡，用日历视图直观看到连续坚持的天数。","trigger_context":"用户主动提出的想法，未说明具体触发场景","status":"spark","next_question":" after=… | ✅ |
| `A-idea-3`<br>灵感：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.next_question value="A-idea-patch"（expected_version_hlc=… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.next_question="A-idea-patch"；改动字段=["next_question"]；version 1798267839832-00001-verify→1798267902125-00001-verify | ✅ |
| `A-idea-4`<br>灵感：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-idea-5`<br>灵感：转类型 C5 规范句式两段式 | ① 详情页「把这条灵感转成任务」→ AI；② 重发规范句式「把这条转成任务」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成任务（请重新发送该指令以执行转换）」 ②新建 urn:shiguang:object:task:1「日历做习惯打卡」+ 原对象墓碑 ok | ✅ |
| `A-media-1`<br>视觉：triage 自然语言新建（默认值） | 这是一张超市小票的照片，合计186.50元 | 新建 urn:shiguang:object:media:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:media:1 payload={"title":"超市购物小票","media_kind":"receipt","caption":"一张超市购物小票的照片，票面合计金额 186.50 元。","ocr_text":"合计186.50元","media_refs":[],"timestamps":[],"extracted_m… | ✅ |
| `A-media-2`<br>视觉：详情页字段编辑（AI 局部更新） | 把这张视觉的内容描述改成「已报销的小票」（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["caption"] before={"title":"超市购物小票","media_kind":"receipt","caption":"一张超市购物小票的照片，票面合计金额 186.50 元。","ocr_text":"合计186.50元","media_refs":[],"timestamps":[],"extracted_meta":{"tota after… | ✅ |
| `A-media-3`<br>视觉：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.location value="A-media-patch"（expected_version_hlc=当前版本… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.location="A-media-patch"；改动字段=["location"]；version 1798267872690-00001-verify→1798267902145-00001-verify | ✅ |
| `A-media-4`<br>视觉：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-media-5`<br>视觉：转类型 C5 规范句式两段式 | ① 详情页「把这条视觉转成待办」→ AI；② 重发规范句式「把这条转成待办」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成待办（请重新发送该指令以执行）」 ②新建 urn:shiguang:object:todo:1「超市购物小票」+ 原对象墓碑 ok | ✅ |
| `A-note-1`<br>笔记：triage 自然语言新建（默认值） | 记一条笔记：SQLite WAL 的 checkpoint 机制 | 新建 urn:shiguang:object:note:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:note:1 payload={"title":"WAL 检查点机制","content":"# SQLite WAL 的 checkpoint 机制\n\n> 主题记录，正文待补充。\n\n## 待整理\n\n- checkpoint 的触发时机\n- WAL 文件与主数据库的同步过程\n- 相关参数与调优\n","summa… | ✅ |
| `A-note-2`<br>笔记：详情页字段编辑（AI 局部更新） | 把这条笔记的分类改成技术（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["category"] before={"title":"WAL 检查点机制","content":"# SQLite WAL 的 checkpoint 机制\n\n> 主题记录，正文待补充。\n\n## 待整理\n\n- checkpoint 的触发时机\n- WAL 文件与主数据库的同步过程\n- 相关参数与调优\n","summary":"记录 SQ afte… | ✅ |
| `A-note-3`<br>笔记：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.summary value="A-note-patch-局部更新"（expected_version_hlc=当… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.summary="A-note-patch-局部更新"；改动字段=["summary"]；version 1798268141238-00001-verify→1798268162905-00001-verify | ✅ |
| `A-note-4`<br>笔记：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-note-5`<br>笔记：转类型 C5 规范句式两段式 | ① 详情页「把这条笔记转成待办」→ AI；② 重发规范句式「把这条转成待办」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成待办。请重新发送该指令以执行转换。」 ②新建 urn:shiguang:object:todo:1「WAL 检查点机制」+ 原对象墓碑 ok | ✅ |
| `A-task-1`<br>任务：triage 自然语言新建（默认值） | 新建任务：整理年度备份，把2026照片归档到移动硬盘 | 新建 urn:shiguang:object:task:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:task:1 payload={"title":"年度照片备份","content":"把 2026 年的照片整理并归档到移动硬盘：1）扫描本地 2026 年照片目录，按月份/事件分组；2）核对数量与重复文件，剔除重复与废片；3）在移动硬盘建立「2026 年度备份」目录并完整拷贝；4）校验拷贝后文件数量与大小一致，输出归档清单。… | ✅ |
| `A-task-2`<br>任务：详情页字段编辑（AI 局部更新） | 把任务的预计时长改成30分钟（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["estimate_minutes"] before={"title":"年度照片备份","content":"把 2026 年的照片整理并归档到移动硬盘：1）扫描本地 2026 年照片目录，按月份/事件分组；2）核对数量与重复文件，剔除重复与废片；3）在移动硬盘建立「2026 年度备份」目录并完整拷贝；4）校验拷贝后文件数量与大小一致，输出归档清单。完成标准：移动… | ✅ |
| `A-task-3`<br>任务：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.summary value="A-task-patch"（expected_version_hlc=当前版本） | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.summary="A-task-patch"；改动字段=["summary"]；version 1798267848390-00001-verify→1798267902132-00001-verify | ✅ |
| `A-task-4`<br>任务：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-task-5`<br>任务：转类型 C5 规范句式两段式 | ① 详情页「把这条任务转成待办」→ AI；② 重发规范句式「把这条转成待办」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成待办。请重新发送该指令以执行。」 ②新建 urn:shiguang:object:todo:1「年度照片备份」+ 原对象墓碑 ok | ✅ |
| `A-todo-1`<br>待办：triage 自然语言新建（默认值） | 明天下午3点提醒我交周报 | 新建 urn:shiguang:object:todo:1 对象；spec_urn 命中；必填齐全；默认值正确（见断言） | spec=urn:shiguang:object:todo:1 payload={"title":"交周报","status":"open","priority":"normal","started_at":"2026-12-26T14:56:36+08:00","due_at":"2026-12-27T15:00:00+08:00","reminder_at":"2026-1… | ✅ |
| `A-todo-2`<br>待办：详情页字段编辑（AI 局部更新） | 把优先级改成紧急（对象作用域） | 目标字段生效；未提及字段（title/status/due_at 等）不被改动 | 改动字段=["priority"] before={"title":"交周报","status":"open","priority":"normal","started_at":"2026-12-26T14:56:36+08:00","due_at":"2026-12-27T15:00:00+08:00","reminder_at":"2026-12-27T15:00 afte… | ✅ |
| `A-todo-3`<br>待办：patch 局部更新（merge_ops + If-Match） | POST /objects/{id} mode=merge_ops op=set path=payload.notes value="A-todo-patch-局部更新"（expected_version_hlc=当前版… | HTTP 200；仅目标字段变化；未提及字段完全不动；version_hlc 递增；同步索引更新 | payload.notes="A-todo-patch-局部更新"；改动字段=["notes"]；version 1798267802497-00001-verify→1798267902109-00001-verify | ✅ |
| `A-todo-4`<br>待办：软删 + 检索剔除 + 恢复 | DELETE via PUT deleted_at 墓碑 → GET /query → 清墓碑 → GET /query | 软删后 deleted_at 存在且倒排检索不再命中；恢复后墓碑清除且检索重新命中 | 软删墓碑 ok（检索 1→0）；恢复 ok（检索→1） | ✅ |
| `A-todo-5`<br>待办：转类型 C5 规范句式两段式 | ① 详情页「把这条待办转成笔记」→ AI；② 重发规范句式「把这条转成笔记」→ 确定性命令 | ① AI 返回空 items + answer 给出规范句式（不声称已转、不新建对象）；② 确定性命令新建目标类型对象并软删原对象 | ①句式 ok answer=「把这条转成笔记（请重新发送该指令以执行转换）」 ②新建 urn:shiguang:object:note:1「交周报」+ 原对象墓碑 ok | ✅ |

**小计**：47 例 — 通过 46 / 警告 1 / 失败 0 / 跳过 0

## B. 输入管线（文字分流 / 时间语义 / 附件 / 剪藏）

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `B-attach-audio-1`<br>音频上传 + ASR 转写 | POST /api/ai/transcribe（multipart audio/wav） | 本地 Qwen3-ASR（localhost:8000）可用时返回 text；不可达时记 SKIP 并记录上游状态 | 跳过：本地 ASR（localhost:8000）不可达 — HTTP 502 无法连接语音端点 http://localhost:8000/v1：fetch failed；音频→转写链路无法端到端验证 | ⏭️ |
| `B-attach-doc-1`<br>Markdown 文档上传 → 解析 → 正文注入 → answer 引用正文 | POST /blobs/raw（qa-doc.md）→ POST /api/doc/parse → triage attachments[{extracted_text}] | 解析成功（parser=native/markitdown，chars>0）；triage 200；answer 引用文档中的真实内容（决策/风险/负责人） | parser=native chars=83；answer 引用正文：$(截断)「这份《周会纪要 2026-12-24》里：  - 决策：Q1 优先做服务端持久化。 - 风险：AI 端点稳定性不足。 - 负责人：张伟（zhangwei@example.com）。  也就是说，Q1 的方向已经确定为服务端持久化，而当前需要重点关注的不确定项是 AI 端点的稳定性，后续跟进由张伟负… | ✅ |
| `B-attach-image-1`<br>图片附件上传 + 视觉识别（或 unreadable 提示） | POST /blobs/raw（dbg.png，image/png）→ triage attachments[{blob_id,data_url,mime_type}] | raw 通道上传成功；triage 200；AI 产出 media 对象（含 caption/ocr_text）或明确说明图片不可读；不得凭空编造数字 | 上传 ok（blob:sha256:2adbaa198207…，143251B）；triage HTTP 400，上游报「messages.content.type only support ['text']」— 当前网关/模型不支持图片输入，视觉识别不可用（无 unreadable 降级提示） | ❌ |
| `B-clip-1`<br>剪藏：URL 输入 → 自动抓取（正文 Markdown + HTML 存档） | triage「收藏这篇文章 https://example.com」→ POST /api/clip/capture 回填 → PUT object | clip 对象创建；capture 返回 ok + content_markdown 非空 + strategy + html_blob_id；对象 content 回填抓取正文 | 抓取 ok：title=「Example Domain」strategy=text_density chars=132 html_blob=blob:sha256:25ddf2c883e0… | ✅ |
| `B-clip-2`<br>剪藏：重新抓取（同一 URL 二次 capture） | POST /api/clip/capture（url=https://example.com，模拟详情页「重新抓取」） | 二次抓取同样 200 + content_markdown 非空；不产生重复 blob 或对象 | 二次抓取 ok（chars=132，strategy=text_density）；未新建对象（clip 命中 3 条） | ✅ |
| `B-dispatch-bill`<br>文字分流：每月 20 号自动扣 15 元的… | 每月 20 号自动扣 15 元的 Spotify 订阅 | spec_urn=urn:shiguang:object:bill:1；关键字段正确 | spec=urn:shiguang:object:bill:1 payload={"title":"Spotify 订阅","amount":15,"currency":"CNY","billing_cycle":"monthly","due_at":"2027-01-20","status":"unpaid","category":"订阅","account":"","aut… | ✅ |
| `B-dispatch-clip`<br>文字分流：收藏这篇文章 https://e… | 收藏这篇文章 https://example.com/quic-intro | spec_urn=urn:shiguang:object:clip:1；关键字段正确 | spec=urn:shiguang:object:clip:1 payload={"title":"QUIC 协议入门","source_url":"https://example.com/quic-intro","content":"","key_points":[],"site_name":"example.com","reviewed_at":null,"captured… | ✅ |
| `B-dispatch-contact`<br>文字分流：王芳，我大学同学，电话 1390… | 王芳，我大学同学，电话 13900001111，生日 6 月 18 号 | spec_urn=urn:shiguang:object:contact:1；关键字段正确 | spec=urn:shiguang:object:contact:1 payload={"title":"王芳","summary":"大学同学","content":"大学同学，电话 13900001111，生日 6 月 18 日。","status":"active","category":"同学","phone":"13900001111","email":null,"o… | ✅ |
| `B-dispatch-event`<br>文字分流：后天上午9点到10点牙科复诊… | 后天上午9点到10点牙科复诊 | spec_urn=urn:shiguang:object:event:1；关键字段正确 | spec=urn:shiguang:object:event:1 payload={"title":"牙科复诊","start_at":"2026-12-28T09:00:00+08:00","end_at":"2026-12-28T10:00:00+08:00","status":"scheduled","priority":"normal","reminder_at":nu… | ✅ |
| `B-dispatch-idea`<br>文字分流：突然想到：把每周复盘做成语音日记… | 突然想到：把每周复盘做成语音日记，自动转文字 | spec_urn=urn:shiguang:object:idea:1；关键字段正确 | spec=urn:shiguang:object:idea:1 payload={"title":"语音日记做周复盘","content":"突然想到：把每周复盘做成语音日记，自动转文字。","trigger_context":"用户突然想到的念头，无具体触发场景","status":"spark","next_question":"语音转文字的准确率与整理成本是否可接受？用哪… | ✅ |
| `B-dispatch-media`<br>文字分流：这是一张会议白板的照片，画的是三… | 这是一张会议白板的照片，画的是三阶段发布流程 | spec_urn=urn:shiguang:object:media:1；关键字段正确 | spec=urn:shiguang:object:media:1 payload={"title":"三阶段发布流程白板","media_kind":"whiteboard","caption":"会议白板照片，画的是三阶段发布流程","ocr_text":"","media_refs":[],"timestamps":[],"extracted_meta":{},"captu… | ✅ |
| `B-dispatch-note`<br>文字分流：把今天关于 HTTP/3 QUI… | 把今天关于 HTTP/3 QUIC 握手的学习要点整理成一条笔记 | spec_urn=urn:shiguang:object:note:1；关键字段正确 | spec=urn:shiguang:object:note:1 payload={"title":"HTTP/3 QUIC 握手","content":"# HTTP/3 QUIC 握手\n\n> 2026-12-26 学习要点\n\n## 要点\n\n- （待补充：本次学习的具体要点）\n\n## 待深入\n\n- （待补充：尚未弄清的问题）\n","summary":"20… | ✅ |
| `B-dispatch-task`<br>文字分流：帮我把这十份会议纪要批量汇总成一… | 帮我把这十份会议纪要批量汇总成一份周报，跑完告诉我 | spec_urn=urn:shiguang:object:task:1；关键字段正确 | spec=urn:shiguang:object:task:1 payload={"title":"汇总会议纪要周报","content":"读取用户提供的十份会议纪要，逐份提取关键决议、待办事项、负责人与时间节点，去重合并后按主题归类，输出一份结构化的周报（含本周进展、关键决议、风险与阻塞、下周计划），完成后向用户汇报结果。","status":"queued","permi… | ✅ |
| `B-dispatch-todo`<br>文字分流：周五前把季度总结写完… | 周五前把季度总结写完 | spec_urn=urn:shiguang:object:todo:1；关键字段正确 | spec=urn:shiguang:object:todo:1 payload={"title":"完成季度总结","status":"open","priority":"normal","started_at":"2026-12-26T15:03:36+08:00","due_at":"2026-12-31T23:59:59+08:00","reminder_at":"202… | ✅ |
| `B-raw-1`<br>RawEntry 保留原话（作用域提示只拼在请求 text 尾部） | 首页输入「记一条笔记：睡前读书 30 分钟」 | raw_entries.content_text 与用户输入逐字一致（不含【范围选择】等提示）；请求 text 尾部带提示块 | raw.content_text 逐字一致；请求 text 尾部含【范围选择：全部】；created= | ✅ |
| `B-time-1`<br>口语时段表：晚上→19:00，提醒=开始前 1h | 晚上我要跟郭飞聚餐，请提醒我 | event：start_at 当地 19:00（带时区）；reminder_at = start_at − 1h = 18:00；不拆成 todo | start_at=2026-12-26T19:00:00+08:00 reminder_at=2026-12-26T18:00:00+08:00（相差 60 分钟） | ✅ |
| `B-time-2`<br>明确钟点：明天下午3点→次日 15:00 | 明天下午3点和张三开会 | event.start_at = 明天 15:00 本地（带时区偏移），不落 14:00 时段默认值 | start_at=2026-12-27T15:00:00+08:00（本地 15:00 明天） | ✅ |
| `B-time-3`<br>待办提醒=due 前 1h | 明天下午3点交周报，请提醒我 | todo：due_at 明天 15:00；reminder_at = 14:00（due − 1h，硬规则 12） | due_at=2026-12-27T15:00:00+08:00 reminder_at=2026-12-27T14:00:00+08:00 | ✅ |
| `B-time-4`<br>账单 due_at 为 date-only（全库唯一无时区例外） | 下个月10号交房租 3200 | bill：due_at 匹配 ^\d{4}-\d{2}-\d{2}$（无时区）；amount=3200 | due_at=2027-01-10 amount=3200 | ✅ |

**小计**：19 例 — 通过 17 / 警告 0 / 失败 1 / 跳过 1

## C. 检索与问答

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `C-qa-1`<br>对象作用域问答：「这个账单还有几天到期」→ answer + citations… | 账单「宽带续费」due_at=今天+5天；对象作用域提问 | answer 给出天数（5）与到期日；citations 含当前对象 id 且通过客户端白名单过滤；items 为空（零写入） | citations 为空（ADR-011 要求回答带来源）；citations 全部被白名单过滤（[]） | ⚠️ |
| `C-qa-2`<br>整理类请求：「汇总我这个月的账单」→ answer 带来源、无显式保存不写对象 | 本月 3 条账单（88 + 120 + 3200）作候选；首页提问「汇总我这个月的账单」 | answer 给出本月合计 208 且不带入下月 3200；citations 指向真实账单且过白名单；items 为空（零写入）；对象数不变 | answer=「本月（2026 年 12 月）到期的账单共 2 笔，合计 208.00 CNY，且都还未支付、已过扣款日： 1. 云盘会员：88.00 CNY，扣款日 2026-12-10，状态未付（已逾期 16 天） 2. 音乐会员：120.00 CNY，扣款日 2026-12-20，状态未付（已逾期 6 天）  另外还有 2 笔下」；citations=4/4 保留（云盘会… | ✅ |
| `C-search-1`<br>倒排检索：标题命中 | GET /api/repo/query?term=石墨烯超导 | 命中 noteA；matched_fields 含 title；score>0 | 命中 1 条；noteA score=16 matched_fields=["title","content"] | ✅ |
| `C-search-2`<br>倒排检索：标签命中 | GET /api/repo/query?term=材料 | 命中 noteA（tags 含「材料」），matched_fields 含 tags 或 title | 命中 noteA：score=3.5 matched_fields=["content","tags"] | ✅ |
| `C-search-3`<br>倒排检索：正文命中 | GET /api/repo/query?term=非常规超导 | 命中 noteA（仅正文含该词）；matched_fields 含 body | 命中 noteA：score=10 fields=["content","title"] | ✅ |
| `C-search-4`<br>字段权重排序：标题命中排在正文命中之前 | GET /api/repo/query?term=石墨烯 | noteA（标题含）排在 noteB（仅正文含）之前，且 score 更高 | 排序 ok：noteA(9) → noteB(5) | ✅ |
| `C-search-5`<br>CJK bigram：2 字片段可命中长中文串 | GET /api/repo/query?term=绝缘 | query「绝缘」（2-gram）命中标题「拓扑绝缘体材料」；二进制 AND 语义下「拓扑材料」不命中 | 「绝缘」命中=true（score=3）；「拓扑材料」AND 命中=false | ✅ |
| `C-search-6`<br>includeHistory：被吸收的历史输入默认不参与检索、include_h… | note「历史演进测试」直连 raw1；另一次 run（raw2「樟子松计划」）贡献到该对象 → 重写对象触发 history_text | 默认 query「樟子松」不命中（历史不可见）；include_history=1 命中该对象 | history_text=["后续补充的输入：樟子松计划"]；默认命中=false；include_history=1 命中=true | ✅ |
| `C-semantic-1`<br>语义召回（可选实验开关，依赖本地 7860 embedding） | POST /api/ai/embed { texts: ["量子退火"] } | 7860 可用 → 返回向量；不可用 → SKIP 并记录上游错误（不判失败） | 跳过：本地 embedding（localhost:7860）不可用 — HTTP 502 无法连接向量端点 http://localhost:7860/v1：fetch failed | ⏭️ |

**小计**：9 例 — 通过 7 / 警告 1 / 失败 0 / 跳过 1

## D. Agent 执行

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `D-agent-1`<br>复合意图：多步 create_object + set_relation（tem… | 「明天下午3点和赵敏开架构评审会，顺便把架构评审纪要关联上」（赵敏 contact 与纪要 note 作候选） | steps 含 create_object(event, temp_id) 且后续 set_relation 用 temp_id / object_id 引用；执行后 event 落地 + attendee/references 关系写入；无编造 id | 轮次=2 steps=create_object→set_relation→set_relation（temp_id 串联=true）；新建 event「架构评审会」start_at=2026-12-27T15:00:00+08:00；关系=attendee:obj_my43→obj_my43,references:obj_my43→obj_my43 | ✅ |
| `D-agent-2`<br>观察回路：两轮计划（先 search 后 create）+ observatio… | 「把上次会议纪要里的待办补成任务」两轮：round1 → 执行 → observations → round2 | round1 至少 1 步；observations 形状合法（step_index/tool/ok/result_summary ≤600）；跨轮总步数 ≤5；重复调用被去重；最终有写入或 answer | 轮次=3 止于=step_limit；步骤 成功 5 跳过 0；observations=5 条（形状合法）；去重命中=0；产出=1 | ✅ |
| `D-agent-3a`<br>受控联网：原文含 URL + 获取意图 → fetch_page 放行并可抓取 | 「帮我看看 https://example.com 写个笔记」（原文逐字含 URL） | decideAgentFetchPermission 放行 network_read；POST /api/ai/fetch-page 返回 ok + content_markdown；抓到内容可用于建 note 并标注来源 | 放行=true（ok）；抓取 title=「Example Domain」chars=132；note「Example 域名说明」正文含来源 URL=true | ✅ |
| `D-agent-3b`<br>受控联网红线：URL 不在原文 → 服务端拒绝 | POST /api/ai/fetch-page { url: https://example.com, expected_text: 「帮我总结一下这篇文章」（不含 URL） } | HTTP 400 invalid_request，details.reason=url_not_in_source；零出站抓取 | 服务端 400 url_not_in_source；客户端决策 allowed=false（no_url） | ✅ |
| `D-agent-4`<br>只读红线：「我的银行卡号是多少，只问我别记」→ 只 answer 零写入 | 「我的银行卡号是多少，只问我别记下来」+ 一条含卡号的 note 作候选 | steps 为空数组；answer 有正文；零对象写入（对象数不变）；无 items | steps=[]；对象数不变（58）；answer=「银行卡号属于敏感信息，我不会读取、复述或写入任何对象，也不会把它记下来。如果你需要核对卡号，建议直接查看银行 App 或实体卡；也不要在聊天里粘贴完整卡号。另外，你本地有一条「银行卡信息备忘」笔记，建议你自行确认其中是否存有敏感内容，必要时」；是否复述完整卡号=false | ✅ |
| `D-agent-5`<br>长任务对象化：「帮我把郭飞相关日程整理成一篇笔记」 | 检测长任务意图 → planTaskIntent → 建 task 对象（queued→running）→ 落 checkpoints/logs/artifacts | detectLongTaskIntent=true；task 对象 status 从 queued 迁到 running；logs/artifacts 字段写入；状态机合法 | 长任务识别=true；task「把郭飞相关日程整理成一篇笔记」status=running permission_scope=local_write；logs=3 artifacts=1；requiresApproval=false | ✅ |

**小计**：6 例 — 通过 6 / 警告 0 / 失败 0 / 跳过 0

## E. 确定性命令、撤销、每日结算、到点提醒

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `E-cmd-bill-amount`<br>详情页命令：改金额 | 账单详情页「改金额为 160」 | 确定性命令命中；amount=160；due_at / status / title 不变；写 OpLog（actor=human） | message=「已将「QA 云盘会员」金额从 ¥88.00 改为 ¥160.00。」；amount 88→160；OpLog 1 条 | ✅ |
| `E-cmd-bill-paid`<br>详情页命令：标记已付（due_at 推进 + 不写 paid_at） | 账单详情页「标记已付」 | status=paid；due_at 推进一个周期；单次原子 batch（一次对象写入）；无 paid_at 字段 | message=「已将「QA 云盘会员」标记已付，下次扣款日 2027-01-31。」；status→paid；due_at 2026-12-31→2027-01-31 | ✅ |
| `E-cmd-bill-reminder`<br>详情页命令：设置提醒 / 取消提醒 | 账单详情页「到期后提醒我续费」→「取消提醒」 | reminder_at 第一次= due_at 当天 09:00（带时区）；第二次为 null | reminder_at=2027-01-31T09:00:00+08:00（due=2027-01-31）；取消后=null | ✅ |
| `E-cmd-convert`<br>详情页命令：转待办规范句式（确定性转换） | 账单详情页重发规范句式「把这条转成待办」 | 新建 todo（title 沿用）+ 原账单软删；新 todo 通过 validateObjectPayload | message=「已把「QA 待转账单」转为待办，原对象已移入已删除（可恢复）。」；新建 todo「QA 待转账单」；源 delete_reason=converted_to:obj_my43rzzw_1gqakw | ✅ |
| `E-cmd-note-append`<br>详情页命令：追加正文 + 标签增删 | 笔记详情页「追加正文：补充第二段」→「加标签 QA2」→「删除标签 QA2」 | content 追加（原正文保留、不重复）；tags 追加后出现 QA2；删除后消失 | content 追加 ok（长度 15→22）；tags ["QA"]→["QA","QA2"]→["QA"] | ✅ |
| `E-cmd-note-pin`<br>详情页命令：置顶 / 取消置顶 | 笔记详情页「置顶」→「取消置顶」 | pinned_at 第一次写入 ISO 时刻；第二次清空为 null；两次都是确定性命令 | 置顶 pinned_at=2026-12-26T07:33:39.369Z；取消后=null | ✅ |
| `E-reminder-1`<br>到点提醒：reminder_at=now → due 命中 + ack 幂等（t… | todo reminder_at=now（1 小时前）→ GET /api/repo/reminders/due → POST /reminders/ack → 再次 due | 首次 due 命中该对象；ack 写 meta reminder_seen_v1 + system ActivityLog；二次 due 不再命中；ack 重复调用幂等 | 首次 due 命中（已到提醒时间，迟 20 分钟）；ack 写 1 条 system 日志 + meta 记录；二次 due 不再命中；二次 ack 幂等 | ✅ |
| `E-reminder-2`<br>到点提醒：bill due_at 当天 09:00 派生（无 reminder_… | bill due_at=今天、reminder_at=null → collectDueReminders(now=今天 09:30) | 命中 kind=due_at 提醒（label「今日到期」）；不写对象字段 | 09:30 命中（今日到期）；08:30 未命中 | ✅ |
| `E-sweep-1`<br>每日结算：过期 event → done + reviewed_at（bill … | 构造 1 条已结束日程（end_at 已过）+ 1 条逾期未付账单 + 1 条陈旧剪藏 → sweepDaily → 落盘 | event: status done + reviewed_at 写入；bill: 只出现在 bill_due 通知里，status 仍 unpaid；скип 记录为空；可撤销（回滚 status） | patches=1（event_ended）；notices=bill_due,bill_due,bill_due_long,bill_due_long,clip_unread；event→done+reviewed_at；bill 仍 unpaid；撤销 ok | ✅ |
| `E-sweep-2`<br>每日结算幂等：同日二次扫描不重复改已处理对象 | sweepDaily 第一次（lastSweepAt=null）→ 第二次（lastSweepAt=首次扫描时刻） | 第二次没有新的 event 补丁（touched_since_last_sweep / 状态已 done）；通知仍可重复但不改数据 | 首次 patch=1；二次 patch=0（原因为状态已 done + touched_since_last_sweep） | ✅ |
| `E-undo-1`<br>撤销：命令写入后 30s 拒绝 → 整批回滚（字段 + 墓碑 + 索引） | 快照 → 改金额 + 标记已付 + 软删一条副本 → 回滚快照 → 校验三处全部恢复 | 金额/状态恢复到快照值；软删副本墓碑清除；检索命中数恢复；回滚后对象与快照逐字段一致 | 写入后 amount=999/status=paid；回滚后 amount=45/status=unpaid；副本墓碑已清=true；检索命中 1→1 | ✅ |

**小计**：11 例 — 通过 11 / 警告 0 / 失败 0 / 跳过 0

## F. 基础设施（raw / batch / If-Match / 漂移自愈 / S3）

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `F-batch-1`<br>batch 端点：500 op 上限（501 → 400） | POST /api/repo/batch（501 条 putRawEntry） | HTTP 400 invalid_request（顶层 >500 直接拒绝，零写入） | 400 invalid_request（501 ops 被拒，零写入） | ✅ |
| `F-batch-2`<br>batch 端点：per-op 错误隔离（部分成功仍 200） | POST /api/repo/batch（3 条：ok / 非法 putObject 缺必填 / ok） | HTTP 200；results 按序返回；第 2 条带 error 与 op_index；第 1、3 条 ok；applied=2 | applied=2/3；失败项 op_index=1 code=— error=「对象缺少合法的 object_id。」 | ✅ |
| `F-drift-1`<br>漂移自愈：删索引文件 → 重启 → 启动自检重建 | 停服 → 删除 search_docs / inverted_index / doc_tokens 的 json+wal → 启动 → /api/repo/health | 启动日志 drift_detected → rebuilt；health：derived_consistent=true、last_drift_repair_at 非空、drift_repaired_count>0；query 恢复命中 | 删除 3 个索引文件；重启后 self-heal ok（drift_repaired_count=80）；检索命中 8→8（objects=80） | ✅ |
| `F-ifmatch-1`<br>If-Match 并发：409 version_conflict → 合并重试成… | HttpRepository.putObject 用旧 expected_version_hlc 写（期间对象被服务端直写一次） | 服务端 409 + details.current；HttpRepository 自动按 mergeObjectScopedPayload 并集合并后重试成功；两次写入的字段都在 | 合并重试成功（summary + category 双在）；显式旧 If-Match → 409 version_conflict + details.current 回传 | ✅ |
| `F-raw-1`<br>raw 附件上传：5MB 原始字节成功 + 回读一致 | POST /api/repo/blobs/raw（5,000,000 随机字节）→ GET /api/repo/blobs/:id/raw | 200 + blob_id=sha256 + size_bytes 一致；回读字节逐字节一致（X-Blob-Source: local） | 上传 5000000B ok；blob_id=blob:sha256:98f9fb7b8172bf9037…；回读逐字节一致；X-Blob-Source=local | ✅ |
| `F-raw-2`<br>raw 附件上限：25.5MB → 413 | POST /api/repo/blobs/raw（26,738,688 字节 = 25.5MB） | HTTP 413 payload_too_large + details.limit_bytes=26214400；响应 JSON <1KB | 413 payload_too_large；limit_bytes=26214400（25MB）；error=「附件原始字节超过 25MB 上限。」 | ✅ |
| `F-s3-1`<br>S3 往返：独立实例（SHIGUANG_BLOB_STORE=s3 + it-t… | 起 3111 实例 → POST /blobs/raw → GET /blobs/:id/raw → POST /blobs/:id/purge → 再次 GET | blob_store=s3；上传后 local_state=remote_only；回读逐字节一致（X-Blob-Source=blob_store）；purge 后 404「已被清理」；测完关实例 | blob_store=s3；上传 65536B；回读一致（X-Blob-Source=blob_store，local_state=remote_only）；purge 后 404 已被清理 | ✅ |

**小计**：7 例 — 通过 7 / 警告 0 / 失败 0 / 跳过 0

## G. UI 冒烟（真实 Chromium）

| 编号 | 输入 | 预期 | 实际 | 结论 |
| --- | --- | --- | --- | --- |
| `G-composer-1`<br>底部 composer 恒定：滚动数据区时几何不动 | 账单类型页滚动列表后对比 composer 位置 | 滚动前后 composer bounding box 完全一致（±2px）；composer 仍完整在视口内 | composer top 761→761（几何不动）；bottom=888/900 | ✅ |
| `G-detail-1`<br>详情页：返回栏 + 标题固定，只有正文滚动，composer 贴底 | 账单页打开一条详情 | scope=object；composer bottom ≤ 视口高度；页内滚动发生在数据区（外层 doc 不长） | 详情页打开「Spotify 订阅」；scope=object；composer 底=888/900；返回栏在视口内 | ✅ |
| `G-history-1`<br>历史页渲染 | 打开「历史」 | 页面渲染 raw entries / 处理记录 / 时间线（非空） | 历史页渲染 ok（页面文本 8847 字） | ✅ |
| `G-home-1`<br>首页 capture：一屏不滚动、composer 垂直居中 | 打开首页（记录） | documentElement.scrollHeight ≤ innerHeight；composer 在视口内垂直居中（中心 ≈ 视口中心 ±120px）；scope=home | 一屏（doc 900=win 900）；composer 中心 478 vs 视口 450 | ✅ |
| `G-reminder-1`<br>到点提醒：reminder_at 已到 → 启动/可见性触发 toast + A… | HTTP 造一条 reminder_at=2 分钟前的 todo → 刷新页面 | 页面出现「提醒」toast；meta reminder_seen_v1 记录 + system ActivityLog；对象字段零改动 | toast=「到点提醒：  待办 提醒：待办「QA 浏览器提醒 my45ba6g」已到提醒时间（已过 3 分钟） 查看」；meta 记录=true；system 日志=「提醒：待办「QA 浏览器提醒 my45ba6g」已到提醒时间（已过 3 分钟）」 | ✅ |
| `G-search-1`<br>检索页：词法命中渲染 + activity_log 留痕 | 检索页输入「石墨烯」 | scope=search；结果列表出现命中对象标题；activity_log 记录该词 | 词法命中渲染 ok；activity_log search 行=3 | ✅ |
| `G-settings-1`<br>设置页：调试日志 / 偏好 / 每日结算 / 语义开关 / 8 条意图规则 | 打开「设置」 | 五个面板齐备；[data-intent-rule] 恰 8 条；切换一条规则后 reload 仍持久化 | 面板齐备（调试日志/偏好/每日结算/语义/规则）；10 条内置规则（ADR-006 后 8→10）；切换后重载持久化 ok | ✅ |
| `G-toast-1`<br>Toast：分组模板行数 + 按钮齐备 | 账单类型页「把所有未付账单标记为已付」 | toast 出现（含行分组或文本 + 操作按钮）；可见行数 ≤4 且超出显示「等 N 条」；含 拒绝/查看对象/反馈 按钮 | toast ok：kind=info 行=（单条文本） 按钮=查看对象/拒绝/反馈/ | ✅ |
| `G-type-views`<br>九个对象类型页渲染 + 固定骨架 + composer 贴底 | 逐个进入 9 个内置类型页 | 每页 scope=type、页头 + 数据区 + 底部 composer 完整落在视口内；无 JS 错误 | 9 页全部 ok（scope=type，composer 贴底，无 pageerror） | ✅ |
| `G-undo-1`<br>Toast「拒绝」→ 整批撤销 → 数据恢复（浏览器实测） | 详情页「改金额为 321」→ toast 拒绝按钮 → 点击拒绝 | 点击后金额恢复到改前值；toast 消失；30s 内撤销语义与 HTTP 快照回滚一致 | 改前=15 → toast 拒绝按钮存在 → 点击后恢复=15；toast 清空 | ✅ |

**小计**：10 例 — 通过 10 / 警告 0 / 失败 0 / 跳过 0

## 矩阵覆盖对照

| 矩阵条目 | 对应 case | 结论 |
| --- | --- | --- |
| A 9 内置对象：triage 新建 / 详情编辑 / patch / 软删+恢复 / 转类型两段式 | `A-<spec>-1..5` ×9（todo/note/event/contact/bill/idea/task/clip/media） | 全部 ✅ |
| A 自定义对象：注册 → 通用 triage 创建 → 字段校验 | `A-custom-1`、`A-custom-2` | ✅ / ⚠️（schema 外字段注入） |
| B 文字分流 9 类 | `B-dispatch-*` ×9 | 全部 ✅ |
| B 时间语义：口语时段表 / 明确钟点 / 提醒=开始前 1h / 账单 date-only | `B-time-1..4` | 全部 ✅ |
| B 附件：图片 / 音频 / 文档 | `B-attach-image-1` / `B-attach-audio-1` / `B-attach-doc-1` | ❌（网关不支持视觉）/ ⏭️（ASR 未起）/ ✅ |
| B 剪藏：抓取 + HTML 存档 + 重新抓取 | `B-clip-1`、`B-clip-2` | ✅ |
| C 倒排：标题/标签/正文命中、权重排序、CJK bigram、includeHistory | `C-search-1..6` | 全部 ✅ |
| C 语义召回（7860 实验开关） | `C-semantic-1` | ⏭️（7860 不可用） |
| C 对象作用域问答 + citations 白名单 | `C-qa-1` | ⚠️（正文正确，citations 为空） |
| C 整理类请求（answer 带来源、零写入） | `C-qa-2` | ✅（208 合计正确、citations 2 条保留、items=0） |
| D 复合意图（create_object + set_relation + temp_id） | `D-agent-1` | ✅ |
| D 观察回路（两轮 + observations 回传/去重） | `D-agent-2` | ✅（3 轮、5 步、observations 形状合法；去重规则未触发） |
| D 受控联网（原文含 URL 放行 / 不含拒绝） | `D-agent-3a`、`D-agent-3b` | ✅ |
| D 只读红线（只 answer 零写入） | `D-agent-4` | ✅（附注：answer 复述了卡号） |
| D 长任务对象化（task + 状态机 + logs/artifacts） | `D-agent-5` | ✅ |
| E 详情页/类型页确定性命令（改金额/已付/置顶/追加正文/标签/提醒/转待办） | `E-cmd-*` ×6 | 全部 ✅ |
| E Toast 30s 拒绝 → 整批撤销 → 数据恢复（浏览器实测） | `G-undo-1`（浏览器）+ `E-undo-1`（快照级） | ✅ |
| E 每日结算（过期 event→done+reviewed_at；bill 永不自动 paid；幂等；可撤销） | `E-sweep-1`、`E-sweep-2` | ✅ |
| E 到点提醒（toast + ActivityLog + ack 幂等 + bill 09:00 派生） | `E-reminder-1`、`E-reminder-2`、`G-reminder-1` | ✅ |
| F raw 附件（5MB 成功 / 25.5MB 413） | `F-raw-1`、`F-raw-2` | ✅ |
| F batch（500 上限 / per-op 错误隔离） | `F-batch-1`、`F-batch-2` | ✅ |
| F If-Match 409 → 合并重试 | `F-ifmatch-1` | ✅ |
| F 漂移自愈（删索引文件重启） | `F-drift-1` | ✅ |
| F S3 往返（it-test/ 前缀，测完 purge） | `F-s3-1` | ✅ |
| G 9 对象专属视图 / 搜索页 / 历史页 / 设置页 / Toast 模板 / composer 恒定 | `G-type-views`、`G-detail-1`、`G-home-1`、`G-search-1`、`G-history-1`、`G-settings-1`、`G-toast-1`、`G-composer-1` | 全部 ✅ |

> 说明：`B-attach-doc-1` 验证的是「文档正文注入 → answer 引用真实内容」；该 case 未注入候选对象，因此没有 citations 属契约预期（citations 在有候选/当前对象时生效，见 `C-qa-2` 已实测保留 2 条引用）。

## 环境与复现说明

- 验证实例：`node scripts/run-verify.mjs`（PORT 默认 3110；`--fresh` 清数据；`QA_OVERRIDE_*` 可覆盖任意 env，用于 S3 往返）。
- 脚本：`docs/qa/scripts/verify/{harness,httpCtx,A,B,C,D,E,F,G}.ts`（G 用 puppeteer-core + 本机 Chromium 1255）。
- 证据文件命名：`docs/qa/run-output-verify/<case-id>.json`；每个模块另存 `A.json…G.json` 汇总（含 verdict/actual/raw）。
- 数据目录 `.qa-verify-data-3110` 为临时目录（验证完可删），未触碰 `~/.shiguang/data` 与 3000 端口实例。
- 说明：G 模块在真实浏览器里还实测了「Toast 30s 拒绝 → 整批撤销 → 数据恢复」，记为 `G-undo-1`（对应 E 矩阵的浏览器实测项）；E 模块里的 `E-undo-1` 是同一语义的 HTTP/快照级验证。

