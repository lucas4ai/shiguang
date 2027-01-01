# 拾光 Shiguang — 设计规范（design.md）

**版本**：v3.0（Item 132：Linear 风格全局统一 · 严格 6 档字阶 · 右侧栏/视图体系规范 · 日历/记录/左栏/移动端收口；Item 164：阶段 8 收尾——行选择缺省关闭、手机 chips 24、笔记主标题 `.doc-title`、旧组件清理与文档收口）  
**适用产品**：https://shiguang.liferecords.top/  
**设计基准**：桌面端优先；全局正文 **14px**（v2.1 起）；紧凑、克制、高信息密度的个人全模态信息管理界面。  
**本文是拾光唯一设计规范**（取代 `docs/design/typography.md` / `docs/design/detail-panel.md` 中的旧数值；后两者仅保留历史沿革与工程契约补充）。

> **v3.0 阅读方式**：§1–§20 是 v2.1 基线全文，**仍现行有效**（与 v3.0 不冲突的数值原样保留；变更已就地改在本体，并在 §32 差异表逐条登记）。**§21–§32 是 v3.0 新增章**：字阶全场景登记 / 组件规范目录 / 右侧栏统一 / 视图体系 DataView / 日历 / 记录页与对象内输入框移除 / 左侧栏 / 移动端 / 可访问性 / token 总表 / R31 验收矩阵 / v2.1→v3.0 差异表。配套架构文档：`docs/design/architecture-v3.md`。

> **Item 146（DataView 阶段 0 契约冻结 · 规范修订）**：依据 `docs/design/dataview-quality-audit-v2.md`（item 144，§8.2 修订清单）就地修订 **§4.1 / §4.2 / §4.3（+§4.3.1）/ §4.4 / §21.1（+§21.1.1）/ §21.3（+§21.3.1）/ §21.5 / §21.6 / §21.7 / §22.2 / §22.4 / §22.7 / §22.9 / §24.3 / §24.4 / §24.5（+§24.5.1）/ §24.6（+§24.6.1）/ §24.7 / §24.8（+§24.8.1）/ §24.10 / §24.11 / §24.15 / §31.4 / §31.5**。主题：默认视图集（不再默认 6 内置 / 全部可删至少留 1）、字段完整性与搜索 / 别名迁移层、分组能力 ≠ 可写能力 + 分组折叠、表头与单元格同起点对齐 + Notion 风格交互采纳范围、**行高唯一映射表 + 例外登记表**、同角色唯一档位、测试与验收纪律（不变量不得由实现方自行放宽）。**凡与本文旧文冲突，以被 Item 146 修订后的文字为准**；修订只改规范，运行时实现归阶段 1–4（stage 表见 `architecture-v3.md` §5）。

---

## 0. 来源与优先级（v2.0 合并规则）

v2.0 由两份来源整合而成：

| 代号 | 来源 | 角色 |
| --- | --- | --- |
| **A** | 拾光 `docs/design/design.md` v1.1（Owner 定制：正文基准 + 移动例外 §12；正文基准已于 v2.1 由 13 改 14） | **权威底本** |
| **B** | `DESIGN-linear.app.md`（Linear 营销站 DESIGN.md：front-matter tokens + Overview / Colors / Typography / Layout / Elevation / Shapes / Components / Do's & Don'ts / Responsive / Iteration / Known Gaps） | **补充来源**（结构 / 层级 / 组件状态 / token 组织方式） |

**合并规则（Owner 判定，严格执行）**

1. **A 没有涉及的 → 采用 B**（标记 `[L]`）。
2. **A 涉及且属特别处理的 → 保留 A**（标记 `[S]`）。
3. **A 涉及但只是通用 / 可优化的 → 依整理后的合并规范调整**（标记 `[M]`）。

**来源标记图例**

| 标记 | 含义 |
| --- | --- |
| `[S]` | shiguang 特有保留（Owner 定制，Linear 无对应或与 Linear 冲突时以 S 为准） |
| `[L]` | Linear 并入（shiguang 原本没有涉及的章节 / 条目） |
| `[M]` | 合并调整（两份都有，按规则 3 收敛到 shiguang 数值体系） |

**两条硬边界（贯穿全文）**

- Linear 的营销画布风格（80px display、负字距、spotlight 卡）**不进入应用内**；**调色板（Linear palette：`#010102` canvas / 四层表面 / hairline 三级 / lavender `#5e6ad2` 主色）自 v2.1 起进入应用内**（Owner 2026-12-31 定稿，见 §8）。只借用其做法不借用：大 display 字阶 / 负字距 / spotlight / 渐变。
- 若将来做**产品落地页 / marketing 页**，另按 §16 的可选档执行（大 display 阶梯 + 96px section 节奏），不影响应用内规范。

**版本与变更摘要（v1.1 → v2.0）**

| 变更 | 说明 |
| --- | --- |
| 新增 §9 层级与深度 | 四层表面阶梯 `canvas → surface-1..4` + hairline 三级 + 可选顶部 1px 高光 `[L]` |
| 新增 §10 组件规范 | button / text-input / status-badge / pill toggle·tab / 卡片 / 导航条 组件 token 目录（含 hover·pressed·focus 三态） `[L][M]` |
| 新增 §11 响应式与触控 | 1440 / 1280 / 1024 / 768 / 480 断点表 + 触控目标（40 / 44） `[L]` |
| 新增 §13 Do's & Don'ts | 融合两份清单，冲突项按规则 2 保留 S `[L]` |
| 新增 §14 / §15 | Iteration Guide · Known Gaps（含整合版边界声明） `[L]` |
| 新增 §16 | 落地页 / marketing 可选档（Linear 大 display 阶梯，仅附录） `[M]` |
| 扩展 §7 | 圆角补 `xs 4 / xxl 24 / full 9999`；间距补 `48 / 96`（大区块可选，应用内仍 4..32） `[L]` |
| 调整 §8 | 表面 / 边框 / 焦点环收进新 token（`--sg-surface-1..4`、`--sg-hairline*`、`--sg-focus-ring`） `[M]` |
| 调整 §2.1 | mono 栈并入 `ui-monospace` / `Menlo` `[M]` |
| 全量保留 | 字距 0、表格 §4、14 项语义表 §5、Markdown §6、控件高度 28/32/34、AI 输入最小高 88、移动端输入 ≥16 例外、日历引用 `[S]`（正文基准与字号档在 v2.1 另按 Owner 改：14 基准 / 6 档） |

**版本与变更摘要（v2.0 → v2.1，Item 123：规范先行 commit）**

| 变更 | 说明 |
| --- | --- |
| 重写 §8 配色 | 主色 / 表面 / hairline / 文字阶梯全面改为 **Linear 调色板**（深色取 `DESIGN-linear.app.md` 原值，浅色由 Linear inverse 体系派生 + AA 校准）；旧 shiguang 棕金 accent（`#96681f` / `#e7b45d`）退出；新增 `--sg-on-primary` / `--sg-ink-tertiary`；语义色按 Linear 色相 + AA 重算 |
| 重写 §4 表格 | 表头 38→**36**、左右 13→**12**、行高 46→**40**、单元格垂直 10→**8**（紧凑档 38–42）；新增 §4.3 **对齐规则矩阵**（文本左 / 枚举左 / 数值日期右+tabular-nums / 操作居中）、§4.4 **表格字体统一约定**（五档单一来源 `TABLE_TEXT` + `columnCellToneOf`）、§4.5 手机卡片降级字阶 |
| 新增 §10.8 | **右侧栏统一约定**（详情抽屉 / 手机 Sheet / 日历右栏同一口径：label 列 76/68、行高 32/40、行基线、hover 整行、分组间距与分隔、两列并排、长文本、按钮组、参与者 chips、描述定高滚动） |
| **合入 main（item 124 / 125）章节重编号** | 我的「右侧栏统一」占 **§10.8**不变；main 的「日历右侧详情面板（Item 124）」**§10.8 → §10.9**、「日历打磨（Item 125）」**§10.9 → §10.10**；§10.7 日历模块条目合并（Tooltip 12/400 · Toast 12/17 + 日历 124/125 摘要指向 §10.9 / §10.10）。日历交互与几何（点击才展开、圆形选中、去图例、叠加不压缩网格、矮窄视口不重叠）**沿用 main 实现**；日历数字档位（日期 18/600、农历 12、星期 12/600、计数 12/400、面板条目 14/500）随 v2.1 六档字阶生效（无 13/15 残留） |
| §9 表面 / hairline | 数值改为 Linear 调色板（§9.1 / §9.2 表值同步）；层级模型与三级 hairline 规则不变 |
| §10 组件 token | button-primary 改 Linear primary（`#5e6ad2` / hover `#4c57c4`（Item 133 AA 安全值）/ pressed `#5e69d1`、on-primary `#ffffff`）；text-input / status-badge / tabs 表面值随 §9 同步 |
| §13 / §15 / §17 / §18 / §20 | Do's 表格行改新数值；Known Gaps 里「不引入 Linear lavender」的旧边界改掉；§17 CSS 可直接粘贴块改新 token；§18 验收清单改新口径；新增 §20 v2.0→v2.1 差异表 |
| **v3.0（Item 132，本轮）** | 详见 **§32 差异表**：严格 6 档（删 10/11 之外的装饰号）、组件规范目录（§22）、右侧栏统一修订（两列阈值 520 + label 左置 + 字段拖拽排序 §23）、DataView 视图体系（§24）、日历定稿（§25）、记录页重构 + 对象内输入框移除（§26）、左侧栏折叠展开（§27）、移动端修复（§28）、可访问性（§29）、token 总表（§30）、R31 验收矩阵（§31） |
| **§2 / §3 / §4 / §5 / §6 / §7 / §10 / §11.3 / §12（Owner 2026-12-31 追加）** | **正文基准 13 → 14px**；**字号档收敛为 6 档**（12 / 14 / 16 / 18 / 20 + 仅 tag 胶囊/装饰/角标例外的 11，加装饰 10），删除 13 / 15 内容档（品牌 15 → 16，`--text-meta` 11 → 12，`--text-title` 14 → 16）；**表格二次收紧**：行高 40 → **36**、表头 36 → **34**、单元格上下 8 → **6**；**表格内数字（日期/计数/进度/重复规则）12 → 14/400 `tabular-nums`**；表格徽标 12/500、标签胶囊 11/500；§5 全部 meta 类语义并入 12；§6 Markdown h2 15 → 16、正文 14/24；§7 按钮·Tab·输入 13 → 14；§10.4 status-badge 11/600 → **12/600**；§10.8 右侧栏 label 12/17、value 14/24 |

---

### 0.1 版本沿革

| 版本 | 摘要 | 状态 |
| --- | --- | --- |
| **v3.0（Item 132）** | Linear 风格全局统一：严格 6 档字阶、组件规范目录、右侧栏/视图体系/日历/记录页/左侧栏/移动端统一规范、R31 审计整改验收矩阵 | **现行权威** |
| **版本**：v2.1（Item 123：Linear 调色板 + 表格紧凑/对齐/字体统一 + 右侧栏统一） | 正文 14px 基准 / 六档字阶 / Linear 调色板 / 表格 34·36·12·6 / 右侧栏统一 / 日历 §10.9–§10.11 | 基线正文（§1–§20），逐条有效，冲突以 §32 为准 |

### 0.2 v3.0 章节导航（按问题找规范）

| 要查什么 | 权威章节 |
| --- | --- |
| 字号档位 / 全场景字阶（AI 输入框 / 右侧栏 / 视图 / 内容页 / 设置页 / 左栏 / 移动端） | §3（六档定义）、§6（Markdown 映射）、**§21（全场景登记表 + 复核规则）** |
| 组件 anatomy / 状态 / 尺寸 / token / 禁止用法 | §10（v2.1 组件 token）+ **§22（v3.0 组件规范目录）** |
| 右侧栏（9 类对象 + 日历右栏） | §10.8（v2.1 基线）+ **§23（v3.0 统一规范：宽度 / 字段行 / 两列 520 / 字段拖拽排序）** |
| 表格 / 多维视图 / 拖拽 | §4（表格终值）+ **§24（DataView 视图体系 · 工具栏 · 格式化层 · 拖拽体系）** |
| 日历 | §10.9 / §10.10 / §10.11（几何基线）+ **§25（v3.0 日历定稿：图例移除 / 右栏同源 / 交互 / 右键盘可达）** |
| 对象内输入框移除 / 记录页重构 | **§26** |
| 左侧栏折叠 / 展开 | §10.6（基线）+ **§27** |
| 响应式 / 1024 抽屉 / 触控 | §11、§13 + **§28** |
| 可访问性（AA / 焦点环 / 键盘 / 拖拽播报） | §9.3 + **§29** |
| token 总表（CSS + TS 同源清单） | §17（CSS 片段）+ **§30** |
| R31 审计 P0/P1/P2 整改验收 | **§31** |
| 行高唯一映射 + 例外登记（全站唯一口径） | **§21.1.1** |
| 同角色唯一档位（卡标题 / 表头 / 徽标 / 标签 / 按钮 / 输入框） | **§21.3.1** |
| 默认视图集 / 可删除性 / 旧数据收敛迁移 | **§24.3 / §24.4** |
| 字段完整性口径 / 搜索唯一出口 / 旧键别名表 / `overdue` 三态 | **§24.5.1** |
| 分组能力 ≠ 可写能力 / 分组折叠 / 移动卡片分组 | **§24.8.1** |
| 表格 Notion 风格交互采纳范围（行选择 / + 新建行 / 表头菜单 / 右键 / inline 编辑） | **§24.6.1** |
| 表头与单元格同起点 / 对齐唯一出口 / 占位符 / sticky / 表宽 / 日期列宽 | **§4.1 / §4.3.1** |
| 测试与验收纪律（不变量断言不得自行放宽、验收脚本先冻结） | **§31.5** |
| 规范变更记录 | §19、§20、**§32**、**§24.15** |

### 0.3 Owner 2026-12-31（Item 132）本轮要求 → 落点映射

| # | Owner 要求（原文要点） | 落点章节 | 交付形态 |
| --- | --- | --- | --- |
| 1 | 风格统一、参考 Linear；正文 14px；色调 / 交互 / 字体都参考；全局字体严格统一不超过 6 种（内容页 Markdown 另考虑）；AI 输入框 / 右侧栏 / 不同视图 / 内容页 / 设置页都统一 | §21（全场景字阶登记）、§3、§22、§32 | 6 档定值 + 每场景用档表 + 复核脚本断言 |
| 2 | 日历：右上角对象图标不要；右侧栏跟其它一样；日历跟右侧栏的交互处理 | §25 | 图例移除确认 + 同源 DetailPanel + 开合交互状态机 |
| 3 | 视图优化：参考 Notion 多维表格，一个基础组件 + 各对象复用；排序 / 查询 / 字段配置 / 拖拽调位置（列、数据）；单元格高度与字体紧凑；拖拽实时显示位置 + 拖拽提示图标；表格也能拖；字段布局 | §24、§4、§22（DragHandle / DropIndicator） | DataView 契约 + 6 视图矩阵 + 拖拽规范 + 格式化层 |
| 4 | 右侧栏：对齐、字段布局、字体大小；参考 Notion 右侧栏可拖拽字段排序（本质同多维数据库交互） | §23 | 字段行几何 + 字段拖拽排序 + 两列 520 规则 |
| 5 | 对象内「添加待办」这类输入框不需要（底部有 AI 输入框） | §26.1 | 移除清单 + 创建入口唯一化 |
| 6 | 样式重新调整：标签、字段名、推荐字、表头、日期、空间样式 | §22、§7 | 每项给出 token + 允许值 + 禁止用法 |
| 7 | 记录：内部需重构，信息要便于观察 | §26.2 | 信息架构 + 线框 + 块数/层级/字阶/空态 |
| 8 | 左侧栏：折叠时展开缩放握鼠标还需额外上下调整 | §27 | 垂直位不变铁律 + flyout 子项 + 不透明覆盖 |
| 9 | 规范先行、参考实现、不要东一块西一块；对齐统一、能复用则复用、公共组件完善 | 全文 + `docs/design/architecture-v3.md` | 规范 → 基础组件 → 逐对象接入 → 样式统一 → 移动端 |
| 10 | R31 审计 P0/P1/P2 全部条目收进规范 + 修复验收标准 | §31 | 19 条逐条：规范落点 + 验收断言 |

---

## 1. 核心设计原则

- **基准字号统一** `[S]`：全局正文基准为 **`14px`**（v2.1），不通过随意放大字号制造层级，优先使用字重、颜色、留白和位置。
- **语义优先** `[S]`：组件统一引用语义 Token，不在业务页面散落硬编码字号、间距或色值。
- **属性解耦** `[S]`：字号、行高、内边距、容器高度、点击热区分别定义，不把容器高度等同于字号。
- **主题同构** `[S]`：深色与浅色主题共用同一套尺寸、圆角与排版体系。
- **层级靠表面阶梯与 hairline，而不是阴影** `[L]`：抬升一层就换一级表面（§9），阴影只作为浮层（弹窗 / 抽屉 / 菜单）的补充，不做装饰性投影。
- **单一强调色** `[L]`：强调色只用于品牌字标、主 CTA、焦点环、链接强调 —— 不做区块底色、不做卡片填充、不引入第二种高饱和色。
- **状态可读** `[S]`：错误 / 警告 / 状态不单靠颜色传达，必须保留文案或图标。
- **复用优先** `[N]`（v3.0）：同一类界面只有**一份**实现——右侧栏一套 `DetailPanel` 家族、视图一套 `DataView`、输入一套 `ScopeComposer`、拖拽一套 `DragHandle / DropIndicator`。各对象只提供 schema / 列定义 / 渲染器，**不得**自写布局、字阶、间距或拖拽。
- **一致优先于个性** `[N]`（v3.0）：对象之间、视图之间、桌面与手机之间的差异只能来自 **schema 数据** 与 **列语义**，不能来自各页面自选的样式。需要新样式时先改规范（§32 登记）再改代码。
- **紧凑但不拥挤** `[N]`（v3.0）：默认密度按 Linear：行高 36 / 字段行 32 / 单元格 12·6；靠 spacing 与 hairline 分隔，不靠大留白。任何「觉得空」的调整只能从 token 档位里选，不能新造数值。

---

## 2. 字体与数字规则

### 2.1 字体栈

```css
:root {
  --font-sans: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI",
    "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-mono: "SFMono-Regular", ui-monospace, Consolas, "Liberation Mono",
    Menlo, monospace;
}
```

- `[S]` **无衬线栈顺序固定**（Owner 落库校准 2026-12-31）：Inter（自托管 woff2 拉丁/数字子集）→ Apple 系统字体 → Segoe UI → PingFang SC → Microsoft YaHei → sans-serif。不追加 Hiragino Sans GB / Noto Sans CJK SC。
- `[M]` **等宽栈并入 Linear 的 `ui-monospace` 与 `Menlo`**（Linear Mono fallback 为 `ui-monospace, SF Mono, Menlo`），统一收口为一条 `--font-mono`；只用于代码 / ID / 路径 / JSON / 快捷键 / 快捷键帽（内联 `<kbd>`；原全局 `.sg-kbd` 死样式已在 Item 143 删除），数字（时刻 / 日期 / 金额）**仍走 sans + `tabular-nums`**，不用 mono 排数字。
- `[L]` 不引入 Linear 的私有字族（Linear Display / Linear Text）；其推荐替代 Inter 即本项目已在用的无衬线栈。

### 2.2 字重、字距与数字

| 属性 | 规范 | 来源 |
| --- | --- | --- |
| 字重 | 主用 `400`（正文）/ `500`（强调与控件）/ `600`（标题与表头），避免大面积使用 `700`（`700` 仅品牌字标一处） | `[S]` |
| 字间距 | 中文正文、标题、英文正文、数字统一 `0` | `[S]` |
| 微标签字距 | 仅 `uppercase` 英文微标签允许 `+0.02em`（`--tracking-wide` / `--sg-tracking-label`；Linear eyebrow 为 `+0.4px`，同量级） | `[S][M]` |
| 负字距 | Linear 的 display 负字距（-3.0px @80px … -0.6px @28px）**不用于应用内**；仅 §16 落地页可选 | `[M]` |
| 等宽数字 | 时间、计数、金额、分页统一启用 `font-variant-numeric: tabular-nums` | `[S]` |
| 代码与 ID | 显式使用 `--font-mono` | `[S]` |

---

## 3. 基础字号体系（Primitive Scale）

`[S][M]` **Owner 2026-12-31（Item 123）：全局正文基准由 13px 改为 14px，字号档位收敛为 6 个内容档** —— 全站只允许 `12 / 14 / 16 / 18 / 20`（+ 仅 tag 胶囊 / 装饰 / 角标例外的 `11`，头像首字与 Tab 数字徽标的 `10` 装饰档）；旧 `13` / `15` 内容档**删除**（品牌名 15 并入 16 档，字重 700 唯一保留）。

| Token | 字号 | 用途 |
|---|---:|---|
| `--fs-11` | 11px | **例外档**：仅 `.sg-tag` 标签胶囊（11/500）、头像首字、Tab 数字徽标、装饰角标（v3.0：原 9px `.sg-tag__mark` 与 10px `--text-2xs` 全部并入本档） |
| `--fs-12` | 12px | 表头、Tooltip、Helper Text、Metadata、Count、Badge、快捷键提示、错误/警告、面包屑、筛选标签、代码 |
| `--fs-14` | **14px** | **全局默认正文**、按钮、导航、表格单元格（含数字/日期/计数/重复规则）、输入框、Placeholder、空状态、Markdown 正文 |
| `--fs-16` | 16px | 卡片标题、区块标题、弹窗标题、品牌字标（原 15 并入）、输入强调档 / 手机输入例外、Markdown `#`/`##` |
| `--fs-18` | 18px | 笔记/内容页主标题（H1 文档标题）、日历日期数字 |
| `--fs-20` | 20px | 后台/列表大页面主标题 / 移动页头 |

> 已删除：`--fs-13`（正文并入 14）、`--fs-15`（品牌名并入 16）。**v3.0（Item 132）再删 10px 装饰档**（`--text-2xs` 头像首字、Tab 数字徽标 → 并入 11）：全站计算字号**只有 6 种**——**11 / 12 / 14 / 16 / 18 / 20**（复核规则与全场景登记见 §21）。

**语义阶梯（落库别名 `--text-*` / `--sg-text-*`，`[S]`）**

| 语义档 | 值（字号 / 行高） | 用途 |
| --- | --- | --- |
| ~~`--text-2xs`~~（v3.0 删除） | — | 原 10/14 装饰档删除：头像首字、Tab 数字徽标统一走 `--fs-11`（11/14）；全站不再有 10px 字号 |
| `--text-meta` | **12 / 17**（原 11/16，Owner 2026-12-31 并入 12 档） | Tooltip / Helper / Metadata / Count / Badge / Keyboard Hint / 表格内状态·分类徽标 |
| `--text-label` | 12 / 17（1.4） | 表头 / 次级说明 / Error·Warning / Breadcrumb / Filter Label / 代码 |
| `--text-body` · `--text-ui` · `--text-reading` | **14 / 24（1.7）** | 全局正文 / 控件与按钮 / 长文正文 / 表格单元格（含数字） |
| `--text-title` | **16 / 24**（原 14/21，14→16 并入标题档） | 卡片标题 / 区块标题 / 弹窗标题 |
| `--text-brand` | **16 / 24**（原 15/22） | 品牌字标（字重 700，全站唯一） |
| `--text-strong` · `--text-section` | 16 / 24 | 输入强调档（含手机输入 16 例外）/ 区块与弹窗标题 / Markdown `#`·`##` |
| `--text-display` | 18 / 24（1.35） | 笔记·内容页主标题 / `.doc-title` / 日历日期数字 |
| `--text-hero` | 20 / 28 | 后台·列表大页面主标题 / 移动页头 |

> `[M]` Linear 的 body 16 / body-sm 14 / button 14·500 / caption 12·400 / subhead 20 → 落到本 6 档：Linear `body-sm 14` → **14 正文档**（正文 / 控件 / 表格），Linear `button 14/500` → **14/500** 按钮，Linear `caption 12/400` → `--text-label` 12/17，Linear `body 16` → `--text-title` 16/24（卡片·区块·弹窗标题）。

---

---

## 4. 表格规范（紧凑档 + 对齐矩阵 + 字体统一）`[S][M]`

> Owner 2026-12-31（Item 123）：「表格间距可以紧凑一点」「对齐方式五花八门，参考 linear 做几个视图的调整」「表格里的字体五花八样，需要按规范统一」。
> 单一实现：表头 / 单元格 / 对齐 / 字阶均在 `ObjectTable.tsx` + `objectTableModel.ts`（`columnAlignOf` / `columnCellToneOf`）+ `designTokens.ts`（`TABLE_TEXT` / `OBJECT_SPACING`）一处决定，各对象 View 的 `render` **不得**自写字号 / 字重覆盖。

### 4.1 表头（Table Header）

| 属性 | 规范值 | token |
|---|---|---|
| 字号 / 字重 / 行高 | `12px` / `600` / **`17px`**（`--text-label` 12/17；Item 146 统一为唯一行高表 §21.1.1，不再写 `1.4` 近似值） | `TABLE_TEXT.header` = `text-label font-semibold` |
| 颜色 | `--sg-ink-muted`（dark `#8a8f98` 5.86:1 / light `#63666f` 5.30:1，AA） | `text-ink-muted` |
| 字间距 | `0` | `tracking-normal` |
| **表头高度** | **`34px`**（原 38 → 36 → 34，Owner 2026-12-31 二次收紧） | `--table-header-height` |
| **左右内边距** | **`12px`**（原 13，范围 10–12） | `--table-header-px` |
| 表面 | `surface-muted` 50% 混 `surface`（`bg-surface-muted/50`） | — |
| 对齐 | 与单元格**同一唯一出口 `getCellAlign(def)`**（§4.3.1）：左 / 右 / 居中三支 **全部实现**（`center` 禁止成为死分支）；`th` 不得硬编码 `text-left`；表头 label 左起点 ≡ 单元格内容左起点（验收差 ≤1px） | `data-column-align`（`th` 与 `td` 同值） |
| **sticky 表头**（Item 146） | `thead th { position: sticky; top: 0; z-index: 2 }` + 表头表面用**不透明**合成色（`surface` 混 `surface-muted` 50%，不用半透明叠色）；滚动时表头常驻；底边 1px hairline；移动卡片分支（`<md`）不适用 | — |
| **列线 / 行线**（Item 146） | 列间 1px hairline（`border-line/70` 或 `--sg-hairline`，禁止 `/40`、`/60` 弱化到不可见）；行线 1px `border-line/70` | — |
| **gutter**（Item 146） | 行首 / 表头统一 **gutter 24px**（桌面；触控 40）；行手柄与表头列手柄**绝对定位在 gutter 内，不占布局流**；无 `canReorderRows` 时 gutter 仍占位（标题 x 不随分组 / 排序跳动） | `--sg-dataview-gutter`（阶段 1 token） |

> **Item 146**：表头/单元格对齐单一出口、同起点、sticky、列线与 gutter 的验收不变量见 §4.3.1；运行时修复归阶段 2 线 D。

### 4.2 表格行与单元格

| 元素 | 字号 | 字重 | 说明 |
|---|---:|---:|---|
| 行高 | — | — | **`36px`**（紧凑档 ≤38；原 46 → 40 → 36，Owner 2026-12-31 二次收紧），`--table-row-height`；单元格包装层 `line-height: 1` + `align-middle`，实测稳定 **37px**（36 + 1px 折叠边框），多行 / tag 不破行 |
| 单元格内边距 | — | — | 左右 **`12px`** / 上下 **`6px`**（原 10 → 8 → 6）；`OBJECT_SPACING.tableCellX/Y` |
| 主信息列（标题 / 名称 / 姓名） | 14px | 500 | `text-body font-medium text-ink`，单行省略 + `title` 全文 |
| 普通文本列 | 14px | 400 | `text-body text-ink-secondary`（摘要 / 描述 / 账户 / 邮箱 / 地点 / 组织 / 正文等） |
| 日期 / 时间 / 金额 / 计数 / 字数 / 进度 / 子任务 / 重复规则 | **14px**（原 12） | 400 | `text-body tabular-nums text-ink-secondary`（空值占位 `—`：`text-ink-muted/70`）；Owner 2026-12-31「表格内数字字号不再用 12，统一 14/400 tabular-nums」 |
| 徽标类（状态 / 优先级 / 分类·周期·站点 chip） | 12px | 500 | `text-meta font-medium`（= 12/17 档；与 `StatusCell` / `CategoryChip` / `PriorityFlagBadge size="sm"` 同档）；详情区 `status-badge` 12/600（§5 Badge 档 / §10.4） |
| 标签胶囊 | 11px | 500 | `.sg-tag`（**11 档唯一允许的内容场景**，§3 例外） |
| 行内操作 / 操作列 | 12px | 500 | `TABLE_TEXT.action` |
| 行内降级卡片（手机） | 14px | 500 | 主信息行标题统一 `text-body font-medium text-ink`；元信息 12/17 `text-meta tabular-nums` |
| 空值占位 `—`（Item 146） | **同所在列实值档** | 同实值 | **占位符与实值同字号同字重同对齐**（主列占位仅用颜色降权，不改字号）；禁止占位分支绕过 `size` / `kind` 继承默认 14/24/400；颜色 `ink-muted/70`（§22.8） |

### 4.3 对齐规则矩阵（参考 Linear，全对象页统一）`[M]`

| 列类型 | 列例 | 单元格 | 表头 | 补充 |
| --- | --- | --- | --- | --- |
| 文本列 | 标题 / 名称 / 姓名 / 摘要 / 描述 / 正文 / 备注 / 账户 / 邮箱 / 地点 / 组织 | **左对齐** | 左对齐 | 主列与长文本列均 left；单行省略 + `title` |
| 枚举 / 状态 / 优先级 / 标签 / 分类 / 重复规则 | 状态 / 成熟度 / 优先级 / 回顾 / 标签 / 分类 / 周期 / 站点 / 权限 / 循环 / 参与者 | **左对齐**（带图标或徐标也左对齐） | 左对齐 | 不再居中/右对齐混杂 |
| 数值 / 日期 / 金额 / 计数 / 字数 / 进度 / 子任务 | 金额 / 字数 / 子任务 / 截止 / 扣款日 / 收藏于 / 更新时间 / 生日 / 产物 / 日志 | **右对齐 + `tabular-nums`** | 右对齐 | 排序指示 icon 随 `flex-row-reverse` 靠右 |
| 操作列（若有） | `key=actions` 或 label 含「操作」 | **居中** | 居中 | 全局唯一居中列类型 |
| 显式 `col.align` | 自定义对象 number/money/date/datetime | 尊重 `col.align` | 同单元格 | `columnAlignOf` 优先级：explicit > action > primary > numeric/date > long-text > 默认左（`logs` 同时命中数值与长文本，按计数右对齐） |

判定函数（单一来源）：`isNumericOrDateColumn`（key / label 双匹配，含金额·字数·进度·子任务·截止·扣款日·收藏于·到期·生日·产物·日志·`*_at` / `*_ms`）、`isLongContentColumn`（正文 / 摘要 / 描述 / 备注 / 日志）、`isActionColumn`（`actions` / 操作）。
**列宽**：`table-fixed` + 百分比权重恒和 100（主列默认 30%，最小 18%；数据列最小 8%），任何状态下不横向溢出，长文本 `truncate + title`。

#### 4.3.1 对齐唯一出口与验收不变量（Item 146 契约冻结）`[N]`

> 根因（审计 §4）：表头列拖拽手柄占据布局流 + `th` 写死 `text-left` + 行手柄只在首列且随 `canReorderRows` 出现 → 表头与单元格错位 29px、标题列 12↔40px 跳动；`center` 分支未实现。以下为**硬门槛**（§31.5）：

| 项 | 契约 |
| --- | --- |
| **唯一对齐出口** | `getCellAlign(def)` 返回 `{ justify, textAlign, tabular }`：`left → justify-start / text-left`；`right → justify-end / text-right + tabular-nums`；`center → justify-center / text-center`。**`th` 与 `td` 同用此出口**；`th` 删除硬编码 `text-left`；`th`/`td` 同挂 `data-column-align`（缺省由 `defaultAlignOf(kind)`，显式 `def.align` 优先）。 |
| **同起点** | 表头 label 左起点 ≡ 单元格内容左起点（左列差 ≤1px；右列右缘差 ≤1px）。实现：行首/表头统一 gutter **24px**（桌面；触控 40），行手柄与表头列手柄**绝对定位在 gutter 内、不占流**；`canReorderRows=false`（分组 / 排序中 / 单行）时 gutter **仍占位**，手柄仅隐藏/置灰（标题不跳动）。 |
| **`center` 分支** | 选择复选框列 / 操作列居中（`justify-center / text-center`）；无 `center` 字段时分支仍须存在且可测。 |
| **占位符** | 空值 `—` 与同列实值**同字号同字重同对齐**（仅颜色 `ink-muted/70` 降权）；title 主列占位降权也只能用颜色。 |
| **行手柄可见性** | `tr` 面板上挂 `data-dataview-row`（及 `data-drag-row`）；hover / focus-within 时 `opacity → 1`（120ms）；`@media (hover: none)` 常显 40% → 按压 100%；断言必须验证 `<tr>` 本体（不得只命中表头 `th`）。 |
| **日期列不截断** | `date` / `datetime` 默认列宽 ≥ **160–168px**（ 16 字符×8 + padding 24 + 余量 8）；禁止 `2026-03…` 截断（§24.5）；确实不可避时必须带 `title` 全文。 |
| **表宽与超宽** | 表宽 `width: max(100%, totalWidth)`（`min-width: totalWidth`）→ 窄表**铺满容器**（标题/末列吃剩余宽，不再右侧留白）；超过容器时**容器横向滚动 + 两端渐隐提示**（不裁列）；`data-dataview-scroll-hint` 可测。 |
| **其它表格终值** | sticky 表头、列线 hairline `border-line/70`、行高 36/compact 32、表头 34、padding 12×6（§4.1 / §4.2 / §24.8 不变）。 |

**禁止**：表头与单元格用不同对齐来源；`th` 硬编码 `text-left`；无 `canReorderRows` 时收缩 gutter（标题跳动）；占位符继承默认字号；日期列 ellipsis 截断；表宽写死像素导致窄表右侧空白或宽表裁列；只有 `th` 命中 `data-drag-row` 而 `tr` 不命中。

### 4.4 表格字体统一约定（单一来源）`[S][M]`

- **表头**：12 / 600 / **17**（`--text-label` 12/17，§21.1.1 唯一行高表）/ 字距 0（`TABLE_TEXT.header`）。
- **单元格字阶只看列语义**：`columnCellToneOf(col)` → `primary` **14/500**（`text-ink`）· `meta` **14/400 `tabular-nums`**（日期 / 数值 / 计数 / 重复规则 / 参与者 / 产物 / 日志）· `body` **14/400**（其余）。全表只有 14（+ 徽标 12 / 标签 11 / 行内操作 12）三档。
- **列 render 禁写**：`text-title` / `text-strong` / `text-section` / `leading-*` / 自写 `font-semibold` 等字号字重覆盖；需要强调只用**颜色**（`text-ink` / `text-status-danger` / `text-accent`）；徽标类走共享 `StatusCell` / `PriorityCell` / `CategoryChip`（12/500）/ `TagChips`（11/500）。
- **数字一律 `tabular-nums`**（日期 / 金额 / 计数 / 字数 / 进度 / 子任务 / 电话号码）；不引入 mono 排数字（§2.1）。
- **行内控件**：表格内 checkbox 走 `ObjectCheckbox`；展开按钮 icon 14px。

### 4.5 手机卡片降级（`<768px`）

`ObjectTable` 在 `<md` 隐藏，各对象页渲染精选卡片行（≤4 核心字段）：

| 位置 | 字号 / 字重 | token |
| --- | --- | --- |
| 行标题（主信息） | 14 / 500 | `text-body font-medium text-ink` |
| 次要文本（摘要 / 组织 / 站点） | 12 / 400 | `text-meta text-ink-secondary` |
| 日期 / 金额 / 计数 | 12 / 400 `tabular-nums` | `text-meta tabular-nums text-ink-muted` |
| 状态 / 标签 | 12 / 500（标签胶囊 11/500） | `StatusCell` / `.sg-tag` |

卡片行高 ≥44（触控），左右内边距 8，圆角 `--sg-radius-card`，无阴影（hairline 分隔）。

---

## 5. 提示与辅助字段语义表（14 项）`[S]`

名称按**语义**拆分，避免混用：

| 语义名称 | 字号 | 字重 | 使用场景 |
|---|---:|---:|---|
| **Tooltip** | **12px** | 400 | 鼠标悬停后出现的浮层提示（原 11 → 12 档） |
| **Placeholder** | **14px** | 400 | 输入框内部占位文字（随正文 14） |
| **Helper Text** | **12px** | 400 | 输入框下方辅助说明 |
| **Description** | 12px | 400 | 模块描述 |
| **Metadata** | **12px** | 400 | 创建时间、更新时间、来源 |
| **Count** | **12px** | 500 | 数量、统计角标 |
| **Badge** | **12px** | 600 | 状态徽标（`status-badge` 组件文字档，见 §10.4） |
| **Empty State** | **14px** | 400 | 空数据提示（标题 14/500 + 说明 14/400） |
| **Error Message** | 12px | 400 | 错误提示 |
| **Warning Message** | 12px | 500 | 警告提示 |
| **Keyboard Hint** | **12px** | 400 | 快捷键提示 |
| **Breadcrumb** | 12px | 400 | 面包屑导航 |
| **Filter Label** | 12px | 500 | 筛选条件 |
| **Table Header** | 12px | 600 | 表格表头 |

> `[M]` Owner 2026-12-31（Item 123）：**11px 只留给 tag 胶囊 / 装饰 / 角标**，Tooltip / Helper / Metadata / Count / Badge / Keyboard Hint 全部并入 **12 档**（与 `caption 12/400` 同档）。Badge 保持 `600` 字重（`12/600 + 2px 8px`，见 §10.4）。

---

## 6. 内容页 Markdown 渲染规范（收紧层级版）`[S]`

在 **`14px` 正文基准（Owner 2026-12-31）** 下，Markdown 只允许 6 档里的 `12 / 14 / 16 / 18`：正文 14，小标题 14，二级标题 16，一级标题 16，文档主标题 18。通过字重（`600`）和上下外边距建立层级：

| Markdown 元素 | 字号 | 字重 | 行高 | 建议间距 / 说明 |
|---|---:|---:|---:|---|
| 文档主标题（页面标题） | **18px** | 600 | 1.35 | `margin-bottom: 16px` |
| 一级标题 `#` (`h1`) | **16px** | 600 | 1.4 | `margin: 24px 0 10px` |
| 二级标题 `##` (`h2`) | **16px**（原 15 并入 16） | 600 | 1.45 | `margin: 20px 0 8px`（与 h1 同号，靠缩进/间距与字重区分） |
| 三级标题 `###` (`h3`) | **14px** | 600 | 1.5 | `margin: 16px 0 6px` |
| 四级标题 `####` (`h4`) | **14px** | 600 | 1.55 | `margin: 14px 0 4px`（与正文同号，靠加粗区分） |
| 正文段落 `p` | **14px** | 400 | 1.7（≈24） | `margin-bottom: 10px` |
| 有序/无序列表 `ul` / `ol` | **14px** | 400 | 1.7 | 嵌套列表不缩小字号，仅靠缩进区分 |
| 引用 `blockquote` | **14px** | 400 | 1.7 | 左侧 `3px` 边框（`hairline-strong`）+ 弱化文字色 |
| 行内代码 `` `code` `` | 12px | 400 | 1.5 | `--font-mono`，带轻背景（`surface-2`）与 `4px` 圆角 |
| 代码块 `` ``` `` (`pre code`) | 12px | 400 | 1.6 | `--font-mono`，横向滚动，`8px` 圆角 + `hairline` 边框 |
| 图片说明 / 来源 / 时间 | **12px** | 400 | 1.5 | `--color-text-tertiary` |
| 文内表格 | 同第 4 节 | — | — | 表头 `12px/600`（高 `34px`）、单元格 `14px/400`，行高 `36px` |

---

## 7. 间距、圆角、控件尺寸与图标

| 类别 | 规范值 | 来源 |
|---|---|---|
| 间距步进（4px 基准） | `4 / 8 / 12 / 16 / 20 / 24 / 32px`（`--space-1..8`） | `[S]` |
| 大区块间距（可选） | `48px`（`--space-xxl`）/ `96px`（`--space-section`）—— **仅落地页 / 大区块间隔可选**，应用内仍以 4..32 为主 | `[L]` |
| 圆角体系 | `xs: 4px`（控件内小格 / 状态小块）· `sm: 6px` · `md: 8px` · `lg: 12px` · `xl: 16px` · `xxl: 24px`（oversized banner，仅落地页）· `pill / full: 999px / 9999px` | `[S][L]` |
| 小按钮 | 字号 `12px`，最小高度 `28px`，左右 `8px` | `[S]` |
| 常规按钮 / Tab | 字号 **`14px/500`**（原 13），最小高度 `32px`，左右 `10–12px` | `[S]` |
| 主操作按钮 / 单行 Input | 字号 **`14px`**（原 13），最小高度 `34px`，左右 `10–12px` | `[S]` |
| 按钮内边距原则 | Linear `8px 14px` 用于高度自适应的营销按钮；应用内**高度由 `--control-height-*` 固定**，左右内边距取 `8 / 10 / 12`（按 28 / 32 / 34 档），垂直方向由 flex 居中，不写死 `8px` 垂直 padding | `[M]` |
| AI / 多模态输入区 | 字号 `14px/400`（= 正文档），最小高度 `88px` 起 | `[S]` |
| 图标与热区 | 常规 `16px`、紧凑表格 `14px`；图标档 `12 / 14 / 16 / 20`；可交互热区 `>= 32×32px`（触控视口 `>= 40–44px`，见 §11） | `[S]` |
| 图标来源 | 统一 `lucide-react`；图标与文字间距 `4–6px`（`--sg-space-1` / `--sg-space-1-5`）；图标颜色随文字语义色，不做双色图标 | `[L]` |
| 图片 / 截图几何 | 图片 / 附件缩略图圆角 `md 8px`（列表内）/ `lg 12px`（卡片内）；产品截图面板 `xl 16px` + `hairline` 边框 + 24px 外内边距（落地页）；「保持宽高比、不裁剪」为默认，仅缩略图允许 `object-fit: cover` | `[L]` |
| **v3.0 纠正（R31 P2-3 / P2-2）** | ① `--sg-space-5 = 20px` / `--sg-space-6 = 24px` / `--sg-space-8 = 32px`（现落库 24/24/24 为错值，须按 §7 表修正）；② 抽屉分组间距 24 改用显式 `--sg-detail-panel-gap: 24px`，不再借用 `--sg-space-5`；③ 6px 间隙单列半档 `--sg-space-1-5: 6px`（仅限已登记处：日历格内边距 / 抽屉字段行 gap / 卡片内小间隙）；④ `.sg-composer-card` 圆角 15 → **12（`--sg-radius-lg`）**（输入卡属卡片档，非控制档）；⑤ `.sg-settings-btn` 补 `min-height: var(--control-height-sm)` = **28**（桌面）；⑥ 新增 `--chip-height: 24px`（推荐字 chip，§22.5） | `[N]` |

---

## 8. 颜色与主题 Token（v2.1 · Linear 调色板）`[M]`

> Owner 2026-12-31（Item 123）：「主题色彩采用 linear」。
> 深色 = `DESIGN-linear.app.md` 原值；浅色 = Linear **inverse 体系**派生（白画布 + 灰面抬升）；AA 校准值即落库值（与 `src/index.css` `:root` / `[data-theme='dark']` 一致）。
> 旧 shiguang 棕金 accent（light `#96681f` / dark `#e7b45d`）及其 hover / pressed **全部退出**。

### 8.1 调色板（深浅双主题）`[M]`

| Token | 深色 (`dark`) | 浅色 (`light`) | 用途 | 对比度（dark / light，对 surface-1） |
|---|---|---|---|---|
| `--sg-canvas` (`--color-bg`) | `#010102` | `#ffffff` | 全局画布 | — |
| `--sg-surface` / `-surface-1` | `#0f1011` | `#f5f6f6` | 卡片 / 面板 / 表格面 | — |
| `--sg-surface-raised` / `-surface-2` | `#141516` | `#f6f7f7` | 抬升 / 悬停卡 / 选中态 | — |
| `--sg-surface-muted` / `-surface-3` | `#18191a` | `#f0f1f1` | 悬停填充 / sub-nav / 深色菜单 | — |
| `--sg-surface-4` | `#191a1b` | `#e9eaeb` | 最深抬升面 / 下沉区 | — |
| `--sg-line` / `-hairline` | `#23252a` | `#e6e6e8` | 常规分隔线 / 边框 | — |
| `--sg-line-strong` / `-hairline-strong` | `#34343a` | `#d5d6d9` | 强调边框 / 输入聚焦边 | — |
| `--sg-line-tertiary` / `-hairline-tertiary` | `#3e3e44` | `#c4c6cc` | 嵌套表面三级边框 | — |
| `--sg-ink` | `#f7f8f8` | `#0e0e10` | 主文字 | 17.9 / 17.8 |
| `--sg-ink-secondary` (Linear ink-muted) | `#d0d6e0` | `#4b4e57` | 次级文字 / 正文次色 | 13.0 / 7.7 |
| `--sg-ink-muted` (Linear ink-subtle) | `#8a8f98` | `#63666f` | Metadata / 表头 / 弱提示 | 5.86 / 5.30 |
| `--sg-ink-subtle`（AA 校准） | `#7a7f88` | `#6b6f7a` | ID / 来源 / 极弱提示 | 4.73 / 4.64 |
| `--sg-ink-tertiary`（Linear 原值，仅装饰） | `#62666d` | `#9a9da6` | 空值占位 / 分隔符（**不作正文**，低于 4.5:1） | 3.30 / 2.50 |
| `--sg-accent`（文字 / 链接 / 焦点环基色） | `#6b77e0` | `#3f4ab8` | 链接 / 强调文字 / 图标 | 4.89 / 6.73 |
| `--sg-accent-solid`（实心 CTA 底） | `#5e6ad2` | `#5e6ad2` | 主按钮 / 选中实心块（Linear primary 原值） | 白字 4.70 / 4.70 |
| `--sg-accent-hover` | `#4c57c4`（Item 133 AA 校准） | `#4c57c4` | 悬停（两主题均 AA 安全值，白字 6.06） | 白字 6.06 / 白字 6.06 |
| `--sg-accent-pressed` | `#5e69d1` | `#3a44a0` | 主按钮 pressed / 焦点 tint | 白字 4.75 / 8.35 |
| `--sg-on-primary` | `#ffffff` | `#ffffff` | 实心强调底上的文字 | — |
| `--sg-status-success` | `#27a644`（Linear） | `#147d3a` | 成功 | 6.01 / 4.82 |
| `--sg-status-warning` | `#f5b944` | `#8f6000` | 警告 | 10.80 / 5.05 |
| `--sg-status-danger` | `#f2555a` | `#cf222e` | 危险 / 错误 | 5.64 / 4.95 |
| `--sg-status-info` | `#4ea7fc` | `#1a6ac0` | 信息 | 7.49 / 5.02 |
| `--sg-status-neutral` / `-muted` | `#8a8f98` | `#63666f` | 中性态 / 弱态 | 5.86 / 5.30 |

**AA 校准规则（落库值 = 表值）**

1. 正文 / 次级 / 元信息文字对 `canvas` 与 `surface-1` 均 ≥ 4.5:1；实心强调底上文字 ≥ 4.5:1。
2. Linear 原值里**低对比**的几项不改色，而是**限用**：`#62666d` / `#9a9da6`（Linear ink-tertiary，3.30 / 2.50）仅用于空值占位、分隔符类装饰，登记者为 `--sg-ink-tertiary`，**不得**用作正文 / 表头 / 按钮文字。
3. **强调色两主题均拆两只 token**（实心 CTA = Linear primary `#5e6ad2`；文字/链接/焦点环 = 各主题 AA 校准 variant）：
   - 浅色：`--sg-accent = #3f4ab8`（白底 7.28 / surface-1 6.73；Linear primary `#5e6ad2` 在 `surface-1 #f5f6f6` 仅 4.34 低于 4.5），`--sg-accent-solid = #5e6ad2` + hover `#4c57c4` + pressed `#3a44a0`（均白字 ≥ 4.5）。
   - 深色：`--sg-accent = #6b77e0`（同色相提亮，surface-1 4.89；Linear primary `#5e6ad2` 在 `#0f1011` 仅 4.05 低于 4.5），`--sg-accent-solid = #5e6ad2`（白字 4.70）+ hover `#4c57c4`（Item 133 AA 安全值：白字 6.06）+ pressed `#5e69d1`。
4. 浅色语义色按 Linear 同色相降明度至 AA：success `#27a644`→`#147d3a`（hue 141）；danger `#e5484d`→`#cf222e`（hue 356）；warning `#f5b944`→`#8f6000`（hue 40）；info `#4ea7fc`→`#1a6ac0`（hue 215）。深色直接用 Linear 色相值（均 ≥ 5.6:1）。
5. **深色 CTA hover 已 AA 校准（Item 133 拍板 P2-6 ②）**：深色 `--sg-accent-hover` 由 Linear 原值 `#828fff`（配白字 2.87:1）改为 `#4c57c4`（白字 6.06:1 ≥ 4.5）；两主题 hover 同值。Linear 原值登记为历史值，不再使用。

### 8.2 新旧配色对照表（旧 shiguang → Linear，Item 123）

| Token | 旧 light | 新 light | 旧 dark | 新 dark |
|---|---|---|---|---|
| canvas / bg | `#f7f7f5` | `#ffffff` | `#111111` | `#010102` |
| surface-1 | `#ffffff` | `#f5f6f6` | `#191919` | `#0f1011` |
| surface-2 | `#ffffff` | `#f6f7f7` | `#222222` | `#141516` |
| surface-3 | `#f1f1ef` | `#f0f1f1` | `#2a2a2a` | `#18191a` |
| surface-4 | `#ecece8` | `#e9eaeb` | `#313131` | `#191a1b` |
| hairline | `#e6e6e2` | `#e6e6e8` | `#303030` | `#23252a` |
| hairline-strong | `#d5d5d0` | `#d5d6d9` | `#414141` | `#34343a` |
| hairline-tertiary | `#c4c4be` | `#c4c6cc` | `#4c4c4c` | `#3e3e44` |
| ink（主文字） | `#222222` | `#0e0e10` | `#e8e8e8` | `#f7f8f8` |
| ink-secondary | `#666666` | `#4b4e57` | `#a0a0a0` | `#d0d6e0` |
| ink-muted | `#6e6e6e` | `#63666f` | `#8a8a8a` | `#8a8f98` |
| ink-subtle | `#717171` | `#6b6f7a` | `#858585` | `#7a7f88` |
| ink-tertiary（新） | — | `#9a9da6` | — | `#62666d` |
| accent（文字） | `#96681f` | `#3f4ab8` | `#e7b45d` | `#6b77e0` |
| accent-solid | `#96681f` | `#5e6ad2` | `#e7b45d` | `#5e6ad2` |
| accent-hover | `#7e5619` | `#4c57c4` | `#f2c377` | `#4c57c4`（Item 133 AA） |
| accent-pressed | `#6b4a15` | `#3a44a0` | `#c99b4c` | `#5e69d1` |
| on-primary | `#ffffff` | `#ffffff` | `#0f0f0f`（深字） | `#ffffff` |
| success | `#1f7a4d` | `#147d3a` | `#55c58a` | `#27a644` |
| warning | `#9c620e` | `#8f6000` | `#e8aa4d` | `#f5b944` |
| danger | `#c4454d` | `#cf222e` | `#e36b72` | `#f2555a` |
| info | `#247498` | `#1a6ac0` | `#63b9e8` | `#4ea7fc` |
| neutral / muted | `#666666` | `#63666f` | `#a0a0a0` | `#8a8f98` |

> 深色 CTA 文字从旧「暗字（`dark:text-slate-950`）」改为 **on-primary `#ffffff`**（Linear 口径）；会仓 46 处 `dark:text-slate-950` 覆盖已清除。

### 8.3 新增的语义 token（v2.0 / v2.1）`[L][M]`

| Token | 值 | 说明 |
| --- | --- | --- |
| `--sg-surface-1` / `-2` / `-3` / `-4` | 见 §9 表面阶梯 | Tailwind：`bg-surface-1..4` |
| `--sg-hairline` / `--sg-hairline-strong` / `--sg-hairline-tertiary` | 见 §9 hairline 三级 | Tailwind：`border-hairline` 等 |
| `--sg-focus-ring` | `color-mix(in srgb, var(--sg-accent) 50%, transparent)` | 焦点环颜色（2px，50% 不透明度） |
| `--sg-focus-ring-width` | `2px` | 焦点环宽度 |
| `--sg-focus-ring-offset` | `1px` | 焦点环外偏移 |
| `--sg-shadow-focus` | `0 0 0 2px var(--sg-focus-ring)` | 需要 `box-shadow` 形态时的统一焦点环 |
| `--sg-elevated-highlight` | 深色 `inset 0 1px 0 rgba(255,255,255,0.04)`；浅色 `none` | 抬升面板的**可选**顶部 1px 高光 |
| `--sg-accent-pressed` | light `#3a44a0` / dark `#5e69d1` | 主按钮 pressed |
| `--sg-on-primary`（新） | `#ffffff`（两主题同值） | 实心强调底上的文字 |
| `--sg-ink-tertiary`（新） | light `#9a9da6` / dark `#62666d` | Linear ink-tertiary（仅装饰 / 空值占位，不作正文） |

---

## 9. 层级与深度（Elevation）`[L]`

### 9.1 四层表面阶梯（Surface Ladder）

Linear：`canvas → surface-1 → surface-2 → surface-3 → surface-4`，深度由表面阶梯 + hairline 承担，几乎不用阴影。拾光 v2.1 直接采用 **Linear 调色板**（深色原值；浅色 inverse 派生）：

| 阶梯 | 深色 | 浅色 | 落库别名 | 用途 |
| --- | --- | --- | --- | --- |
| `canvas` | `#010102` | `#ffffff` | `--sg-canvas` | 页面底色（Anchor surface） |
| `surface-1` | `#0f1011` | `#f5f6f6` | `--sg-surface` / `--sg-surface-1` | 卡片 / 面板 / 表格 / 单行输入面 |
| `surface-2` | `#141516` | `#f6f7f7` | `--sg-surface-raised` / `--sg-surface-2` | 悬浮抬升卡 / 悬停卡 / 选中态表面 / 内联代码块 |
| `surface-3` | `#18191a` | `#f0f1f1` | `--sg-surface-muted` / `--sg-surface-3` | 悬停填充 / sub-nav / 下拉菜单 / 分组头 |
| `surface-4` | `#191a1b` | `#e9eaeb` | `--sg-surface-deep` / `--sg-surface-4` | 最深抬升面：嵌套面板、下沉区（罕见） |

**映射与补齐（`[M]`）**：v1.1 只有 `surface / surface-raised / surface-hover` 三档，v2.0 保留原变量名（向后兼容）并登记为阶梯 1/2/3 级，新增 `surface-4` 补档。
**浅色主题的特殊性（Linear inverse）**：白画布 `#ffffff` 上，`surface-1/2` 走浅灰（`#f5f6f6` / `#f6f7f7`）—— **浅色下抬升 = 变灰**（与 Linear inverse 思路一致）；`surface-3/4` 再深一档承担悬停与下沉面；菜单/popover 仍取白面（`--sg-surface-menu`）+ hairline-strong + 投影。

**层级模型（Elevation Levels）**

| Level | 处理 | 用途 |
| --- | --- | --- |
| 0（flat） | 无表面、无边框 | 正文、页标题、页脚 |
| 1（surface-1 lift） | `surface-1` 背景 + 1px `hairline` | 默认卡片、表格、面板、输入框 |
| 2（surface-2 lift） | `surface-2` 背景 + 1px `hairline-strong` +（可选）`--sg-elevated-highlight` | 选中/悬停/推荐卡片、抬升卡 |
| 3（surface-3 lift） | `surface-3` 背景 + `hairline` | sub-nav、下拉菜单、popover 面板 |
| 4（focus ring） | 2px `--sg-focus-ring`（accent 50%） | 输入 / 按钮 / 可聚焦卡片 |
| 浮层（overlay） | `surface-3`/`surface-1` + `--sg-shadow-popover` | 弹窗、抽屉、菜单、Toast（唯一使用投影的场景） |

**规则**：① 不跳档（从 canvas 直接到 surface-3）；② 抬升优先「换表面档 + 描边」，`box-shadow` 只用于浮层；③ Linear 的「顶部 1px 高光」作为**可选**细节（`--sg-elevated-highlight`），只在深色抬升面使用，浅色为 `none`；④ 不做渐变、不做 spotlight 光斑卡。

### 9.2 hairline 三级边框 `[L]`

Linear：`hairline` / `hairline-strong` / `hairline-tertiary`，1px，负责全部层级分隔。拾光映射：

| Linear | 拾光 token | 深色 | 浅色 | 语义 / 用途 |
| --- | --- | --- | --- | --- |
| `hairline` | `--sg-hairline`（= `--sg-line`） | `#23252a` | `#e6e6e8` | 常规分隔线、卡片边框、表格线 |
| `hairline-strong` | `--sg-hairline-strong`（= `--sg-line-strong`） | `#34343a` | `#d5d6d9` | 强调边框、引用线、输入聚焦边、悬停边框 |
| `hairline-tertiary` | `--sg-hairline-tertiary`（新增 `--sg-line-tertiary`） | `#3e3e44` | `#c4c6cc` | 嵌套表面 / 三级分隔（面板内子区） |

规则：① 边框一律 `1px solid`；② 一张卡片内最多两级边框（外 `hairline`，内 `hairline-tertiary`）；③ 不用 `border-2` 做层级，强调靠颜色档位；④ 焦点环不算边框（用 `outline` / `box-shadow` 环，不占布局）。

### 9.3 焦点环 `[L]`

| 属性 | 值 |
| --- | --- |
| 颜色 | `--sg-focus-ring` = accent 50% 不透明度 |
| 宽度 | `2px` |
| 偏移 | `1px`（`outline-offset`；`box-shadow` 形态下不偏移） |
| 适用 | 输入框（`focus` / `focus-within`）、按钮与可交互控件（`focus-visible`）、可聚焦卡片（`focus-visible`） |
| 不适用 | 鼠标点击产生的 `:focus`（仅 `:focus-visible` 显示；输入框例外，输入框聚焦即显示） |
| 禁止 | 移除 outline 而不提供替代环；把焦点环做成边框变色（必须保留 2px 环的可见形态） |

落库：全局 base 规则已兜底 `:focus-visible { outline: 2px solid var(--sg-focus-ring); outline-offset: 1px; }`，需要 `box-shadow` 环（与圆角贴合）的控件用 `--sg-shadow-focus`；`.sg-focus-ring` / `.sg-focus-ring-inset` 为工具类。

---

## 10. 组件规范（Component Token 目录）`[L][M]`

> 组织方式借用 Linear 的 `components:` front-matter token 目录（「一个组件一条 token 记录 + 状态拆成独立条目」），**数值全部落到 shiguang 调色板与 28/32/34 高度档**。

### 10.1 按钮（Buttons）

| Token | 背景 | 文字 | 边框 | 字号/字重 | 圆角 | 尺寸 |
| --- | --- | --- | --- | --- | --- | --- |
| `button-primary` | `accent-solid`（`#5e6ad2`，两主题同值） | `on-primary` `#ffffff` | 无 | **14 / 500** | md 8 | 主操作 34 · 左右 12（`px-3`） |
| `button-primary-hover` | `accent-hover`（light `#4c57c4` / dark `#4c57c4`，Item 133 AA） | 同上 | 无 | 14 / 500 | md 8 | — |
| `button-primary-pressed` | `accent-pressed`（light `#3a44a0` / dark `#5e69d1`） | 同上 | 无 | 14 / 500 | md 8 | `:active` |
| `button-primary-focus` | 同 primary | 同上 | 无 | — | md 8 | 2px `--sg-focus-ring` + offset 1 |
| `button-secondary` | `surface-1` | `ink-secondary` | 1px `hairline` | 14 / 500 | md 8 | 常规 32 · 左右 10（`px-2.5`） |
| `button-secondary-hover` | `surface-3` | `ink` | 1px `hairline-strong` | 14 / 500 | md 8 | — |
| `button-secondary-pressed` | `surface-4` | `ink` | 1px `hairline-strong` | 14 / 500 | md 8 | `:active` |
| `button-tertiary` | 透明（`canvas`） | `ink-secondary` | 无 | 14 / 500 | md 8 | 常规 32 · 左右 10 |
| `button-tertiary-hover` | `surface-3` | `ink` | 无 | 14 / 500 | md 8 | — |
| `button-tertiary-pressed` | `surface-4` | `ink` | 无 | 14 / 500 | md 8 | `:active` |
| `button-small` | 同对应变体 | — | — | **12 / 400–500**（label 档） | md 8 | 小按钮 28 · 左右 8（`px-2`） |
| `button-danger` | 透明 | `status-danger` | 无 | 14 / 500 | md 8 | hover 背景 `status-danger` 10% |

- `[M]` Linear `button` 14/500 + `padding 8px 14px` → 拾光 **14/500**（v2.1 起与 Linear 同档）+ `--control-height-sm/md/lg`（28/32/34）+ 左右 8/10/12；垂直内边距由高度与 `items-center` 承担（不写 `py`）。
- `[S]` 禁止把主 CTA 做成 pill（圆角固定 `md 8px`）；禁止 hover 用大面积透明度变化（用表面档切换）。
- `[L]` 状态三态齐全：hover（表面/强调色亮一档）、pressed（暗一档）、focus（2px accent 50% 环）。disabled：`opacity 40%` + `cursor-not-allowed`。

### 10.2 文本输入（Text Input）

| Token | 属性 |
| --- | --- |
| `text-input` | 背景 `surface-1`；文字 `ink`；占位 `ink-muted`；边框 1px `hairline`；圆角 `md 8`；字号 **14**；左右内边距 12（`px-3`，工具条内紧凑态 10）；单行高度 `34px`（`--control-height-lg`）；垂直内边距 8（由高度居中实现） |
| `text-input-hover` | 边框 `hairline-strong` |
| `text-input-focused` | 背景保持 `surface-1`；边框 `hairline-strong`（+ accent 边）；**2px `--sg-focus-ring`**（`--sg-shadow-focus`） |
| `text-input-invalid` | 边框 `status-danger`；焦点环 color 换 `status-danger` 50% |
| `text-input-multiline` | AI / 多模态输入区 14/400（= 正文档），最小高 `88px`；文本域 14/24（手机输入 16 平台例外见 §12） |

- `[L]` 并入了 Linear 的 `padding 8px 12px`、focused 保持同一表面（不换底，只加环）+ 2px accent 50% 环。
- `[M]` Linear `body 16` → **14 正文档**（v2.1 起正文基准 14）；高度由 `--control-height-lg 34` 固定。

### 10.3 Pill toggle / Tab `[L]`

| Token | 背景 | 文字 | 圆角 | 尺寸 |
| --- | --- | --- | --- | --- |
| `pill-toggle-default` | 透明（`canvas`） | `ink-muted` | pill 999 | 高 32（小档 28）· 左右 12 · 14/500 |
| `pill-toggle-hover` | `surface-3` | `ink` | pill 999 | — |
| `pill-toggle-selected` | **`surface-2` 表面抬升**（+ 1px `hairline`） | `ink` | pill 999 | — |
| `tab-default` | 透明 | `ink-muted` | sm 6 | 常规按钮档 32 · 左右 10 |
| `tab-selected` | `surface-2` 抬升 + 1px `hairline` | `ink` | sm 6 | 同上 |

- `[L]` 「selected = 表面抬升（surface-2 + ink 文字）」取代 v1.1 的 `accent-soft + accent 文字` 选中态；强调色留给主 CTA / 焦点 / 链接。
- 例外 `[S]`：分段控件（`.sg-segment` 手机紧凑档）保持 32 视觉 / 40 热区、14/500 文案。

### 10.4 status-badge（状态徽标）

| 属性 | 值 |
| --- | --- |
| 形状 | pill（`999px`） |
| 内边距 | **`2px 8px`** `[L]` |
| 文字 | **12 / 600**（§5 Badge 档；Owner 2026-12-31：11 只留给 tag 胶囊/装饰/角标） |
| 背景 / 边框 / 文字 | 语义色淡底（10–12%）+ 语义色 40% 边框 + 语义色文字；neutral 走 `surface-3` + `ink-secondary` |
| 图标 | 可选前置 12px 图标或状态点，与文字间距 4px |
| 表格内窄版（`StatusCell`） | 色点 + 文字 **12/500**（`text-meta font-medium`），无边框无胶囊 |

### 10.5 卡片与容器（Cards & Containers）

| Token | 背景 | 边框 | 圆角 | 内边距 | 备注 |
| --- | --- | --- | --- | --- | --- |
| `card` | `surface-1` | 1px `hairline` | lg 12 | 12（紧凑，`--sg-card-pad`） | 应用内默认卡 |
| `card-featured` | `surface-2` | 1px `hairline-strong` | lg 12 | 12 | 推荐 / 选中 / 悬停抬升（+ 可选顶部高光） |
| `panel` | `surface-1` | 1px `hairline` | xl 16 | 24 | 详情面板 / 弹窗 / 抽屉内容区 |
| `feature-card`（营销） | `surface-1` | 1px `hairline` | lg 12 | 24 | 落地页特性卡 `[L]` |
| `screenshot-card`（营销） | `surface-1` | 1px `hairline` | xl 16 | 24 | 产品截图面板 `[L]` |
| `cta-banner`（营销） | `surface-1` | 1px `hairline` | lg 12 | 48 | 落地页结尾 CTA `[L]` |
| `menu-panel`（菜单 / popover） | `surface-3` | 1px `hairline` | lg 12 | 6（`p-1.5`） | 配 `--sg-shadow-popover` |
| `dialog` | `surface-1` | 1px `hairline` | xl 16 | 头部 12/16 · 正文 12/16 | 加 `--sg-shadow-popover` |
| `sheet`（手机底部 Sheet） | `surface-1` | 1px `hairline` | xl 16 顶部 | — | 加 `--sg-shadow-sheet` |

### 10.6 导航条（Navigation）

| Token | 属性 |
| --- | --- |
| `top-nav` `[M]` | 桌面应用顶栏：高 **56px**（Linear top-nav 56px 同值），背景 `canvas`（移动端导航条 `.sg-material` 半透明材质 + `hairline` 底边），文字 **14/400**；分区：左（品牌 / 返回）、中（页面标题 / 视图切换）、右（操作区） |
| `sidebar` `[S]` | 左侧导航：宽度见 §27（折叠 rail **64** 恒定 / 展开默认 **216**、可拖 180–340，`--sg-detail-drawer-w` 与侧栏宽度不联动），项高 **44**（触控同 44，v3.0 修正原 32 与实际不符）、项文字 14/500、选中项 `surface-2` 抬升 + `ink` + 左侧 2px accent 竖条；折叠 hover 展开覆盖层**不透明**且垂直位不变（§27.2） |
| `mobile-tab-bar` `[S]` | 底部 4 Tab：文案 **12/17**（label 档）+ 数字徽标 10/14（装饰档）；高度 `2.5625rem + safe-area` |
| `footer` `[L]` | 仅落地页：`canvas` 背景 + `ink-subtle` caption 文字，`padding 64px 32px` |

### 10.7 其它既有组件 `[S]`

- **Tooltip**：`surface-3` 底 + `hairline` 边框 + **12/400**，最大宽 260px，配 `--sg-shadow-popover`。
- **Toast**：`surface-1` 底 + `hairline` + `lg 12` 圆角，**12/17** 说明文字。
- **日历模块**：见 `src/features/GlobalCalendarView.tsx` 与 `docs/design/ui-item118-acceptance.md` / `docs/design/ui-item124-acceptance.md` / `docs/design/ui-item125-acceptance.md`（左主右辅**让位**舞台 + 月历边界卡 + 右侧 320px 当日面板：默认不展开、点击日期才滑出；**Item 125 二次修订（Owner 验收方案 A）**：移除工具栏右上角对象图例排、留白与边界（卡内 12px / 格内 6-4px / 格子间距 4px）、面板展开**让位收缩**（网格让出 320px + 12px 间距，7 列全部可见、零遮挡、无横向滚动、不换行；关闭恢复原宽；窄格按实测宽度收纳图标 + 角标进布局流 + 隐藏农历）、矮/窄视口不重叠（图标行布局成员 + 阈值隐藏）、数字档位 18/600 起；日期数字**圆形选中标识** 28px：选中 = 实心 accent 圆（`bg-accent-solid`），今天未选中 = 柔圆（`bg-accent-soft` + `text-accent`），hover 轻圆底 `surface-muted`，focus 2px accent 50% 环 `--sg-shadow-focus`）；规范细节见 §10.9（Item 124）+ §10.10（Item 125）。

### 10.8 右侧栏统一约定（v2.1 · 覆盖 8 类对象侧栏 + 日历右栏）`[S][M]`

> Owner 2026-12-31（Item 123）：「右侧栏那些有没有统一，比如对齐方式，有些很拥挤」。
> 单一实现：`src/components/shared/DetailPanel.tsx`（`DetailPanelBody / Section / Prop / StickyFooter / Actions / TitleField`）+ `src/index.css` 的 `--sg-detail-*` token 段。对象侧栏（待办/日程/账单/联系人/自定义/任务/灵感/媒体）与日历右栏（`CalendarDayPanel`）**共用同一套** `DetailPanelBody` 与 token，不得自写 label 宽 / 行高 / 内边距。

| 项 | 桌面（≥768px） | 手机 Sheet（<768px） | token |
| --- | --- | --- | --- |
| 面板内边距 | 16 | 12 | `--sg-detail-panel-pad` |
| 分组（section）间距 | 24 | 12 | `--sg-detail-panel-gap` |
| 分组内元素间距 | 8 | 8 | `.sg-detail-section { gap: 8 }` |
| 分组标题 | **12 / 17** / 600 / 大写 / +0.02em / `ink-muted` | 同 | `.sg-detail-section__title` |
| 分组分隔线 | `1px hairline` + `padding-top 8` | 同 | `.sg-detail-section--divided` |
| 字段行（row 布局） | label 列 **76px** + gap 8 + value `minmax(0,1fr)`；行最小高 **32px**；padding **4px 8px**；行间 `hairline` 60% | label 列 **68px**；行最小高 **40px** | `--sg-detail-prop-label-w` / `--sg-detail-row-min-h` |
| 字段基线 | label **`padding-top: 4px`**（与值列 14/24 同基线）；`overflow-wrap: anywhere` 长标签换行不骨折 | 同 | `.sg-detail-prop__label` |
| 字段 hover | 整行 `surface-muted 62%` 浅底 + 圆角 4 | 同 | `.sg-detail-prop:hover` |
| label 字阶 | **12 / 17** / 500 / `ink-muted` | 同 | `.sg-detail-prop__label` |
| value 字阶 | **14 / 24** / `ink`；`min-width:0` + `overflow-wrap: anywhere`；数值/日期同 14 `tabular-nums` | 输入控件 16/24 平台例外 | `.sg-detail-prop__value` |
| 两列并排短字段 | **v3.0（§23.4）**：面板宽 `≥ 520px`（`--sg-detail-two-col-min: 520px`）时短字段可两列并排 `grid repeat(2, minmax(0,1fr))` + column-gap **12**，**每列仍为 label 左置 76 / value 14/24、行 min-h 32**（废除旧「label 上置 + row-gap 4」的 stack 行）；**默认宽 400px = 单列 label 左置 76**，`data-detail-panel-narrow` 只标记宽度状态，**不再切 stack** | 单列（label 左置 68 / 行 40） | `.sg-detail-prop-grid` / `--sg-detail-two-col-min` |
| 长文本（描述/正文） | 固定 4 行高度 + 内部滚动（`--sg-detail-textarea-h` = 24×4+12 = 108），`resize: none`；阅读档 14/24 | 16/24 输入例外；同一高度 token | `[data-object-detail-drawer] .sg-detail-prop textarea` |
| 标题 | 16/24/600 最多 2 行截断 + `title` 全量；点击进入单行输入编辑 | 16/24/600（手机同 16 档） | `.sg-detail-panel__title` / `--read` |
| 按钮 | 次/幽灵/危险：高 ≥30、左右 10、**12/17/500**、间距 8；主 CTA：`accent-solid` + `on-primary`、14/500、仅一个 | 触控 ≥40 | `.sg-detail-btn` / `--primary` |
| 顶栏操作 | 三图标固定（元数据 / AI 整理 / 删除），30×30、gap 4、hover `surface-muted` | 同（触控热区 ≥40） | `.sg-detail-icon-btn` |
| 参与者 / 成员 chips | 行内出 gap 6、纵向 gap 6、单行优先不断词；溢出截断保留 `title` | 同 | `.sg-detail-chip-row` |
| 按钮组 | 次 / 幽灵 / 危险混排间距 **8**、等高对齐、可换行 | 同 | `.sg-detail-btn-row` |
| 焦点环 | 输入/按钮/可焦点块统一 **2px accent 50%**（`--sg-shadow-focus`） | 同 | `.sg-detail-*:focus-visible` |

**字段顺序固定**：标题 → 短字段（状态/优先级/日期/金额/分类…）→ 长字段（描述/议程/备注）→ 关联（参与者/子任务/产物）→ 元数据 → 危险区；系统字段（采集时间/回看时间）排用户填写字段之后。**v3.0：字段顺序可拖拽修改**（Notion 风格，见 §23.5），默认顺序即上述规则，用户拖拽结果持久化并覆盖默认。

> **v3.0（Item 132）本章的下列条目由 §23 取代**（其余全部保留）：
> ① 「两列并排短字段」阈值 **460 → 520**，且两列**仍为 label 左置**（不再 label 上置、不再有 stack 行）；
> ② 默认 400px 面板 = **单列 label 左置 76 列**（`data-detail-panel-narrow` 不再切 stack）；
> ③ 覆盖对象清单 **8 类 → 9 类**（待办/日程/账单/联系人/自定义/任务/灵感/媒体/笔记 + 日历右栏）；
> ④ 新增**字段行拖拽排序**（手柄 / 实时落位指示线 / 持久化）。
> `label 列 76px / 行 32`（桌面）与 `68 / 40`（手机）数值不变。
**日历右栏**（`CalendarDayPanel`）：**Item 128 起外壳与排版完整并入本节**——复用 `DetailScaffold`（44px 顶栏 + `✕ 关闭` / `← 返回X` + 唯一滚动容器）与 `DetailPanelBody / DetailPanelSection`，宽度与对象侧栏**共享同一宽度偏好** `--sg-detail-drawer-w`（默认 400px、`shiguang_detail_panel_width`、`DetailPanelResizeHandle` 拖拽 / 双击复原 / 键盘 ←→），面板内边距 16、分组间距 24、标题 16/24/600、分组标题 12/17/600 大写、条目 14/500 + meta 12/400 tabular、hairline 60% 行分隔与整行 hover 全部走本节取值（细则与实测见 §10.11）；**不改** `GlobalCalendarView.tsx` / `calendar/*` 的点击与展开逻辑（item 124）。

---

---

### 10.9 日历右侧详情面板与选中日期标识（Item 124）`[S]`

> 权威来源：Owner 反馈（「日历右侧弹窗不默认展开，只有当点击后才会弹出，选中的日期是对数字圆形标识」）。
> 本节为日历交互/视觉的**规范先行**口径（先落库本节，再对齐代码）；验收报告见 `docs/design/ui-item124-acceptance.md`，验收脚本 `scripts/verify-item124-cdp.mjs`，回归测试 `src/utils/uiItem124.test.ts`。
> **v3.0（Item 132）**：本节 + §10.10 + §10.11 的几何与交互仍为基线；定稿口径与新增交互（图例移除确认 · 右栏与对象侧栏完全同一组件 · 右键 / 键盘 · 移动 Sheet · 跨月关闭）汇总在 **§25**。

**A. 右侧详情面板：默认不展开、点击才弹出**

| 项 | 规范 |
| --- | --- |
| 默认态 | 进入日历时**不显示**右侧当日面板：`selectedKey = null`（不再默认选中今天），面板槽位 `data-calendar-panel-slot` 为 `flex-basis/width: 0`，月历独占 `1fr`（1440×900 实测网格 1280px，无页面滚动 / 无横向溢出） |
| 展开触发 | 点击某日期（整格热区）→ 面板滑出并显示该日全部对象；点击格内对象类型图标 → 面板弹出 + 该类型筛选；周视图事件块 / 图例条目 → 面板弹出并直接进入该对象二级详情 |
| 面板形态 | 桌面右侧滑出面板，**宽度与对象侧栏同源（Item 128）**：`--sg-calendar-day-panel-w: min(var(--sg-detail-drawer-w), 40vw)`（默认 400px、与对象侧栏共享 `shiguang_detail_panel_width` / `DetailPanelResizeHandle`；<1024 视口按 40vw 夹持；取代旧固定 320px），复用 `CalendarDayPanel` 常驻样式（`.sg-calendar__panel`）；槽位 180ms 平滑让位（`flex-basis` 0 → 面板宽 + 12px 间距），面板本体不被压缩；月历/周视图同步**让位收缩**（Owner 验收方案 A，见 §10.10 C / §10.11）→ 不遮住任何日期列；`prefers-reduced-motion` 下关闭过渡/动效 |
| 关闭方式 | ① 面板头部明确关闭按钮（`data-calendar-detail-close`，**Item 128 起与对象侧栏同一 44px 顶栏**：左置「✕ 关闭」`data-detail-close`）；② 点主视图空白区域（`data-calendar-main` 的 `onClick`，日期格 / 按钮 / 链接 / 当日清单豁免；不用 document 级监听，编辑失焦先提交不丢数据）；③ `Esc`（document 级 keydown；二级详情内 Esc 由 `DetailScaffold` 返回当日列表，可见弹层 `[role="dialog"]` 自行处理 Esc） |
| 关闭结果 | 清除选中态 + 类型筛选 + 二级详情，面板卸载，槽位回 0 宽，月历回满宽（1280px） |
| 切换日期 | 面板展开时点其它日期 → 选中圈迁移 + 面板内容切为新日期（列表层级，重置类型筛选与二级详情） |
| 跨月处理 | 切月后若选中日**不属于当前月** → 面板自动关闭并清除选中态（不再回落选中新月份 1 号）；无选中日切换月/周档位不移动光标；「今天」按钮仍可跳转到今天并选中（面板弹出） |
| 面板内容 | 沿用 Item 118 / 125 / **128**：44px 顶栏（`DetailScaffold`：列表层级 `✕ 关闭`、二级详情 `← 返回X`）；正文 = 日期标题 `{M} 月 {D} 日 · 周X`（16/24/600，`sg-detail-panel__title`）+ 休/班标识 + 农历摘要（12/17，`sg-detail-panel__meta`）+ 按对象类型分组当日列表（`DetailPanelSection`：12/17/600 大写分组标题 + 14px 图标 + 计数；条目 14/500 + meta 12/400 tabular、hairline 60% 行分隔）+ 空态（14/400）+ 类型筛选条（`当日全部` 走 `sg-detail-btn--ghost`）；点条目 → 面板内二级详情（可返回，主视图留在日历）。详见 §10.11 B |
| 移动端 | 保持既有降级：不渲染右侧面板/槽位，点日期弹底部 `MobileSheet` 当日清单（不新增常驻面板） |

**B. 选中日期：圆形标识**

| 状态 | 视觉 | token（不写死色值，随全局主题 / Item 123 配色自动跟随） |
| --- | --- | --- |
| 选中 | 日期数字外**28px 正圆**（`h-7 w-7 rounded-full`，数字垂直水平居中），不再是整格圆角描边方框 | 实心圆 `bg-accent-solid`（`--sg-accent-solid`）+ 反色前景 `text-white dark:text-slate-950` |
| 今天（未选中） | **柔圆** 28px（与选中实心圆区分、不冲突） | `bg-accent-soft`（`--sg-accent-soft`）+ `text-accent` |
| 未选中 | 正常日期数字（16/600/1.2，`.sg-calendar__daynum`） | `text-ink` |
| hover | 日期数字轻微圆底（不是整格换底/描边） | `group-hover:bg-surface-muted`（`--sg-surface-muted`） |
| focus-visible | 日期数字圆上 **2px accent 50% 焦点环** | `box-shadow: var(--sg-shadow-focus)` = `0 0 0 var(--sg-focus-ring-width) var(--sg-focus-ring)` |
| 移动端紧凑格 | 选中 = 20px 实心 accent 正圆；今天未选中 = 20px 柔圆（带休/班角标时回落 accent 数字，避免挤格） | 同上语义 token |
| 其余格子结构 | 不变：右上角休/班角标、日期数字 16/600、农历/节日 11/400 单行、底部仅对象类型图标组（溢出 `+`、悬浮预览） | 见 Item 118 / `.sg-calendar__*` |
| 键盘可达 | 日期热区为原生 `<button>`（`data-calendar-date`）：Tab 可达、Enter/Space 选中、`aria-pressed={isSelected}`，`data-calendar-selected` / `data-calendar-daynum-state`（`selected`/`today`/`idle`）供验收采集 | — |

**C. 几何与一屏约束**：面板展开/关闭两种状态均保持桌面一屏不滚动（`main overflow-hidden`，`scrollH === clientH`）、无横向溢出；5 行月与 6 行月网格都占满内容区（`minmax(0,1fr)`）。

---

### 10.10 日历打磨：去图例 · 边界留白 · 面板让位收缩 · 矮视口不重叠 · 数字档位（Item 125）`[S]`

> 权威来源：Owner 反馈（「右上角显示所有对象没有必要」「界面太满，留出边界」「数字字体稍大」「高度调小日期上图标与文字重叠」）+ **Owner 3000 预览验收（2026-12-31，方案 A「让位收缩」定稿）**：「日历面板展开时右侧被遮挡（周六/周日被面板盖住）」→ 明确选择**方案 A：面板展开时月历网格让位收缩出 320px（含间距），7 列全部可见、零遮挡**（取代 Item 125 首版的「叠加 + 被选列遮挡时最小左移」，该叠加方案仅保留历史记录，代码已移除）。
> 本节为**规范先行**口径（先落库本节再对齐代码）；验收报告 `docs/design/ui-item125-acceptance.md`，实测脚本 `scripts/verify-item125-cdp.mjs`，回归测试 `src/utils/uiItem125.test.ts`。
> 说明：本节数字档位按 **Item 123 v2.1 字阶**（正文档 14px；内容档 12/14/16/18/20 + tag 例外 11）登记；若合入时 v2.1 的全局 `--text-*` 尚未落库，日历专属段用 `--fs-14` / `--sg-text-display`(18) / `--sg-text-label`(12) 引用，v2.1 落库后取值不变。

**A. 工具栏：移除右上角对象图例排**

| 项 | 规范 |
| --- | --- |
| 移除 | 工具栏右上角常驻**对象图例排**（9 个对象类型 icon 的 hover/focus 预览入口、`CalendarLegend` / `buildLegendRanges` / `LEGEND_SPECS`，`[data-calendar-legend]`）整体删除，不占常驻空间 |
| 右侧保留 | 仅统计计数（`本月 N 项` / `本周 N 项`，`data-calendar-count`，**12/400 tabular-nums**，`md` 以上显示）；左侧不变：年月标题（16/600/1.35）+ 上/下一月（周）+ 今天 + 月/周切换 |
| 类型筛选回退 | 需要按类型看：① 点日期格内**对象类型图标** → 面板弹出并按该类型筛选（面板内「当日全部」清除）；② 面板内按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`）；③ 周视图事件块 → 面板二级详情。图例原有的「范围条目预览」不再提供（范围条目在月历格子 / 面板内可见） |

**B. 留白与边界**

| 项 | 规范（实现值） |
| --- | --- |
| 页面留白 | 沿用 App 页面内边距（§11.1：1440/1024 32px · 768 24px · 390 12px；上 16 / 下 16）；**不改** App 全局 padding token |
| 月历边界卡（桌面） | 星期表头 + 月网格收进 `data-calendar-surface` 卡片：`rounded-xl`(16) + `hairline` 1px `border-line` + `bg-surface` + **卡内边距 12px**（`md:p-3`）+ `md:overflow-hidden`；手机（`<md`）保持无卡片紧凑布局 |
| 格子间距 | 桌面网格 `gap-1` = **4px**（与星期表头列对齐）；卡内星期表头 ↔ 网格 6px（`md:gap-1.5`） |
| 格内边距（不贴边） | `.sg-calendar__cell`：默认 **6px**（`--sg-space-1-5`）；窄（`max-width:1023px`）或矮（`max-height:700px`）收紧为 **4px**（`--sg-space-1`）；休/班角标 `right-1.5 top-1.5`（6px）与格内边距对齐 |
| 工具栏 ↔ 网格 | `md:gap-3` = **12px**（根容器） |
| 网格 ↔ 面板 | **12px**（面板槽位展开时 `margin-left: var(--sg-space-3)`）：面板左缘与月历边界卡（右缘）之间恒 12px；面板自身 `rounded-lg` + `border-line` + `--sg-shadow-card`，与舞台上下边对齐 |
| 数字对齐 | 格内日期数字 / 农历 / 图标行均 `tabular-nums`（`.sg-calendar` 统一字体上下文不改） |

**C. 面板展开让位收缩（Owner 验收方案 A · 7 列全可见零遮挡）**

| 项 | 规范（实现值） |
| --- | --- |
| 舞台 | `data-calendar-stage`：`flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0`（左主右辅双栏）；无面板时槽位 0 宽 → 月历/周视图独占 `1fr` 满宽 |
| 面板槽位（让位） | `data-calendar-panel-slot`：**flex 成员**（非绝对定位）`flex: 0 0 0; width: 0; margin-left: 0`（闭合，不占位）↔ `[data-open='true'] { flex-basis: var(--sg-calendar-day-panel-w); width: var(--sg-calendar-day-panel-w); margin-left: var(--sg-space-3) 12px }`（展开；**Item 128 起面板宽 = `min(var(--sg-detail-drawer-w), 40vw)`**，默认 400px 取代旧 320px）；180ms 平滑过渡（`flex-basis/width/margin-left`），`prefers-reduced-motion` 关闭过渡/滑入动效；**不再有叠加层 / `--sg-calendar-main-shift` 平移 / `gridShift` 逻辑** |
| 网格让位收缩 | `data-calendar-main` `flex-1 min-w-0` 随槽位展开同步收缩；月历边界卡 + 月网格同宽收缩（`grid-cols-7` 等比变窄）：（Item 125 原值：1440×900 `month-grid` 1254×752 → 922×752、单元格 175.7 → 128.3 宽；**Item 128 换 1120 舞台 + 400 面板后实测见 §10.11 A**：1094×616 → 682×616、单元格 152.8×120 → 94×120） |
| 7 列全部可见 · 零遮挡 | 展开时 7 列全部落在舞台内且与面板**零重叠**（面板恒在网格右侧 12px 外）：1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 实测 `visibleColumns = 7`、`panelOverlapCells = 0`、`noHorizontalOverflow = true` |
| 选中日期始终可见 | 网格内 7 列都在视口内 → 被选日期格天然完整可见（`selectedVsPanelOverlapPx = 0`），无需平移；`shift = 0`（无平移层） |
| 关闭恢复 | 关闭面板（关闭按钮 / 点空白 / Esc）/ 跨月自动关闭 → 槽位回 0 宽 → 网格恢复原宽（1440×900 回 1254×752） |
| 窄格自适应（让位后格子变窄，仍不重叠/不裁切/不换行） | 月历实测日期格**可用内容宽度**（`cell.clientWidth - 左右 padding`）→ 网格挂 `data-calendar-cell-narrow="true"`（`< 72px`：面板展开的 1024×640（≈65px）与 768×800（≈31px））时：① 休/班角标改**布局成员**（文档流顶部一行右对齐，`position: static`）→ 不与日期数字重叠；② 隐藏农历（`.sg-calendar__lunar`）；③ 居中栈去横向 padding（28px 圆形日期数字完整不裁切）。图标行按可用宽度**收纳类型图标**（`sliceSpecGroupsByWidth`：图标 20px/gap 2px（≥1024）或 16px/gap 0（<1024），剩余折叠为 `+`，仅 1 槽位时保留 `+`，连 1 个都放不下则不渲染）→ 不换行、不裁切；28px 圆形选中标识与 18/600 日期数字档不变 |
| 不变项 | 关闭方式、跨月自动关闭、今天按钮选中、二级详情、圆形选中 28px、focus 环、键盘可达与 `aria-pressed` 全部沿用 Item 124；工具栏无图例、边界留白、数字档位沿用 Item 125 其余条目；**面板宽度由 Item 128 统一为 `--sg-detail-drawer-w` 同源（默认 400px，见 §10.11 B）** |

**D. 矮 / 窄视口不重叠**

| 项 | 规范（实现值） |
| --- | --- |
| 结构根治 | 桌面日期格改为**三段纵向 flex**：中部居中栈（`data-calendar-cell-stack`，`flex-1 min-h-0 overflow-hidden`：日期数字圆 28px + 农历）与底部图标行（`data-calendar-cell-icons`，`shrink-0`、固定 **20px** 高、无对象时仍占位）；图标行**不再是绝对定位**（旧 `absolute inset-x-0 bottom-1.5` 已删）→ 文字与图标天然不重叠 |
| 高度阈值（分档） | `max-height:700px`：格内边距 6→4px；`max-height:620px`：隐藏农历（`.sg-calendar__lunar { display:none }`）；`max-height:520px`：隐藏图标行（`.sg-calendar__cell-icons { display:none }`，只留日期数字） |
| 宽度阈值 | `max-width:1023px`：格内边距 6→4px，格子类型图标组收紧（按钮 16px / 图标 12px / 零间距，`max-lg:` 变体）→ 768px 宽格内 4 图标 + `+` 仍完整不裁切 |
| 验收断言 | 每个日期格内 日期数字 / 农历 / 休班角标 / 各类型图标 **两两 overlapPx = 0**，且都完整落在格内（不被裁切）；1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 与 6 行月（2027-05 于 1440×700、1024×640）实测全 0 |
| 一页不滚动 | 上述视口全部 `scrollH === clientH`、无横向溢出；月网格仍 `repeat(rows, minmax(0,1fr))` 占满卡内高度 |
| 面板展开态同验（方案 A） | 上述视口在**面板展开（网格让位收缩）**后同样全格扫描：`maxOverlapPx = 0`、`clippedParts = 0`、`visibleColumns = 7`、`panelOverlapCells = 0`；6 行月（2027-05）在 1440×700 / 1024×640 默认与展开态均全 0 |

**E. 数字档位（v2.1 字阶，日历专属）**

| 元素 | 字号 / 字重 / 行高 | token（`src/index.css` `.sg-calendar__*`） |
| --- | --- | --- |
| 日历页标题（年月） | 16 / 600 / 1.35 | `var(--sg-text-strong)`（`.sg-calendar__page-title`） |
| **公历日期数字** | **18 / 600 / 1.2**（加大） | `var(--sg-text-display)`（18，`.sg-calendar__daynum`） |
| 农历 / 节假日名 | **12 / 400 / 1.35** | `var(--sg-text-label)`（`.sg-calendar__lunar`） |
| 星期表头 | 12 / 600 / 1.4 | `var(--sg-text-label)`（`.sg-calendar__weekday`） |
| 休 / 班角标 | **12 / 600 / 1.1**（nowrap；面板头部同源） | `var(--sg-text-label)`（`.sg-calendar__dayoff`） |
| 工具栏统计计数 | **12 / 400 tabular** | Tailwind `text-label`（`data-calendar-count`） |
| 面板日期标题 | 16 / 600 / 1.4 | `var(--sg-text-strong)`（`.sg-calendar__panel-title`） |
| 面板日期摘要 | 12 / 400 / 1.45 | `var(--sg-text-label)`（`.sg-calendar__panel-meta`） |
| 面板分组标题 | 12 / 600 / 1.4 | `var(--sg-text-label)`（`.sg-calendar__group-title`） |
| 面板对象标题 | **14 / 500 / 1.5**（2 行截断） | `var(--fs-14)`（`.sg-calendar__entry-title`） |
| 面板条目元数据 | 12 / 400 / 1.5 tabular | `var(--sg-text-label)`（`.sg-calendar__entry-meta`） |
| 面板空态 | **14 / 400** | `var(--fs-14)`（`.sg-calendar__empty`） |
| 面板内二级详情（`DetailScaffold` / `DetailPanelBody`） | 随全局 v2.1 正文 14 / 标题 16（Item 123 统一） | `--sg-detail-*`（不改） |
| 手机紧凑月历 | 保持 Item 113：日期数字 12 / 600（20px 圆形）、文案 11→12（随 `--text-meta` v2.1 收敛）、角标 12/600 | 不改结构，仅随全局 token |

**F. 不变与遗留**

- 手机 390×844 紧凑月历 + 底部 Sheet 当日清单（Item 113）、当日议程、底部 composer、一屏不滚动**不劣化**。
- 未新增依赖；未改 `App.tsx` 导航骨架、全局配色 / 表格 / 右侧栏通用 token（Item 123 落库后日历仅引用语义 token）。
- 遗留：周档位时间轴沿用 Item 118 几何（随面板让位同样收缩，不再有平移锚点）；「点非本月尾格日期」沿用 Item 124 的跨月即关闭行为（不在本次范围）；面板展开时窄视口按 §10.11 B 的 40vw 夹持（768px 宽面板 ≈307px，列宽 ≈41px），窄格已按宽度收纳图标 / 隐藏农历 / 角标进流以保证零重叠零裁切。

---

### 10.11 日历舞台比例与右栏统一（Item 128）`[S][M]`

> 权威来源：Owner 反馈（「日历这个还有不够友好，主界面日历大小不协调」「右侧栏展示效果还行，右侧栏跟其他的右侧栏也不一样」）。
> 本节为**规范先行**口径（先落库本节再对齐代码）；验收报告 `docs/design/ui-item128-acceptance.md`，实测脚本 `scripts/verify-item128-cdp.mjs`，回归测试 `src/utils/uiItem128.test.ts`。
> 本节**覆盖** §10.9 / §10.10 中被取代的几何与面板取值（旧面板 320px、旧网格 1254×752 / 175.7×147.2、旧图标 20/14px）；其余条目继续有效。

**A. 舞台比例（居中限宽 · 卡片内容定高 · 5/6 行同格高）**

| 项 | 规范（实现值） |
| --- | --- |
| 日历页容器 | `data-global-calendar` 加 `md:mx-auto md:max-w-[1120px]`：页面外层 padding 沿用 §11.1（1440/1024 32px · 768 24px，不改全局 token）；工具栏与月历边界卡**左右边对齐**、整体居中（1440×900 实测：容器 x=192..1312 宽 1120、工具栏与边界卡同宽同左右边；原 x=112 宽 1280） |
| 高度由内容决定（不再撑满视口） | 根内联 `--sg-calendar-rows`（5 / 6，源自 `visibleMonthCellCount`）→ 网格 `max-height: calc(var(--sg-calendar-rows) * 124px - 4px)`；边界卡与面板 `max-height: calc(var(--sg-calendar-rows) * 124px + 64px)`（= 网格 + 星期表头 36 + 间隙 6 + 卡内边距 24 + 边框 2）→ 展开时**面板与卡片等高对齐**；卡仍 `flex-1 min-h-0`，可用高度不足时按视口收缩（1440×700 / 1024×640 仍一页不滚动）；5 行月卡 684 / 6 行月卡 808（1440×900 实测：舞台 820，5 行卡 y=64..748、6 行卡 y=64..872；卡顶对齐、下方留白 = 页面常规呼吸，与其它页卡不撑满一致） |
| 单元格尺寸 | 行仍 `repeat(rows, minmax(0, 1fr))` + 上述 max-height ⇒ **5 行月与 6 行月单元格同高 120px**（取代旧 5 行 147 / 6 行 122 的拉伸）；默认 1440×900 实测：网格 1094×616（5 行）/ 1094×740（6 行）、单元格 **152.8×120**（纵横比 1.27；旧 175.7×147.2 内容仅占 ≈50%）；1280×720：152.8×111.2；1024×640：120.8×95.2；768×800：86.6×120（卡 684）；1440×700：152.8×107.2（6 行月 88.7） |
| 格内视觉层级 | 日期圆 **28px / 18·600** 为锚点（不变，Item 124）；农历 12/400（不变）；底部类型图标行：桌面按钮 **24px**（旧 20）+ 图标 **16px**（旧 14）+ 间距 2px、行高 **24px**（旧 20，`.sg-calendar__cell-icons`）→ 图标不再又小又挤，与格内 6px padding 协调（1440 默认实测按钮 24×24 / 图标 16×16 / 行高 24；可用内容宽 139px → 4 图标 + `+` = 128px 全部容下）；`max-width:1023px` 仍收紧 16px / 12px / 零间距；窄格（<72px）规则不变（角标进流 + 隐藏农历 + 栈去横向 padding + `sliceSpecGroupsByWidth` 按实测宽度收纳，`CELL_TYPE_ICON_W = 24`） |
| 展开态比例 | 面板 400 + 间距 12 让位后 1440×900 实测：主区 708、卡 708×684、网格 682×616、单元格 **94×120**（可用内容宽 80 ≥ 72 → **不触发窄格**，农历仍可见；图标 2 图标 + `+` = 76 ≤ 80）；关闭恢复 152.8×120；1280×720：主区 708、94×111.2；1024×640：主区 484、62×95.2（可用 52 → 窄格，农历隐藏、角标进流、图标 1+`+` = 50）；768×800：面板按 40vw 夹持 **307px**、主区 337、41×120（可用 31 → 窄格，仅 `+`，同 Item 125）| 
| 不变项 | 7 列全可见零遮挡、无横向滚动 / 不换行、一页不滚动（`scrollH === clientH`）、全格 overlapPx = 0 / clippedParts = 0、点击展开与关闭路径、跨月关闭、圆形选中、矮视口分档（700 / 620 / 520）、手机紧凑月历 + Sheet 不劣化 |

**B. 右栏外壳统一到 §10.8（对象详情侧栏同一语言）**

| 项 | 规范（实现值） |
| --- | --- |
| 面板宽度（共享宽度偏好） | `--sg-calendar-day-panel-w: min(var(--sg-detail-drawer-w), 40vw)` — 与对象侧栏**共享同一宽度偏好**（默认 400px、localStorage `shiguang_detail_panel_width`、320–640、`DetailPanelResizeHandle` 左缘 8px 拖拽 / 键盘 ←→ / 双击复原）；<1024 视口按 `40vw` 夹持保证 7 列不被挤到不可用（768×800 → 307px，1440/1280/1024 → 400px） |
| 面板外壳 | `rounded-xl`(16) + `1px border-line` + `bg-surface` + `--sg-shadow-popover`（浮层投影与对象抽屉同源，取代旧 `rounded-lg` + `--sg-shadow-card`）；与月历卡同 `max-height` → 展开时上下边对齐；`relative overflow-hidden` |
| 顶栏 | 复用 `DetailScaffold`（`DetailPresentationProvider value="drawer"`）→ **44px** 顶栏（`min-height: 44px`、`padding: 0 var(--sg-detail-panel-pad)` 16、1px `hairline` 底边）；列表层级左 = `✕ 关闭`（`data-detail-close` + `data-calendar-detail-close`，12/17/500 `ink-secondary`，hover `surface-muted`）；二级详情 = `← 返回X`（`drawerBackLabel`）；`[data-calendar-detail-panel]` 与 drawer 共用同值 CSS 规则 |
| 正文排版 | 复用 `DetailPanelBody`（padding **16**、分组间距 **24**）+ `DetailPanelSection`（分组标题 **12/17/600** 大写 `ink-muted` + 14px 图标 + 计数）；日期标题 `sg-detail-panel__title`（**16/24/600**，附休/班 badge）+ 摘要 `sg-detail-panel__meta`（12/17 `ink-muted`）；条目行 14/500 标题（2 行截断）+ 12/400 tabular meta、行间 `hairline` 60%、整行 hover `surface-muted 62%`、圆角 4；空态 14/400 居中；类型筛选条 = 分组头样式 + `sg-detail-btn--ghost`「当日全部」；滚动容器走 `[data-detail-scroll]`（上下 padding 0） |
| 二级详情 | 沿用 App 注入 `renderObjectDetail`（同一 `DetailScaffold` 骨架，返回回到当日列表）；一级/二级顶栏高度、关闭/返回按钮语汇、字阶与分隔线完全一致 |
| 不变项 | 面板内容仍按对象类型分组 + 条目 + 空态 + 二级详情可返回；点击条目 → 二级详情；关闭按钮 / 点空白 / Esc；跨月关闭；移动端不渲染面板（底部 Sheet 不变） |

## 11. 响应式断点与触控目标 `[L]`

### 11.1 断点表（与实现核对后）

| 名称 | 宽度 | 关键变化 | 拾光实现对应 |
| --- | --- | --- | --- |
| Desktop-XL | ≥1440px | 默认桌面布局，内容最大宽约 1280px，卡片网格 3 列 | `xl:` / `lg:` 已生效；页面左右留白 32px |
| Desktop | 1280px | 卡片网格 3 列保持 | 侧栏常驻 + 内容区 + 抽屉 400px |
| Tablet | 1024px | 卡片网格 3 列 → 2 列；抽屉开启为**覆盖层**（不压缩主区，见 §23.2） | `lg:` 断点；`data-detail-drawer-open` 让位规则仅 ≥1280（`min-width: 1280px`）生效 |
| Mobile-Lg | 768px | 侧栏收为抽屉、底部 Tab Bar 出现、导航折 hamburger 等价物；表格 4 列 → 2 列 | `@media (max-width: 767px)` 为主分界（Tailwind `md`） |
| Mobile | 480px | 单列；落地页 display-xl 80 → 约 36px；页面左右留白 12px | 手机 390×844 实测基线 |

**折叠策略**：① 导航：<768px 走底部 Tab Bar（4 Tab）+ 对象类型页；② 卡片 / 表格网格：3 列 → 2 列（1024）→ 1 列（<768，表格自动降级为卡片列表 `--table-cards`）；③ 筛选 / 对比区：<768px 折叠为 Sheet / 手风琴；④ 不受断点影响：字阶全站同一套（手机不降档，唯一例外 = 输入控件 16px）。

### 11.2 触控目标

| 场景 | 桌面 | 触控视口（≤767px） |
| --- | --- | --- |
| 主 CTA | 34（`--control-height-lg`） | **≥44**（`h-11`） |
| 常规按钮 / Tab | 32 | 视觉 32–36，热区 **≥40**（`--sg-touch-min`），主 CTA 44 |
| 图标按钮 | 32×32 | 44×44 |
| 分段控件 pill | 32 视觉 | 32 视觉 + `::after` 外扩 → 40 热区 |
| 表单输入 | 34（单行） | **≥44**（高度 44，字号 16 平台例外） |
| 列表行 / 复选命中区 | 44 行高 / 32 命中区（`::after inset -8px`） | 44 行高 / 40 命中区（`inset -10px`） |
| Pill toggle / status pill（可点） | 28–32 | ≥36 视觉，触控 **≥44** |

- `[L]` Linear：CTA ≥40，pricing tab ≥36（触控 44），输入 ≥44 —— 与拾光移动端 `h-11 = 44px` 一致，登记为同一口径：**触控可点目标最小 40，主操作 / 输入 / 列表行 44**。

### 11.3 手机端校准（390×844，Item 122 并入原 item 121）

- 字阶：与桌面同一套（**meta·label 12/17 · body·ui·reading 14/24 · title·brand·strong·section 16/24 · display 18/24 · hero 20/28**；2xs 10/14 装饰档）。
- 输入例外：`input / textarea / select` 与 composer 文本域及 `@` 镜像层 → **16 / 24**（防 iOS 聚焦缩放）。
- 触控：主 CTA / 输入 / 列表行 44；工具条、分段、待确认按钮 ≥40。
- 颜色 / 表面：浅深两套调色板与 PC 完全同源（同一 `--sg-*` 变量，仅 `@media` 覆盖间距与热区，不覆盖颜色与字阶）。
- 既有移动端行为（item 113 日历 Sheet、item 118 日历双栏、底部 composer 固定）**不劣化**。

---

## 12. 平台例外与落库补充（原 v1.1 §11）`[S]`

v1.1 数值在拾光落地时只登记以下**平台例外**，其余字号 / 行高 / 颜色与上文完全一致：

| 例外项 | 规则 | 理由 |
| --- | --- | --- |
| 手机端输入控件（`<768px` 的 `input` / `textarea` / `select` + composer 主输入） | 字号 **16px / 24px（`--fs-16`，`--text-strong`）** | iOS Safari 聚焦时 <16px 会自动放大页面（防缩放平台例外）；展示性文本仍同规范 |
| 装饰性极小号 | **v3.0：10px / 9px 装饰字号全部删除**，头像首字 / Tab 数字徽标 / `.sg-tag__mark` 统一走 **11 档（`--fs-11`）**；`.sg-tag` 11px 保留 | 全站只允许 11 / 12 / 14 / 16 / 18 / 20 六种计算字号（§21）；旧 10 / 13 / 15 / 17 / 22 / 28 均不得出现 |
| 全角大写微标签字距 | `+0.02em`（`--tracking-wide` / `--sg-tracking-label`）仅限 `uppercase` 英文微标签 | 中文正文 / 标题 / 英文正文 / 数字字距统一 `0`，页标题 `tracking-tight` 例外取消 |

**语义层映射（落库实现，`src/index.css`）**：primitive token（`--fs-11/12/14/16/18/20`、`--weight-*`、`--space-*`、
`--radius-sm/md/lg/xl/pill`、`--control-height-sm/md/lg`、`--table-header-height 34`、`--table-header-px 12`、`--table-row-height 36`）落库；
语义档 `--text-*` 一一对应 §3 阶梯（`--text-meta` 与 `--text-title` / `--text-brand` 为同档别名：meta→12、title/brand→16）。
**已删除档位**：`--fs-13` / `--fs-15`（v2.1 收敛）；**v3.0 再删 10px / 9px**（`--text-2xs` 与 `.sg-tag__mark`）。代码中不得再出现 10 / 13 / 15px 字号字面量；全站计算字号只允许 11 / 12 / 14 / 16 / 18 / 20（§21.6 复核）。

---

## 13. Do's & Don'ts `[L][M][S]`

### Do

- `[S]` 全局正文锚定 **`14px`**；全站字号只用 **`11 / 12 / 14 / 16 / 18 / 20`** 六种（11 仅 tag 胶囊 / 头像首字 / 数字徽标 / 装饰角标；无 10 / 13 / 15）；需要层级时先用字重 / 颜色 / 留白 / 位置，最后才考虑字号。
- `[S]` 用语义 token（`--sg-*` / `text-*` 档）而不是硬编码 `px` / 十六进制色。
- `[L]` 用四层表面阶梯建立层级，**不跳档**；抬升 = 换表面档 + hairline。
- `[L]` 强调色只用于：品牌字标、主 CTA、焦点环、链接强调。
- `[L]` 组件状态三态齐全：hover / pressed / focus（2px accent 50% 环）。
- `[L]` 状态徽标走 pill + `2px 8px` + 语义淡底。
- `[S]` 错误 / 警告 / 状态保留文案或图标，不单靠颜色。
- `[S]` 表格（v3.0 终值，§4）：表头高 **34** / 左右 **12** / 12·600·1.4 / 颜色 `ink-muted`，行高 **36**，单元格上下 **6**、左右 12；对齐按 §4.3 矩阵（文本左 / 枚举左 / 数值日期右 + `tabular-nums` / 操作居中）；字阶只由 `TABLE_TEXT` + `columnCellToneOf` 决定（v2.1 Do's 中「表头 36 / 行高 40 / 上下 8」为旧值，已按 R31 P2-3 纠正）。
- `[N]` 右侧栏字段行可拖拽排序（§23.5）；所有对象页不再有内联输入框，统一由底部 AI composer 创建（§26.1）。
- `[N]` 视图一律走共享 `DataView`，字段值一律走显示格式化层（§24.5），禁止原始枚举 / ISO / `[object Object]`。
- `[M]` 控件高度走 28 / 32 / 34 三档 token；触控视口 40–44。
- `[L]` 深色抬升面可选加 1px 顶部高光（`--sg-elevated-highlight`），浅色不加。
- `[M]` 配色走 Linear 调色板（§8.1）：深色 `#010102` 画布 + `accent-solid` `#5e6ad2` / `accent`（文字）`#6b77e0`；浅色白画布 + 灰面抬升 + `accent-solid` `#5e6ad2` / `accent`（文字）`#3f4ab8`。
- `[S]` 右侧栏字段行走 `DetailPanelProp`（label 76/68、行高 32/40、同基线、整行 hover），不自写 label 宽 / 行高。

### Don't

- `[L]` 不用渐变、不用 spotlight 光斑卡、不用装饰性投影。
- `[L]` 不引入第二种高饱和强调色（pink / orange / green 之类）；语义色只表达状态。
- `[L]` 不把强调色当区块底色或卡片填充（`[S]`：`accent-soft` 只用于选中态以外的轻标记，如 AI 标识）。
- `[L]` 不用 pill 圆角做**主 CTA**（主 CTA 固定 `md 8px`；pill 只用于状态 / 标签 / 分段）。
- `[S]` 不在应用内使用 Linear 的大 display 档（80/56/40/28/22）与负字距 —— 那是落地页专用（§16）。
- `[S]` 不用 `#000000` 纯黑做画布（深色画布是 Linear canvas `#010102`）。
- `[S]` 不私自引入 10 / 13 / 15 / 17 / 22 / 28 字号档；不在手机断点覆盖字阶或降档（v3.0：10px 装饰档亦删除，全站只允许 11/12/14/16/18/20）。
- `[N]` 不在对象页内再写内联输入 / QuickAdd 行（§26.1）；不在对象侧栏自写 label 宽 / 行高 / 内边距（§23）；不各写一套视图布局或拖拽实现（§24）。
- `[S]` 不把容器高度等同于字号（属性解耦）。
- `[L]` 不在同一张卡片里堆三级以上边框；不用 `border-2` 做层级。
- `[S]` 表格列 render 不得自写 `text-title` / `text-strong` / `leading-*` / `font-semibold` 等字号字重覆盖（§4.4）。
- `[L]` 不把 `--sg-ink-tertiary`（`#62666d` / `#9a9da6`，低于 4.5:1）用作正文 / 表头 / 按钮文字，仅限装饰与空值占位。
- `[S]` 不用旧 shiguang 棕金 accent（`#96681f` / `#e7b45d`），已全量退出。

---

## 14. Iteration Guide `[L]`

1. 一次只改一个组件，并**用它在上面的组件 token 名**来描述改动（如 `button-secondary-hover`）。
2. 新增一个区块，先决定它落在哪一级表面（canvas / surface-1..4），再决定边框与间距。
3. 正文默认 `14 / 400`（14/24）；标题先试字重 600 再考虑字号（16/24）。
4. 新组件默认补齐 hover / pressed / focus / disabled 四态；焦点环统一 2px accent 50%。
5. 新变体作为**独立条目**登记（不要给现有 token 加隐式模式）。
6. 强调色稀缺：品牌字标、主 CTA、焦点、链接。
7. 改完跑 `pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`），并对照 §18 验收清单。
8. 涉及数值的改动，同步 `src/index.css` / `src/design/designTokens.ts` / `src/utils/typography.ts` / `src/design/uiKit.ts` 四处的同源镜像，并在 `src/utils/uiItem*.test.ts` 中锁定。

---

## 15. Known Gaps `[L]`

- **Linear 调色板已入应用内（v2.1）**：深色用 Linear 原值（canvas `#010102` / 四层表面 / hairline 三级 / primary `#5e6ad2` / success `#27a644`）；浅色由 Linear inverse 体系派生（白画布 + `#f5f6f6` 面 + `#3f4ab8` 文字 accent）。**不进应用内的只有营销语汇**：80px display 字阶、负字距、spotlight 光斑卡、渐变、装饰性投影（§16 另列落地页可选档）。
- **深色 CTA hover 已关闭（Item 133）**：原 Linear 原值 `#828fff` + 白字（2.87:1）已按 P2-6 拍板改为 `#4c57c4`（白字 6.06:1 ≥ AA）；两主题 hover 同值，见 §8.1 AA 规则 5。
- **强调色两主题均拆两只 token**：文字/链接/焦点环用各主题 AA 校准 variant（light `#3f4ab8` / dark `#6b77e0`），实心 CTA 用 Linear primary `#5e6ad2`（白字 4.70）。
- **浅色主题的表面阶梯是「反向」的（inverse）**：Linear 未提供浅色 marketing 规范，拾光按 inverse 思路：白画布 + 灰面抬升，`surface-3/4` 再深一档。
- **表单校验态不全**：`text-input-invalid` 已登记（危险色边框 + 危险色焦点环），但 Linear 原文未给出错误文案样式，拾光沿用 §5 `Error Message 12/400`。
- **Linear 的 in-product 多色标签体系**（红/橙/黄/绿/蓝/紫 priority 标签）不在本规范范围：拾光标签胶囊取稳定散列色相（`.sg-tag`，11/500）。
- **字体替代**：Linear 私有字族（Display / Text / Mono）不可得；拾光用自托管 Inter + 系统黑体栈 + `--font-mono`。
- **未覆盖**：动效时长 / 缓动（见 `src/design/designTokens.ts` `MOTION`，220ms expo-out，高频视图切换零动效）、无障碍朗读顺序、i18n 文案长度策略（另见 `docs/object-ui-contract.md`）。

---

## 16. 落地页 / marketing 可选档（仅附录，不用于应用内）`[M]`

若将来做产品落地页（shiguang 官网 / 发布页），可启用 Linear 式大 display 阶梯与 section 节奏；**应用内一律不用**：

| Token | 字号 | 字重 | 行高 | 字距 | 用途 |
|---|---:|---:|---:|---:|---|
| `display-xl` | 80px | 600 | 1.05 | -3.0px | 首页主标题（移动端降到约 36px） |
| `display-lg` | 56px | 600 | 1.10 | -1.8px | 分区开场标题 |
| `display-md` | 40px | 600 | 1.15 | -1.0px | 子分区标题 |
| `headline` | 28px | 600 | 1.20 | -0.6px | 价格档标题 / CTA banner 标题（`--fs-28` 仅此档） |
| `card-title` | 22px | 500 | 1.25 | -0.4px | 特性卡标题（`--fs-22` 仅此档） |
| `eyebrow` | 12px | 500 | 1.30 | **+0.4px** | 分区眉标（大写英文微标签；与 §2.2 `+0.02em` 同量级） |

其它落地页专属：`spacing.section 96px`、`spacing.xxl 48px`、`rounded.xxl 24px`、`cta-banner padding 48px`、`footer padding 64px 32px`、四层表面阶梯全量（含 `surface-4`）、产品截图面板 `rounded.xl 16px + 24px padding`。
落地页**可以是**深色营销画布；应用内**始终**双主题同构（§8.1）。

---

## 17. 可直接粘贴的 CSS Tokens 与 Markdown 样式

```css
:root {
  --font-sans: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI",
    "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-mono: "SFMono-Regular", ui-monospace, Consolas, "Liberation Mono",
    Menlo, monospace;

  /* Scale（v2.1 · Owner 2026-12-31：正文 14 基准，内容档只剩 12/14/16/18/20 + tag 11） */
  --fs-11: 11px;
  --fs-12: 12px;
  --fs-14: 14px;
  --fs-16: 16px;
  --fs-18: 18px;
  --fs-20: 20px;

  /* Weight */
  --weight-regular: 400;
  --weight-medium: 500;
  --weight-semibold: 600;

  /* Spacing & Radius */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-xxl: 48px;      /* 大区块（落地页可选） */
  --space-section: 96px;  /* 落地页 section（可选） */
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --radius-xxl: 24px;     /* oversized banner（仅落地页） */
  --radius-pill: 999px;
  --radius-full: 9999px;

  /* Table & Control */
  --table-header-height: 34px;
  --table-header-px: 12px;
  --table-row-height: 36px;
  --control-height-sm: 28px;
  --control-height-md: 32px;
  --control-height-lg: 34px;

  /* Focus */
  --sg-focus-ring-width: 2px;
  --sg-focus-ring-offset: 1px;
}

/* 深浅主题（v2.1 · Linear 调色板） */
[data-theme="dark"] {
  --color-bg: #010102;
  --color-surface: #0f1011;
  --color-surface-raised: #141516;
  --color-surface-hover: #18191a;
  --color-surface-4: #191a1b;
  --color-border: #23252a;
  --color-border-strong: #34343a;
  --color-border-tertiary: #3e3e44;
  --color-text-primary: #f7f8f8;
  --color-text-secondary: #d0d6e0;
  --color-text-tertiary: #8a8f98;
  --color-accent: #5e6ad2;
  --color-accent-hover: #4c57c4;
  --color-accent-pressed: #5e69d1;
  --color-success: #27a644;
  --color-warning: #f5b944;
  --color-danger: #f2555a;
  --color-info: #4ea7fc;
  --sg-focus-ring: color-mix(in srgb, var(--color-accent) 50%, transparent);
}

[data-theme="light"] {
  --color-bg: #ffffff;
  --color-surface: #f5f6f6;
  --color-surface-raised: #f6f7f7;
  --color-surface-hover: #f0f1f1;
  --color-surface-4: #e9eaeb;
  --color-border: #e6e6e8;
  --color-border-strong: #d5d6d9;
  --color-border-tertiary: #c4c6cc;
  --color-text-primary: #0e0e10;
  --color-text-secondary: #4b4e57;
  --color-text-tertiary: #63666f;
  --color-accent: #3f4ab8;
  --color-accent-solid: #5e6ad2;
  --color-accent-hover: #4c57c4;
  --color-accent-pressed: #3a44a0;
  --color-success: #147d3a;
  --color-warning: #8f6000;
  --color-danger: #cf222e;
  --color-info: #1a6ac0;
  --sg-focus-ring: color-mix(in srgb, var(--color-accent) 50%, transparent);
}

/* 表格表头 */
.table-header {
  height: var(--table-header-height);
  padding-inline: var(--table-header-px);
  font: var(--weight-semibold) var(--fs-12)/1.4 var(--font-sans);
  letter-spacing: 0;
  color: var(--sg-ink-muted);
}

/* 等宽数字 */
.tabular {
  font-variant-numeric: tabular-nums;
}

/* 焦点环（2px accent 50%） */
:where(a, button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])):focus-visible {
  outline: var(--sg-focus-ring-width) solid var(--sg-focus-ring);
  outline-offset: var(--sg-focus-ring-offset);
}
.sg-focus-ring-box {
  box-shadow: 0 0 0 var(--sg-focus-ring-width) var(--sg-focus-ring);
}

/* 表面阶梯 */
.sg-surface-1 { background: var(--color-surface); }
.sg-surface-2 { background: var(--color-surface-raised); border: 1px solid var(--color-border-strong); }
.sg-surface-3 { background: var(--color-surface-hover); }
.sg-surface-4 { background: var(--color-surface-4); }

/* 内容页 Markdown 渲染（收紧层级版；正文 14 / 1.7 = 24，h2 并入 16） */
.markdown-body {
  font: var(--weight-regular) var(--fs-14)/1.7 var(--font-sans);
  color: var(--color-text-primary);
  letter-spacing: 0;
}
.markdown-body .doc-title {
  font: var(--weight-semibold) var(--fs-18)/1.35 var(--font-sans);
  margin: 0 0 16px;
}
.markdown-body h1 {
  font: var(--weight-semibold) var(--fs-16)/1.4 var(--font-sans);
  margin: 24px 0 10px;
}
.markdown-body h2 {
  font: var(--weight-semibold) var(--fs-16)/1.45 var(--font-sans);
  margin: 20px 0 8px;
}
.markdown-body h3 {
  font: var(--weight-semibold) var(--fs-14)/1.5 var(--font-sans);
  margin: 16px 0 6px;
}
.markdown-body h4 {
  font: var(--weight-semibold) var(--fs-14)/1.55 var(--font-sans);
  margin: 14px 0 4px;
}
.markdown-body p,
.markdown-body ul,
.markdown-body ol {
  margin: 0 0 10px;
}
.markdown-body blockquote {
  margin: 12px 0;
  padding: 2px 0 2px 12px;
  border-left: 3px solid var(--color-border-strong);
  color: var(--color-text-secondary);
}
.markdown-body code {
  font: var(--weight-regular) var(--fs-12)/1.5 var(--font-mono);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--color-surface-raised);
}
.markdown-body pre {
  margin: 12px 0;
  padding: 12px;
  border-radius: var(--radius-md);
  background: var(--color-surface-raised);
  overflow-x: auto;
}
.markdown-body pre code {
  font-size: var(--fs-12);
  line-height: 1.6;
  padding: 0;
  background: transparent;
}
.markdown-body figcaption,
.markdown-body .meta {
  /* v3.0 纠正（R31 P2-3）：图片说明 / 来源 / 时间 = 12/400（原误写 --fs-11） */
  font: var(--weight-regular) var(--fs-12)/1.5 var(--font-sans);
  color: var(--color-text-tertiary);
}
```

> 落库实现（`src/index.css`）在以上通用 token 之外，另用 `--sg-*` 语义变量承接 AA 校准值与抽屉 / 面板 / Sheet 的工程 token；
> 同源镜像：`src/index.css` ⇄ `src/utils/typography.ts` ⇄ `src/design/designTokens.ts` ⇄ `src/design/uiKit.ts`（由 `src/utils/uiItem117.test.ts` / `uiItem119.test.ts` / `uiItem122.test.ts` / `uiItem123.test.ts` 断言）。

---

## 18. 上线验收清单

- [ ] `[S]` 全局正文保持 **`14px`**；全站计算字号只有 `11 / 12 / 14 / 16 / 18 / 20` 六种（无 10 / 13 / 15 或其它散落字号，§3 / §21）。
- [ ] `[S]` 表格表头统一为 `12px / 600 / 行高 1.4 / 高 34px / 左右 12px`；行高 **36**（单元格上下 6）；日期/计数/数值/重复规则 **14/400 `tabular-nums`**；对齐按 §4.3 矩阵（文本左 / 枚举左 / 数值日期右 / 操作居中）；列字阶只由 `TABLE_TEXT` + `columnCellToneOf` 决定（§4.4）。
- [ ] `[M]` 配色为 Linear 调色板（§8.1）：深色 canvas `#010102` / surface-1 `#0f1011` / accent `#5e6ad2`；浅色 canvas `#ffffff` / surface-1 `#f5f6f6` / accent（文字）`#3f4ab8` / accent-solid `#5e6ad2`；旧棕金 accent 零残留；正文/表头/按钮文字 ≥ 4.5:1。
- [ ] `[S]` 右侧栏字段行统一（§10.8 + §23）：label 列 76/68、行高 32/40、同基线、整行 hover、分组间距 24/12、两列并排阈值 **520**（两列仍 label 左置；默认 400 单列 label 左置）、字段可拖拽排序、描述定高滚动；**9 类对象侧栏** + 日历右栏同一套 `DetailPanel` token。
- [ ] `[S]` 14 项提示/辅助字段按语义命名，不混用 `Placeholder`、`Helper Text`、`Tooltip`、`Metadata`。
- [ ] `[S]` Markdown 渲染标题层级控制在 `18 -> 16 -> 16 -> 14 -> 14`（文档标题 18 / h1 16 / h2 16 / h3 14 / h4 14 / 正文 14 / code 12），行内代码与代码块使用 `--font-mono`（v2.1 §18 的 `18 -> 16 -> 15 -> 14 -> 13` 为旧值，已按 R31 P2-3 纠正）。
- [ ] `[S]` 错误、警告、状态不单靠颜色传达，保留文案或图标。
- [ ] `[S]` 在 `100%` 与 `125%` 缩放下检查单行省略、表头对齐与按钮垂直居中。
- [ ] `[L]` 表面层级不跳档；卡片 = surface-1，抬升 = surface-2 + hairline-strong，菜单 = surface-3；不用渐变 / spotlight / 装饰性投影。
- [ ] `[L]` 边框只有三级 hairline，1px solid；不用 `border-2` 做层级。
- [ ] `[L]` 焦点环统一 `2px accent 50%`（输入 / 按钮 / 可聚焦卡片），无「移除 outline 且无替代环」的控件。
- [ ] `[L]` 强调色只出现在品牌字标 / 主 CTA / 焦点环 / 链接；无第二个高饱和强调色；主 CTA 为 `md 8px` 圆角（非 pill）。
- [ ] `[L]` 组件四态齐全（hover / pressed / focus / disabled）；status-badge = pill + `2px 8px` + **12/600**（§10.4；v2.1 §18 的 11/600 为旧值，已纠正）。
- [ ] `[N]` 全站计算字号只有 11 / 12 / 14 / 16 / 18 / 20 六种（§21.6 复核断言）；`--sg-space-5/6/8 = 20/24/32`；`.sg-composer-card` 圆角 12；设置小按钮 28（§7 v3.0 纠正）。
- [ ] `[N]` R31 审计 P0×4 / P1×6 / P2×7 全部满足 **§31 验收矩阵**对应行。
- [ ] `[M]` 控件高度走 28 / 32 / 34 三档 token；按钮 / Tab / 输入文字 14/500；触控视口主 CTA / 输入 / 列表行 ≥44，其它可点 ≥40。
- [ ] `[S]` 手机（390×844）不覆盖字阶；输入控件 16/24 平台例外生效；深浅配色与新 token 与 PC 同源。

---

## 19. 与 v1.1 的差异表

| # | v1.1 | v2.0 | 规则 | 代码落点 |
| --- | --- | --- | --- | --- |
| 1 | 表面三档（`surface / raised / hover`） | **四层阶梯** `canvas → surface-1..4`（新增 `surface-4`：dark `#313131` / light `#ECECE8`），保留旧名作为别名 | `[L]` | `src/index.css` `--sg-surface-1..4` / `--sg-surface-deep`、`designTokens.ts` `SURFACE_LADDER` |
| 2 | 边框两档（`border` / `border-strong`） | **hairline 三级**（新增 `hairline-tertiary`：dark `#4C4C4C` / light `#C4C4BE`） | `[L]` | `--sg-hairline*` / `--sg-line-tertiary`、`HAIRLINE` |
| 3 | 焦点环分散（ring 1px accent 40% / 3px 18% 光晕 / outline 2px 40%） | **统一 2px accent 50%**（`--sg-focus-ring` / `--sg-shadow-focus` + 全局 `:focus-visible` 兜底） | `[L][M]` | `index.css` base + `.sg-focus-ring`、`uiKit.ts` `UI_FOCUS`、`designTokens.ts` `BORDER.focusRing` |
| 4 | 强调色按下态缺档 | 新增 `--sg-accent-pressed`（light `#6B4A15` / dark `#C99B4C`） | `[L]` | `index.css`、`COLOR_SEMANTICS.accentPressed` |
| 5 | 圆角 sm6/md8/lg12/xl16/pill999 | 补 `xs 4` / `xxl 24` / `full 9999`（`xxl` 仅落地页） | `[L]` | `@theme --radius-xxl / --radius-full`、`DESIGN_RADII_EXT` |
| 6 | 间距 4..32 | 补 `--space-xxl 48` / `--space-section 96`（大区块可选） | `[L]` | `:root`、`DESIGN_SPACING_LAYOUT` |
| 7 | 无组件 token 目录 | 新增 §10：button / text-input / pill toggle·tab / status-badge / 卡片 / 导航条（含 hover·pressed·focus） | `[L][M]` | `uiKit.ts`（`UI_BUTTON` / `UI_INPUT` / `UI_TABS` / `UI_BADGE` / `UI_CARD`）、`index.css` `.sg-card` / `.sg-popover` / `.sg-sheet` |
| 8 | 选中态 = `accent-soft + accent` 文字 | 选中态 = **surface-2 抬升 + ink 文字**（强调色让给 CTA / 焦点 / 链接） | `[L]` | `UI_TABS.triggerActive`、`.sg-segment__item[aria-selected]` |
| 9 | 无响应式 / 触控章节 | 新增 §11：1440/1280/1024/768/480 断点表 + 触控 40/44 口径 + 手机校准 | `[L]` | 文档 + 既有 `@media (max-width: 767px)` 核对 |
| 10 | 无 Do's & Don'ts / Iteration / Known Gaps | 新增 §13 / §14 / §15 | `[L]` | 文档 |
| 11 | 无落地页档 | 新增 §16 落地页可选档（80/56/40/28/22 + 负字距），**应用内禁用** | `[M]` | 文档 |
| 12 | mono 栈 `SFMono-Regular, Consolas, Liberation Mono, monospace` | 并入 `ui-monospace` / `Menlo` | `[M]` | `@theme --font-mono`、`DESIGN_FONT_MONO_STACK` |
| 13 | 文档无来源标注 | 全文 `[S]` / `[L]` / `[M]` 标注 + §0 来源与优先级 | `[L]` | 文档 |
| 14 | 字距 0 / 表格 §4 / 14 项语义表 §5 / Markdown §6 / 控件高度 28·32·34 / AI 输入最小高 88 / 手机输入 16 例外 / 日历引用 | **不变**（正文基准与字号档另见 §20 第 8–12 条：v2.1 改 14 基准 / 6 档） | `[S]` | 不改动（原样保留） |

---

## 20. 与 v2.0 的差异表（Item 123，规范先行 commit）

| # | v2.0 | v2.1 | 规则 | 代码落点 |
| --- | --- | --- | --- | --- |
| 1 | 调色板为拾光棕金 / 中性暖灰（accent `#96681f` / `#e7b45d`） | **Linear 调色板**（§8.1）：深色 `#010102` canvas + 四层表面 + hairline 三级 + `#5e6ad2` accent-solid（文字 `#6b77e0`）；浅色 inverse 体系 + AA 校准（文字 `#3f4ab8`）；旧棕金全量退出 | `[M]` | `index.css` `:root` / `.dark`、`typography.ts` `DESIGN_LINEAR_PALETTE` / `DESIGN_SURFACE_LADDER` / `DESIGN_HAIRLINES`、`designTokens.ts` `DESIGN_PRIMITIVES.palette` |
| 2 | 表头 38 / 左右 13 / 行高 46 / 单元格上下 10 | **两次收紧后终值**：表头 **34** / 左右 **12** / 行高 **36** / 单元格上下 **6**（§4.1 / §4.2；中间值 36/40/8 见 §20 第 9 条） | `[S][M]` | `index.css` `--table-*`、`--sg-table-*`、`.sg-table-*`、`designTokens.ts` `OBJECT_SPACING.tableCellY: py-[6px]`、`typography.ts` `DESIGN_TABLE_METRICS` |
| 3 | 列对齐：主列/长文本左，数值右，**其余居中**（混用） | **对齐规则矩阵**（§4.3）：文本左 / 枚举左 / 数值·日期右 + tabular-nums / 操作列居中；仅 `col.align` 可覆盖 | `[M]` | `objectTableModel.ts` `columnAlignOf` / `isActionColumn` / `TABLE_ALIGN_RULES`、`ObjectTable.tsx` 表头 + 单元格共用 |
| 4 | 表格字体无统一约定（各 View 自写 `text-title` / `font-semibold` 等） | **字体统一约定**（§4.4 + §4.5）：`TABLE_TEXT` + `columnCellToneOf` 单一来源；表头 12/600 `ink-muted`；徽标 12/500；标签胶囊 11/500；行内操作 12/500；空值占位 `ink-muted/70`；手机降级卡片标题 14/500（第 10–12 条为二次收紧后的终值） | `[S]` | `designTokens.ts` `TABLE_TEXT`（+ `tag` / `action`）、`ObjectTable.tsx` `StatusCell` / `CategoryChip` / `PriorityCell`、`PriorityFlag.tsx` `size="sm"`、各 View 列 render 去覆盖 |
| 5 | 右侧栏未统一（有些拥挤） | **右侧栏统一约定**（§10.8）：label 76/68、行高 32/40、label 同基线、整行 hover、分组间距 24/12 + 分隔线、两列并排与回落、长文本定高滚动、按钮组 / chips 间距、焦点环 2px accent 50% | `[S][M]` | `index.css` `--sg-detail-*` / `.sg-detail-*`、`DetailPanel.tsx`（`DetailPanelBody/Section/Prop/StickyFooter/Actions`）、`CalendarDayPanel` 共用 |
| 6 | 深色 CTA 文字暗字（`dark:text-slate-950`） | 统一 `on-primary #ffffff`（Linear 口径）；会仓 46 处 `dark:text-slate-950` 清除 | `[L]` | 各 `bg-accent-solid` 调用点 |
| 7 | 焦点环部分残留 3px 16% 光晕 / 40% outline（抽屉字段、标题） | 全部改 **2px accent 50%**（`--sg-shadow-focus` / `--sg-focus-ring`） | `[L]` | `index.css` `.sg-detail-field-box:focus` / `.sg-detail-prose-field:focus` / `.sg-detail-inline-field:focus` / `.sg-detail-panel__title--read:focus-visible` / `.sg-detail-subtask-row input:focus` |
| 8 | 正文基准 13px；字号 8 档（11/12/13/14/15/16/18/20） | **正文 14px（14/24 = 1.7）**；内容档收敛 **12 / 14 / 16 / 18 / 20**（+ tag 胶囊 11 / 装饰 10 例外），删除 13 / 15 | `[S]` | `index.css @theme --text-*` / `--fs-*`、`typography.ts` `DESIGN_FONT_SIZES` / `TYPE_SCALE` / `DESIGN_MARKDOWN_SCALE`、`designTokens.ts` `UNIFIED_SIZE_TOKENS` / `UI_*` |
| 9 | 表格行高 40 / 表头 36 / 单元格上下 8 | 行高 **36** / 表头 **34** / 左右 12 / 上下 **6**（Owner 二次收紧） | `[S]` | `index.css --table-*`、`.sg-table-cell`、`designTokens.ts OBJECT_SPACING.tableCellY: py-[6px]`、`typography.ts DESIGN_TABLE_METRICS` |
| 10 | 表格内数字（日期/计数/进度/重复规则）12/400 | **14/400 `tabular-nums`**（`TABLE_TEXT.meta = text-body tabular-nums`；`columnCellToneOf` 的 meta 档字号随正文档） | `[S]` | `designTokens.ts TABLE_TEXT.meta`、各对象 View 日期/计数/重复规则列 `text-label` → `text-body` |
| 11 | 元信息 / 徽标 11（meta） | meta 档并入 **12/17**（`--text-meta: 12px`）；11 只留给 `.sg-tag` 胶囊 / 装饰 / 角标；`--text-title` 14 → **16/24**（标题档）；`--text-brand` 15 → **16/24** | `[S]` | `index.css @theme`、`typography.ts` |
| 12 | 按钮/Tab/输入 13/500；status-badge 11/600 | 按钮/Tab/输入 **14/500**；status-badge **12/600**（表格窄版 `StatusCell` 12/500） | `[S]` | `uiKit.ts UI_BUTTON / UI_TABS / UI_INPUT / UI_BADGE`、`index.css .sg-detail-*` |
| 13 | （合入 main）日历面板 / 打磨原为 §10.8 / §10.9，与本版右侧栏 §10.8 撞号 | 重编号：**右侧栏统一 §10.8** · **日历右侧面板 §10.9（Item 124）** · **日历打磨 §10.10（Item 125）**；§10.7 日历条目合并两版；日历代码保留 main 的点击展开 / 圆形选中 / 去图例 / 叠加不压缩网格 / 矮窄视口不重叠 | `[S]` | `docs/design/design.md` §10.7–§10.10；`src/features/GlobalCalendarView.tsx`、`src/components/calendar/*`、`src/features/calendar/CalendarDayPanel.tsx`（几何/交互 = main）；`src/index.css`（颜色/字阶/表格/右侧栏 = item 123 Linear + 六档字阶） |
| 14 | v2.1 未覆盖：六视图规范、右侧栏字段拖拽、记录页信息架构、左侧栏折叠交互、组件 anatomy / 禁止用法、可访问性、token 同源总表 | **v3.0（§21–§32）**：严格 6 档、组件目录、右侧栏统一修订、DataView 体系、日历定稿、记录页重构与对象内输入框移除、左侧栏、移动端、可访问性、token 总表、R31 验收矩阵 | `[N]` | 见 §32 差异表

---

## 21. 字阶统一 v3.0（严格 6 档 · 全场景登记）`[N]`

> Owner 2026-12-31（Item 132）：「正文字号 14px，其他参考调整……全局的字体都要严格统一，不要有太多的不同字体大小，右侧栏复用，字体统一包括 AI 输入框、右侧栏、不同视图、内容页、设置页等所有页面（统一不是只有一个字体大小，全局不超过 6 种字体大小，内容页 markdown 渲染的字体再考虑）」。
> 本章是 v3.0 的字阶**唯一口径**：§3 给出档位定义，本章给出**全场景允许用档**与**可实测复核规则**。任何页面、组件、断点、主题都不得越出这 6 档。

### 21.1 六档定义（唯一允许值）

| Token | 字号 | 行高（默认） | 字重（可取值） | 职责 | 允许的例外/边界 |
| --- | ---: | --- | --- | --- | --- |
| `--fs-11` | **11px** | 14（1.27） | 500 | 标签胶囊 `.sg-tag`、头像首字、Tab 数字徽标、装饰角标 | 全站唯一「非内容档」，**不得**用于任何正文 / 字段值 / 表头 |
| `--fs-12` | **12px** | 17（1.4） | 400 / 500 / 600 | meta · label 档：表头 600、字段名 500、分组标题 600、分组标题大写微标签、meta 400、推荐字 chip 500、徽标 500–600、代码 12 | 静默信息（辅助说明、时间、计数）的默认档 |
| `--fs-14` | **14px** | 24（1.7，正文）/ 控件行由高度居中 | 400 / 500 / 600 | **全局正文**、字段值、表格单元格、按钮、输入、导航项、列表/卡片标题 500、Markdown 正文 | 唯一内容基准档 |
| `--fs-16` | **16px** | 24（1.5） | 600（品牌字标 700） | 卡片 / 区块 / 弹窗标题、**右侧栏标题**、内容页 `h1`·`h2`、手机输入控件平台例外 | 用 600 而非 700；只有品牌字标保留 700 |
| `--fs-18` | **18px** | 24（1.35） | 600 | 内容页文档主标题（`.doc-title`）、日历日期数字、Markdown 文档标题 | 页面级唯一大标题 |
| `--fs-20` | **20px** | 28（1.4） | 600 | 后台/列表大页面主标题（对象总览 / 搜索 / 历史 / 设置 / 移动页头） | 每页最多 1 处 |

**字重只允许 `400 / 500 / 600`**（唯一例外：品牌字标「拾光」= 700，全站 1 处）。**字距全站 0**（唯一例外：`uppercase` 英文微标签 `+0.02em`）。**数字（时刻 / 日期 / 金额 / 计数 / 进度 / 分页）一律 `font-variant-numeric: tabular-nums` 走 sans**，不用 mono（§2.2 不变）。**已删除**：`10px`（`--text-2xs`，头像首字/Tab 徽标并入 11）、`9px`（`.sg-tag__mark` 并入 11）、`13px`、`15px`、`17px`、`22px`、`28px`（应用内不得出现；§16 落地页档不适用于应用内）。

> **Item 133 已落库（阶段 1）**：`--text-2xs` 从 `@theme` 删除；新增 `--text-tag: 11px/14` 语义档（等价 `--fs-11`；同时规避 Tailwind v4 主题首档缺失导致 `.text-meta` 工具类被裁剪的问题）；`--sg-text-2xs: var(--fs-11)` / `--sg-leading-2xs: 14px`；`--sg-text-tag-mark: 11px`；`.sg-tag__mark` 11；头像首字 / Tab 数字徽标 computed 11。

#### 21.1.1 行高唯一映射表 + 例外登记表（Item 146 强制）`[N]`

> 审计 §5 结论：字号本身未越档，**行高碎裂**（同一 12px 出现 16.8/16.2/13.2/14/18/19.5/20，14px 出现 22.75，11px 出现 16.8/15.2）才是「字体不统一」的主因。本节是**全站行高唯一口径**：未登记的行高值即违规（验收断言见 §21.6）。

| 档 | 字号 / 默认行高（唯一） | 允许例外（**仅本表登记**，逐项写确切值，除此之外一律 fail） |
| --- | --- | --- |
| `--fs-11` | **11 / 14** | `.sg-tag__mark` 装饰标记 11 / 11（line-height 1）；**移动端 `.sg-tag` 不得覆盖行高**（删 `line-height:.95rem` 断点规则）；`kbd` 走 12/17（无 11 档 kbd） |
| `--fs-12` | **12 / 17** | 日历（§10.10 E）：weekday 12/16.8（1.4）、lunar 12/16.2（1.35）、dayoff 12/13.2（1.1）、group-title 12/16.8（1.4）、panel-meta 12/17.4（1.45）、entry-meta 12/18（1.5）；Markdown（§21.4）：行内 `code` 12/18（1.5）、`pre code` 12/19.2（1.6）、figcaption/meta 12/18（1.5）、h5/h6 12/16.8（1.4，待去 uppercase） |
| `--fs-14` | **14 / 24** | Markdown（§21.4）：`p`/`ul`/`ol`/`blockquote` 14/23.8（1.7，≈24 可归 24）、`h3` 14/21（1.5）、`h4` 14/21.7（1.55）；日历 entry-title 14/21（1.5）。**AI 输入框（ScopeComposer）桌面必须 14/24**（full / bottom 与镜像层同规则，去掉 `leading-relaxed` 的 22.75） |
| `--fs-16` | **16 / 24** | Markdown `h1` 16/22.4（1.4）、`h2` 16/23.2（1.45）；日历 page-title 16/21.6（1.35）、panel-title 16/22.4（1.4）；**移动 `.sg-large-title--compact` 16/24**（滚动压缩，**唯一标题降档例外**，需在 §21.3 移动行登记）；手机输入控件 16/24（平台例外，full / bottom 同规则） |
| `--fs-18` | **18 / 24** | 日历日期数字 18/21.6（1.2，**唯一 18 例外**，保留视觉） |
| `--fs-20` | **20 / 28** | 无例外 |

**硬规则**

1. **行高集合断言**：全站计算行高必须 ∈ 本表「默认 + 已登记例外」；任何未登记值（对象总览 12/19.5/20、移动 chip 12/14、composer 22.75/26 等）**必须消失**。
2. **禁止断点覆盖行高**（与字号同规则，§21.5 #4）：`@media` 只允许覆盖间距 / 热区 / 列数 / 布局；唯一例外 = 手机输入控件 16/24（字号+行高成一档）。
3. **禁 em / rem 相对字号**：字符均走 `--fs-*` / 语义档 token；`.sg-md .katex` 删除 `1.06em` → 走**绝对档**（正文基准 **14/24**；若确需放大仅允许块级公式用 16/24 并在实现注释登记基准），`uiV3Tokens` 移除 `1.06em` allowlist。
4. **`.sg-tag` token 化**：行高改 `--text-tag`（11/14），删除硬编码 `11px` / `1.05rem` 与移动断点行高覆盖。
5. **占位符与实值同档**：空占位 `—` 不得绕过 `size`/`kind` 继承默认 14/400（§4.2 / §4.3.1）。
6. **日历 / Markdown 是仅有的两个行高例外家族**（已在 §10.10 E / §21.4 登记）；其余章节不得自定行高。

### 21.2 行高与垂直居中规则

| 场景 | 行高 | 落地方式 |
| --- | --- | --- |
| 正文 / 长文 / 字段值 / Markdown `p` | 14 / **24**（1.7） | `--text-body` / `.sg-detail-prop__value` |
| 控件（按钮 / Tab / 输入 / chip / 菜单项） | 不写死行高 | 由固定高度（28 / 32 / 34 / 40 / 44）+ `flex items-center` 居中；文字行高 1.4 内联 |
| 表格单元格 | 包装层 `line-height: 1` + `align-middle` | 行高由 `--table-row-height 36` 决定（§4.2） |
| 标题 16 / 18 / 20 | 24 / 24 / 28 | §21.1 表 |
| meta 12 | 17（1.4） | `--text-meta` / `--text-label` |
| tag 11 | **14** | `--text-tag`（`--sg-leading-2xs`）；移动不得覆盖 |
| 日历 / Markdown / 其它例外 | **以 §21.1.1「行高唯一映射 + 例外登记表」为唯一口径** | 任何章节不得自定行高；未登记值一律违规 |

### 21.3 全场景字阶登记表（v3.0 强制）

> 读法：一行 = 一个场景；列 = 该场景**允许出现**的字号档；未出现的档即该场景**禁止**使用。所有场景合计的用档集合 = {11, 12, 14, 16, 18, 20}，**不得超过 6 种**。

| 场景 | 11 | 12 | 14 | 16 | 18 | 20 | 说明（哪个元素用哪一档） |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | --- |
| **AI 输入框**（`ScopeComposer`：记录页 / 对象页 / 搜索页 / 移动端） | ✓ 极少数（计数徽标） | ✓ | ✓ | ✓（仅手机输入例外） | — | — | 输入文本 14/24（**手机 16/24 平台例外**）；placeholder 14/400；推荐字 chips 12/500；作用域/目标选择与工具按钮 14/500；`@` 提及弹层标题 14/500 + 副信息 12/400；字数/提示 12/400；移动端输入 16/24 |
| **右侧栏**（`DetailPanel` 家族 · 9 类对象 + 日历右栏） | ✓ 标签胶囊 | ✓ | ✓ | ✓ | — | — | 标题 16/24/600；分组标题 12/17/600 大写；字段名 12/17/500；字段值 14/24；元信息 12/400 tabular；次/幽灵/危险按钮 12/17/500，主 CTA 14/500；长文本 14/24；顶栏关闭 12/17/500；手机输入 16 例外 |
| **视图 · 表格**（`DataViewTable` / `ObjectTable`） | ✓ 标签胶囊 | ✓ 表头 600 / 徽标 500 / 行内操作 500 | ✓ 主列 500 · 正文 400 · 数值日期 400 | — | — | — | §4 / §24.8：表头 12/600，主列 14/500，数值日期 14/400 tabular，徽标 12/500，标签 11/500，操作 12/500 |
| **视图 · 看板**（`DataViewBoard`） | ✓ | ✓ | ✓ | — | — | — | 列头 12/600 + 计数 12/500 tabular；卡片标题 14/500（2 行截断）；卡片 meta 12/400；列内操作 12/500 |
| **视图 · 画廊**（`DataViewGallery`） | ✓ | ✓ | ✓ | — | — | — | 卡标题 14/500；摘要 14/400（2 行截断）；meta 12/400；标签 11/500 |
| **视图 · 列表**（`DataViewList`） | ✓ | ✓ | ✓ | — | — | — | 行标题 14/500；meta 12/400 tabular；行高 40（单行）/ 56（含 meta 行） |
| **视图 · 动态**（`DataViewFeed`） | ✓ | ✓ | ✓ | — | — | — | 动作句 14/400 + 对象标题 14/500（行内）；时间 12/400 tabular |
| **视图 · 时间线**（`DataViewTimeline`） | ✓ | ✓ | ✓ | — | — | — | **条目标题 14/500**（修 R31 P0-1/P2-4）；日期轴标签 12/600 tabular；日期 12/400 |
| **视图工具栏 / 视图标签条** | — | ✓ | ✓ | ✓ | — | — | 视图标签 14/500；工具按钮 14/500（紧凑 28 高时 12/500）；弹层标题 16/600；字段配置项 14/500 + 辅助 12/400 |
| **内容页 · Markdown 渲染**（§6 / §21.4） | — | ✓ code / 图注 | ✓ 正文 / h3 / h4 | ✓ h1 / h2 | ✓ 文档标题 | — | 文档 18 / h1 16 / h2 16 / h3 14 / h4 14 / body 14 / code 12 / caption 12（**全部映射进 6 档**） |
| **内容页 · 非 Markdown UI** | ✓ | ✓ | ✓ | — | ✓ | ✓ | 页头 20/600（列表型页）或文档标题 18/600（笔记正文页）；元信息 12/400；字段 14 |
| **设置页**（桌面 + 手机同档） | — | ✓ | ✓ | ✓ | — | ✓ | 页标题 20/600；分组标题 **16/600（手机同为 16，不降档）**；行标签 14/500；描述 12/400；状态值 12/400 tabular；按钮 小 12/500（高 28 桌面 / 40 手机）+ 主 14/500（高 34）；输入 14（手机 16 例外）；空态 14/400 |
| **日历**（§10.10 E / §25.5） | — | ✓ | ✓ | ✓ | ✓ | — | 年月标题 16/600；日期数字 18/600；农历/星期/休班角标/计数 12；面板日期标题 16/600；条目 14/500 + meta 12/400；空态 14/400；手机紧凑月历 12/600 |
| **记录页**（§26.2） | ✓ 徽标 | ✓ | ✓ | ✓ | — | ✓ | 页头 20/600；块标题 12/600 大写；行标题 14/500 + meta 12/400 tabular；今日状态值 14/500 tabular；空态标题 16/600 + 说明 14/400；推荐字 12/500 |
| **左侧栏**（§27） | ✓ 计数徽标 | ✓ 分区标题 | ✓ 项 / 子项 | ✓ 品牌 700 | — | — | 品牌字标 16/700；分区标题 12/600 大写；一级项 14/500；flyout 子项 14/400；计数徽标 11/500 tabular |
| **对象总览**（§26.3） | ✓ | ✓ | ✓ | — | — | ✓ | 页头 20/600；卡标题 14/500；摘要 14/400（1 行）；meta 12/400 |
| **搜索 / 历史 / 回收站 / 待确认** | ✓ | ✓ | ✓ | — | — | ✓ | 页头 20/600；结果标题 14/500；摘要 14/400；meta 12/400 tabular |
| **移动端（全部页面）** | ✓ | ✓ | ✓ | ✓（仅输入控件 + 16 档标题） | — | ✓ | 与桌面**同一套档位**；唯一额外 = 输入控件 16/24 平台例外；底部 Tab Bar 文案 12/400 + 徽标 11/500；移动页头 20/600（滚动压缩 `.sg-large-title--compact` 16/24 为唯一降档例外，§21.1.1） |

#### 21.3.1 同角色唯一档位表（Item 146 强制）`[N]`

> 审计 §5 结论：「看起来不统一」的真因是**同一角色跨档漂移**。下表逐角色定唯一值，验收可直接比对 computed style。

| 角色 | 唯一值（字号 / 字重 / 行高） | 登记与禁止 |
| --- | --- | --- |
| 卡片 / 列表 / 看板 / 画廊 / 表格标题（含对象总览卡） | **14 / 500 / 24** | `text-body font-medium text-ink`；对象总览卡标题 16/500 已由 Item 159 收敛为 14/500（§26.3 同步）；禁止 16/600 并存 |
| 页头 / 页标题 | **20 / 600 / 28** | 内容页文档标题 18/600/24；Markdown `#` 16/600 属文内标题（§21.4） |
| 区块 / 弹层 / 右侧栏标题 | **16 / 600 / 24** | 分组标题大写微标签 12/600（下述） |
| 表头 | **12 / 600 / 17** | 唯一；不得写 1.4 近似值（§4.1 / §22.7） |
| 分组标题（表格 / 列表 / 画廊 / 看板分组行） | **12 / 600 / 17** + 计数 **12 / 400 / 17 tabular** | 行高 32；`aria-expanded`（§24.8.1） |
| 字段名 / label | **12 / 500 / 17** | `ink-muted` |
| 字段值 / 正文 | **14 / 400 / 24** | 空占位同档（§4.3.1） |
| 标签胶囊 `.sg-tag` | **11 / 500 / 14** | 11 档唯一内容场景；超长 12ch truncate + title（§22.4） |
| 状态 / 枚举 / 优先级 | 表格 `StatusCell` **12 / 500 / 17**；徽标 `StatusBadge`（详情/卡片）**12 / 600 / 17** | **二者各自唯一、不得混用**（表格不套 `StatusBadge` pill）；`StatusBadge` 字重只允许 **600**（400 仅描述型文字、不用于 badge；500 不用于 badge）——本条为「12/500 vs 600 选一」的定稿口径 |
| 计数 / 元信息 | **12 / 400–500 / 17 tabular** | 禁止 19.5/20/14 |
| 按钮：25–28 高（工具条 / 行内 / 面板紧凑） | **12 / 500 / 17** | §22.2 small |
| 按钮：32 / 34 高（页头 CTA / 次按钮 / 弹窗主 CTA） | **14 / 500 / 24** | 按**高度**分档，不按角色自选；34 主操作同为 14/500 |
| 输入框（搜索 / 设置 / 抽屉 textarea / AI composer） | 桌面 **14 / 400 / 24**；手机 **16 / 400 / 24** | full 与 bottom 变体同规则；镜像层同步；placeholder 同档；手机为唯一断点例外 |
| 日历 | 按 §10.10 E（**行高例外家族**，§21.1.1 已登记） | 保留视觉，不改档 |
| Markdown | 按 §21.4（**行高例外家族**，§21.1.1 已登记） | 仅 katex 需改绝对档 |

**禁止**：同一角色两套档位（卡标题 16/500 vs 14/500；工具栏按钮 12 vs 页头 14 按角色而非高度选）；环境变量 / 断点 / `@container` 覆盖字号或行高；徽标/标签互串（标签当徽标用，§22.4）。

### 21.4 内容页 Markdown 映射（并入 6 档）

| 元素 | 档 | 字重 | 行高 | 备注 |
| --- | ---: | ---: | ---: | --- |
| 文档主标题 `.doc-title` | **18** | 600 | 1.35 | 唯一 18 档；消费点：笔记阅读页主标题（`ObjectWorkspace`，Item 164 落库） |
| `h1` | **16** | 600 | 1.4 | 与 `h2` 同号，靠上边距区分 |
| `h2` | **16** | 600 | 1.45 | |
| `h3` | **14** | 600 | 1.5 | 与正文同号，靠 600 字重区分 |
| `h4` | **14** | 600 | 1.55 | |
| `p` / `ul` / `ol` / `blockquote` | **14** | 400 | 1.7（≈24） | 嵌套列表不缩字号 |
| 行内 `code` / 代码块 `pre code` | **12** | 400 | 1.5 / 1.6 | `--font-mono` |
| 图片说明 / 来源 / 时间 | **12** | 400 | 1.5 | ink-subtle / ink-tertiary（§17 CSS 已改 `--fs-12`） |
| 文内表格 | 表头 **12**/600、单元格 **14**/400 | — | 34 / 36 | 同 §4 |

> 结论：**Markdown 渲染不再单列一套字阶**——它是 6 档的子集（12 / 14 / 16 / 18），与全站同源；不允许再出现 em 相对字号或 `max(…)` 动态字号。

### 21.5 跨场景统一规则（「统一不是只有一个字号」）

1. **同角色同档**：任何场景里同一角色必须同档同字重——「字段名」永远是 12/17/500 `ink-muted`、「字段值」永远是 14/24/400 `ink`、「块/分组标题」永远是 12/600 或 16/600（二者按层级二选一，同一层级不得两种）、「主标题」按页面类型固定为 18/600 或 20/600。
2. **层级只用 4 档做「标题」**：内容内最多出现 2 级标题（16/600 → 12/600 分组），不再用 18/20 做区内标题。
3. **禁止 em / rem 相对字号**：全部走 `--fs-*` / 语义档 token；禁止 `text-[13px]`、`text-[0.85em]` 一类字面量（§30 复核）。
4. **禁止在断点里覆盖字号**：`@media` 只允许覆盖间距 / 热区 / 列数 / 布局，覆盖字号唯一例外 = 手机输入控件 16/24（§12 / §28.6）。
5. **字重只 3 档 + 1 例外**：400 正文 / 500 控件与强调 / 600 标题表头 / 700 仅品牌字标。
6. **禁止断点 / 容器查询覆盖行高**（不只字号）：与 #4 同口径，唯一例外 = 手机输入控件 16/24（字号+行高成档）。
7. **行高唯一口径**：全站行高以 §21.1.1 为准；任何章节（文档 / 评论区 / 日历 / 设置）不得自定行高；例外必须先登表。

### 21.6 复核规则（可实测断言，供 §31 / 后续 worker 验收）

| 断言 | 口径 |
| --- | --- |
| 全站计算字号集合 | 遍历全页文本节点 `getComputedStyle(el).fontSize` → 集合 ⊆ `{11px,12px,14px,16px,18px,20px}`（**`badCount === 0`**；手机端同样成立，16px 输入例外在集合内） |
| 单页字号种类 | 每页不同字号值 ≤ 6（记录页 / 表格页通常 4–5 种） |
| 源码字面量扫描 | `grep -rE "text-\[[0-9]+px\]|text-\[[0-9.]+em\]|font-size:\s*[0-9]+px" src` → 仅允许 token 定义文件（`src/index.css` 的 `:root`/`@theme` 与 `src/design/*`） |
| 禁用档位 | 源码与运行时不出现 10 / 13 / 15 / 17 / 22 / 28 号字（§16 落地页 CSS 例外，且必须包在落地页作用域内） |
| 场景登记表 | 逐页对照 §21.3：该场景列出的档为允许集合，超出即违规（如设置页出现 18、视图卡片出现 16） |
| 行高 | 正文 14/24；meta 12/17；标题 16/24、18/24、20/28；tag 11/14；**全站行高集合 ∈ §21.1.1「唯一映射 + 例外登记」**（`FONT_SCAN` 升级为 `STYLE_SCAN`，未登记值 fail）；控件由高度居中 |
| 同角色映射 | §21.3.1 逐角色断言：卡标题 14/500、表头 12/600/17、字段名 12/500、字段值 14/400、页标题 20/600、文档标题 18/600、tag 11/14/500、`StatusCell` 12/500 vs `StatusBadge` 12/600、按钮按高度（28→12/500，32/34→14/500）、输入框桌面 14/24 / 手机 16/24 |
| 占位符 | 空值 `—` 与同列实值**同 fontSize / fontWeight / lineHeight / align**（表格、列表、画廊 meta 逐列扫） |
| 输入框 | AI composer（桌面 full/bottom + 镜像层）computed 14/24；搜索框 14/24；手机 16/24；禁止 `leading-relaxed`（22.75）与 16/26 |
| katex | `.sg-md .katex` computed fontSize ∈ {14,16} 六档，无 `1.06em`；`uiV3Tokens.test.ts` allowlist 不得包含 `1.06em` |
| 断点覆盖 | `@media` / `@container` 内不得出现字号或行高覆盖（唯一例外手机输入 16/24） |
| 字重 | 全站 `font-weight: 700` 仅 1 处（品牌字标）；无 800/900 |
| 数字 | 所有 `tabular-nums` 声明命中日期 / 金额 / 计数 / 进度 / 徽标数字（§4.4 / §22.8） |

### 21.7 禁止用法

- 禁止为「看起来更重要」而新造字号档（只允许 400/500/600 + ink 色阶 + 16/600 标题 + 留白）。
- 禁止在组件内写 em/rem/clamp 字号；禁止用 `scale()` 变相改变字阶。
- 禁止把 11 档用于正文或字段值；禁止把 16/18/20 用于表格单元格或卡片 meta。
- 禁止手机断点降档（设置分组标题 16、卡片标题 14 等与桌面一致）。
- 禁止 Markdown 渲染自造字阶（如 h2 15、h1 22、正文 15.5）。
- 禁止未登记行高（值不在 §21.1.1 表内）；禁止在 `@media` / `@container` 内覆盖行高；禁止 em/rem 行高或字号（含 `.sg-md .katex` `1.06em`）。
- 禁止给 tag / kbd / 占位符单开字号或行高例外（已有登记除外）。

---

## 22. 组件规范目录 v3.0（anatomy / 状态 / 尺寸 / token / 禁止用法）`[N]`

> 组织方式沿用 v2.0 的 token 目录（§10）并补齐 v3.0 Owner 点名的样式项（标签 / 字段名 / 推荐字 / 表头 / 日期 / 空间）。每个组件给：**Anatomy（结构）· 状态 · 尺寸 / token · 禁止用法**。数值与 §7 / §10 / §21 一致；冲突时以本章 + §32 为准。

### 22.1 目录索引

| 组件 | 章节 | 说明 / 目标单实现 |
| --- | --- | --- |
| Button（三态 + disabled + sizes） | 22.2 | `uiKit.ts UI_BUTTON` + `.sg-btn*` |
| TextInput / Textarea / SearchInput | 22.3 | `.sg-input` / `.sg-settings-input` / `SearchInput.tsx` |
| Tag 标签胶囊 `.sg-tag` | 22.4 | `index.css .sg-tag` + `Tag.tsx` |
| 推荐字 SuggestionChip | 22.5 | `ScopeComposer` suggestion chips |
| 字段名 FieldLabel（label 列） | 22.6 | `DetailPanelProp` / `.sg-detail-prop__label` |
| 表头 TableHeader | 22.7 | `ObjectTable` / `DataViewTable`（`TABLE_TEXT.header`） |
| 日期 / 数字 DateNumber | 22.8 | `fieldDisplay`（§24.5） |
| StatusBadge / MetaChip / PriorityFlag / CountBadge | 22.9 | `StatusBadge.tsx` / `MetaChip.tsx` / `PriorityFlag.tsx` |
| Icon | 22.10 | `lucide-react` 统一尺寸 |
| Switch（移动端） | 22.11 | 设置页开关（§28.3） |
| Segmented / Tabs / PillToggle | 22.12 | `uiKit.ts UI_TABS` / `.sg-segment` |
| Card / Menu / Dialog / Sheet / Toast / Tooltip | 22.13 | `uiKit.ts UI_CARD` / `.sg-popover` / `.sg-sheet` |
| **DragHandle / DropIndicator** | 22.14 | v3.0 新增，跨 DataView / 右侧栏 / 字段配置唯一实现 |
| 通用禁止用法 | 22.15 | 全部件适用 |

### 22.2 Button（按钮）

**Anatomy**：`[可选 leading icon 14/16] + [label] + [可选 trailing icon / 快捷键帽]`，容器 `inline-flex items-center justify-center gap-1.5`。

| 变体 | 背景 | 文字 | 边框 | 字号/字重 | 圆角 | 高度 | 左右内边距 |
| --- | --- | --- | --- | --- | --- | ---: | ---: |
| primary | `--sg-accent-solid`（两主题 `#5e6ad2`） | `--sg-on-primary` `#ffffff` | 无 | 14 / 500 | md 8 | 34 | 12 |
| secondary | `--sg-surface-1` | `ink-secondary` | 1px `hairline` | 14 / 500 | md 8 | 32 | 10 |
| tertiary / ghost | 透明 | `ink-secondary` | 无 | 14 / 500 | md 8 | 32 | 10 |
| danger | 透明 | `status-danger` | 无 | 14 / 500 | md 8 | 32 | 10 |
| small（任意变体） | 同变体 | 同变体 | 同变体 | 12 / 500 | md 8 | **28** | 8 |
| icon-only | 同变体 | 图标 16 | 同变体 | — | md 8 | 28 / 32（容器方） | 命中区 ≥32×32 |

| 状态 | secondary 示例 | 规则 |
| --- | --- | --- |
| hover | 背景 `surface-3` + 文字 `ink` + 边框 `hairline-strong` | primary：`--sg-accent-hover`；tertiary：`surface-3`；danger：`status-danger` 10% 底 |
| pressed | 背景 `surface-4` + 文字 `ink` | primary：`--sg-accent-pressed` |
| focus-visible | 2px `--sg-focus-ring` + offset 1（`--sg-shadow-focus`） | 不可移除环 |
| disabled | `opacity 40%` + `cursor-not-allowed` | 不换色 |
| loading（新增） | label 保留 + 前置 14px spinner，禁止替换为省略号文案 | 高度不变 |

**禁止**：主 CTA 用 pill 圆角；primary 文字改深色（含 `dark:text-slate-950`，修 R31 P1-1）；hover 用大面积透明度变化；高度低于 28（桌面）/40（手机）；用 emoji 充图标；自写 `font-semibold` 覆盖 14/500。

**按钮字号按高度档（Item 146 · 全站唯一）**：桌面高 **28** → 12/17/500；桌面高 **32 / 34** → 14/24/500；手机按钮（min-h 40）沿用其桌面角色档位（小按钮 12/500、主 CTA 14/500），不得因触控加大高度而跳档；底部 Tab Bar 文案 12/400（§28.4）。**禁止**同一高度两档字号、禁止按角色（页头/工具条/面板）各自选档。

### 22.3 TextInput / Textarea / SearchInput（输入框）

**Anatomy**：`[可选 leading icon 14] + 输入区 + [可选 trailing icon / clear 按钮]`；外壳负责边框 + 圆角 + 焦点环，内部 `<input>` 保持透明底、无 outline。

| Token | 值 |
| --- | --- |
| 背景 / 文字 / 占位 | `surface-1` / `ink` / `ink-muted` |
| 边框 / 圆角 | 1px `hairline` / `md 8` |
| 字号 | **14 / 24**（桌面）；**16 / 24**（手机 `<768px` 平台例外） |
| 高度 | 单行 **34**（`--control-height-lg`）；工具条内紧凑 **32**；多行最小 88（AI composer）、抽屉长文本定高 108（4 行，§23.7） |
| 左右内边距 | 12（工具条紧凑 10） |
| hover | 边框 `hairline-strong` |
| focused | 边框 `hairline-strong` + **2px `--sg-focus-ring`**（`--sg-shadow-focus`）—— **输入框聚焦即显示环**（不是仅 `:focus-visible`） |
| invalid | 边框 `status-danger` + 焦点环改 `status-danger` 50% |
| disabled | `opacity 40%` + `cursor-not-allowed` |
| 快捷键帽（内联 `<kbd>`） | 12 / mono / 圆角 xs 4 / `surface-muted` 底（`ShortcutHelp` / `SearchInput` 内联；原全局 `.sg-kbd` 死样式 Item 143 已删除） |

**具体实现登记（修 R31 P1-2）**：`.sg-settings-input` 桌面 **14**（原 12）+ 聚焦 2px 环（原仅边框变色）+ 手机 16 生效；共享 `SearchInput` 输入字号 **14**（原 12，`text-label` → `text-body`）；`QuickAddShell` 内联输入**整体删除**（§26.1），其焦点环缺口随之关闭。

**禁止**：`focus:outline-none` 而无替代环；输入字号 12/13；桌面输入 16；手机输入 <16（iOS 自动缩放）；用 `placeholder` 充当字段名；多行文本域 `resize: both`。

### 22.4 Tag 标签胶囊（`.sg-tag`）

**Anatomy**：`[可选 11px mark / 6px 色点] + 文本`，`inline-flex items-center gap-1`，高度固定 20，内边距 `0 8`。

| 项 | 规范 |
| --- | --- |
| 字号 / 字重 | **11 / 500**（11 档唯一内容场景） |
| 行高 | **14**（`--text-tag` 11/14，§21.1.1；**移动断点不得覆盖行高/字号**） |
| 高度 / 圆角 | 20 / pill（999） |
| 内边距 | `2px 8px`（高度由行高 + padding 落到 20） |
| 背景 / 文字 | 稳定散列色相淡底 12% + 同色相文字（深浅主题各自 AA ≥ 4.5 的 variant）；中性标签走 `surface-3` + `ink-secondary` |
| 超长 | 单行 `max-width: 12ch` 截断 + `title` 全文；不做换行 |
| 溢出折叠 | 表格/卡片最多展示 2 个 + `+N`（`+N` 同 11/500，`ink-muted`） |
| 交互态 | 可点标签 hover：底色加深一档 + `ink`；focus-visible 2px 环 |
| 尺寸变体 | 仅 20 高（无大号）；右侧栏/列表/表格同尺寸 |

**禁止**：标签自选字号（12/13）；任意色相无序拼色（必须走散列色相函数）；超过 4 行换行；把标签当徽标用（状态走 `StatusBadge`）；把标签文字做 600 加粗。

### 22.5 推荐字 SuggestionChip（输入框前置推荐）

**Anatomy**：`[可选 14px 图标（如 Sparkles）] + 建议短句`，容器 `inline-flex items-center gap-1.5`；位于 composer 卡片内输入行上方（桌面右上/左上同行，移动端可横向滚动）。

| 项 | 规范 |
| --- | --- |
| 字号 / 字重 | **12 / 500** |
| 高度 | **24**（`--chip-height: 24px`），内边距 `0 8`，圆角 pill 999 |
| 颜色 | `surface-2` 底 + 1px `hairline` + `ink-secondary`；hover：`surface-3` + `ink` + `hairline-strong`；focus-visible 2px 环 |
| 点击热区 | 视觉 24，触控用 `::after { inset: -8px }` 扩到 **40**（手机上 24 视觉 / 40 热区） |
| 间距 | chip 之间 gap 6；行与输入行间 8 |
| 溢出 | 桌面最多 3 条（等宽自适应，超长 `truncate` + `title`）；手机单行横向滚动 + 右缘 24px 渐隐遮罩（修 R31 P2-7），滚动区 `scrollbar-width: none` |
| 空态 | 无推荐时不占位（不渲染空行） |

**禁止**：chip 用 14px 字号；chip 高度 28/32（那是按钮档）；chip 换行到第二行挤压 composer；在 chip 上用强调色实底（强调色留给主 CTA）。

### 22.6 字段名 FieldLabel（右侧栏 / 表单 / 字段配置共用）

**Anatomy**：`字段行 = [拖拽手柄 24×24（仅可排序场景）] + [label 列固定宽] + [value 列 minmax(0,1fr)]`。

| 项 | 桌面 | 手机 Sheet |
| --- | --- | --- |
| label 列宽 | **76px**（`--sg-detail-prop-label-w`） | **68px** |
| label 字号 / 字重 / 行高 | **12 / 17 / 500** | 同 |
| label 颜色 | `ink-muted` | 同 |
| label 基线 | `padding-top: 4px`（与值列 14/24 首行同基线） | 同 |
| 行最小高 | **32px**（`--sg-detail-row-min-h`） | **40px** |
| 行内边距 | `4px 8px`，label↔value gap 8 | `4px 8px` |
| 行 hover | 整行 `surface-muted` 62% + 圆角 4 | 同 |
| 长 label | `overflow-wrap: anywhere` 换行不骨折（最多 2 行） | 同 |
| 全大写分组标题（另一种「字段名」角色） | 12 / 17 / 600 / `ink-muted` / `+0.02em` / uppercase | 同 |
| 表单内 label（上置，仅表单弹窗/设置页） | 12 / 17 / 500 `ink-muted`，与控件间距 4（垂直字段） | 同 |

**禁止**：自写 label 宽（351px 那种撑满行）；label 用 14 号或 500 以上加重；label 换行后挤掉 value 列（必须 `minmax(0,1fr)`）；同一抽屉内混用「label 左置」与「label 上置」（§23 不允许）。

### 22.7 表头 TableHeader

| 项 | 规范 | token |
| --- | --- | --- |
| 字号 / 字重 / 行高 | **12 / 600 / 17（`--text-label` 12/17，§21.1.1 唯一行高表）** | `TABLE_TEXT.header` |
| 颜色 / 字距 | `ink-muted` / 0 | — |
| 高度 / 左右内边距 | **34** / **12** | `--table-header-height` / `--table-header-px` |
| 表面 | `surface-muted` 50% 混 `surface` | — |
| 对齐 | 与单元格同一 `columnAlignOf(col)`（§4.3）；排序箭头 `flex-row-reverse` 靠右（数值列） | `data-column-align` |
| hover（可排序） | 文字 `ink` + 箭头可见（默认 60% 透明） | — |
| 拖拽（列重排） | 整格可拖（6px 阈值）；拖动中 opacity 60%；落位 2px accent 竖线（§24.7） | `DragHandle` |
| 最小宽 | 数据列 56px；文字列 88px；禁止单字截断（≤2 字须完整显示或列降级） | — |
| 对照单一出口（Item 146） | `th` 与 `td` 同用 `getCellAlign(def)`；`th` 不得硬编码 `text-left`；`center` 列居中（§4.3.1） | `data-column-align`（`th`/`td` 同值） |
| gutter / 手柄不占流（Item 146） | 表头与行同 gutter 24（桌面）/ 40（触控）；列拖拽手柄**绝对定位在 gutter 内**，不挤 label；无 `canReorderRows` 仍占位 | `--sg-dataview-gutter` |
| sticky 表头（Item 146） | `position: sticky; top: 0; z-index: 2` + 不透明表头表面；滚动常驻 | — |
| hover 菜单（Item 146） | 表头 hover 显示菜单入口（列排序 ↑/↓、隐藏此列、按此列分组、字段配置…、自适应列宽）；表头右键同类菜单（§24.6.1） | — |

**禁止**：表头用 11/13/14 号；表头居中（唯一居中列 = 操作列）；自写字体覆盖（`TABLE_TEXT` 单一来源）；表头换行到 2 行（超长截断 + `title`）。

### 22.8 日期 / 数字 DateNumber（`fieldDisplay` 输出）

| 场景 | 格式 | 示例 | 字号 / 字重 |
| --- | --- | --- | --- |
| 表格 / 字段值 · 日期 | 本年内 `MM-DD`；跨年 `YYYY-MM-DD` | `12-28` / `2025-12-28` | 14 / 400 tabular |
| 表格 / 字段值 · 日期时间 | `MM-DD HH:mm`；今天/明天/昨天语义化 | `12-28 10:30` / `今天 18:00` / `明天 09:00` | 14 / 400 tabular |
| 卡片 / 列表 meta · 日期 | 同上短格式（不出现年份，跨年才带年） | `12-28` | 12 / 400 tabular |
| 只有时分（时刻列） | `HH:mm`，24 小时制 | `09:30` | 14 / 400 tabular |
| 相对时间（动态/活动流） | `刚刚` / `N 分钟前` / `N 小时前`（≤24h）/ 否则 `MM-DD` | `3 小时前` | 12 / 400 tabular |
| 持续时间 / 逾期 | `3 天` / `逾期 2 天`（danger 色文字，非底色） | — | 同所在档 |
| 金额 | 千分位；整数不带小数，有分则两位；≥1 万可用 `1.2 万` | `¥1,280` / `¥12.50` / `¥1.2 万` | 14 / 400 tabular |
| 计数 / 进度 / 子任务 | `2/5` / `60%` / `2/5`（子任务计数） | — | 14 / 400 tabular |
| 空值 | `—`（`ink-muted/70`，装饰） | — | 同所在档 |
| 日历日期数字 | 见 §25.5（18/600） | — | — |

**禁止**：原始 ISO（`2026-12-28T10:30:00+…`）出现在任何视图；日期用非 tabular；金额用无千分位裸数字；子任务/数组输出 `[object Object]`；英文月份/星期。

### 22.9 StatusBadge / MetaChip / PriorityFlag / CountBadge（状态与徽标）

| 组件 | Anatomy | 状态 | 尺寸 / token | 禁止 |
| --- | --- | --- | --- | --- |
| `status-badge` | pill + `[可选出 6px 色点 / 12px 图标] + 文本` | 静态（可点则加 hover/pressed/focus 三态） | 12 / **600**；内边距 `2px 8px`；语义淡底 10–12% + 语义边 40% + 语义文字；neutral 走 `surface-3` + `ink-secondary` | 用实色饱和底；11 号字；无文案只靠色点（状态需文案或 `title`） |
| `StatusCell`（表格窄版） | 6px 色点 + 文本 | — | 12 / 500，无边框无胶囊 | 表格里套 pill（占宽） |
| `MetaChip`（分类/周期/站点 chip） | `[12px icon] + 文本` | 可点则三态 | 12 / 500；高 22；圆角 sm 6；`surface-3` 底 + `ink-secondary` | 与 `.sg-tag` 混用（tag = 用户标签 11/500 pill；chip = 系统枚举 12/500 sm） |
| `PriorityFlag` | 旗标 icon 14 + 文本（详版）或仅旗标（表格 sm） | — | 14 / 500 详版；12 / 500 表格 sm | 自造优先级色（必须走语义色表） |
| `CountBadge`（计数角标） | 文本数字 | — | 11 / 500 tabular；高 16；`px-1.5`；round-full；`surface-3` + `ink` | 用 12+ 挤占 Tab/导航；把角标做内容 |

> **字重定稿（Item 146 · §21.3.1）**：`StatusBadge` = **12/600**（详情/卡片 pill 徽标，字重只允许 600——400 仅描述型 `MetaChip`、500 不用于 badge）；表格内 `StatusCell` = **12/500**（裸文本 + 色点，无胶囊）。二者各自唯一、不得混用（表格不套 `StatusBadge`）。

### 22.10 Icon（图标）

| 项 | 规范 |
| --- | --- |
| 来源 | `lucide-react`（唯一来源，不混用 emoji / 自绘 SVG，除品牌 Logo） |
| 尺寸档 | **12**（徽标/角标内）、**14**（紧凑表格行内 / 图标按钮小档 / 输入框前缀）、**16**（默认：按钮 / 导航 / 工具栏）、**20**（大图标：空态可选、日历图标按钮档为 24 按钮内 16） |
| 描边 | 默认 `stroke-width: 2`（lucide 默认），不混 1.5/2.5 |
| 颜色 | 随所在文字语义色（`currentColor`），不做双色图标 |
| 图标 + 文字间距 | 4–6px（`--sg-space-1` / `--sg-space-1-5`） |
| 命中区 | 可点图标容器 ≥ 28×28（桌面）/ 40×40（手机）；纯装饰图标 `aria-hidden="true"` |
| 旋转/动效 | 仅 spinner（`animate-spin`）与展开 chevron 90°/180°（120ms） |

**禁止**：图标 13/15/18/22 等非档位尺寸；用字符（`✕` 用 icon `X`，`…` 用 icon `MoreHorizontal`）；用图标替代状态文案；同一语义两种图标（删除统一 `Trash2`，关闭统一 `X`，拖拽统一 `GripVertical`）。

### 22.11 Switch（移动端设置开关）

**Anatomy**：`设置行 = [标题 14/500 flex-1 min-w-0] + [状态文案 12/400 ink-muted shrink-0] + [Switch 44×26 shrink-0]`，行高 **44**，gap 12，顺序固定为「标题 → 状态 → 开关」（修 R31 P0-3 的错序）。

| 项 | 规范 |
| --- | --- |
| 轨道 | 44×26，pill；on = `--sg-accent-solid`；off = `surface-4` + 1px `hairline-strong` |
| 滑块 | 22×22 白圆，inset 2，on 时右移 18；`--sg-shadow-card` |
| 动效 | 140ms ease-out；`prefers-reduced-motion` 关闭 |
| 命中区 | 轨道 44×26 视觉，命中区 ≥ 44×40（外层 label 整行可点） |
| 状态文案 | `开` / `关`（12/400 `ink-muted`），位于开关左侧 —— 阅读顺序「动效 开 [开关]」 |
| 桌面 | 沿用原生 checkbox 26px（R31 P0-3 要求桌面不回归） |

**禁止**：`flex-direction: row-reverse` + `width:100%` 的 label 规则（P0-3 根因）；开关溢出卡片；把状态字放到标签左侧。

### 22.12 Segmented / Tabs / PillToggle

| 组件 | Anatomy | 状态 | 尺寸 | 禁止 |
| --- | --- | --- | --- | --- |
| segmented（`.sg-segment`） | 容器 `surface-3` + 滑块 | selected = `surface-2` 抬升 + `ink`；hover `surface-3` | 视觉 32 / 热区 40；14/500（手机紧凑 32 视觉） | 选中用 accent 实底；分段超 4 项 |
| tabs（`UI_TABS` / `UnderlineTabBar`） | 标签项 + 计数徽标 | selected = `surface-2` + `ink`；overflow → 横向滚动 + 左右渐隐 +「更多」下拉（`data-dataview-tabs-fade`；修 P2-4） | 高 32（页签 36）；14/500；视图标签最小宽 **64**（不裁单字） | 视图标签被裁成「审计-」（P2-4） |
| pill-toggle（视图/筛选切换） | 文本 / 图标 + 文本 | 同 tabs 三态 | 高 32（小 28）；左右 12；14/500 | 主 CTA 用 pill |

### 22.13 Card / Menu / Dialog / Sheet / Toast / Tooltip

| 组件 | Anatomy | 尺寸 / token | 禁止 |
| --- | --- | --- | --- |
| `card`（列表卡 / 视图卡） | 头部（标题 + 操作）+ 正文 + 底部 meta | `surface-1` + 1px `hairline` + 圆角 lg 12 + 内边距 12 | 装饰性投影；嵌套 card 超过 2 层 |
| 对象总览卡 | meta 行 + 标题 + 摘要（§26.3） | 单卡高 **≤88**（目标 76）；内边距 **12 / 8**（`px-3 py-2`，纵向密度补偿，§26.3）；1px `hairline`；hover `hairline-strong` + `surface-2` | 单卡 108 高三行松排版（P2-5） |
| `menu-panel` / popover | 分组 + 项（可选 icon + 快捷键帽） | `surface-3` + 1px `hairline` + lg 12 + p-6；项高 32；项文字 14/400–500；定位 clamp 到内容区（左边界 `minLeft ≥ 内容区左缘/侧栏右缘 + 8`，Item 143 `clampPopoverLeft`；不压导航轨，修 P2-4） | 压住侧栏 rail；项高 28 以下；弹层高 >80vh 不内滚 |
| `dialog` | 头部（标题 16/600 + 关闭）+ 正文 14 + 底部操作 | `surface-1` + `hairline` + xl 16 + 内边距 16；`--sg-shadow-popover`；Esc 关闭 + 焦点陷阱 | 头部标题用 14/18；无关闭按钮 |
| `sheet`（手机底部） | 顶栏 44（关闭 40×40 命中）+ 内容滚动区 + 底部操作 | 顶部圆角 xl 16；`--sg-shadow-sheet`；顶栏图标命中 ≥40（修 P1-3） | 顶栏按钮 36 高（P1-3）；Sheet 打开时底部 FAB 仍可见（P1-6） |
| `toast` | 文案 + 可选操作 | `surface-1` + `hairline` + lg 12；说明 12/17；底部居中 / 右下 16 边距 | Toast 承载主要操作；文案换成 14 |
| `tooltip` | 文本 | `surface-3` + `hairline`；12/400；最大宽 260；延迟 300ms | tooltip 内放交互元素 |

### 22.14 DragHandle & DropIndicator（v3.0 新增，跨组件唯一实现）

> Owner：「拖拽时候实时显示位置；以及拖拽的提示图标；表格也要能够拖拽；字段布局」。`DragHandle` 与 `DropIndicator` 是 **DataView 拖拽（§24.7）与右侧栏字段拖拽（§23.6）共用的唯一两份实现**，各业务不得自造手柄或指示线。

**DragHandle**

| 项 | 规范 |
| --- | --- |
| 图标 | `GripVertical`（6 点）**14px**，颜色 `ink-muted`，hover `ink` —— 全站拖拽手柄**唯一**图标 |
| 尺寸 | 视觉 14；命中区 24×24（桌面）/ 40×40（触控）；圆角 sm 6；hover 底 `surface-3` |
| 出现规则 | 行/表头 hover 时 `opacity 0 → 1`（120ms）；键盘焦点进入该行时始终可见；`@media (hover: none)` 触控设备始终可见（40% 透明 → 按压 100%） |
| 光标 | default `grab`，拖拽中 `grabbing` |
| 可及性 | 原生 `<button type="button">`；`aria-label="拖拽移动 <名称>"`；`aria-roledescription="拖拽手柄"`；聚焦后 Space 拿起（§29.3） |
| Token | `--sg-drag-handle-size: 14px`；`--sg-drag-handle-hit: 24px`（触控 40） |

**DropIndicator（落位指示）**

| 项 | 规范 |
| --- | --- |
| 形态 | **实时插入线**：`2px solid var(--sg-accent-solid)`；列/字段间为竖线（高度 = 目标行高或列高），行/项间为横线（宽度 = 列表宽）；长度贯穿目标跨距；线两端可带 4px 圆点 |
| 出现时机 | 拖拽指针进入可落位区域后**每帧实时**更新位置（不等待松手）；离开区域即隐藏 |
| 原位占位（拖拽源） | 原位置 `opacity 38%` + 1px 虚线 `accent 50%` 边框（不塌陷布局） |
| 拖拽浮层（DragOverlay） | `surface-2` 底 + 1px `accent-solid` 边 + `--sg-shadow-popover`，圆角 8；卡片/行/字段保持原尺寸；`pointer-events: none` |
| 目标容器高亮（跨列） | `surface-3` 底 + 1px `accent 50%` 边框（`data-drop-target`） |
| 禁止落位 | 光标 `not-allowed` + 无指示线（不显示假落点） |
| Token | `--sg-drop-indicator-width: 2px`；`--sg-drop-target-border: 1px solid color-mix(in srgb, var(--sg-accent) 50%, transparent)` |
| 动效 | 指示线即时（无过渡）；浮层 120ms ease-out 缩放 0.98→1；`prefers-reduced-motion` 全关 |
| 播报 | 落位变化时 `aria-live="polite"` 播报「<被拖项> 将移动到 <目标位置>」（§29.5） |

**通用拖拽手势（四类拖拽共用）**：PointerSensor 6px 位移阈值起拖；触控长按 220ms（8px 容差）；拖后 60ms 抑制合成 click（不误触打开详情）；Esc 取消并回到原位；容器边缘 40px 内自动滚动（≤12px/帧）；`touch-action: manipulation`；拖拽中 `body { cursor: grabbing; user-select: none }`。

**禁止**：自造手柄图标（`≡`、`⋮⋮`、文字「拖」）；松手后才显示落点；拖拽不显示原位占位导致列表跳动；指示线用 1px/3px 或非 accent 颜色；把整行任意位置都做成拖拽热区（必须从手柄起拖，防止与行点击冲突）。

### 22.15 通用禁止用法（全部件适用，§31 逐条验收）

1. 硬编码字号 / 行高 / 颜色 / 圆角 / 间距（必须走 §30 token）。
2. 自造档位值（11/12/14/16/18/20 之外的字号、28/32/34 之外的控件高度、4/6/8/12/16 之外的圆角、4/8/12/16/20/24/32 之外的间距——6px 半档仅限已登记处）。
3. 组件状态缺失（hover / pressed / focus-visible / disabled 至少四态；可点组件）。
4. 删除 outline 而无 2px 焦点环替代。
5. 用强调色实底做非主 CTA；用 pill 做主要按钮；用渐变 / spotlight / 装饰投影。
6. 同一角色两套外观（如两个对象侧栏的 label 布局不同、两个视图的卡片标题不同字号）。
7. 组内自写布局取代共享组件（新增「某对象专属的抽屉字段布局」「某对象专属的表格」= 违规）。

---

## 23. 右侧栏统一规范 v3.0（`DetailPanel` 家族 · 9 类对象 + 日历右栏）`[N]`

> Owner：「右侧栏：对齐、字段布局、字体大小，也可以参考 notion 的右侧栏可以对字段进行拖拽调整，本质也是跟多维数据库的交互」「右侧栏复用」「日历……右侧栏要跟其他一样」。
> 本章在 §10.8 基础上**定稿**：**一个组件族、一套几何、一处宽度偏好、一种字段行布局、一套字段拖拽排序**；同时修正 R31 P0-2（默认 400 触发 stack、label 351px、task/idea/media 自写布局）。

### 23.1 组件族与覆盖矩阵（唯一实现）

| 组件 | 职责 | 文件（目标） |
| --- | --- | --- |
| `DetailScaffold` | 外壳 + **44px 顶栏**（左置关闭 / 二级返回）+ **唯一滚动容器** `[data-detail-scroll]` + 呈现形态 `drawer / sheet / calendar` | `src/components/shared/DetailScaffold.tsx` |
| `DetailPanelBody` | 正文容器（padding 16、分组间距 24、纵向 flex） | `DetailPanel.tsx` |
| `DetailPanelSection` | 分组（12/600 大写标题 + 可选计数 + hairline 分隔） | 同上 |
| `DetailPanelProps` / `DetailPanelProp` | 字段行容器 / 单行（label 76 + value，可带 `dragHandle`） | 同上 |
| `DetailPanelFieldList`（v3.0 新增） | 可拖拽排序的字段行列表（包装 `DetailPanelProps`，接入 `DragHandle` / `DropIndicator`） | 同上 |
| `DetailTitleField` | 标题域（16/24/600 最多 2 行 + 点击进入单行编辑） | 同上 |
| `DetailPanelStickyFooter` / `DetailPanelActions` / `DetailOverflowMenu` / `DetailPanelDangerZone` | 底部操作 / 按钮组 / 溢出菜单 / 危险区 | 同上 |
| `DetailPanelResizer` | 左缘 8px 拖拽手柄（键盘 ←→、双击复原） | `DetailPanelResizer.tsx` |
| `CalendarDayPanel` | 日历右栏（同族，仅内容为按类型分组的当日列表 + 二级详情） | `src/features/calendar/CalendarDayPanel.tsx` |

**覆盖矩阵（v3.0 必须全部达标）**

| # | 对象 / 场景 | 现状（R31） | v3.0 要求 |
| --- | --- | --- | --- |
| 1 | 待办（`ObjectWorkspace` 抽屉） | label 76 与 stack 混排 | 全部字段行走 `DetailPanelFieldList`，单列 label 76 |
| 2 | 日程 | 全部 stack（label 351、行 54–56） | 同上 |
| 3 | 账单 | 同 2 | 同上 |
| 4 | 联系人 | 同 2 | 同上 |
| 5 | 自定义对象（含自定义 spec） | 同 2 | 同上（schema 驱动字段） |
| 6 | 任务（`TaskDetailView`） | `propCount = 0`，自写分区 | 改用 `DetailPanelBody/Section/FieldList`（保留执行分区，字段行走统一行） |
| 7 | 灵感（`IdeaDetailView`） | 同上 | 同上 |
| 8 | 媒体（`MediaDetail`） | 同上 | 同上（空态 / 画面描述 / OCR 为字段或长文本行） |
| 9 | 笔记（详情页 / 抽屉） | 阅读态自有版式 | 抽屉走同族；阅读态正文保留 Markdown 规范（§6 / §21.4） |
| 10 | 日历右栏（`CalendarDayPanel`） | 已并入 400 / DetailScaffold | 保持，并与本章其余规则同步（字段行/拖拽不适用于日历列表，但几何与顶栏同源） |

### 23.2 宽度与开合

| 项 | 规范 |
| --- | --- |
| 默认宽 | **400px**（`--sg-detail-drawer-w` / `DETAIL_PANEL_WIDTH.default`） |
| 可调范围 | **320–640**；左缘 8px 手柄拖拽（指针左移 = 变宽）；键盘 ←/→ 步进 8（Shift 32）；双击手柄复原 400；拖拽后 300ms 手势保护（不误触「点空白关闭」） |
| 持久化 | localStorage `shiguang_detail_panel_width`（**对象侧栏与日历右栏共享同一偏好**） |
| 让位规则（桌面 ≥1280） | 抽屉为 flex 成员（非覆盖），主区让位 400；主区 `min-w-0`；`data-detail-drawer-open` 标记。**Item 140 落库**：主区 `padding-right: var(--sg-detail-drawer-w)` 仅 `@media (min-width: 1280px)` 生效 |
| **<1280 覆盖层（v3.0 修 R31 P1-5）** | 视口宽 `≤ 1279px`（`--sg-drawer-overlay-max`）时抽屉改为**浮层覆盖**主区右缘（`position: absolute; right: 0; top: 0; bottom: 0`，`surface-1` + 左侧 1px `hairline-strong` + `--sg-shadow-popover`），**不压缩主区**（1024×640 主区保持 960 可用宽）；抽屉宽仍 ≤ `min(偏好宽, 40vw)` 夹持（1024 → 400；768 → 307）；带 14% 遮罩（点遮罩 / Esc / 顶栏关闭）+ `xl:hidden` 遮罩在 ≥1280 隐藏。**Item 140 落库**：`ObjectDetailDrawer` 的 `sg-detail-drawer-backdrop` 由 `lg:hidden` 改 `xl:hidden`，`index.css` 增 `@media (min-width: 768px) and (max-width: 1279px) .sg-detail-drawer-panel { max-width: min(var(--sg-detail-drawer-w), 40vw) }` |
| 手机（<768） | 底部 `MobileSheet`（100% 宽、最高 92vh、顶部圆角 xl 16）；顶栏 44；`DetailPanelBody` padding 12、分组间距 12、label 68、行 40；输入控件 16 例外 |
| 滚动 | 仅正文区滚动（`[data-detail-scroll]`），顶栏与底部操作固定（布局铁律 §4.4） |
| 关闭路径 | 顶栏左置 `✕ 关闭`；`Esc`（二级详情先返回列表）；手机 Sheet 下滑 / 点遮罩 / 关闭按钮；关闭后清空选中对象 |

### 23.3 外壳与顶栏

| 项 | 桌面抽屉 | 手机 Sheet |
| --- | --- | --- |
| 外框 | 右侧栏 `surface-1` + 左缘 1px `hairline`（覆盖层模式再加 `--sg-shadow-popover`）；日历右栏为 `rounded-xl` 卡（§25.4） | `surface-1` + 顶部圆角 xl 16 + `--sg-shadow-sheet` |
| 顶栏高度 | **44**（`min-height: 44px`） | **44** |
| 顶栏内边距 | `0 16`（手机 `0 12`） | 同 |
| 关闭按钮 | **左置** `✕ 关闭`（`data-detail-close`）：12/17/500 `ink-secondary`，高 30、左右 8、圆角 md 8；hover `surface-muted` + `ink`；focus 2px 环 | 同文案，命中区 **40×40**（视觉可 30） |
| 二级返回 | `← 返回X`（`drawerBackLabel`），同关闭按钮样式 | 同 |
| 右侧操作 | 固定 3 图标（元数据 / AI 整理 / 删除）：30×30、gap 4、`ink-muted` → hover `ink` + `surface-muted`；删除 hover `status-danger` | 命中区 40×40 |
| 顶栏分隔 | 底部 1px `hairline` | 同 |

**禁止**：关闭按钮放右侧（日历、抽屉、二级详情全部左置）；顶栏随内容滚动；顶栏出现 4 个以上操作图标（其余进 `DetailOverflowMenu`）；抽屉内再嵌一个独立滚动区（必须唯一滚动容器）。

### 23.4 正文排版几何

| 项 | 桌面 | 手机 |
| --- | --- | --- |
| 面板内边距 | **16**（`--sg-detail-panel-pad`） | **12** |
| 分组（section）间距 | **24**（`--sg-detail-panel-gap: 24px`，显式值，不借 `--sg-space-5`） | **12** |
| 分组内元素间距 | 8 | 8 |
| 分组标题 | **12 / 17 / 600** / uppercase / `+0.02em` / `ink-muted`（+ 可选 14px 图标与计数 12/400 tabular） | 同 |
| 分组分隔 | 1px `hairline` + `padding-top: 8`（`DetailPanelSection divided`） | 同 |
| 标题 | **16 / 24 / 600**，最多 2 行截断 + `title` 全文；点击进入单行编辑（14/24 输入） | 16 / 24 / 600 |
| 字段行 | label 76 + gap 8 + value `minmax(0,1fr)`；行 min-h **32**；padding `4px 8px`；行间 1px `hairline` 60% | label **68**；行 min-h **40** |
| 字段值 | **14 / 24** / `ink`；`min-width: 0` + `overflow-wrap: anywhere`；数值/日期 14 `tabular-nums`（`fieldDisplay` 输出） | 展示同 14；输入控件 16/24 例外 |
| 字段 hover | 整行 `surface-muted` 62% + 圆角 4 | 同（触控无 hover） |
| 顶栏下首组 | 无额外上边距（正文 padding-top 16 承担） | 同 |

### 23.5 字段行布局与两列规则（v3.0 定稿，修 P0-2）

| 面板宽度 | 布局 | 说明 |
| --- | --- | --- |
| `< 520px`（含**默认 400**） | **单列**，每行 = label 左置 **76** + value `minmax(0,1fr)`，行 min-h 32 | **禁止**切 stack（label 上置）；`data-detail-panel-narrow="true"` 仅作状态标记（供样式微调），不影响行布局 |
| `≥ 520px`（`--sg-detail-two-col-min: 520px`） | 短字段可**两列并排**：`grid repeat(2, minmax(0,1fr))` + column-gap 12；**每列仍是 label 左置 76 + value**，行 min-h 32；label 上置的 `sg-detail-prop--stack` 行**废除** | 阈值推导：`2 × (76 + 8 + 值最小可读 150) + gap 12 + 面板左右 32 = 520`；长字段（描述/议程/备注）与长 chips 始终整行跨越两列 |
| 手机（任意宽） | 单列，label 68 / 行 40 | 输入控件 16/24 |

**判定函数（单一来源）**：`isDetailPanelTwoColumn(width) = clampDetailPanelWidth(width) >= 520`；`data-detail-panel-two-col` 属性驱动 `.sg-detail-prop-grid` 与 `.sg-detail-field-list` 的两列；**不再存在「宽 <460 回落单列 ⇒ 转 stack」的分支**。`detailPanelWidth.ts` 的 `twoColumnMinWidth` 由 460 改为 **520**，`isDetailPanelNarrow` 语义改为「非两列态」（仅标记）。

**两列实现（Item 140 落库）**：`[data-detail-panel-two-col='true'] .sg-detail-field-list { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); column-gap: 12px }`；长字段行带 `data-field-span="2"` → `grid-column: 1 / -1` 整行跨越（描述/议程/备注/执行目标等 `isShortDrawerField === false` 的字段）；短字段行仍 label 左置 76 + value。默认 400（`data-detail-panel-narrow='true'`）恒单列 flex。

**字段顺序（默认）**：标题 → 短字段（状态/优先级/日期/金额/分类…，按 schema 声明顺序）→ 长字段（描述/议程/备注）→ 关联（参与者/子任务/产物）→ 元数据（含系统字段）→ 危险区。

**禁止**：任何字段行自写 label 宽 / 行高 / 内边距（P0-2 的 label 351px、行 54–56）；同一面板混用 label 左置与 label 上置；两列并排时把 label 移到值上方；默认 400 面板出现两列；抽屉字段输入控件高于 40 或字号非 14（手机 16 例外）。

### 23.6 字段拖拽排序（Notion 风格 · 与 §24.7 同一套拖拽语义）`[N]`

> Owner：「也可以参考 notion 的右侧栏可以对字段进行拖拽调整，本质也是跟多维数据库的交互」。

| 项 | 规范 |
| --- | --- |
| 拖拽手柄 | `DragHandle`（§22.14）`GripVertical` 14px，位于 label 左侧（x = 行左 padding 内，宽 24）；行 hover / 键盘聚焦 / 触控设备时可见（其余时刻 `opacity 0` 不占位变化——手柄位置**恒占 24px**，避免 hover 时 text 跳动） |
| 起拖 | 仅从手柄按下起拖（6px 阈值）；行本体点击 = 编辑字段值（不冲突） |
| 拖拽中 | 被拖行成为浮层（`surface-2` + 1px `accent-solid` + `--sg-shadow-popover`，高 32，右缘浅投影），原位置占位 `opacity 38%` 虚线框（不塌陷） |
| 实时落位指示 | `DropIndicator` 横线 2px `accent-solid`，宽度 = 字段列宽（值列右缘），位置随指针每帧更新；同时目标间隙预留 4px；指示线**仅在可落位时出现**（不可跨出当前分组 / 不可落在标题前） |
| 落位 | 松手即改顺序并**立即**重排 + 写入持久化；播报「<字段> 移动到第 N 位」 |
| 约束 | ① 标题不可拖（恒首位）；② 同分组内排序（默认；跨分组排序 v3.1 再开）；③ 元数据区内部可排序；④ 危险区不可拖；⑤ 不可把系统字段拖到用户字段之前（若拖到边界则吸附到允许的最近位置）；⑥ **待办 hero 三行（状态 / 截止 / 提醒）为固定主控件 `DetailPanelProps`，不参与字段拖拽**（Item 164 登记豁免，v3.1 再评估纳入） |
| 键盘 | 手柄为 `button`，`Tab` 可达；`Space` 拿起 → `↑/↓` 移动（指示线同步）→ `Space/Enter` 放下 → `Esc` 取消并还原；`aria-live` 播报 |
| 持久化键 | **localStorage `shiguang_field_order_v1`** = `{ "<specUrn>": string[] }`（字段 key 顺序，仅用户可见字段；未知 key 丢弃；schema 新增字段按默认顺序追加到末尾；空/损坏 → 回退默认顺序） |
| 与视图字段顺序的关系 | 右侧栏拖拽写 **spec 级**顺序；DataView 字段配置拖拽写 **view 级**顺序（§24.4）；读取优先级：**view 级 `fieldOrder`（仅 DataView 内） > spec 级 `shiguang_field_order_v1` > schema 默认顺序**；右侧栏恒读 spec 级（不随视图变） |
| 恢复默认 | 字段分区标题右侧（`DetailPanelFieldSection` 的 `DetailPanelSection actions` 槽，`[data-detail-field-reset]`，12/17/500 ghost；仅在该 spec 有持久化顺序时显示）提供「恢复默认顺序」；点击 = `clearFieldOrder(specUrn)` 并立即回退默认顺序（Item 140 落库） |
| 单测 | `fieldOrder.test.ts`：顺序合并 / 未知 key 过滤 / 新字段追加 / 视图级覆盖 spec 级 / 默认回退 / 手柄不可拖标题 |

**持久化数据结构（`shiguang_field_order_v1`）**

```json
{
  "urn:shiguang:object:todo:1": ["status", "priority", "due_at", "remind_at", "notes", "tags"],
  "urn:shiguang:custom:booklist": ["author", "status", "rating"]
}
```

**禁止**：拖拽只改 DOM 不改持久化；hover 才出现的 label 位移导致行高跳动；把整个字段行做成拖拽热区；跨过标题/危险区落位；与 DataView 字段顺序各存一份互不相干的偏好（必须共用 `shiguang_field_order_v1` 语义）。

### 23.6.1 Item 140 落地记录（阶段 4 · 右侧栏统一 + 字段拖拽 + <1280 覆盖层）`[N]`

| 项 | 落库 |
| --- | --- |
| 覆盖矩阵（§23.1 1–10） | 待办/日程/账单/联系人/自定义（`ObjectWorkspace`）＋任务（`TaskDetailView`）＋灵感（`IdeaDetailView`）＋媒体（`MediaDetail`）＋笔记抽屉（`ObjectWorkspace` 在 `inDrawer` 时走通用字段路径，阅读态整页仍保留 Markdown 版式）＋日历右栏二级详情，全部 `DetailPanelBody + DetailPanelSection + DetailPanelFieldSection(DetailPanelFieldList/DetailPanelProp)`；9 类抽屉 `propCount > 0`、`label.boxW === 76`、`row.minHeight === '32px'`、无 stack 行、无混排 |
| 统一原语 | `src/components/shared/DetailPanel.tsx` 新增 `DetailPanelFieldSection`（`DetailPanelSection` + `DetailPanelFieldList` + 分组标题右侧「恢复默认顺序」）与 `DetailPanelFieldItem.span?: 1 \| 2`（两列态长字段整行跨越）；`DetailPanelFieldList` 在 `order` prop 变化时清空 `pendingOrder`，保证恢复默认即时回退 |
| 任务 / 灵感 / 媒体 | 任务：属性行（状态 / 权限边界 / 发起人 / 预估时长）+ 保留执行目标 / 执行摘要 / 执行产物 / 执行日志分区；灵感：属性行（触发场景 / 下一步问题 / 提醒时间）+ 保留灵感正文 / 成熟度控制 / 关联对象分区；媒体：属性行（媒体类型 / 拍摄时间 / 时长 / 地点 / 回看状态）+ 保留画面描述 / OCR / 附件分区 |
| <1280 覆盖层（P1-5） | 见 §23.2（主区让位仅 ≥1280；1024×640 主区保持 960 可用宽，表头不再单字截断，composer chips 不裁） |
| 字段顺序共享 | 右侧栏拖拽写 spec 级 `shiguang_field_order_v1[urn]`；`dataViewModel.ts` 已按 `view.fields.order > shiguang_field_order_v1 > 历史 columns > schema` 解析（同一语义，视图级覆盖保留） |
| 实测脚本 / 证据 | `scripts/verify-item140-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR`）；截图与 metrics：`docs/design/ui-item140-shots/`；验收：`docs/design/ui-item140-acceptance.md` |

### 23.7 长文本 / chips / 按钮组 / 危险区 / 溢出（沿用 §10.8，v3.0 复核）

| 项 | 规范 |
| --- | --- |
| 长文本（描述 / 议程 / 备注 / 正文摘要） | 固定 **4 行**高度 = 24×4 + 12 = **108**（`--sg-detail-textarea-h`），内部滚动，`resize: none`；阅读态 14/24；空值显示淡 placeholder（`ink-muted`，不再留纯空白 108px，修 R31 P2-7） |
| 参与者 / 成员 chips | 行内 gap 6、纵向 gap 6、单行优先不换词、溢出截断保留 `title`；头像 20px + 名称 14/400 |
| 按钮组 | 二次/幽灵/危险混排 gap **8**、等高对齐、可换行；次按钮高 ≥30、左右 10、**12/17/500**；主 CTA 仅 1 个（`accent-solid` + on-primary，14/500，高 34） |
| 危险区 | 独立分组（`DetailPanelDangerZone`），标题同上，操作 `status-danger` ghost 按钮；不与普通字段同组 |
| 溢出菜单 | `DetailOverflowMenu`（`surface-3` + hairline + lg 12 + p-6，项高 32，14/400） |
| 焦点环 | 抽屉内输入 / 按钮 / 可焦点块统一 2px `--sg-focus-ring` |

### 23.8 禁止用法（本章专项，§31 逐条验收）

1. 任一对象抽屉出现 `.sg-detail-prop` 数量为 0（自写布局）——任务 / 灵感 / 媒体 必须接入。
2. 默认 400 面板出现 label 上置行 / 行高 54–56 / label 宽 >76。
3. 同一抽屉内 label 布局混排（部分左置部分上置）。
4. 抽屉宽度不读 `shiguang_detail_panel_width`；日历右栏与对象侧栏宽度不联动。
5. 关闭按钮位置/字号与 §23.3 不一致；顶栏高非 44。
6. 字段顺序不可拖拽或无持久化；拖拽无实时指示线。
7. 抽屉内出现第二个滚动容器或 `position: sticky` 的表单块。
8. 在本章之外新增对象专属的「抽屉样式变体」（必须先进规范登记）。

---

## 24. 视图体系：`DataView`（Notion 多维数据库风格基座）`[N]`

> Owner：「参考 notion 多维表格视图，建一个基础组件，然后不同对象复用视图代码；排序、查询、字段配置、拖拽调整位置（列，数据）都要有；单元格的高度与字体尽可能紧凑；交互很重要，比如拖拽时候实时显示位置；以及拖拽的提示图标；表格也要能够拖拽；字段布局」。
> 本章定义**一个基础组件 `DataView` + 对象适配层（schema）**；所有对象（待办/笔记/视觉/灵感/任务/剪藏/账单/日程/联系人/自定义）**只提供 schema / 列定义 / 渲染器**，不各写一套视图。组件清单与 props/持久化见 `docs/design/architecture-v3.md` §2–§3。

### 24.1 目标与铁律

1. **一套视图实现**：六种视图（table / board / gallery / list / feed / timeline）共享 `DataView` 外壳（视图标签 + 工具条 + 内容区 + 空态 + 分批），各视图只替换 `body`。
2. **对象只给 schema**：对象适配层 `ObjectViewSchema<T>` 描述字段（key / label / kind / options / align / writable / derived）、标题取值、行 id、对象写入口；**不写布局**。
3. **显示格式化层唯一**：所有视图的字段值输出走 `fieldDisplay`（§24.5）；对象页**不得**再传「原始值 render」。
4. **拖拽统一**：列重排 / 列宽 / 数据拖拽 / 字段布局四类拖拽共用 `DragHandle` + `DropIndicator`（§22.14）与统一手势（§24.7）。
5. **网格（grid）= 表格（table）**：原 AppFlowy「网格」与对象页原生表格是**同一视图**（`type: 'table'`，兼容别名 `grid`）；不再有两套「网格」。
6. **紧凑优先**：表头 34 / 行 36 / 单元格 12×6（§4）；卡片 padding 12；列表行 40；字阶只走 §21.3 视图行。

### 24.2 组件族（单一实现，文件规划见 `architecture-v3.md` §2）

| 组件 | 职责 |
| --- | --- |
| `DataView` | 外壳 + 状态协调（视图配置、排序、筛选、字段、分组、密度、拖拽上下文） |
| `DataViewTabs` | 视图标签条（切换 / 新增 / 重命名 / 复制 / 删除 / 溢出横向滚动） |
| `DataViewToolbar` | 统一工具栏（§24.6）：排序 / 筛选查询 / 字段配置 / 分组 / 密度 / 卡片尺寸 / 视图设置 |
| `DataViewTable` | 表格（= Notion Table）：表头拖拽重排 / 列宽拖拽 / 行拖拽（手动排序）/ 单元格渲染（`fieldDisplay`）/ 移动端卡片降级（§4.5） |
| `DataViewBoard` | 看板（= Notion Board）：按枚举/分组字段分列，跨列拖拽改字段值，列内排序，列折叠与计数，分批 60/列 |
| `DataViewGallery` | 画廊（= Notion Gallery）：封面 + 标题 + 摘要 + 标签 + meta，卡片尺寸 S/M/L |
| `DataViewList` | 列表（= Notion List）：行（标题 14/500 + meta 12/400），行激活进详情 |
| `DataViewFeed` | 动态（= Notion Feed）：按时间倒序的活动行（动作 + 对象 + 时间） |
| `DataViewTimeline` | 时间线（= Notion Timeline）：按日期字段横轴排布 + 日期列自适应 / 横向滚动指示；条目标题 14/500 |
| `DataViewFieldConfig` | 字段配置弹层（显隐 / 顺序拖拽 / 宽度 / 分组 / 派生字段过滤） |
| `DataViewSortPanel` / `DataViewFilterPanel` | 排序（最多 3 级）/ 筛选（条件组 + 关键词） |
| `DragHandle` / `DropIndicator` | §22.14（唯一实现） |
| `fieldDisplay` | 显示格式化层（§24.5，纯函数模块） |
| `useDataViewPrefs` | 视图配置读写（服务端 meta + localStorage，§24.4） |

> 例外（不进 `DataView`）：**灵感图谱**（`IdeaGraphView`，Cytoscape 懒加载，对象专属）；**视觉网格**（`MediaView` 图片墙 + Lightbox，可作为 `gallery` 的 `renderCover` 变体接入）。两者仍复用工具栏 token、字阶与 `fieldDisplay`。

### 24.3 视图类型矩阵

| 视图 `type` | Notion 对应 | 组件 | 必需 schema 能力 | 分组维度 | 拖拽能力 | 视图专属配置 |
| --- | --- | --- | --- | --- | --- | --- |
| `table`（别名 `grid`） | Table | `DataViewTable` | 任意 | `groupBy` 可选（**必须渲染**分组头 + 折叠，§24.8.1） | 列重排 · 列宽 · 行重排（手动排序）· 单元格 inline 编辑 | 字段顺序/隐显/宽度、密度 compact·default、行数上限、选择列（缺省关） |
| `board` | Board | `DataViewBoard` | 一个可作分组的 enum/status/priority 或 `boardField`（**仅 board 类型必需分组字段**；无则创建时置灰并说明，§24.3.1） | `view.groupBy ?? boardField`（下拉选项必须含 boardField，修复「显示不分组但已分组」） | 卡片跨列（**仅 `writableFields` 内**）· 列内排序 · 列重排 · 列折叠 | 分组字段、卡片字段（≤4）、卡片尺寸、隐藏空列 |
| `gallery` | Gallery | `DataViewGallery` | 任意 | `groupBy` 可选（**必须渲染**分节分组头 + 折叠） | 卡片重排（手动排序） | 封面字段（图片/首字）、卡片字段（≤3）、卡片尺寸 S/M/L |
| `list` | List | `DataViewList` | 任意 | `groupBy` 可选（**必须渲染**分组头 + 折叠） | 行重排（手动排序；分组时组内） | 显示字段（≤3 行 meta）、行高 40/56 |
| `feed` | Feed | `DataViewFeed` | 任意（需 `updated_at`/`created_at`） | **不支持**（工具栏分组控件置灰 + 可见说明「动态不支持分组」，不得可点无效） | — | 时间字段、条数（默认 50） |
| `timeline` | Timeline | `DataViewTimeline` | 日期 / 日期时间字段 | **暂不支持**（泳道未实现 → 控件置灰 + 可见说明「时间线暂不支持分组」；实现泳道后改为可选并登记） | 条目横向拖拽改日期（可写时） | 日期字段、刻度（日/周/月）、泳道字段 |
| `graph`（例外） | — | `IdeaGraphView` | idea 专属 | — | 节点拖拽（Cytoscape） | 见 `idea-graph-view.md` |

- 视图创建面板：类型选择用 6 项（table / board / gallery / list / feed / timeline）+ 名称；不可用类型置灰并给出原因（`role="button" aria-disabled` + 说明）。
- **分组能力 ≠ 可写能力（Item 146）**：只读对象（账单/日程/联系人/自定义）**不得**因字段 `writable:false` 而禁用分组；枚举/状态/优先级（含 `filterOnlyFields` 中的派生枚举如日程 `time_bucket`）与 `boardField`（即使为自由文本如联系人 `category`）均可作分组维度；详见 §24.8.1。

#### 24.3.1 默认视图集（Item 146 定稿 · 修正 §24.3/§24.4 旧矛盾）`[N]`

> 审计 §1 结论：Item 134 把「视图**类型**目录（6 种可创建类型）」偷换成「每对象默认**视图实例**目录」+ 不可删。下列矩阵为**唯一口径**：

| 对象 | 默认视图集（**只 seed 这些**） | 默认激活 | 说明 |
| --- | --- | --- | --- |
| 待办 / 任务 / 灵感 / 剪藏 / 账单 / 日程 / 联系人 / 自定义 | `['table']` | `table` | 其余 5 类型**只能通过「+ 新增视图」创建**（不再占标签） |
| 笔记 | `['list', 'gallery']` | `list` | `list` 主浏览；`gallery` 图文卡片（若旧 `shiguang_view_<note>` 存 `card` → 经 `legacyViewAliases` 映到 `gallery`） |
| 视觉 | `['gallery']` | `gallery`（`defaultCardSize: 's'`） | 图片墙；时间线/表格等由用户新增（修正旧「可保留 timeline」为**不 seed**） |
| 灵感 `graph` | **不入默认集**（`extraViews` 例外） | 不默认激活 | 不占默认标签条；入口移入「+ 新增视图」例外项或工具栏「图谱」入口；旧用户已存在的 `graph` 标签保留为可移除例外（不自动 seed） |

**规则**

1. `schema.defaultViews` （`ObjectViewSchema`，Item 146 冻结）决定首次创建；缺省 `['table']`；**首个 = 默认激活**；`defaultViewId` 存在时优先于首项（仅影响激活/回退，不插入额外视图）。
2. **全部视图可重命名 / 可删除**（含默认视图）；唯一约束 = **至少保留 1 个视图**：`views.length <= 1` 时删除项 `disabled` + `title="至少保留 1 个视图"`；删除当前激活视图 → 回退 `defaultViewId` → `defaultViews[0]` → 首个视图。
3. `board` 是唯一**必需**分组字段的类型：创建 board 时若无可用 status/enum/priority/`boardField`（或 schema 声明不支持），选项**置灰**并附可见原因（「该对象没有可作看板分组的字段」）；timeline/feed 缺日期字段同理置灰并说明。
4. 默认视图 id 仍沿用类型名（`table`/`gallery`/`list`…）以便旧 `shiguang_view_<urn>` 稳定命中；**但 id 不再代表不可删除**。

#### 24.3.2 旧数据一次性收敛迁移（Item 146 选型：不新增 v3 键）`[N]`

> **选型**：继续使用服务端 meta **`data_views_v2`**（不新增 `data_views_v3`、不改 version=2、不改 `/api/repo` 路由）；迁移为**读取时幂等纯函数** `migrateViewsV2(schema, existing, seed)`（由 `readViewsV2` / `ensureDefaultViews` 调用），**收敛且不丢用户数据**。

令 `D = schema.defaultViews ?? ['table']`；对旧 `data_views_v2` 中每个视图 `v`：

| 情形 | 处理 |
| --- | --- |
| `v.id ∈ D` | **保留原 id + 已保存配置**（字段顺序/隐显/宽度/排序/筛选/密度…全保留）；缺失者按 `defaultHidden` 新建 |
| `v.id ∉ D` 且**用户改过** | 保留为**可删除的迁移视图**（id 保持稳定，如 `board`/`timeline`，不改写 localStorage）；判改过 = 与 Item 134 原始默认模板 `sameView` 不等，或由旧 `shiguang_columns_*` / `shiguang_board_*` 种子生成，或 `sort/filter/manualOrder/collapsedColumns/fields.order/fields.hidden/fields.widths` 非空 |
| `v.id ∉ D` 且**未改过** 且**非当前激活** | 从列表移除（用户仍可「+ 新增视图」同类型重建）；存储不写回此条（不删其它数据） |
| `v.id ∉ D` 且未改过 **但是当前激活** | 保留一次（可删）；下次切走后再次读取即收敛移除 |
| `v.id = af_*` 自定义 | 保留（可删）；未知/已改名键先做别名映射（§24.5.1）再清洗，不得静默丢配置 |

**旧 `shiguang_view_<urn>` 兼容（Item 146 修订）**：

| 旧值 | 处理 |
| --- | --- |
| `note: card → gallery`、`media: grid → gallery` | 保持/新增别名（`legacyViewAliases`） |
| `todo: list` | 若上述迁移保留了 `list` 视图（用户改过）→ 命中它；否则回退 `defaultViewId`（`table`）并写回 |
| 旧 `board` / `timeline` / `feed` | 若迁移保留对应视图 → 命中；否则回退 `defaultViewId` 并写回 |
| 指向已删除自定义视图 | 回退 `defaultViewId` → 首个视图（现状逻辑保留） |

**幂等与回滚**：同一输入二次运行结果相同；`appflowy_views_v1` 与旧 `shiguang_columns_*` / `shiguang_board_*` / `shiguang_sort_*` / `shiguang_filters_*` 均保留读兼容不删；旧版代码降级后仍可读 `data_views_v2`（未改 version）；未改内置视图被移除只影响标签数量，不删任何对象/字段数据。

### 24.4 视图配置模型（`ViewConfig`）与持久化

```ts
type DataViewType = 'table' | 'board' | 'gallery' | 'list' | 'feed' | 'timeline';

interface ViewConfig {
  id: string;                    // 'af_<uuid>' 或内置视图 id
  name: string;                  // 视图标签名（≤16 字，超出省略 + title）
  type: DataViewType;
  schemaUrn: string;             // 对象 spec urn
  sort: SortRule[];              // 最多 3 级：{ field, direction: 'asc' | 'desc' }
  filter: FilterGroup | null;    // 条件组（AND / OR）+ 关键词 query
  groupBy: string | null;        // 分组字段 key（board 必需；table/list/gallery 可选）
  fields: {
    order: string[];             // 字段顺序（仅数据字段）
    hidden: string[];            // 隐藏字段 key
    widths: Record<string, number>; // 表格列宽 px（min 56 / max 480）
  };
  density: 'compact' | 'default';// 表格/列表
  cardSize: 's' | 'm' | 'l';     // gallery / board
  dateField: string | null;      // timeline / feed
  manualOrder?: string[];        // 手动排序（行/卡片 object_id，≤200 项；仅 sort 为空时生效）
  pageSize?: number;             // 默认 60（board 每列）
  collapsedGroups?: string[];    // Item 146：分组折叠的组值（table/list/gallery 持久化）
  selection?: boolean;           // Item 146：行选择列开关（缺省 false；可选模块，字段配置/工具栏可开）
}
```

| 项 | 契约 |
| --- | --- |
| 视图集合持久化 | 服务端 `meta` 键 **`data_views_v2`**（= 原 `appflowy_views_v1` 结构 + `fields.widths` / `manualOrder` / `density` / `cardSize` / 版本号 2）；**读取时兼容 v1，写入只写 v2**（迁移规则见 `architecture-v3.md` §4） |
| 当前视图 | localStorage `shiguang_view_<specUrn>`（沿用，值 = view id；`af_` 前缀保留） |
| 排序 / 筛选缓存 | localStorage `shiguang_sort_<specUrn>` / `shiguang_filters_<specUrn>`（沿用；视图级 sort/filter 优先，内置视图继续用这两键） |
| 表格列偏好（旧键） | `shiguang_columns_<specUrn>` + `shiguang_idea_columns` 保留为**内置 table 视图**的字段顺序/隐显来源；首次建自定义视图时从该键迁移到 `fields.order/hidden`（`architecture-v3.md` §4） |
| 看板列偏好（旧键） | `shiguang_board_<specUrn>`（折叠列 / 隐藏空列）作为 board 视图 `collapsedColumns` 的兼容来源 |
| 字段顺序（spec 级） | localStorage `shiguang_field_order_v1`（§23.6）；视图未设 `fields.order` 时继承 |
| 优先级 | 视图级 `fields.order` > spec 级 `shiguang_field_order_v1` > schema 默认顺序；`fields.hidden` 仅视图级 |
| 派生字段 | `derived: true` 的筛选项（如「已逾期」）**不得**进入 `fields.order` / 字段配置列表 / 数据列 / `view.sort`，仅可作为筛选条件（修 R31 P0-1） |
| 内置视图 id（Item 134 落库） | **Item 146 修订**：默认视图 id 仍 = 视图类型（`table` / `gallery` / `list` …），用于稳定命中旧 `shiguang_view_<urn>`；**默认视图可重命名 / 可删除**（不再有「内置不可删」）；删除守卫 = `views.length <= 1` 时禁用并提示「至少保留 1 个视图」；自定义视图 `af_` 前缀同样可删；是否可删**只看数量**，不看 id 前缀 |
| `defaultViews`（Item 146） | 对象 schema `defaultViews?: DataViewType[]`（缺省 `['table']`；笔记 `['list','gallery']`、视觉 `['gallery']`）；**首个 = 默认激活**；只 seed 默认集，其余 6 类型仅由「+ 新增视图」创建（§24.3.1） |
| `defaultHidden` 作用域（Item 146） | `schema.defaultHidden` 与 `ViewFieldDef.defaultHidden` 取并集，**统一作用于该对象所有默认视图**（不再只写 table）；新增视图继承同一默认隐藏集合（字段配置可恢复）；仅允许真正的次级字段（§24.5.1） |
| 旧键短名兼容（Item 134 落库） | `shiguang_columns_<urn>` / `shiguang_board_<urn>` 读取时按 `urn` 与短名（如 `shiguang_columns_todo` / `shiguang_board_todo`）双后缀兼容，作为内置 `table` / `board` 视图种子并入 |
| 排序 / 筛选落库（Item 134 落库） | 全部 v2 视图（含内置）统一写 `view.sort` / `view.filter`（`data_views_v2`）；旧 `shiguang_sort_` / `shiguang_filters_` 不再双写（读兼容保留） |
| 旧待办视图 id `list`（Item 146 修订） | 若迁移保留了 `list`（用户改过）→ 命中；否则回退 `defaultViewId`（`table`）并写回（修正旧「直接命中原生列表」的取向） |
| `collapsedGroups`（Item 146） | 视图级持久化（`data_views_v2`）；按组值存，不按组序号；与 `groupBy` 字段解耦（换分组字段时旧值保留但不命中） |

### 24.5 显示格式化层 `fieldDisplay`（统一数据呈现，修 R31 P0-1）

> 所有视图（table / board / gallery / list / feed / timeline）与右侧栏字段值读取对象时，**只允许**通过 `fieldDisplay` 得到 `{ text, tone?, icon?, chips?, align }`；禁止直接 `getFieldValue()` 输出到 DOM。

```ts
type FieldKind = 'text' | 'longtext' | 'enum' | 'priority' | 'status' | 'tags' | 'date'
  | 'datetime' | 'time' | 'number' | 'money' | 'percent' | 'progress' | 'subtasks'
  | 'bool' | 'refs' | 'url' | 'derived';

interface FieldDef {
  key: string;
  label: string;            // 中文标签（表头/字段名直接用它）
  kind: FieldKind;
  options?: { value: string; label: string; tone?: StatusTone }[]; // enum/priority/status 的中文映射 + 语义色
  align?: 'left' | 'right' | 'center';  // 缺省由 kind 决定（§4.3）
  writable?: boolean;       // false = 只读展示（派生/系统字段）
  derived?: boolean;        // 派生筛选项（非数据列）
  width?: number;           // 默认列宽权重/px
  maxChars?: number;        // 文本截断阈值
}

interface FieldDisplay {
  text: string;                 // 已格式化文本（永不为 '[object Object]' / ISO / 英文枚举）
  tone?: StatusTone;            // 语义色（文字/色点）
  icon?: 'flag' | 'check' | ...;// 可选旗标/状态点
  chips?: { label: string; tone?: StatusTone }[]; // 标签胶囊（TagChips）
  align: 'left' | 'right' | 'center';
  isPlaceholder?: boolean;      // 空值 '—'
  title?: string;               // 全文 tooltip（截断时）
}

function fieldDisplay(def: FieldDef, value: unknown, ctx: { now: number; tz: string; compact?: boolean }): FieldDisplay;
```

| `kind` | 输出规则（`text` / 其它） | 字号档（由调用方场景决定，见 §21.3） | 禁止 |
| --- | --- | --- | --- |
| `text` | 单行截断（表格/卡片 1 行，列表 1 行）+ `title`；空 → `—` | 14/400（主信息列走 14/500） | 原始 HTML、换行撑高行 |
| `longtext` | 摘要前 80 字 + `…`；不换行（表格 truncate）；列表/画廊 2 行截断 | 14/400（画廊摘要）/ 12/400（meta） | 把长文整段塞进卡片 |
| `enum` / `status` / `priority` | **`options.label` 中文标签** + `tone` 语义色（色点 6px / 旗标 14px：仅 `priority`）；未知值 → `未设置`（不显示 raw value） | 表格 12/500 `StatusCell`；徽标 12/600；字段值 14/400 + 色点 | `open` / `done` / `in_progress` / `high` 等英文 raw 值 |
| `tags` | `chips` = 最多 2 个标签（+ `+N`）；渲染 `TagChips` 11/500 pill | 11/500 | 逗号串 `看板,组件`；`[object Object]` |
| `date` | §22.8：`MM-DD`（跨年 `YYYY-MM-DD`）；`compact` 用于卡片/meta | 表格/字段 14/400 tabular；meta 12/400 tabular | `2026-12-28T10:30:00+08:00`、`2026-03...` 截断 |
| `datetime` | `MM-DD HH:mm` / `今天 18:00` / `明天 09:00`；跨年带年 | 同上 | 同上 |
| `time` | `HH:mm`（24h） | 14/400 tabular | 12 小时制 am/pm |
| `number` | 千分位（≥4 位）；空 `—` | 14/400 tabular | 未格式化大数 |
| `money` | §22.8 金额（`¥1,280`；分两位；≥1 万 `¥1.2 万`） | 14/400 tabular | `¥1,280.0…` 被截断（日历 chip 用缩写） |
| `percent` / `progress` | `60%` / `2/5` + 可选 4px 进度条（宽 60%） | 14/400 tabular | 进度用 emoji |
| `subtasks` | **计数 `已完成/总数`**（如 `2/5`），不显示对象数组；点击展开在详情 | 14/400 tabular | `[object Object]`（R31 P0-1 主证据） |
| `bool` | `是` / `否`（或 ✓ 图标 + 文案）；不单靠图标 | 14/400 | `true` / `false` |
| `refs` | `N 项` 或 ≤3 个名称 + `+N`；头像组（参与者） | 14/400 | 对象 JSON |
| `url` | 域名 + 截断（链接图标 12），`title` 全文 | 14/400 | 完整长 URL 撑宽 |
| `derived` | 仅在筛选面板出现（如「已逾期」），**不作为数据列** | — | 出现在字段配置 / 数据列（R31 P0-1） |

**字段来源白名单**：`DataView` 只接受 `schema.fields`（`derived !== true`）作为列/字段配置来源；`useObjectFilters` 的派生选项拆出为 `filterOnlyFields`，不得混入 `fields`。

#### 24.5.1 字段完整性与搜索契约（Item 146 冻结）`[N]`

> 审计 §2 结论：Item 135–137 重写 schema 时把「常用列」当全量，导致字段被默认隐藏 / 展示型字段失传出 / 搜索收窄 / 旧偏好键被静默丢弃。以下为**硬门槛**（§31.5）：

**1. 字段完整性口径**

- 每个 spec 字段必须**至少有一个可访问出口**：数据列 / 详情字段 / 筛选字段 / 搜索字段之一；**禁止 schema 静默漏字段**：`specFields ⊆ schema.fields ∪ filterOnlyFields ∪ 明确排除白名单`（白名单仅限二进制引用键 `avatar_ref` / `media_refs` / `cover_ref`，逐对象登记在单测快照）。
- 常用字段 → `schema.fields`；系统 / 长文 / 派生 → `filterOnlyFields`（可同时进搜索）；不得以「只给详情层」为由把字段从筛选/搜索能力中裁掉。
- `defaultHidden` **只用于真正次级字段**（备注 / 更新时间 / 提醒时间 / 创建时间 / 摘要等），且**统一作用于所有默认视图**（§24.4）；禁止用 `defaultHidden` 藏 owner 点名可见字段。

**2. owner 点名字段的展示出口（审计 §2.7 A1 清单）**

| 对象 | 恢复默认可见 / 必须有的展示出口（`renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix` / `renderCover` / `searchText`） |
| --- | --- |
| 待办 | `tags` 默认可见；标题前完成勾选（`renderTitleLeading`）；子任务展开/重命名；完成态标题删除线 + 弱化（仅颜色/线；字重保持表格主列 14/500 `font-medium`，不改字号/字重，Item 159）；`due_at` 逾期 danger / 临近 accent（`renderFieldAffix`）；`recurrence` 图标 + 下次时间 |
| 任务 | 搜索产物名/日志/权限；完成态标题弱化（同待办：保留 14/500 `font-medium`，仅颜色/线，Item 159）；`updated_at` 保持可见；`tags` 默认可见或字段配置明示 |
| 灵感 / 笔记 | 标题 Pin（`renderTitleBadges`）；笔记封面（`renderCover` + `cover_ref`/`media_refs`） |
| 视觉 | 画廊按 `captured_at` 月分节（月份分组）；`media_kind` 图标/角标 overlay；未回看角标 |
| 账单 | `money` 在 `status=cancelled` 加删除线；`due_at` 逾期/临近 emphasis（`renderFieldAffix`）；`currency` 进 schema |
| 日程 | `priority` / `start_at` 默认可见或具明确展示出口；`time_bucket` 可分组（§24.8.1） |
| 联系人 | 标题前 `ContactAvatar`（`renderTitleLeading`）+ 「我」/已归档徽标（`renderTitleBadges`）；生日 `renderFieldAffix`（🎂 + 今天/还有 N 天 + 7 天内 accent） |
| 剪藏 | `progress` 默认可见；`key_points` 全量进搜索 |
| 自定义 | `customFieldFromProperty` 不得丢非 string 数组字段（至少可读 label）；搜索覆盖全部字段显示文本 |

**3. 搜索唯一出口 `searchTextOf(schema, obj)`**

- 统一覆盖：`getTitle(obj)` + `tags` + **所有数据字段的 `fieldDisplay(def, value, ctx).text`**（kind 全集：text/longtext/url/refs + **enum/status/priority 中文 label（同时保留 raw value，以便 `local_write` 这类权限原值可搜）** + date/datetime 短格式 + number/money/percent/progress/subtasks + bool） + `schema.searchText?.(obj)`。
- 对象自定义补充（`searchText` 实现）：任务 = 产物名 + 日志行（近 20 条）+ 权限；剪藏 = `key_points` 全量（不只第 1 条）；视觉 = `payload.text` 数组 + `ocr_text` + caption；日程 = `content`/notes；自定义 = 全部字段值；笔记 = `aliases` + `summary`。
- 回归：任务 5 组查询（标题/正文/产物名/日志/权限原值）全命中；剪藏第 2 条 key_point 可搜；自定义数字/枚举可搜；视觉 `payload.text` 可搜。

**4. 旧列 / 筛选键别名映射表（迁移层规范）**

| 对象 | 旧键 → 新键 |
| --- | --- |
| 待办 | `due → due_at`、`updated → updated_at`（旧 `shiguang_todo_sort`：`priority/due/updated → priority/due_at/updated_at`） |
| 任务 | `permission → permission_scope`、`state → status`、`updated → updated_at` |
| 灵感 | `summary → content`、`trigger → trigger_context`、`updated → updated_at` |
| 笔记 | 中文列键：`标题 → title`、`状态 → status`、`分类 → category`、`摘要 → summary`、`标签 → tags`、`字数 → word_count`、`更新时间 → updated_at` |
| 视觉 | `kind → media_kind`、`reviewed → review`、`updated → updated_at` |
| 账单 | `cycle → billing_cycle`、`due → due_at`、`updated → updated_at` |
| 日程 | `notes → content`、`updated → updated_at` |
| 联系人 | `updated → updated_at` |
| 剪藏 | `site → site_name`、`captured → captured_at`、`updated → updated_at` |
| 通用 | `updated → updated_at`、`created → created_at` |

- 落地：对象专属别名由 `schema.legacyKeyAliases?` 声明，通用别名归共享 `LEGACY_KEY_ALIASES`，二者合并；统一在 `readLegacyViewSeed` / `sanitizeViewForSchema` / 旧筛选 `normalizeFilter` / `readSavedViewId` **读取时**应用。
- 别名只在读时映射，**写回恒用新键**；映射后仍未知的键丢弃。单测必须用**真实旧键**构造样例（禁止只造新键理想数据）。

**5. `overdue` 派生筛选口径（定稿：恢复旧三态，不用布尔）**

- `overdue` 作为 `filterOnlyFields` 的 **enum 派生字段**，options = `overdue → 已逾期`（danger）/ `upcoming → 未逾期`（success）/ `none → 无截止`（neutral）；同步旧 `shiguang_filters_todo` 的 `overdue=overdue|upcoming|none` 值映射；不得出现在数据列 / 字段配置 / `view.sort`（`buildFilterFields` 与 `filterValueOf` 同口径）。

**6. 筛选字段对齐**

- 每对象 `buildFilterFields` ⊇ 旧 spec 可见字段（排除白名单 `avatar_ref`/`media_refs`/`cover_ref`）；当前缺失：待办 6、任务 7、灵感 1、笔记 9、视觉 4、账单 1（`currency`）、日程 6、联系人 7、剪藏 2 — 按「常用 → schema 字段；系统/长文 → filterOnlyFields」补齐，单测加反向防缩断言。

**回归测试（目标）**：`fieldDisplay.test.ts` 覆盖每个 `kind` 的中文映射、日期格式、临界值、空值、未知枚举、数组计数；`appFlowyViewModel.test.ts` 补「网格/列表/画廊/看板」快照断言无 raw 值。

### 24.6 统一工具栏（`DataViewTabs` + `DataViewToolbar`）

| 区 | 元素 | 尺寸 / 字阶 | 状态 / 说明 |
| --- | --- | --- | --- |
| 顶行 · 视图标签条 | 视图标签（icon 14 + 名称 14/500）+ `+ 新增视图` | 标签高 36（视觉）/ 40 热区；横向可滚动 + 两端渐隐；标签最大宽 160 截断 + `title`；溢出折「更多」菜单（修 P2-4）；**默认标签数 = `schema.defaultViews` 长度（1–2 个）**，其余 6 类型仅由「+ 新增视图」创建 | selected = `surface-2` 抬升 + `ink` + 2px 底部 accent 线（或无底线，按 tab token）；hover `surface-3`；重命名双击；右键/溢出菜单：重命名 / 复制 / 删除（**Item 146**：默认与自定义视图均可删/可改名；`views.length <= 1` 时删除项 `disabled` + `title="至少保留 1 个视图"`；删除激活视图 → 回退 `defaultViewId` → `defaultViews[0]`） |
| 工具行 · 左 | 对象页头（标题 20/600）+ 计数（12/400 tabular）——由 `ObjectPageShell` 提供 | 行高 40 | 与视图标签同列左对齐 |
| 工具行 · 右 | 搜索框（`SearchInput` 高 32，输入 14）、筛选（按钮 + 生效计数徽标 11/500）、排序（按钮 + 级数）、分组（下拉，14/400；**Item 146**：table/list/gallery/board **支持且必须渲染**分组；feed 与未实现泳道的 timeline **不支持 → `disabled` + 可见说明**（「动态不支持分组」/「时间线暂不支持分组」）；**只读对象不得因 `writable:false` 禁用分组**；确实无可分组字段时在工具条下方显示可见 `meta` 说明，不只 `title`）、字段配置（按钮）、密度（segmented 2 项：紧凑 / 标准）、卡片尺寸（gallery/board 专属 3 项 S/M/L） | 工具按钮高 **28**（图标按钮 28×28），文字 12/500 或 14/500（图标 + 文字常用 12/500 紧凑）；gap 4；下拉 14/400 | 按钮 hover/pressed/focus 三态（§22.2）；激活态（面板打开）= `surface-2` + 1px `hairline-strong`；**工具条控件高 28/32，不得用 34**（工具行专用紧凑档）；分组下拉 options = `groupableFieldsOf(schema) ∪ { view.groupBy, boardField }`（防 value 不匹配） |
| 排序面板 | 级列表（最多 3 级）：字段下拉 + 方向切换（↑/↓）+ 删除；`+ 添加排序` | 项高 32；14/400–500；弹层 `menu-panel` 宽 300 | 添加超 3 级禁用并提示；方向切换 aria-label |
| 筛选面板 | 条件组（全部满足 / 任一满足 segmented）+ 条件行（字段 / 操作 / 值）+ `+ 添加条件` + 关键词搜索 | 同上；条件行字段 label 12/500 | 派生项（已逾期）只在字段下拉出现，不进字段配置 |
| 字段配置面板 | 字段列表（显隐 checkbox + `DragHandle` 拖拽排序 + label 14/500 + 宽度输入/滑杆（table）+ 分组标记）；派生字段不列；分组标题 12/600 | 项高 32；面板宽 300，高 ≤80vh 内滚（修 P2-4） | 顺序拖拽与右侧栏同语义（`DropIndicator`）；显隐即时生效；至少保留 1 个可见字段（禁用其 checkbox） |
| 新增视图面板 | 名称输入（34/14）+ 类型 6 选项（icon 16 + 名称 14/500 + 一行说明 12/400）+ 提交主 CTA（34/14/500） | 宽 300；左缘 clamp 到内容区（不压侧栏 rail，修 P2-4） | popover 定位 `Popover` 增加左边界约束 ≥ 侧栏右缘 + 8 |

**禁止**：工具条按钮 34/40 高（挤行）；视图标签被裁成半字（P2-4）；popover 溢出视口或压导航轨；排序面板允许空字段；字段配置面板出现非数据字段；卡片尺寸按钮出现在 table 视图；**分组控件「可点但无效」或把只读对象禁用分组**；**默认 seed 6 内置视图 / 内置不可删**。

#### 24.6.1 表格 Notion 风格交互采纳范围（Item 146 冻结 · 本轮必做）`[N]`

> 审计 §4.2 差距清单的**采纳定稿**（避免下轮重复反馈）：下列 6 项为本轮必做；未列项按「不采纳」写明。

| # | 交互 | 契约（唯一实现入口：`DataViewTable` + 共享子组件） | 验收要点 |
| --- | --- | --- | --- |
| 1 | **行选择** | 表头全选复选框（`indeterminate` 半选态）+ 行复选框 + `Ctrl/Cmd` 切换 + `Shift` 范围选择 + 工具条「已选 N / 共 M」计数 + 清除；**选择列缺省关闭**（`ViewConfig.selection?: boolean`，缺省 `false`；字段配置 / 工具栏可开，避免「默认给多」；开关写入 `data_views_v2` 持久化，刷新保持；移动端卡片行选择同遵循同一开关）；批量动作本轮只做「计数 + 清除 + 复用现有删除（对象支持时）」，**不做跨对象/批量字段编辑** | `selectionCols` 可测；全选→全行 checkbox 选中→半选态正确；Ctrl/Cmd 多选、Shift 区间；计数准确；清除 0 |
| 2 | **`+ 新建行`** | 表格末行（分组时每组末行）提供 `+ 新建行`；点击打开 **`ObjectFormModal`**（分组时**预填 `groupBy` 值**）；**不得内联输入**（遵守 §26.1 对象内输入框移除） | 点击弹出 `ObjectFormModal`；分组时新建对象带该组值；无内联 input |
| 3 | **表头 hover 菜单** | 表头 hover 出现菜单入口（列排序 ↑/↓、隐藏此列、按此列分组、字段配置…、自适应列宽）；全部复用现有回调/状态，不新造状态源；表头右键同类菜单 | 菜单项均可触发且写回 `view.sort / fields.hidden / groupBy / fields.widths` |
| 4 | **单元格 / 分组行 / 表头右键菜单** | `role="menu"`：单元格 = 打开详情 / 复制值 / 隐藏列 / 按此列分组 / 排序；分组行 = 展开/折叠分组 + 计数；表头 = #3；各自独立菜单（不串菜单）；`Esc` 关、焦点归还 | 右键三类目标均出对应菜单；分组行菜单可折叠/展开 |
| 5 | **单元格 inline 编辑** | 可写字段（`schema.writableFields` 或 `writeField` 实际支持）：**单击选中、双击 / `Enter` 进编辑**，提交走 `schema.writeField` / `onMutate`；**不可写字段单击仍仅打开详情**；`Esc` 取消（失焦=取消）；日期/枚举/文本最小控件可复用现有控件（`ValueControl` 等）；双击**不得**触发路由/抽屉；编辑不跳字号（沿用单元格档位） | 双击可写 enum/date/text 出现编辑器并写回；不可写字段双击无编辑器；Esc 取消不写；双击不打开抽屉 |
| 6 | **分组折叠 + 列头排序入口** | 分组头 button + `aria-expanded` + 点击/`Enter`/`Space` 折叠；折叠态持久化 `view.collapsedGroups`；折叠后**分组行不消失**（保留组头 + 计数）；列头保留排序入口 + `aria-sort`（无→asc→desc→无） | `aria-expanded` 同步；折叠后行数隐藏但组头仍在；reload 保留折叠态；`aria-sort` 三态 |

**不采纳 / 延后（本轮写明，不得再报）**：跨对象批量字段编辑；行内多选后批量改状态（除既有删除）；画廊/时间线卡片拖拽与时间线泳道（P2，后续 item）；表格 >100 行虚拟滚动（已有阈值计划，§24.9）。

**键盘与 a11y**：菜单 `role="menu"` / `menuitem`，`↑↓` 逐项、`Enter` 确认、`Esc` 关闭回焦点源；inline 编辑器编辑中 `Esc` 取消、`Enter` 提交（枚举/日期）；行选择复选框 `aria-label="选择 <标题>"`。

### 24.7 拖拽体系（四类拖拽 + 实时落位指示）

| 拖拽类型 | 触发手柄 | 可拖对象 | 落位语义 | 落位指示 | 持久化 | 键盘 |
| --- | --- | --- | --- | --- | --- | --- |
| **① 列重排**（table 表头） | 表头整格可拖（内置 `DragHandle` 视觉提示：表头 hover 时左侧出现 14px `GripVertical`；整格按下起拖） | 非主列数据列（主列固定首列不可拖） | 插入到目标列左/右 | **竖线 2px accent**，高 = 表头 34（延伸到首行 12 可覆盖表头+首行高），x 实时跟指针列边界 | 视图级 `fields.order`（写 `data_views_v2`） | 表头 focusable：`Space` 拿起 → `←/→` 移动 → `Space` 放下 |
| **② 列宽** | 列右缘 8px 命中条（`cursor: col-resize`；hover 显示 2px accent 竖线提示） | 列宽 | 拖动改宽 | 拖动中当前列右缘 2px accent 线 + 宽度 tooltip（12/400 tabular，如 `152px`） | 视图级 `fields.widths`（min 56 / max 480）；双击手柄 = 自适应（内容宽 clamp 56–480） | 手柄 focusable：`←/→` ±8（Shift 32），`Enter` 自适应 |
| **③ 数据拖拽**（行 / 卡片） | 行左侧 / 卡片左上 `DragHandle` 14px（hover 可见；表格行整行可拖的替代方案：**仅手柄起拖**，其余位置点击进详情） | 行 / 卡片 | board：跨列 → 写对象 enum 字段值（走既有写路径，如 `onSetTodoStatus` / `onSetState` / `onSetMaturity`）；列内/列表/表格：手动排序（`manualOrder`） | board 跨列：目标列 `data-drop-target` 高亮 + **卡片间横线 2px accent**（实时指示插入位置）；表格/列表：行间横线 2px accent，宽 = 行宽；原位占位 38% 虚线 | board 跨列 → 对象字段（version_hlc 更新）；手动排序 → `view.manualOrder`（≤200，仅 `sort: []` 时生效；一旦设置排序则清空 manualOrder 并提示） | board：`Space` 拿起 → `←/→` 换列、`↑/↓` 换位 → `Space` 放下；`Esc` 取消 |
| **④ 字段布局**（字段配置面板 / 右侧栏 §23.6） | `DragHandle` 14px（列表项左侧恒占 24px） | 字段项 | 顺序 | 项间横线 2px accent，宽 = 面板内容宽，实时更新 | 字段配置 → 视图级 `fields.order`；右侧栏 → spec 级 `shiguang_field_order_v1` | `Space` 拿起 → `↑/↓` → `Space` 放下 |

**统一拖拽视觉与手势**（详见 §22.14）：
- 手柄图标唯一 `GripVertical` 14px；起拖阈值 6px / 触控长按 220ms；拖后 60ms 抑制 click。
- 浮层 = 被拖项原件（`surface-2` + accent 边 + `--sg-shadow-popover`，无缩放变形）；原位占位保留（不塌陷）。
- 指示线 = `2px solid var(--sg-accent-solid)`，**每帧实时**更新；不可落位区域不显示（光标 `not-allowed`）。
- 边缘自动滚动 40px 内 ≤12px/帧；拖拽中禁用文本选择；`prefers-reduced-motion` 关闭浮层过渡。
- 播报 `aria-live="polite"`：「<项> 将移动到 <位置>」/ 落位后「已移动到第 N 位」。
- 表格「也要能够拖拽」= ① 列重排 + ② 列宽 + ③ 行手动排序（手柄）+ ④ 表头/字段拖拽全部支持（不再只有看板可拖）。

**禁止**：只有看板可拖、表格不可拖；拖拽只在松手后显示落点；拖拽无手柄图标或手柄图标不统一；跨列拖拽写派生字段（逾期/分桶/状态派生）；列宽无上下限；手动排序与排序规则同时生效。

**Item 146 补充（拖拽契约修订）**

| 项 | 契约 |
| --- | --- |
| **行手柄可见性** | `tr` 本体带 `data-dataview-row`（及 `data-drag-row`）→ hover / focus-within 时 opacity `0 → 1`（120ms）；`@media (hover:none)` 常显 40% → 按压 100%；禁止只给 `th` 挂 `data-drag-row`。 |
| **gutter 不占流** | 行首 / 表头统一 gutter **24px**（桌面；触控 40）；手柄**绝对定位在 gutter 内**；`canReorderRows=false`（分组 / 排序中 / 单行）时 gutter 仍占位（手柄仅隐藏/置灰），标题 x 不跳动（§4.3.1）。 |
| **可写集合限定** | 看板跨列写回 / 行内编辑仅限 `schema.writableFields`（缺省由 `writeField` 实际支持字段推断）→ `boardDragWritable(schema, fieldKey, canMutate)`；todo 仅 `status`、media/clip 仅 `review`、idea/task 仅 `status`、bill 仅 `status→paid` toggle；**未支持字段不渲染手柄 / 不可拖**（修复「可拖但静默 no-op」，如 todo 优先级）。 |
| **只读对象** | 只读字段**可做分组维度与拖拽目标的只读展示**；只限制**跨列写回**与写手柄，不禁用分组。（分组渲染见 §24.8.1） |
| **分组下排序** | `view.groupBy` 非空时仅允许**组内**手动排序（`manualOrder` 按组内 id 序列），或禁用行拖拽二选一并写进实现注释；不得「拖了但换组」。 |

### 24.8 单元格与密度（紧凑档，锁 §4 终值）

| 项 | default（默认） | compact（紧凑） |
| --- | --- | --- |
| 表头高 / 左右 | **34** / 12 | 32 / 12 |
| 行高 / 单元格 padding | **36** / `12px 6px` | 32 / `12px 4px` |
| 单元格字阶 | 主列 14/500 · 正文 14/400 · 数值日期 14/400 tabular · 徽标 12/500 · tag 11/500 · 行内操作 12/500（§4.2 / §4.4 不变） | 同档（不改字号，只改行高与垂直 padding） |
| 表头字阶 | 12 / 600 / 1.4 `ink-muted` | 同 |
| 分组行（table 分组） | 行高 32；标题 12/600 + 计数 12/400 tabular；`surface-3` 底 | 同 |
| 看板卡片 | padding 12；标题 14/500（2 行截断）；meta 12/400；gap 8；列 gap 12；列宽 280–320 | — |
| 画廊卡片 | padding 12；封面 16:9（圆角 md 8）；标题 14/500；摘要 14/400 2 行；meta 12/400 | — |
| 列表行 | 单行 40 / 含 meta 56；padding 左右 12；标题 14/500；meta 12/400 | 单行 32 / 含 meta 48 |
| 时间线 | 条目高 44；标题 14/500；日期轴标签 12/600 tabular；日期列宽 96–168 自适应 | — |

**禁止**：单元格自写字号（§4.4 单一来源）；表格行高 >40；表头行换行；卡片标题 16；看板卡片重复显示分组字段（raw 状态，R31 P0-1 证据）；时间线条目 12px（R31 P0-1/P2-4）。

#### 24.8.1 分组能力与渲染（Item 146 冻结）`[N]`

> 审计 §3 结论：分组全链路失效（只读对象被禁用、filterOnly 字段被排除、list/gallery/feed/timeline 不消费 `groupBy`、分组行无折叠、移动卡片平铺）。以下为**硬门槛**（§31.5）：

**A. 两个概念分离（纯函数层）**

| 函数 | 口径 |
| --- | --- |
| `groupableFieldsOf(schema)`（**分组能力**） | `[...dataFields, ...filterOnlyFields]` 中 `kind ∈ {enum, status, priority}` 且 `options` 非空的字段（**不看 `writable`**）+ `schema.boardField`（即使自由文本如联系人 `category`，桶动态生成）+ `schema.groupableFields` 声明集；**不依赖写入口** |
| `boardDragWritable(schema, fieldKey, canMutate)`（**写回能力**） | `field.writable !== false && canMutate` **且** `schema.writableFields` 包含该字段（或 `writeField` 实际支持）；仅决定跨列拖拽 / inline 编辑是否可用 |

**B. 视图 × 分组矩阵（强制）**

| 视图 | 支持 `groupBy` | 渲染要求 |
| --- | :-: | --- |
| table | ✓ | 分组行（高 32，`surface-3`）标题 12/600 + 计数 12/400 tabular；**折叠 button + `aria-expanded`**；折叠后组头+计数仍在（行隐藏）；移动 `<md` 卡片分支**同分组**（组头 + 组内卡片，不得静默平铺） |
| list | ✓ | 按组渲染 `<section>` 分组头（同 table 分组头 token）+ 条目；行拖拽在分组下仅组内（或禁用） |
| gallery | ✓ | 按组渲染分节网格 + 分组头（同 token）；接收 `onViewChange` |
| board | ✓（必需） | `groupField = view.groupBy ?? schema.boardField ?? groupable[0]`；下拉 options **必须含 `boardField`**（修复 value 不匹配）；显式 `groupBy:null` 时不静默回退（下拉显式展示实际分组字段）；只读列允许、仅可写字段拖拽 |
| feed | **✗** | 工具栏分组控件 `disabled` + **可见说明**「动态不支持分组」 |
| timeline | **✗** | 泳道未实现 → 控件 `disabled` + **可见说明**「时间线暂不支持分组」；实现泳道后再改回可选并登记 |

**C. 折叠与持久化**

- `view.collapsedGroups: string[]`（按**组值**存，不按序号）；点击分组头 / `Enter` / `Space` 切换；`aria-expanded` 同步；折叠态 reload 保留。
- 分组与 `sort` 互斥口径沿用 §24.7（设 `sort` 清空 `manualOrder`；`groupBy` 与 `manualOrder` 仅组内生效或禁用二选一）。
- `sanitizeViewForSchema` 校验 `groupBy` 字段仍可选（指向已删字段时清除并回退 `boardField`）。
- 工具条：`supportsGroupBy`（缺省 `['table','list','gallery','board']`，schema 可声明 `supportsGroupBy?`）未包含时禁用；options = `groupableFieldsOf ∪ {view.groupBy, boardField}`；无可分组字段时可见 `meta` 说明（不只 `title`）。

**禁止**：只读对象禁用分组；`filterOnlyFields` 的 enum/status 派生字段（如 `time_bucket`）不可分组；控件可点但无渲染；分组折叠后组头消失；移动端分组选择后平铺卡片。

### 24.9 空态 / 加载 / 分批

| 场景 | 呈现 |
| --- | --- |
| 视图空态（无数据） | 居中块：标题 16/600 + 说明 14/400 `ink-muted` +（可选）主操作按钮；文案指向「在底部输入框创建」（不再给内联输入，§26.1） |
| 筛选后空态 | 标题 16/600「没有符合条件的记录」+ 说明 14/400 + 「清除筛选」ghost 按钮 |
| 看板空列 | 虚线框 `hairline-strong` + 「暂无」14/400 `ink-muted`；列高 96 最小 |
| 时间线空态 | 居中：标题 16/600「当前时间范围没有记录」+ 说明 14/400 |
| 分批 | board 每列 60 卡 + 「显示更多（还有 N 张）」按钮（12/500，高 28）；table >100 行走虚拟滚动（阈值与方案见 `data-view-components.md` §1.4） |
| 加载 | 骨架行 36 高 × 5，`surface-2` pulse；不显示 spinner 占整区（图谱除外） |

### 24.10 键盘可达与 a11y（视图层）

| 交互 | 键盘 |
| --- | --- |
| 行 / 卡片激活 | `Tab` 聚焦 → `Enter` 打开详情；卡片内操作按钮独立 Tab 顺序（操作始终可见，不靠 hover） |
| 视图切换 | 标签条 `←/→` 在标签间移动（roving tabindex），`Enter/Space` 选中 |
| 拖拽 | 每类手柄可聚焦（§24.7），`Space` 拿起 / 方向键 / `Space` 放下 / `Esc` 取消，`aria-live` 播报 |
| 排序/筛选/字段配置弹层 | `Popover` 焦点陷阱；`Esc` 关闭回触发按钮；`Tab` 循环 |
| 表格表头排序 | 表头按钮 `aria-sort="ascending|descending|none"`；排序箭头 `aria-hidden` |
| 看板列 | 列 `role="group" aria-label="<列名>，N 项"`；卡片 `aria-roledescription="可拖拽卡片"` |
| 分组头（Item 146） | 分组头为原生 `<button>`：`Enter` / `Space` 折叠/展开，`aria-expanded` 同步；折叠后仍可 Tab 到组头 |
| 表头 hover 菜单 / 右键菜单（Item 146） | 菜单 `role="menu"` / `menuitem`；`↑/↓` 逐项、`Enter` 确认、`Esc` 关闭并焦点归还触发源；表头 `aria-sort` 三态保留 |
| 单元格 inline 编辑（Item 146） | 可写字段 `Enter` 进编辑；编辑中 `Enter` 提交、`Esc` 取消（失焦 = 取消）；不可写字段 `Enter` 打开详情；双击不得触发抽屉 |
| 行选择（Item 146） | 行 checkbox `aria-label="选择 <标题>"`；表头全选 checkbox 支持 `indeterminate`（`aria-checked="mixed"`）；`Ctrl/Cmd` 切换、`Shift` 区间；工具条 `aria-live` 报「已选 N / 共 M」 |

### 24.11 禁止用法（视图体系专项，§31 逐条验收）

1. 每个对象各写一份表格/看板/画廊代码（必须 `DataView` + schema）。
2. 视图输出 raw 值（英文枚举 / ISO 时间 / `[object Object]` / 逗号标签 / 派生筛选项当列）。
3. 只有部分视图走 `fieldDisplay`（table 走、board 不走 = 违规）。
4. 「网格」与「表格」并存两套实现。
5. 拖拽无实时落位指示 / 无手柄图标 / 只有看板可拖。
6. 单元格/卡片/时间线标题自写字号（必须 §21.3 / §24.8）。
7. 工具条按钮 34 高、视图标签被裁、popover 压导航轨。
8. 视图偏好只存内存或分叉多套键（必须 `data_views_v2` + 兼容读取旧键）。

**Item 146 追加禁止项（硬门槛）**

9. 每对象默认 seed 6 个内置视图 / 把默认视图标为不可删（默认集 = `schema.defaultViews`，全部可删但至少留 1）。
10. 分组控件「可点但无效」；只读对象（`writable:false`）禁用分组；`filterOnlyFields` 派生 enum 不可分组；分组不可折叠或折叠后组头消失。
11. 表头与单元格对齐来源不一致；`th` 硬编码 `text-left`；`center` 分支未实现/死代码；表头 label 与单元格内容左起点差 >1px；无 `canReorderRows` 时 gutter 收缩导致标题跳动。
12. 空值占位 `—` 继承默认 14/400 而实值 11/12；日期列 ellipsis 截断 `2026-03…`；窄表右侧留白或宽表裁列无滚动提示；表头滚动即走（缺 sticky）。
13. `schema.fields ∪ filterOnlyFields` 漏 spec 字段（无出口）；用 `defaultHidden` 藏 owner 点名可见字段；搜索丢 enum/date/派生展示或对象补充文本（产物名/日志/权限/key_points/payload.text/notes）；旧列/筛选键无别名直接静默丢弃。
14. 同一角色两套档位（卡标题 16/500 vs 14/500；初始化徽标 12/600 vs 表格 12/500；按钮按角色而非高度选档）；未登记行高（不在 §21.1.1 表内）；断点/容器查询覆盖行高；em/rem 字号（katex `1.06em`）；占位符自开字号。
15. 实现 worker 自行「校准」不变量断言使其变弱（§31.5）；验收脚本由实现方改写放宽旧断言；单测只造新键理想数据而跳过真实旧键迁移。
16. 「+ 新建行」/ 行内编辑变成页内内联输入（违反 §26.1）：新建必须开 `ObjectFormModal`；inline 编辑仅限单元格已有值的就地修改，不新增创建输入行。

---

### 24.12 Item 134 落地记录（阶段 2 · DataView 基座 + 待办试点）`[N]`

| 项 | 落库值（实现 = 本文档 + architecture-v3 同步） |
| --- | --- |
| 文件 | `src/components/dataview/{DataView,Tabs,Toolbar,Table,Board,Gallery,List,Feed,Timeline,FieldConfig,SortPanel,FilterPanel,Empty,FieldCells}.tsx` + `useDataViewPrefs.ts` + `dataViewModel.ts` + `types.ts` + `index.ts`；`src/features/ObjectPage.tsx`；`src/features/todo/{todoSchema.ts,TodoQuickFilters.tsx,TodoView.tsx}`（`src/features/TodoView.tsx` 为兼容 re-export） |
| Schema 类型 | `ObjectViewSchema<T>` 落在 `src/components/dataview/types.ts`；`ViewFieldDef<T> extends FieldDef<T> + defaultHidden?` |
| 列重排触发 | 表头左侧 `DragHandle`（GripVertical 14 / 命中 24）起拖；主列（标题）不可拖、不可被越过；落位竖线 2px accent、`span = 表头高 + 12`，实时跟指针 |
| 列宽拖拽 | 列右缘 8px 手柄；拖拽中竖线 + `NNNpx` tooltip（12/400 tabular）；双击 / `Enter` 自适应 = `max(88, 最长展示字符 × 8 + 80)` clamp 56–480；`←/→` ±8（Shift 32） |
| 行排序拖拽 | 行首 `DragHandle` 起拖（整行点击仍进详情）；落位横线宽 = 内容区宽；仅在 `view.sort` 为空且未分组时启用（设排序即清除 `manualOrder`） |
| 看板跨列 | 目标列 `DropIndicator targetBorder`（`data-drop-target` + 列 `data-board-target="true"`）+ 卡片间插入线（`data-board-drop`）+ 跟手浮层（`data-drag-overlay`）+ 原位占位 38% 虚线；列内排序写 `manualOrder`；每列 60 + 「显示更多（还有 N 张）」 |
| 密度 / 单元格终值 | 表格：表头 34 / 行 36（compact 32/32）、单元格 padding 12×6（compact 12×4）；实测含 1px 底边 37/33；看板 / 画廊卡片 padding 12；列表行 40/56（compact 32/48）；时间线条目 44、列宽 168 |
| 画廊密度（Item 134 校准） | 列数按 `cardSize`：S = 2/3/5、M = 1/2/3/4、L = 1/2/3（手机 / sm / lg / xl）；摘要优先 `longtext` 字段，其次 `text` |
| 手机降级（表格 <md） | `DataViewTable` 的 `<md` 分支：卡片行 `min-h-11`，标题 14/500 + 非空 meta 字段 ≤4（走同一 `fieldDisplay` 出口，`—` 占位不显示） |
| 待办快捷条 | `TodoQuickFilters`：状态 chips（全部 / 未完成 / 进行中 / 已完成 / 已取消 + 计数，写入 `view.filter` 条件）+ 优先级下拉（`quick_` eq 条件）+ 条件 chips + 清空；经 `DataView.toolbarExtras(api)` 注入工具栏固定区 |
| 待办创建入口（§26.1） | 待办页不再渲染 `TodoQuickAdd` / `QuickAddShell` / 内联输入；顶栏「新建待办」`data-object-create` 打开 `ObjectFormModal`（`onCreate`）；空态「跳到输入框」聚焦底部 composer（`[data-scope-kind] textarea`），回退 `onGoCapture` |
| 视图创建 / 重命名 / 复制 / 删除 | 新增面板宽 300（名称 34/14 + 6 类型 14/500 + 说明 12/400 + 主 CTA 34）；不可用类型置灰 + 原因（board 无分组字段 / timeline·feed 无日期字段）；标签双击重命名（≤16 字）；右键 / 更多菜单：重命名 / 复制 / 删除；内置视图删除禁用 |
| 面板 | 宽 300、右缘对齐（`right-0`，不压导航轨）、`max-w-[calc(100vw-48px)]`；`Esc` / 点击外部关闭；字段配置：显隐 checkbox（标题锁定）+ 拖拽排序（`DropIndicator`）+ 宽度输入（56–480，table/list）+ 派生字段不列 + 重置；排序 ≤3 级；筛选条件组 + 派生 optgroup + 值控件复用 `ValueControl` |
| 持久化汇总 | 视图集合 → meta `data_views_v2`（写 60ms 合并防抖）；当前视图 → `shiguang_view_<urn>`；旧 `appflowy_views_v1` 读迁移写回（v1 保留）；旧 `shiguang_columns_*` / `shiguang_board_*` / `shiguang_todo_sort` 作种子并入；不新增服务端路由 / 依赖 |
| 遗留（阶段 3+ 处理） | ① 看板列拖拽重排（矩阵 §24.3 列重排）未实现（本阶段仅列折叠 + 卡片跨列/列内排序）；② 画廊/时间线条目拖拽（§24.3 可拖能力）未实现（只读展示 + 点击打开）；③ 表格 >100 行虚拟滚动未做（沿用 `data-view-components.md` §1.4 阈值）；④ 其余 8 对象页仍走旧实现（阶段 3A/3B/3C 接入）；⑤ 旧 `ObjectTable` / `Board` / `CardView` / `AppFlowyView*` / `TodoQuickAdd` 文件保留待阶段 3 末下线；⑥ 手机端 composer 仍为既有 FAB 规则（阶段 7 统一样式） |

---

### 24.13 Item 136 落地记录（阶段 3B · 账单 / 日程 / 联系人接入）`[N]`

| 项 | 落库值（实现 = 本文档 + architecture-v3 同步） |
| --- | --- |
| 文件 | `src/features/bill/billSchema.ts` / `src/features/event/eventSchema.ts` / `src/features/contact/contactSchema.ts`；`BillView.tsx` / `EventView.tsx` / `ContactView.tsx` 改为 `<ObjectPage schema/>` 薄壳（导出名与 props 不变，`src/App.tsx` 未改；旧组件文件保留待阶段 3 末下线） |
| 只读看板 | 三对象字段全部 `writable: false`、无通用写入口 → `DataViewBoard` 不渲染 `DragHandle`、卡片不可拖；`groupableFieldsOf` 过滤 `writable: false` → 工具栏分组下拉禁用 + `title`/可见提示 `[data-dataview-board-hint]`「该对象无可用状态字段 · 只读看板」；看板仍按 `schema.boardField` 只读分列（账单 `status` 含派生 overdue；日程 `time_bucket` 今天/即将/已过；联系人 `category`） |
| 派生字段 | 只放 `filterOnlyFields`（日程 `time_bucket` / 联系人 `upcoming_celebration`）：只进筛选面板「派生筛选」optgroup，不进 `fields.order` / 字段配置 / 数据列 / `view.sort`；`viewTypeAvailability(board)` 允许 `boardField` 命中 `filterOnlyFields` |
| 写入口（账单） | `createBillSchema({ onMarkPaid })` 的 `writeField` 仅映射 `status → paid` 的 toggle（architecture-v3 §3.2 口径）；`status` 字段 `writable: false` → 看板仍只读 |
| 保留能力 | 账单摘要条（HeaderStrip：本月已付 / 未来 7 天待扣 / 订阅年化成本）+ 金额币种 / 周期中文映射；日程参与者（relations + contacts → refs）/ 地点 / 时间范围（含全天）/ 循环文案（含下次触发）；联系人生日 / 分类 / 联系方式 + 7 天内生日 / 纪念日横幅 |
| 共享层最小扩展 | `ObjectPage` 新增可选 `headerStrip?: ReactNode`（`[data-object-header-strip]` 固定摘要条）；`dataViewModel.groupableFieldsOf` 过滤 `writable: false`；`DataViewToolbar` 只读看板可见提示 |
| 持久化 | 视图集合 → `data_views_v2`（内置 6 视图 id = 类型；自定义 `af_*`）；旧 `appflowy_views_v1` 迁移写回 + `shiguang_columns_<bill|event|contact>` / `shiguang_board_<bill|event|contact>` 作种子并入；旧 `shiguang_sort_<urn>` 仍作页面默认行序读取 |
| 验收 | `verify-item136-cdp.mjs` 50/50 checks + 42 截图 + metrics；`uiItem136.test.ts` + 三对象 schema 单测；校准 `uiItem100/115/76/79/R12Table`；`pnpm check` / `pnpm build` 全绿；遗留见 `docs/design/ui-item136-acceptance.md` §5 |

---

### 24.14 Item 139 落地记录（阶段 3 合并收口 · **阶段 3 全部对象接入完成**）`[N]`

> 将 `lucas4ai/v3-phase3b`（Item 136：账单/日程/联系人）与 `lucas4ai/v3-phase3c`（Item 137：剪藏/视视/自定义）基于 `main`（已含 135：任务/灵感/笔记）依次合入，共享层可选扩展取**并集**，冲突测试校准到最终统一状态。

| 项 | 落库值（实现 = 本文档 + architecture-v3 §3.4 / §5 同步） |
| --- | --- |
| 合并顺序 | `main 3e98e5a` → merge `3b`（b23c6c1）→ merge `3c`（663e786）→ 收口提交（本记录） |
| 冲突清单 | ① `components/dataview/types.ts`（135 `legacyViewAliases`/`ExtraDataView` vs 137 `renderCover`/`defaultViewId`/`defaultCardSize`/`timelineGranularityKey`）→ 取并集；② `useDataViewPrefs.ts`（`readSavedViewId(schema)` vs `(urn, fallback)`；`extraViewIds` vs `defaultViewId` 回退）→ 合并为 `readSavedViewId(schema)` 同时消费 `defaultViewId` + `legacyViewAliases`，缺失回退优先 `defaultViewId` 再内置视图；③ 测试冲突 `uiItem106/76/79/115/R12Table`（三批各自校准旧状态）→ 按最终统一状态重写；④ 非冲突自动合并：`ObjectPage.headerStrip`、`DataViewToolbar` 只读提示、`dataViewModel` 分组排除与 `defaultCardSize` |
| 共享层最终并集 | **135**：`legacyViewAliases` / `ExtraDataView` / `extraViews` / `toolbarExtras` / `headerActions` / `boardWritable`；**136**：`ObjectPage.headerStrip`（`[data-object-header-strip]`）/ `groupableFieldsOf` 排除 `writable:false` / 只读看板提示「该对象无可用状态字段 · 只读看板」；**137**：`renderCover` / `defaultViewId` / `defaultCardSize` / `timelineGranularityKey`（画廊 / 时间线消费）。全部可选，缺省行为与 §24.12 一致 |
| 最终统一状态 | 10 个对象页（待办/任务/灵感/笔记/账单/日程/联系人/剪藏/视觉/自定义）全部 `<ObjectPage/>` + schema；`src/features` + `src/App.tsx` 对 `ObjectQuickAdd`/`TodoQuickAdd`/`QuickAddShell` 引用 = 0；旧 `ObjectTable`/`ObjectPageShell`/`Board`/`CardView`/`AppFlowyView*`/`QuickAdd*` 文件**保留不物理删除**（留给收尾 item）且无对象页引用；兼容 shim `src/features/TodoView.tsx` / `NotesView.tsx` 保持 App import 路径 |
| 测试校准 | 重写 `uiItem115`（115-7：10 页全部 ObjectPage、内联输入下线、保留可选 `onQuickCreate` 入参）、`uiItem79`（79-3：10 页 ObjectPage + DataViewTable 单表 + 旧文件保留）、`uiItem76`（表格全量 10 页统一）、`uiItem106`（笔记/视觉时间线均由 DataViewTimeline 承载）、`uiR12Table`（10 页 schema + 单表）；新增 `uiItem139.test.ts`（共享层并集行为 + 最终状态 + 验收证据）；保留 135/136 schema 与 CDP 断言不删精神 |
| 验收 | `pnpm check`（tsc + 全单测 1752+ + vite build）全绿；四份 CDP 脚本在独立端口 + 隔离 `SHIGUANG_DATA_DIR` 全绿：134 44/44、135 52/52、136 50/50、137 49/49（合计 195 checks，125 张截图复用于 `docs/design/ui-item139-shots/run-13x/`）；`verify-item134/135/136/137-cdp.mjs` 均不碰 3000 预览与 `~/.shiguang/data` |
| 遗留（交收尾 item） | ① 物理删除旧组件与旧视图文件（`ObjectTable`/`Board`/`CardView`/`AppFlowyView*`/`useAppFlowyViews`/`QuickAdd*`/`ObjectPageShell`/`ListTools`/`TableConfigControl`）并同步删除对应旧断言；② `App.tsx` 仍向对象页传可选 `onQuickCreate`（页面不再消费，可随收尾清理）；③ 看板列重排 / 画廊·时间线条目拖拽 / 表格虚拟滚动（沿用 §24.12 遗留）；④ 阶段 4+（右侧栏 / 日历 / 样式 / 移动端）；详见 `docs/design/ui-item139-acceptance.md` |
---

### 24.15 Item 146 阶段 0 契约冻结落库记录（DataView 规范修订）`[N]`

> 本任务只做**契约与规范冻结**（不改运行时实现 / 不改测试断言）：依据审计 `docs/design/dataview-quality-audit-v2.md`（item 144，§8.2 修订清单）。实现阶段与写域归属见 `docs/design/architecture-v3.md` §5「item 144 修复阶段 0–4」。

| 项 | 落库内容 |
| --- | --- |
| 默认视图与可删除性 | §24.3.1（默认集矩阵：todo/task/idea/clip/bill/event/contact/custom=`['table']`、note=`['list','gallery']`、media=`['gallery']`、idea `graph` 不入默认集）+ §24.3.2（读取时幂等收敛迁移 `migrateViewsV2`，不新增 `data_views_v3`，不丢用户排序/筛选/字段配置）+ §24.4（可删至少留 1；旧待办 `list` 映射修订；`defaultHidden` 作用域） |
| 字段完整性与搜索 | §24.5.1（字段完整性口径 + owner 点名展示出口清单 + `searchTextOf` 单一出口 + 旧键别名表 + `overdue` 恢复三态 + 筛选字段对齐） |
| 分组 | §24.3（矩阵：feed/timeline 不支持）+ §24.8.1（`groupableFieldsOf` vs `boardDragWritable`；table/list/gallery/board 均渲染分组头 + 折叠；`collapsedGroups` 持久化；移动卡片同分组；只读对象不禁用分组） |
| 对齐与 Notion 交互 | §4.1 / §4.3.1（`getCellAlign` 唯一出口、同起点、center、占位符、行手柄、日期列宽、表宽、sticky、hairline、gutter）+ §24.6.1（行选择 / `+ 新建行` / 表头 hover 菜单 / 右键菜单 / inline 编辑 / 分组折叠 + 排序入口；不采纳项写明）+ §24.7（手柄/gutter/可写集合/只读分组） |
| 字体统一 | §21.1.1（行高唯一映射 + 例外登记：11/14、12/17、14/24、16/24、18/24、20/28；tag 11/14/500；kbd 12/17；占位符同档；AI 输入框桌面 14/24 / 手机 16/24；日历/Markdown 为行高例外家族；禁断点覆盖行高；katex 去 `1.06em`）+ §21.3.1（同角色唯一档位：卡标题 14/500；按钮按高度 28→12/500、32/34→14/500；`StatusBadge` 12/600 vs `StatusCell` 12/500 定稿）+ §21.5/§21.6/§21.7 + §22.2/§22.4/§22.7/§22.9 |
| 测试与验收纪律 | §31.5（不变量断言不得由实现 worker 自行放宽；验收脚本由独立验收方先冻结；默认视图集/字段完整性/分组渲染/逐单元格对齐/字体基线为硬门槛） |
| 类型冻结（仅类型） | `src/components/dataview/types.ts` `ObjectViewSchema<T>` 可选扩展：`defaultViews?` / `defaultHidden?: string[]` / `renderTitleLeading?` / `renderTitleBadges?` / `renderFieldAffix?` / `searchText?` / `writableFields?` / `groupableFields?` / `supportsGroupBy?` / `legacyKeyAliases?`；`defaultViewId` 语义核定；`DataViewType` 兼容 re-export（`viewConfig.ts` 仍唯一来源）；全部可选、向后兼容，现有 10 个 schema 零修改编译通过 |
| 不改项 | 运行时实现（`dataViewModel.ts` / `useDataViewPrefs.ts` / `DataView*.tsx` / `index.css` / 各 `*Schema.ts` / 旧 `viewConfig.ts`）与全部测试断言；`ViewConfig` 新增 `collapsedGroups?` / `selection?` 仅作规范先行目标，由阶段 1 线 A 落代码 |
| 验收（规范层） | `docs/design/design.md` 内部无矛盾（旧「6 内置不可删」「默认视图 = 6」已就地修订）；`docs/design/architecture-v3.md` §5 阶段表已加入 item 144 修复阶段 0–4；`tsc --noEmit` + `pnpm check` + `pnpm build` 全绿（本任务未改运行时/断言） |

#### Item 164 变更记录（阶段 8 收尾 · Owner 拍板 4 项）`[N]`

| 项 | 落库内容 |
| --- | --- |
| 行选择列缺省关闭（§24.6.1 #1） | `ViewConfig.selection?: boolean`（`src/utils/viewConfig.ts` 归一缺省省略 = `false`）；`DataViewTable` 由原先常显改为 `view.selection === true` 才显示选择列（表格 + 移动卡片同遵循）；选择工具条开关 `[data-selection-toggle]` 打开/关闭后写 `data_views_v2` 持久化（`useDataViewPrefs.updateView`），刷新保持；全选 / indeterminate / Ctrl·Cmd / Shift / 已选计数 / 清除能力保留；关闭时清空已选 |
| 手机推荐 chips 视觉 24（§22.5 / §28.2） | `src/index.css` 手机断点 `.sg-composer-suggestions button` 由 32 → **24**（= `--chip-height`）；`::before` 外扩 `-10px -1px` → 热区 **44**（≥40 下限，保持既有热区），既有单行横滑 + 右缘 24px 渐隐 mask 保持；设计规范无需例外登记（与 §22.5 同值） |
| 笔记阅读页主标题 `.doc-title`（§21.3.1 / §21.4） | `ObjectWorkspace` 笔记阅读态主标题（标题输入 / 回退 h1）套 `.doc-title`（18/600/24；`!mb-0` 保持既有间距），`.doc-title` 从死 CSS 变为被消费；`verify-v3-typography-cdp.mjs` 增补存在性 + computed `18/600/24` 断言 |
| 旧组件 / 死文件清理（architecture-v3 §5 阶段 8） | 抽出 `StatusCell` → `src/components/shared/statusCell.tsx`、`objectCountText` → `src/components/shared/objectMeta.ts`；删除 22 个死文件（ObjectTable / objectTableModel / FieldConfigDialog / Board / boardUtils / CardView / AppFlowy 4 件 / QuickAdd 3 件 / ObjectPageShell / ListTools / TableConfigControl / TaskBoard / TodoBoardConfigControl / todoBoardPrefs / TodoBoardCard / TaskBoardCard / IdeaBoardCard / HomeDigestPanel / homeDigestRows）；清 `App.tsx` / 各 View 残留 `onQuickCreate` 与 `shared/index.ts` 旧导出；对应仅测旧实现的单测/断言删除或按新实现校准 |
| 规范取值校准 | §27.2 flyout x 断言改「折叠 rail 展开层右缘 + 4（实测 220 = 展开覆盖层 216 + 4）」；§23.6 登记待办 hero 三行拖拽豁免；§25.6 <1280 周视图面板覆盖层（不压缩列宽，1024×640 列宽 ≥64）；`ContactAvatar` xs 字重 600 → **500**（对齐 §21 `--fs-11` 500）；`verify-v3-align-cdp.mjs` 选择断言先开启选择列再测 + 新增默认无选择列 / 开启后出现 / 持久化断言；`verify-item162-cdp.mjs` chips 视觉 24 断言 |
| 文档 / 注释收尾 | `AGENTS.md` 必读表升 design.md v3.0（§21–§32 / DataView·Schema 规范 / run-all 验收命令）；`CHANGELOG.md` 补 v3 用户可见变更摘要；4 处陈旧注释清理（`uiKit.ts` / `MarkdownRenderer.tsx` / `ObjectCheckbox.tsx` / `SchemaFieldEditor.tsx`）；验收证据 `docs/design/ui-item164-acceptance.md` + `ui-item164-shots/` + `scripts/verify-item164-cdp.mjs` |

---

## 25. 日历 v3.0（定稿：去图例 · 右栏同源 · 开合交互 · 键盘/右键 · 舞台比例）`[N]`

> Owner：「日历：右上角对象图标不要，右侧栏要跟其他一样，以及日历跟右侧栏的交互处理」。
> 本章是日历的**定稿口径**，与 §10.9（Item 124）/ §10.10（Item 125）/ §10.11（Item 128）一致（几何数值逐项沿用，不冲突）；新增：图例移除的确认、右栏与对象侧栏完全同源（§23）、右键与键盘可达、交互状态机。
> **Item 141（v3.0 阶段 5 日历交互补齐）**：§25.3 补齐键盘明细（`Home`/`End` 行首尾、`PageUp`/`PageDown` 换月、焦点与选中日同步、面板 Tab 陷阱、Esc 层级、关闭归还焦点）与右键覆盖面（日期格 / 类型图标 / 事件块 / 全天 / 账单 chip / 面板条目 / 组内条目）；§25.6 补齐周视图首屏滚动公式（今天在周内 → `max(08:00, 当前时刻 −1h)`，否则 `08:00`）、事件块两行与窄列收纳、账单金额缩写可见文案；实现与实测见 `docs/design/ui-item141-acceptance.md`。

### 25.1 工具栏：右上角对象图例移除（确认，不回归）

| 项 | 规范 |
| --- | --- |
| 移除项（确认） | 工具栏右上角**对象图例排**（9 对象图标 hover/focus 预览入口、`CalendarLegend` / `buildLegendRanges` / `LEGEND_SPECS` / `[data-calendar-legend]`）**确认删除**，不占常驻空间；不得以任何形式回归（图标排、点阵、折叠菜单都不加） |
| 右侧保留 | 仅统计计数（`本月 N 项` / `本周 N 项`，`data-calendar-count`，12/400 `tabular-nums`；`md` 以上显示） |
| 左侧保持 | 年月标题（16/600/1.35）+ 上一月（周）+ 下一月（周）+ 今天 + 月/周分段（32 视觉 / 40 热区，14/500） |
| 类型筛选替代路径 | ① 点日期格内**对象类型图标** → 面板弹出 + 按该类型筛选（面板内「当日全部」清除）；② 面板内按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`）；③ 周视图事件块 → 面板二级详情 |

**禁止**：恢复图例；把对象类型图标做成常驻筛选条（占工具栏空间）；工具栏右侧出现 ≥3 组控件。

### 25.2 右侧栏：与对象侧栏完全同一组件 / 规范

| 项 | 规范 |
| --- | --- |
| 组件 | `CalendarDayPanel` 复用 **`DetailScaffold`（44px 顶栏 + 左置关闭）+ `DetailPanelBody` + `DetailPanelSection`**（§23.1，同一族同一文件） |
| 宽度 | `--sg-calendar-day-panel-w: min(var(--sg-detail-drawer-w), 40vw)`；**与对象侧栏共享同一宽度偏好** `shiguang_detail_panel_width`（默认 400、320–640、拖拽左缘手柄 / 双击复原 / 键盘 ←→）；<1024 按 40vw 夹持（768 → 307） |
| 外壳 | 舞台内 `rounded-xl`(16) + 1px `hairline` + `surface-1` + `--sg-shadow-popover`；高度与月历卡同 `max-height`（上下边对齐） |
| 顶栏 | 44px；列表层级左置 `✕ 关闭`（12/17/500，`data-calendar-detail-close` + `data-detail-close`）；二级详情 `← 返回X`；右缘无额外图标（日历右栏不带对象侧栏的三操作图标） |
| 正文 | padding 16、分组间距 24、标题 16/24/600（`{M} 月 {D} 日 · 周X` + 休/班 badge + 农历摘要 12/17）、分组标题 12/17/600 大写 + 14px 图标 + 计数 12/400 tabular、条目 14/500（2 行截断）+ 12/400 tabular meta、行间 `hairline` 60%、整行 hover `surface-muted` 62%、空态 14/400 居中 |
| 唯一滚动容器 | `[data-detail-scroll]`（正文）；顶栏固定；二级详情同一骨架 |
| 字段行 | 日历右栏为**列表型内容**（条目 + meta），不使用 `DetailPanelProp` 字段行；进入对象二级详情后字段行按 §23（label 76 / 行 32） |
| 手机 | 不渲染右栏/槽位；点日期弹 `MobileSheet` 当日清单（顶栏 44 + 关闭 40×40 命中） |

**禁止**：日历右栏另写一套外壳 / 顶栏 / 关闭按钮 / 内边距 / 标题字号；日历右栏宽度固定 320；与对象侧栏各存一份宽度偏好；右栏在 768 宽下把 7 列挤到不可用（必须按 40vw 夹持 + 窄格收纳，§25.4/§25.6）。

### 25.3 日历 ↔ 右侧栏交互（状态机）

**状态**：`closed`（默认，`selectedKey = null`，面板槽位 0 宽）→ `day-list`（该日列表层级，面板展开）→ `day-detail`（该对象二级详情，可返回 `day-list`）。

| 触发 | 起始态 | 结果 |
| --- | --- | --- |
| 进入日历 | — | **`closed`**：无选中日、无面板、月历/周视图独占 `1fr` 满宽（1440×900 网格 1094×616） |
| 点日期格（整格热区） | closed / day-list / day-detail | 选中该日（圆形标识迁移）+ 面板展开/切到该日 `day-list`（重置类型筛选与二级详情） |
| 点格内对象类型图标 | closed / day-list | 面板展开 + 按该类型筛选（面板内「当日全部」清除筛选） |
| 点周视图事件块 | closed / day-list | 面板展开并直接进入该对象 `day-detail` |
| 点面板内条目 | day-list | 进入 `day-detail`（主视图留在日历，不跳页） |
| 点二级详情「← 返回X」 | day-detail | 回 `day-list`（保留当日与类型筛选） |
| 点顶栏「✕ 关闭」 | day-list / day-detail | → `closed`（清选中态 + 类型筛选 + 二级详情，槽位回 0，网格回满宽） |
| 点主视图空白（`data-calendar-main` 的 onClick；日期格 / 按钮 / 链接 / 当日清单豁免） | 任意展开态 | → `closed`（不用 document 级监听；编辑失焦先提交不丢数据） |
| `Esc` | day-detail → day-list → closed | 二级详情内先返回当日列表（`DetailScaffold` 处理）；再 Esc 关闭面板；可见弹层 `[role="dialog"]` 自行处理 Esc |
| 切月 / 切周（跨月）且选中日不属于当前月 | day-list / day-detail | 面板**自动关闭**并清选中态（不回落选中新月份 1 号）；无选中日切换月/周不移动光标 |
| 点「今天」 | 任意 | 跳转到今天并选中今天（面板展开，`day-list`） |
| 月 / 周分段切换 | day-list | 保持选中日（若在新视图范围内）；面板内容保持该日；不在范围内则关闭 |
| **右键日期格** | closed / 任意 | 等同「点日期格」：聚焦该格 + 选中该日 + 展开 `day-list`（`preventDefault` 阻止浏览器原生菜单；v3.0 不提供自定义右键菜单） |
| **右键类型图标 / `+` 溢出** | closed / 任意 | 等同点击：聚焦该图标 + 展开面板并按该类型筛选（`+` → 当日全部），阻止原生菜单 |
| **右键周视图事件块 / 全天条 / 账单 chip** | 任意 | 等同点击：聚焦 + 面板展开并进入该对象 `day-detail`（账单 chip 同），阻止原生菜单 |
| **右键面板条目 / 组内条目** | 任意 | 等同点击：聚焦 + 进入该对象 `day-detail`，阻止原生菜单 |
| **Esc 层级** | 任意 | 可见弹层（`[role="dialog"]`，Popover/Sheet 自处理）→ 二级详情（`DetailScaffold` 返回 `day-list`）→ 面板（关闭 `closed`）→ 日历；上层已 `preventDefault` 时下层不重复处理；面板关闭后焦点归还触发元素（日期格 / 类型图标 / 事件块 / 工具条按钮）；点空白关闭不回收焦点 |
| **键盘（日期格）** | closed / day-list | `Tab` 按日历线序（上行→下行、行内左→右）聚焦日期格；`Enter` / `Space` 打开面板（= 点击）；`←/→` 焦点 ±1 日、`↑/↓` 焦点 ±7 日（跨周跨月自动翻页并保持焦点）；`Home` / `End` 行首（周一）/ 行尾（周日）；`PageUp` / `PageDown` 上一月 / 下一月（同日，超月长夹到月末，跨月自动翻页并保持焦点）；`T` 今天并选中；**焦点与选中日同步**（面板展开时移动焦点即切换选中日；闭态仅移焦点不展开）；焦点环 = 日期数字圆上 2px accent 50%（`--sg-shadow-focus`）；`Esc` 见上（弹层 > 二级详情 > 面板 > 日历）；面板内 `Tab` 首尾循环（焦点陷阱） |
| 面板宽度拖拽 | day-list / day-detail | 与对象侧栏同一手柄；网格同步让位收缩（面板宽 = 偏好宽，7 列仍全可见） |
| 手机点日期 | closed | 底部 `MobileSheet` 当日清单（不渲染右栏）；关闭 Sheet 回到无选中态 |

**月历日期格可及性**：原生 `<button data-calendar-date>`，`aria-pressed={isSelected}`，`aria-label="2026-12-31 周四 · 3 项"`，`data-calendar-selected` / `data-calendar-daynum-state`（`selected` / `today` / `idle`）。

**禁止**：进入日历默认展开面板；点空白用 document 级监听（误关编辑）；跨月后仍保留面板；用 hover 打开面板；右键弹自定义菜单阻挡编辑；键盘只能 Tab 到日期格却不能选中。

### 25.4 舞台比例与让位收缩（沿用 §10.11 A + §10.10 C，v3.0 复核）

| 项 | 规范（数值与 §10.11 同源） |
| --- | --- |
| 舞台限宽居中 | `data-global-calendar` 加 `md:mx-auto md:max-w-[1120px] md:w-full`；工具栏与月历边界卡左右边对齐（1440×900：容器 x=192..1312 宽 1120）；页面外层 padding 沿用 §11.1（32/24/12，不改全局 token） |
| 高度由内容决定 | 根内联 `--sg-calendar-rows`（5 / 6）→ 网格 `max-height: calc(var(--sg-calendar-rows) * 124px - 4px)`；卡与面板 `max-height: calc(var(--sg-calendar-rows) * 124px + 64px)`；卡仍 `flex-1 min-h-0`，可用高度不足按视口收缩 |
| 单元格同高 | 5 行月与 6 行月**同高 120px**（默认 1440×900：网格 1094×616 / 1094×740，单元格 152.8×120；1280×720：152.8×111.2；1024×640：120.8×95.2；768×800：86.6×120） |
| 格内层级 | 日期圆 **28px / 18·600** 锚点；农历 12/400；图标行高 24（按钮 24 + 图标 16 + gap 2）；`max-width:1023px` 收紧 16/12/0 |
| 面板槽位让位 | `data-calendar-panel-slot` flex 成员：闭合 `flex:0 0 0;width:0;margin-left:0` ↔ 展开 `flex-basis/width: var(--sg-calendar-day-panel-w); margin-left: 12px`；180ms 过渡（`flex-basis/width/margin-left`）；`prefers-reduced-motion` 关闭 |
| 展开态实测（1440×900） | 主区 708、卡 708×684、网格 682×616、单元格 **94×120**（可用内容宽 80 ≥ 72 不触发窄格）；面板 **400×684** 与卡上下对齐；**7 列全可见、面板零重叠** |
| 窄格（可用内容宽 < 72px） | ① 休/班角标进文档流（`position: static`，顶部一行右对齐）；② 隐藏农历；③ 居中栈去横向 padding（28px 圆完整）；④ 图标按实测宽收纳 + `+`（放不下 1 个则不渲染）；不换行不裁切 |
| 矮 / 窄视口分档 | `max-height:700px` 格内边距 6→4；`620px` 隐藏农历；`520px` 隐藏图标行；`max-width:1023px` 格内边距 6→4 + 类型图标 16/12/0 间距 |
| 一屏不滚动 | 全部验收视口（1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 + 6 行月）默认与展开态：`scrollH === clientH`、无横向溢出、全格 `overlapPx = 0`、`clippedParts = 0`、`visibleColumns = 7`、`panelOverlapCells = 0` |
| 面板外壳 | 见 §25.2（rounded-xl 16 / 1px hairline / `--sg-shadow-popover`，与卡同 max-height） |

### 25.5 选中日期与数字档位（沿用 §10.9 B / §10.10 E）

| 元素 | 状态 / 值 |
| --- | --- |
| 选中 | **28px 正圆**（`h-7 w-7 rounded-full`，数字居中）：`bg-accent-solid` + `on-primary`（`#ffffff`，禁用 `dark:text-slate-950`） |
| 今天（未选中） | 28px 柔圆：`--sg-accent-soft` 底 + `text-accent` |
| 未选中 | 正常日期数字 18/600 `text-ink` |
| hover | 数字圆轻底 `group-hover:bg-surface-muted`（不是整格换底） |
| focus-visible | 数字圆上 2px `--sg-shadow-focus` |
| 手机紧凑格 | 选中 = 20px 实心圆；今天未选中 = 20px 柔圆；日期数字 12/600 |
| 数字档位 | 年月标题 16/600；日期数字 18/600/1.2；农历 12/400；星期表头 12/600；休班角标 12/600；工具栏计数 12/400 tabular；面板日期标题 16/600；面板摘要 12/400；分组标题 12/600；条目 14/500；条目 meta 12/400 tabular；空态 14/400 |

### 25.6 周视图（`WeekGrid`）可用性基线（修 R31 P1-4）

| 项 | 规范 |
| --- | --- |
| 首屏滚动 | 进入周视图自动滚动到工作时段：今天在周内 → `max(08:00, 当前时刻 − 1h)`（深夜不早于 08:00，避免停在全天空白处）；今天不在周内 → `08:00`；`scrollTop = min(时间轴顶部偏移 + 分钟/60 × 48px, 最大可滚动距离)`（1440×900 视口内容不足时贴底 → 08:00 仍位于可视区顶部 ≈35px；1440×700 / 1024×640 可精确顶对齐）；切换月/周保留 `scrollTop`（首次进入才自动定位） |
| 事件块 | 保留 `title` 全文（`标题 · 时间 · 地点`）+ hover 提示；两行可读 = 标题（14/500）+ 时间 · 地点（12/400 tabular）；高度 ≥64px（1.5h+）允许标题 `line-clamp-2`（14/500）折两行；窄列（列宽 <120px，面板展开）去掉行内图标并收紧内边距（`px-0.5`），最小可读宽 64；任何截断必须落在有 `title` 全文的块内 |
| 全天行 chip | 可见文案只放金额缩写 `¥1,280`（整数不带小数，§22.8；≥1 万 `¥1.2 万`；多笔 `+N`），不截成 `¥1,280.0…`；「到期 / X 笔账单」语义在 `title` / `aria-label` |
| 让位 | ≥1280：面板展开时周视图随槽位正向让位收缩，事件块无重叠、无裁切、一页不滚动；**<1280（768–1279）：周视图面板改覆盖层**（`position:absolute` 贴舞台右缘，不压缩周列宽；1024×640 + 400 面板实测列宽 ≥64px，修 R31 P1-4 窄列残留；Item 164）。月视图保持既有让位收缩（7 列全可见） |
| 禁用 | 首屏停在 00:00 大段空白；事件块落卡片底边被裁；无 title 的硬截断 |

### 25.7 日历禁止用法（专项）

1. 恢复右上角对象图例；2. 右栏另写一套外壳/宽度（非 400 / 非共享偏好）；3. 默认展开面板；4. 面板叠加遮挡日期格（必须让位收缩 7 列可见）；5. 跨月保留面板；6. 鼠标/右键/键盘三条路径任一缺失；7. 一页滚动或横向溢出；8. 格内元素重叠（overlapPx > 0）；9. 手机渲染右栏（必须 Sheet）。

---

## 26. 对象页与记录页 v3.0（移除对象内输入框 · 记录页重构）`[N]`

### 26.1 对象内输入框移除（`QuickAdd` 下线）

> Owner：「对象内的添加待办这类的输入框，不需要，因为我们底部有 ai 输入框了」。

| 项 | 规范 |
| --- | --- |
| 移除范围 | 9 个对象页（待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 自定义对象）内的**常驻内联输入行**：`TodoQuickAdd`、`ObjectQuickAdd`（均基于 `QuickAddShell`）——其 DOM 锚点（`data-todo-quickadd` / `data-object-quickadd` / `[data-quick-add]`）与样式一并删除；`QuickAddShell.tsx` / `ObjectQuickAdd.tsx` / `TodoQuickAdd.tsx` 三个文件在全部接入移除后下线（迁移顺序见 `architecture-v3.md` §5） |
| **唯一创建入口** | **底部 AI 输入框（`ScopeComposer`）**：对象页 scope = 当前对象 spec（如「待办」页 → 待办作用域）；记录页 scope = 全局自动分流 + `@` 指定；搜索页保留 search 作用域 |
| 位置与布局 | `ScopeComposer` 恒为页面 flex 列的 `shrink-0` 最后成员（不使用 sticky；数据区内部滚动，composer 几何不动且完整落在视口底部；§4.4 布局铁律不变） |
| 移除后空间处理 | 删除输入行后不补占位；数据区底部保留 16px 内边距；表格/列表/看板/画廊/时间线均直接以数据区结束 |
| 空态引导 | 空态块（§24.9）：标题 16/600「还没有待办」+ 说明 14/400「在下方输入框写一句，AI 会帮你整理成待办」+ 可选 ghost 按钮「跳到输入框」（聚焦 composer，**不弹表单、不内联输入**） |
| 顶栏「新建」入口 | 可保留（非内联输入）：打开 `ObjectFormModal` 对象表单弹窗；不得在页内展开行内表单 |
| 记录页 | 记录页底部本来就是 composer；不再另设「添加」按钮或内联输入 |
| R31 P1-2 关联 | `QuickAddShell` 的焦点环缺口（`focus:outline-none` 无环）随组件下线**关闭**；`SearchInput`（14px）与 `.sg-settings-input`（14px + 2px 环 + 手机 16）仍按 §22.3 / §31 P1-2 修正 |
| 键盘 | 对象页 `Enter` / `Cmd/Ctrl+Enter` 仍由 composer 处理（提交语义不变）；`/` 聚焦 composer（与既有快捷键表一致）；对象页不再有「QuickAdd 回车创建」路径 |

**禁止**：任何对象页再出现内联新建输入行；以「空态按钮弹表单」替代 composer；保留 QuickAdd 样式但隐藏锚点；把 composer 改成 sticky 或悬浮 FAB（手机端 FAB 规则见 §28.4）。

### 26.2 记录页（`capture` / 首页）重构

> Owner：「记录：内部也需要重构，目前信息有点不是很适合去观察，最好重新整理下这块的设计」。

**目标**：进入记录页 3 秒内看清四件事——**今天状态 / 还有什么没处理 / AI 刚给了什么 / 最近发生了什么**；信息从顶部起排，composer 落底（修 R31 P0-4）。

**信息架构（4 块，优先级从高到低）**

| # | 块（`data-home-block`） | 回答的问题 | 内容 | 最多行 | 空态 |
| ---: | --- | --- | --- | ---: | --- |
| 1 | **今日状态** `today` | 今天怎么样？ | 日期（`12-31 周四`）+ 今日完成/总数（`3/8` tabular）+ 今日结算状态（已结算 / 未结算徽标）+ 待确认数（徽标） | 1 行（状态条高 40） | 无未结算数据 → 只显示日期 + 「今天还没有记录」12/400 |
| 2 | **待处理** `pending` | 还有什么没处理？ | 待确认条目（待确认队列前 2）+ 逾期待办（按截止昇序前 2） | ≤ 4 行 | 「暂无待处理」14/400 `ink-muted` + 不占整块时整块隐藏（无内容时块不渲染，除非全部为空态） |
| 3 | **AI 结果** `ai` | AI 刚产出什么？ | 最近一次 AI 解析/结算结果摘要（标题 14/500 + 一句说明 12/400 + 可选动作「查看/确认」） | ≤ 2 条 | 无 AI 结果时整块隐藏 |
| 4 | **最近活动** `activity` | 最近发生了什么？ | 最近编辑 / 新增的对象（按 `updated_at` 降序） | ≤ 4 行 | 「还没有记录」14/400 |

**桌面布局线框（1440×900，列宽 `max-w-2xl` = 672 居中；上 16 / 下 16）**

```
┌──────────────────────────── main（flex-col，h-screen，overflow-hidden）────────────────────────────┐
│  ┌───────────────────────────── 列（max-w-2xl 672 居中，flex-col，flex-1 min-h-0）──────────────┐   │
│  │  ┌─ 内容区（flex-1 min-h-0 overflow-y-auto，有事实时从顶排 justify-start；空态居中）───────┐ │   │
│  │  │  12-31 周四 · 完成 3/8 · 今日已结算 · 待确认 1            ← 块1 今日状态条 h40  14/500 │ │   │
│  │  │  ─────────────────────────────────────────────────────────  hairline                 │ │   │
│  │  │  待处理                                    查看全部 →      ← 块2 标题 12/600 大写   │ │   │
│  │  │  ○ 交房租                                    逾期 2 天      ← 行 h40 标题 14/500 + meta 12│ │   │
│  │  │  ○ 待确认：明天 10:00 和贝塔开会 → 日程      待确认        │ │   │
│  │  │  ─────────────────────────────────────────────────────────                           │ │   │
│  │  │  AI 结果                                       2 条          ← 块3（无内容整块隐藏）  │ │   │
│  │  │  今天 3 条待办已整理为待办/日程                3 分钟前      │ │   │
│  │  │  ─────────────────────────────────────────────────────────                           │ │   │
│  │  │  最近活动                                     4 条          ← 块4                     │ │   │
│  │  │  把看板统一为 DataView                        10 分钟前      │ │   │
│  │  └─────────────────────────────────────────────────────────────────────────────────────────┘ │   │
│  │  ┌─ composer（shrink-0；推荐字 chips 12/500 h24 + 输入 14/24 最小高 88）────────────────────┐ │   │
│  │  │  [明天提醒我：给重要的事设…] [把这段整理成待办]                                    │ │   │
│  │  │  写下任何东西…                                                             [发送]   │ │   │
│  │  └─────────────────────────────────────────────────────────────────────────────────────────┘ │   │
│  └──────────────────────────────────────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**空态布局（0 对象）**：内容区 `grid place-items-center` 垂直居中单块：主标题 **16/600**「今天想记点什么？」+ 说明 **14/400** `ink-muted`「一句话、一张图、一段语音都可以——AI 会帮你整理」+ 推荐字 chips 3 条（12/500，h24）；composer 仍在列底（`shrink-0`，几何不动）。

**块 anatomy（统一）**

| 元素 | 规范 |
| --- | --- |
| 块标题行 | 高 28；标题 **12 / 600 / uppercase / +0.02em / `ink-muted`**；右缘操作（「查看全部 →」）12/500 `ink-secondary` hover `ink`；块间 1px `hairline`（上下 margin 8） |
| 行 | 高 **40**（单行） / **56**（含 meta 行）；padding 左右 4（hover 整行 `surface-muted` 62% 圆角 4）；标题 **14/500**（1 行截断 + `title`）；meta **12/400** `ink-muted` `tabular-nums`；行内图标 14（状态点/勾选） |
| 数字 | 完成/总数、待确认数、时间一律 `tabular-nums`；徽标 11/500 |
| 点击 | 行 → 打开该对象详情（抽屉/整页，按既有路由）；块标题操作 → 对应列表页 |
| 块数量 | **≤ 4 块 + 1 composer**；无内容块隐藏（待处理/AI 结果/最近活动可隐藏；今日状态始终显示） |
| 滚动 | **只滚内容区**（`overflow-y-auto`）；页面 `main.scrollHeight === clientHeight`（一屏不滚动） |
| 字阶 | 只用 §21.3「记录页」行：20/16/14/12/11（无 18） |

**布局铁律（修 R31 P0-4）**

| 状态 | 内容区对齐 | composer |
| --- | --- | --- |
| **有事实**（`data-home-digest="facts"`，≥1 条事实） | 内容列**从顶排**（`justify-start`；首块顶 = `main` padding-top 16，实测 ≤ 24） | flex 列最后成员 `shrink-0`，底边 = 视口底 − padding 16（gap ≤ 16，不再悬空 239px） |
| **空态**（`data-home-digest="empty"`，0 对象） | 垂直居中（`justify-center`），仍在内容区内部居中（不推动 composer） | 同上，落底不变 |

**验收断言（P0-4）**：1440×900 / 1440×700 / 1024×640 / 390×844 有事实时 `digest.top ≤ 24`、`composer.bottom ≥ viewportH − 32`、`main.scrollHeight === clientHeight`；空态 `digest` 垂直居中；桌面/手机、浅/深色均通过。

**Item 142 落地细化（规范先行 · 阶段 6A）**

| 项 | 细化口径 |
| --- | --- |
| 度量锚点 | `digest` = `[data-home-digest]` 列根（`top` = main padding-top：桌面 16 / 手机 12）；首块 `[data-home-block="today"]` 桌面顶 ≤ 24（手机大标题在其上，不参与该断言）；块容器 `[data-home-block="today\|pending\|ai\|activity"]`；唯一滚动容器 `[data-home-digest-facts]`（`flex-1 min-h-0 overflow-y-auto`）；composer 包装 `[data-home-composer]`（`shrink-0`，`[data-home-digest]` 直接子项） |
| 移动端落底 | <768 底部 Tab Bar（41px）位于 `main` 之下：`composer.bottom ≥ viewportH − tabbarH − 8`（等价 `composer.bottom ≥ main.bottom − 8`）；桌面仍 `composer.bottom ≥ viewportH − 32` |
| 空态 | `[data-home-digest="empty"]`：内容区 `grid place-items-center`；主标题 16/600「今天想记点什么？」+ 说明 14/400 + 推荐字 chips 3 条（取 `getComposerSuggestions({kind:'home'})` 前 3 条，12/500 h24）；composer 落底不变 |
| 今日状态条 | 高 40：日期 `MM-DD 周X`（14/500）+ `完成 done/total`（12/400 tabular）+ 结算徽标「已结算 / 未结算」（11/500）+「待确认 N」徽标（11/500，N>0 才显示）；`dailySweepSummary` 存在 = 已结算；`total===0 && 无待确认 && 未结算` → 日期 +「今天还没有记录」12/400 |
| 块标题行 | 高 28 + 右缘「查看全部 →」（12/500）→ `pending` / `history` / `objects` 视图；块间 1px `hairline`（上下 margin 8） |
| 待处理块 | 待确认队列（`pendingReviews` 前 2）+ 逾期待办（`todoGroupOf === 'overdue'` 按 `due_at` 昇序前 2），总数 ≤ 4；行 40 单行（标题 14/500 截断 + `title`，右缘 meta 12/400 tabular：`待确认` / `逾期 N 天`） |
| AI 结果块 | 来源 = 最近一条成功整理记录（`ingestHistory` `status==='done'`）+ 最近一次每日结算摘要（`dailySweepSummary`，`patchCount>0 或 notices.length>0`），≤ 2 条；标题 14/500 + 一句说明 12/400 + 时间 12/400；无来源整块隐藏 |
| 最近活动块 | 未删除对象按 `updated_at` 降序取 4；行 40：标题 14/500 截断 + 右缘 `类型 · 时间` 12/400 tabular |
| 数据源 | 纯函数 `buildHomeFacts()`（`src/features/home/useHomeFacts.ts`，可单测）+ 薄 hook 只读 `loadDueReminders`（不 ack）；`facts` = 存在未删除对象 或 任一事实块非空；0 对象且无事实 = `empty` |

### 26.3 对象总览卡（对象总览页 / `objects` 视图，修 R31 P2-5）

| 项 | 规范 |
| --- | --- |
| 网格 | ≥1280：3 列；1024–1279：2 列；<768：1 列；gap 12 |
| 单卡 | 高 **76–88**（上限 88，目标 76）；内边距 **12 / 8**（`px-3 py-2`，纵向密度补偿：14/24 较 14/20 每行 +4px，纵向 padding 12→8 抵消）；`surface-1` + 1px `hairline` + 圆角 lg 12；hover `surface-2` + `hairline-strong`；focus 2px 环 |
| Anatomy | ① meta 行（对象类型 12/400 + 时间 12/400 tabular，单行）② 标题 **14/500**（单行截断 + `title`）③ 摘要 **14/400** `ink-secondary`（**1 行**截断） |
| 密度 | 1440×900 首屏 ≥ **8** 张卡 |
| 字阶 | 12 / 14（本卡不使用 16/18） |
| 标签 | 并入 meta 行右缘（前 2 个，`/` 分隔，`truncate`），不另起一行（保持 3 行 ≤88） |
| 落地实现 | 组件 `ObjectOverviewCard`（`data-overview-card`，`role="button" tabIndex=0`，Enter/Space 打开，focus 2px 环）；网格 `grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3`；行高：meta 12/17 + 标题 **14/500/24** + 摘要 **14/400/24** + 内边距 `px-3 py-2`（12/8）→ 实测最大卡高 **87**（≤88，Item 159）；摘要缺省时 2 行（仍 ≤88） |

**禁止**：单卡 108 高 / 3 行松排；摘要 2 行以上；卡片标题 16。

### 26.4 对象页与记录页禁止用法（专项）

1. 对象页内联输入（QuickAdd / 对象内 composer 行）。2. composer 不落底 / 悬空 / sticky / FAB 化（手机 FAB 规则见 §28.4）。3. 记录页整页滚动（必须一屏 + 内容区内部滚动）。4. 记录页块数 >4；块标题用 14/600；行标题用 12。5. 有事实时仍整列垂直居中（P0-4）。6. 空态给内联表单。

---

## 27. 左侧栏规范 v3.0（折叠 / 展开交互修正）`[N]`

> Owner：「左侧栏：目前的设计其实有点奇怪，就是折叠时候，展开缩放握鼠标还需要额外上下调整」。
> 目标：**从折叠态 hover 展开后，鼠标不需要任何上下移动就能点到同一项**；子项不推挤列表；hover 展开覆盖层不透明不叠字（修 R31 P2-1）。

### 27.1 几何（桌面 ≥768）

| 项 | 规范 |
| --- | --- |
| 折叠 rail 宽 | **64**（`--sg-sidebar-rail-w: 64px`），固定不随 hover 改变（`aside` 宽度恒 64，主区不位移） |
| 展开宽 | 默认 **216**（`--sg-sidebar-w: 216px`）；可拖宽 **180–340**（拖右缘 / 双击手柄复原 216）；持久化 `shiguang_sidebar_width` |
| 折叠状态 | 持久化 `shiguang_sidebar_collapsed`（`'1'`/`'0'`）；展开分组集合 `shiguang_sidebar_groups` |
| 头部（品牌区） | 高 **56**；logo 22 + 品牌字标 16/700；折叠态只显示 logo（x 固定） |
| 分区标题行 | 高 **28**（`12/600 uppercase ink-muted`，padding 左右 10）；**折叠态同高占位，渲染 1px `hairline` 分隔线**（不改变行高） |
| 一级项 | 高 **44**（视觉 = 热区 44）；左右 padding 10；圆角 md 8；图标 16 + gap 12 + 文案 14/500；右侧槽（计数徽标 11/500 tabular / 展开箭头 14） |
| 项间距 | gap **4** |
| 子项（展开态内联） | 高 32；左右 padding 10（缩进 28，与父图标对齐）；文案 14/400；选中 `surface-2` + `ink` |
| flyout 子项面板 | 宽 180；项高 32；圆角 md 8 + `surface-1` + 1px `hairline` + `--sg-shadow-popover`；内边距 6；最多 8 项，超出内部滚动 |
| 底部 | 设置项（图标 + 文案，项高 44，与一级项同规） |

> 注：v2.1 §10.6 写的「项高 32」与实际实现（44）不一致，v3.0 统一为 **44**，已同步 §10.6。

### 27.2 折叠 / 展开交互（三态 + 垂直位不变铁律）

**三态**：① **展开固定**（`collapsed = 0`，`aside` 宽 = 偏好宽）；② **折叠**（`collapsed = 1`，`aside` 宽 64，仅 rail）；③ **折叠 · hover 展开**（覆盖层 64 → 偏好宽，`isVisuallyExpanded`，不写偏好）。

| 规则 | 规范 |
| --- | --- |
| **垂直位不变铁律（v3.0 核心）** | 折叠态与 hover 展开态的**每一个一级项、分区标题、品牌区、底部设置项的 y 坐标与行高完全相同**：项高 44 / gap 4 / 分区标题占位 28 / 头部 56 / padding top 12。⇒ 用户把鼠标停在 rail 某项上 → 200ms 后展开 → **该项仍在指针下，无需上下移动即可点击** |
| 展开不改变列表结构 | hover 展开只做「宽度 + 文字/右侧槽显示」，**不做内联分组展开**（不新增任何行）；分组项的子项在折叠态走 **flyout**（下方），不占用 rail 内部高度 |
| hover 触发 | 鼠标进入 rail 区域（`onMouseEnter`）→ 120ms 延迟后展开（防误触）；离开 rail + 覆盖层 → 120ms 延迟收起；`Esc` 立即收起；**`:focus-within` 时展开**（键盘 Tab 进入即展开） |
| hover 覆盖层形态 | **绝对定位覆盖**（`position: absolute; left: 0; top: 0; bottom: 0`），宽度 `prefers 宽`；**背景 `surface-1` 100% 不透明** + 右侧 1px `hairline` + `--sg-shadow-popover`；**禁止**半透明材质（原 `surface 82% + blur 20px` 会叠字，修 P2-1）；不推挤主区（主区不位移、无横向滚动） |
| 宽度过渡 | `width 200ms ease-out`；`prefers-reduced-motion` 关闭过渡 |
| 分区标题 | 折叠态 = 28px 高容器内一条 `hairline`（与展开态的 `12/600` 标题行同高）；hover 展开后同一容器显示标题文字（高度不变 → 下方项不位移） |
| 分组项（有 children） | **折叠态**：hover / 点击父项 → 右侧 `SidebarFlyout`（`x = 当前可见侧栏右缘 + 4`：hover 展开覆盖层时为 `展开层右缘 + 4`（实测 `220 = 216 + 4`，Item 164 校准；不再写 `64 + 4`）；`y` 顶对齐父项顶 ±2；宽 180 / 项高 32；含当前子项高亮 `surface-2` + `ink` + 左侧 2px accent 条）；指针进入 flyout 保持展开（离开延迟 120ms）；点击父项本身 → 进入默认子项（当前 active 子项 / 上次访问的子项 / 第一个子项）；右缘箭头（hover 展开时可见）点击 = 开合 flyout（不导航）。**固定展开态**（`collapsed=0`）：组内联展开（子项 32，仅固定展开态允许推动下方项），点击父项 = 进入父项自身视图并展开组 |
| 滚动位置 | hover 展开 / 收起**不重置** `nav.scrollTop`（同一 `nav` 节点，不改 key / 不重新挂载）；展开时若当前 active 项不在视口内 → 仅调整 `nav.scrollTop` 到 `nearest` 一次（不滚其它项 / 不滚页面） |
| 焦点与键盘 | Tab 进入 rail 整条自动展开；`↑/↓` 在项间移动（roving）；`Enter/Space` 选中；`→` 有子项时打开 flyout / 展开分组；`←` 收起；`Esc` 收起 hover 展开；折叠态每项有 `title` 全量文案；rail 容器 `aria-label="主导航"`，hover 展开期间 `data-sidebar-expanded="true"` |
| **active 指示** | 两态一致且清晰：选中项 = `surface-2` 抬升底 + `ink` 文字/图标 + **左侧 2px `accent-solid` 竖条**（高 20，贴 x=0，y 居中，圆角 999）；父级含 active 子项（折叠时不可见子项）= `surface-muted 80%` 底 + `ink`（**无**竖条）；hover = `surface-3` 底 + `ink`；focus-visible = 2px 环 |
| 折叠按钮 | 展开固定态头部右缘 pin 图标（14，30×30）；折叠态不显示（hover 展开时出现，点击 = 固定展开）；快捷键保持既有 |
| 移动端（<768） | 不渲染桌面侧栏；底部 Tab Bar（§28.4） |

**验收断言（§31 关联）**

| 断言 | 口径 |
| --- | --- |
| 垂直位不变 | 折叠态测得每个一级项 `rect.top`；hover 展开后同一项 `rect.top` 差值 ≤ 1px（全部项成立） |
| 无额外上下移动 | 指针停在折叠态某项中心 → hover 展开后该位置命中同一项按钮（`document.elementFromPoint` 命中同一 `item.id`） |
| 无叠字 | hover 展开截图：覆盖区内背景与文字不出现下层内容透出（背景 alpha = 1） |
| 子项可达 | 折叠态 hover 分组项 → flyout 出现在 `x = 折叠 rail 展开层右缘 + 4`（实测 `220 = 216 + 4`），`y` 与父项顶对齐（±2），子项可点 |
| 滚动保持 | 展开/收起前后 `nav.scrollTop` 相等（除 active 不在视口的首次 `nearest` 滚动） |
| active 指示 | 折叠 + 展开两态均有 2px accent 竖条（宽 ≥2、高 20±1）与 `surface-2` 底（`data-sidebar-active-bar`） |
| 不推挤 | hover 展开前后主区 `main.getBoundingClientRect().left` 不变 |
| 数据锚点 | 内层覆盖容器 `data-sidebar-surface` + `data-sidebar-expanded={true\|false}` + `data-sidebar-overlay={true\|false}`；flyout `data-sidebar-flyout`（`role="menu"`，子项 `role="menuitem"`）；`nav[data-sidebar-nav]`；item 按钮保留 `role="tab"` + `aria-label`。hover 展开期间内层背景 `background: var(--sg-surface-1)` 且 alpha=1（不得用 `.sg-material`） |

### 27.3 左侧栏禁止用法（专项）

1. 折叠态 hover 展开改变项 y 坐标（当前 bug 根因：分区标题/分组内联展开导致垂直重排）。
2. 半透明 + blur 的 hover 覆盖层（P2-1 叠字）。
3. hover 展开推挤主区（内容抖动）。
4. 折叠 rail 宽度非 64 / 随 hover 变宽（必须 `aside` 恒 64 + 内层覆盖）。
5. 折叠态无法看到子项（必须有 flyout）。
6. active 仅靠文字颜色区分（必须有 surface-2 底 + 2px accent 竖条）。
7. hover 展开重置滚动位置；hover 展开与 `prefers-reduced-motion` 冲突。

---

## 28. 移动端 v3.0（同字阶 · 同 token · 触控 40/44 · 修复 P0-3 / P1-3 / P1-6）`[N]`

### 28.1 同源规则

| 项 | 规范 |
| --- | --- |
| 字阶 | **与桌面同一套 6 档**（§21.3 移动端行）；`@media` **不得**覆盖 `font-size`（唯一例外：输入控件 16/24，§28.6）；设置分组标题手机同为 **16/600**（修 P1-3） |
| 颜色 / 表面 / hairline / 焦点环 | 与桌面共用同一 `--sg-*` 变量（不按断点覆盖颜色） |
| 间距 / 圆角 / 控件高度 | 桌面 28/32/34 → 手机 视觉 32–36 / 热区 **40–44**；仅输入控件高度 44 + 字号 16 |
| 布局 | 底部 Tab Bar 4 项（文案 12/400 + 徽标 11/500）；桌面侧栏不渲染；详情用 `MobileSheet`（§23.2） |
| 平台例外 | 仅 ① 输入控件 `input/textarea/select` + composer 文本域 + `@` 镜像层 → **16 / 24**（防 iOS 缩放）；② 触控热区 40/44。见 §12 / §28.6 |

### 28.2 触控目标（手机 ≤767）

| 场景 | 桌面 | 手机 |
| --- | --- | --- |
| 主 CTA | 34 | **≥44** |
| 常规按钮 / Tab | 32 | 视觉 32–36，热区 **≥40**（含设置页 `button`、`.sg-settings-btn`：`min-height: 40`，修 P1-3 的 38） |
| 图标按钮（含 Sheet 顶栏关闭 / 三操作图标） | 30–32 | **≥40×40**（视觉可 30/36，用 padding / `::after` 扩热区，修 P1-3 的 36） |
| 表单输入 | 34 | **≥44**（字号 16）；例外：详情 Sheet / 抽屉字段行内的 inline 控件视觉 34 落在 **40** 行内（行即命中区，§28.4），设置页 / Sheet 表单输入 44 |
| 列表行 / 复选命中区 | 44 / 32 | 44 / **40** |
| 分段控件 | 32 | 32 视觉 + `::after` 外扩 → 40 |
| 推荐字 chip | 24 视觉 / 24 热区 | 24 视觉 / **40** 热区（`::after inset -8`） |
| 拖拽手柄 | 24×24 命中 | **40×40** 命中（视觉 14） |
| Tab Bar 单项 | — | 每项命中宽 **≥44**（4 项均分 390 → 97.5） |
| 日历格内类型图标行 | — | 随格宽紧缩（Item 113：整格日期按钮 ≥44 承接主点击，图标行仅做类型筛选）；**不**另扩 40 热区以免相邻格误触（Item 162 登记例外） |

### 28.3 设置页移动布局修正（修 R31 P0-3 / P1-3 / P2-2）

| 项 | 规范 |
| --- | --- |
| 分组标题 | **16 / 600**（手机不降档；原 12px 规则删除） |
| 开关行 anatomy | `[标题 14/500 flex-1 min-w-0] + [状态 12/400 ink-muted shrink-0] + [Switch 44×26 shrink-0]`，行高 44，gap 12；**顺序固定**「动效 开 [开关]」「提示音 关 [开关]」（修 P0-3 错序） |
| 移动开关 label 规则 | 删除 `[data-settings-root] label:has(>input): { flex-direction: row-reverse; justify-content: space-between; width: 100% }`；改为 `width: auto; margin-left: auto; display: inline-flex; flex-direction: row; align-items: center; gap: 8`（只作用于开关，不撑满行） |
| 「每日结算」行 | 标题 `min-w-0 shrink-0` 单行；开关 `shrink-0` 且完整落在卡片内容区内（`right ≤ cardRight − padding`）；不得被压成竖排（16×96） |
| 按钮 | `.sg-settings-btn` 手机 `min-height: 40`；桌面 `min-height: 28`（修 P2-2 的 25–27）；主操作按钮 34 桌面 / 44 手机 |
| 溢出 | 设置页 `scrollWidth === clientWidth`；卡片内元素越界数 = 0 |
| 桌面不回归 | 桌面设置页仍「每日结算」+ 右置原生 checkbox（26 高）；分组标题 16/600；按钮高 ∈ {28, 32, 34} |

### 28.4 底部 FAB / Sheet / Tab Bar（修 R31 P1-6）

| 项 | 规范 |
| --- | --- |
| FAB 几何 | 尺寸 **56×56**（圆角 full，`--sg-mobile-fab-size`）；**右下角对齐**：`right: 16px`，`bottom: calc(var(--sg-mobile-tabbar-h) + 16px)`（悬在 Tab Bar 上沿之上 16px，不再居中压在 Tab 热区上）；`surface-2` 3px 描边环；图标 20；`--sg-shadow-popover` |
| 热区零重叠 | FAB 矩形与任一 Tab 矩形**不相交**（`elementsFromPoint` 每个 Tab 命中区 ≥44 宽）；原「圆心居中覆盖检索/日历相邻 28px」布局废除 |
| Sheet / 浮层打开时隐藏 FAB | 打开 `MobileSheet` / `Dialog` / 全屏浮层时：`html[data-overlay-open="true"] .sg-mobile-composer-fab { display: none }`（Sheet 容器在 open 时写 `data-overlay-open`，多个 Sheet 以计数器保留，全部关闭即删属性恢复；Item 162 已在 `MobileSheet` 落地）——修「Sheet 下方露出蓝弧压 Tab Bar」 |
| 键盘打开 | 沿用 `html[data-keyboard-open="true"]` 隐藏 FAB |
| Tab Bar | 4 项；高 `2.5625rem + safe-area`；单项命中 ≥44 宽；文案 **12/400** + 徽标 **11/500**；选中 = `ink` + 图标实心态（`fill: currentColor`）+ 无底色块（Item 162 已落地：移除 active `text-accent` / `font-semibold`） |
| 详情 Sheet | 顶栏 **44**；关闭按钮命中 **40×40**；三操作图标命中 **40×40**；**Sheet 最高 92dvh**（`.sg-mobile-sheet.sg-detail-sheet`，内滚）；表单输入 16/24；长文本空值淡 placeholder「—」（`ink-muted`，高度 token **108** 不变）；正文 `DetailPanelBody` padding 12 / gap 12 / label 68 / 行 40 |
| 一屏不滚动 | 首页 / 对象页 / 日历（紧凑月历 + Sheet）：`scrollH === clientH`；页面骨架固定，只有内容区滚动；composer / FAB 不遮挡内容（滚动区底部 padding = FAB 高 + 16 = **72**，`max-md:pb-[4.5rem]`） |

### 28.5 移动端日历 / 记录页 / 视图

| 场景 | 规范 |
| --- | --- |
| 日历 | 紧凑月历 42 格（日期数字 12/600、选中 20px 圆）+ 底部 Sheet 当日清单；不渲染右栏/槽位；Sheet 顶栏 44 + 关闭 40×40 |
| 记录页 | 块与桌面同序（§26.2），列全宽（左右 12 padding），行高 40 / meta 12/400；推荐字 chips 单行横滑 + 右缘渐隐（§22.5）：溢出时容器落 `data-chips-fade-left/right`，手机断点对 `[data-chips-fade-right='true']` 加 24px `mask-image` 渐隐（滑到末尾右缘渐隐自动消失）；composer 落底 |
| 视图 | 表格降级为精选卡片行（§4.5：行标题 14/500、meta 12/400 tabular、状态 12/500、tag 11/500、行高 ≥44、左右 8、hairline 分隔无阴影）；看板列横向滚动 + 长按 220ms 拖拽；画廊 2 列；列表单列 |
| 拖拽 | 长按 220ms 起拖（手柄始终可见 40% 透明）；同 §22.14 指示线 + 播报 |
| 禁止 | 手机降档（设置标题 12、卡片标题 16 变 14 以外的改动）；FAB 与 Tab 交叠；Sheet 打开仍显示 FAB；手机表格继续横向溢出 |

### 28.6 平台例外表（与 §12 一致）

| 例外 | 规则 | 理由 |
| --- | --- | --- |
| 手机输入控件（`<768px` 的 `input` / `textarea` / `select` + composer 主输入 + `@` 镜像层） | **16 / 24**（`--fs-16`，`--text-strong`） | iOS Safari 聚焦 <16px 自动放大页面 |
| 触控目标 | 视觉 32–36 → 命中 **40**；主 CTA / 输入 / 列表行 **44** | 手指命中精度 |
| 装饰极小声 | **无**（v3.0 已删 9/10px；最小 11，仅 tag 胶囊 / 头像首字 / 数字徽标） | 严格 6 档 |
| 全角大写微标签字距 | `+0.02em` 仅 `uppercase` 英文微标签 | 中文 / 英文正文 / 数字字距 0 |

### 28.7 移动端禁止用法（专项）

1. `@media` 里改 `font-size`（除输入 16）。2. 设置页开关 `row-reverse + width:100%`；开关溢出卡片；标题竖排（P0-3）。3. 设置按钮 38 / Sheet 顶栏 36（P1-3）。4. FAB 居中压 Tab；Sheet 打开不隐藏 FAB（P1-6）。5. 手机表格横向溢出；卡片行高 <44；触控目标 <40。

### 28.8 实现落点与验收（Item 162 · 阶段 7 收口）`[N]`

| 项 | 落点 |
| --- | --- |
| CSS（仅 `@media (max-width: 767px)` 及移动专属类） | `src/index.css`：设置开关 label 规则（`width auto / margin-left auto / gap 8`，整行开关 `label.sg-settings-switch-row` 44 行）、设置按钮 `var(--sg-settings-btn-min-h-mobile)` 40 / 主操作 44、设置输入 ≥44、`.sg-settings-input` 手机 44、FAB 右下 `right 16 / bottom = tabbar + 16` + `html[data-overlay-open]` 隐藏、详情 Sheet `min(92dvh, 100%)`、文件尾「Item 162」块（chips 渐隐 mask、`[data-dataview-tab]` 40 热区、详情 textarea 淡 placeholder、卡片内不撑宽） |
| 组件 | `MobileSheet.tsx`（open 写/删 `html[data-overlay-open]`）、`MobileTabBar.tsx`（文案 12/400、选中 `ink` + 图标 `fill`）、`DailySweepPanel.tsx` / `FeedbackPanel.tsx`（开关行 anatomy「文案 → 状态 → 开关」）、`CaptureComposer.tsx`（chips 溢出渐隐状态）、`SchemaFieldEditor.tsx`（长文本空值 placeholder「—」）、`App.tsx`（非 capture `max-md:pb-[4.5rem]`） |
| 单测 | `src/utils/uiItem162.test.ts`（新增）；口径校准：`uiMobile` / `uiItem76` / `uiItem80` / `uiV3Tokens`（按新规范值替换，不放宽） |
| CDP | `scripts/verify-item162-cdp.mjs`（390×844 / 375×812 / 412×915 × 浅/深色；设置 / 总览 / 待办卡片 / 详情 Sheet / 日历 / 记录页 composer + 字体基线与键盘焦点）；证据 `docs/design/ui-item162-acceptance.md` + `ui-item162-shots/` |
| 桌面不回归 | 桌面 6 档字阶 / 行高唯一映射 / 设置页 28·32·34 按钮 / composer 14/24 不变；`node scripts/verify-v3-typography-cdp.mjs` 保持 53/53 全绿 |
| Item 164 校准 | 手机 chips 视觉 32 → **24**（§22.5 同值，`::before` 外扩 -10 → 热区 44 ≥40）；横滑 / 右缘 24px 渐隐不变；`verify-item162-cdp.mjs` 断言同步为「视觉 24 + 热区 ≥40」 |

---

## 29. 可访问性（AA · 焦点环 · 触控 · 键盘 · 拖拽播报）`[N]`

### 29.1 对比度（WCAG AA）

| 组合 | 要求 | 当前取值（§8.1） |
| --- | --- | --- |
| 正文 / 次级文字对 canvas 与 surface-1 | ≥ 4.5:1 | ink 17.9/17.8；ink-secondary 13.0/7.7；ink-muted 5.86/5.30；ink-subtle 4.73/4.64 |
| 表头 / 字段名 / meta（12px 小字） | ≥ 4.5:1 | `ink-muted`（5.86 / 5.30） ✅ |
| 实心强调底上文字 | ≥ 4.5:1 | `on-primary #ffffff` on `#5e6ad2` = 4.70 ✅ |
| 链接 / 强调文字 | ≥ 4.5:1 | light `#3f4ab8`（6.73）/ dark `#6b77e0`（4.89） ✅ |
| 状态色文字（success / warning / danger / info） | ≥ 4.5:1 | §8.1 校准值（dark ≥ 5.6 / light ≥ 4.8） |
| `ink-tertiary`（`#62666d` / `#9a9da6`） | **不达 AA** | 仅装饰 / 空值占位，不得作正文 / 表头 / 按钮文字（§8.1 规则 2） |
| 深色 primary hover（`#4c57c4` + 白字 6.06，Item 133） | ≥ 4.5:1 | 两主题 hover 同值，P2-6 关闭（§8.1 AA 规则 5） |
| 深色 accent-solid 上深字（`dark:text-slate-950`） | **违规** | 4.29；v3.0 全站清 0（§31 P1-1） |
| 标签胶囊 / 徽标色 | ≥ 4.5:1（文字对淡底） | 散列色相取 AA variant（§22.4 / §8.1） |

### 29.2 焦点环（唯一形态）

| 项 | 规范 |
| --- | --- |
| 形态 | **2px `--sg-focus-ring`**（accent 50%）+ `outline-offset: 1px`；box-shadow 形态 `--sg-shadow-focus` |
| 何时显示 | 输入框（`focus` / `focus-within` **即显示**）；按钮 / 链接 / 可点元素 / 可聚焦卡片 / 表头 / 行手柄（`:focus-visible`）；拖拽手柄（focus 即显示） |
| 失效态 | 无效输入 → 环改 `status-danger` 50% |
| 禁止 | 移除 outline 不给替代环；用边框变色冒充焦点环；环宽 1/3px；环色非 accent 50%（除失效态） |

### 29.3 键盘可达（逐场景）

| 场景 | 键位 |
| --- | --- |
| 全局 | `Tab` 顺序 = 视觉顺序；`Esc` 关闭最顶层浮层（dialog / popover / sheet / 面板 / hover 展开侧栏） |
| 侧栏（§27） | `Tab` 进入即展开；`↑/↓` roving；`→` 开 flyout / 分组；`←` 收起；`Enter/Space` 选中 |
| DataView（§24.10） | 行 `Enter` 打开；标签条 `←/→`；拖拽手柄 `Space` 拿起 / 方向键 / `Space` 放下 / `Esc` 取消；表头 `aria-sort` |
| 右侧栏（§23） | 字段拖拽手柄 `Space` / `↑↓` / `Enter`；宽度手柄 `←/→`（Shift 32）、双击复位（`Enter`）；`Esc` 先退出编辑 / 二级返回 / 关闭 |
| 日历（§25.3） | 日期格 `Tab` / `Enter`·`Space` 打开面板 / `←→↑↓` 移焦点（±1 日 / ±7 日）/ `Home`·`End` 行首尾 / `PageUp`·`PageDown` 换月 / `T` 今天；面板展开时焦点与选中日同步；`Esc` 层级 弹层 > 二级详情 > 面板 > 日历；面板内 `Tab` 循环在面板内（焦点陷阱）；关面板焦点归还触发元素；右键 = 点击且阻止原生菜单 |
| 记录页 | composer `Tab` / `/` 聚焦；推荐字 chip `Tab` + `Enter`；行 `Enter` 打开；块「查看全部」`Enter` |
| 设置页 | 原生控件（checkbox / select / button）保持键盘可达；开关 `Space` 切换 |

### 29.4 触控目标

- 桌面：可点元素 ≥ 28×28（小按钮 28、图标按钮 28–32）；列表行 44。
- 手机：其它可点 ≥ **40**；主 CTA / 输入 / 列表行 **44**（§28.2）；视觉小于热区时用 `::after` 外扩并在验收里按**命中区**测量。

### 29.5 语义与 ARIA 清单

| 元素 | 属性 |
| --- | --- |
| 拖拽手柄 | `<button aria-label="拖拽移动 <名称>" aria-roledescription="拖拽手柄">`；拖拽中 `aria-grabbed` 语义用 `aria-pressed` + 播报替代 |
| 拖拽播报 | `aria-live="polite"` 区域（每页唯一）：拿起「已拿起 <项>」/ 移动「<项> 将移动到第 N 位」/ 放下「<项> 已移动到第 N 位」/ 取消「已取消拖拽」 |
| 日历日期格 | `aria-pressed` + `aria-label="<日期> <周X> · N 项"` |
| 面板 | 抽屉 `role="complementary" aria-label="<对象> 详情"`；手机 Sheet `role="dialog" aria-modal="true"` + 焦点陷阱 + 关闭后焦点归还触发元素 |
| 表头 | `aria-sort`；排序按钮可点 |
| 视图标签 | `role="tablist"` / `role="tab"` + `aria-selected`；面板 `role="tabpanel"` |
| 图标 | 装饰 `aria-hidden="true"`；可点图标必有 `aria-label` |
| 状态 | 状态不单靠颜色（必须文案或图标，§1） |
| 输入 | label 关联（`<label for>` 或 `aria-label`）；错误 `aria-invalid` + `aria-describedby` |
| 焦点陷阱 | dialog / sheet / popover 打开时陷阱；关闭归还焦点 |

### 29.6 动效与 `prefers-reduced-motion`

| 动效 | 时长 | reduce 时 |
| --- | --- | --- |
| 视图切换（对象页 DataView 切视图） | 220ms expo-out（高频切换可零动效） | 关闭 |
| 日历面板让位（flex-basis/width/margin） | 180ms | 关闭 |
| 侧栏宽度 / hover 展开 | 200ms ease-out | 关闭 |
| 拖拽浮层出现 / 指示线 | 120ms ease-out / 即时 | 关闭浮层过渡，指示线即时保留 |
| Switch 切换 | 140ms ease-out | 关闭 |
| Tooltip 延迟 | 300ms | 不适用 |

`@media (prefers-reduced-motion: reduce)` 必须把上表过渡 `transition: none; animation: none`（指示线是状态不是动效，保留）。

### 29.7 可访问性禁止用法

1. `outline: none` 无替代环。2. 拖拽仅鼠标可达（无键盘路径 / 无播报）。3. Sheet 无焦点陷阱 / 关闭不还焦点。4. 仅颜色表达错误或状态。5. 触控目标 <40（手机）。6. `aria-label` 与可见文案不一致（如「关闭」写成 `<button title="x">`）。7. 用 `div` 冒充按钮（不可聚焦 / 无键盘）。

---

## 30. Token 总表（CSS + TS 同源清单）`[N]`

> 单一数值来源：`src/index.css`（`:root` / `@theme` / `[data-theme]`）⇄ TS 镜像 `src/design/designTokens.ts` / `src/design/dataView.ts` / `src/design/uiKit.ts` / `src/utils/typography.ts`，v3.0 新增 `src/design/v3Tokens.ts`（**Item 133 已落库**）。同源断言由 `src/utils/uiItem*.test.ts` 锁定（现有断言沿用），新增 `src/utils/uiV3Tokens.test.ts` 校验 §30 新 token。

### 30.1 字号 / 字重 / 字距 / 数字

| Token | CSS 变量 | 值 | TS 镜像 | 断言 |
| --- | --- | --- | --- | --- |
| 字号 6 档 | `--fs-11 / -12 / -14 / -16 / -18 / -20` | 11/12/14/16/18/20px | `DESIGN_FONT_SIZES` / `UNIFIED_SIZE_TOKENS` / `DESIGN_TYPE_SCALE` | §21.6 |
| 语义档 | `--text-meta` 12/17 · `--text-label` 12/17 · `--text-body`/`--text-ui`/`--text-reading` 14/24 · `--text-title`/`--text-brand`/`--text-strong`/`--text-section` 16/24 · `--text-display` 18/24 · `--text-hero` 20/28 | 同上 | `TYPE_SCALE` / `DESIGN_TYPE_SCALE` | 同上 |
| ~~`--text-2xs`~~ | 删除（10/14，Item 133 已从 `@theme` 移除；`--sg-text-2xs` 指向 `--fs-11`） | — | 删除 | 0 处 10px |
| 字重 | `--weight-regular / -medium / -semibold` | 400 / 500 / 600（700 仅品牌） | `DESIGN_PRIMITIVES.weight` | — |
| 字距 | `--sg-tracking-label` | `+0.02em`（仅 uppercase 微标签；其余 0） | `DESIGN_TRACKING` | — |
| 数字 | `.tabular-nums` / `.tabular` | `font-variant-numeric: tabular-nums` | `TABLE_TEXT.meta` | §4.4 |

### 30.2 间距 / 圆角 / 控件高度 / 图标

| Token | CSS 变量 | 值 | 备注 |
| --- | --- | --- | --- |
| 间距步进 | `--space-1..8` / `--sg-space-1..8` | **4 / 8 / 12 / 16 / 20 / 24 / 32** | v3.0 纠正 `--sg-space-5/6/8 = 20/24/32`（原 24/24/24） |
| 半档 | `--sg-space-1-5` | 6px | 仅登记处（日历格内边距 / 字段行 gap / 卡片内小间隙） |
| 大区块（可选） | `--space-xxl` / `--space-section` | 48 / 96 | 仅落地页 |
| 圆角 | `--radius-xs/sm/md/lg/xl/pill/full` | 4 / 6 / 8 / 12 / 16 / 999 / 9999 | `--radius-xxl 24` 仅落地页；`.sg-composer-card` = **12** |
| 控件高度 | `--control-height-sm/md/lg` | 28 / 32 / 34 | 手机视觉 32–36 / 热区 40；输入 44（手机） |
| 图标档 | — | 12 / 14 / 16 / 20（日历按钮 24 + 图标 16） | 无 13/15/18/22 |
| 推荐字 chip | `--chip-height` | **24**（热区 40） | v3.0 新增 |

### 30.3 表格（§4 终值，不变）

| Token | 变量 | 值 |
| --- | --- | --- |
| 表头高 / 左右 | `--table-header-height` / `--table-header-px` | 34 / 12 |
| 行高 | `--table-row-height` | 36 |
| 单元格 padding | `OBJECT_SPACING.tableCellX / Y` | 12 / 6 |
| 表头字阶 | `TABLE_TEXT.header` | 12 / 600 / **17** `ink-muted`（§21.1.1） |
| 单元格字阶 | `TABLE_TEXT`（primary / meta / body / badge / tag / action） | 14·500 / 14·400 tabular / 14·400 / 12·500 / 11·500 / 12·500 |
| 表头 sticky / gutter（Item 146） | `--sg-dataview-gutter` | sticky `top:0 z-2`；gutter **24**（触控 40） |
| 列宽 / 日期列最小宽（Item 146） | — | 56–480；`date`/`datetime` 默认 **≥160–168** |

### 30.4 右侧栏（`DetailPanel`）

| Token | 变量 | 桌面 | 手机 |
| --- | --- | --- | --- |
| 默认宽 | `--sg-detail-drawer-w` | 400（320–640） | —（Sheet 100%） |
| 内边距 | `--sg-detail-panel-pad` | 16 | 12 |
| 分组间距 | `--sg-detail-panel-gap` | **24**（显式，不借 `--sg-space-5`） | 12 |
| label 列宽 | `--sg-detail-prop-label-w` | **76** | **68** |
| 行最小高 | `--sg-detail-row-min-h` | **32** | **40** |
| 长文本高 | `--sg-detail-textarea-h` | 108（24×4+12） | 108 |
| **两列阈值** | `--sg-detail-two-col-min` | **520**（原 460；Item 133 已落库） | — |
| **覆盖层上限** | `--sg-drawer-overlay-max` | **1279**（<1280 覆盖层，修 P1-5；Item 133 已落库 token） | — |
| 顶栏高 | `--sg-detail-topbar-h` | **44** | 44 |
| 标题 | `.sg-detail-panel__title` | 16/24/600 | 16/24/600 |
| 分组标题 | `.sg-detail-section__title` | 12/17/600 uppercase | 同 |
| label / value | `.sg-detail-prop__label` / `__value` | 12/17/500 · 14/24 | 同（输入 16 例外） |

### 30.5 拖拽（v3.0 新增）

| Token | 值 | 用途 |
| --- | --- | --- |
| `--sg-drag-handle-size` | 14px | `GripVertical` 图标 |
| `--sg-drag-handle-hit` | 24px（触控 40） | 命中区 |
| `--sg-drop-indicator-width` | 2px | 插入线/横线 |
| `--sg-drop-indicator-color` | `var(--sg-accent-solid)` | 指示线颜色 |
| `--sg-drop-target-border` | `1px solid color-mix(in srgb, var(--sg-accent) 50%, transparent)` | 跨列目标容器 |
| `--sg-drag-source-opacity` | 0.38 | 原位占位 |
| `--sg-drag-threshold` | 6px（触控长按 220ms / 容差 8px） | 起拖阈值 |
| `--sg-drag-click-guard` | 60ms | 抑制合成 click |
| `--sg-drag-autoscroll-zone` | 40px（≤12px/帧） | 边缘自动滚动 |

### 30.6 视图（`DataView`）

| Token | 值 |
| --- | --- |
| 工具行高 / 工具控件高 | **40** / 28（搜索 32） |
| 视图标签高 | 36（热区 40）；最小宽 **64** / 最大宽 160；溢出横向滚动 + 左右渐隐 +「更多」菜单（Item 143） |
| 表格 | 表头 34 / 行 36（compact 32 / 32）；单元格 12×6 |
| 分组行 | 32；标题 12/600/17；计数 12/400/17 tabular；`surface-3`；折叠 button + `aria-expanded`；`collapsedGroups` 持久化（Item 146） |
| 看板列 | 宽 280–320；gap 12；列头 32；卡片 padding 12；批次 60 |
| 画廊 | 2/3/4 列（按视口）；封面 16:9 圆角 8；padding 12 |
| 列表行 | 40 / 56（compact 32 / 48） |
| 时间线 | 条目 44；日期列 96–168；刻度日/周/月 |
| 字段配置 / 排序 / 筛选弹层 | 宽 300；高 ≤ 80vh 内滚（字段配置 `max-h 80vh` + 列表 `min-h-0 flex-1` 内滚，Item 143）；项高 32 |
| 列宽范围 | 56–480（双击自适应） |

### 30.7 侧栏 / 日历 / 移动端（v3.0 新增或复核）

| Token | 值 |
| --- | --- |
| `--sg-sidebar-rail-w` | **64** |
| `--sg-sidebar-w` | **216**（180–340 拖宽；双击复原 216） |
| 侧栏项高 / 子项高 / 分区行高 / 头部高 | **44** / 32 / 28 / 56 |
| `--sg-sidebar-flyout-w` | 180 |
| `--sg-sidebar-cover-bg` | `var(--sg-surface-1)`（**100% 不透明**，禁用材质 blur） |
| 日历舞台 | `max-w 1120`；行高基准 124（行 120 + gap 4）；卡/面板 `rows*124 + 64`；格内边距 6（窄/矮 4） |
| 日历选中圆 | 28（手机 20）；数字 18/600（手机 12/600） |
| 面板槽位间距 | 12；过渡 180ms |
| `--sg-mobile-tabbar-h` | 2.5625rem + safe-area |
| `--sg-mobile-fab-size` | **56**（right 16，bottom = tabbar + 16；浮层打开隐藏） |
| 设置开关 | 轨道 44×26；滑块 22；行高 44 |
| 设置按钮 | 桌面小 **28** / 实心主操作 **34**（设置页所有按钮 ∈ {28, 32, 34}，高级面板一并用桌面断点归一，Item 143）；手机 min-h **40** |
| 设置页桌面节奏 | 区块间距 **20**（`--sg-space-5`）· 分组/卡片 gap **12**（`--sg-settings-group-gap` / `--sg-settings-card-gap`）· 卡片内边距 12；手机断点既有紧凑值（6）留阶段 7 |
| 设置页桌面输入 | 所有文本类输入 / 下拉 / 文本域 **14/24 · min-h 34** + 聚焦 2px accent 50% 环（`.sg-settings-input` 与高级面板输入统一，Item 143） |

### 30.8 颜色 / 表面 / hairline / 焦点环（§8 / §9 不变，仅登记）

| Token | 值 |
| --- | --- |
| canvas / surface-1..4 / hairline 三级 | §8.1 / §9.1 / §9.2 |
| accent / accent-solid / hover / pressed / on-primary | §8.1（`#5e6ad2` / on-primary `#ffffff`） |
| `--sg-focus-ring` / `--sg-focus-ring-width` / `--sg-focus-ring-offset` | accent 50% / 2px / 1px |
| `--sg-shadow-popover` / `--sg-shadow-sheet` / `--sg-shadow-card` | 既有值（浮层场景唯一允许投影） |

**同源校验（Item 133 已落库）**：`src/utils/uiV3Tokens.test.ts` 断言：① CSS `--fs-*` 仅 6 个；② 无 10/13/15/17/22/28px 字面量（token 文件外）；③ `DETAIL_PANEL_WIDTH.twoColumnMinWidth === 520` 与 `--sg-detail-two-col-min` 一致；④ 新增 token 在 `index.css` + `v3Tokens.ts` 双侧存在；⑤ `--sg-space-5/6/8 = 20/24/32`。

---

## 31. R31 审计整改验收矩阵（P0 × 4 · P1 × 6 · P2 × 7，逐条收编）`[N]`

> 来源：`docs/design/ui-audit-r31.md`（基线 `3c212e8`）。每条给：**规范落点**（哪章定义）→ **修复要求** → **验收断言**（可脚本化）。全部条目须在后续实现阶段完成后逐条跑通（`pnpm check` 全绿 + CDP 实测 + 截图存档）。

### 31.1 P0（4 条）

| 编号 | 问题（R31 摘要） | 规范落点 | 修复要求 | 验收断言 |
| --- | --- | --- | --- | --- |
| **P0-1** | 六视图数据呈现未收口：原始枚举 / 原始 ISO / 子任务 `[object Object]` / 逗号标签 / 派生「已逾期」当列 / 时间线标题 12px | §24.5（`fieldDisplay`）、§24.3–24.4（schema 字段白名单）、§24.8、§21.3 视图行 | 各对象向 `DataView` 提供 `ObjectViewSchema`（含 `FieldDef.options` 中文映射）；所有六视图数据走 `fieldDisplay`；时间线条目标题 14/500；派生字段移出数据列与字段配置（进 `filterOnlyFields`） | 9 对象页各建网格/列表/画廊/看板/时间线：页面文本零出现 `[object Object]`、`open|done|in_progress|high|medium|low` 原始枚举、`T\d{2}:\d{2}:\d{2}` 原始 ISO；日期显示 `12-28 10:30` / `今天 18:00`；标签以 `.sg-tag` 胶囊（11/500）渲染；子任务显示 `2/5`；字段配置面板无「已逾期」；时间线条目 computed `14px/500`；`fieldDisplay.test.ts` 通过 |
| **P0-2** | 右侧栏 §10.8 未落地：默认 400 < 460 → 全部字段 stack（label 351、行 54–56）；待办内混排；任务/灵感/媒体 `propCount = 0` | §23.4–23.5（字段行 76/32、单列 label 左置 · 两列 520）、§23.1（覆盖矩阵 10 项）、§23.6（字段拖拽） | 删除「窄 → stack」分支（`sg-detail-prop--stack` 行废除）；`twoColumnMinWidth` 460 → **520**；默认 400 恒单列 label 左置；task / idea / media 三抽屉改 `DetailPanelBody/Section/FieldList`；全部字段行走 `DetailPanelProp`（含拖拽手柄） | 1440×900 默认 400 抽屉（账单/日程/联系人/自定义/待办/任务/灵感/媒体/笔记 + 日历右栏二级详情）：`label.boxW === 76`、`row.minHeight === '32px'`、label 12/17/500、value 14/24、无 351px label / 无 54–56 行；同一抽屉无混排；task/idea/media `propCount > 0`；拖到 ≥520 出现两列（均 label 左置）；<520 回落单列；拖拽字段顺序持久化并跨刷新保留；`uiItem123.test.ts` / `uiItem128.test.ts` / `fieldOrder.test.ts` 更新通过 |
| **P0-3** | 手机设置页破损：每日结算竖排 16×96、开关溢出卡片、动效/提示音错序、分组标题降 12px | §28.3（设置行 anatomy、开关顺序、label 规则）、§28.2（按钮 ≥40）、§22.11（Switch） | 删移动端 `row-reverse + width:100%` 开关 label 规则；DailySweep 标题 `min-w-0 shrink-0` + 开关 `shrink-0`；Feedback 行固定「文案 → 状态 → 开关」；分组标题 16/600；按钮 min-h 40；Sheet 顶栏关闭/图标 ≥40 | 390×844 设置页：分组 h3 computed 16px；「每日结算」单行（宽 ≥64、高 24）；开关 `right ≤ cardRight − padding`；读序「动效 开 [开关]」「提示音 关 [开关]」；`scrollWidth === clientWidth`；卡片/视口越界元素 0；全部可点元素命中区 ≥40；桌面设置页不回归（26px 复选框、按钮 28/32/34） |
| **P0-4** | 记录页有事实仍整列垂直居中、composer 悬空（bottom 661 / 900） | §26.2（信息架构 + 布局铁律 + 验收断言）、§26.1（对象内输入框移除） | `data-home-digest="facts"` → 内容列 `justify-start`；`empty` → 居中；内容区 `overflow-y-auto`，composer `shrink-0` 落底 | 1440×900 / 1440×700 / 1024×640 / 390×844 有事实：`digest.top ≤ 24`、`composer.bottom ≥ viewportH − 32`、`main.scrollHeight === clientHeight`；空态 digest 垂直居中；浅/深色 + 桌面/手机通过；块数 ≤4，行高 40，块标题 12/600 |

### 31.2 P1（6 条）

| 编号 | 问题（R31 摘要） | 规范落点 | 修复要求 | 验收断言 |
| --- | --- | --- | --- | --- |
| **P1-1** | 深色 AppFlowy 激活/创建按钮 `dark:text-slate-950`（4.29:1） | §8.1 / §20 第 6 条 / §22.2 / §29.1 | 三处（`AppFlowyViewControls.tsx:271 / 479 / 675`）删 `dark:text-slate-950`，统一 `text-white`；回归扫描扩到 `src/**` | 深色下三控件 computed color `rgb(255,255,255)`，对比度 ≥ 4.5；`grep dark:text-slate-950 src`（测试文件除外）为 0；`uiItem123.test.ts` 全仓断言通过 |
| **P1-2** | 输入控件字阶与焦点环未统一：QuickAdd 无 focus-within 环；`.sg-settings-input` 12px/27 高仅边框变色；共享 `SearchInput` 12px | §22.3（输入统一 14 / 34 / 2px 环 / 手机 16）、§26.1（QuickAdd 下线） | `QuickAddShell/ObjectQuickAdd/TodoQuickAdd` 整体移除（该子项随之关闭）；`.sg-settings-input` 桌面 14 + 聚焦 2px 环 + 手机 16（覆盖 class 字号）；`SearchInput` 输入 `text-label` → `text-body`（14） | 桌面设置输入 computed 14px + 聚焦出现 2px 环；手机 16/24；共享 SearchInput 桌面 14px 高 32/34；QuickAdd 组件与锚点 0 处残留；`grep 'focus:outline-none' 无环兜底 = 0` |
| **P1-3** | 手机字阶降档（设置分组 12）+ 触控下限（设置按钮 38、Sheet 顶栏 36） | §28.1–28.2、§28.3、§21.6（手机不覆盖字号） | 删 `@media (max-width:767px) [data-settings-root] section h3 { font-size: … }`；设置按钮 `min-height: 40`；Sheet 顶栏关闭/三图标命中 ≥40（`::after` 或 padding） | 390×844：设置分组 h3 computed 16px；全部可点元素命中区 ≥40（rect 或 ::after 命中）；`pnpm check` 全绿；截图对比 |
| **P1-4** | 周视图首屏停 00:00、14–16 点事件被底边截断、窄列标题硬截 | §25.6（周视图可用性基线）；**Item 141 已关闭**（`verify-item141-cdp.mjs`） | `WeekGrid` 首屏滚动到 `max(08:00, 当前时刻 −1h)`（今天在周内）或 08:00；事件块 title + 2 行（标题 + 时间·地点）+ 最小可读宽；全天 chip 金额缩写 `¥1,280`；切换月/周保留 `scrollTop` | 1440×900 周视图首屏出现 08:00（或当前时刻）附近；14–16 点事件完整可见；无 `scrollWidth > clientWidth` 裸截断（均有 title）；1440×700 / 1024×640 + 400 面板无重叠无截断 |
| **P1-5** | 1024×640 + 400 抽屉：表头截成单字、composer chips 被裁 | §23.2（<1280 覆盖层）、§22.7（表头最小宽 / 禁单字）、§24.8（列降级） | 视口 `≤1279` 抽屉改浮层覆盖（不压缩主区）；表头最小宽 + 单字截断禁止；可用宽不足时表格降级 4 列或内部横向滚动；手机上 composer chips 见 §22.5 | 1024×640 打开待办抽屉：主区保持满宽（960 可用）；表头无「单字 + 省略号」；主信息列 ≥8 字可读；无横向溢出；推荐字 chips 不被裁（或渐隐可滑）；截图存档 |
| **P1-6** | 手机 FAB 在 Sheet 下方露蓝弧压 Tab Bar；常驻 FAB 覆盖「检索/日历」Tab 热区 28px | §28.4（FAB 右下 16 / 浮层打开隐藏 / 与 Tab 零重叠） | FAB 改右下角（right 16，bottom = tabbar + 16）；`html[data-overlay-open='true']` 时 `display:none`；Sheet 容器 open 时写标记 | 390×844 打开待办 Sheet：FAB `display:none`、底部无蓝弧；关闭 Sheet 恢复；FAB 与任一 Tab 矩形不相交（或各 Tab 命中 ≥44 宽）；元素矩形断言输出 0 交集 |

### 31.3 P2（7 条）

| 编号 | 问题（R31 摘要） | 规范落点 | 修复要求 | 验收断言 |
| --- | --- | --- | --- | --- |
| **P2-1** | 侧栏 hover 展开半透明叠字（82% + blur 20） | §27.2（覆盖层 100% 不透明 `surface-1` + hairline + popover 投影） | `--sg-material` 用于 hover 覆盖层处改不透明 `surface-1`（或 ≥96% + 保留 blur 兜底）；移动 Tab Bar 材质不变 | 1440/1280 浅/深 hover 展开截图无透叠；覆盖背景 alpha = 1；垂直位不变断言通过（§27.2） |
| **P2-2** | 设置页桌面小按钮 25–27 < 28 | §7 v3.0 纠正、§28.2、§28.3 | `.sg-settings-btn { min-height: var(--control-height-sm) }` = 28（桌面）；手机 40 | 桌面设置页所有按钮高 ∈ {28, 32, 34}；手机 ≥40 |
| **P2-3** | 规范/实现/注释漂移（Do's 表头 36 行高 40；§18 Markdown 15/13；status-badge 11/600；figcaption 11；`--sg-space-5/6/8` 24；composer radius 15；陈旧注释「38/13/46」「13px 正文基准」；六视图无规范章节） | §4 / §6 / §7 v3.0 纠正 / §10.4 / §13 / §17 / §18（已在本 v3.0 文档就地修正）；§21–§28（六视图 = §24） | 文档已改（本 commit）；实现侧：`--sg-space-5/6/8 = 20/24/32`、`.sg-composer-card` radius 12、`.markdown-body figcaption` 12px、清理 `index.css:325–330` / `designTokens.ts:81` / `SchemaFieldEditor.tsx:304` 陈旧注释；六视图规范章节与实现逐项对应（§24） | `grep` design.md 无冲突数值（表头/行高/Markdown/status-badge 单一值）；CSS figcaption 12、space-5/6/8 = 20/24/32、composer radius 12；注释无 13 基准 / 38·13·46；§31 复核脚本通过 |
| **P2-4** | 视图细节：时间线名 12px / 日期列过窄无滚动提示；新增视图 popover 压侧栏；视图标签被裁；视图设置面板 520 截断 | §24.6（工具栏几何 / 标签溢出 / 面板 80vh）、§24.8（时间线）、§22.7 / §22.12（标签溢出）、§24.5（标题 14/500） | 时间线条目 14/500；日期列 96–168 自适应 + 横向滚动指示（渐隐/滚动条）；popover 左缘 clamp ≥ 侧栏右缘 + 8；标签条溢出 → 横向滚动 + 「更多」菜单；字段配置面板 `max-height: 80vh` 内滚 | 1024×640 视图标签完整可点（或可横滚）不裁；popover `left ≥ sidebarRight`；时间线名 computed 14/500；字段配置面板高度 ≤ 80vh 且可滚；无内容溢出 |
| **P2-5** | 对象总览信息密度低（单卡 108 高、首屏 ~6 张） | §26.3（单卡 ≤88 / 目标 76、3 行紧凑、≥8 条首屏） | 对象总览卡按 §26.3 anatomy 改（meta 12/17 + title 14/500/24 + 摘要 14/400/24 1 行、padding `px-3 py-2` 12/8）；≥1280 三列，1024–1279 两列 | 1440×900 首屏 ≥8 张卡；单卡高 ≤88；无横向溢出；浅/深色一致 |
| **P2-6** | 深色主 CTA hover `#828fff` + 白字 2.87（已登记 known gap，待 Owner 拍板） | §8.1 AA 规则 5、§29.1、§15 | **已拍板 ②（Item 133 落库）**：深色 `--sg-accent-hover` 改 `#4c57c4`（白字 6.06 ≥4.5），浅色保持 `#4c57c4`；§8.1 / §15 / §17 / §29.1 同步 | 脚本对比度 ≥4.5（白字 6.06）且 `uiItem123` / `uiItem117` 断言同步 ✅ |
| **P2-7** | 手机推荐 chips 被裁无提示；Sheet 空描述占 108 全高 | §22.5（chips 横滑 + 右缘渐隐 / 40 热区）、§23.7（空描述淡 placeholder） | chips 行加右缘 24px 渐隐遮罩并允许横滑（保持一屏）；详情长文本空值显示淡 placeholder（高度 token 不变） | 390×844 仍一屏不滚动；chips 截断处可感知横滑/渐隐；空描述显示 placeholder 且高度 108；浅/深色一致 |

### 31.4 验收执行方式（后续 worker）

- 单测：`pnpm check` 全绿（含新建 `fieldDisplay.test.ts` / `fieldOrder.test.ts` / `uiV3Tokens.test.ts` / 更新 `uiItem123`·`uiItem128`·`appFlowyViewModel.test.ts`）。
- CDP 实测脚本（沿用 `scripts/verify-item*.mjs` 模式）：`verify-item132-fontscale.mjs`（§21.6 六档全站扫描）、`verify-item132-detail-panel.mjs`（§23 字段行 76/32 + 520 两列 + 拖拽持久化）、`verify-item132-dataview.mjs`（§24 六视图无 raw 值 + 四类拖拽 + 指示线）、`verify-item132-calendar.mjs`（§25 复用 item128 几何 + 右键/键盘）、`verify-item132-home.mjs`（§26.2 P0-4）、`verify-item132-sidebar.mjs`（§27 垂直位不变）、`verify-item132-mobile.mjs`（§28 P0-3/P1-3/P1-6）。
- 每个阶段产出验收报告 `docs/design/ui-item<NNN>-acceptance.md` + 截图目录 `docs/design/ui-item<NNN>-shots/`。
- **整改状态（Item 140）**：P0-2（右侧栏统一，含 9 类抽屉 / label 76 / 行 32 / 两列 520 / 字段拖拽持久化）与 P1-5（<1280 覆盖层，1024×640 表头可读）已关闭；证据见 `docs/design/ui-item140-acceptance.md` 与 `scripts/verify-item140-cdp.mjs`。
- **整改状态（Item 142 · 阶段 6A）**：**P0-4**（记录页重构 4 块 + 布局铁律，四视口实测）、**P2-1**（侧栏 hover 覆盖层不透明 surface-1 + 垂直位不变 + SidebarFlyout）、**P2-5**（对象总览单卡 ≤88 / 首屏 ≥8 / 3-2-1 列）与 **P2-7 桌面部分**（记录页推荐 chips 换行不裁）已关闭；证据见 `docs/design/ui-item142-acceptance.md`、`docs/design/ui-item142-shots/` 与 `scripts/verify-item142-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR`）。移动端专属项（设置页 P0-3 / P1-3 / P1-6 / P2-7 手机）留给阶段 7。
- **整改状态（Item 143 · 阶段 6B）**：P1-1（`dark:text-slate-950` 全站清零 + `uiItem123` 全仓扫描）、P2-2（桌面设置所有按钮 ∈ {28,34} + 输入 14/34 + 聚焦环 + 留白收口）、P2-4（视图标签渐隐横滚 + min-width 64 + 新增/字段面板左边界 clamp `minLeft` + 80vh 内滚）、P2-3（`.sg-kbd` / 旧涟漪光扫死样式删除 + 陈旧注释校准）已关闭；证据见 `docs/design/ui-item143-acceptance.md`、`docs/design/ui-item143-shots/` 与 `scripts/verify-item143-cdp.mjs`。
- **契约冻结（Item 146 · DataView 阶段 0）**：依据 `docs/design/dataview-quality-audit-v2.md`（item 144）修订 §4 / §21 / §22 / §24 / §31.5 与 `src/components/dataview/types.ts`（仅类型扩展）；**不关闭审计项、不改运行时与断言**；修复拆分与写域见 `docs/design/architecture-v3.md` §5「item 144 修复阶段 0–4」。验收脚本（`verify-item144-{viewset,fields,group,align,typography}-cdp.mjs`）由独立验收方在阶段 4 先冻结再跑。
- **整改状态（Item 164 · 阶段 8 收尾）**：行选择列缺省关闭 + 开关持久化（§24.6.1 #1）、手机 chips 视觉 24（§22.5）、笔记阅读页 `.doc-title` 18/600/24（§21.3.1/§21.4）、旧组件死文件清理（22 个）、§27.2 flyout 取值 / §23.6 hero 豁免 / §25.6 <1280 周视图覆盖层 / `ContactAvatar` xs 11/500 与 AGENTS/CHANGELOG/注释收口；证据见 `docs/design/ui-item164-acceptance.md`、`ui-item164-shots/` 与 `scripts/verify-item164-cdp.mjs`；`run-all.mjs --strict` 断言总数更新为 >493 且 fail=0。
- **整改状态（Item 162 · 阶段 7 移动端收口）**：**P0-3**（设置页破损：每日结算单行 64×24 / 开关落卡片内 / 「动效 开 [开关]」「提示音 关 [开关]」读序 / 分组 16/600）、**P1-3 手机部分**（设置按钮 40·主操作 44、设置输入 44/16、视图标签 40 热区、Sheet 关闭/三操作命中 40、Tab Bar 文案 12/400 + 选中 ink）、**P1-6**（FAB 右下 right 16 / bottom = tabbar + 16 与 Tab 零交集；`html[data-overlay-open]` 隐藏与恢复；滚动区底部 padding 72）、**P2-7 手机部分**（推荐 chips 单行横滑 + 右缘 24px 渐隐且滑到末尾自动关闭；详情长文本空值淡 placeholder「—」高 108；详情 Sheet ≤92dvh）已关闭；证据见 `docs/design/ui-item162-acceptance.md`、`docs/design/ui-item162-shots/`、`scripts/verify-item162-cdp.mjs`（3 视口 × 浅/深色 316 项断言全绿）与 `src/utils/uiItem162.test.ts`；桌面 `verify-v3-typography-cdp.mjs` 保持 53/53 全绿。

### 31.5 测试与验收纪律（Item 146 契约冻结 · 硬门槛）`[N]`

| # | 纪律 | 具体要求 |
| --- | --- | --- |
| 1 | **不变量断言不得由实现 worker 自行「校准」放宽** | 禁止把断言改成当前实现的形状来使其变绿（例：把「默认视图集 = `['table']`」改成「6 内置齐全」；把「只读对象可分组」改成 `groupableFieldsOf === []`；把 `th`/`td` 同起点改松）。断言更新只能随**规范先行修订**（已落入 `design.md` 并有审计/验收方确认）并引用规范条目；否则视为违规。 |
| 2 | **验收脚本由独立验收方先冻结** | `verify-item144-*.mjs`（viewset / fields / group / align / typography）及其断言集由**与实现者不同的验收方**在阶段 4 前写好并冻结；实现方不得删弱旧断言（只能新增更强断言）；修正脚本 bug 需附旧版对比说明。 |
| 3 | **硬门槛（任一不过 = 阶段不通过、不得合并）** | ① **默认视图集**：每对象 `defaultViewsFor(schema)` = §24.3.1 矩阵；标签数 = 视图数；删除守卫（至少留 1）；迁移不丢用户配置。② **字段完整性**：`specFields ⊆ schema.fields ∪ filterOnlyFields ∪ 白名单`；owner 点名字段可见性/展示出口；搜索命中回归；旧键别名迁移。③ **分组渲染**：table/list/gallery/board 选 `groupBy` 真实出分组头 + 折叠 + `aria-expanded` + reload 保留；feed/timeline 禁用 + 可见说明；只读对象可分组；移动卡片同分组。④ **逐单元格对齐**：全对象默认列 `th`/`td` 同 `data-column-align`、同 `contentLeft`（≤1px）；`center` 列居中；占位符同档；日期列不截断；sticky；hairline；表宽铺满/滚动提示。⑤ **字体基线**：全页 computed 行高 ∈ §21.1.1 默认+例外；同角色 = §21.3.1；占位符同 fontSize/fontWeight/lineHeight/align；输入框桌面 14/24、手机 16/24；katex 无 `1.06em`；断点无行高覆盖。 |
| 4 | **数据形态纪律** | 单测必须用**真实旧键**（`due`/`permission`/`summary`/`trigger`/`cycle`/`site`/`captured`/`kind`/`reviewed`/中文列键）与旧 6 内置 `data_views_v2` 构造迁移样例；禁止只造新键理想数据；CDP 探针必须限定到**可见** `[data-dataview]` 根（避免 keep-alive 隐藏页串场）；断言不得用全文正则误命中他处（例：`data-drag-row` 必须命中 `tr`）。 |
| 5 | **阶段完成口径** | `pnpm check` 全绿 **且** 对应冻结验收脚本全绿 + 截图/metrics 归档，才算阶段完成；`pnpm check` 通过而硬门槛未过不得宣称完成。 |

**违规处置**：发现实现方放宽不变量断言 → 回退该断言修改 + 重跑冻结验收脚本；发现实现与规范冲突 → 先改规范（登记 §24.15/§32）再改实现，不得「先实现再改规范」。

---

## 32. 与 v2.1 的差异表（Item 132，规范先行 commit）`[N]`

| # | v2.1 | v3.0 | 规则 | 代码落点（后续 worker） |
| --- | --- | --- | --- | --- |
| 1 | 字号「6 档 12/14/16/18/20 + 例外 11 + 装饰 10（9）」 | **严格 6 档 11/12/14/16/18/20**：删除 10px（`--text-2xs`）与 9px（`.sg-tag__mark`），头像首字 / Tab 徽标 / tag mark 并入 11；新增**全场景字阶登记表**（§21.3）与复核断言（§21.6） | `[N]` | `src/index.css`（`--text-2xs` 删 / 头像首字与徽标 11）、`typography.ts`、`designTokens.ts`、`uiItem123/uiItem119` 同步 |
| 2 | 无组件 anatomy / 禁止用法目录（仅 token 表） | 新增 §22：Button / TextInput / Tag / SuggestionChip / FieldLabel / TableHeader / DateNumber / StatusBadge 族 / Icon / Switch / Segmented·Tabs / Card·Menu·Dialog·Sheet·Toast·Tooltip / **DragHandle·DropIndicator**，每件給 anatomy + 状态 + 尺寸 + token + 禁止 | `[N]` | `uiKit.ts` / `index.css` / `Tag.tsx` / `MetaChip.tsx` / compositor chips |
| 3 | 推荐字 chip 无规范（尺寸/字阶/溢出未定） | §22.5：**12/500 · 高 24（`--chip-height`）· pill · 热区 40 · 桌面最多 3 条 / 手机横滑 + 右缘渐隐** | `[N]` | `ScopeComposer` suggestion chips + `index.css` |
| 4 | 日期/数字格式散落各 View（直出 ISO / 枚举） | §22.8 + §24.5 `fieldDisplay`：日期 `MM-DD` / `今天 18:00`；金额 `¥1,280`；计数 `2/5`；枚举中文 + 语义色；空值 `—` | `[N]` | 新建 `src/utils/fieldDisplay.ts` + `fieldDisplay.test.ts`；各 View 改调用 |
| 5 | 右侧栏两列阈值 460 → 默认 400 永远回落单列并转 **label 上置 stack**（P0-2） | **两列阈值 520**（`--sg-detail-two-col-min`），**两列仍 label 左置 76**；默认 400 = 单列 label 左置 76；`sg-detail-prop--stack` 行废除；`data-detail-panel-narrow` 不再切 stack（§23.4–23.5） | `[N]` | `detailPanelWidth.ts`（`twoColumnMinWidth: 520`）、`index.css` `.sg-detail-prop-*`、`ObjectWorkspace.tsx` `renderDrawerFieldRows` |
| 6 | 右侧栏覆盖「8 类对象 + 日历」；task / idea / media 自写布局 | 覆盖 **9 类对象 + 日历右栏**（新增笔记）；task / idea / media 必须接入 `DetailPanelBody/Section/FieldList`（§23.1 矩阵）；新增 `DetailPanelFieldList` | `[N]` | `TaskDetailView.tsx` / `IdeaDetailView.tsx` / `MediaDetail.tsx` / `DetailPanel.tsx` |
| 7 | 右侧栏字段顺序固定，不可拖 | §23.6 **字段拖拽排序**（`DragHandle` + 实时 `DropIndicator` + 键盘 + `shiguang_field_order_v1`）；与 DataView 字段顺序共用语义（视图级 > spec 级 > 默认） | `[N]` | 新建 `src/utils/fieldOrder.ts` + `fieldOrder.test.ts`；`DetailPanel` 手势 |
| 8 | 无六视图规范（item 126 代码做了规范没写） | 新增 §24 `DataView` 体系：6 视图（table=grid / board / gallery / list / feed / timeline）+ 对象 schema 适配 + 工具栏 + `fieldDisplay` + 四类拖拽 + 密度 + 空态 + a11y | `[N]` | `src/features/views/*` → `src/components/dataview/*`（见 `architecture-v3.md`） |
| 9 | 「网格」与「表格」并存（两套渲染） | **`grid` = `table` 同一视图（兼容别名）**，统一 `DataViewTable` | `[N]` | `AppFlowyViewContent.tsx`、`appFlowyViewModel.ts（type 合并）` |
| 10 | 视图只能看板拖拽（列/行/字段不可拖） | §24.7 四类拖拽：**列重排 · 列宽 · 数据拖拽（含表格行手动排序）· 字段布局**，实时落位指示 + 统一手柄图标 | `[N]` | `DataViewTable` / `DataViewBoard` / `DataViewFieldConfig` / `DragHandle` / `DropIndicator` |
| 11 | 视图偏好键 `appflowy_views_v1` + 各对象 `shiguang_columns_*` / `shiguang_board_*` / `shiguang_sort_*` / `shiguang_filters_*` | `appflowy_views_v1` → **`data_views_v2`**（读兼容 v1，写只写 v2）；旧键保留为内置视图来源并首次迁移（§24.4 / `architecture-v3.md` §4） | `[N]` | `useAppFlowyViews.ts` → `useDataViewPrefs.ts`、`objectTableModel.ts` |
| 12 | 日历：§10.9–§10.11 分散三节（图例移除在 §10.10、右栏在 §10.11） | 新增 §25 定稿章：图例移除**确认不回归**；右栏与对象侧栏**完全同一组件/宽度偏好**；交互状态机（含**右键 / 键盘 / 周→日 / 分段切换**）；7 列可见零遮挡；周视图首屏 08:00 / 当前时刻（P1-4） | `[N]` | `GlobalCalendarView.tsx` / `CalendarDayPanel.tsx` / `WeekGrid.tsx` / `calendarAdapter.ts` |
| 13 | 对象内 QuickAdd 输入行（9 对象页 + TodoQuickAdd） | §26.1 **移除**（`QuickAddShell` / `ObjectQuickAdd` / `TodoQuickAdd` 下线）；**唯一创建入口 = 底部 AI composer**；顶栏 `ObjectFormModal` 保留为非内联入口；P1-2 QuickAdd 子项随之关闭 | `[N]` | 9 个 `*View.tsx` 删 `<ObjectQuickAdd>` / `<TodoQuickAdd>`；删 3 个组件文件 |
| 14 | 记录页未定义信息架构（有事实仍居中 → P0-4） | §26.2 重构：4 块（今日状态 / 待处理 / AI 结果 / 最近活动）+ composer；块标题 12/600、行 40/56、标题 14/500、meta 12/400；空态居中；**有事实从顶排 + composer 落底**；≤4 块 | `[N]` | `App.tsx` capture 分支、`src/features/home/HomeDigestPanel.tsx` |
| 15 | 对象总览卡 108 高 / 首屏 ~6 张（P2-5） | §26.3：单卡 **≤88（目标 76）**，meta/title 14/500/摘要 14 1 行；≥1280 三列；首屏 ≥8 张 | `[N]` | 对象总览组件 + `index.css` |
| 16 | 左侧栏 hover 展开半透明叠字 + 展开后项垂直位移（Owner 反馈 + P2-1） | §27：rail **64 恒定** / 展开 216（180–340）；**垂直位不变铁律**（项 44 / gap 4 / 分区占位 28 / 头部 56）；折叠态子项走 **flyout**（不占 rail 高度）；覆盖层 **100% 不透明 `surface-1`**；scroll 保持；active 2px accent 竖条 | `[N]` | `ProgressiveSidebar.tsx` + 新建 `SidebarFlyout.tsx` + `index.css`（`.sg-material` 仅移动 Tab Bar / 不复用于覆盖层） |
| 17 | 移动端：设置页破损 / 分组 12 / 按钮 38 / Sheet 顶栏 36 / FAB 叠压 | §28：同字阶（分组 16/600）；开关行「标题 → 状态 → 开关」46/44 高；按钮 40；Sheet 顶栏 44 + 命中 40；FAB **右下 right 16 / bottom = tabbar+16** + 浮层打开隐藏；推荐字 chip 热区 40 | `[N]` | `index.css`（2861–2890 / 4395–4430 / 3561–3574 段）、`DailySweepPanel.tsx`、`FeedbackPanel.tsx`、`DetailScaffold.tsx`、`MobileSheet.tsx` |
| 18 | 1024×640 + 400 抽屉表头截成单字（P1-5） | §23.2 **<1280 覆盖层**（`--sg-drawer-overlay-max: 1279`，不压缩主区）+ §22.7 表头最小宽 / 禁单字 + 列降级规则 | `[N]` | `index.css` `data-detail-drawer-open` 让位规则、`ObjectTable.tsx` / `DataViewTable` 列策略 |
| 19 | 无统一可访问性章（焦点环散在 §9.3） | 新增 §29：AA 表 / 焦点环唯一形态 / 键盘逐场景 / 触控 / ARIA 清单（含拖拽 `aria-live`）/ `prefers-reduced-motion` / 禁止 | `[N]` | 全局 + 各组件 |
| 20 | 无 token 同源总表（CSS 与 TS 分散） | 新增 §30：字号/间距/控件/表格/右侧栏/拖拽/视图/侧栏/日历/移动端 token 全表 + 待建 `v3Tokens.ts` + `uiV3Tokens.test.ts` | `[N]` | `src/design/v3Tokens.ts`（待建）、`index.css` |
| 21 | 无 R31 审计整改验收 | 新增 §31：19 条（P0×4 / P1×6 / P2×7）逐条 规范落点 + 修复要求 + 可脚本断言 + 验收执行方式 | `[N]` | 各阶段验收报告 + CDP 脚本 |
| 22 | §13 Do's / §18 验收清单旧值（表头 36/行高 40/上下 8；Markdown 18→16→15→14→13；status-badge 11/600） | 就地纠正为 34/36/6、18→16→16→14→14、**12/600**（R31 P2-3） | `[S]` | 文档（本 commit） |
| 23 | §17 CSS figcaption 用 `--fs-11` | 改 `--fs-12`（与 §6 12/400 一致） | `[S]` | `index.css`（Item 133 已落库：`font-size: var(--fs-12)`） |
| 24 | `--sg-space-5/6/8` 文档 20/24/32 vs 实现 24/24/24；composer 圆角 15；设置小按钮无 min-height | §7 v3.0 纠正：`--sg-space-5/6/8 = 20/24/32`；抽屉分组间距用显式 `--sg-detail-panel-gap: 24px`；`.sg-composer-card` = 12；`.sg-settings-btn` 桌面 min-h 28；新增 `--sg-space-1-5: 6px` 半档（仅登记处） | `[N]` | `index.css`（Item 133 已落库）、`designTokens.ts` |
| 25 | 六视图 / 右侧栏字段拖拽 / 记录页 / 侧栏交互无规范 | 已收进 §21–§28（本章 1–21 条） | `[N]` | 见 `docs/design/architecture-v3.md` |
| 26 | 规范版本号 v2.1 | **v3.0**；§1–§20 保留 v2.1 编号与内容（数值除本表条目外不变）；**Item 164 已升级**：AGENTS.md 必读表指向 design.md v3.0（§21–§32 / DataView·Schema 规范 / run-all 验收命令），`uiItem123` / `uiItem117` 断言同步升级 | `[N]` | `AGENTS.md`、`CHANGELOG.md`（Item 164） |


> **Item 162 阶段 7 移动端落库进度**（§28 收口）：§32 第 17 条（移动端设置页 / FAB / Sheet / chips）已落代码——`index.css` 仅移动断点内的开关 label 规则、按钮 40/44、输入 44、FAB 右下、详情 Sheet 92dvh、chips 渐隐 mask；`MobileSheet` 写 `data-overlay-open`；`MobileTabBar` 12/400 + ink 选中；`DailySweepPanel` / `FeedbackPanel` 开关行 anatomy；`SchemaFieldEditor` 长文本空值 placeholder；`App.tsx` 非 capture 底部 padding 72。§28.2 增补日历格内图标例外与详情 inline 控件例外；§28.8 登记落点与验收。

> **Item 143 阶段 6B 落库进度**（设置页桌面收口 + 样式/token 收口 + P1-1/P2-2/P2-3/P2-4）：`SettingsView` / `src/features/settings/*` 桌面节奏（区块 20 / group 12 / card 12）、所有设置按钮 {28,34}（实心主操作 34/14/500）、所有设置文本输入 14/34 + 2px 环（桌面断点归一，不动手机既有规则）；`AppFlowyViewControls` 2 处 `dark:text-slate-950` 清零并扩全仓扫描（`uiItem123`）；`DataViewTabs` 溢出左右渐隐 + 激活标签滚入 + 标签 min-width 64 + 面板 80vh 内滚；`DataViewToolbar` / `DataViewTabs` 面板左缘 `clampPopoverLeft`（`minLeft` + 单元测试）；`DataViewFieldConfig` `max-h 80vh` + 列表内滚；`index.css` 删除死样式 `.sg-kbd`、旧 `sg-wake-ripple/sg-water-ring/sg-wake-sweep` 及旧金色注释；`design.md` §2.1 / §22 / §30 / §31.4 / §32 同步。

> **Item 133 阶段 1 落库进度**（基础组件与 token，共享层）：§32 第 1 / 3 / 4 / 5 / 7 / 20 / 23 / 24 条已落代码（`v3Tokens.ts` / `fieldDisplay.ts` / `fieldOrder.ts` / `viewConfig.ts` / `viewConfigMigration.ts` / `DragHandle` / `DropIndicator` / `useDataViewDrag` / `DetailPanelFieldList` / `detailPanelWidth 520` / `index.css` token 纠正 / `uiV3Tokens.test.ts` / `uiItem133.test.ts`）；§32 第 7 条 `DetailPanelFieldList` 已暴露并接入 `ObjectWorkspace` 抽屉属性分组（字段拖拽顺序持久化 + 恢复默认），task / idea / media 抽屉接入与 <1280 覆盖层留阶段 4；§32 第 24 条 P2-6 深色 CTA hover 已拍板改为 `#4c57c4`（白字 6.06:1）。

---

> **v3.0 自洽声明**：本文所有数值唯一来源为 §3 / §4 / §7 / §8 / §9 / §10.9–§10.11 / §21–§30；§32 列出 v2.1 → v3.0 的全部变更；未列入 §32 的 v2.1 数值原样有效。与本文冲突的实现一律以实现缺陷处理（验收见 §31）。
