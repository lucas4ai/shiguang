# 对象 UI 整改 R1–R10 逐条验收对照（供 owner 验收）

> commit `39599f2`（已合入 main）· 实机验证实例：http://127.0.0.1:3210（数据快照副本）
> 截图目录：`docs/design/ui-r1-shots/`

| # | owner 原话要点 | 怎么改的 | 截图 |
| --- | --- | --- | --- |
| 1 | 首页输入框提示普通；待办精简版一行两个 | composer 占位文案换成拾光定位句式（「一句话，AI 替你记下、分流、归档…」等）并轮换；「今天要处理的」桌面双列网格（一行两条），手机单列 | `01-home.png` |
| 2 | 「全部」组件大、间隔大、取消竖线 | ScopeSelector / ScopeTargetSelector 触发按钮收紧（内边距 py-2→1、字号 12→11px、图标缩小、高度与工具条一致）；删除「全部 \|」竖分隔线 | `01-home.png`（composer 工具条） |
| 3 | 双对象名；深浅色挪侧栏；右侧纯内容 | 桌面 App 顶部条整体移除（原「图标+标题+主题」条）；主题切换固定在侧栏底部工具区；手机端保留顶栏作唯一标题来源 | `01-home.png`（无顶栏）+ `05-contact-table.png`（侧栏底部「深色模式」） |
| 4 | 待办字体/表格化/checkbox/看板 | 列表改多列表格（状态/优先级/标题/截止/子任务/标签 + 时间分组折叠）；checkbox 统一 16px（手机保留 44px 透明热区）；看板列宽 240→210px、卡片紧凑、空列占位收紧 | `02-todo-list.png` + `03-todo-board.png` + `11-todo-board-dark.png` |
| 5 | 日历应为全 app 视图 | 新增侧栏「视图 → 日历」GlobalCalendarView：日程按时长铺开（月整天条/周时间轴）、待办按截止落格、账单扣款徽标、提醒打点、专属图标；点日期看当天全部条目清单；对象内日历保留为带过滤复用 | `04-global-calendar.png` |
| 6 | 对象表格多列+字段区分；笔记详情间距 | 共享 ObjectTable 应用于 8 类对象；标签彩色 chip（6 色相稳定散列）、分类/周期/站点 soft 徽章、优先级色点、状态语义色点；笔记详情返回栏与正文间距收紧（py-4→3、space-y-6→4） | `05-contact-table.png` + `06-idea-table.png` + `07-clip-table.png` + `09-note-detail.png`（笔记详情）+ `10-bill-table.png` |
| 7 | 灵感去卡片流、列表表格化 | 删除卡片流视图；默认多列表格（成熟度/标题/摘要/触发场景/标签/更新时间），手机降级紧凑卡片 | `06-idea-table.png` |
| 8 | 任务/待办/事件是否重复 | `docs/design/task-todo-event-positioning.md` 定位分析（只出方案未动 schema），结论见下节 | —（文档） |
| 9 | 剪藏快照应为主内容 | ClipDetailView 重排：原文快照升为主内容区（标题/元信息下直接呈现，去掉 720px 内滚上限），高亮摘录移到快照之后，「重新抓取」入快照头 | `08-clip-detail.png` |
| 10 | 联系人列表改表格 | ContactView 列表视图改 8 列表格（姓名/分类/电话/邮箱/组织/所在地/生日·纪念日/标签），手机降级紧凑卡片 | `05-contact-table.png` |

## 第 8 条定位结论（供拍板）

1. **三者定位根本不同**：todo=我自己要做的事（`due_at` 软截止 + 子任务）；task=派给 AI 执行的活（`awaiting_approval` 授权门禁 + `artifacts`/`logs` 产物留痕 + 权限边界）；event=要到场赴约（`start_at/end_at` 硬区间 + 参与者关系）。
2. **重叠只在表面**：状态枚举、字段命名、视图骨架形似是 schema 统一重构的刻意结果；执行主体（人 / AI / 到场）与时间语义（软截止 / 无时间轴 / 硬占用）不同，合并任两个都要牺牲一条核心能力。
3. **建议：保持三分 + AI 分流提示词补一条边界规则**（「AI 要执行产出 → task；人到场 → event；其余自己做 → todo」，半天成本，待 owner 拍板措辞）。
4. **合并不推荐**：需新 URN 主版本 + 存量迁移 + 检索/提醒/relations 全链路改写，违反上线后只增不减；迁移成本高、收益仅概念洁癖。
5. **UI 层差异本轮已拉平**：三对象表格列按各自字段差异化（todo=优先级/截止/子任务；task=权限/产物/日志；event=时间/地点/参与者），感知重复大幅降低。

## 部署状态

- **本地可看实例**：`http://127.0.0.1:3210`（生产构建 `node server.js`，数据快照副本 `.deploy-data`，与 owner 3000 实例隔离）。
- **GHCR 镜像（路径 A）**：push main 已触发 deploy-image workflow，但被 **CI 既有失败**跳过——UTC 时区敏感测试 14 个，main 自 `b4c25e5`/`ec436ec`/`aa68c59` 起持续红，与本次改动无关。需 owner 决定：修 CI 时区测试或调整 CI 策略。
- **本地 Docker**：Docker Desktop daemon 未运行，无法本机构建；启动后 `docker build -t shiguang:ui-feedback-r1 .` 即可（镜像命名沿用既有习惯递增）。
- **VPS（路径 B）**：`scripts/deploy-vps.sh --repo https://github.com/lucas4ai/shiguang.git` 需 SSH + token/AI 密钥，owner 手动执行（文档 `docs/deployment/README.md` §3）。
