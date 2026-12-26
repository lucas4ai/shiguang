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

## 2. 分歧与待裁决（需要 owner 拍板）

| # | 分歧 | 甲方观点 | 乙方观点 | 建议 |
|---|---|---|---|---|
| D1 | **首页输入框是否保留「垂直居中」** | selkie：首页三秒面板占位后 composer 应下移（需豁免现有「首页居中」契约半句） | 现有契约：首页 composer 居中 | 建议：保留居中作为「空态/首次」形态，有内容（今日待办/刚刚/提醒）时 composer 落底恒底；既守住「composer 恒底」精神又让首屏有信息 |
| D2 | **删不删 Toast 上的「反馈」按钮** | damselfish：删（少一个要用户填表的环节）；偏好学习数据源改用 UndoBatch「拒绝/撤销」行为信号 | 现有设计：AI 调试日志 👍/👎/🤔 + 说明是偏好提炼的唯一证据源（ADR-014） | 建议：保留但弱化（不删按钮，改成「分歧/记错」式一键👍👎，说明框收起）；同时新增自动信号（拒绝、撤销、编辑修正）进日志 → 二者都作为 distill 证据 |
| D3 | **合并确认弹窗（CaptureRoutePrompt）改自动决策** | damselfish：删弹窗默认走 append/modify | 数据安全：误合并会把两条数据并成一条（30s 可撤销但结构化损失） | 建议：保留弹窗但**降级为「默认已自动处理 + 结果条里可改判」**（不阻塞输入），或只在高置信度时自动、低置信度才问 |
| D4 | **删 6 个设置面板 / 对象多视图旋钮** | damselfish 建议删 | 部分是刚做完的功能（每日结算/偏好学习/调试日志），不可误删 | 建议：只删「预留未实现」与「零使用」的；已实现功能保留并收敛到 3 组分组，不降级功能 |
| D5 | **9 对象视图收敛为 1 骨架 + 专属槽** | damselfish 建议收敛 | 既有 9 个专属视图刚按 object-ui-contract 建好，且各视图有专属交互（Event 月历、Bill 统计、Media 网格等） | 建议：不动视图实现，先抽公共骨架（标题/元数据/关系/操作条）统一样式 token —— 视觉统一不牺牲专属交互 |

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
