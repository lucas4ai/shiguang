# 拾光 Shiguang — 字体与界面样式规范（design.md）

**版本**：v1.1（Owner 定稿；Item 117 落库）  
**适用产品**：https://shiguang.liferecords.top/  
**设计基准**：桌面端优先；全局正文 **13px**；紧凑、克制、高信息密度的个人全模态信息管理界面。  
**本文是拾光唯一设计规范**（取代 `docs/design/typography.md` / `docs/design/detail-panel.md` 中的旧数值；后两者仅保留历史沿革与工程契约补充）。

> **Owner 落库校准（2026-12-31）**：字体栈 `--font-sans` 按 Owner 指定改为
> `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`
> （顺序固定，不再追加 Hiragino Sans GB / Noto Sans CJK SC）；其余 v1.1 数值全部原样落库。

---

## 1. 核心设计原则

- **基准字号统一**：全局正文基准为 `13px`，不通过随意放大字号制造层级，优先使用字重、颜色、留白和位置。
- **语义优先**：组件统一引用语义 Token，不在业务页面散落硬编码字号、间距或色值。
- **属性解耦**：字号、行高、内边距、容器高度、点击热区分别定义，不把容器高度等同于字号。
- **主题同构**：深色与浅色主题共用同一套尺寸、圆角与排版体系。

---

## 2. 字体与数字规则

### 2.1 字体栈

```css
:root {
  --font-sans: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI",
    "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
}
```

### 2.2 字重、字距与数字

| 属性 | 规范 |
|---|---|
| 字重 | 主用 `400`（正文）/ `500`（强调与控件）/ `600`（标题与表头），避免大面积使用 `700` |
| 字间距 | 中文正文、标题、英文正文、数字统一 `0` |
| 等宽数字 | 时间、计数、金额、分页统一启用 `font-variant-numeric: tabular-nums` |
| 代码与 ID | 显式使用 `--font-mono` |

---

## 3. 基础字号体系（Primitive Scale）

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

---

## 4. 表格规范（含表头最终约定）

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

### 4.2 表格行与单元格

| 元素 | 字号 | 字重 | 说明 |
|---|---:|---:|---|
| 任务 / 记录主信息 | 13px | 500 | 建议单行省略，悬停看全文 |
| 普通字段 | 13px | 400 | 行高 `42–48px`，复杂内容可至 `52px` |
| 日期 / 计数 / 重复规则 | 12px | 400 | 启用 `tabular-nums` |
| 标签文字 | 11px | 500 | 胶囊圆角 `999px` |

---

## 5. 提示与辅助字段语义表（14 项）

名称按**语义**拆分，避免混用：

| 语义名称 | 字号 | 字重 | 使用场景 |
|---|---:|---:|---|
| **Tooltip** | 11px | 400 | 鼠标悬停后出现的浮层提示 |
| **Placeholder** | 13px | 400 | 输入框内部占位文字 |
| **Helper Text** | 11px | 400 | 输入框下方辅助说明 |
| **Description** | 12px | 400 | 模块描述 |
| **Metadata** | 11px | 400 | 创建时间、更新时间、来源 |
| **Count** | 11px | 500 | 数量、统计角标 |
| **Badge** | 11px | 600 | 状态徽标 |
| **Empty State** | 13px | 400 | 空数据提示 |
| **Error Message** | 12px | 400 | 错误提示 |
| **Warning Message** | 12px | 500 | 警告提示 |
| **Keyboard Hint** | 11px | 400 | 快捷键提示 |
| **Breadcrumb** | 12px | 400 | 面包屑导航 |
| **Filter Label** | 12px | 500 | 筛选条件 |
| **Table Header** | 12px | 600 | 表格表头 |

---

## 6. 内容页 Markdown 渲染规范（收紧层级版）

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
| 引用 `blockquote` | 13px | 400 | 1.7 | 左侧 `3px` 边框 + 弱化文字色 |
| 行内代码 `` `code` `` | 12px | 400 | 1.5 | `--font-mono`，带轻背景与 `4px` 圆角 |
| 代码块 `` ``` `` (`pre code`) | 12px | 400 | 1.6 | `--font-mono`，横向滚动，`8px` 圆角 |
| 图片说明 / 来源 / 时间 | 11px | 400 | 1.5 | `--color-text-tertiary` |
| 文内表格 | 同第 4 节 | — | — | 表头 `12px/600`（高 `38px`），单元格 `13px/400` |

---

## 7. 间距、圆角、控件尺寸与图标

| 类别 | 规范值 |
|---|---|
| 间距步进（4px 基准） | `4 / 8 / 12 / 16 / 20 / 24 / 32px` |
| 圆角体系 | `sm: 6px`、`md: 8px`、`lg: 12px`、`xl: 16px`、`pill: 999px` |
| 小按钮 | 字号 `12px`，最小高度 `28px`，左右 `8px` |
| 常规按钮 / Tab | 字号 `13px/500`，最小高度 `32px`，左右 `10–12px` |
| 主操作按钮 / 单行 Input | 字号 `13px`，最小高度 `34px`，左右 `10–12px` |
| AI / 多模态输入区 | 字号 `14px/400`，最小高度 `88px` 起 |
| 图标与热区 | 常规 `16px`、紧凑表格 `14px`；可交互热区 `>= 32×32px` |

---

## 8. 颜色与主题 Token

| Token | 深色主题 (`dark`) | 浅色主题 (`light`) | 用途 |
|---|---|---|---|
| `--color-bg` | `#111111` | `#F7F7F5` | 全局背景 |
| `--color-surface` | `#191919` | `#FFFFFF` | 卡片/面板背景 |
| `--color-surface-raised` | `#222222` | `#FFFFFF` | 浮层/抬升容器 |
| `--color-surface-hover` | `#2A2A2A` | `#F1F1EF` | 悬停态背景 |
| `--color-border` | `#303030` | `#E6E6E2` | 常规分隔线/边框 |
| `--color-border-strong` | `#414141` | `#D5D5D0` | 强调边框/引用线 |
| `--color-text-primary` | `#E8E8E8` | `#222222` | 主文字 |
| `--color-text-secondary` | `#A0A0A0` | `#666666` | 次级文字、表头 |
| `--color-text-tertiary` | `#777777` | `#888888` | Metadata、时间、弱提示 |
| `--color-accent` | `#E7B45D` | `#B9812F` | 强调色/主操作 |
| `--color-success` | `#55C58A` | `#258A58` | 成功 |
| `--color-warning` | `#E8AA4D` | `#A96B12` | 警告 |
| `--color-danger` | `#E36B72` | `#C4454D` | 危险/错误 |
| `--color-info` | `#63B9E8` | `#287FA8` | 信息 |

---

## 9. 可直接粘贴的 CSS Tokens 与 Markdown 样式

```css
:root {
  --font-sans: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI",
    "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;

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
  --space-6: 24px;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-pill: 999px;

  /* Table & Control */
  --table-header-height: 38px;
  --table-header-px: 13px;
  --table-row-height: 46px;
  --control-height-sm: 28px;
  --control-height-md: 32px;
  --control-height-lg: 34px;
}

/* 深浅主题 */
[data-theme="dark"] {
  --color-bg: #111111;
  --color-surface: #191919;
  --color-surface-raised: #222222;
  --color-surface-hover: #2A2A2A;
  --color-border: #303030;
  --color-border-strong: #414141;
  --color-text-primary: #E8E8E8;
  --color-text-secondary: #A0A0A0;
  --color-text-tertiary: #777777;
  --color-accent: #E7B45D;
  --color-success: #55C58A;
  --color-warning: #E8AA4D;
  --color-danger: #E36B72;
  --color-info: #63B9E8;
}

[data-theme="light"] {
  --color-bg: #F7F7F5;
  --color-surface: #FFFFFF;
  --color-surface-raised: #FFFFFF;
  --color-surface-hover: #F1F1EF;
  --color-border: #E6E6E2;
  --color-border-strong: #D5D5D0;
  --color-text-primary: #222222;
  --color-text-secondary: #666666;
  --color-text-tertiary: #888888;
  --color-accent: #B9812F;
  --color-success: #258A58;
  --color-warning: #A96B12;
  --color-danger: #C4454D;
  --color-info: #287FA8;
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

---

## 10. 上线验收清单

- [ ] 全局正文保持 `13px`，无模块私自引入散落字号。
- [ ] 表格表头统一为 `12px / 600 / 行高 1.4 / 高 38px / 左右 13px`。
- [ ] 14 项提示/辅助字段按语义命名，不混用 `Placeholder`、`Helper Text`、`Tooltip`、`Metadata`。
- [ ] Markdown 渲染标题层级控制在 `18 -> 16 -> 15 -> 14 -> 13` 之间，行内代码与代码块使用 `--font-mono`。
- [ ] 错误、警告、状态不单靠颜色传达，保留文案或图标。
- [ ] 在 `100%` 与 `125%` 缩放下检查单行省略、表头对齐与按钮垂直居中。
---

## 11. 平台例外与落库补充（Item 117，2026-12-31）

v1.1 数值在拾光落地时只登记以下**平台例外**，其余字号 / 行高 / 颜色与上文完全一致：

| 例外项 | 规则 | 理由 |
| --- | --- | --- |
| 手机端输入控件（`<768px` 的 `input` / `textarea` / `select` + composer 主输入） | 字号 **16px / 24px（`--fs-16`，`--text-strong`）** | iOS Safari 聚焦时 <16px 会自动放大页面（防缩放平台例外）；展示性文本仍同规范 |
| 装饰性极小号 | `10px / 14px`（`--text-2xs`）仅用于头像首字、Tab 数字徽标；`.sg-tag__mark` 9px 保留 | 纯装饰 / 数字角标，不作内容档；旧 10 / 17 / 22 / 28 不再作为内容档 |
| 全角大写微标签字距 | `+0.02em`（`--tracking-wide` / `--sg-tracking-label`）仅限 `uppercase` 英文微标签 | 中文正文 / 标题 / 英文正文 / 数字字距统一 `0`，页标题 `tracking-tight` 例外取消 |

**语义层映射（落库实现，`src/index.css`）**：v1.1 的 primitive token（`--fs-11..20`、`--weight-*`、`--space-*`、
`--radius-sm/md/lg/xl/pill`、`--control-height-sm/md/lg`、`--table-header-height/px`、`--table-row-height`）
原样落库；语义档 `--text-*` 一一对应 v1.1 §3 / §6 阶梯：

| 语义档 | 值 | 对应 v1.1 用途 |
| --- | --- | --- |
| `--text-meta` | 11 / 16 | Tooltip / Helper / Metadata / Count / Badge / Keyboard Hint / Tag |
| `--text-label` | 12 / 17 | 表头 / 次级说明 / Error·Warning / Breadcrumb / Filter Label / 代码 |
| `--text-body` / `--text-reading` / `--text-ui` | 13 / 22（1.7） | 全局正文 / 长文正文 / 控件 |
| `--text-title` | 14 / 21 | 卡片标题 / 重点正文 / Markdown `###` / AI 输入区正文 |
| `--text-brand` | 15 / 22 | 品牌名 / Markdown `##` |
| `--text-strong` / `--text-section` | 16 / 24 | 输入控件（含手机例外）/ 区块与弹窗标题 / Markdown `#` |
| `--text-display` | 18 / 24（1.35） | 笔记·内容页主标题 / `.doc-title` |
| `--text-hero` | 20 / 28 | 后台·列表大页面主标题 / 移动页头 |

**对比度校准（WCAG AA）**：v1.1 §8 的深/浅色调色板已全部落库；其中 4 组值作为**文字**或**白字实心底**低于 4.5:1，
语义 token 取同色相 AA 安全值（primitive 值记录见 `docs/design/ui-item117-acceptance.md`）：
浅色 `text-tertiary #888888`（3.54:1）→ `--sg-ink-muted #6E6E6E`；`accent #B9812F`（3.36:1）→ `--sg-accent #96681F`（白字 4.89:1）；
`success #258A58`（4.33:1）→ `#1F7A4D`；`warning #A96B12`（4.38:1）→ `#9C620E`；`info #287FA8`（4.48:1）→ `#247498`；
深色 `text-tertiary #777777`（3.93:1）→ `--sg-ink-muted #8A8A8A`。
