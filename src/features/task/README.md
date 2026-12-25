# 任务对象（task）视图 · 接线说明

对标 **Linear**（状态列流转、权限边界、执行日志）+ **GitHub Issues**（状态筛选、可追溯产物、标签）。

## 导出

```tsx
import TaskView from './features/task/TaskView'; // default export
```

`TaskViewProps`（与 `features/idea/IdeaView.tsx` 接口对齐）：

| Prop | 说明 |
| --- | --- |
| `objects: ShiguangObject[]` | 全量对象，内部只过滤 `SPEC_URNS.TASK` 且未软删 |
| `blobsById: Record<string, BlobRecord>` | 产物缩略图 / 下载 |
| `onSelect(obj)` | 行 / 卡片点击 |
| `selectedObjectId?: string \| null` | 传入时在视图内内嵌渲染 `TaskDetailView` |
| `onBack?()` | 详情返回列表 |
| `onApproveTask?(obj)` | 授权并继续执行（等价 `handleApproveTask`） |
| `onSetState?(obj, next: TaskState)` | 标记完成 / 失败等状态切换 |
| `onSaveField?(obj, path, value)` | 详情 title / content / summary 保存（同 `applyHumanFieldPatch`） |
| `onSaveTags?(obj, tags)` | 标签保存 |
| `onCreate?()` / `onGoCapture?()` / `onOpenMetadata?()` | 页头、空状态、元数据抽屉 |

## App.tsx 接线建议（owner 执行）

```tsx
import TaskView from './features/task/TaskView';

// renderObjectPane() 内，idea 分支之后新增：
) : paneView === 'task' ? (
  <TaskView
    objects={typeObjects}
    blobsById={blobsById}
    selectedObjectId={
      selectedObject && selectedObject.spec_urn === SPEC_URNS.TASK && view === paneView
        ? selectedObject.object_id
        : null
    }
    onSelect={(o) => openObjectById(o.object_id)}
    onBack={() => setSelectedObjectId(null)}
    onApproveTask={handleApproveTask}
    // onSetState 可不传：只要有 onSaveField，标记完成/失败会自动派生
    // completed_at 并追加一条带时间戳的执行日志；若想复用 App 自己的派生逻辑再传。
    onSaveField={applyHumanFieldPatch}
    onSaveTags={handleSaveTags}
    onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
    onGoCapture={() => navigateView('capture')}
    onOpenMetadata={() => { setTocOpen(false); setMetaOpen((open) => !open); }}
  />
) : (
  /* 既有 ObjectCard 兜底 */
)
```

注意：`renderObjectPane()` 顶部的 `if (selectedObject && view === paneView)` 分支会先返回
`ObjectWorkspace`。若希望任务详情使用本视图的「执行目标 / 产物 / 日志时间线 / 授权按钮」，
需让该早返回分支排除 `task`（例如 `paneView !== 'task'`，与 idea / media 内嵌详情的行为一致）；
若保留 `ObjectWorkspace` 作为任务详情，本视图仅作列表 / 看板，object 作用域命令依旧可用
（见下）。

## ScopeComposer 命令（模块加载时注册，`scopeHandler.ts`）

- type 页：`新建任务 X`、`任务：X`、`把 <标题> 设为 running / 完成 / 失败 / 待授权 / 排队中`、`授权 <标题>`。
- object 页：`追加执行说明 X`（→ `payload.summary`）、`追加日志 X`（→ 带 `HH:MM` 时间戳的 `payload.logs`）、
  `标记完成` / `标记失败` / `设为 running`、`授权执行`。

注册写在模块加载期（与 todo handler 一致），因此即使详情由 `ObjectWorkspace` 渲染、
`TaskView` 已卸载，object 作用域命令仍然生效。`registerTaskScopeHandlers()` 仍可幂等重注册。

## Schema（`packages/spec/schemas/task.v1.json`，1.0.0 → 1.1.0）

- 新增可选字段：`requested_by`（string/null，发起人）、`estimate_minutes`（number/null，预估分钟）。
- `merge_rules` 增补两者为 `lww`；`search_index.body_fields` 已含 `content`，未重复。
- `required` / `additionalProperties` / 状态枚举全部保持不变，1.0.0 数据仍可读。

> 后续（owner 级共享改动）：`src/utils/schemaForm.ts` 的 `inferFieldKind` 目前把 number 当 text，
> 通用新建 / 编辑表单会把 `estimate_minutes` 存成字符串；本详情视图已兼容数字字符串显示。

## 核心 helpers（`packages/core/src/task-fields.ts`）

`TASK_STATES` / `TaskState` / `TASK_STATE_LABELS`、`TASK_PERMISSION_SCOPES` / `TaskPermissionScope` /
`TASK_PERMISSION_LABELS`、`normalizeTaskState`、`normalizeTaskPermissionScope`、`taskStateOf`、
`taskPermissionScopeOf`、`taskArtifactsOf`、`taskLogsOf`、`appendTaskLog`、`appendTaskArtifact`、
`buildTaskLogLine`、`splitTaskLogTimestamp`、`resolveTaskStateWord`、`TaskPayload`。

## 验证

- `pnpm lint`（tsc --noEmit）通过。
- 全量单测 158/158 通过；其中本次新增 20 条：
  `packages/core/src/task-fields.test.ts`（6）、`src/features/task/taskUtils.test.ts`（7）、
  `src/features/task/scopeHandler.test.ts`（7）。
- `curl http://localhost:3001` → 200。
- 浏览器实测（临时预览页，已删除）：列表 / 看板 / 状态筛选（全部 + 5 态计数）/ 权限筛选 /
  授权执行（状态→执行中并追加日志）/ 标记完成（派生 completed_at）/ 执行目标 / 产物缩略图+下载 /
  日志时间线 / 移动端（<sm 隐藏产物与日志计数 chip）。
