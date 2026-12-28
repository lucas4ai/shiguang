# Hooks 与可测纯函数

> 代码依据：`src/components/shared/useObjectFilters.tsx`、`src/design/useObjectView.ts`、`src/components/shared/useFocusTrap.ts`、`src/components/shared/toastState.ts`、`src/design/useMobileViewport.ts`。

---

## 1. 原则：逻辑与渲染分离，纯函数优先

- 无 DOM 依赖的逻辑（筛选谓词、列配置、范围聚合、状态机）抽成**具名纯函数**放在 hook 同文件或 `src/utils/*.ts`，并用同目录 `*.test.ts`（`node:test`）覆盖。
- hook 只做 React 生命周期/状态粘合 + 读写 `localStorage` + 调用纯函数。
- 现有测试全部是纯函数/纯逻辑测试（无 jsdom、无 @testing-library）；不要为新 hook 引入 DOM 测试依赖，改为把逻辑下沉成纯函数测。

## 2. 现有共享 hooks / 状态模块

| 模块 | 职责 | 持久化 / 契约 |
| --- | --- | --- |
| `src/components/shared/useObjectFilters.tsx` | 对象页真实筛选 | 导出纯函数 `objectFieldValue` / `matchesObjectFilters`；持久化 `shiguang_filters_<urn>`；`selected === 'all'` 视为不筛 |
| `src/design/useObjectView.ts` | 多视图切换状态 | 纯函数 `getObjectViewStorageKey` / `readObjectView`；持久化 `shiguang_view_<specUrn>`；返回 `animationKey` 供 `motion.viewEnterClass` 过渡；disabled 视图不可选并回退 |
| `src/components/shared/useFocusTrap.ts` | 弹层焦点陷阱 | `role="dialog" aria-modal="true"` 必备：聚焦首元素、Tab 循环、Esc 关闭、焦点归还、背景兄弟节点 `inert`；无 `inert` 降级为仅循环 |
| `src/components/shared/toastState.ts` | Toast 状态机（纯函数） | `appendToast` 按 id 去重、超过 `MAX_VISIBLE_TOASTS=4` 丢弃最旧并返回 `dropped` |
| `src/design/useMobileViewport.ts` | 移动视口断点 | 返回 boolean，驱动 `h-11 sm:h-7` 等移动热区/桌面紧凑尺寸 |

## 3. 阻塞 / 事件订阅范式

- 键盘与全局快捷键走 `src/utils/globalShortcuts.ts` / `objectShortcuts.ts` 的纯判定 + 组件内 `useEffect` 绑定。
- 定时/轮询（提醒轮询、每日结算、任务运行时）逻辑在 `src/utils/reminderTicker.ts` / `dueReminders.ts` / `dailySweep.ts` / `taskRuntime.ts`，App 层只做调度与失败静默（30s 冷却、不阻断 UI）。
- 移动键盘 inset 用 `src/utils/mobileKeyboard.ts`（ADR-020），不要在组件里散写 `visualViewport` 监听。

## 4. localStorage 键命名

- 统一前缀 `shiguang_`，按资源命名：`shiguang_view_<specUrn>`、`shiguang_filters_<urn>`、`shiguang_columns_<name>`、`shiguang_sort_<urn>`、`shiguang_theme`、`shiguang_sidebar_collapsed`、`shiguang_sidebar_width`、`shiguang_auth_token`、`shiguang_search_history` 等。
- 读取必须容错（非法/缺失值回退默认并校验合法枚举，如 `useObjectView` 的 `disabled` 校验）。
- 跨组件共用的 key 由导出常量/纯函数生成（如 `getObjectViewStorageKey`），不要在组件里手拼字符串。

## 5. 反模式

- ❌ 在 hook 里 `any`、忽略依赖数组或无条件每次渲染重建状态。
- ❌ 同一筛选/视图状态在多个组件各存一份 localStorage 而不共享纯函数/键生成器。
- ❌ 在 `useEffect` 里写不可取消的请求并直接 `setState`（需处理卸载竞态，参考既有 `aiClient` 调用模式）。
- ❌ 新增依赖（如状态库）管理本可由 useState + 纯函数 + localStorage 解决的状态。
