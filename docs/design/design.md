# 拾光 Shiguang — 设计规范（design.md）

**版本**：v2.0（整合版；Item 122 落库）  
**适用产品**：https://shiguang.liferecords.top/  
**设计基准**：桌面端优先；全局正文 **13px**；紧凑、克制、高信息密度的个人全模态信息管理界面。  
**本文是拾光唯一设计规范**（取代 `docs/design/typography.md` / `docs/design/detail-panel.md` 中的旧数值；后两者仅保留历史沿革与工程契约补充）。

---

## 0. 来源与优先级（v2.0 合并规则）

v2.0 由两份来源整合而成：

| 代号 | 来源 | 角色 |
| --- | --- | --- |
| **A** | 拾光 `docs/design/design.md` v1.1（Owner 定制：13px 正文基准 + 移动例外 §12） | **权威底本** |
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

- Linear 的营销画布风格（`#010102` 深黑、lavender `#5e6ad2`、80px display、负字距、spotlight 卡）**不进入应用内**；只借用它的**表面阶梯 / hairline 分级 / 焦点环 / 组件 token 组织 / 状态三态 / Do's & Don'ts / 响应式与触控**做法。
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
| 全量保留 | 13px 正文基准、字阶 11/12/13/14/15/16/18/20、字距 0、表格 §4、14 项语义表 §5、Markdown §6、控件 28/32/34、AI 输入 14/88、移动端输入 ≥16 例外、日历引用 `[S]` |

---

## 1. 核心设计原则

- **基准字号统一** `[S]`：全局正文基准为 `13px`，不通过随意放大字号制造层级，优先使用字重、颜色、留白和位置。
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

`[S]` 全量保留 v1.1 八档 primitive（上线前允许破坏性重构已结束，10 / 17 / 22 / 28 不再作为内容档）。

| Token | 字号 | 用途 |
|---|---:|---|
| `--fs-11` | 11px | Tooltip、Helper Text、Metadata、Count、Badge、Tag、快捷键提示 |
| `--fs-12` | 12px | 表头、次级说明、错误/警告、面包屑、筛选标签、代码 |
| `--fs-13` | **13px** | 全局默认正文、按钮、导航、表格单元格、输入框、Placeholder、空状态 |
| `--fs-14` | 14px | 重点正文、卡片标题、Markdown `###`、AI 输入区正文 |
| `--fs-15` | 15px | 品牌名、Markdown `##` |
| `--fs-16` | 16px | 区块标题、弹窗标题、Markdown `#` |
| `--fs-18` | 18px | 笔记/内容页主标题（H1 文档标题） |
| `--fs-20` | 20px | 后台/列表大页面主标题 |

**语义阶梯（落库别名 `--text-*` / `--sg-text-*`，`[S]`）**

| 语义档 | 值（字号 / 行高） | 用途 |
| --- | --- | --- |
| `--text-2xs` | 10 / 14 | 装饰档：头像首字、Tab 数字徽标（非内容档） |
| `--text-meta` | 11 / 16 | Tooltip / Helper / Metadata / Count / Badge / Keyboard Hint / Tag |
| `--text-label` | 12 / 17（1.4） | 表头 / 次级说明 / Error·Warning / Breadcrumb / Filter Label / 代码 |
| `--text-body` · `--text-ui` · `--text-reading` | 13 / 22（1.7） | 全局正文 / 控件 / 长文正文 |
| `--text-title` | 14 / 21 | 卡片标题 / 重点正文 / Markdown `###` / AI 输入区正文 |
| `--text-brand` | 15 / 22 | 品牌名 / Markdown `##` |
| `--text-strong` · `--text-section` | 16 / 24 | 输入控件（含手机例外）/ 区块与弹窗标题 / Markdown `#` |
| `--text-display` | 18 / 24（1.35） | 笔记·内容页主标题 / `.doc-title` |
| `--text-hero` | 20 / 28 | 后台·列表大页面主标题 / 移动页头 |

> `[M]` Linear 的 body 16 / body-sm 14 / button 14·500 / caption 12·400 / subhead 20 等与 S 阶梯重叠的档位，一律落到 S 的 13 正文基准与 11/12/13/14/15/16/18/20 阶梯：Linear `body-sm 14` → `--text-title` 14/21（卡片标题 / 重点正文），Linear `button 14/500` → **13/500** 按钮，Linear `caption 12/400` → `--text-label` 12/17。

---

## 4. 表格规范（含表头最终约定）`[S]`

### 4.1 表头（Table Header）

| 属性 | 规范值 |
|---|---|
| 字号 | `12px` |
| 字重 | `600` |
| 行高 | `1.4`（约 17px） |
| 颜色 | `#A0A0A0`（深色基准；浅色走 `--color-text-secondary`） |
| 字间距 | `0` |
| 表头高度 | `38px` |
| 左右内边距 | `13px` |
| 表面 | `surface-1`（表头底色 `surface-3` 60% 混 `surface-1`） |

### 4.2 表格行与单元格

| 元素 | 字号 | 字重 | 说明 |
|---|---:|---:|---|
| 任务 / 记录主信息 | 13px | 500 | 建议单行省略，悬停看全文 |
| 普通字段 | 13px | 400 | 行高 `46px`（42–48px 内；复杂内容可至 `52px`） |
| 日期 / 计数 / 重复规则 | 12px | 400 | 启用 `tabular-nums` |
| 标签文字 | 11px | 500 | 胶囊圆角 `999px` |

---

## 5. 提示与辅助字段语义表（14 项）`[S]`

名称按**语义**拆分，避免混用：

| 语义名称 | 字号 | 字重 | 使用场景 |
|---|---:|---:|---|
| **Tooltip** | 11px | 400 | 鼠标悬停后出现的浮层提示 |
| **Placeholder** | 13px | 400 | 输入框内部占位文字 |
| **Helper Text** | 11px | 400 | 输入框下方辅助说明 |
| **Description** | 12px | 400 | 模块描述 |
| **Metadata** | 11px | 400 | 创建时间、更新时间、来源 |
| **Count** | 11px | 500 | 数量、统计角标 |
| **Badge** | 11px | 600 | 状态徽标（`status-badge` 组件文字档，见 §10.4） |
| **Empty State** | 13px | 400 | 空数据提示（标题 13/500 + 说明 13/400） |
| **Error Message** | 12px | 400 | 错误提示 |
| **Warning Message** | 12px | 500 | 警告提示 |
| **Keyboard Hint** | 11px | 400 | 快捷键提示 |
| **Breadcrumb** | 12px | 400 | 面包屑导航 |
| **Filter Label** | 12px | 500 | 筛选条件 |
| **Table Header** | 12px | 600 | 表格表头 |

> `[M]` Linear 的 `status-badge` 用 `caption 12/400`；按规则 2（S 特别处理）**保留 S 的 Badge 11/600**，只并入 Linear 的**几何**（pill · padding `2px 8px`）。两条同时成立：`11/600 + 2px 8px`（见 §10.4）。

---

## 6. 内容页 Markdown 渲染规范（收紧层级版）`[S]`

在 `13px` 正文基准下，相邻标题层级只相差 **1–2px**，通过字重（`600`）和上下外边距建立清晰但不跳跃的阅读节奏：

| Markdown 元素 | 字号 | 字重 | 行高 | 建议间距 / 说明 |
|---|---:|---:|---:|---|
| 文档主标题（页面标题） | **18px** | 600 | 1.35 | `margin-bottom: 16px` |
| 一级标题 `#` (`h1`) | **16px** | 600 | 1.4 | `margin: 24px 0 10px` |
| 二级标题 `##` (`h2`) | **15px** | 600 | 1.45 | `margin: 20px 0 8px` |
| 三级标题 `###` (`h3`) | **14px** | 600 | 1.5 | `margin: 16px 0 6px` |
| 四级标题 `####` (`h4`) | **13px** | 600 | 1.55 | `margin: 14px 0 4px`（与正文同号，靠加粗区分） |
| 正文段落 `p` | 13px | 400 | 1.7 | `margin-bottom: 10px` |
| 有序/无序列表 `ul` / `ol` | 13px | 400 | 1.7 | 嵌套列表不缩小字号，仅靠缩进区分 |
| 引用 `blockquote` | 13px | 400 | 1.7 | 左侧 `3px` 边框（`hairline-strong`）+ 弱化文字色 |
| 行内代码 `` `code` `` | 12px | 400 | 1.5 | `--font-mono`，带轻背景（`surface-2`）与 `4px` 圆角 |
| 代码块 `` ``` `` (`pre code`) | 12px | 400 | 1.6 | `--font-mono`，横向滚动，`8px` 圆角 + `hairline` 边框 |
| 图片说明 / 来源 / 时间 | 11px | 400 | 1.5 | `--color-text-tertiary` |
| 文内表格 | 同第 4 节 | — | — | 表头 `12px/600`（高 `38px`），单元格 `13px/400` |

---

## 7. 间距、圆角、控件尺寸与图标

| 类别 | 规范值 | 来源 |
|---|---|---|
| 间距步进（4px 基准） | `4 / 8 / 12 / 16 / 20 / 24 / 32px`（`--space-1..8`） | `[S]` |
| 大区块间距（可选） | `48px`（`--space-xxl`）/ `96px`（`--space-section`）—— **仅落地页 / 大区块间隔可选**，应用内仍以 4..32 为主 | `[L]` |
| 圆角体系 | `xs: 4px`（控件内小格 / 状态小块）· `sm: 6px` · `md: 8px` · `lg: 12px` · `xl: 16px` · `xxl: 24px`（oversized banner，仅落地页）· `pill / full: 999px / 9999px` | `[S][L]` |
| 小按钮 | 字号 `12px`，最小高度 `28px`，左右 `8px` | `[S]` |
| 常规按钮 / Tab | 字号 `13px/500`，最小高度 `32px`，左右 `10–12px` | `[S]` |
| 主操作按钮 / 单行 Input | 字号 `13px`，最小高度 `34px`，左右 `10–12px` | `[S]` |
| 按钮内边距原则 | Linear `8px 14px` 用于高度自适应的营销按钮；应用内**高度由 `--control-height-*` 固定**，左右内边距取 `8 / 10 / 12`（按 28 / 32 / 34 档），垂直方向由 flex 居中，不写死 `8px` 垂直 padding | `[M]` |
| AI / 多模态输入区 | 字号 `14px/400`，最小高度 `88px` 起 | `[S]` |
| 图标与热区 | 常规 `16px`、紧凑表格 `14px`；图标档 `12 / 14 / 16 / 20`；可交互热区 `>= 32×32px`（触控视口 `>= 40–44px`，见 §11） | `[S]` |
| 图标来源 | 统一 `lucide-react`；图标与文字间距 `4–6px`（`--sg-space-1` / `--sg-space-1-5`）；图标颜色随文字语义色，不做双色图标 | `[L]` |
| 图片 / 截图几何 | 图片 / 附件缩略图圆角 `md 8px`（列表内）/ `lg 12px`（卡片内）；产品截图面板 `xl 16px` + `hairline` 边框 + 24px 外内边距（落地页）；「保持宽高比、不裁剪」为默认，仅缩略图允许 `object-fit: cover` | `[L]` |

---

## 8. 颜色与主题 Token

### 8.1 调色板（深浅双主题）`[S]`

| Token | 深色 (`dark`) | 浅色 (`light`) | 用途 |
|---|---|---|---|
| `--color-bg` (canvas) | `#111111` | `#F7F7F5` | 全局背景 |
| `--color-surface` (surface-1) | `#191919` | `#FFFFFF` | 卡片/面板背景 |
| `--color-surface-raised` (surface-2) | `#222222` | `#FFFFFF` | 浮层/抬升容器 |
| `--color-surface-hover` (surface-3) | `#2A2A2A` | `#F1F1EF` | 悬停态 / sub-nav 背景 |
| `--color-surface-4`（新增） | `#313131` | `#ECECE8` | 最深抬升面（嵌套表面 / 下沉区） |
| `--color-border` (hairline) | `#303030` | `#E6E6E2` | 常规分隔线/边框 |
| `--color-border-strong` (hairline-strong) | `#414141` | `#D5D5D0` | 强调边框/引用线/输入聚焦边 |
| `--color-border-tertiary`（新增） | `#4C4C4C` | `#C4C4BE` | 嵌套表面三级边框 |
| `--color-text-primary` | `#E8E8E8` | `#222222` | 主文字 |
| `--color-text-secondary` | `#A0A0A0` | `#666666` | 次级文字、表头 |
| `--color-text-tertiary` | `#777777` | `#888888` | Metadata、时间、弱提示 |
| `--color-accent` | `#E7B45D` | `#B9812F` | 强调色/主操作 |
| `--color-accent-hover` | `#F2C377` | `#7E5619` | 强调色悬停 |
| `--color-accent-pressed`（新增） | `#C99B4C` | `#6B4A15` | 强调色按下 |
| `--color-success` | `#55C58A` | `#258A58` | 成功 |
| `--color-warning` | `#E8AA4D` | `#A96B12` | 警告 |
| `--color-danger` | `#E36B72` | `#C4454D` | 危险/错误 |
| `--color-info` | `#63B9E8` | `#287FA8` | 信息 |

> **AA 校准（落库值，v1.1 起生效）**：v1.1 §8 有 5 组值作为文字或白字实心底低于 4.5:1，语义 token 取同色相 AA 安全值 ——
> 浅色 `text-tertiary #888888`（3.54）→ `--sg-ink-muted #6E6E6E`；`accent #B9812F`（3.36）→ `--sg-accent #96681F`（白字 4.89）；
> `success #258A58` → `#1F7A4D`；`warning #A96B12` → `#9C620E`；`info #287FA8` → `#247498`；
> 深色 `text-tertiary #777777`（3.93）→ `--sg-ink-muted #8A8A8A`。落库值见 `docs/design/ui-item117-acceptance.md`。

### 8.2 新增的语义 token（v2.0，`[L][M]`）

| Token | 值 | 说明 |
| --- | --- | --- |
| `--sg-surface-1` / `-2` / `-3` / `-4` | 见 §9 表面阶梯 | Tailwind：`bg-surface-1..4` |
| `--sg-hairline` / `--sg-hairline-strong` / `--sg-hairline-tertiary` | 见 §9 hairline 三级 | Tailwind：`border-hairline` 等 |
| `--sg-focus-ring` | `color-mix(in srgb, var(--sg-accent) 50%, transparent)` | 焦点环颜色（2px，50% 不透明度） |
| `--sg-focus-ring-width` | `2px` | 焦点环宽度 |
| `--sg-focus-ring-offset` | `1px` | 焦点环外偏移 |
| `--sg-shadow-focus` | `0 0 0 2px var(--sg-focus-ring)` | 需要 `box-shadow` 形态时的统一焦点环 |
| `--sg-elevated-highlight` | 深色 `inset 0 1px 0 rgba(255,255,255,0.04)`；浅色 `none` | 抬升面板的**可选**顶部 1px 高光 |
| `--sg-accent-pressed` | light `#6B4A15` / dark `#C99B4C` | 主按钮 pressed |

---

## 9. 层级与深度（Elevation）`[L]`

### 9.1 四层表面阶梯（Surface Ladder）

Linear：`canvas → surface-1 → surface-2 → surface-3 → surface-4`，深度由表面阶梯 + hairline 承担，几乎不用阴影。拾光按**中性灰**（不引入 Linear 的蓝色调）补齐：

| 阶梯 | 深色 | 浅色 | 落库别名 | 用途 |
| --- | --- | --- | --- | --- |
| `canvas` | `#111111` | `#F7F7F5` | `--sg-canvas` | 页面底色（Anchor surface） |
| `surface-1` | `#191919` | `#FFFFFF` | `--sg-surface` / `--sg-surface-1` | 卡片 / 面板 / 表格 / 单行输入面 |
| `surface-2` | `#222222` | `#FFFFFF` | `--sg-surface-raised` / `--sg-surface-2` | 悬浮抬升卡 / 悬停卡 / 选中态表面 / 内联代码块 |
| `surface-3` | `#2A2A2A` | `#F1F1EF` | `--sg-surface-muted` / `--sg-surface-3` | 悬停填充 / sub-nav / 下拉菜单 / 分组头 |
| `surface-4` | `#313131` | `#ECECE8` | `--sg-surface-deep` / `--sg-surface-4` | 最深抬升面：嵌套面板、下沉区（罕见） |

**映射与补齐（`[M]`）**：v1.1 只有 `surface / surface-raised / surface-hover` 三档，v2.0 保留原变量名（向后兼容），并把它们登记为阶梯的 1/2/3 级，新增 `surface-4` 补齐缺档。
**浅色主题的特殊性**：白色已是亮度上限，`surface-1` 与 `surface-2` 同为 `#FFFFFF`，抬升靠 `hairline-strong` 边框（+ 可选阴影）区分；`surface-3/4` 走暖灰（`#F1F1EF` / `#ECECE8`）承担悬停与下沉表面 —— 与 Linear 的 `inverse-surface` 思路一致（浅色下抬升 = 变灰）。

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
| `hairline` | `--sg-hairline`（= `--sg-line`） | `#303030` | `#E6E6E2` | 常规分隔线、卡片边框、表格线 |
| `hairline-strong` | `--sg-hairline-strong`（= `--sg-line-strong`） | `#414141` | `#D5D5D0` | 强调边框、引用线、输入聚焦边、悬停边框 |
| `hairline-tertiary` | `--sg-hairline-tertiary`（新增 `--sg-line-tertiary`） | `#4C4C4C` | `#C4C4BE` | 嵌套表面 / 三级分隔（面板内子区） |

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
| `button-primary` | `accent-solid`（light `#96681F` / dark `#E7B45D`） | light `#FFFFFF` / dark `#0F0F0F` | 无 | 13 / 500 | md 8 | 主操作 34 · 左右 12（`px-3`） |
| `button-primary-hover` | `accent-hover`（light `#7E5619` / dark `#F2C377`） | 同上 | 无 | 13 / 500 | md 8 | — |
| `button-primary-pressed` | `accent-pressed`（light `#6B4A15` / dark `#C99B4C`） | 同上 | 无 | 13 / 500 | md 8 | `:active` |
| `button-primary-focus` | 同 primary | 同上 | 无 | — | md 8 | 2px `--sg-focus-ring` + offset 1 |
| `button-secondary` | `surface-1` | `ink-secondary` | 1px `hairline` | 13 / 500 | md 8 | 常规 32 · 左右 10（`px-2.5`） |
| `button-secondary-hover` | `surface-3` | `ink` | 1px `hairline-strong` | 13 / 500 | md 8 | — |
| `button-secondary-pressed` | `surface-4` | `ink` | 1px `hairline-strong` | 13 / 500 | md 8 | `:active` |
| `button-tertiary` | 透明（`canvas`） | `ink-secondary` | 无 | 13 / 500 | md 8 | 常规 32 · 左右 10 |
| `button-tertiary-hover` | `surface-3` | `ink` | 无 | 13 / 500 | md 8 | — |
| `button-tertiary-pressed` | `surface-4` | `ink` | 无 | 13 / 500 | md 8 | `:active` |
| `button-small` | 同对应变体 | — | — | **12 / 400–500**（label 档） | md 8 | 小按钮 28 · 左右 8（`px-2`） |
| `button-danger` | 透明 | `status-danger` | 无 | 13 / 500 | md 8 | hover 背景 `status-danger` 10% |

- `[M]` Linear `button` 14/500 + `padding 8px 14px` → 拾光 **13/500** + `--control-height-sm/md/lg`（28/32/34）+ 左右 8/10/12；垂直内边距由高度与 `items-center` 承担（不写 `py`）。
- `[S]` 禁止把主 CTA 做成 pill（圆角固定 `md 8px`）；禁止 hover 用大面积透明度变化（用表面档切换）。
- `[L]` 状态三态齐全：hover（表面/强调色亮一档）、pressed（暗一档）、focus（2px accent 50% 环）。disabled：`opacity 40%` + `cursor-not-allowed`。

### 10.2 文本输入（Text Input）

| Token | 属性 |
| --- | --- |
| `text-input` | 背景 `surface-1`；文字 `ink`；占位 `ink-muted`；边框 1px `hairline`；圆角 `md 8`；字号 13；左右内边距 12（`px-3`，工具条内紧凑态 10）；单行高度 `34px`（`--control-height-lg`）；垂直内边距 8（由高度居中实现） |
| `text-input-hover` | 边框 `hairline-strong` |
| `text-input-focused` | 背景保持 `surface-1`；边框 `hairline-strong`（+ accent 边）；**2px `--sg-focus-ring`**（`--sg-shadow-focus`） |
| `text-input-invalid` | 边框 `status-danger`；焦点环 color 换 `status-danger` 50% |
| `text-input-multiline` | AI / 多模态输入区 14/400，最小高 `88px`；文本域 13/22（手机输入 16 平台例外见 §12） |

- `[L]` 并入了 Linear 的 `padding 8px 12px`、focused 保持同一表面（不换底，只加环）+ 2px accent 50% 环。
- `[M]` Linear `body 16` → 13；高度由 `--control-height-lg 34` 固定。

### 10.3 Pill toggle / Tab `[L]`

| Token | 背景 | 文字 | 圆角 | 尺寸 |
| --- | --- | --- | --- | --- |
| `pill-toggle-default` | 透明（`canvas`） | `ink-muted` | pill 999 | 高 32（小档 28）· 左右 12 |
| `pill-toggle-hover` | `surface-3` | `ink` | pill 999 | — |
| `pill-toggle-selected` | **`surface-2` 表面抬升**（+ 1px `hairline`） | `ink` | pill 999 | — |
| `tab-default` | 透明 | `ink-muted` | sm 6 | 常规按钮档 32 · 左右 10 |
| `tab-selected` | `surface-2` 抬升 + 1px `hairline` | `ink` | sm 6 | 同上 |

- `[L]` 「selected = 表面抬升（surface-2 + ink 文字）」取代 v1.1 的 `accent-soft + accent 文字` 选中态；强调色留给主 CTA / 焦点 / 链接。
- 例外 `[S]`：分段控件（`.sg-segment` 手机紧凑档）保持 32 视觉 / 40 热区、13/500 文案。

### 10.4 status-badge（状态徽标）

| 属性 | 值 |
| --- | --- |
| 形状 | pill（`999px`） |
| 内边距 | **`2px 8px`** `[L]` |
| 文字 | **11 / 600**（`[S]` §5 Badge 档；不用 Linear 的 caption 12/400） |
| 背景 / 边框 / 文字 | 语义色淡底（10–12%）+ 语义色 40% 边框 + 语义色文字；neutral 走 `surface-3` + `ink-secondary` |
| 图标 | 可选前置 12px 图标或状态点，与文字间距 4px |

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
| `top-nav` `[M]` | 桌面应用顶栏：高 **56px**（Linear top-nav 56px 同值），背景 `canvas`（移动端导航条 `.sg-material` 半透明材质 + `hairline` 底边），文字 13/400；分区：左（品牌 / 返回）、中（页面标题 / 视图切换）、右（操作区） |
| `sidebar` `[S]` | 左侧导航：宽度 token 保持现状（`--sg-detail-drawer-w` 与侧栏快捷键不联动），项高 `32px`（触控 44），选中项 `surface-2` 抬升 + `ink` |
| `mobile-tab-bar` `[S]` | 底部 4 Tab：文案 11/14（meta 档）+ 数字徽标 10/14（装饰档）；高度 `2.5625rem + safe-area` |
| `footer` `[L]` | 仅落地页：`canvas` 背景 + `ink-subtle` caption 文字，`padding 64px 32px` |

### 10.7 其它既有组件 `[S]`

- **Tooltip**：`surface-3` 底 + `hairline` 边框 + 11/400，最大宽 260px，配 `--sg-shadow-popover`。
- **Toast**：`surface-1` 底 + `hairline` + `lg 12` 圆角，11/12 说明文字。
- **日历模块**：见 `src/features/GlobalCalendarView.tsx` 与 `docs/design/ui-item118-acceptance.md` / `docs/design/ui-item124-acceptance.md` / `docs/design/ui-item125-acceptance.md`（单栏舞台 + 月历边界卡 + **右侧 320px 当日面板叠加**：默认不展开、点击日期才滑出；**Item 125**：移除工具栏右上角对象图例排、留白与边界（卡内 12px / 格内 6-4px / 格子间距 4px）、面板展开**不压缩网格**（叠加 + 被选列遮挡时最小左移）、矮/窄视口不重叠（图标行布局成员 + 阈值隐藏）、数字档位 18/600 起；日期数字**圆形选中标识** 28px：选中 = 实心 accent 圆（`bg-accent-solid`），今天未选中 = 柔圆（`bg-accent-soft` + `text-accent`），hover 轻圆底 `surface-muted`，focus 2px accent 50% 环 `--sg-shadow-focus`）；规范细节见 §10.8（Item 124）+ §10.9（Item 125）。

### 10.8 日历右侧详情面板与选中日期标识（Item 124）`[S]`

> 权威来源：Owner 反馈（「日历右侧弹窗不默认展开，只有当点击后才会弹出，选中的日期是对数字圆形标识」）。
> 本节为日历交互/视觉的**规范先行**口径（先落库本节，再对齐代码）；验收报告见 `docs/design/ui-item124-acceptance.md`，验收脚本 `scripts/verify-item124-cdp.mjs`，回归测试 `src/utils/uiItem124.test.ts`。

**A. 右侧详情面板：默认不展开、点击才弹出**

| 项 | 规范 |
| --- | --- |
| 默认态 | 进入日历时**不显示**右侧当日面板：`selectedKey = null`（不再默认选中今天），面板槽位 `data-calendar-panel-slot` 为 `flex-basis/width: 0`，月历独占 `1fr`（1440×900 实测网格 1280px，无页面滚动 / 无横向溢出） |
| 展开触发 | 点击某日期（整格热区）→ 面板滑出并显示该日全部对象；点击格内对象类型图标 → 面板弹出 + 该类型筛选；周视图事件块 / 图例条目 → 面板弹出并直接进入该对象二级详情 |
| 面板形态 | 桌面右侧滑出面板，宽度固定 320px（`--sg-calendar-day-panel-w`，300–360 范围不变），复用 `CalendarDayPanel` 常驻样式（`.sg-calendar__panel`）；槽位 180ms 平滑让位（`flex-basis` 0 → 320px + 12px 间距），面板本体不被压缩 → **不遮住被点日期**；`prefers-reduced-motion` 下关闭过渡/动效 |
| 关闭方式 | ① 面板头部明确关闭按钮（`data-calendar-detail-close`，`aria-label="关闭当日详情"`）；② 点主视图空白区域（`data-calendar-main` 的 `onClick`，日期格 / 按钮 / 链接 / 当日清单豁免；不用 document 级监听，编辑失焦先提交不丢数据）；③ `Esc`（document 级 keydown；二级详情内 Esc 由 `DetailScaffold` 返回当日列表，可见弹层 `[role="dialog"]` 自行处理 Esc） |
| 关闭结果 | 清除选中态 + 类型筛选 + 二级详情，面板卸载，槽位回 0 宽，月历回满宽（1280px） |
| 切换日期 | 面板展开时点其它日期 → 选中圈迁移 + 面板内容切为新日期（列表层级，重置类型筛选与二级详情） |
| 跨月处理 | 切月后若选中日**不属于当前月** → 面板自动关闭并清除选中态（不再回落选中新月份 1 号）；无选中日切换月/周档位不移动光标；「今天」按钮仍可跳转到今天并选中（面板弹出） |
| 面板内容 | 沿用 Item 118：头部 = `{M} 月 {D} 日 · 周X`（16/600/1.4）+ 农历摘要（12/400/1.45）+ 休/班标识（11/600）+ 关闭按钮；中部 = 按对象类型分组当日列表 + 空态（13/400）+ 类型筛选条（`当日全部`）；点条目 → 面板内二级详情（可返回，主视图留在日历） |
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

### 10.9 日历打磨：去图例 · 边界留白 · 面板叠加不压缩网格 · 矮视口不重叠 · 数字档位（Item 125）`[S]`

> 权威来源：Owner 反馈（「右上角显示所有对象没有必要」「界面太满，留出边界」「点日期右侧栏展开后日历往左移动、大小保持不展开大小」「数字字体稍大」「高度调小日期上图标与文字重叠」）。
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
| 网格 ↔ 面板 | **12px**（`PANEL_GAP_PX`）：面板左缘与网格（被选列右缘）之间保底 12px；面板自身 `rounded-lg` + `border-line` + `--sg-shadow-card`，与舞台上下边对齐 |
| 数字对齐 | 格内日期数字 / 农历 / 图标行均 `tabular-nums`（`.sg-calendar` 统一字体上下文不改） |

**C. 面板展开不压缩网格（叠加 + 最小左移）**

| 项 | 规范（实现值） |
| --- | --- |
| 舞台 | `data-calendar-stage`：单栏 `relative` + `overflow-hidden`（**不再** `md:flex-row` 双栏挤压）；月历 / 周视图始终占满舞台宽度 |
| 面板槽位 | `data-calendar-panel-slot`：**绝对定位** `top:0 right:0 bottom:0`、`z-index: 20`、`width: 0`（闭合，不占位）↔ `width: var(--sg-calendar-day-panel-w)` = **320px**（展开，180ms 滑出）；只做显隐动画，不参与网格布局 |
| 网格尺寸不变 | 面板展开前后 `month-grid` 的宽/高、单元格宽/高、行数（`data-calendar-rows`）**完全一致**（1440×900 实测 1254×752 / 单元格 175.7×147.2 前后不变） |
| 平移策略（`--sg-calendar-main-shift`） | `.sg-calendar__main` 在面板展开且**被选日期格会被面板遮住**时向左平移**刚好露出该列的最小距离**：`shift = clamp(anchorRight - (stageWidth - (panelW + 12)), 0, panelW + 12)`（锚点 `[data-calendar-cell="key"]` / 周视图 `[data-calendar-week-col="key"]`）；180ms 过渡，`prefers-reduced-motion` 关闭；**被选日期与面板零重叠**（实测 overlap 0，净距 12px） |
| 回原位 | 关闭面板 / 无选中日 / 改选左侧不被遮挡的日期 → `shift = 0`，网格回原位；舞台 `overflow-hidden` 裁切平移出界部分（无页面横向滚动） |
| 不变项 | 面板宽 320px（300–360 语义）、关闭方式（关闭按钮 / 点空白 / Esc）、跨月自动关闭、今天按钮选中、二级详情、键盘可达与 `aria-pressed` 全部沿用 Item 124 |

**D. 矮 / 窄视口不重叠**

| 项 | 规范（实现值） |
| --- | --- |
| 结构根治 | 桌面日期格改为**三段纵向 flex**：中部居中栈（`data-calendar-cell-stack`，`flex-1 min-h-0 overflow-hidden`：日期数字圆 28px + 农历）与底部图标行（`data-calendar-cell-icons`，`shrink-0`、固定 **20px** 高、无对象时仍占位）；图标行**不再是绝对定位**（旧 `absolute inset-x-0 bottom-1.5` 已删）→ 文字与图标天然不重叠 |
| 高度阈值（分档） | `max-height:700px`：格内边距 6→4px；`max-height:620px`：隐藏农历（`.sg-calendar__lunar { display:none }`）；`max-height:520px`：隐藏图标行（`.sg-calendar__cell-icons { display:none }`，只留日期数字） |
| 宽度阈值 | `max-width:1023px`：格内边距 6→4px，格子类型图标组收紧（按钮 16px / 图标 12px / 零间距，`max-lg:` 变体）→ 768px 宽格内 4 图标 + `+` 仍完整不裁切 |
| 验收断言 | 每个日期格内 日期数字 / 农历 / 休班角标 / 各类型图标 **两两 overlapPx = 0**，且都完整落在格内（不被裁切）；1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 与 6 行月（2027-05 于 1440×700、1024×640）实测全 0 |
| 一页不滚动 | 上述视口全部 `scrollH === clientH`、无横向溢出；月网格仍 `repeat(rows, minmax(0,1fr))` 占满卡内高度 |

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
- 遗留：周档位时间轴沿用 Item 118 几何（仅随面板叠加平移锚点 `data-calendar-week-col`）；「点非本月尾格日期」沿用 Item 124 的跨月即关闭行为（不在本次范围）。

---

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

- 字阶：与桌面同一套（meta 11/16 · label 12/17 · body 13/22 · title 14/21 · brand 15/22 · section 16/24 · display 18/24 · hero 20/28）。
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
| 装饰性极小号 | `10px / 14px`（`--text-2xs`）仅用于头像首字、Tab 数字徽标；`.sg-tag__mark` 9px 保留 | 纯装饰 / 数字角标，不作内容档；旧 10 / 17 / 22 / 28 不再作为内容档 |
| 全角大写微标签字距 | `+0.02em`（`--tracking-wide` / `--sg-tracking-label`）仅限 `uppercase` 英文微标签 | 中文正文 / 标题 / 英文正文 / 数字字距统一 `0`，页标题 `tracking-tight` 例外取消 |

**语义层映射（落库实现，`src/index.css`）**：v1.1 的 primitive token（`--fs-11..20`、`--weight-*`、`--space-*`、
`--radius-sm/md/lg/xl/pill`、`--control-height-sm/md/lg`、`--table-header-height/px`、`--table-row-height`）原样落库；
语义档 `--text-*` 一一对应 §3 阶梯（见 §3 语义阶梯表）。

---

## 13. Do's & Don'ts `[L][M][S]`

### Do

- `[S]` 全局正文锚定 `13px`；需要层级时先用字重 / 颜色 / 留白 / 位置，最后才考虑字号。
- `[S]` 用语义 token（`--sg-*` / `text-*` 档）而不是硬编码 `px` / 十六进制色。
- `[L]` 用四层表面阶梯建立层级，**不跳档**；抬升 = 换表面档 + hairline。
- `[L]` 强调色只用于：品牌字标、主 CTA、焦点环、链接强调。
- `[L]` 组件状态三态齐全：hover / pressed / focus（2px accent 50% 环）。
- `[L]` 状态徽标走 pill + `2px 8px` + 语义淡底。
- `[S]` 错误 / 警告 / 状态保留文案或图标，不单靠颜色。
- `[S]` 表格：表头 38 / 左右 13 / 12·600·1.4，行高 46，日期计数 `tabular-nums` 12px。
- `[M]` 控件高度走 28 / 32 / 34 三档 token；触控视口 40–44。
- `[L]` 深色抬升面可选加 1px 顶部高光（`--sg-elevated-highlight`），浅色不加。

### Don't

- `[L]` 不用渐变、不用 spotlight 光斑卡、不用装饰性投影。
- `[L]` 不引入第二种高饱和强调色（pink / orange / green 之类）；语义色只表达状态。
- `[L]` 不把强调色当区块底色或卡片填充（`[S]`：`accent-soft` 只用于选中态以外的轻标记，如 AI 标识）。
- `[L]` 不用 pill 圆角做**主 CTA**（主 CTA 固定 `md 8px`；pill 只用于状态 / 标签 / 分段）。
- `[S]` 不在应用内使用 Linear 的大 display 档（80/56/40/28/22）与负字距 —— 那是落地页专用（§16）。
- `[S]` 不用 `#000000` 纯黑做画布（深色画布是 `#111111`）。
- `[S]` 不私自引入 10 / 17 / 22 / 28 内容字号档；不在手机断点覆盖字阶。
- `[S]` 不把容器高度等同于字号（属性解耦）。
- `[L]` 不在同一张卡片里堆三级以上边框；不用 `border-2` 做层级。

---

## 14. Iteration Guide `[L]`

1. 一次只改一个组件，并**用它在上面的组件 token 名**来描述改动（如 `button-secondary-hover`）。
2. 新增一个区块，先决定它落在哪一级表面（canvas / surface-1..4），再决定边框与间距。
3. 正文默认 `13 / 400`；标题先试字重 600 再考虑字号。
4. 新组件默认补齐 hover / pressed / focus / disabled 四态；焦点环统一 2px accent 50%。
5. 新变体作为**独立条目**登记（不要给现有 token 加隐式模式）。
6. 强调色稀缺：品牌字标、主 CTA、焦点、链接。
7. 改完跑 `pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`），并对照 §18 验收清单。
8. 涉及数值的改动，同步 `src/index.css` / `src/design/designTokens.ts` / `src/utils/typography.ts` / `src/design/uiKit.ts` 四处的同源镜像，并在 `src/utils/uiItem*.test.ts` 中锁定。

---

## 15. Known Gaps `[L]`

- **Linear 营销站风格不整体移植**：Linear 的 4 级表面值来自其自身 CSS 变量（深黑 `#010102` + 蓝调灰），拾光用**中性暖灰**重算了一版（§9.1），并保留 `#111111` 深色画布；Linear 的 lavender 主色**不引入**（拾光强调色为 `#E7B45D` / `#96681F`）。
- **本整合版的边界**：Linear 只贡献结构 / 层级 / 组件状态 / token 组织方式；**80px display 阶梯、深色营销画布、lavender 主色、负字距均不进应用内**（§16 另列落地页可选档）。
- **浅色主题的表面阶梯是「反向」的**：Linear 未提供浅色 marketing 规范，拾光浅色下 `surface-1/2` 同为白色，抬升靠 `hairline-strong` + 阴影；`surface-3/4` 走暖灰。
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
| `eyebrow` | 13px | 500 | 1.30 | **+0.4px** | 分区眉标（大写英文微标签；与 §2.2 `+0.02em` 同量级） |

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

  /* Scale */
  --fs-11: 11px;
  --fs-12: 12px;
  --fs-13: 13px;
  --fs-14: 14px;
  --fs-15: 15px;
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
  --table-header-height: 38px;
  --table-header-px: 13px;
  --table-row-height: 46px;
  --control-height-sm: 28px;
  --control-height-md: 32px;
  --control-height-lg: 34px;

  /* Focus */
  --sg-focus-ring-width: 2px;
  --sg-focus-ring-offset: 1px;
}

/* 深浅主题 */
[data-theme="dark"] {
  --color-bg: #111111;
  --color-surface: #191919;
  --color-surface-raised: #222222;
  --color-surface-hover: #2A2A2A;
  --color-surface-4: #313131;
  --color-border: #303030;
  --color-border-strong: #414141;
  --color-border-tertiary: #4C4C4C;
  --color-text-primary: #E8E8E8;
  --color-text-secondary: #A0A0A0;
  --color-text-tertiary: #777777;
  --color-accent: #E7B45D;
  --color-accent-hover: #F2C377;
  --color-accent-pressed: #C99B4C;
  --color-success: #55C58A;
  --color-warning: #E8AA4D;
  --color-danger: #E36B72;
  --color-info: #63B9E8;
  --sg-focus-ring: color-mix(in srgb, var(--color-accent) 50%, transparent);
}

[data-theme="light"] {
  --color-bg: #F7F7F5;
  --color-surface: #FFFFFF;
  --color-surface-raised: #FFFFFF;
  --color-surface-hover: #F1F1EF;
  --color-surface-4: #ECECE8;
  --color-border: #E6E6E2;
  --color-border-strong: #D5D5D0;
  --color-border-tertiary: #C4C4BE;
  --color-text-primary: #222222;
  --color-text-secondary: #666666;
  --color-text-tertiary: #888888;
  --color-accent: #B9812F;
  --color-accent-hover: #7E5619;
  --color-accent-pressed: #6B4A15;
  --color-success: #258A58;
  --color-warning: #A96B12;
  --color-danger: #C4454D;
  --color-info: #287FA8;
  --sg-focus-ring: color-mix(in srgb, var(--color-accent) 50%, transparent);
}

/* 表格表头 */
.table-header {
  height: var(--table-header-height);
  padding-inline: var(--table-header-px);
  font: var(--weight-semibold) var(--fs-12)/1.4 var(--font-sans);
  letter-spacing: 0;
  color: var(--color-text-secondary);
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

/* 内容页 Markdown 渲染（收紧层级版） */
.markdown-body {
  font: var(--weight-regular) var(--fs-13)/1.7 var(--font-sans);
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
  font: var(--weight-semibold) var(--fs-15)/1.45 var(--font-sans);
  margin: 20px 0 8px;
}
.markdown-body h3 {
  font: var(--weight-semibold) var(--fs-14)/1.5 var(--font-sans);
  margin: 16px 0 6px;
}
.markdown-body h4 {
  font: var(--weight-semibold) var(--fs-13)/1.55 var(--font-sans);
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
> 三向同源镜像：`src/index.css` ⇄ `src/utils/typography.ts` ⇄ `src/design/designTokens.ts` ⇄ `src/design/uiKit.ts`（由 `src/utils/uiItem117.test.ts` / `uiItem119.test.ts` / `uiItem122.test.ts` 断言）。

---

## 18. 上线验收清单

- [ ] `[S]` 全局正文保持 `13px`，无模块私自引入散落字号。
- [ ] `[S]` 表格表头统一为 `12px / 600 / 行高 1.4 / 高 38px / 左右 13px`；行高 46；日期计数 `tabular-nums` 12px。
- [ ] `[S]` 14 项提示/辅助字段按语义命名，不混用 `Placeholder`、`Helper Text`、`Tooltip`、`Metadata`。
- [ ] `[S]` Markdown 渲染标题层级控制在 `18 -> 16 -> 15 -> 14 -> 13` 之间，行内代码与代码块使用 `--font-mono`。
- [ ] `[S]` 错误、警告、状态不单靠颜色传达，保留文案或图标。
- [ ] `[S]` 在 `100%` 与 `125%` 缩放下检查单行省略、表头对齐与按钮垂直居中。
- [ ] `[L]` 表面层级不跳档；卡片 = surface-1，抬升 = surface-2 + hairline-strong，菜单 = surface-3；不用渐变 / spotlight / 装饰性投影。
- [ ] `[L]` 边框只有三级 hairline，1px solid；不用 `border-2` 做层级。
- [ ] `[L]` 焦点环统一 `2px accent 50%`（输入 / 按钮 / 可聚焦卡片），无「移除 outline 且无替代环」的控件。
- [ ] `[L]` 强调色只出现在品牌字标 / 主 CTA / 焦点环 / 链接；无第二个高饱和强调色；主 CTA 为 `md 8px` 圆角（非 pill）。
- [ ] `[L]` 组件四态齐全（hover / pressed / focus / disabled）；status-badge = pill + `2px 8px` + 11/600。
- [ ] `[M]` 控件高度走 28 / 32 / 34 三档 token；触控视口主 CTA / 输入 / 列表行 ≥44，其它可点 ≥40。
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
| 14 | 13px 基准 / 字阶 / 字距 0 / 表格 §4 / 14 项语义表 / Markdown §6 / 控件 28·32·34 / AI 输入 14·88 / 手机输入 16 例外 / 日历引用 | **不变** | `[S]` | 不改动（原样保留） |
