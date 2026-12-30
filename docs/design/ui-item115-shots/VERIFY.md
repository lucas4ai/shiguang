# Item 115 浏览器实测（gap audit R29 P1-1 / P1-2 / P1-3 / P2-5）

复现方式（独立端口 + 隔离数据目录，不碰 3000 / `~/.shiguang/data`）：

```sh
pnpm build
PORT=3257 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js
npx tsx scripts/seed-board-demo.ts --base-url http://127.0.0.1:3257
node scripts/verify-item115-cdp.mjs --base-url http://127.0.0.1:3257 \
     --out docs/design/ui-item115-shots
```

脚本内置 Chrome headless CDP，PC 1440×900 + 手机 390×844 共 20 张截图 + `metrics.json`；
8 组汇总断言全部 `true`（`ok: true`）。

## 逐条实测（取自 metrics.json）

| 验收项 | 实测值 | 截图 |
| --- | --- | --- |
| 看板卡片默认高度 ≤120px | PC 最高 117px（卡片 91–117），手机 115px；卡面 4 块（标题/元信息/标签/描述），常驻操作按钮 0 | `desktop-1440-todo-board.png`、`mobile-390-todo-board.png` |
| 快捷操作收进 ⋯ 菜单 | 桌面 hover 前 `⋯` opacity `0` → hover 后 `1`；菜单 `role=menu`，未开始卡=开始/取消，已完成卡=重开/取消；手机 `⋯` opacity `1` 常显 | `desktop-1440-card-menu.png`、`desktop-1440-card-menu-done.png`、`mobile-390-card-menu.png` |
| 看板配置新增列宽 | 设置面板 sections 含 `column-widths`，4 列 × 4 预设（窄 240 / 中 320 / 宽 420 / 自动）；预设「宽」→ `open` 列 420px | `desktop-1440-board-config-widths.png`、`desktop-1440-board-width-wide.png` |
| 列宽拖拽 + 持久化 | 拖拽 `open` 列右边界 +72px → 492px；`shiguang_board_todo.columnWidths.open = 492`，`shiguang_columns_todo` 仍为 `null`；刷新后保持 492 | `desktop-1440-board-width-dragged.png` |
| 空列占位 | 高优先级筛选后 done / cancelled 空列文案「暂无已完成的待办 / 暂无已取消的待办」 | `desktop-1440-board-empty-columns.png` |
| 折叠列禁用提示 | 折叠 done 列：`data-board-collapsed=true`、卡片 0、提示「已折叠 · 不可拖入，展开后可接收卡片」，droppable `disabled` | `desktop-1440-board-collapsed-hint.png` |
| 看板新建一行式复合输入 | 点「新建待办」→ `[data-todo-quick-add]` 展开 + 聚焦 + 有 options/更多字段，**未**弹完整弹窗；输入回车创建 → 新卡片进入 open 列，仍在看板、输入框清空；手机输入 16px | `desktop-1440-board-quickadd-expanded.png`、`desktop-1440-board-quickadd-created.png`、`mobile-390-board-quickadd.png` |
| 表格列界可读对比 | 表头/单元格 `border-right` computed `rgba(60, 60, 67, 0.12)`（= 12%，旧 `/40` 为 ≈4.8%），1px solid；hover/focus-within 提升 `border-line-strong`（源码） | `desktop-1440-todo-table.png` |
| 日期列右对齐 | 待办 `due`、账单 `due`（扣款日）、剪藏 `captured`（收藏于）表头 `align=right` + 单元格 `text-right tabular-nums` | `desktop-1440-bill-table.png`、`desktop-1440-clip-table.png` |
| 弹窗标题随规格 | 待办弹窗 h2 / aria-label / 提交 = 新建待办 / 新建待办 / 创建待办；切「笔记」→ 新建笔记 / 创建笔记 | `desktop-1440-modal-new-todo.png`、`desktop-1440-modal-new-note.png` |
| 弹窗去技术提示 | 弹窗正文 `ISO 8601` / `RFC3339` / `YYYY-MM-DD` / `P1W` 全部 `false`（提示改写为「截止时间（例如 2027-01-20 09:00）」「重复规则（例如：每天、每周一，或每隔两周）」） | `desktop-1440-modal-new-todo.png` |
| 其它对象页一行入口 | 账单 / 剪藏等页底部出现 `[data-object-quick-add]`；笔记页聚焦展开 `category` 字段 + 标签 + 更多字段，Enter 创建成功且停留本页 | `desktop-1440-bill-table.png`、`desktop-1440-note-quickadd-expanded.png`、`desktop-1440-note-quickadd-created.png` |
| 手机看板设置 | MobileSheet 含 `column-widths` 区 | `mobile-390-board-config-widths.png` |
| P2-5 关系健壮性 | 单测 `packages/core/src/attendee-relations.test.ts`：缺失 `created_at` 的 attendee relation 排序不抛 TypeError（`(a.created_at ?? '')`），列表稳定 | —（单测） |

## 配置键与默认值

- 看板偏好 `shiguang_board_todo`：`columns / hiddenColumns / collapsedColumns / wipLimit / columnWidths / cardFields / density`；
  `columnWidths` 默认 `{}`（自适应），预设窄 240 / 中 320 / 宽 420，可调范围 220–560（`TODO_BOARD_COLUMN_WIDTH_PRESETS` / `MIN/MAX`）。
- 表格偏好 `shiguang_columns_todo` 不变，与看板偏好继续独立（实测列宽预设/拖拽后该键仍为 `null`）。
