# 拾光 Shiguang — 设计规范（design.md）

**版本**：v2.1（Item 123：Linear 调色板 + 表格紧凑/对齐/字体统一 + 右侧栏统一）  
**适用产品**：https://shiguang.liferecords.top/  
**设计基准**：桌面端优先；全局正文 **14px**（v2.1 起）；紧凑、克制、高信息密度的个人全模态信息管理界面。  
**本文是拾光唯一设计规范**（取代 `docs/design/typography.md` / `docs/design/detail-panel.md` 中的旧数值；后两者仅保留历史沿革与工程契约补充）。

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
| §10 组件 token | button-primary 改 Linear primary（`#5e6ad2` / hover `#828fff` / pressed `#5e69d1`、on-primary `#ffffff`）；text-input / status-badge / tabs 表面值随 §9 同步 |
| §13 / §15 / §17 / §18 / §20 | Do's 表格行改新数值；Known Gaps 里「不引入 Linear lavender」的旧边界改掉；§17 CSS 可直接粘贴块改新 token；§18 验收清单改新口径；新增 §20 v2.0→v2.1 差异表 |
| **§2 / §3 / §4 / §5 / §6 / §7 / §10 / §11.3 / §12（Owner 2026-12-31 追加）** | **正文基准 13 → 14px**；**字号档收敛为 6 档**（12 / 14 / 16 / 18 / 20 + 仅 tag 胶囊/装饰/角标例外的 11，加装饰 10），删除 13 / 15 内容档（品牌 15 → 16，`--text-meta` 11 → 12，`--text-title` 14 → 16）；**表格二次收紧**：行高 40 → **36**、表头 36 → **34**、单元格上下 8 → **6**；**表格内数字（日期/计数/进度/重复规则）12 → 14/400 `tabular-nums`**；表格徽标 12/500、标签胶囊 11/500；§5 全部 meta 类语义并入 12；§6 Markdown h2 15 → 16、正文 14/24；§7 按钮·Tab·输入 13 → 14；§10.4 status-badge 11/600 → **12/600**；§10.8 右侧栏 label 12/17、value 14/24 |

---

## 1. 核心设计原则

- **基准字号统一** `[S]`：全局正文基准为 **`14px`**（v2.1），不通过随意放大字号制造层级，优先使用字重、颜色、留白和位置。
- **语义优先** `[S]`：组件统一引用语义 Token，不在业务页面散落硬编码字号、间距或色值。
- **属性解耦** `[S]`：字号、行高、内边距、容器高度、点击热区分别定义，不把容器高度等同于字号。
- **主题同构** `[S]`：深色与浅色主题共用同一套尺寸、圆角与排版体系。
- **层级靠表面阶梯与 hairline，而不是阴影** `[L]`：抬升一层就换一级表面（§9），阴影只作为浮层（弹窗 / 抽屉 / 菜单）的补充，不做装饰性投影。
- **单一强调色** `[L]`：强调色只用于品牌字标、主 CTA、焦点环、链接强调 —— 不做区块底色、不做卡片填充、不引入第二种高饱和色。
- **状态可读** `[S]`：错误 / 警告 / 状态不单靠颜色传达，必须保留文案或图标。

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
- `[M]` **等宽栈并入 Linear 的 `ui-monospace` 与 `Menlo`**（Linear Mono fallback 为 `ui-monospace, SF Mono, Menlo`），统一收口为一条 `--font-mono`；只用于代码 / ID / 路径 / JSON / 快捷键 / 快捷键帽（`.sg-kbd`），数字（时刻 / 日期 / 金额）**仍走 sans + `tabular-nums`**，不用 mono 排数字。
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
| `--fs-11` | 11px | **例外档**：仅 `.sg-tag` 标签胶囊（11/500）、`.sg-tag__mark` 9px、装饰角标 |
| `--fs-12` | 12px | 表头、Tooltip、Helper Text、Metadata、Count、Badge、快捷键提示、错误/警告、面包屑、筛选标签、代码 |
| `--fs-14` | **14px** | **全局默认正文**、按钮、导航、表格单元格（含数字/日期/计数/重复规则）、输入框、Placeholder、空状态、Markdown 正文 |
| `--fs-16` | 16px | 卡片标题、区块标题、弹窗标题、品牌字标（原 15 并入）、输入强调档 / 手机输入例外、Markdown `#`/`##` |
| `--fs-18` | 18px | 笔记/内容页主标题（H1 文档标题）、日历日期数字 |
| `--fs-20` | 20px | 后台/列表大页面主标题 / 移动页头 |

> 已删除：`--fs-13`（正文并入 14）、`--fs-15`（品牌名并入 16）；`--fs-2xs`(10) 仅作装饰档（头像首字、Tab 数字徽标），不作内容档。

**语义阶梯（落库别名 `--text-*` / `--sg-text-*`，`[S]`）**

| 语义档 | 值（字号 / 行高） | 用途 |
| --- | --- | --- |
| `--text-2xs` | 10 / 14 | 装饰档：头像首字、Tab 数字徽标（非内容档） |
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
| 字号 / 字重 / 行高 | `12px` / `600` / `1.4`（约 17px） | `TABLE_TEXT.header` = `text-label font-semibold` |
| 颜色 | `--sg-ink-muted`（dark `#8a8f98` 5.86:1 / light `#63666f` 5.30:1，AA） | `text-ink-muted` |
| 字间距 | `0` | `tracking-normal` |
| **表头高度** | **`34px`**（原 38 → 36 → 34，Owner 2026-12-31 二次收紧） | `--table-header-height` |
| **左右内边距** | **`12px`**（原 13，范围 10–12） | `--table-header-px` |
| 表面 | `surface-muted` 50% 混 `surface`（`bg-surface-muted/50`） | — |
| 对齐 | 与单元格**同一`columnAlignOf(col)`**（表头与单元格对齐恒一致） | `data-column-align` |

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

### 4.4 表格字体统一约定（单一来源）`[S][M]`

- **表头**：12 / 600 / 1.4 / 字距 0（`TABLE_TEXT.header`）。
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
| `--sg-accent-hover` | `#828fff` | `#4c57c4` | 悬停（文字亮一档 / 浅色 CTA 暗一档） | 6.64（白字 2.87）/ 白字 6.06 |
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
   - 深色：`--sg-accent = #6b77e0`（同色相提亮，surface-1 4.89；Linear primary `#5e6ad2` 在 `#0f1011` 仅 4.05 低于 4.5），`--sg-accent-solid = #5e6ad2`（白字 4.70）+ hover `#828fff` + pressed `#5e69d1`（Linear 原值）。
4. 浅色语义色按 Linear 同色相降明度至 AA：success `#27a644`→`#147d3a`（hue 141）；danger `#e5484d`→`#cf222e`（hue 356）；warning `#f5b944`→`#8f6000`（hue 40）；info `#4ea7fc`→`#1a6ac0`（hue 215）。深色直接用 Linear 色相值（均 ≥ 5.6:1）。
5. **已知取舍（争议点，Linear 原值直译）**：深色 CTA hover 底 `#828fff` 配白字为 2.87:1（Linear 官方 `button-primary-hover` 也是 `#828fff` + `#ffffff`），属**瞬时悬浮态**，基态 `#5e6ad2` + 白字为 4.70:1（AA）。若后续要求 hover 也 AA，可把深色 `--sg-accent-hover` 改成 `#8b95ea` + 深字，或 `#4c57c4` 降明度。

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
| accent-hover | `#7e5619` | `#4c57c4` | `#f2c377` | `#828fff` |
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
| `button-primary-hover` | `accent-hover`（light `#4c57c4` / dark `#828fff`） | 同上 | 无 | 14 / 500 | md 8 | — |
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
| `sidebar` `[S]` | 左侧导航：宽度 token 保持现状（`--sg-detail-drawer-w` 与侧栏快捷键不联动），项高 `32px`（触控 44），项文字 14/400，选中项 `surface-2` 抬升 + `ink` |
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
| 两列并排短字段 | `grid repeat(2, minmax(0,1fr))` + column-gap **12**；label 上置（row-gap **4px** = `--sg-space-1`）；面板窄（<460px，`data-detail-panel-narrow`）回落单列 | 单列 | `.sg-detail-prop-grid` / `.sg-detail-prop--stack` |
| 长文本（描述/正文） | 固定 4 行高度 + 内部滚动（`--sg-detail-textarea-h` = 24×4+12 = 108），`resize: none`；阅读档 14/24 | 16/24 输入例外；同一高度 token | `[data-object-detail-drawer] .sg-detail-prop textarea` |
| 标题 | 16/24/600 最多 2 行截断 + `title` 全量；点击进入单行输入编辑 | 16/24/600（手机同 16 档） | `.sg-detail-panel__title` / `--read` |
| 按钮 | 次/幽灵/危险：高 ≥30、左右 10、**12/17/500**、间距 8；主 CTA：`accent-solid` + `on-primary`、14/500、仅一个 | 触控 ≥40 | `.sg-detail-btn` / `--primary` |
| 顶栏操作 | 三图标固定（元数据 / AI 整理 / 删除），30×30、gap 4、hover `surface-muted` | 同（触控热区 ≥40） | `.sg-detail-icon-btn` |
| 参与者 / 成员 chips | 行内出 gap 6、纵向 gap 6、单行优先不断词；溢出截断保留 `title` | 同 | `.sg-detail-chip-row` |
| 按钮组 | 次 / 幽灵 / 危险混排间距 **8**、等高对齐、可换行 | 同 | `.sg-detail-btn-row` |
| 焦点环 | 输入/按钮/可焦点块统一 **2px accent 50%**（`--sg-shadow-focus`） | 同 | `.sg-detail-*:focus-visible` |

**字段顺序固定**：标题 → 短字段两列（状态/优先级/日期/金额/分类…）→ 长字段（描述/议程/备注）→ 关联（参与者/子任务/产物）→ 元数据 → 危险区；系统字段（采集时间/回看时间）排用户填写字段之后。
**日历右栏**（`CalendarDayPanel`）：**Item 128 起外壳与排版完整并入本节**——复用 `DetailScaffold`（44px 顶栏 + `✕ 关闭` / `← 返回X` + 唯一滚动容器）与 `DetailPanelBody / DetailPanelSection`，宽度与对象侧栏**共享同一宽度偏好** `--sg-detail-drawer-w`（默认 400px、`shiguang_detail_panel_width`、`DetailPanelResizeHandle` 拖拽 / 双击复原 / 键盘 ←→），面板内边距 16、分组间距 24、标题 16/24/600、分组标题 12/17/600 大写、条目 14/500 + meta 12/400 tabular、hairline 60% 行分隔与整行 hover 全部走本节取值（细则与实测见 §10.11）；**不改** `GlobalCalendarView.tsx` / `calendar/*` 的点击与展开逻辑（item 124）。

---

---

### 10.9 日历右侧详情面板与选中日期标识（Item 124）`[S]`

> 权威来源：Owner 反馈（「日历右侧弹窗不默认展开，只有当点击后才会弹出，选中的日期是对数字圆形标识」）。
> 本节为日历交互/视觉的**规范先行**口径（先落库本节，再对齐代码）；验收报告见 `docs/design/ui-item124-acceptance.md`，验收脚本 `scripts/verify-item124-cdp.mjs`，回归测试 `src/utils/uiItem124.test.ts`。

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
| Tablet | 1024px | 卡片网格 3 列 → 2 列；抽屉开启时主区让位 | `lg:` 断点；`data-detail-drawer-open` 让位规则 |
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
| 装饰性极小号 | `10px / 14px`（`--text-2xs`）仅用于头像首字、Tab 数字徽标；`.sg-tag__mark` 9px、`.sg-tag` 11px 保留 | 纯装饰 / 数字角标 / **标签胶囊（11 档唯一内容场景）**；旧 10 / 13 / 15 / 17 / 22 / 28 不再作为内容档 |
| 全角大写微标签字距 | `+0.02em`（`--tracking-wide` / `--sg-tracking-label`）仅限 `uppercase` 英文微标签 | 中文正文 / 标题 / 英文正文 / 数字字距统一 `0`，页标题 `tracking-tight` 例外取消 |

**语义层映射（落库实现，`src/index.css`）**：primitive token（`--fs-11/12/14/16/18/20`、`--weight-*`、`--space-*`、
`--radius-sm/md/lg/xl/pill`、`--control-height-sm/md/lg`、`--table-header-height 34`、`--table-header-px 12`、`--table-row-height 36`）落库；
语义档 `--text-*` 一一对应 §3 阶梯（`--text-meta` 与 `--text-title` / `--text-brand` 为同档别名：meta→12、title/brand→16）。
**已删除档位**：`--fs-13` / `--fs-15`（v2.1 收敛），代码中不得再出现 13px / 15px 字号字面量。

---

## 13. Do's & Don'ts `[L][M][S]`

### Do

- `[S]` 全局正文锚定 **`14px`**；全站字号只用 `12 / 14 / 16 / 18 / 20`（+ tag 胶囊 11 / 装饰 10）；需要层级时先用字重 / 颜色 / 留白 / 位置，最后才考虑字号。
- `[S]` 用语义 token（`--sg-*` / `text-*` 档）而不是硬编码 `px` / 十六进制色。
- `[L]` 用四层表面阶梯建立层级，**不跳档**；抬升 = 换表面档 + hairline。
- `[L]` 强调色只用于：品牌字标、主 CTA、焦点环、链接强调。
- `[L]` 组件状态三态齐全：hover / pressed / focus（2px accent 50% 环）。
- `[L]` 状态徽标走 pill + `2px 8px` + 语义淡底。
- `[S]` 错误 / 警告 / 状态保留文案或图标，不单靠颜色。
- `[S]` 表格（v2.1 紧凑档）：表头 **36** / 左右 **12** / 12·600·1.4 / 颜色 `ink-muted`，行高 **40**，单元格上下 8、左右 12；对齐按 §4.3 矩阵（文本左 / 枚举左 / 数值日期右 + `tabular-nums` / 操作居中）；字阶只由 `TABLE_TEXT` + `columnCellToneOf` 决定。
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
- `[S]` 不私自引入 10 / 17 / 22 / 28 内容字号档；不在手机断点覆盖字阶。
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
- **深色 CTA hover 对比度取舍**：Linear 官方 `button-primary-hover` = `#828fff` + 白字（2.87:1，低于 AA）；基态 `#5e6ad2` + 白字 4.70:1 达标。属瞬时悬浮态，保留 Linear 原值，已在 §8.1 AA 规则 5 登记。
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
  --color-accent-hover: #828fff;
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
  font: var(--weight-regular) var(--fs-11)/1.5 var(--font-sans);
  color: var(--color-text-tertiary);
}
```

> 落库实现（`src/index.css`）在以上通用 token 之外，另用 `--sg-*` 语义变量承接 AA 校准值与抽屉 / 面板 / Sheet 的工程 token；
> 同源镜像：`src/index.css` ⇄ `src/utils/typography.ts` ⇄ `src/design/designTokens.ts` ⇄ `src/design/uiKit.ts`（由 `src/utils/uiItem117.test.ts` / `uiItem119.test.ts` / `uiItem122.test.ts` / `uiItem123.test.ts` 断言）。

---

## 18. 上线验收清单

- [ ] `[S]` 全局正文保持 **`14px`**；全站内容档只用 `12 / 14 / 16 / 18 / 20`（+ tag 胶囊 11 与装饰 10 例外），无 13 / 15 或其它散落字号（§3）。
- [ ] `[S]` 表格表头统一为 `12px / 600 / 行高 1.4 / 高 34px / 左右 12px`；行高 **36**（单元格上下 6）；日期/计数/数值/重复规则 **14/400 `tabular-nums`**；对齐按 §4.3 矩阵（文本左 / 枚举左 / 数值日期右 / 操作居中）；列字阶只由 `TABLE_TEXT` + `columnCellToneOf` 决定（§4.4）。
- [ ] `[M]` 配色为 Linear 调色板（§8.1）：深色 canvas `#010102` / surface-1 `#0f1011` / accent `#5e6ad2`；浅色 canvas `#ffffff` / surface-1 `#f5f6f6` / accent（文字）`#3f4ab8` / accent-solid `#5e6ad2`；旧棕金 accent 零残留；正文/表头/按钮文字 ≥ 4.5:1。
- [ ] `[S]` 右侧栏字段行统一（§10.8）：label 列 76/68、行高 32/40、同基线、整行 hover、分组间距 24/12、两列并排回落、描述定高滚动；8 类对象侧栏 + 日历右栏同一套 `DetailPanel` token。
- [ ] `[S]` 14 项提示/辅助字段按语义命名，不混用 `Placeholder`、`Helper Text`、`Tooltip`、`Metadata`。
- [ ] `[S]` Markdown 渲染标题层级控制在 `18 -> 16 -> 15 -> 14 -> 13` 之间，行内代码与代码块使用 `--font-mono`。
- [ ] `[S]` 错误、警告、状态不单靠颜色传达，保留文案或图标。
- [ ] `[S]` 在 `100%` 与 `125%` 缩放下检查单行省略、表头对齐与按钮垂直居中。
- [ ] `[L]` 表面层级不跳档；卡片 = surface-1，抬升 = surface-2 + hairline-strong，菜单 = surface-3；不用渐变 / spotlight / 装饰性投影。
- [ ] `[L]` 边框只有三级 hairline，1px solid；不用 `border-2` 做层级。
- [ ] `[L]` 焦点环统一 `2px accent 50%`（输入 / 按钮 / 可聚焦卡片），无「移除 outline 且无替代环」的控件。
- [ ] `[L]` 强调色只出现在品牌字标 / 主 CTA / 焦点环 / 链接；无第二个高饱和强调色；主 CTA 为 `md 8px` 圆角（非 pill）。
- [ ] `[L]` 组件四态齐全（hover / pressed / focus / disabled）；status-badge = pill + `2px 8px` + 11/600。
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
