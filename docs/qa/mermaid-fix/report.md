# 笔记 ```mermaid 流程图线上渲染失败（`渲染失败：A is not a function`）修复报告

日期：2026-12-29 ｜ 范围：`src/components/MermaidBlock.tsx`、`src/utils/mermaidDiagram.ts`、`vite.config.ts`、`package.json`（mermaid）
截图：[`before-iphone-390x844-light.png`](./before-iphone-390x844-light.png) / [`after-iphone-390x844-light.png`](./after-iphone-390x844-light.png) / [`after-iphone-390x844-dark.png`](./after-iphone-390x844-dark.png) / [`after-desktop-light.png`](./after-desktop-light.png) / [`after-desktop-dark.png`](./after-desktop-dark.png)

## 1. 现象与复现

被 Owner 读到的笔记是演示数据集里的「多模态输入分流协议设计草案」（`obj_note_05`，`src/adapters/seed-data.ts`），正文里的图正是：

```mermaid
flowchart LR
  A[原始输入] --> B{AI 分流}
  B --> C[todo 待办]
  B --> D[note 笔记]
  B --> E[media 视觉]
  C & D & E --> F[field_locks 护栏]
  F --> G[SyncOp 合并]
```

复现（生产构建，不是 dev）：

```bash
pnpm build && NODE_ENV=production PORT=3210 SHIGUANG_DATA_DIR=<临时目录> node server.js
# 浏览器打开 → 对象 → 笔记 → 打开「多模态输入分流协议设计草案」
# 流程图卡片显示：渲染失败：A is not a function（下面跟源码）
```

结论：**这不是 iOS Safari 的问题**——同一个生产构建在桌面 Chromium（Orca built-in browser，UA 为桌面）上同样 100% 复现；`dev`（vite middleware 模式）反而不复现。

## 2. 根因（有证据，不是猜的）

抓到的错误栈（在生产构建页面里直接 `import()` mermaid 的 chunk 复现）：

```
TypeError: A is not a function
    at ta (http://…/assets/vendor-CU-6gWdF.js:66:20045)
    at http://…/assets/vendor-CU-6gWdF.js:66:19874
```

对应构建产物（mermaid 10.9.3 + `vite.config.ts` 的 `codeSplitting.maxSize: 320 * 1024`）：

| 事实 | 证据 |
| --- | --- |
| mermaid 被全局 `maxSize` 按体积切成了多个互相 import 的 chunk | `vendor-NVjdMb94.js`（mermaid 核心：`getConfig` 等）与 `vendor-CU-*.js` 等 5 个 chunk 互相出现在对方的 `import` 里（`grep -l vendor-CU-6gWdF *.js` → `vendor-NVjdMb94`、`vendor-DBdWyKxk`、`vendor-Duu7ZKhO`、`vendor-BKLLX40U` …） |
| 循环链 | `vendor-NVjdMb94` → `vendor-DBdWyKxk` → `vendor-CU-6gWdF` → `vendor-NVjdMb94` |
| 崩点在模块顶层求值 | `vendor-CU-*.js` 里 `… var K = ta(), …` 顶层就调用 `ta()`；`function ta(){ let e = A(); return T(E.xyChart, e.xyChart) }`，而 `A` 是 `import { y as A } from "./vendor-NVjdMb94.js"`（= `getConfig`） |
| `getConfig` 还没赋值 | `vendor-NVjdMb94.js` 里 `B = () => R({}, no)`（rolldown 把 `const/let` 压成逗号链 `var`），循环里 `CU-6gWdF` 先求值，`B` 仍是 `undefined` → Safari / Chrome 都是 `A is not a function`（Safari 多带一段 `(In 'A()', 'A' is undefined)`） |
| 为什么 dev 不复现 | dev 走 dep 预打包，mermaid 是单个 optimized 文件（无跨 chunk 循环），所以只有**生产构建**暴露 |

**一句话根因**：R6 拆包引入的全局 `codeSplitting.maxSize` 把 mermaid 内部本来「单模块 + 顶层读取全局 config」的代码按体积切成了互相循环 import 的多个 chunk，rolldown 的求值顺序让 `getConfig()` 在定义之前被调用 → 生产构建必崩。mermaid 10.9.3 与 Safari 的兼容性、动态 import 分包加载本身、`initialize`/`render` 时序都不是本次崩因（但后两项确实有隐患，一并加固，见 §3）。

## 3. 修复方案

1. **拆包（真正的修复）**：`vite.config.ts` 增加 `vendor-mermaid` 分组，优先级 50、`maxSize: Infinity`、`includeDependenciesRecursively: false`：
   - mermaid 的所有 dist 模块整包一个按需异步 chunk（构建产物 `vendor-mermaid-*.js` ≈ 1.44 MB / gzip 376 KB，只在笔记里真有 ```mermaid 时才拉）；
   - 不吞 `cytoscape` / `katex` 等与主应用共享的依赖（避免把 mermaid 拖进图谱/公式首屏）；
   - 不再有 mermaid 内部跨 chunk 循环。
2. **升级 mermaid 10.9.3 → 11.17.2（exact 锁定，`pnpm add -E`）**：API 兼容（`initialize` + 异步 `render`）；顺带把传递依赖 dompurify 3.1.6 → 3.5.2，`pnpm audit --audit-level=high` 从「1 high（GHSA-hrxw-jjj6-2g2j，mermaid→dompurify）+ 25 moderate」降到「1 low」。
3. **`MermaidBlock` 加固**（拆出纯逻辑 `src/utils/mermaidDiagram.ts`）：
   - 模块级缓存 `import('mermaid')`（失败不写死，下次重试）；`initialize` 按主题只做一次；所有 `render` 走同一条**串行队列**（mermaid 的 config / 临时 DOM 是全局状态，同屏多张图并发会互踩）；每次渲染用工厂生成的**唯一 id**（`mmd_<nonce>_<n>`）；
   - 主题：读 `document.documentElement.classList.contains('dark')`（与 App 一致）+ `MutationObserver` 跟随切换；浅色/暗色各一套 `themeVariables`（浅：#eaf0ee 底 / #1f2933 字；暗：#1c2a28 底 / #e8eef0 字，暗色 `background` #0f1518）；
   - 移动端可读性：`flowchart.useMaxWidth: false` + 卡片 `overflow-x-auto`，手机（390px）保持自然尺寸 813px + 横向滚动（标签 14px 正常字号，不再被压成 ~6px）；≥640px（`sm:`）仍 `max-w-full` 自适应收进卡片，不出现横向滚动；
   - 降级路径保留：语法错误仍显示「渲染失败：<mermaid 原话>」+ 源码 + 查看/收起源码按钮；`securityLevel: 'strict'` 不变；渲染失败/加载失败都不阻塞笔记编辑与页面滚动。
4. **回归测试**：`src/utils/mermaidDiagram.test.ts`（7 条）：主题映射、两套配色的可读性/安全性/`useMaxWidth:false`、串行队列严格串行且前一个失败不堵后面、唯一 id、错误文案兜底、以及 `vite.config.ts` 的 `vendor-mermaid` 分组配置守卫（防有人删掉 `maxSize: Infinity` 把线上再搞崩）。

## 4. 验证

| 项 | 结果 |
| --- | --- |
| `pnpm check` | 全绿：`tsc --noEmit` 0 错；`1379 tests / 1360 pass / 0 fail`（19 skip 为 AI 真端点不可达用例）；`vite build` 通过，产物含 `vendor-mermaid-*.js` 单 chunk（≈1.44 MB / gzip 376 KB） |
| 生产构建实测（Chromium 桌面，1215px） | 修复前：`渲染失败：A is not a function`；修复后：渲染成功，`C & D & E --> F` 三路并入「field_locks 护栏」，中文标签正常，svg 693px 收进卡片无横向滚动 |
| iPhone UA / 390×844（`viewport --mobile`，UA 为 iPhone CriOS 17_0） | 修复前：失败文案 + 源码；修复后：浅/暗两套配色都渲染成功，svg 自然宽 813px、卡片内横向滚动（`scrollLeft` 16→200 生效），页面本身 `documentElement.scrollWidth = 390` 不被撑破 |
| 暗色主题 | 桌面 + 手机均渲染，转换由 `MutationObserver` 触发重渲染（判断依据：svg 内联 style 从 `fill:#1f2933` 变到暗色变量） |
| 同屏两张图并发 | 同一笔记塞入两张 flowchart（LR + TD），两个 svg 都渲染成功、无报错（队列串行） |
| 错误降级 | 把正文改成 `flowchart XX / A -->`，显示 `渲染失败：Lexical error on line 1. Unrecognized text.` + 源码；编辑模式可继续改字、切回阅读即重渲染 |
| 未使用的旧行为 | dev 模式行为不变（mermaid 仍懒加载） |

> 说明：本机没有真实 WebKit/iOS Safari，浏览器实测用的是 Orca 内置浏览器（Chromium 内核）+ iPhone UA/视口。Safari 侧的间接保证：① 崩因与引擎无关（Chromium 同样复现，修掉的是 chunk 循环，不是 Safari 特性分支）；② Vite 8 默认 `build.target` 为 `chrome111 / edge111 / firefox114 / safari16.4 / ios16.4`，产物语法面向 iOS Safari 16.4+；③ mermaid 11.17.2 只走标准 ESM + 已支持的 API（无 Safari 私有限制）。上线后建议 Owner 在真机 iPhone Safari 复看一次该笔记确认。

## 5. 遗留 / 建议

- **真实 iOS Safari 真机复看**（上面的引擎限制，唯一没覆盖到的一环）。
- `vendor-mermaid` 单 chunk 1.44 MB raw / 376 KB gzip（懒加载，首屏不受影响）；若日后想再减小，可改为「只让 mermaid.core 单 chunk、把 `flowchart-elk`/`cytoscape` 之类大图类型留在按需 chunk」——但必须保证同一模块图内不出现跨 chunk 循环，风险高、收益小，暂不建议动。
- `pnpm audit` 还剩 1 low（与本次无关）。
- 发版后线上要重新构建/部署（`dist` 不带进 git），并让 Edge/Safari 客户端清一次旧 `index.html` 缓存（已有 `no-cache` 策略，正常会自动拿到新 hash 的 chunk）。
