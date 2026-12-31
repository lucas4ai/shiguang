# 拾光 · 全对象 UI 重构设计契约（阶段 0）

> 适用范围：`lucas4ai/笔记对象优化` 分支，后续 6 个对象（todo / note / media / idea / task / clip）的并行 UI 重构。
> 本文件是共享层与对象专属层之间的唯一接口约定；**共享层与 `src/App.tsx` 导航骨架不允许被对象 worker 修改**。

---

## 1. 设计基调与零依赖约束

- 沿用 `src/index.css` 中的 `--sg-*` CSS 变量（浅/深主题自动切换），扩展了 `--sg-status-{neutral,info,success,warning,danger,muted}` 与对应的 Tailwind `@theme` 颜色角色。
- 沿用 `src/utils/typography.ts` 的 `TYPE_SCALE`，由 `src/design/designTokens.ts` 的 `DESIGN_TYPE_SCALE` 统一扩展。
- 动效基调：**340ms `cubic-bezier(0.16, 1, 0.3, 1)` expo-out**；下划线滑动指示沿用 `UnderlineTabBar` 的 `.sg-tab-indicator`（210ms expo-out）；所有动画遵守 `prefers-reduced-motion`。
- **零新依赖**：仅使用 React 19、Tailwind CSS 4、现有 `lucide-react` 图标与 `@shiguang/core`。
- 元数据克制：状态用「小色点 + 文字」，标签用 `#tag` 纯文本行，避免彩色胶囊堆叠。

---

## 2. 共享层清单与导入路径

### 2.1 设计令牌与通用 Hook（`src/design/`）

| 模块 | 导入路径 | 核心导出 |
| --- | --- | --- |
| 设计令牌 | `../../design/designTokens` 或 `../../design` | `DESIGN_TYPE_SCALE`、`SPACING`、`RADIUS`、`BORDER`、`COLOR_SEMANTICS`、`STATUS_TONE_CLASS`、`MOTION`、`DESIGN_TOKENS`、`StatusTone` |
| 状态语义 | `../../design/statusSemantics` 或 `../../design` | `STATUS_SEMANTICS`、`STATUS_FIELD_BY_SPEC`、`resolveStatus(specUrn, status)`、`getObjectStatus(obj)` |
| 多视图 Hook | `../../design/useObjectView` 或 `../../design` | `useObjectView(specUrn, views)`、`readObjectView`、`getObjectViewStorageKey`、`ObjectViewOption<Id>` |

### 2.2 共享组件（`src/components/shared/`）

统一 barrel 导入：`import { ... } from '../components/shared';`（按实际层级调整相对路径）。

| 组件 | 文件 | Props（摘要） | 用途 |
| --- | --- | --- | --- |
| `ViewSwitcher` | `ViewSwitcher.tsx` | `views: readonly ObjectViewOption<Id>[]`, `activeId`, `onChange`, `ariaLabel`, `rightSlot?` | 每个对象自定义视图列表；下划线滑动指示 + 键盘左右/Home/End 导航；建议配合 `useObjectView` |
| `ObjectPageHeader` | `ObjectPageHeader.tsx` | `icon?`, `title`, `description?`, `actions?`, `meta?`, `className?` | 图标 + 标题 + 描述 + 右侧操作槽，统一页面头部 |
| `MetaChip` | `MetaChip.tsx` | `icon?`, `children`, `label?`, `title?`, `tone?: 'default'\|'accent'\|'muted'`, `onClick?` | 安静行内元数据（日期、计数、优先级、分类） |
| `TagRow` | `TagRow.tsx` | `tags: string[]`, `max?`, `onSelect?`, `ariaLabel?`, `emptyText?` | 克制 `#tag` 行；超出 `max` 折叠为 `+N` |
| `EmptyState` | `EmptyState.tsx` | `icon?`, `title`, `description?`, `action?`, `compact?` | 统一空状态 / 筛选无结果状态（`role="status"`） |
| `StatusBadge` | `StatusBadge.tsx` | `specUrn?`, `status?`, `label?`, `tone?`, `dot?` | 语义色点 + 文字；从 `STATUS_SEMANTICS` 自动解析标签与色阶 |
| `SectionGroup` | `SectionGroup.tsx` | `title`, `count?`, `defaultOpen?`, `open?`, `onOpenChange?`, `icon?`, `rightSlot?`, `children` | 可折叠分组（待办时间分组、笔记分类、视觉时间线等）；`aria-expanded` / `aria-controls` + 340ms 网格折叠 |
| `ObjectTimeline` / `TimelineGranularityControl` | `ObjectTimeline.tsx` | `groups: TimelineGroup<T>[]`, `getItemKey`, `renderItem`, `layout?: 'row'\|'column'`, `className?` / `value`, `onChange`, `label?` | 共享「时间线」视图（Item 106）：粘性日期分组头 + 组内横排（视觉）/ 纵排（笔记流）+ 年/月/日粒度控件；分组/时间标签走 `src/utils/timelineUtils.ts`，视觉与笔记同一口径 |
| `ScopeSelector` | `ScopeSelector.tsx` | `value: string[]`, `onChange`, `disabled?` | 首页范围多选（空数组 = 全部），供 `ScopeComposer` 注入 |
| `ScopeComposer` | `ScopeComposer.tsx` | `scope`, `onSubmit`, `submitting?`, `autoTriage?`, `active?`, `scopeLabel?`, `placeholder?` | 底部作用域输入框（见第 4 节） |
| 作用域动作注册表 | `scopeActions.ts` | `registerScopeActionHandler`、`runScopeActionHandlers`、`ScopeActionContext`、`ScopeActionHandler`、`ScopeActionResult`、`buildScopeHint`、`filterTriageItemsByScope`、`mergeObjectScopedPayload`、`parseLocalObjectCommand` | 各对象注册专属命令处理 + 共享通用路径 |

> 所有组件均支持浅/深主题，交互元素具备 `aria-label` / `aria-expanded` / `aria-pressed` / `focus-visible` 焦点环；`SectionGroup` 与 `MetaChip` 的按钮态提供键盘可达性。

---

## 3. 多视图通用框架

每个对象允许多个视图，由各对象 worker 提供具体视图实现；状态持久化与切换动画由共享层负责：

```tsx
import { LayoutGrid, List, CalendarDays } from 'lucide-react';
import { useObjectView, type ObjectViewOption } from '../../design';
import { ViewSwitcher } from '../../components/shared';
import { MOTION } from '../../design';

const VIEWS: readonly ObjectViewOption<'list' | 'board' | 'calendar'>[] = [
  { id: 'list', label: '列表', icon: List },
  { id: 'board', label: '看板', icon: LayoutGrid },
  { id: 'calendar', label: '日历', icon: CalendarDays },
];

const { viewId, setViewId, animationKey } = useObjectView(SPEC_URNS.TODO, VIEWS);

return (
  <>
    <ViewSwitcher views={VIEWS} activeId={viewId} onChange={setViewId} ariaLabel="待办视图切换" />
    <div key={animationKey} className={MOTION.viewEnterClass}>
      {/* 按 viewId 渲染对应视图 */}
    </div>
  </>
);
```

- **持久化键**：`shiguang_view_<specUrn>`，例如 `shiguang_view_urn:shiguang:object:todo:1`。读取时校验视图 id 是否仍在 `views` 中，失效则回退到第一个可用视图。
- **切换动画**：`animationKey = "<specUrn>::<viewId>"`，绑定到 `MOTION.viewEnterClass`（`sg-object-view-enter`，340ms expo-out）。
- 各对象建议视图见第 7 节；现有笔记视图 `src/features/NotesView.tsx`（卡片 / 列表 / 表格）已是该模式的参考实现，后续可迁移到共享 `ViewSwitcher` 与 `useObjectView`，但**阶段 0 不改动笔记优化成果**。

---

## 4. 底部作用域输入框（ScopeComposer）

### 4.1 统一接口

```ts
export interface ScopeComposerScope {
  kind: 'home' | 'type' | 'object';
  specUrn?: string;   // kind='type' / 'object' 时必填
  objectId?: string;  // kind='object' 时必填
}

export interface ScopeComposerExtras {
  blobs?: BlobRecord[];
  modality?: Modality;
  localOnly?: boolean;
  runTriage?: boolean;
  selectedSpecUrns?: string[]; // 仅 home；空数组 = 全部
}

<ScopeComposer
  scope={{ kind: 'type', specUrn: SPEC_URNS.TODO }}
  onSubmit={(text, scope, extras) => handleScopeSubmit(text, scope, extras)}
/>
// onSubmit 兼容二参形式 (text, scope)；extras 为可选第三参。
```

### 4.2 三处接入点（均已在 `src/App.tsx` 接线）

| 页面 | scope | 行为 |
| --- | --- | --- |
| 首页 / 记录页 `capture` | `{ kind: 'home' }` | 复用 `CaptureComposer` 输入面 + 注入 `ScopeSelector`：**默认「全部」**，可不选（=全部）或多选对象类型；输入针对所选范围分流写入 |
| 对象列表页（待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 自定义） | `{ kind: 'type', specUrn }` | 底部轻量输入框，**默认范围为该对象类型（可切换）**：`ScopeTargetSelector` 可切到其他类型、或「全部对象（自由输入）」；不操作时行为与默认一致（自然语言如「把车辆保养改到明天」「新建 明天下午3点 开会」或快速新建均针对该类型的所有对象） |
| 具体对象详情页 | `{ kind: 'object', specUrn, objectId }` | 底部轻量输入框，**默认目标为当前对象（可切换）且允许跨对象**：`ScopeTargetSelector` 可切到同 spec 的其他 live 对象（`objectId` 变化）、其他类型，或「全部对象（自由输入）」（`kind: 'home'`，不再绑对象、允许 AI 自由分流 / 新建）；不操作时追加备注、改状态、加子任务、补内容等只作用于默认对象；用户明确提到其他对象/跨对象关系时，AI 可输出其他 spec 的 items 或命中候选 `object_id` 的 items 同时处理 |

**默认目标 ≠ 硬锁定**（owner：「解锁一下对话时候的对象，不是锁定而是默认值，也可以切换到其他对象」/「输入内容可能跟其他对象有关系，可以跨对象处理」）：
- 选择器状态由 `ScopeComposer` 内部保存（`scopeOverride` 绑定页面默认 scope key，切页 / 换对象自动回到新的默认值）；切换后传给 `onSubmit` 的 `scope`、展示标签、title、placeholder、`buildScopeHint` 文案与快捷推荐均随之变化。
- `scope.kind === 'object'` 时 `buildScopeContext` 以 `scope.objectId` 解析 `ctx.target`（`resolveScopeTarget`，未带 id 才回退当前详情对象），`runAITriageForRaw` 的 `targetObjectId` 同样取 `scope.objectId`；切为 `type` / `home` 时不走 `targetObjectId` 分支，正常允许新建 / 分流。
- 提示词措辞：`object` 作用域为【默认目标对象】（明确默认优先处理当前对象，但用户明确提到其他对象/跨对象关系/新建另一类对象时可以跨对象输出 items/relations；只改用户确实提到的对象，不无依据改动其他对象，也不重复创建已有对象）、`type` 作用域为【默认范围】（旧文案【作用域锁定】已废止）。
- **object 作用域的 AI 输出约束**：`resolveAllowedSpecUrns` 放开为全部已注册 spec（`filterTriageItemsByScope` 不再硬丢其他 spec）；`buildCandidateBlock` 同样注入【候选对象】（含全部 live 对象，默认目标标 `（默认目标）`）供 `object_id` 命中；`targetObjectId` 分支中：同 spec 且无独立 `object_id` 的 items 仍按原逻辑合并到默认目标，`object_id` 在白名单（候选 ∪ target）的 items 更新对应对象，其他 spec / 同 spec 明确新建的 items 走正常新建路径（`routeCapture` / `applySpecCreationDefaults`）；`affectedIds` / outputs 汇总所有 touched 对象。
- 不越界原则仍成立：AI 只能更新/新建用户明确提到的对象；未提及的已有对象不修改；人工锁 `field_locks` 与 C5 合并/删除/转类型两段式不变。

视觉一致性：type/object 页使用轻量圆角卡片（`bg-surface/95 backdrop-blur-md border-line` + `ScopeTargetSelector` 目标徽标 + 单行输入 + 附件按钮 + `ArrowUp` 提交按钮），**`Enter` 提交 / `Shift+Enter` 换行 / `⌘·Ctrl+Enter` 保留兼容**且屏蔽中文输入法合成期；各对象 pane 的 composer 为 `shrink-0` 固定底部。首页复用 `CaptureComposer` 的既有输入样式（含拖拽/拍摄/语音）与 `aiSettings`。

### 4.2.1 输入框前置快捷推荐（suggestion chips）

**位置**：chips 渲染在输入框（`.sg-composer-shell`）**外部上方、紧贴其顶部边缘**（`CaptureComposer` 外层 `.sg-composer-stack` 内，`[data-composer-suggestions]` 是 `.sg-composer-shell` 的前一个兄弟，不叠在输入框内部；`mb-1.5` 与顶部圆角对齐）。`full`（首页）与 `bottom`（类型页/详情页）两种变体一致。

数据来源是纯函数 `src/utils/composerSuggestions.ts`：`getComposerSuggestions(scope, specUrn?, target?) → { label, template }[]`（2–4 个；`label` ≤ 8 字，`template` 为写入输入框的指令模板）。

| 作用域 | 推荐（按 spec / 状态差异化） |
| --- | --- |
| 首页 `home` | 记一笔账单 / 明天提醒我 / 新建日程 / 整理成笔记 |
| 类型页 `type` | todo 加子任务·改截止日；bill 标记已付·到期提醒；event 加参与者·设提醒；contact 记生日·记电话；note 加摘要·追加备注；idea 推进成熟度；task 设为进行中；clip 加摘录；media 记 OCR；自定义对象 新增记录 |
| 详情页 `object` | 与当前对象可执行的确定性命令对齐：bill 标记已付 / 改金额 / 到期提醒（已付时改为改金额 / 追加备注 / 取消订阅）；todo 标记完成 / 加子任务 / 追加备注（已完成时重新打开）；event 标记已完成·进行中·取消日程；contact 记生日 / 记电话；idea 推进成熟度 / 追加想法 / 孵化笔记；task 标记完成 / 追加日志 / 授权执行；clip 加摘录 / 标记已回看；note 追加备注 / 转成待办 / 转成灵感 |

- 点击 chip **只把模板写入输入框并聚焦**（`applyComposerSuggestion`：空输入则替换，非空则空格追接；模板以「：」结尾时光标落在冒号后），**不自动提交**，用户可继续编辑再发送。
- 样式克制（R10 去框弱化 → R12 轻量升级）：**推荐区容器不得有描边 / 卡片底色 / 圆角卡片观感**（外层永远不做卡片块）；每个 chip 是「发丝线小胶囊」——1px `border-line` hairline + 既有档位 `rounded-lg`（12px），**无常驻底色**，hover / focus-visible 才出现 `bg-surface` 轻填充 + `border-line-strong` 描边加深（`transition-colors`，无位移 / 缩放动画，也不用 `transition: all`）；chip 左侧 6px 语义小圆点（`rounded-full bg-current`，颜色走 `suggestionAccentClass(icon)`，与 `GlobalCalendarView` 的 `SPEC_CALENDAR_VISUAL[*].accent` 同一对象色板；没有专属对象语义的动作回落 `text-ink-muted`），不放彩色描边 icon 盒；文案维持既有最小档 `text-meta`（12/16）+ `font-normal`（400），用 `splitSuggestionSentence` 按全角冒号拆两段做双色调层级（指令标签 `text-ink-secondary` + 说明 `text-ink-muted`），`head + tail` 与原句逐字符相等；首项不做主按钮式高亮。`full` 变体桌面可换行（首页 896px 列下一行排开）、`bottom` 变体单行横向滚动（隐藏滚动条），不撑破 composer 高度；移动端保持 R9 的 32px 视觉 + 44px 热区（R12 chip 带 1px 边框后 `::before` 外扩改 7px、容器 padding/margin 同步 ±7px，热区实数仍为 44px）；`search` 作用域不给推荐。
- `data-composer-suggestions` / `data-suggestion`（chip 文案）/ `data-suggestion-template` / `data-suggestion-primary` / `data-suggestion-icon` / `data-suggestion-dot` 供单测与浏览器验证使用。

### 4.4 布局铁律（唯一权威）

布局原则是「**页面骨架固定，只有内容区滚动**」：

```
视口 (h-screen overflow-hidden)
├─ 侧边栏 ProgressiveSidebar（文档流，悬停就地变宽；底部工具区含深浅色主题切换，R3）
└─ 主列 flex-col（**无 App 顶部条**，R3：原「图标+标题+主题切换」条已移除，
   页面标题由各视图 ObjectPageHeader / DetailScaffold 单一承担，双对象名消除）
   └─ main（视图类型二选一：见 4.4.2）
      ├─ 关键信息区（返回栏 / 标题 / 操作栏）—— 固定
      ├─ 内容区 flex-1 min-h-0 overflow-y-auto —— **唯一滚动容器**
      └─ 底部 ScopeComposer —— shrink-0 固定，不参与滚动
```

1. **除整页滚动型视图（设置 / 历史 / 全部对象 / 全 app 日历）外，关键信息区（页头、返回栏、标题栏、操作栏）不得随内容滚走**。详情页（ObjectWorkspace）的「返回X」栏 + 标题必须固定，只有正文 / 字段表单区域滚动。
1a. **App 顶部条已删除（对象 UI 反馈 R3）**：原桌面 sticky header（nav 图标+标题+计数 badge+主题按钮）整体移除——对象名在顶栏与页头双重出现即 owner 指出的「双对象名」；主题切换固定在 `ProgressiveSidebar` 底部工具区（`data-theme-toggle-sidebar`）。手机端（<md）保留顶栏作为唯一标题来源（`ObjectPageHeader mobileToolbar` 模式依赖它）。
2. **底部 composer（type / object 作用域）永远是 flex 列的 `shrink-0` 成员**，不是 sticky，不用 `pb-28` 补白：数据区滚动时它几何不动，且必须完整落在视口底部（底边 ≤ 视口高度 - 内边距）。
3. **滚动容器归属（每类视图固定）**：

| 视图 | 滚动容器 | 说明 |
| --- | --- | --- |
| 首页 `capture` | **不滚动** | 一页呈现；`main` 为 `flex flex-col overflow-hidden`。输入列（`max-w-4xl mx-auto`，R12 从 672px 放宽到 896px，用宽度换高度）子项 `shrink-0`，空态时列在视口内垂直居中（`justify-center`），三秒面板有事实时列从顶部排布（`justify-start`），两种状态下 composer 都是**列的最后成员、不 sticky、不被裁**（D1，见 [`frontend/grill-log.md`](frontend/grill-log.md) Q11）；「今天要处理的」桌面双列网格（R1，一行两条） |
| **全 app 日历 `calendar`（R5 / Item 118 / Item 124 / Item 125 / Item 128）** | **桌面一屏不滚动**（`main overflow-hidden`，仅右侧面板列表内部滚动）；手机 `main` 整页滚动 | 无 composer；整合全部对象（日程 / 待办截止 / 账单到期 / 联系人生日纪念日 / 提醒），每条带所属对象 icon 与对象色；月 / 周两档；**唯一日历入口**（各对象内部不再提供日历视图）。Item 118：左主右辅让位舞台 + 月历边界卡（顶部工具栏 + 月历 + 320px 当日详情面板），日期格只放「休/班角标 + 日期数字 + 农历/节日 + 对象图标」；Item 124：右侧面板**默认不展开、点击日期 / 类型图标才滑出**，选中日期用**圆形标识**（日期数字 28px 实心 accent 圆）；Item 125（含 Owner 验收方案 A 二次修订）：**移除右上角对象图例排**（右侧只留统计计数）、留白与边界（卡内 12px / 格内 6-4px / 格子间距 4px）、面板展开**让位收缩**（槽位 0↔320px+12px，网格等比收缩 → **7 列全部可见、零遮挡**、无横向滚动、不换行；关闭恢复原宽；窄格按实测宽度收纳图标 + 角标进布局流 + 隐藏农历）、矮/窄视口不重叠（图标行布局成员 + 阈值隐藏）、数字档位 18/600 起；**Item 128**：舞台限宽 1120 居中（MD）且**高度由内容决定**（5/6 行同格高 120，卡 684/808）、图标行加高到 24px（图标 16px）、右侧面板**外壳与对象侧栏统一**（`DetailScaffold` 44px 顶栏 + `DetailPanelBody/Section` + 共享宽度 `--sg-detail-drawer-w` 默认 400px / 拖拽调宽）。详见 §12.6 / `docs/design/design.md` §10.10 / §10.11 |
| 对象类型页（todo / note / media / idea / task / clip / bill / 自定义） | 数据区（`flex-1 min-h-0 overflow-y-auto`） | 页头固定 + 数据区内部滚动 + composer 固定在底部（`shrink-0`）；列表视图统一多列表格（R4/R6/R7/R10，共享 `ObjectTable`，手机降级卡片行） |
| 对象详情页（ObjectWorkspace，note / bill / 自定义对象） | `DetailScaffold` 内容区 | 返回栏 + 操作条固定 + 内容区内部滚动 + composer 固定在底部（object 作用域） |
| 详情页（media / idea / task / clip 专属视图内嵌） | `DetailScaffold` 内容区 | 同上；详情仍由专属视图渲染，composer 由 pane 底部提供 |
| 全部对象 `objects` | **`main` 级整页滚动** | 无 composer；`main` 是滚动容器，内容自然流动 |
| 检索页 `search` | **`main` 级整页滚动** | 保留 search 作用域 composer（底部吸附），不另加固定层；页内标题 / 输入框 / 类型筛选条（scope bar）**常驻同址**，空态（推荐内容）与结果态只切换输入框下方区域且共用 `max-w-3xl` 锚点（禁止用 `hasQuery` 条件挂载标题或筛选条——owner 反馈的「检索时检索框跳到最顶部」回归，源码不变量见 `src/utils/searchStableView.test.ts`） |
| 历史页 `history` | **`main` 级整页滚动** | 无 composer（输入在此页无意义，避免布局冗余） |
| 设置页 `settings` | **`main` 级整页滚动** | 无 composer（同上） |

4. **布局不变量（防回归硬检查）：**
   - 根容器 `h-screen overflow-hidden`；内容列逐段 `min-h-0`（否则 flex item 的 `min-height: auto` 会被高内容顶出视口，导致双滚动条 / composer 被剪）。
   - 详情页只有一个滚动容器：`DetailScaffold` 自己的内容区（`min-h-0 flex-1 overflow-y-auto`）。宿主 pane 在详情态**不得**再包一层滚动 div（P2-1 已把 App 的三条详情分支改成 `min-h-0 flex-1 overflow-y-auto > 内边距 div`，内边距 div 不滚动）。
   - **详情侧边栏宽度（Item 109）**：唯一来源 `--sg-detail-drawer-w`（默认 400px）；抽屉面板与日历侧栏 `max-w-[var(--sg-detail-drawer-w)]`、主内容区让位 `padding-right: var(--sg-detail-drawer-w)` 共用同一变量（拖拽时实时改写 `:root`），不得在组件里重新写死像素宽度；宽度模型（320–640px、两列阈值 520px（Item 133 §23.5；默认 400 单列 label 左置，<520 单列 ≥520 两列）、持久化键）见 `src/utils/detailPanelWidth.ts`。**Item 140（design.md §23.2）**：主区让位仅 `@media (min-width: 1280px)` 生效；`≤1279px` 抽屉为**浮层覆盖**（不压缩主区，带 14% 遮罩 + 左侧 hairline + popover 投影，宽度 `min(var(--sg-detail-drawer-w), 40vw)` 夹持；1024×640 主区保持 960 可用宽）。
   - 详情页 `Esc` = 退回列表，并把焦点归还 `data-object-row="<objectId>"` 那一行（`src/utils/detailFocus.ts`）；弹层 `role="dialog"` 打开时 `Esc` 归弹层。
   - `main` 的溢出策略由视图类型决定：`capture` / 所有对象页 `overflow-hidden`（固定骨架）；`objects` / `search` / `history` / `settings` `overflow-y-auto`（整页滚动）。
   - KeepAlivePane 统一 `flex flex-col`（`.sg-view-pane:not([hidden])`）且 `flex-1 min-h-0`，内部内容才能被限制在一屏内。
   - 已删除的遗留规则：`.sg-main-grid`（旧 `min-height: calc(100vh - 56px)` 网格）与 `--sg-composer-space`（旧 sticky 补白），不要再加回来。
   - `ScopeComposer` 的 type/object variant 不自带 `sticky` / `fixed`；`search` variant 例外（`fixed bottom-3`，因为检索页是 `main` 级滚动）。
   - **完成反馈短条（`CompletionFeedbackLayer`）**：底部居中 `fixed`、不参与布局流，位置按当前可见底部固定件（`[data-scope-kind]` composer / `[data-result-dock]` / `[data-mobile-tabbar]`）顶部动态避让（不遮输入框与固定工具条）；4s 自动消失、悬浮/聚焦暂停、Esc 关闭；z-index 低于 ToastHost；`prefers-reduced-motion` 与设置页「动效与庆祝」关闭时停用动效（见 [`design/ui-feedback-acceptance.md`](design/ui-feedback-acceptance.md)）。
   - **时间线粘性分组头（Item 106）**：`ObjectTimeline` 的分组头位于 `[data-object-content]` 内容滚动容器内，必须是 `sticky top-0 z-[5]`——不得加 `top-14` 等向下偏移（会把分组头推到首行内容上，遮挡第一张卡片顶边）；分组头 `mb-2` 保证首条内容顶边完整可见，滚动时分组头吸顶在内容区顶边并靠 `bg-canvas/95` 遮挡下方内容。
- **浮层（popover）铁律（R10，owner 第八轮反馈）**：所有弹出层（表头列配置、筛选/排序面板、作用域选择、`@` 引用、日历格子类型预览弹层、移动端菜单等）必须走共享 `Popover`（portal 到 `document.body` + `position: fixed`，位置由 `computePopoverPosition` 计算：视口钳制 / 贴底自动上翻 / 空间不足限高内部滚动 / 滚动与 resize 跟随）。**禁止**在 `overflow-hidden` 容器（如 `ObjectTable` 圆角表格）或滚动数据区里用 `absolute top-full` / `bottom-full` 把弹层贴在父容器上（数据 0/1 行时容器很矮，弹层会被裁掉）。圆角裁剪只裁表格本体，不裁弹层。
5. **移动端（< 1024px）**：抽屉导航 `fixed inset-0 z-50`；页面内不出现横向溢出，composer 不被键盘或底部安全区遮挡（`flex-col` 下自然堆叠即可）。键盘态按 ADR-020：app shell `height: 100dvh` 不重排，`padding-bottom: var(--keyboard-inset, 0px)` 220ms 过渡，聚焦 reveal 只滚焦点所在内容滚动容器（不碰 window / 不 translate / 不 `scrollTo`）；chips 不再因键盘隐藏。
   - **R14–R17 手机必备件（<768px）**：底部 `MobileTabBar`（`md:hidden`，**记录 / 检索 / 日历 / 对象** 4 项，Owner 2026-12-29 定稿，均为 `shrink-0` 主列最后成员；「对象」进入对象类型总览页：对象类型 + 待确认收件箱 + 历史 / 回收站 / 设置 / 快捷键，桌面端对象浏览器保持不变；进入对象类型页时「对象」Tab 位置**显示当前对象名与图标**并保持高亮，回总览/工具页恢复「对象」；Tab Bar 40px 高 + 图标 18）；**对象类型页不渲染页内对象名标题**（`ObjectPageShell` 首行即紧凑固定工具栏，36 视觉 + 40 热区；分段视图切换为紧凑 iOS 分段：轨道 36 / 段 32 / 热区 40）；首页 / 设置 / 日历 / 检索 / 对象总览保留 iOS Large Title（`.sg-large-title` 28/34，桌面端隐藏）；筛选 / 检索类型筛选 / 日历当日清单统一走底部 `MobileSheet`（portal + fixed 贴底 + 14px 顶圆角 + 78dvh + Drag 指示条 + Apply/Reset + `env(safe-area-inset-bottom)`）；`ObjectTable` 在 `<md` 隐藏，各对象页用精选卡片行（≤4 核心字段、行高 44–48、卡片内边距 4–12）；触摸目标统一 ≥40；Composer 圆角 12、底部条 64–70px、发送/语音 34 视觉 + 40 热区、与 Tab Bar 间隙 4px；**键盘/输入聚焦**（`html[data-keyboard-open='true']`，仅 <768px）隐藏 Tab Bar / 推荐 chips / 首页卡片与 ResultDock / 页内标题，shell `padding-bottom=--keyboard-inset`（100dvh 固定），composer 紧贴键盘上沿，失焦恢复；**收起判定（r18 黑屏回归后收紧）**：`inset > 0`，或可输入焦点刚落下且尚在「等键盘出现」宽限期（`KEYBOARD_CHROME_GRACE_MS`，且本次焦点会话里键盘还没出现过）——键盘出现过又收起（iOS 下滑/滚动收起键盘但焦点仍留在 textarea）后即使焦点残留也立刻放开 `data-keyboard-open`，绝不让首页只剩 composer（暗色主题下即整屏纯黑）；可输入焦点仅限会拉起软键盘的控件（text/search/email/url/tel/password/number、textarea、contenteditable），select / checkbox / radio / date 等 iOS 点按后保持焦点但不弹键盘的控件不算；`--keyboard-inset` 夹到视口高度 60%（防旋转/视口瞬时错报把 shell 内容区压成 0）；顶层 `AppErrorBoundary` 兜渲染期异常（fallback 自带 canvas/ink 语义色 + 重新加载，亮暗主题都可见）；**AI 结果卡片（桌面+手机共用 `ToastCard`）** 默认一行摘要 + 行内 3 个小图标（查看/撤销/反馈）+ 2px 进度条 + 秒数，点开才展开详情（整卡仅 1 个撤销入口）；全站尺寸走统一 token（`UNIFIED_SIZE_TOKENS` / `--sg-space-*` 4/6/8/12/16/24、`--sg-card-pad`、`--sg-section-gap`、`--sg-control-h`、`--sg-icon-*`，PC 与手机共用、手机降一档）。inch-grouped 列表行不改变「关键信息区固定、只有内容区滚动」与「composer `shrink-0`」铁律。验收记录与 R15/R16/R17 前后对比见 [`design/ui-mobile-acceptance.md`](design/ui-mobile-acceptance.md)。

- **处理中反馈（整理中状态跨页面 / 可恢复）**：提交后的整理状态提升为应用级模块仓库 `src/features/ingest/ingestStore.ts`（不绑定 composer 生命周期）：入队即返回、输入框即时清空并允许连续提交多条并发任务；首页输入区上方常驻 `IngestStatusBar`（折叠态「正在整理 N 条…」一行紧凑条，展开态逐条列出输入摘要 + 阶段 + 已耗时 + 失败/中断项的「重试」「忽略」），样式沿用结果条描边与 `text-body`/`text-meta` token。切页 / capture 卸载不丢状态；刷新后 localStorage 镜像与本会话内转为「已中断 · 可重试」，并读取服务端 `raw_entries + processing_runs` 把未完成 / 未认领（pending/running）的 run 收敛进任务列表（succeeded 清占位、failed 变为可重试失败）。成功完成后任务移出 store，结果由既有结果条承接。
- **结果条跨页与 30s 撤销窗口**：结果条（`ResultDock`）只在记录页内嵌渲染；离开记录页期间同一批次改由右下角 `ToastHost` 显示（不再被 `dockToastIds` 隐藏），切回记录页仍在撤销窗口内则回到结果条。30s 截止时间改为 toast 数据上的绝对时间 `expiresAt`（暂停时冻结为 `pausedMs`），由 App 级定时器统一判定过期（`toastState.isToastExpired`）——切页 / 卡片卸载不再重置倒计时，拒绝回滚与查看在其它页面同样可用；在非记录页拒绝时草稿暂存，回到记录页回填 composer。提交按钮在后台有任务时仍可用（仅空输入 / 上传中禁用，显示 `Loader2` 状态 + `aria-busy`）。
- **附件能力**：`+` 按钮支持多选图片/音频/文档（`SUPPORTED_FILE_ACCEPT`，复用 `validateIncomingFiles` + `fileToBlobRecord`），已选附件以可移除小胶囊展示；提交时走 `extras.blobs` / `modality`，图片在 provider 支持视觉时以原图送入 `/api/ai/triage`，媒体/笔记结果自动写入 `media_refs`（对象详情页的附件也会追加 `media_refs`）。
- **结果与错误通知**：成功时由 `formatTriageOutputsNotice(outputs)` 汇总为「已完成 AI 处理：新建 X 条（明细），更新 X 条（明细）。」；AI 未配置/请求失败时以 `showNotice('error', …)` 提示并明确「原文已保存为原件，可稍后在「历史」中重新解析」。
- **多对象结果 toast（动作分组）**：`ToastItem.lines`（`{ action: 'created'|'updated'|'deleted', specLabel, text, objectId? }`）按「**新增：/更新：/删除：**」三组渲染（`groupToastLines`），每组标题行加粗、组内每行一个对象（反引号类型标签 + ≤60 字 per-spec 摘要，组内最多 4 行，超出「等 N 条」）；每行末尾「查看」（跳该行对象并只关闭该行）与「拒绝」（所有组共用同一 UndoBatch，整批 30s 回滚）两个小按钮。摘要由 `formatTriageOutputLines` 生成；确定性 scope-command 由 `parseTriageMessageLines` 从 message 提取归组。详见 ADR-004 §6。

### 4.5 @ 引用高亮镜像层的度量铁律（owner 截图：奖励块与后续文字重叠）

`CaptureComposer` 的输入区是「透明 textarea + 高亮镜像层」两层叠合：textarea 里的 `@标题 前缀` 是不可见的（`.sg-mention-textarea { color: transparent }`），恰好盖在镜像层的 `.sg-mention-token` 上。所以镜像层里的 token **不得改变任何字符进深**，否则后续文字与 textarea 错位 / 重叠。

- 禁止：`padding`（旧 `1px 3px`）、`font-weight` 变更（旧 `500`）、`display: inline-block`（把整块变成不可断行的原子，与 textarea 的逐字换行不一致）。
- 允许：`background-color`、`border-radius`、`box-shadow`（外扩 3px 仿留白）、`box-decoration-break: clone`（跨行时两侧都保持圆角）、`color`。
- 镜像层与 textarea 共用 `px-5/6 pt-5 pb-2.5 / pt-2 pb-1 py-1`、`text-base/sm`、`leading-relaxed`、`whitespace-pre-wrap break-words`；层高与 textarea 一致，超过 3 行后 textarea 内部滚动，镜像层用内层 `translateY(-scrollTop)` 同步平移（外层 `overflow: hidden` 裁剪）。
- `×` 按钮不参与布局：`position: absolute; left: 1px; top: 1px`（贴块首左上角内侧，完全落在块内，不盖住紧跟引用块之后的文字；不溢出块外，所以不会被镜像层的 `overflow: hidden` 裁剪；尺寸 0.75rem），只在光标落到该块内（`caretIdx ∈ [start, end]`）时出现（`.sg-mention-token-wrap--active`）——镜像层默认 `pointer-events: none`（不干扰 textarea 的点击定位与选区），所以 hover 在镜像层上收不到事件，用光标判断既可靠又能键盘操作。激活块抬到 `z-20` 才能接住 × 的点击（textarea 自身是 `z-10`）。
- `data-mention-segment` / `data-mention-remove` / `data-mention-layer` 保留，单测与浏览器验证依赖。

### 4.3 处理链路与 `ScopeActionHandler` 注册约定

`handleScopeSubmit` 的执行顺序：

1. **专属 Handler 优先**：`runScopeActionHandlers(ctx)` 按注册键优先级依次执行，第一个返回 `{ handled: true }` 即停止。
2. **对象详情通用本地兜底**：`parseLocalObjectCommand` 识别「改状态为 X」「追加备注 X」「加子任务 X」，用 `applyHumanFieldPatch` 写入（待办状态走 `buildTodoStatusPatch` 派生生命周期时间戳）。
3. **共享 AI 通用路径**：保存原始 `RawEntry`（保留用户原话），调用 `runAITriageForRaw(raw, blobs, localOnly, { scopeHint, allowedSpecUrns, targetObjectId })`：
   - `scopeHint` 由 `buildScopeHint` 生成，**仅追加到 `/api/ai/triage` 请求文本**，不污染已保存原件；无需改 server。
   - `allowedSpecUrns` 客户端硬过滤（`filterTriageItemsByScope`），保证不会越出所选范围。
   - `targetObjectId` 存在时，只把 AI 输出按 `mergeObjectScopedPayload` 合并进该具体对象（文本追加、数组去重并集、标量更新、尊重人工锁），**绝不新建对象、不跳转页面**；待办状态变化同步派生 `completed_at` / `cancelled_at` / `started_at`。

各对象 worker 注册专属命令的示例：

```ts
import { registerScopeActionHandler } from '../../components/shared';

const unregister = registerScopeActionHandler(
  `object:${SPEC_URNS.TODO}`, // 或 `type:${SPEC_URNS.TODO}` / `home`
  async ({ text, scope, target, objects, patchObject, notify }) => {
    // 例如解析「把车辆保养改到明天」或「新建 明天下午3点 开会」
    if (scope.kind === 'object' && target && /改到明天/.test(text)) {
      await patchObject(target, 'payload.due_at', tomorrowIso);
      return { handled: true, message: '已改到明天' };
    }
    return { handled: false };
  }
);
// 组件卸载时调用 unregister()，避免热更新重复注册。
```

**注册键与优先级**：

| scope | 查找顺序（高 → 低） |
| --- | --- |
| `home` | `home` → `*` |
| `type:<specUrn>` | `type:<specUrn>` → `*` |
| `object:<specUrn>, <objectId>` | `object:<objectId>` → `object:<specUrn>` → `object:*` → `*` |

`ScopeActionContext` 提供的共享原语：`patchObject(obj, path, value)`、`createObject(specUrn, payload, tags)`、`triage(text)`、`saveRaw(text, modality)`、`notify(message, kind)`，以及 `objects`（作用域内对象）、`target`（详情对象）、`aiSettings`。

### 4.6 设置页功能区块约定（每日结算 / AI 调试日志）

设置页是 **`main` 级整页滚动**视图（无 composer），新功能按「一个自洽的 `<section>` 卡片」挂载，不改骨架、不加固定层：

| 区块 | 组件 | 标题 | 交互约定 |
| --- | --- | --- | --- |
| 每日结算（ADR-012） | `src/features/settings/DailySweepPanel.tsx` | 「每日结算」 | 右上角 checkbox 开关（`data-daily-sweep-toggle`，`checked` 文案「已开启 / 已关闭」）；「立即扫描」按钮（`data-daily-sweep-run`，busy 时 `disabled` + `aria-busy` + `Loader2` 旋转）；一行「上次扫描：YYYY-MM-DD HH:mm · 手动 / 启动自动」；摘要块（`data-daily-sweep-summary` 一行汇总 + 逐条 notice + 写入/跳过计数）；说明文案必须写清「账单不会被自动置已付」「整批 30 秒可撤销」「一天最多一次」 |
| AI 调试日志（ADR-008/009） | `src/features/settings/AiDebugLogPanel.tsx` | 「AI 调试日志（开发/反馈）」 | 开关 `data-ai-debug-log-toggle`；导出 / 刷新 / 清空 + 筛选 + 详情 |

约定：

1. 面板只接收 props（开关值、摘要、busy、回调），**不在面板内部读写仓储**；meta 读写一律由 `src/App.tsx` 的 handler 完成。
2. 自动推进类功能必须在设置页可见且**可关闭**（开关为 meta 权威值），并显示「上次执行时间 + 上次结果」——用户不需要去日志里找系统改了什么。
3. 自动写入必须成批（一个 `UndoBatch`）+ 一条可「拒绝」的 toast；提示文案与设置页摘要文案同源（`buildDailySweepSummary` / `summary.text`），不允许两套措辞。

### 4.7 详情呈现 / 筛选入口 / 优先级约定（Items 84–88）

- **详情分流**：笔记、剪藏整页路由；其余对象类型（待办/视觉/灵感/任务/账单/日程/联系人/自定义）统一在共享右侧侧边栏 `ObjectDetailDrawer` 中展开（PC 右侧 drawover `data-object-detail-drawer`，宽度走 `--sg-detail-drawer-w`（Item 109 默认 400px，左缘 8px 手柄可拖拽 / 键盘 ←→ 320–640px，双击恢复默认，localStorage `shiguang_detail_panel_width`；Item 133 §23.5：两列阈值 520px，<520 单列 label 左置，≥520 两列仍 label 左置，`sg-detail-prop--stack` 已废除；Item 140：≥1280 让位 / ≤1279 浮层覆盖见 §4.4），日历右侧栏共用同一宽度；移动端共享 `MobileSheet` `data-object-detail-sheet`，停在底部导航之上并遵循 Item 82 裁剪）。抽屉内复用 `DetailScaffold`（`DetailPresentationProvider value="drawer"`，返回栏自动切换为「关闭」）。
- **表格排序**：`ObjectTable` 所有字段列默认可点击表头排序（三态 + Shift 多级），仅「很长的内容」类字段（正文/内容/摘要/摘录/描述/备注/日志/转写/文本）除外；列显隐/拖拽重排/列宽拖拽保持不变。
- **筛选入口**：`ListTools` 与 `TableConfigControl` 同级位于对象页工具条；桌面端均为锚定触发按钮的共享 `Popover`（portal 到 body），不再占用右侧侧边栏；移动端为共享底部 `MobileSheet`。侧边栏/配置/筛选面板只留必要字段与操作，不放说明性长文案。
- **设置页**：首屏保持 3 组（数据 / 自动化 / 高级折叠）；低频与开发向配置收进「高级」，不保留空卡片或未实现功能大卡片。
- **待办优先级**：三档旗标识（高 / 中 / 低，默认中），全站共用 `PriorityFlagBadge` / `PriorityFlagPicker`；旧值 `urgent → high`、`normal → medium`、`low → low` 由 core `normalizeTodoPriority` 平滑映射。

---

## 5. Schema 公共字段规范

依据 `packages/spec/schemas/envelope.v1.json` 与六份 `*.v1.json`：

### 5.1 信封层（`envelope.v1.json`，所有对象共有，不可改语义）

| 字段 | 含义 |
| --- | --- |
| `object_id` / `spec_urn` / `schema_version` | 身份与 Spec 版本 |
| `raw_entry_ids` | 来源原始输入链 |
| `tags: string[]` | **标签统一在对象层（信封层）**，不在 payload 中另建 `tags`；由 `TagRow` / `ObjectMetaPanel` 渲染 |
| `privacy` / `field_locks` | 隐私与人工字段锁（`payload.<field>` 键） |
| `version_hlc` | 逻辑时钟 |
| `created_at` / `updated_at` | **创建与更新时间在信封层**（ISO 8601）；`deleted_at` / `purged_at` / `restored_at` 为软删除墓碑 |
| `payload` | 对象专属数据 |

### 5.2 六对象公共字段约定

- `title: string` 是六对象**统一的展示标题字段**（`getObjectTitle` 优先取 `payload.title`，回退 `payload.name`），列表/卡片/详情/搜索索引均以 `title_field: "title"` 为准。
- 状态字段**名称统一为 `status`**（枚举按对象类型区分，见下表），语义色与中文标签统一由 `STATUS_SEMANTICS` / `StatusBadge` 解析；`STATUS_FIELD_BY_SPEC` 全部返回 `status`。
- `reviewed_at`（ISO 8601 或 null）在 media / note / clip 中语义一致，表示「已回看」；`reminder_at` 在 todo / idea / task / note 中语义一致。
- 数组/长文本合并规则遵从各 schema 的 `merge_rules`（`crdt` / `append` / `lww` / `immutable`）；`source_url` 为 clip 不可变字段。

| Spec URN | 标题字段 | 状态字段与枚举（`STATUS_SEMANTICS`） | 专属必备字段 |
| --- | --- | --- | --- |
| `urn:shiguang:object:todo:1` | `title` | `status`: `open` / `in_progress` / `done` / `cancelled` | `status` |
| `urn:shiguang:object:note:1` | `title` | `status`: `draft` / `writing` / `done` / `archived` | `content` |
| `urn:shiguang:object:media:1` | `title` | 无状态字段；`reviewed_at` 派生已/未回看 | `media_kind`（`whiteboard`/`receipt`/`photo`/`audio`/`video`/`document`） |
| `urn:shiguang:object:idea:1` | `title` | `status`: `spark` / `growing` / `ready` / `archived` | `content` |
| `urn:shiguang:object:task:1` | `title` | `status`: `queued` / `awaiting_approval` / `running` / `completed` / `failed` | `content`, `status` |
| `urn:shiguang:object:clip:1` | `title` | 无状态字段；`reviewed_at` 派生已/未回看 | `source_url` |

### 5.3 Schema 字段调整规范

1. **公共字段统一**：信封字段不随意改动；payload 核心字段统一为 `title` / `content` / `status` / `pinned_at` / `captured_at` / `progress` / `due_at` / `key_points` / `trigger_context`（见 `docs/schema-core.md`），状态枚举保留各对象语义。
2. **专属字段各对象自定**：可在各自 `*.v1.json` 的 `payload_schema.properties` 中新增可选字段，并增补 `search_index` / `merge_rules` / `actions`。
3. **阶段规则**：上线前允许破坏性 schema 重构（直接改名/删除/收紧，不保留旧字段，补一次性迁移）；上线后冻结为只增不减 + 新 URN 主版本。`additionalProperties: true` 与未知字段原样透传必须保留。
4. **不动 server 端**：阶段 0 及并行重构期间不改 `server/` 与 `server.ts`。

---

## 6. 文件所有权与并行边界

### 6.1 严禁修改（共享层与骨架）

- `src/design/**`
- `src/components/shared/**`
- `src/components/UnderlineTabBar.tsx`、`src/index.css`、`src/utils/typography.ts`、`src/utils/format.ts`
- `src/App.tsx` 的导航骨架、`KeepAlivePane`、`ScopeComposer` 三处接入与通用提交逻辑
- `server/**`、`server.ts`、`package.json`、`pnpm-lock.yaml`
- 笔记优化成果（31 个未提交文件）：`src/features/NotesView.tsx`、`src/features/NoteBodyPanel.tsx`、`src/components/NotePropertiesEditor.tsx`、`src/components/ArticleInfoPanel.tsx`、`src/components/MarkdownRenderer.tsx`、`src/components/MermaidBlock.tsx`、`src/utils/noteViews.ts`、`src/utils/markdown.ts`、`packages/core/src/note-fields.ts`、`packages/core/src/object-lifecycle.ts` 等

### 6.2 各对象专属文件（可新增/修改）

| 对象 | 专属目录 / 文件 |
| --- | --- |
| 待办 todo | `src/features/TodoView.tsx`、`src/features/todo/**`、`src/components/todo/**`；专属 handler 注册在 `src/features/todo/scopeHandler.ts` |
| 笔记 note | `src/features/notes/**`、`src/components/notes/**`（**只增不改**既有笔记优化成果）；handler 注册在 `src/features/notes/scopeHandler.ts` |
| 视觉 media | `src/features/media/**`、`src/components/media/**`；handler 注册在 `src/features/media/scopeHandler.ts` |
| 灵感 idea | `src/features/idea/**`、`src/components/idea/**`；handler 注册在 `src/features/idea/scopeHandler.ts` |
| 任务 task | `src/features/task/**`、`src/components/task/**`；handler 注册在 `src/features/task/scopeHandler.ts` |
| 剪藏 clip | `src/features/clip/**`、`src/components/clip/**`；handler 注册在 `src/features/clip/scopeHandler.ts` |
| 账单 bill（ADR-005 定稿） | `src/features/bill/**`：`BillView.tsx`（列表 + 页头三行统计 + 待扣横幅，日历已裁决砍除）、`billUtils.ts`（状态派生 / mark_paid 锚定）、`billingCycle.ts`（纯日期数学，月末锚定）、`billStats.ts`（按币种分组统计）、`scopeHandler.ts`；handler 注册在 `src/features/bill/scopeHandler.ts` |
| 自定义对象 custom（ADR-005 定稿） | `src/features/custom/**`：`GenericObjectView.tsx`（通用列表/表格视图）、`CustomSpecForm.tsx`（配方创建表单，内嵌于设置页「新建对象 · 自定义对象配方」面板）、`CustomObjectPanel.tsx`（设置页创建 + 管理；侧边栏不再有「+ 新建对象」入口）、`customSpec.ts`（六类字段配方生成器） |
| ~~`src/components/modules/`~~（已并入） | 原 `AmountStatModule.tsx` / `BillingCycleHelper.ts` 属账单域模块，且形成 components→features 反向依赖；已按 ADR-005 定稿 §5 迁入 `src/features/bill/`（统计内联进页头、`BillingCycleHelper` 更名 `billingCycle.ts`）。**该目录已删除，禁止重建 objects 层对 features 层的反向依赖。** |

> 新增视图组件由对象 worker 在专属目录导出，最终由 owner 在 `src/App.tsx` 的 `renderObjectPane` 对应分支统一接线；worker 不直接改 `App.tsx`。对象专属 `scopeHandler.ts` 通过 `registerScopeActionHandler` 在模块加载或对应视图挂载时注册、卸载时注销。

---

## 7. 各对象设计对标与建议视图

> P2-1～P2-5（2026-12-26）后的视图矩阵更新：列表页统一为 S1 页头 + S1.5 `HeaderStrip`（非零事实才渲染）+ S2 视图条（`ViewSwitcher`，页头正下方）+ S3 筛选条（`UnderlineTabBar`，唯一形态）+ S4 计数行（`CountLine`：`共 N 条 · 当前显示 M 条`）+ S5 内容区 + S6 composer；详情页统一走 `DetailScaffold`（返回栏/操作条固定、内容区唯一滚动、`Esc` 返回并归还行焦点）。全部 10 个对象页有页内搜索（`/` 聚焦）与统一 `SortSelect`（持久化 `shiguang_sort_<specUrn>`）。

| 对象 | 市面对标（1–2 个） | 视图（P2-4 后） | 设计要点 |
| --- | --- | --- | --- |
| 待办 todo | **Todoist**（快速添加、优先级色、自然语言日期）、**Things 3**（今日/计划分组、克制的行高与完成动效） | 列表 / 看板 | `SectionGroup` 做时间分组；状态筛选统一 `UnderlineTabBar`；**页内速加行已砍（P2-4）**：新建 = 右上「新建待办」+ composer（`N` 聚焦） | 
| 笔记 note | **Notion**（数据库多视图与属性）、**语雀 / Obsidian**（长文阅读、双链与别名、大纲） | 卡片 / 列表（**表格已砍，P2-4**） | 视图切换迁共享 `ViewSwitcher`（旧键 `shiguang_note_view_mode` 一次性迁移到 `shiguang_view_<specUrn>`，`table` 回退 `card`）；沿用 Markdown 阅读、悬浮目录、元数据抽屉、两态编辑 |
| 视觉 media | **Google Photos**（按时间线的沉浸网格、大图优先）、**Lightroom**（按 kind/拍摄信息筛选与细节检视） | 网格 / 时间线 | 类型筛选统一 `UnderlineTabBar`；时间线粒度是全站唯一保留的展示旋钮；页内搜索命中 OCR / caption |
| 灵感 idea | **Flomo**（轻量卡片流、触发场景）、**Bear**（标签与成熟的孵化状态） | 卡片 / 列表 | **列数 1/2/3 + 紧凑两旋钮已砍（P2-4）**：响应式列 `columns-1 sm:columns-2 xl:columns-3`；详情页支持快速推进成熟度 |
| 任务 task | **Linear**（状态列、执行日志与权限边界）、**GitHub Issues**（标签/状态筛选、可追溯产物） | 列表 / 看板 | `awaiting_approval` 用 warning 色点；页内搜索命中权限/产物/日志；`V` 切换视图 |
| 剪藏 clip | **Readwise**（高亮摘录与回看）、**Pocket**（离线快照与稍后读列表） | 列表 / 卡片 | **站点分组开关已砍（P2-4）**：站点进页内搜索 facet；存档状态徽标 + 查看原链接 + 重新抓取保留（ADR-010）；提醒意图给统一显式提示（无 `reminder_at` 字段，不静默） |
| 视觉 media 提醒 | — | — | 同 clip：composer 收到提醒意图时返回同一句明确文案（`explainReminderUnsupported`），绝不静默丢弃 |
| 日程 event | **Google Calendar**（`1/2/3` 视图、`c` 创建、`/` 搜索）、**Apple Calendar**（`⌘1–4`） | 列表（表格） | **视图条已移出页头 actions → 页头正下方（P2-5）**；type 作用域确定性新建：「新建日程 明天下午3点 评审会」（无钟点 → 全天） |
| 联系人 contact | **Apple Contacts**（`⌘N`）、**Google Contacts**（左上新建 + Labels 分组） | 分类卡片（单视图） | type 作用域确定性新建：「新建联系人 张三 电话138xxxx 生日3月5号」（生日派生 `reminder_at`） |
| 自定义 custom | — | 列表 / 表格（固定） | **P2-5 骨架自动套用**：任意新配方即刻有页内搜索 + 统一排序（`shiguang_sort_<specUrn>`）+ enum 字段筛选下拉（≤2 组）+ money/number 字段合计摘要槽；无 `reminder_at` 不渲染「设提醒」 |

---

## 8. 验收清单

- [ ] 零新依赖；`pnpm lint`（`tsc --noEmit`）通过。
- [ ] 现有单测与新增 `src/components/shared/scopeActions.test.ts` 全部通过（当前 57/57）。
- [ ] `curl -o /dev/null -w "%{http_code}" http://localhost:3001` 返回 `200`。
- [ ] 首页范围选择默认为「全部」，可多选/清空；类型页与详情页作用域徽标带锁且不可改。
- [ ] 浅/深主题下所有共享组件对比度正常，键盘可达、`aria` 完整。
- [ ] 布局铁律（§4.4）：首页不滚动且 composer 为输入列最后成员（空态列居中、有事实时列顶排，两种状态下都不 sticky/不被裁）；对象类型页 / 详情页数据区内部滚动且 composer 固定底部完整可见；`objects` / `search` / `history` / `settings` 为 `main` 级整页滚动。
- [ ] 不提交 git；原 31 个未提交文件保持完整。

---

## 9. 开源参考项目与可落地细节（2026-12 调研）

| 对象 | 开源参考 | 值得抄的 UI 细节 |
| --- | --- | --- |
| todo | Vikunja、Super Productivity | 单项目内 List/Kanban/Gantt/Table 视图一键切换；时间盒/番茄面板 |
| note | AppFlowy、AFFiNE、Memos | 同数据网格/看板/日历/画廊/列表五视图；AFFiNE「文档⇄画布」双态；Memos paper 主题 |
| media | Immich、PhotoPrism | Immich 年/月/日时间线粒度切换；PhotoPrism cards/mosaic/list 视图按钮组 + 月份导航（已落地：时间线 年/月/日 SegmentedControl，`shiguang_media_timeline_granularity`） |
| idea | Memos（65k★，flomo 开源对应） | 全局常驻输入框任意页面可写；1/2/3 列自动 + compact 模式；pin 置顶；inline 行内编辑；Relations（已落地：卡片流 1/2/3 列切换 `shiguang_idea_columns` + 紧凑开关 `shiguang_idea_compact` + `payload.pinned_at` 置顶） |
| task | Plane（54k★，Linear 克隆）、Vikunja | Backlog/Todo/In Progress/Done 四列看板；列头「…菜单 + 加号」；Cmd/Ctrl+B 切换布局（已落地：任务页 ⌘/Ctrl+B 切换 列表⇄看板，列头「+」按列状态预填） |
| clip | Readeck、Linkwarden、Karakeep | Readeck 阅读+高亮/标注+EPUB 导出；Linkwarden 截图/PDF/全文归档；Karakeep AI 自动标签（已落地：列表/详情「导出 Markdown」，`buildClipMarkdown` 零依赖 Blob 下载；**ADR-010：服务端抓取正文 Markdown + 原始 HTML Blob 存档 + 已存档/仅链接徽标 + 重新抓取**） |

来源：linear.app/docs/board-layout、docs.photoprism.app（Result Views）、usememos.com、immich #12022、openorchstr（Readeck vs Linkwarden vs Karakeep）等。

---

## 10. 统一与复用规则（R5 第四轮，2026-12-28）

### 10.1 对象列表 = 表格（默认/主要形态；卡片作为可选视图按对象判断）

> **R7 修订（owner Item 49+51）**：每对象至少两个视图（见 §12.3 最终视图矩阵），
> 对象页内不再出现日历视图；下表「唯一视图」行以 §12.3 为准。

> R5 第四轮「列表统一为 ObjectTable」被过度执行为「删掉所有卡片视图」；owner 第五轮纠偏：
> **原意是默认/主要形态为表格**（淘汰不伦不类的 list 行），不是一刀切禁止卡片。
> 是否保留/恢复卡片视图按「该对象是否适合卡片」逐个判断：

| 对象 | 默认/主要形态 | 可选视图 | 决策理由 |
| --- | --- | --- | --- |
| note | `ObjectTable`（表格，默认） | **卡片网格（恢复）** | 长文对象的自然形态：标题 / 摘要 / 标签 / 更新时间 + 可选封面，紧凑 2–3 列网格；视图切换两档「表格 / 卡片」，持久化 `shiguang_view_urn:shiguang:object:note:1`（兼容旧键）。表格视图手机端仍用紧凑卡片降级。 |
| idea | `ObjectTable`（唯一视图） | 无 | R1 已按 owner 要求取消「灵感卡片流」；成熟度推进 + 密集筛选/扫描更适合表格；手机端保留响应式紧凑卡片降级。 |
| clip | `ObjectTable`（唯一视图） | 无 | 回看状态 / 存档 / 站点 / 收藏时间属于分诊信息，表格最有效；摘录与快照是详情页主内容，卡片会重复展示且信息不完整；手机端响应式卡片降级。 |
| contact | `ObjectTable`（唯一视图） | 无 | 联系方式 / 关系分类 / 生日纪念日等结构化字段多，卡片放不下；手机端响应式卡片降级。 |
| task | `ObjectTable`（列表）+ 看板 | 看板（已经是卡片形态） | 列表与看板双形态已覆盖「扫描」与「阶段卡片」需求，无需第三套卡片列表。 |
| todo | `ObjectTable`（列表）+ 看板 | 看板（已经是卡片形态） | 同上；主字段列标题恒首列左对齐，子任务层级就地展开。 |
| bill | `ObjectTable`（唯一列表） | 无 | 金额 / 周期 / 到期日 / 状态是数值型字段，表格对齐 + tabular-nums 最清晰。 |
| event | `ObjectTable`（唯一列表） | 无 | 对象内日历已移除，平台日历是唯一时间轴入口；表格按今天/即将/已过分组。 |
| custom | `ObjectTable`（唯一表格） | 无 | 配方字段动态展开，行式字段对齐是通用方案。 |
| media | 网格 / 时间线（例外） | — | 图片/音视频以缩略图为主，表格无法表达视觉内容。 |

统一约定：**主字段列（标题/名称/姓名）恒排首列并左对齐**（`orderObjectTableColumns`），数值列 `tabular-nums` 右对齐，徽章/芯片 `inline-flex items-center` 不改变行高，手机端统一卡片降级（`ObjectTable` 调用方提供）。

### 10.2 共享骨架与组件清单

- `ObjectPageShell`（`src/components/shared/ObjectPageShell.tsx`）：统一对象页容器（`max-w-[1440px]`、`DENSITY.sectionGap`、`data-object-page-shell`）+ 内嵌 `ObjectPageHeader`，对象视图只提供数据与槽位。
- `ObjectPageHeader`：统一页头（icon 20px + title 20px/600 + views/actions 槽位；手机单工具条）。
- `ObjectTable`：统一表格（首列主字段左对齐、行 hover、可展开行 `isExpanded/renderExpanded`、手机卡片降级由调用方提供）。
- `DetailScaffold` + `DETAIL_LAYOUT` token：返回栏/标题/操作条固定，内容区唯一滚动；字段型详情与长文共用 `max-w-[900px]`，长文正文列 `max-w-[72ch]` 居中且内部左对齐（`ObjectWorkspace` 笔记、`IdeaDetailView` 对齐；`TaskDetailView` 不再自写 900px）。
- `UnderlineTabBar` / `ListTools` / `CountLine` / `EmptyState` / `StatusCell` / `TagChips` / `PriorityCell`：所有对象页共用页内筛选、搜索排序、计数、空态与字段视觉。
- `Popover` + `popoverPosition`（`src/components/shared/Popover.tsx` / `popoverPosition.ts`，R10）：**全站唯一弹层基座** —— portal 到 body + fixed 定位、视口边界翻转/钳制、滚动/resize/内容尺寸变化跟随、Esc/点外关闭（嵌套弹层只关最上层、点内层不关外层）、焦点进入/归还。`ObjectTable` 列配置、`ListTools`、`FilterSelect`/`SortSelect`、`ScopeSelector`、`ScopeTargetSelector`、`ObjectMentionPopover`、`CaptureComposer` 移动端附件菜单、`CalendarCellGroups` 格子类型预览弹层全部复用；新增弹层必须复用，不得自写 `absolute` 定位。

### 10.3 字体违规清单 → 清零

- 全站 `text-[Npx]` 硬编码字号：**430+ 处 → 0 处**；统一到 `@theme` 语义 token：`text-meta` 12/16、`text-body` 13/20、`text-title` 14/20、`text-strong` 16/24、`text-display` 20/28、`text-hero` 24/32（且 `text-xs/sm/base/2xl` 一并归并到同名 token），详见 `docs/design/typography.md`。
- 字重限定 400/500/600/700；数字列（金额/计数/时间戳/日期）统一 `tabular-nums`；`.tabular-nums` 不再覆盖字体族。


---

## 11. 控件、间距与细节一致性（R5 第五轮，2026-12-28）

### 11.1 间距 token 表（4px 基准，`src/design/designTokens.ts`）

| Token | 值 | Tailwind | 用途（落点） |
| --- | --- | --- | --- |
| `space-1` | 4px | `gap-1` / `p-1` | chip 内 gap / 图标文字 / 表格 chip 间距（`ObjectTable` `TagChips` `OBJECT_SPACING.chipGap`） |
| `space-2` | 8px | `gap-2` / `p-2` | 工具条控件 gap / 按钮群 / 弹层行距 / 列表行间（`ObjectPageHeader` `UnderlineTabBar` `ListTools` `OBJECT_SPACING.actionGap/popoverGap`） |
| `space-3` | 12px | `gap-3` / `p-3` | 页头与内容 / 每页区块之间 / 卡片网格间距 / 卡片内边距（`ObjectPageShell` `OBJECT_SPACING.sectionGap/cardGridGap/cardPadding`） |
| `space-4` | 16px | `gap-4` / `p-4` | 卡片内边距（桌面）/ 大区块（`sm:p-4`） |
| `space-5` | 20px | `gap-5` | 详情/表单内大分区间距 |
| `space-6` | 24px | `gap-6` / `py-6` | 页面容器上下留白（桌面 `py-4 sm:py-6`） |

页面容器统一：`px-4 sm:px-6 lg:px-8 py-4 sm:py-6 pb-6 sm:pb-8`（App 对象窗/详情/日历/检索/历史/回收站/设置同一边距；底部 composer 外层同 `px-4 sm:px-6 lg:px-8 pb-3`）。
表格统一：表头/单元格 `px-3 py-2`、圆角 `rounded-lg`、行分隔 `divide-y divide-line/60`；卡片 `p-3 sm:p-4`、网格 `gap-3`。

### 11.2 控件 token（`CONTROL_TOKENS` / `DENSITY.button` / `UnderlineTabBar`）

| 控件 | 高度 | 字号 | 圆角/描边 | 说明 |
| --- | --- | --- | --- | --- |
| 视图切换（inline tab） | `h-11 sm:h-7`（44/28px） | `text-meta leading-4`（12/16） | `rounded-md` | 页头内联；桌面与筛选/新建同高 |
| 筛选触发（`ListTools`） | `h-11 sm:h-7` | `text-meta leading-4` | `rounded-md border border-line bg-surface` | 激活态 `border-accent/60 bg-accent-soft text-accent` |
| 排序/筛选下拉（`FilterSelect`） | `h-11 sm:h-7` | `text-meta leading-4` | 同上 | 弃用原生 select；popover `rounded-lg border-line p-1`，选项 `h-8 px-2 rounded-md`，hover `bg-surface-muted`，选中 `bg-accent-soft text-accent` + Check |
| 搜索框（`SearchInput`） | `h-11 sm:h-7` | `text-meta leading-4` | 同上 | 清除按钮桌面 28×28 / 手机 44×44 |
| 新建主按钮（`DENSITY.button.primary`） | `h-11 sm:h-7` | `text-meta leading-4 font-medium` | `rounded-md bg-accent` | 手机 44×44 图标 CTA |
| 次按钮（`DENSITY.button.secondary`） | `h-11 sm:h-7` | `text-meta leading-4 font-medium` | `rounded-md border border-line bg-surface` | 剪藏导出等 |
| 行式 Tab（`UnderlineTabBar` row） | `h-11 sm:h-7` | `text-meta leading-4 font-medium` | `rounded-md` + 底部分隔线 | 状态筛选行 |
| 工具条弹层面板（`ListTools`） | — | `text-meta` | `rounded-lg border border-line bg-surface p-2.5` | `gap-2`，宽 `min(18rem, calc(100vw-2rem))`；右侧对齐 |

### 11.2.1 Item 119 校准（design.md §4 / §7 第二阶段，2026-12-31）

| 控件 / 表格 | 新口径（唯一来源 token） |
| --- | --- |
| 表格表头 / 行 / 单元格 | 表头 **高 38 / 左右 13 / 12·600·1.4 / 颜色 `--sg-ink-secondary`（`--table-header-height` / `--table-header-px`）**；行高 **`--table-row-height` 46**；主信息 13/500 单行省略、普通 13/400、日期 / 计数 / 重复规则 12/400 `tabular-nums`（`ObjectTable` + `columnCellToneOf` / `TABLE_TEXT`） |
| 小按钮 / 常规按钮·Tab / 主操作·单行 Input | `--control-height-sm/md/lg` = **28 / 32 / 34**；常规按钮·Tab 13/500 · 左右 10（`CONTROL_TOKENS` / `UI_BUTTON.size.sm` / `UI_TABS`）；主操作按钮与单行 Input 13 · 左右 12 / 10（`DENSITY.button.primary` / `UI_INPUT`） |
| AI / 多模态输入区 | 14px/400（`text-title`）+ shell `min-height: 88px`；手机输入 16px 平台例外（textarea 与 @ 镜像层同档） |
| 图标 / 热区 | 常规 16、紧凑表格 14；可交互热区 ≥32×32（checkbox `::after -8px`；手机仍 40/44） |

> 原 §11.2 的 `h-11 sm:h-7` / `text-meta leading-4`（28px·12px）与 §12.1 的「工具条同高」以本节为准；`文字按钮/筛选 chip` 仍可用 12/500（Filter Label 档）。完整实测见 `docs/design/ui-item119-acceptance.md`。

### 11.3 全站细节一致性自查（发现 → 修复）

| # | 问题 | 修复 |
| --- | --- | --- |
| 1 | 笔记视图被删成只剩表格；分类/标签筛选状态无 UI 入口 | 恢复卡片网格 + 表格双视图（视图切换持久化）；ListTools 内补分类/标签 `FilterSelect`；补「新建笔记」主按钮 |
| 2 | 工具条控件高度不齐：inline 视图切换 32px、ListTools 触发 36px、行 Tab 36px、新建 36px、Task/Generic 原生 select 36px | 统一 `CONTROL_TOKENS.height = h-11 sm:h-7`（手机 44 / 桌面 28），`DENSITY.button.*`、`UnderlineTabBar`、`ListTools`、`SearchInput`、`SortSelect/FilterSelect` 全部接入 |
| 3 | 原生 `<select>` 弹层跨平台样式不一；排序/权限/自定义配方筛选各自实现 | 新增共享 `FilterSelect`（统一触发 + popover + 选项 hover/选中态）；`SortSelect`、Task 权限筛选、GenericObjectView facet 筛选、笔记分类/标签全部复用它 |
| 4 | 工具条/页头/弹层间距散落（gap-2/2.5/3、p-3/2.5、gap-1.5/2） | `OBJECT_SPACING` / `CONTROL_TOKENS` 收敛：页头 `gap-2 sm:gap-3`、actions `gap-1.5 sm:gap-2`、tab 组 `gap-0.5`、弹层 `gap-2 p-2.5`、chip `gap-1` |
| 5 | 对象窗左右/上下 padding 不统一（`px-3` vs `px-4`、`py-3` vs `py-4`、`space-y-3 sm:space-y-5`） | App 对象窗/详情/日历/检索/历史/回收站/设置统一 `px-4 sm:px-6 lg:px-8 py-4 sm:py-6 pb-6 sm:pb-8`；composer 外层 `px-4 sm:px-6 lg:px-8 pb-3`；通用嵌套 `space-y-2 sm:space-y-3` |
| 6 | 剪藏导出按钮自写 `px-2.5 py-1.5` 非控件高度；全部对象自定义 CTA `px-3.5 py-2` 非统一按钮 token | 剪藏导出改 `DENSITY.button.secondary w-full`；全部对象/自定义兜底 CTA 改统一 `h-11 sm:h-7 px-2.5` 主按钮样式 |
| 7 | 表格单元格/圆角/行距在局部组件各自写死 | `ObjectTable` 使用 `OBJECT_SPACING.tableCellX/Y`、`tableRadius`；表头/行 padding 统一 `px-3 py-2` |
| 8 | 表格视图切换与筛选不在同一行/同一尺寸（笔记页头） | 笔记页头 `views={ViewSwitcher inline}` + `actions={ListTools + 新建}`，三者同高同字号同圆角 |


---

## 12. 对象页统一骨架与表格改造（R7 第六轮+第七轮，2026-12-28）

> 实现入口：`ObjectPageShell`（`src/components/shared/ObjectPageShell.tsx`）、
> `ObjectTable`（`ObjectTable.tsx`）、`ObjectCheckbox`、`useObjectFilters`。
> 逐对象审计与例外清单见 [`design/object-page-audit.md`](design/object-page-audit.md)。

### 12.1 两行骨架（全对象页唯一结构）

```
Row1  [对象专属 icon 18px] [计数 text-meta 12/16 tabular-nums]     ← 页面内不渲染对象名/说明
Row2  [左 ViewSwitcher] ………………… [右 ListTools(搜索/排序/字段筛选) + 新建{对象名}]
Row3  内容区（ObjectTable / 看板 / 卡片网格 / 图片网格）             ← 工具条下直接接上
```

- **对象名与说明归侧边栏**：页面内不再出现对象名大标题或 `pageDesc` 说明行；
  `label` 仅作 `<header aria-label>` 读屏名；对象名只在侧栏与 `document.title` 出现。
- **像素级对齐**：`ObjectPageShell` 统一 `max-w-[1440px]` + `flex-col gap-2 sm:gap-3`；
  全部对象页 Row1/Row2/Row3 的 x/y 坐标一致（见 `docs/design/object-page-audit.md` §5 实测）。
- **单视图不跳动**：无视图切换时 Row2 左侧保留 `h-11 sm:h-7` 等高占位。
- **工具条**：`ViewSwitcher`、`ListTools` 触发、`FilterSelect`、新建按钮共用
  `CONTROL_TOKENS.height = h-11 sm:h-7`、`text-meta leading-4`、`rounded-md`；搜索/排序/字段筛选
  收进 `ListTools` 弹层，触发按钮显示生效筛选数徽标；新建按钮恒在最右。
- **计数**：`objectCountText(shown, total)` → `共 N 条` / `共 shown / total 条`（Row1）。
  已删除 `CountLine` 与独立状态 Tab 行。

### 12.2 共享表格（`ObjectTable`）与真实筛选

- **不横向滚动**：`table-fixed` + 百分比列宽（主列 30% / 其余均分 70%）+ `overflow-hidden`；
  桌面 `md+` 渲染表格，手机由调用方提供 `md:hidden` 紧凑卡片降级（表格自身 `hidden md:block`）。
- **主字段优先**：`标题/名称/姓名`（或 `primary: true`）恒排首列左对齐；数值列 `align:'right'` + `tabular-nums`。
- **列对齐（Item 105 / 115，`columnAlignOf`）**：主列与长文本列（描述/摘要/正文/备注）左对齐；数值 / 日期列右对齐 + `tabular-nums`（日期别名含 截止/更新时间/扣款日/收藏于/到期，自定义对象的 date/datetime 字段同样右对齐）；其余字段（状态 / 优先级 / 标签 / 分类 / 循环等）默认居中；显式 `col.align` 优先。表头与单元格共用同一判定，保证对齐一致。
- **列宽界限（Item 105 / 115）**：表头与单元格均带常驻列间 hairline（`border-r border-line last:border-r-0` —— `--sg-line` 12%，不再用 `/40` 近透明），表头 hover / focus-within 提升到 `border-line-strong`，拖拽手柄 `h-full` 竖条 hover/focus/拖拽时加强；配合 item 95/96 的拖拽 + 双击重置 + 恢复默认列宽。
- **一行式新建（Item 105 / 115）**：共享原语 `QuickAddShell`（聚焦展开补充字段、Enter 创建、Esc 收起/清空、失焦无草稿收起、二级入口「更多字段」）。`TodoQuickAdd`（`buildTodoCreatePayload` + `PriorityFlagPicker`）常驻待办表格**与看板**底部；`ObjectQuickAdd` 覆盖笔记/视觉/灵感/任务/剪藏/账单/日程/联系人/自定义（标题 + 标签 + 各规格 1–2 个高频字段），空态同样可达；完整字段弹窗（`ObjectFormModal`）保留为二级入口，标题/提交按钮随规格显示「新建待办 / 创建待办…」，字段提示去技术术语（无 ISO 8601 / RFC3339，改写自然语言示例，展示层 `humanizeFieldDescription`）。
- **看板偏好独立（Item 105 / 115）**：待办看板设置写 `shiguang_board_todo`（`columns` / `hiddenColumns` / `collapsedColumns` / `wipLimit` / `columnWidths` / `cardFields` / `density`），与表格列配置 `shiguang_columns_todo` 相互独立；`Board` 的 `collapsed` / `onToggleCollapse` / `cardDensity` / `columnWidths` / `onColumnWidthChange` / `onColumnWidthReset` 为 opt-in props。卡片默认 ≤4 行（标题 / 元信息 / 标签 / 描述 1 行）且默认高 ≤120px（壳 `px-2.5 py-2 gap-1.5`）；快捷操作（开始/完成/重开/取消）收进标题行右侧 `⋯` 菜单（桌面 hover/focus 显现，手机常显，共享 Popover portal）；列宽支持每列 窄(240)/中(320)/宽(420)/自动 预设 + 拖拽列右边界（220–560，双击恢复自适应）；空列按状态给明确占位文案；折叠列禁用 droppable 并提示「已折叠 · 不可拖入」。
- **长文本**：单元格 `truncate`，列可提供 `cellTitle(obj)` 挂 hover 全文 tooltip。
- **次要字段**：列 `secondary: true` 默认隐藏，核心列优先展示；用户可在「字段」配置里勾选显示/隐藏。
- **列配置持久化**：表头右上「字段」popover —— `ObjectCheckbox` 勾选显示/隐藏、上下移动重排序
  （主列锁定首位）、「恢复默认」；写 `shiguang_columns_<name>`（或 `configStorageKey`）；
  分组表（todo 时间分组 / event 三段时间分组）共用同一 key，仅首个非空分组显示入口，避免重复工具条。
- **真实筛选**：`useObjectFilters(specUrn, fields)` 返回 `values / setFilter / clearFilters /
  activeCount / matches(obj, getFieldValue?) / filterNodes`；`filterNodes` 为 `FilterSelect` 列表，
  放进 `ListTools.extra`；持久化 `shiguang_filters_<specUrn>`；判定纯函数 `matchesObjectFilters`
  支持 tags 精确命中与自定义派生字段 getter（如 todo 未完成、clip/media 回看、task 状态/权限、custom enum）。
- **勾选框**：`ObjectCheckbox` 可见 12px 方框（外层 20/16px 热区），表格、看板卡片、子任务、
  列配置统一复用；禁止新增 `sg-todo-check` 之类自写方框。
- **R12（TanStack Table v8，ADR-022）**：`ObjectTable` 列/行模型由 `@tanstack/react-table@8.21.3`
  （headless，唯一允许的表格依赖）驱动；新增可选能力（旧调用点零改动）：
  - 表头三态排序（`sortValue` 优先、`cellTitle` 兜底；`th[aria-sort]` + 指示 icon + 中文拼音/数字自然序；
    单列排序，与工具栏 `SortSelect` 互不冲突）；
  - 列宽可调：表头 `role="separator"` 手柄拖拽 + 键盘 ←/→，**百分比权重恒和 100**（含选择列 3.2%），
    最小宽度主列 18% / 数据列 8%，邻列转移；任何状态不横向溢出、长文本继续 `truncate + title`；
    Item 95：手柄为跨列边界 8px 热区 + hover/focus/拖拽态可见竖条，**双击手柄恢复该列默认宽度**
    （`resetColumnWidth`，其余列等比补位）；表格设置面板另有「恢复默认列宽」（只清 `widths`，
    列顺序/显隐/排序不变；无自定义列宽时禁用）；
  - 列配置持久化 `shiguang_columns_<name>` 兼容 `{order, hidden}`，新增可选 `widths`；恢复默认同时重置列宽；
  - opt-in 行选择 `selectable`（列首选择列：全选 / 半选 `aria-checked="mixed"` / 单行；`NotesView` 已接入 +
    安静选择条「已选 N 条笔记 / 清除选择」）；`onSelectionChange` / `selectionResetKey` 可选 props；
  - 行展开仍由调用方 `isExpanded` 驱动、`data-subtask-expanded-row` 不变；空态 `colSpan` 占位与 R10 弹层基座不变。

### 12.3 视图矩阵（每对象 ≥2 视图；对象页无日历）

| 对象 | 视图（≥2） |
| --- | --- |
| todo | 表格 / 看板 |
| task | 表格 / 看板 |
| note | 表格 / 卡片 |
| media | 网格 / 时间线（图片例外） |
| idea | 表格 / 看板（成熟度四列） |
| clip | 表格 / 卡片 |
| bill | 表格 / 看板（未付/逾期/已付/已取消） |
| event | 表格 / 看板（今天/即将/已过） |
| contact | 表格 / 卡片 |
| custom | 表格 / 卡片 |

详情态（内嵌详情视图）直接渲染详情组件（`DetailScaffold` / 专属详情），不再包裹列表骨架。

> **Item 146 同步（本节旧口径已被 `docs/design/design.md` 取代，现行以 design.md 为准）**
>
> 1. **表格对齐（§12.2 旧述「其余字段默认居中」已废止）**：现行唯一口径 = `design.md` **§4.3 / §4.3.1**：文本 / 枚举 / 状态 / 优先级 / 标签 / 分类 **左对齐**；数值 / 日期 / 金额 / 计数 / 进度 / 子任务 **右对齐 + `tabular-nums`**；**仅操作列 / 选择复选框列居中**。单一出口 `getCellAlign(def)`（`left/right/center → justify/text-align/tabular`），`th` 与 `td` 同出口同值（`data-column-align`）、不得硬编码 `text-left`；**表头 label 与单元格内容同起点**（gutter 24 桌面 / 40 触控，手柄绝对定位不占流，无 `canReorderRows` 仍占位）；空值占位 `—` 与实值同字号同字重同对齐；sticky 表头；列线 hairline `border-line/70`；表宽 `max(100%, totalWidth)` 铺满 + 超宽两端渐隐横滚；日期/时间列默认宽 ≥160–168 且禁止 `2026-03…` 截断；行手柄 hover/focus 可见（`tr` 本体命中）。
> 2. **行高与字阶**：现行口径 = `design.md` **§21.1.1**（行高唯一映射 11/14、12/17、14/24、16/24、18/24、20/28 + 日历/Markdown 例外登记；tag 11/14/500；AI 输入框桌面 14/24、手机 16/24；禁断点覆盖行高与 em/rem 字号）与 **§21.3.1**（同角色唯一档位：卡标题 14/500、表头 12/600/17、`StatusCell` 12/500 vs `StatusBadge` 12/600、按钮 28→12/500 / 32·34→14/500）；表格终值 34 / 36 / 12×6 不变。
> 3. **默认视图矩阵（§12.3 上表已废止）**：现行 = `design.md` **§24.3.1** —— 待办/任务/灵感/剪藏/账单/日程/联系人/自定义 = `['table']`；笔记 = `['list','gallery']`（激活 `list`）；视觉 = `['gallery']`；灵感 `graph` 不入默认集；其余 6 类型仅由「+ 新增视图」创建；**全部视图可重命名 / 可删除**（至少保留 1 个）；旧 6 内置数据读取时幂等收敛迁移（§24.3.2，不新增 v3 键，不丢用户排序/筛选/字段配置）。
> 4. **一行式新建（§12.2 `QuickAddShell` 已下线）**：现行 = `design.md` **§26.1**（对象内输入框移除；创建走底部 AI composer / `ObjectFormModal`）；表格「`+ 新建行`」同样**打开 `ObjectFormModal`**（分组时预填 `groupBy` 值），**不得内联输入**。
> 5. **分组**：现行 = `design.md` **§24.8.1** —— table/list/gallery/board 均需渲染分组头 + 折叠（`aria-expanded` + `collapsedGroups` 持久化）；feed/timeline 不支持 → 控件置灰 + 可见说明；**只读对象不得禁用分组**（分组能力 ≠ 可写能力）；移动卡片同分组。

### 12.4 平台日历图例（**Item 125 已移除**）

- Owner 2026-12-31（Item 125）：工具栏右上角常驻的「全部对象类型 icon 图例排」无必要 → **整体移除**：
  删除 `CalendarLegend` / `CalendarLegendItem` / `buildLegendRanges` / `LEGEND_SPECS` / `LegendEntry` / `LegendSpecRange`
  与 `[data-calendar-legend]` DOM（`src/features/GlobalCalendarView.tsx`）；工具栏右侧只保留统计计数
  （`本月 N 项` / `本周 N 项`，`data-calendar-count`，12/400 tabular-nums）。
- 类型筛选回退（保留）：① 日期格内**对象类型图标** → 面板弹出 + 该类型筛选（`data-calendar-day-type-panel` /
  `data-calendar-day-type-clear`「当日全部」）；② 面板内按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`）；
  ③ 周视图事件块 → 面板二级详情。格内类型图标的悬浮预览仍走共享 `Popover`（`CalendarCellGroups`，R10 铁律不变）。
- 不再提供「图例 hover 看当前月/周某类型全部条目」的预览入口（范围条目在月历格子与本日面板内可见）。

### 12.5 其他列表形态的例外

首页摘要网格、详情关联区、检索结果、历史/回收站/审计流、全部对象跨 spec 卡片保留原形态，
理由逐条见 `docs/design/object-page-audit.md` §4（不可统一的原因：固定骨架约束 / 非对象实体 /
跨类型列语义不统一 / 行内动作与匹配摘要非字段列）。

### 12.6 平台日历交互口径（Item 118 + Item 124 + Item 125 + Item 128 · 覆盖 Item 113 的旧交互）

> 权威来源：Owner 日历模块规范（Item 118：右当日详情面板 + 格子只放图标；Item 124：右侧面板默认不展开、点击日期才滑出 + 选中日期圆形标识；Item 125：去图例 + 留白边界 + 面板展开**让位收缩** + 矮视口不重叠 + 数字档位；Owner 验收方案 A 定稿；**Item 128：主界面日历比例协调 + 右栏外壳统一到对象侧栏**），排版走 `docs/design/design.md` §10.9（Item 124 日历面板）/ §10.10（Item 125 日历打磨）/ **§10.11（Item 128 舞台比例与右栏统一，覆盖前两节被取代的几何与面板取值）**（v2.1 字阶）。
> 验收：`docs/design/ui-item118-acceptance.md` + `docs/design/ui-item124-acceptance.md` + `docs/design/ui-item125-acceptance.md` + `docs/design/ui-item128-acceptance.md`、`docs/design/ui-item128-shots/`、`scripts/verify-item128-cdp.mjs`、`src/utils/uiItem118.test.ts` + `src/utils/uiItem124.test.ts` + `src/utils/uiItem125.test.ts` + `src/utils/uiItem128.test.ts`。

- **页面结构（桌面，Item 125 方案 A + Item 128 比例）**：左主右辅**让位**舞台（`data-calendar-stage`：`flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0`）+ 右侧面板槽位；**Item 128**：页面容器 `md:mx-auto md:max-w-[1120px]`（外层 padding 不变；工具栏与边界卡左右边对齐），根内联 `--sg-calendar-rows` → 网格 `max-height: calc(rows*124px - 4px)`、边界卡与面板 `max-height: calc(rows*124px + 64px)`（**高度由内容决定**、5/6 行单元格同高 120px；可用高度不足时卡按 flex 收缩）。顶部工具栏（`data-calendar-toolbar`）：左 = 当前年月标题（`data-calendar-title`，16/600/1.35 左对齐单行）+ 上/下一月（上一/下一周）+ 今天 + 月/周切换（`data-calendar-tier`）；右 = **仅统计计数**（`data-calendar-count`，12/400 tabular-nums，图例排已移除；`md` 以上显示）。月历/周视图收进边界卡（`data-calendar-surface`：`rounded-xl` + `hairline` + `bg-surface` + 卡内边距 12px，仅桌面）；格内 padding 6px（`max-width:1023px` 或 `max-height:700px` → 4px）、格子间距 4px、工具栏↔网格 12px。
- **右侧当日详情面板（`CalendarDayPanel`，`data-calendar-detail-panel`，Item 124 点击才展开 + Item 125 方案 A 让位收缩）**：
  - **默认不展开**：`selectedKey` 初始 `null`（无「默认选中今天」）；无选中日时面板槽位（`data-calendar-panel-slot`，**flex 成员** `flex: 0 0 0; width: 0`）不占位，月历独占舞台（Item 128 实测：1440×900 舞台 1120、网格 1096×616、单元格 152.9×120）；点击日期 / 类型图标 / 周视图事件块 → 槽位 180ms 让位至面板宽 + 12px 间距（`--sg-calendar-day-panel-w` —— **Item 128 与对象侧栏共享宽度**：`min(var(--sg-detail-drawer-w), 40vw)`，默认 400px / `shiguang_detail_panel_width` / `DetailPanelResizeHandle` 拖拽·双击复原·键盘 ←→；`margin-left: var(--sg-space-3)`）并挂载面板；**月历/周视图 `flex-1` 同步让位收缩**（Item 128 实测 1440×900：网格 1096×616 → 682×616、卡 1120 → 708、单元格 152.9×120 → 94×120；卡与面板同 `max-height` → 等高对齐）→ **7 列全部可见、零遮挡**（面板恒在网格右缘 12px 外，`panelOverlapCells = 0`）、无横向滚动、不换行；被选日期格始终在网格内可见（`selectedVsPanelOverlapPx = 0`；无平移层 / 无叠加）；关闭面板 / 跨月自动关闭 → 槽位回 0、网格恢复原宽；窄格（实测可用内容宽度 < 72px，如面板展开的 1024×640≈54px / 768×800≈33px）：`data-calendar-cell-narrow='true'` → 休/班角标改文档流布局成员、隐藏农历、居中栈去横向 padding；图标行按可用宽度收纳类型图标（`sliceSpecGroupsByWidth`，`CELL_TYPE_ICON_W = 24`，剩余折叠 `+`，不换行不裁切）；
  - **关闭方式**：面板顶栏关闭按钮（`data-calendar-detail-close` —— Item 128 与对象侧栏同一 44px 顶栏左置「✕ 关闭」`data-detail-close`）/ 点主视图空白区域（`data-calendar-main onClick`，日期格 / 按钮 / 链接 / 当日清单豁免；编辑失焦先提交不丢数据，不用 document 级点击监听）/ Esc（document 级 keydown：二级详情内 Esc 由 `DetailScaffold` 返回当日列表，可见弹层 `[role="dialog"]` 自行处理 Esc）；关闭 = 清除选中态 + 类型筛选 + 二级详情 + 网格平移回 0；
  - **切换与跨月**：面板展开时点其它日期 → 内容切为新日期；切月后选中日不在当前月 → 面板自动关闭并清除选中态；「今天」按钮仍可回跳并选中今天（面板弹出）；无选中日切换月/周档位不移动光标；
  - **面板内容与排版（Item 128 并入 §10.8 右侧栏统一）**：外壳 = `rounded-xl` + `hairline` + `bg-surface` + `--sg-shadow-popover`；**顶栏复用 `DetailScaffold`（44px、`padding: 0 16`、hairline 底边、左置 `✕ 关闭` / 二级 `← 返回X`）**；正文复用 `DetailPanelBody`（padding 16、分组间距 24）+ `DetailPanelSection`：日期标题 `sg-detail-panel__title`（16/24/600，`{M} 月 {D} 日 · 周X`）+ 休/班 badge + 摘要 `sg-detail-panel__meta`（12/17 `ink-muted`，`daySummaryParts`）；当日对象列表按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`；分组标题 12/17/600 大写 `ink-muted` + 14px 图标 + 计数；条目 14/500 两行截断 + 12/400 tabular meta、行间 `hairline` 60%、整行 hover `surface-muted 62%`）；无对象 → 空态（14/400 居中）；类型筛选条 = 分组头样式 + `sg-detail-btn--ghost`「当日全部」；点击条目 → 面板内二级详情（同一 `DetailPresentationProvider value="drawer"` + `DetailScaffold` + App 注入 `renderObjectDetail`，带「← 返回X」，主视图始终留在日历）。字号全部走语义 / detail token（`--sg-detail-*`、`--sg-text-strong` 16 / `--fs-14` 14 / `--sg-text-label` 12 / `--sg-text-display` 18）。
- **日期格信息量（月视图 7 列 × 5–6 行，`visibleMonthCellCount`：5 行月 35 格 / 6 行月 42 格，`minmax(0,1fr)` 占满）**：
  - 右上角绝对定位角标槽位：休/班（`data-calendar-dayoff`，**12/600/1.1** 单字不换行，`right-1.5 top-1.5` 与格内边距对齐），不挤压日期数字；
  - 中部居中栈（`data-calendar-cell-stack`，`flex-1 min-h-0 overflow-hidden`，Item 125 改为布局成员）：公历日期数字（`.sg-calendar__daynum` **18/600/1.2**，tabular-nums）——**Item 124 圆形选中标识**：28px 正圆（`h-7 w-7 rounded-full`，`data-calendar-daynum` + `data-calendar-daynum-state`）：选中 = 实心 accent 圆（`bg-accent-solid` + 反色前景）+ 圆内数字居中；今天（未选中）= 柔圆（`bg-accent-soft` + `text-accent`）；未选中 = `text-ink`，hover 轻微圆底（`group-hover:bg-surface-muted`），focus-visible = 日期圆上 2px accent 50% 焦点环（`box-shadow: var(--sg-shadow-focus)`）；**不再有整格圆角描边方框选中态**；
  - 紧随其下居中：农历日期或节假日名（`.sg-calendar__lunar` **12/400/1.35** 居中单行省略；节假日/节气优先，`calendarDayInfo`；`max-height:620px` 隐藏）；
  - 底部图标行（`data-calendar-cell-icons`，**布局成员 `shrink-0`，Item 128 起固定 24px 高（旧 20），不再绝对定位** → 与文字永不重叠；无对象仍占位保证日期对齐；`max-height:520px` 隐藏）：对象类型图标组（`CalendarCellGroups`，只渲染图标，无对象说明文字/计数文案；数量仅在 `title` / 悬浮预览；**Item 128：桌面按钮 24px / 图标 16px / 间距 2px（旧 20 / 14）**；超出 `MAX_CELL_TYPE_GROUPS` 折叠为 `+` 图标；`max-width:1023px` 收紧为 16px 按钮 / 12px 图标 / 零间距）；
  - 悬浮/键盘 focus 类型图标 → 共享 `Popover` 预览该类型当日全部条目（保留 Item 104 能力）；点击类型图标 → 面板弹出 + 类型筛选；点击 `+` → 面板当日全部；
  - 非本月日期整格 `opacity-45` 弱化；星期表头固定高 32–38px（`h-8 md:h-9`）、单行不换行、12/600/1.4 居中、与网格同列对齐；
  - **矮/窄视口不重叠（Item 125）**：格内三段纵向 flex（栈可压缩 + 图标行固定）→ 任何视口高度不重叠；阈值：`max-height:700px` 格内边距 4px、`max-height:620px` 隐藏农历、`max-height:520px` 隐藏图标行；实测 1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 与 6 行月全格 overlapPx = 0 且内容不被裁切；
  - 键盘可达：日期热区为原生 `<button>`（`data-calendar-date`，Enter/Space 选中、`aria-pressed={isSelected}`）。
- **一屏不滚动**：1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 下 `main` 为 `overflow-hidden` 且 `scrollH === clientH`；默认无面板 / 面板展开让位收缩（Item 128：默认 400px，<1024 按 40vw 夹持）/ 关闭回原位三种状态下都无页面滚动条 / 无横向溢出、7 列全可见；面板列表内部滚动。
- **移动端降级（<768px）**：不渲染右侧面板（无槽位 / 无 `CalendarDayPanel`）；紧凑月历（`data-calendar-compact`，42 格 52×44，一页不滚动）+ 底部 `MobileSheet` 当日清单（点日期弹出）；格子内仍只放对象类型图标（`CalendarCellGroupsCompact`，48px 预算：图标 12px + `+` 图标，无计数文案）；选中 / 今天同样是 20px 圆形标识；当日议程区默认跟随今天（`dayPanel ?? selectedKey ?? todayKey`）；点遮罩 / 关闭按钮关闭 Sheet。
- **手机紧凑月历文案规则（沿用 Item 113，Item 117 字号校准）**：行 1 日期数字（12/17 `text-label`）+ 农历/节气/节日/法定假文案（11/16 `text-meta`，≤2 字缩写，`compactCalendarLabel`，完整文案保留在 `title`/`aria`）+ 休/班角标（`.sg-calendar__dayoff` 11/600）；整格日期热区（≥44px）；点类型图标 → 该类型条目 Sheet（可「当日全部」回退）；点 `+` → 当日全部；文案优先级沿用 core `calendarDayInfo`。
- **未纳入（可选 / 遗留）**：面板底部「快速新建当前日期对象入口」（需 App 级创建对象接线，未改 `App.tsx`）；独立「视图设置」入口（Item 125 移除图例后工具栏右侧只保留统计计数）；二级详情态未单独放关闭按钮（走「返回X」回列表 + Esc 两段）；点非本月尾格日期沿用 Item 124 跨月即关闭行为。
