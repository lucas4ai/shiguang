# Review of commit `3c00005` — six-object views + shared design contract + scope composer

Reviewed: `git show 3c00005` diff plus the touched code, its callers, the tests, and the core merge layer.
Assumed load: one person, local-first browser app, hundreds of objects (not multi-tenant).

## What this change does

Rebuilds the six object pages (todo / note / media / idea / task / clip) with dedicated views built on a new shared design layer (`src/design`, `src/components/shared`), adds a bottom "scope composer" on home / type / object pages (local command → deterministic Chinese parser → AI triage with `scopeHint` / `allowedSpecUrns` / `targetObjectId` guards), and extends the object schemas (note 1.2, todo 1.2, media / clip / task 1.1, idea `pinned_at`) with new core helpers and 171 new unit tests.

## Must fix (all three fixed in the working tree, not committed)

1. **XSS: `java\tscript:` link slips past the Markdown URL whitelist** (`src/utils/markdown.ts:76-84`)
   - **What this is:** `isSafeRenderUrl` decides whether a Markdown link `[label](url)` may be rendered as `<a href>`.
   - **Problem:** it only `trim()`s the ends. Browsers strip ASCII tab/newline and leading/trailing C0 controls before parsing a URL. `[x](java\tscript:alert(1))` → the scheme regex `^[a-z][a-z0-9+.-]*:` fails because of the tab → the URL is classified as a "relative path" and allowed. The rendered `href="java\tscript:alert(1)"` is resolved by the browser to `javascript:alert(1)` and executes on click. Note bodies and clip snapshots are rendered through this path (AI output, import, paste).
   - **Fix (applied):** normalize exactly like the URL parser (strip leading/trailing C0 + space, remove `\t\n\r`) before the scheme check. Added regression cases in `src/utils/markdown.test.ts`.
   - **If we skip it:** a crafted note/clip body can run script in the app origin on click.

2. **XSS: raw `source_url` rendered as href in two clip surfaces** (`src/components/ObjectCard.tsx:578`, `src/features/ObjectWorkspace.tsx:769`)
   - **What this is:** clip cards (`全部对象` view) and the workspace clip hero put `payload.source_url` straight into `<a href>`.
   - **Problem:** the new clip views (`ClipDetailView`, `ClipListRow`) validate with `safeExternalUrl`, but these two callers were never updated — the safe helper exists and two callers didn't follow. `ObjectFormModal` lets a user type any `source_url`, and imports/AI writes can contain `javascript:alert(1)`; `rel="noopener"` does not stop `javascript:` URLs.
   - **Fix (applied):** both links are gated on `safeExternalUrl` and render the validated URL; unsafe URLs render no link.
   - **If we skip it:** a `javascript:` source URL in a clip is one click away from script execution.

3. **Data loss: human array edits are silently reverted (remove highlight / toggle subtask / delete key point / remove attachment)** (`packages/core/src/sync-merge.ts:175`)
   - **What this is:** `applySyncOp` picks the merge hint from the schema when the op has none. `subtasks`, `highlights`, `key_points`, `media_refs`, `aliases`, `logs`, `timestamps` are declared `append` in the specs.
   - **Problem:** `applyHumanFieldPatch` writes the full array with `op_type: 'set'` and no `merge_hint` → `hint === 'append'` → `mergeArrayAppend` unions the new (shorter/toggled) array with the stored one. Reproduced with `applySyncOp`: removing a clip highlight (`ClipDetailView.removeClipHighlightAt`) leaves `['h1','h2']`; toggling a subtask produces `[{s1,done:true},{s1,done:false}]` (duplicate); deleting a key point / media ref does nothing. Every new removal surface in this commit is affected.
   - **Fix (applied):** spec-level `append` default applies only to additive ops (`op_type === 'add'`); an explicit `merge_hint: 'append'` (AI unions, the media_refs op in App) still appends; plain `set` replaces — the same rule the envelope `tags` path already follows. Added a core test in `packages/core/src/core.test.ts`.
   - **If we skip it:** users cannot delete highlights / key points / attachments or uncheck a subtask; the deleted item quietly reappears on the next refresh.

## Should fix (reported, not changed)

4. **Todo rows cannot be opened from the keyboard** (`src/components/todo/TodoRow.tsx:58-64`) — the row is a `<div onClick>` with no `role="button"`, `tabIndex` or `onKeyDown`, unlike every sibling list row (`ClipListRow`, `IdeaListRow`, `IdeaCard`, `ClipCard` all handle Enter). Keyboard users can toggle status but cannot open a todo. Fix: copy the `role="button" tabIndex={0} onKeyDown(Enter/Space)` pattern from `IdeaListRow`; the checkbox at line 75 also lacks a `focus-visible` ring.

5. **Reminder chip renders no text** (`src/components/todo/TodoRow.tsx:129-137`) — `<MetaChip …>{''}</MetaChip>` shows only a Bell icon; the reminder time exists only in `title`/`aria-label` (and `aria-label` on a plain span is not reliably announced). Fix: render `{formatShortTime(reminderRaw)}`.

6. **Missing tests for new risky parsers** — `src/features/todo/scopeHandler.ts` and `src/features/idea/scopeHandler.ts` are new regex-heavy command routers with no test at all (todo's `todoDates`/`todoUtils` are covered; clip/media/task handlers have tests). `MarkdownRenderer` block parsing (fences, tables, task lists, math) is untested — only the pure helpers in `markdown.ts` are. Fix: one happy-path + one fall-through test per handler; one block-render test.

7. **`parseNaturalWhen` silently rolls invalid ISO dates** (`src/features/todo/todoDates.ts:112-124`) — `2025-13-45` is accepted and becomes `2026-02-14` (JS `Date` rollover); `下个月30号` in January becomes March 2. The 月日 path validates month/day; the ISO path doesn't. Fix: validate month/day and reject when `new Date(y,m,d)` doesn't round-trip.

8. **`TodoCalendar` "today" freezes at mount** (`src/components/todo/TodoCalendar.tsx:48`) — `useMemo(() => new Date(), [])` inside a keep-alive pane never refreshes, so after midnight the today highlight and overdue dots are stale until remount. Fix: compute `new Date()` per render.

9. **Keep-alive × 6 object panes re-render everything on every change** (`src/App.tsx:1761-2050`) — every visited pane stays mounted; `renderObjectPane` re-filters all `objects` per pane per render (not memoized), and `applyHumanFieldPatch` calls `refreshState()` (9 repo queries + 9 setStates) after **every** field patch — a todo status change triggers up to 4 full refreshes. Fine at current scale; will stutter at thousands of objects. Fix: memoize `typeObjects` per pane and coalesce `refreshState`.

10. **`runAITriageForRaw` missing `objects` in `useCallback` deps** (`src/App.tsx:565,1006`) — `routeCapture(...)` reads the memoized `objects` snapshot; the callback is only refreshed when `nextClock` ticks. Small stale window; the dep list is wrong.

11. **`MetaChip` `aria-label` on a plain `<span>`** (`src/components/shared/MetaChip.tsx:88`) — ignored without a role; used on time/status chips. Rely on visible text or `title`.

12. **Clip original-link chip uses `window.open` inside a button** (`src/components/clip/ClipListRow.tsx:61`) — loses Cmd/Ctrl-click and middle-click new-tab; use `<a href target="_blank" rel="noopener noreferrer">` like `ClipDetailView`.

13. **TOC heading anchors can collide across keep-alive panes** (`src/components/ArticleInfoPanel.tsx:67,91`, `src/components/MarkdownRenderer.tsx:300`) — note detail and clip detail renderers can be mounted at once; both emit `id={slug}` (e.g. `设计原则`), and `document.querySelectorAll('[data-md-heading]')` / `jumpToHeading` can hit the hidden pane's heading. Fix: scope queries to the active container or prefix ids with the object id.

14. **`useObjectView` effect depends on an array reference** (`src/design/useObjectView.ts:45-52`) — safe today because callers pass module-level `VIEWS`, but any inline array will re-run the effect + `localStorage.setItem` every render.

15. **`mergeObjectScopedPayload` never lets AI clear a field** (`src/components/shared/scopeActions.ts:229`) — `null` incoming values are skipped; "remove the due date" via AI is impossible. Document or add a clear path.

16. **`ObjectWorkspace` dead spec branches** (`src/features/ObjectWorkspace.tsx:55-62,660-775`) — `renderObjectPane` only routes todo/note into `ObjectWorkspace`; the IDEA/MEDIA/TASK/CLIP `HERO_KEYS`/`EDITABLE_KEYS` and hero renderers (incl. the clip hero link hardened above) are unreachable. Delete or comment.

17. **TaskDetailView tag click deletes the tag immediately** (`src/components/task/TaskDetailView.tsx:213-230`) — clicking a tag on the detail page removes it with no confirmation/undo (destructive action, single click).

## Nice to have

18. `src/components/todo/TodoCalendar.tsx:30` — `WEEKDAY_MS` unused constant.
19. `src/components/shared/scopeActions.ts:19-20` — two imports from the same `statusSemantics` module; merge into one line.
20. Duplication: `toLocalInput`/`localInputToIso` in 3 files (`ObjectWorkspace`, `IdeaDetailView`, `NotePropertiesEditor`); `valuesEqual` in 4; `normalize*Title` + `fuzzyMatch*` in 4 object folders; `formatDueMeta`/`formatWhenForMessage`/`formatShortTime` each re-implement 今天/明天 day math — one shared helper each removes ~150 lines.
21. `TodoRow` and `ObjectCard`'s `TodoCard` are two renderers for the same todo (board + 全部对象 use the old one) — they will drift.

## Web Interface Guidelines review (file:line)

### src/components/shared/ScopeComposer.tsx
- ScopeComposer.tsx:229-237 — input missing `autocomplete="off"` / `name` (password-manager trigger; guideline: `autocomplete="off"` on non-auth fields)
- ScopeComposer.tsx:263 — ✓ aria-label / aria-busy / spinner / sr-only aria-live / label htmlFor all present
- ScopeComposer.tsx:180-184 — attachment thumb `<img>` has class dims (h-5 w-5) but no `width`/`height` attrs (minor CLS)
- ScopeComposer.tsx:246-255 — hidden file input aria-hidden + tabIndex -1 ✓

### src/components/shared/ScopeSelector.tsx
- ScopeSelector.tsx:86 — dropdown uses `role="dialog"` without focus management / focus trap / focus return; use a listbox/group role or move focus inside and return it on close
- ScopeSelector.tsx:60 — ✓ aria-expanded / aria-haspopup / aria-controls; Esc + outside click close ✓

### src/components/shared/MetaChip.tsx
- MetaChip.tsx:88 — `aria-label` on plain span (ignored by AT)
- MetaChip.tsx:68 — ✓ button variant has aria-label + focus ring

### src/components/shared/SectionGroup.tsx
- SectionGroup.tsx:54-56 — ✓ aria-expanded / aria-controls; collapse animates `grid-template-rows` (layout prop; guideline: transform/opacity only) — reduced-motion covered
- SectionGroup.tsx:75 — `role="region"` on every group body creates many landmarks; consider removing

### src/components/shared/ObjectPageHeader.tsx
- ObjectPageHeader.tsx:15,30 — `titleId` computed but never used as `aria-labelledby`; h2 truncate ✓ (balance inherited)

### src/components/shared/StatusBadge.tsx / EmptyState.tsx / ViewSwitcher.tsx
- ✓ pass (EmptyState role=status; UnderlineTabBar tablist/tab/aria-selected + arrow keys)

### src/components/todo/TodoRow.tsx
- TodoRow.tsx:58-64 — `<div onClick>` row: no role, tabIndex or keyboard handler (anti-pattern; keyboard cannot open detail)
- TodoRow.tsx:75 — checkbox button lacks `focus-visible` ring
- TodoRow.tsx:129-137 — reminder MetaChip children `{''}` (no visible text)
- TodoRow.tsx:96-103 — title truncate + `title` attr ✓; strike-through uses `motion-reduce:transition-none` ✓

### src/components/todo/TodoCalendar.tsx
- TodoCalendar.tsx:143,173 — `role="row"` / `role="gridcell"` used without a `role="grid"` container (invalid ARIA nesting)
- TodoCalendar.tsx:48 — stale `today` after midnight in keep-alive (see Should fix 8)
- TodoCalendar.tsx:112-135 — month nav buttons aria-label ✓
- TodoCalendar.tsx:162-168 — date button aria-label + aria-pressed ✓
- TodoCalendar.tsx:241 — copy says "点击日期上的数字关闭此清单" (interaction hint mismatched with the close button)

### src/features/TodoView.tsx
- TodoView.tsx:467 — placeholder `添加待办，回车创建` doesn't end with `…`
- TodoView.tsx:460-474 — quick-add input has aria-label, no `autocomplete="off"` / name
- TodoView.tsx:395-406 — status filter buttons aria-pressed ✓; board columns aria-label ✓

### src/components/idea/IdeaCard.tsx
- IdeaCard.tsx:88-97 — article tabIndex + Enter ✓ (no Space; acceptable for article)
- IdeaCard.tsx:104 — `<Pin aria-label="已置顶">` decorative icon should be aria-hidden (card aria-label already says 已置顶)
- IdeaCard.tsx:127-137 — line-clamp ✓

### src/components/idea/IdeaDetailView.tsx
- IdeaDetailView.tsx:128 — placeholder `+ 标签` doesn't end with `…`
- IdeaDetailView.tsx:293,401,438,469,506 — placeholders without `…` (question style)
- IdeaDetailView.tsx:421-427,576-585 — textarea/date inputs have labels ✓

### src/features/idea/IdeaView.tsx
- IdeaView.tsx:277 — `aria-label` on a plain div (ignored; needs a role)
- IdeaView.tsx:239-243 — select aria-label ✓

### src/components/clip/ClipDetailView.tsx
- ClipDetailView.tsx:283 — placeholder `追加高亮摘录，Enter 提交` no `…`
- ClipDetailView.tsx:166-177 — external link is `<a>` + rel noopener ✓
- ClipDetailView.tsx:203-215 — delete button reveals on focus-visible ✓

### src/components/clip/ClipListRow.tsx
- ClipListRow.tsx:61 — original link is a button calling `window.open` (should be `<a>`)
- ClipListRow.tsx:30-40 — role=button tabIndex + Enter ✓; nested button with stopPropagation (ARIA smell, works)

### src/components/clip/ClipCard.tsx
- ClipCard.tsx:27-33 — tabIndex + Enter ✓

### src/components/media/MediaTile.tsx
- MediaTile.tsx:64-73 — `<img>` no width/height attrs (aspect-square wrapper guards CLS); loading=lazy ✓; alt ✓
- MediaTile.tsx:56 — button aria-label ✓; focus-visible ✓

### src/components/media/MediaDetail.tsx
- MediaDetail.tsx:79 — hero `<img>` no width/height → CLS on load
- MediaDetail.tsx:92-104 — image dot buttons 6px hit target (<24px)
- MediaDetail.tsx:119-131 — audio/video aria-label ✓
- MediaDetail.tsx:251 — decorative thumb alt="" ✓

### src/components/media/MediaLightbox.tsx
- MediaLightbox.tsx:70-74 — focus moves to prev button, but no focus trap / focus restore on close (`aria-modal` dialog)
- MediaLightbox.tsx:127 — `<img>` no width/height (fullscreen, minor)
- ✓ Esc / arrows / Enter zoom keyboard handlers

### src/components/task/TaskDetailView.tsx
- TaskDetailView.tsx:96 — artifact thumb img no dims (h-10 w-10 class reserves)
- TaskDetailView.tsx:342,438 — placeholders without `…`
- TaskDetailView.tsx:213-230 — clicking a tag deletes it with no confirmation/undo (destructive)

### src/features/task/TaskView.tsx
- TaskView.tsx:100-130 — Ctrl+B guarded from inputs and hidden panes ✓; documented in meta ✓
- TaskView.tsx:230-240 — selects aria-label ✓

### src/features/NotesView.tsx
- NotesView.tsx:300 — `<tr onClick>` not keyboard focusable (inner title button gives a path)
- NotesView.tsx:167 — cover img no width/height (h-28 container reserves)
- NotesView.tsx:146-153 — card role=button tabIndex + Enter/Space ✓

### src/features/NoteBodyPanel.tsx
- NoteBodyPanel.tsx:328 — placeholder contains `$$...$$` (ASCII dots, code token)
- NoteBodyPanel.tsx:318-332 — textarea aria-label ✓; Ctrl+S ✓
- NoteBodyPanel.tsx:284-292 — toolbar buttons aria-label ✓

### src/features/ObjectWorkspace.tsx
- ObjectWorkspace.tsx:237 — placeholder `+ 标签` no `…`
- ObjectWorkspace.tsx:479-484 — `<label htmlFor>` points at a `<div>` (`workspace-field-*`), not a control — invalid label association
- ObjectWorkspace.tsx:148,895 — imgs without width/height (container-limited)

### src/components/ArticleInfoPanel.tsx
- ArticleInfoPanel.tsx:221 — cover img no width/height, no loading=lazy
- ✓ Esc closes, close button aria-label; drawer has no focus trap

### src/features/CaptureComposer.tsx
- CaptureComposer.tsx:857 — sr-only label ✓; onPaste doesn't preventDefault ✓
- CaptureComposer.tsx:177-186,196 — reduced-motion honored for rAF marquee and hint interval ✓

### index.css / index.html
- index.css — no `color-scheme: dark` on `.dark` / `<html>` (native scrollbars and form controls stay light in dark theme)
- index.css — no `overscroll-behavior: contain` on drawers / lightbox
- `touch-action: manipulation` not set
- reduced-motion block covers the new `.sg-object-view-enter`, `.sg-section-collapse`, `.sg-todo-*` ✓; `.sg-composer-shell` transform transition not in the block
- text-wrap: balance on h1–h4 ✓; tabular-nums used across counts/timestamps ✓

### Global
- Lists >50 items not virtualized (NotesView table/cards, TodoView rows, MediaView grid) — guideline
- No `beforeunload` guard for unsaved drafts (NoteBodyPanel autosaves ≤1.2 s, mitigates)
- Filters/views live in localStorage, not the URL — intentional for a local-first SPA

## Verdict

**Verdict: fix 1, 2 and 3 first.** All three are fixed in the working tree (uncommitted). Re-run: `pnpm lint` (tsc 0 errors), 172/172 unit tests pass (was 171 + 1 new core test + 4 new URL assertions), `curl localhost:3001` → 200.

## Lean

- ~150 lines removable: 4 near-copy `fuzzyMatch*` + `normalize*Title` helpers, 3 copies of `toLocalInput`/`localInputToIso`, 4 copies of `valuesEqual`, dead `ObjectWorkspace` spec branches, unused `WEEKDAY_MS`.

## Not checked

- No browser-level verification of Mermaid / KaTeX rendering (code-read only: mermaid `securityLevel: 'strict'`, KaTeX default `trust: false` — both look safe).
- `server.js` is a checked-in bundle; only diffed against `server/ai/prompt.ts`, not rebuilt.
