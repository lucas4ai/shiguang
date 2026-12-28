# 拾光字体系统与 Type Scale（R3 字体规范）

> 适用：全 app（首页 / 对象列表与详情 / 平台日历 / 审计页 / 弹层 / toast / 设置）。
> 单一来源：`src/index.css`（字体变量与基础层）、`src/utils/typography.ts`（`TYPE_SCALE`）、
> `src/design/designTokens.ts`（`DESIGN_TYPE_SCALE`）。

## 1. 参考成熟项目的做法

| 参考 | 做法（公开设计规范/实现事实） | 拾光借鉴 |
| --- | --- | --- |
| Linear | 界面用 Inter（系统回退），数字/计数等宽对齐（tabular-nums）；层级靠字号/字重/对比度而非多字体 | 拉丁首选 Inter，数字统一 `tabular-nums` |
| Vercel Dashboard（Geist） | 无衬线为主，mono 只给代码/ID；正文 13–14px、辅助 12px | 正文 13–14、辅助 12、ID/代码走 mono |
| GitHub Primer | 系统字体栈 `-apple-system, BlinkMacSystemFont, "Segoe UI", ...`，表格数字 tabular | 中文优先系统黑体，不下载大字体包 |
| Notion / Things 3 / Todoist | 系统原生字体栈（macOS 用 SF、Windows 用 Segoe UI/微软雅黑），正文 14px 左右、行高 1.4–1.5 | 中文走系统黑体优先级，标题字重克制（600） |
| Raycast / Arc | 拉丁 Inter/SF、深色下靠色阶对比而非增加字重；标签多为 12px medium | 统一 12px 辅助与标签，避免 11/10px 杂糅 |

结论：**不引入第二套花哨字库**；拉丁用 Inter（本机已安装则用，否则系统无衬线），
中文用系统黑体优先级栈，等宽仅用于 ID / 代码 / 日志级等宽场景；数字（时间戳、金额、计数、
日期）统一 `font-variant-numeric: tabular-nums`。所有字号收敛到 6 档阶梯。

## 2. 字体栈（`src/index.css` `@theme`）

```css
--font-display: "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont,
  "Segoe UI", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI",
  "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC", system-ui, sans-serif;
--font-sans: "Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont,
  "Segoe UI", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI",
  "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC", system-ui, sans-serif;
--font-time: var(--font-sans); /* 旧衬线日晷字体废弃，统一无衬线 + tabular-nums */
--font-mono: "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas,
  "Liberation Mono", monospace;
```

- **中文优先级**：PingFang SC（macOS/iOS）→ HarmonyOS Sans SC → Microsoft YaHei UI / Microsoft YaHei（Windows）→ Noto Sans SC / Noto Sans CJK SC（Linux）→ system-ui。
- **拉丁**：Inter → SF Pro → Segoe UI → system-ui。
- **离线 / 本地优先**：零外链 CDN 字体（不增加首屏网络请求，离线可用）。
  若后续要自托管 Inter：只取 latin 子集 woff2（权重 400/500/600，合计约 60–90KB，
  或可变字体 ~45KB），放 `public/fonts/` 并 `font-display: swap`；中文仍走系统字体
  （思源黑体全量数 MB，不适合本地首屏）。
- `.tabular-nums` 只设 `font-variant-numeric: tabular-nums`，**不得再覆盖 font-family**
  （旧实现把 tabular-nums 同时映射成衬线 `--font-time`，是日历/表格字体“抽象”的根因）。
  `.sg-time` 也已切回无衬线。

## 3. Type Scale（唯一阶梯：12 / 13 / 14 / 16 / 20 / 24）

实现：`src/index.css @theme` 定义语义字号 token（Tailwind 工具类）：
`text-meta` 12/16 · `text-body` 13/20 · `text-title` 14/20 · `text-strong` 16/24 · `text-display` 20/28 · `text-hero` 24/32。
全站 `text-[Npx]` 硬编码已清零（违规清单 430+ → 0）；`text-xs/sm/base/2xl` 也统一映射到同名 token。

| Token | 字号 / 行高 | 字重 | 用途 |
| --- | --- | --- | --- |
| `meta` / `rowMeta` / `chip` / `status` | 12px / 16px | 400（标签 500） | 辅助说明、时间戳、计数、标签 chip、表头、toast 次行 |
| `body` / `bodySm` | 13px / 20px | 400 | 正文、列表摘要、字段值、弹层说明 |
| `cardTitle` / `sectionTitle` / `groupHeader` | 14px / 20px | 500–600 | 行标题、区块标题、卡片标题、表单分组 |
| `composerInput` / `quickAddInput` | 14px / 20px | 400 | 输入框正文 |
| `emptyTitle` / 大号正文 | 14px / 20px | 500 | 空态标题 |
| `text-lg` 档（16px / 24px） | 16px / 24px | 500–600 | 强调数字、少量大号正文 |
| `pageTitle` / `detailTitle` | 20px / 28px | 600 | 页面标题 / 详情标题 |
| 特大标题（`text-2xl`，仅 logo 等） | 24px / 32px | 600–700 | 品牌字标等 |

规则：
- 禁止 <12px 的正文/说明；旧 `10/10.5/11/11.5px` 全部归并到 12px；
  `12.5 → 13`、`13.5 → 14`、`14.5 → 14`、`15/15.5 → 16`、`18/19 → 20`。
- 字重只用 400 / 500 / 600 / 700（极少）；标题 600，正文 400，交互标签 500。
- 数字列（金额、计数、时间戳、日期、HLC）必须 `tabular-nums`；日期/时间不再用衬线字体。
- 等宽只用于 ID / path / 代码 / JSON / 日志行（`font-mono`）；时间戳优先
  `font-mono text-[12px] leading-4 tabular-nums` 或 sans + tabular-nums。
- 日历与审计页的星期表头 / 日期数字 / 事件条 / 行正文 / 时间戳统一落表内档位：
  12px 辅助与 chip、13px 正文、14px 区块标题、20px 页面标题。

## 4. 本轮改动落点

- `src/index.css`：重写 `--font-*` 四组变量；修复 `.tabular-nums`（去掉 serif 覆盖）。
- `src/utils/typography.ts` / `src/design/designTokens.ts`：`TYPE_SCALE` / `DESIGN_TYPE_SCALE`
  对齐 12/13/14/16/20/24 阶梯（pageTitle 20、cardTitle 14、rowMeta 12、chip 12、biometric）。
- 全 `src/**` 批量把游离字号（10/10.5/11/11.5/12.5/13.5/14.5/15/15.5/18/19）归并到阶梯；
  统一 tabular-nums 用于时间/计数/金额/日期。
- 平台日历（`Calendar.tsx` / `WeekGrid.tsx` / `GlobalCalendarView.tsx` / `CalendarMarks.tsx`）
  与审计页（`HistoryView.tsx` / `ActivityTimelineView.tsx`）按本表重定层级、列对齐与筛选条。
