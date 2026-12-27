# 拾光信息密度对照表（D-6.4，2026-12-27）

> 原则：**关键信息一行显示**（放不下 truncate）；**两行封顶**（次要信息折叠 /
> tooltip / 隐藏）；字体层级：标题 15–18px、主 13–14px、说明 11–12px。
> 本表是每个对象视图的「关键一行 = 哪些字段 / 折叠隐藏 = 哪些」契约，改视图先对表。

## 字体层级（现行基准）

| 层级 | 规格 | 用途 |
| --- | --- | --- |
| 标题 | 15–18px（页头 19px 单独一档；详情 h1 18px / sm 20px） | 页头 h2、详情标题 |
| 主内容 | 13–14px | 列表行标题（14.5px 卡片标题档）、正文摘要、金额 |
| 说明 | 11–12px | meta（11.5px 档）、页头一行短描述（13px 档）、计数行 |
| 禁止 | 正文 >14px、标题 >18px（详情 sm 20px 为唯一例外档） | — |

## 对象 × 关键一行 / 折叠隐藏 对照

| 对象 | 关键一行（列表/卡片首行，放不下 truncate） | 次要（折叠 / tooltip / 隐藏） | 实现锚点 |
| --- | --- | --- | --- |
| 待办 todo | 标题 + 截止时间 + 优先级点 | recurrence / location 各 64/88px 截断，subtasks 计数 | `TodoRow.tsx` |
| 笔记 note | 标题（2 行封顶）+ 正文预览 2 行 | aliases / word_count / reading_minutes（详情才有） | `NotesView.tsx:197-204` |
| 视觉 media | 标题 + media_kind 徽标 + 日期 | ocr_text / caption（详情灯箱展开） | `MediaView.tsx` |
| 灵感 idea | 标题 + 成熟度 + content 预览 2 行（原 3 行 → 2 行） | trigger_context / next_question 缩为 meta 行 | `ObjectCard.tsx:593`、`IdeaView.tsx` |
| 任务 task | 标题 + 状态 + 待授权徽标 | logs / artifacts / pending_plan（详情展开） | `TaskView.tsx` |
| 剪藏 clip | 站点 + 标题（2 行封顶）+ 回看态 | 摘录块 2 行封顶（`ClipListRow`），原文链接 chip | `ClipCard/ClipListRow` |
| 账单 bill | 标题 + 金额（14px）+ 扣款日 | category / account / notes → 详情 | `BillView.tsx:241` |
| 日程 event | 标题 + 起止时间 + 地点（截断） | recurrence / 参与人（relations 不进 payload） | `EventView.tsx` |
| 联系人 contact | 列表行四列：姓名 / 电话 / 组织 / 生日·纪念日 | category 并入组织列 tooltip、归档态徽标、summary 隐藏 | `ContactListRow.tsx` |
| 自定义 custom | 标题 + 前 3 个配方字段（previewFields） | 其余字段 → 详情字段表 | `GenericObjectView.tsx` |
| 首页三秒面板 | 行式：类型徽标 + 标题 + 时间（全部 truncate） | 摘要行 · 前缀截断 | `HomeDigestPanel.tsx` |

## 页头描述收敛（D-6.1 同 commit）

一行 ≤16 字，完整说明进 `descriptionTitle`（tooltip）：

| 页 | 一行 | tooltip 全文 |
| --- | --- | --- |
| 待办 | 时间分组 / 优先级 / 三视图 | 列表/看板/日历三视图… |
| 账单 | 扣款排序 · 待付高亮 | 记账与订阅付费提醒… |
| 灵感 | 火花 → 孵化中 → 可立项 | 轻量卡片流捕捉一闪而过的念头… |
| 任务 | 异步执行 · 待授权可见 | 异步受控执行… |
| 剪藏 | 链接收藏 · 高亮回看 | 稍后读与回看… |
| 日程 | 今天 / 即将 / 已过 · 月历 | 按时间区间管理日程与事件… |
| 视觉 | 白板 / 票据 / 照片回看 | 网格 / 时间线两视图浏览… |
| 联系人 | 人物档案 · 生日提醒 | 人物 / 机构档案… |
| 自定义 | 配方描述自动截断 15 字 + … | spec.description 原文 |

## 验收口径

- 每个列表/卡片：标题与关键字段**一行**，超宽 truncate（不换行撑高）；
- 正文预览类**两行封顶**（line-clamp-2）；全文只在详情页；
- 字体层级符合上表；新增视图先在本表登记再动代码。
