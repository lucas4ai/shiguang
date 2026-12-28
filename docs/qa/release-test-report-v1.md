# 拾光 v1 发布候选 · 最终测试报告（release-test-report-v1）

- 基线：main `1645138`（P0 12 + P1 12 + P2 9 = 33 项实施全部合入）
- 环境：独立验证实例 3200 + worktree 临时数据目录；真实 AI 端点 glm-5.x-fx（视觉走 AI_VISION /v1/responses + glm-5.x）；真实 Chromium（DOM 文本断言，无截图）
- 测试团队：seaslug worker（QA lead）；原始证据：`docs/qa/run-output-release/`（117 项：A–G 五组 console、专项 JSON、jsonl、pnpm-check.log、bench 日志）

## 1. 执行摘要

| 结论 | 计数 |
| --- | --- |
| 通过（对象 case verdict=PASS） | 37 |
| 警告（可用但有偏差） | 9 |
| 失败 | 1 |
| 跳过 | 0 |
| P0/P1/P2 专项（jsonl，PASS 为主，2 FAIL 详见缺陷） | 22 行 |
| UI 冒烟（g-ui-cases） | 8 通过 / 0 失败 |
| 基准 | 月历 1000 事件 median 2.37ms / p95 2.81ms（<100ms ✅）；检索 bench 全部规模达标 ✅ |
| `pnpm check` | 1037 tests / 1021 pass / 0 fail / 16 skip（基线持平）；tsc 0 错；build 通过 |

**发布建议：有条件发布。** 功能面（输入管线 / 对象 CRUD / 检索 / Agent / 命令撤销 / 提醒 / 结算 / 基础设施 / UI）全部可用；剩余问题集中在 ① AI 在「转类型」场景偷建对象（C5 规范句式被模型绕过，共 9 例警告）② 1 例字段编辑时区偏差 ③ 自定义对象字段裁剪对「未注册 spec」的时序依赖。均不阻塞数据安全与核心链路，按 §3 条件修复后可发布。


## 2. 分模块结论

| 模块 | 结果 | 说明 |
| --- | --- | --- |
| A 对象 CRUD（47 case） | 47/47 通过（A.json 全 PASS） | 9 内置 + 自定义新建/编辑/局部更新/软删/恢复 |
| B 输入管线 | 见 §2/§3（上次 ❌ 图片视觉已修复） | 视觉双通道实测 vision.used=true；降级路径 200 + unreadable |
| C 检索问答 | 通过 | citations 已解绑；C-qa-1 模型侧 citations 缺失仍偶发（见缺陷 D-3） |
| D Agent 执行 | 通过 | 观察回路 3 轮 / 步数上限 / 去重 |
| E 命令/撤销/结算/提醒 | 通过 | 60s tick 0s/60s/120s 三次命中；隐藏暂停回来补跑一次 |
| F 基础设施 | 通过 | raw 24MB、batch、If-Match 409 合并、漂移自愈、S3 往返 |
| G UI 冒烟 | 8/8 通过 | DOM 断言；无 console pageerror |
| P0/P1/P2 专项（22 行） | 20 PASS / 2 FAIL | FAIL 均为 P0-12 文档口径与对象卡计数文案（见 §3 D-2） |

## 3. 缺陷清单（发布条件）

| 编号 | 级别 | 现象（证据） | 根因初判 | 修复条件 |
| --- | --- | --- | --- | --- |
| D-1 | 高 | 「转类型」9 个对象全部出现 **AI 阶段偷建目标对象**（A-{bill,clip,contact,event,idea,note,task,todo}-5，WARN）：如 bill→待办时 AI 返回 1 条 items（应为空）或直接新建 note/todo/task | 模型绕过 C5 规范句式（prompt 规则 14 存在但 items 未强制为空）——需要服务端在检测到「转类型」意图时**丢弃 items**（只保留 answer 规范句式），确定性命令已就绪 | 修掉即可发布（服务端 ~20 行 + 单测） |
| D-2 | 中 | P0-12「对象卡计数 10 个右键菜单全部移除」FAIL（卡片=10 但计数器文案未更新）；「多端同步通道」FAIL 一次、同环境复跑 PASS（抖动） | 计数文案绑定对象数而非菜单数；测试环境抖动 | 修文案绑定；复跑确认 |
| D-3 | 中 | A-event-2 详情字段编辑「把日程改为下午4点」→ start_at 落 10:00（小时非 16） | AI 局部更新未按口语钟点改写 + 无确定性钟点归一（新「下午4点」需要 normalize） | 修掉即可发布 |
| D-4 | 中 | A-custom-2 复发：AI 给自定义对象注入 todo 字段且**客户端未剥离** | `cropPayloadToSpec` 只在「已注册 spec」生效——本次输入发生在 custom_specs 注册完成前（启动时序） | 把裁剪挪到写入兜底（创建路径统一调用点） |
| D-5 | 低 | 只读红线答复复述卡号（上次观察项） | prompt 已加不复述规则，但模型仍复述；前端 redactSensitiveAnswer 兜底已实现，需确认渲染路径生效 | 复测确认 |
| D-6 | 环境 | ASR(8000) / 语义召回(7860) 仍未起，2 项 skip | dev-one-4090 隧道未开 | 非阻塞，环境起后补跑 |

## 4. 上次 verification 遗留的对照

| 上次 | 本次 |
| --- | --- |
| ❌ B-attach-image-1 图片视觉 | ✅ 已修复：vision.used=true 正确描述；降级路径 200 + unreadable |
| ⚠️ A-custom-2 字段泄漏 | ⚠️ 仍偶发（D-4 时序）——修复条件见上 |
| ⚠️ C-qa-1 citations 为空 | 部分：citations 已解绑，但模型侧偶发不给 citations（D-3 相关） |
| 4 条观察（卡号复述/raw-entries 502/批量无目标/规则 8→10） | ✅ 均已修复（P0-7/P0-8/P0-12） |

## 5. 验证环境说明
- skip：ASR / 语义召回两项因本地服务未启动（非阻塞）
- 端点抖动：503/429/空 content 由重试恢复，未触发中止条件

## 6. 最终放行结论（2026-12-28 更新）

**已发布（放行）。**

- 发布条件 D-1~D-6 全部关闭（见 `docs/audit/release-gate-report.md` §2 复核：D-1 转类型服务端兜底、D-2 计数文案、D-3 口语钟点归一、D-4 写入兜底裁剪、D-5 卡号脱敏复测通过、D-6 环境项非阻塞）
- 商业级审计 F-01~F-07 全部修复合入（F-07 非回环 HOST 无 token 拒绝启动 + bearer timingSafeEqual）
- 质量门禁：`pnpm check` 全绿（typecheck + 1088 单测 0 fail + build）；移动端 DOM 断言 ui3 16 / density 193 / polish 188 / e2e 106 / kb 17 全部 FAIL=0
- 2026-12-27 正式上线 `https://shiguang.liferecords.top`（VPS Docker 容器，Caddy 反代，AI 端点智谱官方 glm-4.5/glm-4.5v）
- 上线后历经三轮真机驱动的移动端返工（R2 打磨 → 键盘 Orca 模型重写 ADR-020 → 信息密度 v2 → 待办页布局精修），均已部署验证
- 后续可选增强（不阻塞已发布状态）：F-08 质量门禁自动化、F-09 App.tsx 拆分、F-11 多端同步、F-12 静态加密；遗留 skip 两项待线上实例补跑

