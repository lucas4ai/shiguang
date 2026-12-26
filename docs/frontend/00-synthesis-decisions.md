# 前端四方案交叉对照与裁决表（2026-12-26）

来源（均已合入 main）：
- `docs/frontend/visual-identity.md` — boxfish / frontend-design（「光格」视觉与交互身份）
- `docs/frontend/experience-architecture.md` — selkie / design-taste-frontend（体验架构）
- `docs/frontend/less-but-better.md` — damselfish / ponytail(ultra)（以删换体验）
- `docs/frontend/interface-guidelines-audit.md` — spookfish / web-design-guidelines（68 findings 规范审计）

## 1. 四方案共识（可直接进入实施）

| 共识 | 支持方 | 说明 |
|---|---|---|
| **首页要成为产品首页，不是空白输入框** | selkie + boxfish + damselfish | 「今天要处理的 / 刚刚替你处理好的 / 随时能问」三区面板，一屏不滚动；数据全部来自已有 due-reminders / daily-sweep / activity-log / 对象列表，后端零改动 |
| **「依据」区块升格为一级回答卡** | selkie + boxfish + spookfish | 问答 citations 从对象作用域专属 → home/整理类回答也展示，带可点回对象、显示依据字段；spookfish 给了可访问性规范（真实按钮/链接、aria-live 播报） |
| **结果不能 30s 就消失** | selkie + damselfish | Toast 分组模板保留但加常驻「今日推进 / 最近结果」可回看入口，30s 撤销窗口不变 |
| **删掉 IdleDiorama 装饰动画** | damselfish 主推 + boxfish 视觉简化一致 | −497 行，零用户价值 |
| **视觉降噪：去统一圆角/软阴影/渐变，收敛 token** | boxfish（主） + spookfish（对比度/暗色 color-scheme） | 光格 token：冷矿青灰 #EDF0EC + 靛墨 #1B2430 + 拾光金 #C07A24，暗色夜光靛；移除 Google Fonts 外链（本地优先加分） |
| **设置页 12 面板收敛** | damselfish + selkie | 预留功能面板（未落地能力的设置项）是噪音 |
| **可访问性 3 个阻塞项必须修** | spookfish | composer 重复 id、aria-hidden 镜像层内含可聚焦移除按钮、SearchView 结果内 role=link span 键盘不可达 |

## 2. 分歧裁决（owner 2026-12-26：按建议执行）

| # | 分歧 | 甲方观点 | 乙方观点 | **裁决（按建议执行）** |
|---|---|---|---|---|
| D1 | **首页输入框是否保留「垂直居中」** | selkie：首页三秒面板占位后 composer 应下移（需豁免现有「首页居中」契约半句） | 现有契约：首页 composer 居中 | **裁决：空态/首次居中，有内容时落底恒底。** |
| D2 | **删不删 Toast 上的「反馈」按钮** | damselfish：删（少一个要用户填表的环节）；偏好学习数据源改用 UndoBatch「拒绝/撤销」行为信号 | 现有设计：AI 调试日志 👍/👎/🤔 + 说明是偏好提炼的唯一证据源（ADR-014） | **裁决：不删但弱化为一键 👍/👎（说明框收起），并把「拒绝/撤销/编辑修正」自动信号并入 distill 证据。** |
| D3 | **合并确认弹窗（CaptureRoutePrompt）改自动决策** | damselfish：删弹窗默认走 append/modify | 数据安全：误合并会把两条数据并成一条（30s 可撤销但结构化损失） | **裁决：默认自动处理不阻塞输入，结果条里可改判；高置信度自动、低置信度才问。** |
| D4 | **删 6 个设置面板 / 对象多视图旋钮** | damselfish 建议删 | 部分是刚做完的功能（每日结算/偏好学习/调试日志），不可误删 | **裁决：只删「预留未实现/零使用」项；已实现功能保留并收敛 3 组。** |
| D5 | **9 对象视图收敛为 1 骨架 + 专属槽** | damselfish 建议收敛 | 既有 9 个专属视图刚按 object-ui-contract 建好，且各视图有专属交互（Event 月历、Bill 统计、Media 网格等） | **裁决：抽公共骨架（标题/元数据/关系/操作条）统一 token，保留各视图专属交互；同时为每个对象确定支持的视图集与统一上手难度（落地件：[`object-view-matrix.md`](object-view-matrix.md)）。** |

## 3. 建议的实施顺序（不改后端、零新依赖）

**第一阶段（可访问性硬伤 + 纯删减，风险最低，半天～1 天）**
1. spookfish 阻塞 3 项 + 高 9 项（composer 唯一 id、aria-hidden 镜像层、SearchView 引用可聚焦、弹层焦点管理、失败不静默、toast 播报规范等）
2. 删 IdleDioramaOverlay（−497 行）
3. 设置页面板收敛分组（只删「预留」项）
4. boxfish 光格 token 落地到 src/design/*（含移除 Google Fonts 外链 + color-scheme dark）

**第二阶段（体验杠杆 Top5）**
5. 首页三秒面板（今天要处理的 / 刚刚替你处理好的 / 随时能问）
6. 「依据」升格为一级回答卡（解绑 targetObjectId 门控）
7. 结果条常驻化 + 「今日推进」安心条
8. 输入中间态收敛（pendingRoute 降打扰）

**第三阶段（倡导的合并/收敛，需 D1–D5 裁决）**
9. 9 对象公共骨架抽取（保留专属槽）
10. 偏好学习证据源扩到「拒绝/撤销/编辑修正」自动信号

## 4. 明确不做（owner 已否决 / 红线）
- 不做「任务执行可视化」实时围观/中断（可追溯即可）
- 不引入新 npm 依赖；不引入外部字体/遥测
- 不破坏三条界面契约：侧边栏零位移、composer 恒底、关键信息区固定仅数据区滚动

## 5. owner 追加原则（2026-12-26）

- **对齐主流产品 = 降低学习成本，不是照抄操作步骤。** 用户从哪里转来（Notion / Todoist / Google Calendar / Readwise…）都能凭肌肉记忆找到入口；但**产品目的始终是让用户操作更少**——能由 AI 协助自动完成的，不要用户手动做。对齐的是「名词与位置」，不是「步骤数量」。
- **操作越少越好（AI 代劳）**：凡是用户得点 2 次以上的常规动作，优先考虑「一次说清 / 自动完成 / 默认做对 + 可改判」；主流产品里的「新建弹窗 → 选类型 → 填字段 → 保存」这类多步流程，拾光用「底部一句输入 + AI 分流 + 30s 可拒绝」一步替代。
- **日历（D6）**：待办与事件（含持续时间）在日历上的呈现要统一升级；`object-view-matrix.md` 里「砍 Todo 日历」的建议作废，改为保留并升级为共享日历（月 + 周）。详见 `docs/frontend/calendar-design.md`。
