# 全站 UI Kit：统一基座与组件清单（R12）

> 关联：[data-view-components.md](./data-view-components.md)（表格/看板/卡片/图谱选型与实测）、
> [typography.md](./typography.md)（R12 字号阶梯）、[../object-ui-contract.md](../object-ui-contract.md)。

## 0. 基座决策

**原生语义元素（Button / Input / Badge / Progress）+ Radix UI primitives（Dialog / Tooltip / Tabs）
+ 自研薄封装（shadcn 式 `src/components/ui/`）+ 唯一 token 源（`src/design/uiKit.ts` / `designTokens.ts`）。**

| 基座 | 用途 | License | 首屏 gzip | 备注 |
| --- | --- | --- | --- | --- |
| `@radix-ui/react-dialog` 1.3.8 | 模态对话框（焦点陷阱 / Esc / 遮罩 / 焦点归还 / aria） | MIT | **0**（懒加载） | `?` 快捷键总表已迁移；`vendor-radix` 分组按需加载 |
| `@radix-ui/react-tooltip` 1.5.3 | 轻提示（hover + 键盘聚焦 + aria-describedby + 视口避让） | MIT | **0**（随图谱 lazy chunk） | 图谱工具条已迁移；替代散落的 `title=`（全站 246 处，分批） |
| `@radix-ui/react-tabs` 1.2.8 | 分段页签（方向键 / roving tabindex / aria-selected） | MIT | 0（未接入前不进包） | `ui/Tabs.tsx` 已提供，新分区优先使用；旧 `ViewSwitcher`/`UnderlineTabBar` 待统一 |
| 原生 `<button>/<input>/<textarea>` | Button / IconButton / Input / Textarea | — | 0 | 行为简单，无需 headless 库；统一类名来自 `design/uiKit.ts` |
| 原生 `role=progressbar` | Progress | — | 0 | 已带完整 aria 语义，评估 Radix Progress 后判定零收益、不引依赖 |
| 既有 `shared/Popover`（自研定位引擎） | 弹层定位（视口钳制 / 翻转 / 嵌套栈 / scroll 跟随） | — | 已计入 | 行为与定位已由 `popoverPosition.test.ts` + R10 不变量测试钉住；列为 P1 可选迁移 Radix Popover（需保留嵌套点外关闭语义） |

**API 与 token 约定**
- 组件只从 `src/design/uiKit.ts`（`UI_BUTTON` / `UI_INPUT` / `UI_BADGE` / `UI_TOOLTIP` / `UI_DIALOG` / `UI_TABS` /
  `UI_PROGRESS` / `UI_TYPOGRAPHY` / `UI_FOCUS`）取类名，不散写 `h-6 px-2 rounded-md` 组合。
- 尺寸两档语义：`sm`（工具条：桌面 28px / 手机 44px 触控热区）、`xs`（卡片内：桌面 24px / 手机 32px）、`md`（常规）。
- 变体：`primary`（品牌强调）、`secondary`（描边）、`ghost`（hover 出底色）、`danger`（语义危险色）。
- focus 统一 `focus-visible:ring-1 ring-accent/40`；disabled 统一 `opacity-40 cursor-not-allowed`；loading 用
  `Button loading`（aria-busy + spinner）；`invalid` 输入框走 `border-status-danger`。
- 组件出口：`src/components/ui/index.ts`（新代码按需直接 import 具体文件，避免 barrel 把懒加载依赖拉进首屏）。

## 1. 组件清单（盘点）

> 「复用」= 被多少文件引用（`grep -l`，排除测试）；「状态」= 本轮统一进度。

### 1.1 按钮 / 输入 / 选择 / 表单控件

| 组件 | 现况 | 复用 | 重复实现 | Token | 建议基座 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| 按钮（主/次/幽灵/危险/图标） | 手写 333 处 `<button>`，尺寸/圆角/hover 散写 | 全站 | 是（多种 h-6/h-7/h-8 组合） | 部分 | `ui/Button` | ✅ 基座落地；看板卡片按钮 + 图谱工具条已用；其余按 P1 批次迁移 |
| 输入框 `Input` | `CONTROL_TOKENS.field` 多处在用；`ui/Input` 新增 | 10+ | 是（局部手写） | 是 | `ui/Input` | ✅ 基座落地；`ui/Input` 供新表单；旧 `CONTROL_TOKENS.field` 保留等价 |
| 文本域 `Textarea` | 散写（笔记编辑器 / 表单） | 5+ | 是 | 部分 | `ui/Textarea` | 基座已提供；笔记编辑器保留专用（等宽源码 + 同步滚动） |
| 下拉选择 `Select` | 原生 `<select>` 少量 + `FilterSelect/SortSelect`（Popover 基座） | 17 / 12 | 是（两套下拉） | 是 | `ui/DropdownMenu`（Radix，待加）或统一 Popover 菜单 | 待统一 P1 |
| 搜索框 | `shared/SearchInput`（胶囊字段 + 清除 + 计数播报） | 15 | 否（已共享） | 是 | 保留 | ✅ 已统一（R9） |
| 复选框 | `shared/ObjectCheckbox`（自研 checkbox 视觉 + 热区） | 7 | 否 | 是 | 保留（可换 Radix Checkbox 内部） | ✅ 已共享（R9）；Radix 化 P2 |
| 开关 Switch | 设置页手写 toggle | 2 | 是（小） | 部分 | `ui/Switch`（Radix Switch，待加） | 待统一 P2 |
| Slider / 日期选择 | 原生 `<input type=date>` / 少量按钮组 | 4 | 否 | 部分 | 原生（日期）/ Radix Slider（如需） | 保留 |
| 标签 chip / 徽章 | `TagChips` / `TagRow` / `CategoryChip` / `MetaChip` / `StatusBadge` / `StatusCell` | 9 / 7 / 7 / 17 / 19 / 11 | 部分（Badge 类样式重复） | 是 | `ui/Badge` + 既有专用 chip | ✅ 专用 chip 已共享；`ui/Badge` 供新场景 |
| 头像 | 联系人卡片内联圆底 + `User` 图标 | 2 | 小 | 部分 | `ui/Avatar`（待抽） | 待统一 P2 |
| 分割线 / 卡片 / 列表项 / Panel / Section | `SectionGroup`（折叠区）、`DetailScaffold`（面板） | 7 / 10 | 部分 | 是 | 保留 + `ui/Divider`（待加） | 已共享主要结构；细节 P2 |
| 表格 / 看板 / 卡片 / 图谱 | 见 data-view-components.md | — | — | 是 | `ObjectTable` / **`Board`** / **`CardView`** / Cytoscape | ✅ 本轮 |
| 平台日历 | `calendar/Calendar` + `WeekGrid` | 2 | 否 | 是 | 保留自研（性能已实测） | 保留；FullCalendar 评估见 data-view-components §3 |
| 表单字段编辑器 | `SchemaFieldEditor` / `SchemaPayloadForm` / `NotePropertiesEditor` | 3 / 3 / 2 | 部分 | 是 | `ui/Input` + `ui/Select` 组合 | P1 随 Input/Select 迁移 |

### 1.2 弹层 / 对话框 / 导航 / 反馈

| 组件 | 现况 | 复用 | 重复实现 | Token | 建议基座 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| 弹层 Popover | `shared/Popover`（portal + fixed + 翻转 + 嵌套栈） | 13 | 否（已共享基座） | 是 | 保留（可选 Radix Popover，P1） | ✅ 已统一（R10） |
| Tooltip | 原生 `title=` 约 246 处（键盘不可达） | — | 是（无统一实现） | — | `ui/Tooltip`（Radix） | ✅ 基座 + 图谱工具条迁移；其余分批替换 `title=` |
| Dialog / Confirm | 8 处手写 `role="dialog" aria-modal` + `useFocusTrap`（`ObjectFormModal`、`CameraCaptureModal`、`MediaLightbox`、`DocPreviewModal`、`ArticleInfoPanel`、`MobileMorePage`、`App` 元数据抽屉、`ShortcutHelp`） | 8 | 是（焦点陷阱/遮罩/Esc 各自实现） | 部分 | `ui/Dialog`（Radix Dialog） | ✅ 基座 + `ShortcutHelp` 迁移；其余 P1（保持 data-* 钩子与内容不变） |
| Drawer / Sheet | `MobileMorePage`（手写 bottom sheet）、`ObjectMetaPanel` 抽屉 | 4 | 部分 | 是 | `ui/Dialog`（side variant，P1） | 待统一 P1 |
| Tabs | `ViewSwitcher`（role=tablist 手写 roving） | 17 | 否 | 是 | `ui/Tabs`（Radix Tabs） | ✅ 基座；旧组件保留（测试已钉住），新分区用 `ui/Tabs`，P1 替换 |
| Toast | `shared/Toast` + `toastState`（含单测） | 7 | 否 | 是 | 保留（Radix Toast 需重写状态机，收益低） | ✅ 已共享 |
| 空态 | `shared/EmptyState` | 14 | 否 | 是 | 保留 | ✅ 已统一 |
| 加载骨架 | 少量 `animate-pulse` 手写（图谱 loading、表格内） | 4 | 是 | 部分 | `ui/Skeleton`（待加，`DATA_CARD_GRID.skeleton` 已备 token） | 待统一 P2 |
| 分页 | 无（列表全量/分批） | — | — | — | 不分页，走虚拟滚动/显示更多（data-view §1.4） | 策略已定 |
| 进度条 | `ui/Progress`（原生 role=progressbar） | 看板子任务 | 是（旧 span 手写） | 是 | `ui/Progress` | ✅ 本轮统一（TodoBoardCard） |
| Kbd | 内联 `<kbd>`（ShortcutHelp / 命令提示） | 3 | 是（小） | 部分 | `ui/Kbd`（待加） | 待统一 P2 |
| 复制按钮 | 少量手写（详情 ID / 链接） | 3 | 是（小） | 部分 | `ui/CopyButton`（待加） | 待统一 P2 |
| 筛选面板 / 工具条 | `shared/ListTools` + `FilterSelect` + `SortSelect` | 14 | 否 | 是 | 保留 + `ui/Select`/`ui/DropdownMenu` | ✅ 已共享（R5/R9） |
| 分段控件 | `ViewSwitcher` + 图谱工具条 `GraphToolbarSegment` | 17 + 1 | 是（图谱自写分段） | 是 | `ui/Tabs`（Radix） | 图谱分段待迁移（P1） |

### 1.3 输入增强 / composer / 专用控件

| 组件 | 现况 | 复用 | Token | 状态 |
| --- | --- | --- | --- | --- |
| Composer（type/object 作用域） | `shared/ScopeComposer` + `features/CaptureComposer`（@引用镜像层） | 4 | 是 | ✅ 已共享（并行 worker 范围，未动） |
| 作用域选择 / @提及 popover | `ScopeSelector` / `ScopeTargetSelector` / `ObjectMentionPopover`（Popover 基座） | 4 | 是 | ✅ 已共享（R10 portal 化） |
| 推荐 chip | 首页快捷指令 chips | 1 | 是 | 保留；`ui/Badge` 可用于新 chip |
| 文件拖拽区 | `CameraCaptureModal`/composer 内联 | 2 | 部分 | P2 |
| 颜色选择（图谱 theme） | theme 由哈希自动着色，无手选控件 | — | — | 不适用 |
| 图标 | `lucide-react` 统一 | 全站 | 是 | ✅ 已统一 |
| 字体 / 排版 | 见 typography.md | — | 是 | ✅ R12 已统一 |

## 2. 本轮已统一（R12）

1. **Typography**：新阶梯 `12 / 13 / 15 / 16 / 16reading / 17section / 22display / 28hero`（见 typography.md），
   `--text-reading` / `--text-section` 新 token；笔记/剪藏长文 16px / 1.75，阅读列 `max-w-[72ch]`（实测 727px）。
2. **看板 / 卡片 / 图谱**：共享 `Board`（dnd-kit）+ `CardView` + Cytoscape 图谱（见 data-view-components.md）。
3. **`src/components/ui/` 基座**：`Button` / `Input` / `Textarea` / `Badge` / `Progress` / `Tooltip` / `Dialog` / `Tabs`
   + `src/design/uiKit.ts` token 源。
4. **已迁移调用点**：看板卡片操作按钮（`Button`）、看板子任务进度（`Progress`）、图谱工具条（`Tooltip` × 4）、
   `ShortcutHelp`（`Dialog`，Radix 焦点陷阱 + Esc，懒加载）。
5. **依赖**：`@radix-ui/react-tooltip` / `react-dialog` / `react-tabs`（MIT），全部在 `vendor-radix` 懒加载分组，
   **首屏 gzip 0 增量**；首屏总 JS gzip +4.0%（看板 dnd-kit 等，见 data-view-components §2）。

## 3. 后续批次（按收益/风险排序）

| 批次 | 内容 | 预期收益 | 风险 |
| --- | --- | --- | --- |
| **P1-a** | 8 处手写 Dialog → `ui/Dialog`（先 `DocPreviewModal`、`CameraCaptureModal`、`MediaLightbox`、`ArticleInfoPanel`、`MobileMorePage`） | 焦点陷阱/aria/Esc 一处实现，删 ~200 行 | 中（逐个保留 data-* 钩子与触发方式） |
| **P1-b** | `ui/DropdownMenu`（Radix）统一 `FilterSelect` / `SortSelect` 菜单项 + `ui/Select` 表单下拉 | 键盘方向键/typeahead/aria | 中（`Popover` 定位测试需同步） |
| **P1-c** | 原生 `title=` → `ui/Tooltip`（优先图标按钮，~40 处高频） | 键盘可达 + 样式统一 | 低 |
| **P1-d** | `ObjectFormModal`（最大表单弹窗）→ `ui/Dialog` + `ui/Input/Textarea` | 表单控件一致性 | 中高 |
| **P2** | `ui/Skeleton` / `ui/Kbd` / `ui/Avatar` / `ui/CopyButton` / `ui/Divider`；移动端 `CompactRowList`；`MediaView` 复用 `CardView`；`ViewSwitcher` → `ui/Tabs`；`ObjectCheckbox` → Radix Checkbox 内部 | 减少重复 + a11y | 低-中 |

约束：每批独立可编译可上线，保留既有 `data-*` QA 钩子与行为测试；新增基座依赖继续走 `vendor-radix` 懒加载分组，首屏体积不增。
