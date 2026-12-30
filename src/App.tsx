import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Bookmark, Boxes, CalendarDays, CheckSquare, ChevronRight, Cpu, FileText, History, Image as ImageIcon, Inbox, Keyboard, Layers, Loader2, PenLine, Plus, Search, Settings, Sparkles, Trash2, Users, Wallet, X } from 'lucide-react';
import {
  SPEC_URNS,
  answerTextOf,
  applySyncOp,
  buildCaptureUpdateOps,
  buildDefaultSelfAttendeeRelation,
  buildIdempotencyKey,
  buildMergedIntoRelation,
  buildNoteEditPatch,
  buildNotePayload,
  buildPurgeOp,
  buildRestoreOp,
  buildSoftDeleteOp,
  buildTodoStatusPatch,
  cropPayloadForWrite,
  defaultSelfContactId,
  deriveContactReminderAt,
  findSelfContact,
  isSelfContactProtected,
  normalizeTodoStatus,
  getSpec,
  listSpecs,
  mergeAISettings,
  mergedIntoReason,
  mergedIntoTargetId,
  normalizeTaskState,
  matchWikiLinkToNotes,
  parseObjectReferences,
  parseWikiLinks,
  planAttendeeRelationSync,
  deriveRecurrenceReminderAt,
  describeRecurrenceRule,
  normalizeRecurrenceRule,
  registerSpec,
  unregisterSpec,
  routeCapture,
  sanitizeAgentSteps,
  sanitizeAnswer,
  tickHLC,
  validateObjectPayload,
  type AISettings,
  type ActivityLog,
  type BlobRecord,
  type CaptureRoute,
  type ExportBundle,
  type NotePayload,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingOutputRef,
  type ProcessingRun,
  type RawEntry,
  type SearchDoc,
  type ShiguangObject,
  type SpecDefinition,
  type SyncOp,
  type SyncSettings,
  type TodoStatus,
  type AiDebugLog,
  type AiDebugLogFeedback,
  type AssistedPreference,
  type AgentObservation,
  type DebugLogVerdict,
} from '@shiguang/core';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  repository,
  type RepoHealth,
} from './adapters/repository';
import { ObjectCard } from './components/ObjectCard';
import { useFocusTrap } from './components/shared/useFocusTrap';
import { ObjectMetaPanel } from './components/ObjectMetaPanel';
import { IdeaDetailView } from './components/idea/IdeaDetailView';
import { TaskDetailView } from './components/task/TaskDetailView';
import { MediaDetail } from './components/media/MediaDetail';
import { DetailScaffold } from './components/shared/DetailScaffold';
import { DetailPanelActions } from './components/shared/DetailPanel';
import { ObjectDetailDrawer } from './components/shared/ObjectDetailDrawer';
import { NotesView } from './features/NotesView';
import MediaView from './features/media/MediaView';
import IdeaView from './features/idea/IdeaView';
import TaskView from './features/task/TaskView';
import ClipView from './features/clip/ClipView';
import {
  clipContentOf,
  clipHostnameOf,
  clipSourceUrlOf,
} from './features/clip/clipUtils';
import {
  buildCaptureFallbackNote,
  captureClip,
  fetchPageForAgent,
  type ClipCaptureSuccess,
} from './services/clipCaptureClient';
import BillView from './features/bill/BillView';
import EventView from './features/event/EventView';
import ContactView from './features/contact/ContactView';
import GenericObjectView from './features/custom/GenericObjectView';
import {
  buildBillPaidPatch,
} from './features/bill/billUtils';
import {
  BUILTIN_NAV_SPECS,
  BUILTIN_SPEC_URNS,
  buildSidebarNavSkeleton,
  customViewIdForSpec,
  deriveObjectMenu,
  getViewIdForSpec,
  isCustomSpecUrn,
  isValidSpecFilterValue,
} from './utils/objectMenu';
import { validateCustomSpecRow } from '@shiguang/core';
import { applySpecCreationDefaults } from './utils/objectDefaults';
import { ProgressiveSidebar, type SidebarNavItem } from './components/ProgressiveSidebar';
import { MobileTabBar } from './components/MobileTabBar';
import { UnderlineTabBar } from './components/UnderlineTabBar';
import { CaptureRoutePrompt } from './features/CaptureRoutePrompt';
import { HomeDigestPanel } from './features/home/HomeDigestPanel';
import {
  ingestStore,
  isActiveIngestStage,
  makeIngestPreview,
} from './features/ingest/ingestStore';
import { IngestStatusBar } from './features/ingest/IngestStatusBar';
import {
  isToastExpired,
  pauseToastDeadline,
  resumeToastDeadline,
  startToastDeadline,
} from './components/shared/toastState';
import { useMobileKeyboard } from './utils/mobileKeyboard';
import { OBJECT_SPACING } from './design/designTokens';
import {
  ScopeComposer,
  buildMergeTargetOps,
  buildScopeHint,
  filterTriageItemsByScope,
  formatTriageOutputLines,
  formatTriageOutputsNotice,
  parseTriageMessageLines,
  mergeObjectScopedPayload,
  mergeObjectPayloads,
  parseLocalObjectCommand,
  resolveAllowedSpecUrns,
  resolveScopeTarget,
  runScopeActionHandlers,
  ToastHost,
  ResultDock,
  MobileComposerDock,
  appendToastWithPin,
  removeToast,
  removeToastLine,
  ShortcutHelp,
  type ScopeActionContext,
  type ScopeComposerExtras,
  type ScopeComposerScope,
  type ToastItem,
  type ToastLine,
} from './components/shared';
import type { ComposerDraftHandle } from './features/CaptureComposer';
import {
  CompletionFeedbackLayer,
  type CompletionFeedbackIntent,
} from './components/shared/CompletionFeedbackLayer';
import {
  classifyStatusTransition,
  emitCompletionEvent,
  motionEffectsEnabled,
  noteTodoCompletion,
  playCompletionChime,
  readFeedbackPrefs,
  subscribeCompletionEvents,
  subscribeFeedbackPrefs,
  writeFeedbackPrefs,
  type CompletionFeedbackPrefs,
  type StatusFeedbackKind,
} from './utils/completionFeedback';
import {
  UNDO_WINDOW_MS,
  createUndoBatch,
  finalizeUndoBatch,
  recordUndoObjectBefore,
  recordUndoRelationSnapshot,
  rollbackUndoBatch,
  type UndoBatch,
} from './utils/undoBatch';
import { installGlobalShortcuts } from './utils/globalShortcuts';
import { aiTagsOfObject, buildTagSources, reconcileTagSources } from './utils/aiTags';
import { inferTimeOfDayAnnotation } from './utils/timeOfDayAnnotation';
import { buildCandidateBlock, matchAttendeeContacts } from './utils/candidateObjects';
import {
  attendeeContactIdsFromResolution,
  buildAttendeeContactsPayload,
  describeAttendeeFollowups,
  type AttendeeResolution,
} from './utils/attendeeResolution';
import { getExtractedText } from './services/docParseClient';
import { fetchVisionAvailable } from './services/aiClient';
import { authFetch, isUnauthorizedError, onUnauthorized, setAuthToken } from './services/authToken';
import { describeRequestFailure, resilientFetch, TRIAGE_REQUEST_TIMEOUT_MS } from './services/resilientFetch';
import { LoginGate } from './features/auth/LoginGate';
import {
  buildAnswerCardState,
  collectAnswerAllowedIds,
  redactSensitiveAnswer,
  resolveClientAnswer,
  type AnswerCardScope,
  type AnswerCardState,
} from './utils/answerDisplay';
import {
  buildAgentSchemaDigest,
  decideAgentFetchPermission,
  detectAgentIntent,
  executeAgentLoop,
  executeAgentPlan,
  formatAgentOutcomeNotice,
  resolveAgentPermissionScopes,
  type AgentLoopOutcome,
  type AgentPlanContext,
  type AgentPlanOutcome,
} from './utils/agentOrchestrator';
import {
  buildTaskAwaitingApprovalUpdate,
  buildTaskCancelUpdate,
  buildTaskCompletionUpdate,
  buildTaskPendingPlan,
  buildTaskRoundUpdate,
  buildTaskRuntimeCreatePayload,
  buildTaskStartUpdate,
  planTaskIntent,
  readTaskPendingPlan,
} from './utils/taskRuntime';

/** Result of one AI triage write pass (caller turns it into a toast). */
interface TriageRunOutcome {
  affectedIds: string[];
  kind: 'info' | 'error';
  message: string;
  /** 多对象结果按对象分行的 toast 摘要（每行带 objectId）。 */
  lines?: ToastLine[];
}
import './components/shared/objectCommands';
import './features/event/scopeHandler';
import './features/contact/scopeHandler';
import './features/note/scopeHandler';
import { ObjectFormModal } from './features/ObjectFormModal';
import { ObjectWorkspace } from './features/ObjectWorkspace';
import { PendingReviewView } from './features/PendingReviewView';
import {
  decidePendingReview,
  listPendingReviews,
  loadExpiryConfig,
  loadExpiryUndoLedger,
  runExpiryPolicy,
  saveExpiryConfig,
  shouldRunExpiryPolicy,
  undoExpiryEntry,
  EXPIRY_LAST_RUN_KEY,
  type ExpiryUndoEntry,
  type PendingDecision,
  type PendingReviewEntry,
} from './utils/expiryPolicy';
import { FieldConfigProvider } from './design/fieldConfig';
import {
  OBJECT_FIELD_CONFIG_META_KEY,
  loadCachedFieldConfigs,
  normalizeFieldConfigMap,
  saveCachedFieldConfigs,
  withSpecFieldConfig,
  type ObjectFieldConfig,
  type ObjectFieldConfigMap,
} from './utils/objectFieldConfig';
import { semanticRetriever } from './services/semanticRetriever';
import { SearchView } from './features/SearchView';
import { HistoryView } from './features/HistoryView';
import { TodoView } from './features/TodoView';
import { mapNestedSubtask, readNestedSubtasks } from './features/todo/todoUtils';
import GlobalCalendarView from './features/GlobalCalendarView';
import { SettingsView } from './features/SettingsView';
import { TrashView } from './components/shared/TrashView';
import { randomId } from './utils/crypto';
import { recordSearchTerm } from './utils/searchHistory';
import {
  buildIntentRulesHint,
  cloneDefaultIntentRules,
  INTENT_RULES_META_KEY,
  resolveIntentRules,
  type IntentRule,
} from './utils/intentRules';
import {
  bundleToMarkdownArchive,
  getObjectTitle,
  getSpecLabel,
  triggerFileDownload,
} from './utils/format';
import { buildAnswerEvidenceRows } from './utils/answerEvidence';import {
  AI_DEBUG_LOGS_META_KEY,
  REJECT_AUTO_NOTE,
  createDebugLogRecorder,
  describeDebugScope,
  readDebugLogsEnabled,
  writeDebugLogsEnabledLocal,
  type DebugLogRecorder,
} from './utils/aiDebugLog';
import {
  buildPreferenceContext,
  clusterPreferenceCandidates,
  distillPreferenceCandidates,
  loadAssistedPreferences,
  saveAssistedPreferences,
  withPreferenceBlock,
} from './utils/assistantPreferences';
import {
  DAILY_SWEEP_ENABLED_KEY,
  DAILY_SWEEP_LAST_AT_KEY,
  DAILY_SWEEP_LAST_SUMMARY_KEY,
  dailySweepSpecLabel,
  hasDailySweepReport,
  runDailySweep,
  shouldRunSweep,
  type DailySweepSummary,
} from './utils/dailySweep';
import {
  runDueReminderPass,
  shouldRunReminderPass,
  type DueReminderToastPayload,
} from './utils/dueReminders';
import { createReminderTicker } from './utils/reminderTicker';

type BuiltinObjectView =
  | 'todo'
  | 'note'
  | 'media'
  | 'idea'
  | 'task'
  | 'clip'
  | 'bill'
  | 'event'
  | 'contact';

/**
 * Object list/detail pane ids (ADR-005 §2.3): the nine built-in dedicated
 * views + 全部对象 + dynamic custom-object views (`custom:<specUrn>`).
 * Sidebar 二级菜单：具体对象类型项挂在「对象」父项的 children 下；自定义对象
 * 创建入口在设置页（不再有 `custom-create` 命令 id）。
 */
type NavView =
  | 'capture'
  | BuiltinObjectView
  | 'objects'
  /** 全 app 日历（对象 UI 反馈 R5）：整合全部对象的 app 级视图。 */
  | 'calendar'
  /** R13 待确认队列（过期信息统一收件箱）。 */
  | 'pending'
  | 'search'
  | 'history'
  /** 回收站（P2-9）：侧栏「工具」分组下的独立页面，30 天内可恢复。 */
  | 'trash'
  | 'settings'
  | `custom:${string}`;

type ObjectView = Exclude<NavView, 'capture' | 'search' | 'history' | 'trash' | 'settings' | 'calendar' | 'pending'>;

/** 侧边栏图标按 id 映射（一级项与二级对象类型共用一张表）。 */
const NAV_ICON_BY_ID: Record<string, React.ComponentType<{ className?: string }>> = {
  capture: PenLine,
  objects: Layers,
  calendar: CalendarDays,
  search: Search,
  history: History,
  pending: Inbox,
  trash: Trash2,
  settings: Settings,
  todo: CheckSquare,
  note: FileText,
  media: ImageIcon,
  idea: Sparkles,
  task: Cpu,
  clip: Bookmark,
  bill: Wallet,
  event: CalendarDays,
  contact: Users,
};
const CUSTOM_SPEC_ICON = Boxes;

const INITIAL_VIEW_IDS = new Set<string>([
  'capture',
  'calendar',
  ...BUILTIN_NAV_SPECS.map((entry) => entry.viewId),
  'objects',
  'search',
  'pending',
  'history',
  'trash',
  'settings',
]);

function getInitialView(): NavView {
  if (typeof window === 'undefined') return 'capture';
  const saved = window.localStorage.getItem('shiguang_last_view');
  // 自定义视图 id 按形状乐观接受（自定义 spec 在挂载后才注册）；若同步后仍未
  // 注册，下方的 re-validation effect 会把用户带回「全部对象」。
  if (
    saved &&
    (INITIAL_VIEW_IDS.has(saved) ||
      /^custom:urn:shiguang:object:custom:[a-z0-9-]+:1$/.test(saved))
  ) {
    return saved as NavView;
  }
  return 'capture';
}

/**
 * Keep-alive pane: mounted on first visit, kept in the DOM afterwards and
 * hidden with the `hidden` attribute (display:none, non-focusable, out of tab order).
 * R9 零闪烁：切换时只切换 `hidden`，不挂任何 opacity/transform 入场动画，
 * 也不在 useEffect 中先绘制一帧 opacity:1 再回落到 0（原白屏闪现根因）。
 * 滚动位置由各 pane 内部滚动容器随 display:none 保留，配合 App 的滚动记忆策略。
 */
function KeepAlivePane({
  active,
  className = '',
  children,
}: {
  active: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div hidden={!active} className={`sg-view-pane ${className}`.trim()}>
      {children}
    </div>
  );
}

/**
 * P0-2 ①：回答卡的卡头标题（home / type / search 作用域）。
 * object 作用域的标题带上对象类型与标题，由调用方另行拼装。
 */
function describeAnswerCardTitle(
  scope: ScopeComposerScope,
  extras: ScopeComposerExtras
): string {
  if (scope.kind === 'home') {
    const selected = extras.selectedSpecUrns ?? [];
    if (selected.length === 1) return `首页 · ${getSpecLabel(selected[0])}`;
    return '首页';
  }
  if (scope.kind === 'type') return scope.specUrn ? getSpecLabel(scope.specUrn) : '类型';
  if (scope.kind === 'search') return '检索';
  return '';
}

function deriveContactReminderFor(
  payload: Record<string, unknown>,
  now: Date = new Date()
): string | null {
  return deriveContactReminderAt(payload, now, -now.getTimezoneOffset());
}

/** Contact payloads get a derived reminder_at on create when a celebration exists. */
function withContactReminderDerived(
  payload: Record<string, unknown>,
  now: Date = new Date()
): Record<string, unknown> {
  const derived = deriveContactReminderFor(payload, now);
  return derived ? { ...payload, reminder_at: derived } : payload;
}

export default function App() {
  const [view, setView] = useState<NavView>(getInitialView);
  const [visitedViews, setVisitedViews] = useState<NavView[]>(() => [getInitialView()]);
  const viewRef = useRef<NavView>(view);
  const scrollByViewRef = useRef<Partial<Record<NavView, number>>>({});

  const navigateView = useCallback((next: NavView) => {
    const current = viewRef.current;
    if (typeof window !== 'undefined') {
      scrollByViewRef.current[current] = window.scrollY;
    }
    viewRef.current = next;
    setVisitedViews((prev) => (prev.includes(next) ? prev : [...prev, next]));
    setView(next);
  }, []);

  // 移动端键盘适配（ADR-020）：照 Orca mobile-web 的 visualViewport 键盘高度 +
  // app shell 底部 inset + 滚动容器 reveal，不改 root 高度 / 不 translate / 不 scrollTo。
  useMobileKeyboard();

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('shiguang_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  const [loading, setLoading] = useState(true);
  // F-07：服务端启用 token 认证时，401 后切到最小登录卡片。
  const [authRequired, setAuthRequired] = useState(false);
  const [objects, setObjects] = useState<ShiguangObject[]>([]);
  const [deletedObjects, setDeletedObjects] = useState<ShiguangObject[]>([]);
  const [blobs, setBlobs] = useState<BlobRecord[]>([]);
  const [rawEntries, setRawEntries] = useState<RawEntry[]>([]);
  const [processingRuns, setProcessingRuns] = useState<ProcessingRun[]>([]);
  const [relations, setRelations] = useState<ObjectRelation[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [syncOps, setSyncOps] = useState<SyncOp[]>([]);
  const [snapshots, setSnapshots] = useState<ObjectSnapshot[]>([]);
  const [searchDocs, setSearchDocs] = useState<SearchDoc[]>([]);

  const [aiSettings, setAiSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [syncSettings, setSyncSettings] = useState<SyncSettings>(DEFAULT_SYNC_SETTINGS);
  // 意图规则库（ADR-004）：空数组表示尚未从仓储 meta 读出，渲染前先兜底为预置规则。
  const [intentRules, setIntentRules] = useState<IntentRule[]>(() => cloneDefaultIntentRules());
  const [lastHLC, setLastHLC] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [semanticRecall, setSemanticRecall] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('shiguang_semantic_recall') === '1';
  });
  const [searchPerf, setSearchPerf] = useState<{
    p95Ms: number | null;
    lastMs: number | null;
    samples: number;
  }>({ p95Ms: null, lastMs: null, samples: 0 });
  const searchPerfSamplesRef = useRef<number[]>([]);

  const [specFilter, setSpecFilter] = useState<string>(() => {
    if (typeof window === 'undefined') return 'all';
    const saved = window.localStorage.getItem('shiguang_spec_filter');
    if (saved === 'all' || saved === 'unknown') return saved;
    // Built-in urns are registered at module load; custom urns are accepted
    // optimistically by shape and re-validated against the registry once the
    // custom_specs store has synced (see the re-validation effect below).
    if (saved && (getSpec(saved) || isCustomSpecUrn(saved))) return saved;
    return 'all';
  });
  const [customSpecs, setCustomSpecs] = useState<SpecDefinition[]>([]);
  const [specRegistryVersion, setSpecRegistryVersion] = useState(0);
  const specs = useMemo(() => {
    void specRegistryVersion;
    return listSpecs();
  }, [specRegistryVersion, customSpecs]);
  const objectMenu = useMemo(() => deriveObjectMenu(specs), [specs]);
  const resolveViewForSpec = useCallback(
    (specUrn: string): NavView => getViewIdForSpec(specUrn, specs) as NavView,
    [specs]
  );
  /** P1-10：`?` 只读快捷键总表（ShortcutHelp）开合状态。 */
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  // R13 过期信息收敛：待确认队列 + 撤销台账 + 默认策略（ask / auto / off）。
  const [pendingReviews, setPendingReviews] = useState<PendingReviewEntry[]>([]);
  const [expiryUndoEntries, setExpiryUndoEntries] = useState<ExpiryUndoEntry[]>([]);
  const [expiryBusy, setExpiryBusy] = useState(false);
  const [expiryMode, setExpiryMode] = useState<'ask' | 'auto' | 'off'>('ask');
  const expiryBootRef = useRef(false);
  // 完成反馈（收尾实现 A）：动效与庆祝 / 提示音开关（默认开 / 关）+ 底部居中短条。
  const [feedbackPrefs, setFeedbackPrefs] = useState<CompletionFeedbackPrefs>(() =>
    readFeedbackPrefs()
  );
  const [completionFeedback, setCompletionFeedback] = useState<CompletionFeedbackIntent | null>(null);
  const completionUndoRef = useRef<Map<string, UndoBatch>>(new Map());
  // 设置页「动效与庆祝」关闭 → 根元素挂 sg-motion-off（index.css 停用全部完成反馈动效）。
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('sg-motion-off', !feedbackPrefs.motion);
  }, [feedbackPrefs.motion]);
  useEffect(() => subscribeFeedbackPrefs((prefs) => setFeedbackPrefs(prefs)), []);
  // 状态流转脉冲：事件总线 → 命中行/卡片/详情骨架加 .sg-success-pulse（300ms 后回落，不重播）。
  useEffect(
    () =>
      subscribeCompletionEvents((event) => {
        if (!motionEffectsEnabled() || typeof document === 'undefined') return;
        const nodes = Array.from(
          document.querySelectorAll<HTMLElement>(
            `[data-object-row="${event.objectId}"], [data-object-frame="${event.objectId}"]`
          )
        );
        for (const node of nodes) {
          node.classList.remove('sg-success-pulse');
          void node.offsetWidth;
          node.classList.add('sg-success-pulse');
          window.setTimeout(() => node.classList.remove('sg-success-pulse'), 320);
        }
      }),
    []
  );
  // R13 数据级字段配置（对象类型一份，所有视图共用；服务端 meta 权威 + localStorage 镜像）。
  const [fieldConfigMap, setFieldConfigMap] = useState<ObjectFieldConfigMap>(() =>
    normalizeFieldConfigMap(loadCachedFieldConfigs())
  );
  const navItemsBase = useMemo<Array<SidebarNavItem<NavView>>>(() => {
    // 二级菜单（ADR-005 定稿 §5 修订）：具体对象类型收进「对象」父项的 children，
    // 新建自定义对象的入口在设置页（CustomObjectPanel），侧边栏无命令项。
    return buildSidebarNavSkeleton(objectMenu.navSpecViews).map((entry) => ({
      id: entry.id as NavView,
      label: entry.label,
      icon: entry.custom ? CUSTOM_SPEC_ICON : (NAV_ICON_BY_ID[entry.id] ?? Layers),
      ...(entry.section ? { section: entry.section } : {}),
      ...(entry.children
        ? {
            children: entry.children.map((child) => ({
              id: child.id as NavView,
              label: child.label,
              icon: child.custom
                ? CUSTOM_SPEC_ICON
                : (NAV_ICON_BY_ID[child.id] ?? Layers),
            })),
          }
        : {}),
    }));
  }, [objectMenu]);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  /** Item 104：日历右侧侧边栏二级详情对象（元数据抽屉挂载到该对象，主视图仍停留在日历）。 */
  const [calendarDetailObjectId, setCalendarDetailObjectId] = useState<string | null>(null);
  /**
   * 应用级「整理中」任务（模块级 `ingestStore`，跨页面 / 卸载存活，见
   * `features/ingest/ingestStore.ts`）。旧的单一 `submitting` 布尔值改为
   * 由活动任务派生：可并发多条，逐条列出阶段。
   */
  const ingestSnapshot = useSyncExternalStore(
    ingestStore.subscribe,
    ingestStore.getSnapshot,
    ingestStore.getSnapshot
  );
  const ingestTasks = ingestSnapshot.tasks;
  const ingestHistory = ingestSnapshot.history;
  const submitting = ingestTasks.some((task) => isActiveIngestStage(task.stage));
  /** 重试所需的原始提交参数（仅内存；刷新后走 rawId 重解析路径）。 */
  const ingestRetryPayloadRef = useRef<
    Map<string, { text: string; scope: ScopeComposerScope; extras: ScopeComposerExtras }>
  >(new Map());
  /** 「拒绝」发生在非记录页（composer 未挂载）时暂存草稿，回到记录页再回填。 */
  const pendingDraftRef = useRef<{ text: string; blobs: BlobRecord[] } | null>(null);
  const [pendingDraftTick, setPendingDraftTick] = useState(0);
  /** Bottom-right toast stack (replaces the old top notice banner). */
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  /** P1-3：pushToast 需要在一次更新里读到最新列表（pinned 判定），镜像 ref。 */
  const toastsRef = useRef<ToastItem[]>([]);
  toastsRef.current = toasts;
  /** Active 30s undo batches keyed by their toast id (removed = accepted). */
  const undoBatchesRef = useRef<Map<string, UndoBatch>>(new Map());
  /** Last submitted composer handle so「拒绝」can restore its draft text/blobs. */
  const draftHandleRef = useRef<ComposerDraftHandle | null>(null);
  /**
   * AI 调试日志（ADR-008）：开关默认开（首屏从 localStorage 同步读，
   * 权威值以仓储 meta `ai_debug_logs_enabled` 为准）。
   */
  const [debugLogsEnabled, setDebugLogsEnabled] = useState<boolean>(() => readDebugLogsEnabled());
  /** 设置页列表数据（time desc）。提交路径写完会增量刷新。 */
  const [aiDebugLogs, setAiDebugLogs] = useState<AiDebugLog[]>([]);
  /**
   * 偏好学习（ADR-014）：meta `assistant_preferences`。只有 enabled 的条目
   * 才注入每轮提示词；提炼只产生候选，用户逐条采纳后才启用。
   */
  const [assistantPreferences, setAssistantPreferences] = useState<AssistedPreference[]>([]);
  /** 偏好「依据」跳转：设置页里要定位展开的 AI 调试日志 id（ADR-014）。 */
  const [debugLogFocusId, setDebugLogFocusId] = useState<string | null>(null);
  /**
   * 每日结算（ADR-012）：开关默认开（meta `daily_sweep_enabled` 为准），
   * 上次摘要来自 meta `daily_sweep_last_summary`（设置页展示）。
   */
  const [dailySweepEnabled, setDailySweepEnabled] = useState(true);
  const [dailySweepSummary, setDailySweepSummary] = useState<DailySweepSummary | null>(null);
  /** 设置页「立即扫描」按钮的禁用态（ref 防重入，state 供 UI）。 */
  const [dailySweepBusy, setDailySweepBusy] = useState(false);
  const dailySweepBusyRef = useRef(false);
  /** 启动自动结算只允许触发一次（StrictMode 双挂载不会跑两次）。 */
  const dailySweepBootRef = useRef(false);
  /** 启动初始化完成（meta 已读回）后才允许自动结算。 */
  const [dailySweepBootReady, setDailySweepBootReady] = useState(false);
  /** `meta.daily_sweep_last_at`（`shouldRunSweep` 的输入）。 */
  const dailySweepLastAtRef = useRef<string | null>(null);
  /** toast id → 该次提交的日志 id / 反馈（打开面板时用当前值回填）。 */
  const toastDebugRef = useRef<Map<string, { logId: string; feedback?: AiDebugLogFeedback }>>(
    new Map()
  );
  const [reparseBusyId, setReparseBusyId] = useState<string | null>(null);
  const [objectForm, setObjectForm] = useState<{
    initialSpecUrn?: string;
    initialPayload?: Record<string, unknown>;
  } | null>(null);
  const [metaOpen, setMetaOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [routePrompt, setRoutePrompt] = useState<{
    route: CaptureRoute;
    text: string;
    rawIds: string[];
    items: Array<{
      spec_urn: string;
      tags?: string[];
      payload: Record<string, unknown>;
      confidence_note?: string;
    }>;
    busy: boolean;
  } | null>(null);
  /**
   * AI 回答卡（ADR-004 §2 answer 契约，P0-2 ①）：独立产物，**不再要求 objectId**。
   * home / type / search / object 四个作用域共用同一张卡；可手动关闭，
   * 切换作用域 / 新一次提问时自动清空。
   */
  const [scopeAnswer, setScopeAnswer] = useState<AnswerCardState | null>(null);

  /**
   * P1-1：首页三秒面板的「到点提醒」重读信号。每次 `refreshState` 后 +1，
   * 驱动 `HomeDigestPanel` 从服务端重读 `listDueReminders`（只读、不 ack）。
   */
  const [homeDigestReloadKey, setHomeDigestReloadKey] = useState(0);

  /**
   * ADR-019：视觉通道是否启用。`false` 时 composer 会预先标出「图片不可读」，
   * 提交后 triage 也走优雅降级（图片记 unreadable，不报 400）。
   */
  const [visionAvailable, setVisionAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    fetchVisionAvailable()
      .then((available) => {
        if (active) setVisionAvailable(available);
      })
      .catch(() => {
        if (active) setVisionAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 元数据抽屉的 Esc 只由焦点陷阱统一处理（P0-11），避免与其它弹层串关。
  const metaDrawerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(metaDrawerRef, {
    active: metaOpen,
    onEscape: () => setMetaOpen(false),
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('shiguang_theme', theme);
  }, [theme]);

  // Remember the last top-level location across refreshes / launches.
  useEffect(() => {
    window.localStorage.setItem('shiguang_last_view', view);
  }, [view]);

  useEffect(() => {
    window.localStorage.setItem('shiguang_spec_filter', specFilter);
  }, [specFilter]);

  /**
   * Re-validates persisted UI selections (last view / spec filter) once the
   * custom-spec registry has synced (ADR-005 定稿 §4.4): a saved view whose
   * spec no longer exists (deleted / quarantined) must never render a blank
   * pane — the user is moved to 全部对象 and the filter resets to 全部.
   */
  useEffect(() => {
    if (specRegistryVersion === 0) return;
    if (view.startsWith('custom:')) {
      const specUrn = view.slice('custom:'.length);
      if (!listSpecs().some((spec) => spec.spec_urn === specUrn)) {
        const stale = view;
        setVisitedViews((prev) => prev.filter((v) => v !== stale));
        navigateView('objects');
      }
    }
    if (!isValidSpecFilterValue(specFilter, listSpecs())) {
      setSpecFilter('all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specRegistryVersion]);

  // Keep-alive scroll memory: record each view's window scroll offset and
  // restore it when the view becomes visible again (before paint).
  useLayoutEffect(() => {
    viewRef.current = view;
    const y = scrollByViewRef.current[view] ?? 0;
    window.scrollTo(0, y);
  }, [view]);

  useEffect(() => {
    const onScroll = () => {
      scrollByViewRef.current[viewRef.current] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'> & { id?: string }) => {
      const item: ToastItem = {
        ...toast,
        // 绝对过期截止时间（跨页面卸载仍按真实剩余时间过期）。
        ...startToastDeadline(toast.durationMs, Date.now()),
        id: toast.id ?? randomId('toast'),
      };
      // P1-3 ①：撤销窗口内的批次（pushToast 前已 set 进 undoBatchesRef）
      // 被 pin 住——`appendToastWithPin` 溢出时只丢非撤销类通知，批次不
      // 被新通知挤掉（结果条常驻）；`dropped` 仍同步清理撤销批次（旧行为）。
      const pinned = (pending: ToastItem) => undoBatchesRef.current.has(pending.id);
      const { list, dropped } = appendToastWithPin(
        // undoBatchesRef 变化不触发重渲染，读 ref 是安全的（与旧行为一致）。
        toastsRef.current,
        item,
        pinned
      );
      for (const gone of dropped) undoBatchesRef.current.delete(gone.id);
      setToasts(list);
    },
    []
  );

  /** Replaces the old top notice banner: every notice is now a bottom-right toast. */
  const showNotice = useCallback(
    (kind: 'info' | 'error', text: string, options?: { objectId?: string; durationMs?: number }) => {
      pushToast({
        kind,
        text,
        durationMs: options?.durationMs ?? 5000,
        ...(options?.objectId ? { objectId: options.objectId } : {}),
      });
    },
    [pushToast]
  );

  const handleToastExpire = useCallback((id: string) => {
    setToasts((prev) => removeToast(prev, id));
    toastDebugRef.current.delete(id);
  }, []);

  const handleToastDismiss = useCallback((id: string) => {
    setToasts((prev) => removeToast(prev, id));
    toastDebugRef.current.delete(id);
  }, []);

  /** 倒计时暂停（悬浮 / 聚焦 / 反馈面板）：把绝对截止时间折成剩余毫秒。 */
  const handleToastPause = useCallback((id: string) => {
    setToasts((prev) =>
      prev.map((toast) => {
        if (toast.id !== id) return toast;
        const patch = pauseToastDeadline(toast, Date.now());
        return Object.keys(patch).length === 0 ? toast : { ...toast, ...patch };
      })
    );
  }, []);

  /** 倒计时恢复：从冻结的剩余毫秒重新起算绝对截止时间。 */
  const handleToastResume = useCallback((id: string) => {
    setToasts((prev) =>
      prev.map((toast) => {
        if (toast.id !== id) return toast;
        const patch = resumeToastDeadline(toast, Date.now());
        return Object.keys(patch).length === 0 ? toast : { ...toast, ...patch };
      })
    );
  }, []);

  /* ---------------------------------------------------------------------- *
   * AI 调试日志（ADR-008）
   *
   * 一次提交 = 一条 `ai_debug_logs` 行：用户输入 → 系统处理（intent/steps/
   * 工具/写入对象/耗时/answer/corrections/错误）→ 用户反馈（三态 + 说明）。
   * 开关关闭时 `createDebugLogRecorder({ enabled: false })` 是空实现，
   * 提交路径不需要任何分支，也就不会多写一行。
   * ---------------------------------------------------------------------- */

  const reloadDebugLogs = useCallback(async () => {
    try {
      setAiDebugLogs(await repository.listAiDebugLogs());
    } catch {
      // 日志是旁路数据：读失败不影响主流程。
    }
  }, []);

  /** 开关：localStorage（首屏快读）+ 仓储 meta（权威值）。 */
  const handleToggleDebugLogs = useCallback(async (next: boolean) => {
    setDebugLogsEnabled(next);
    writeDebugLogsEnabledLocal(next);
    try {
      await repository.setMeta(AI_DEBUG_LOGS_META_KEY, next);
    } catch {
      // meta 写失败时 localStorage 仍然是有效偏好，下次启动照样生效。
    }
  }, []);

  const handleDeleteDebugLog = useCallback(async (logId: string) => {
    await repository.deleteAiDebugLog(logId);
    await reloadDebugLogs();
  }, [reloadDebugLogs]);

  /** P2-7 ⑤：单条日志删除后的撤销窗口——把原行原样写回（保留 log_id / 反馈）。 */
  const handleRestoreDebugLog = useCallback(
    async (log: AiDebugLog) => {
      await repository.putAiDebugLog(log);
      await reloadDebugLogs();
    },
    [reloadDebugLogs]
  );

  const handleClearDebugLogs = useCallback(async () => {
    await repository.clearAiDebugLogs();
    toastDebugRef.current.clear();
    await reloadDebugLogs();
    // 已经弹出来的 toast 上的「反馈」按钮要跟着消失（避免点开一条已删除的日志）。
    setToasts((prev) =>
      prev.map((toast) =>
        toast.debugLogId ? { ...toast, debugLogId: undefined, debugFeedback: undefined } : toast
      )
    );
  }, [reloadDebugLogs]);

  /** 反馈保存（设置页详情 / toast 面板共用）：编辑即存，只合并本次字段。 */
  const persistDebugFeedback = useCallback(
    async (
      logId: string,
      patch: { verdict?: DebugLogVerdict; note?: string }
    ): Promise<AiDebugLogFeedback | undefined> => {
      const updated = await repository.updateAiDebugLogFeedback(logId, patch);
      await reloadDebugLogs();
      // 同步到已经弹出的 toast（面板重新打开时显示最新值）。
      for (const [toastId, entry] of toastDebugRef.current) {
        if (entry.logId !== logId) continue;
        toastDebugRef.current.set(toastId, { logId, feedback: updated?.feedback });
        setToasts((prev) =>
          prev.map((toast) =>
            toast.id === toastId ? { ...toast, debugFeedback: updated?.feedback } : toast
          )
        );
      }
      return updated?.feedback;
    },
    [reloadDebugLogs]
  );

  const handleSaveDebugFeedback = useCallback(
    async (logId: string, patch: { verdict?: DebugLogVerdict; note?: string }) => {
      await persistDebugFeedback(logId, patch);
    },
    [persistDebugFeedback]
  );

  const handleToastSaveFeedback = useCallback(
    async (toastId: string, logId: string, patch: { verdict?: DebugLogVerdict; note?: string }) => {
      await persistDebugFeedback(logId, patch);
      void toastId;
    },
    [persistDebugFeedback]
  );

  /* ---------------------------------------------------------------------- *
   * 偏好学习（ADR-014）
   *
   * 从「AI 调试日志」的用户反馈（👎/🤔 + 说明）提炼**候选**偏好：真实模型优先
   * （`/api/ai/preferences/distill`），端点不可用时用户可切离线聚类。候选默认
   * 全部不启用，用户在设置页逐条采纳后才写入 meta 并注入每轮提示词。
   * ---------------------------------------------------------------------- */

  const handleSaveAssistantPreferences = useCallback(
    async (next: AssistedPreference[]) => {
      setAssistantPreferences(next);
      try {
        await saveAssistedPreferences(repository, next);
      } catch {
        showNotice('error', '偏好保存失败，请稍后重试（当前改动仅在本次会话生效）。');
      }
    },
    [showNotice]
  );

  const handleDistillPreferences = useCallback(async () => {
    return distillPreferenceCandidates(aiDebugLogs, aiSettings);
  }, [aiDebugLogs, aiSettings]);

  const handleClusterPreferencesOffline = useCallback(
    () => clusterPreferenceCandidates(aiDebugLogs),
    [aiDebugLogs]
  );

  /** Toast expiry / dismiss / overflow silently accepts pending undo batches.
   * P1-3：pinned（撤销窗口内）的批次不再被溢出丢弃（appendToastWithPin），
   * 所以这里只剩 expiry / dismiss / 显式移除三条路径会清 undoBatchesRef。 */
  useEffect(() => {
    const live = new Set(toasts.map((toast) => toast.id));
    for (const id of Array.from(undoBatchesRef.current.keys())) {
      if (!live.has(id)) undoBatchesRef.current.delete(id);
    }
  }, [toasts]);

  /**
   * 结果条 30s 撤销窗口的 App 级过期（切页 / 卡片卸载期间仍生效）：
   * 扫 toast 数据上的绝对截止时间 `expiresAt`，到点移除（30s 语义不再因
   * 切回首页而重置）。暂停中的 toast 没有 `expiresAt`，不在这里过期。
   */
  const hasToastDeadlines = toasts.some((toast) => typeof toast.expiresAt === 'number');
  useEffect(() => {
    if (!hasToastDeadlines) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const expired = toastsRef.current.filter((toast) => isToastExpired(toast, now));
      if (expired.length === 0) return;
      const ids = new Set(expired.map((toast) => toast.id));
      setToasts((prev) => prev.filter((toast) => !ids.has(toast.id)));
      for (const id of ids) toastDebugRef.current.delete(id);
    }, 500);
    return () => window.clearInterval(timer);
  }, [hasToastDeadlines]);

  const refreshState = useCallback(async () => {
    const [o, allObjects, b, r, pr, rel, ops, snaps, docs, logs] = await Promise.all([
      repository.listObjects(),
      repository.listObjects({ includeDeleted: true }),
      repository.listBlobs(),
      repository.listRawEntries(),
      repository.listProcessingRuns(),
      repository.listRelations(),
      repository.listOps(),
      repository.listSnapshots(),
      repository.query(''),
      repository.listActivityLogs(),
    ]);
    setObjects(o);
    setDeletedObjects(allObjects.filter((obj) => obj.deleted_at && !obj.purged_at));
    setBlobs(b);
    setRawEntries(r);
    setProcessingRuns(pr);
    setRelations(rel);
    setActivityLogs(logs);
    setSyncOps(ops);
    setSnapshots(snaps);
    setSearchDocs(docs);
    // P1-1：数据可能刚被提醒/结算/AI 写过 → 首页三秒面板重读到点清单（只读）。
    setHomeDigestReloadKey((k) => k + 1);
    if (ops.length > 0) {
      setLastHLC(ops[0].hlc);
    }
  }, []);

  /**
   * Slice refresh for single-object patch paths (ADR-003 §3.5): updates only
   * the objects / deletedObjects / searchDocs slices and prepends the ops the
   * caller just wrote, instead of re-querying all nine stores. The full
   * `refreshState` remains the entry point for init / import / rebuild / AI
   * triage, where many stores change at once.
   */
  const refreshObjectSlices = useCallback(async (objectId: string, newOps?: SyncOp[]) => {
    const [fresh, doc] = await Promise.all([
      repository.getObject(objectId),
      repository.getDoc(objectId),
    ]);
    const byUpdatedDesc = (list: ShiguangObject[]) =>
      list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    setObjects((prev) => {
      const rest = prev.filter((o) => o.object_id !== objectId);
      if (!fresh || fresh.deleted_at || fresh.purged_at) return rest;
      return byUpdatedDesc([...rest, fresh]);
    });
    setDeletedObjects((prev) => {
      const rest = prev.filter((o) => o.object_id !== objectId);
      if (fresh && fresh.deleted_at && !fresh.purged_at) {
        return byUpdatedDesc([...rest, fresh]);
      }
      return rest;
    });
    setSearchDocs((prev) => {
      const rest = prev.filter((d) => d.object_id !== objectId);
      if (!doc) return rest;
      const next = [...rest, doc];
      next.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return next;
    });
    if (newOps && newOps.length > 0) {
      // listOps ordering is hlc desc; freshly written ops carry the newest
      // HLCs, so prepending them (sorted) keeps the list order valid.
      setSyncOps((prev) => [...newOps].sort((a, b) => b.hlc.localeCompare(a.hlc)).concat(prev));
    }
    // 关联对象统一存 relations store：单对象写路径（如 note content 保存触发的
    // [[双链]] references）新增 relation 后必须刷新，否则灵感详情的关联对象区
    // 在 mount 之后不会更新（App 单一持有者）。
    try {
      const rels = await repository.listRelations();
      if (rels.length > 0) setRelations(rels);
    } catch {
      // relations 刷新失败不影响对象写入本身
    }
  }, []);

  /**
   * Re-reads `custom_specs` from the repository, validates every row against
   * the ADR-005 §4.1 contract and re-syncs the in-memory registry + state.
   * Invalid rows are quarantined (structured warning, not registered) so a
   * bad definition can never crash boot. Used by boot / import / reset /
   * create / delete paths.
   */
  const syncCustomSpecsFromRepo = useCallback(async (): Promise<SpecDefinition[]> => {
    for (const spec of listSpecs()) {
      if (isCustomSpecUrn(spec.spec_urn)) unregisterSpec(spec.spec_urn);
    }
    const stored = await repository.listCustomSpecs();
    const registered: SpecDefinition[] = [];
    for (const spec of stored) {
      const check = validateCustomSpecRow(spec, BUILTIN_SPEC_URNS);
      if (check.valid) {
        registerSpec(spec);
        registered.push(spec);
      } else {
        console.warn(
          '[custom_specs] 隔离不合规定义，未注册：',
          JSON.stringify({ spec_urn: spec.spec_urn ?? '(missing)', reason: check.reason })
        );
      }
    }
    setCustomSpecs(registered);
    setSpecRegistryVersion((v) => v + 1);
    return registered;
  }, []);

  useEffect(() => onUnauthorized(() => setAuthRequired(true)), []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await repository.ensureSeeded();
      await syncCustomSpecsFromRepo();
      const [
        savedAI,
        savedSync,
        savedIntentRules,
        savedDebugLogsEnabled,
        savedPreferences,
        savedSweepEnabled,
        savedSweepLastAt,
        savedSweepSummary,
        savedFieldConfigs,
      ] = await Promise.all([
        repository.getMeta<AISettings>('ai_settings'),
        repository.getMeta<SyncSettings>('sync_settings'),
        repository.getMeta<IntentRule[]>(INTENT_RULES_META_KEY),
        repository.getMeta<boolean>(AI_DEBUG_LOGS_META_KEY).catch(() => null),
        // 偏好学习（ADR-014）：失败按「没有偏好」处理，不影响启动。
        loadAssistedPreferences(repository),
        repository.getMeta<boolean>(DAILY_SWEEP_ENABLED_KEY).catch(() => null),
        repository.getMeta<string>(DAILY_SWEEP_LAST_AT_KEY).catch(() => null),
        repository.getMeta<DailySweepSummary>(DAILY_SWEEP_LAST_SUMMARY_KEY).catch(() => null),
        repository.getMeta<unknown>(OBJECT_FIELD_CONFIG_META_KEY).catch(() => null),
      ]);
      if (!active) return;
      if (savedAI) setAiSettings(mergeAISettings(savedAI));
      // 无记录（首次）用 DEFAULT_INTENT_RULES 并落盘，之后刷新保留用户编辑。
      setIntentRules(resolveIntentRules(savedIntentRules));
      if (!savedIntentRules) {
        await repository.setMeta(INTENT_RULES_META_KEY, cloneDefaultIntentRules());
      }
      // AI 调试日志开关（ADR-008）：meta 是权威值，缺失时沿用 localStorage 默认（开）。
      if (typeof savedDebugLogsEnabled === 'boolean') {
        setDebugLogsEnabled(savedDebugLogsEnabled);
        writeDebugLogsEnabledLocal(savedDebugLogsEnabled);
      } else {
        await repository.setMeta(AI_DEBUG_LOGS_META_KEY, debugLogsEnabled).catch(() => undefined);
      }
      await reloadDebugLogs();
      setAssistantPreferences(savedPreferences);
      // 每日结算（ADR-012）：默认开；缺失时落默认值，上次摘要回填设置页。
      const sweepEnabled = typeof savedSweepEnabled === 'boolean' ? savedSweepEnabled : true;
      setDailySweepEnabled(sweepEnabled);
      if (typeof savedSweepEnabled !== 'boolean') {
        await repository.setMeta(DAILY_SWEEP_ENABLED_KEY, sweepEnabled).catch(() => undefined);
      }
      if (savedSweepSummary) setDailySweepSummary(savedSweepSummary);
      if (savedFieldConfigs) {
        const normalized = normalizeFieldConfigMap(savedFieldConfigs);
        setFieldConfigMap(normalized);
        saveCachedFieldConfigs(normalized);
      }
      dailySweepLastAtRef.current = savedSweepLastAt;
      if (savedSync) {
        setSyncSettings(savedSync);
      } else {
        await repository.setMeta('sync_settings', DEFAULT_SYNC_SETTINGS);
      }
      await refreshState();
      // 整理状态恢复（跨刷新 / 服务端残留 run）：localStorage 镜像把未完成任务
      // 转成「已中断 · 可重试」，再把服务端未完成的 processing_runs 收敛进 store。
      ingestStore.hydrate();
      try {
        const [bootRaws, bootRuns] = await Promise.all([
          repository.listRawEntries(),
          repository.listProcessingRuns(),
        ]);
        ingestStore.reconcileServerRuns({ rawEntries: bootRaws, processingRuns: bootRuns });
      } catch {
        // 恢复失败不阻断启动（localStorage 已有占位）。
      }
      if (active) setLoading(false);
      // 交给下方启动自动结算的 effect（handler 声明在它之后，不在这里直跑）。
      if (active) setDailySweepBootReady(true);
      } catch (err) {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          // F-07：401 → 清除 token 并显示登录卡片（订阅者也会同步置位）。
          setAuthRequired(true);
          setLoading(false);
          return;
        }
        console.error('[boot] 启动加载失败：', err);
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshState, syncCustomSpecsFromRepo, reloadDebugLogs, debugLogsEnabled]);

  const nextClock = useCallback(() => {
    const hlc = tickHLC(lastHLC, syncSettings.device_id);
    setLastHLC(hlc);
    return hlc;
  }, [lastHLC, syncSettings.device_id]);

  /** Lexical search goes through the inverted index (ADR-003 §3.1). */
  const handleSearchQuery = useCallback(
    (term: string, options?: { includeHistory?: boolean }) => repository.query(term, options),
    []
  );

  const handleToggleSemanticRecall = useCallback((next: boolean) => {
    setSemanticRecall(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('shiguang_semantic_recall', next ? '1' : '0');
    }
  }, []);

  const handleSearchMeasured = useCallback((ms: number) => {
    const samples = searchPerfSamplesRef.current;
    samples.push(ms);
    if (samples.length > 50) samples.shift();
    const sorted = [...samples].sort((a, b) => a - b);
    setSearchPerf({
      lastMs: ms,
      p95Ms: sorted[Math.round(0.95 * (sorted.length - 1))] ?? null,
      samples: samples.length,
    });
  }, []);

  const blobsById = useMemo(() => {
    const map: Record<string, BlobRecord> = {};
    for (const b of blobs) map[b.blob_id] = b;
    return map;
  }, [blobs]);

  const objectsById = useMemo(() => {
    const map: Record<string, ShiguangObject> = {};
    for (const o of objects) map[o.object_id] = o;
    return map;
  }, [objects]);

  /** Contact objects for the event attendee picker / summaries. */
  const contactObjects = useMemo(
    () => objects.filter((o) => o.spec_urn === SPEC_URNS.CONTACT),
    [objects]
  );
  /** Event objects for the contact "参与日程" reverse lookup. */
  const eventObjects = useMemo(
    () => objects.filter((o) => o.spec_urn === SPEC_URNS.EVENT),
    [objects]
  );

  /** `@` mention candidates for ScopeComposer (title + spec + updated_at). */
  const mentionCandidates = useMemo(
    () =>
      objects.map((o) => ({
        object_id: o.object_id,
        title: getObjectTitle(o),
        spec_urn: o.spec_urn,
        updated_at: o.updated_at,
      })),
    [objects]
  );

  /** Writes `references` relations from the created/updated objects to @-mentioned objects. */
  const writeReferenceRelations = useCallback(async (text: string, sourceIds: string[]) => {
    const refs = parseObjectReferences(
      text,
      objects.map((o) => ({ object_id: o.object_id, title: getObjectTitle(o) }))
    );
    if (refs.length === 0 || sourceIds.length === 0) return;
    const now = new Date().toISOString();
    for (const srcId of sourceIds) {
      for (const ref of refs) {
        if (srcId === ref.object_id) continue;
        await repository.putRelation({
          src_id: srcId,
          dst_id: ref.object_id,
          kind: 'references',
          actor_kind: 'human',
          created_at: now,
        });
      }
    }
    setRelations(await repository.listRelations());
  }, [objects]);

  const isObjectView = objectMenu.objectViewList.includes(view);
  /**
   * 布局铁律（object-ui-contract §4.4）：只有「对象类型页 / 详情页」是固定骨架
   * （页头 + 数据区内部滚动 + composer 固定底部），main 需 overflow-hidden。
   * 「全部对象」也在 objectViewList 里，但它是整页滚动型视图（无 composer），
   * 必须归入 main 级滚动，否则内容会被 overflow-hidden 剪掉。
   */
  const isFixedSkeletonView = isObjectView && view !== 'objects';
  /**
   * P1-3：撤销窗口内的批次 id 集合 —— 首页结果条（ResultDock）内嵌它们，
   * 右下角浮层隐藏对应卡；30s 后批次从 undoBatchesRef 过期清除，
   * 结果条与浮层自动回到单一呈现。
   */
  const dockToastIds = useMemo(
    () => new Set(Array.from(undoBatchesRef.current.keys())),
    [toasts]
  );
  const selectedObject = selectedObjectId ? objectsById[selectedObjectId] ?? null : null;
  const calendarDetailObject = calendarDetailObjectId
    ? objectsById[calendarDetailObjectId] ?? null
    : null;
  const workspaceObject = isObjectView
    ? selectedObject
    : view === 'calendar'
      ? calendarDetailObject
      : null;
  const workspaceOpCount = useMemo(
    () => (selectedObject ? syncOps.filter((op) => op.object_id === selectedObject.object_id).length : 0),
    [selectedObject, syncOps]
  );

  const openObject = useCallback((objectId: string) => {
    setSelectedObjectId(objectId);
    setMetaOpen(false);
    setTocOpen(false);
  }, []);

  const closeObjectDetail = useCallback(() => {
    setMetaOpen(false);
    setTocOpen(false);
    setSelectedObjectId(null);
  }, []);

  /** Item 84：笔记 / 剪藏走整页路由；其余对象统一在共享右侧侧边栏（移动端底部 Sheet）展开。 */
  const isFullPageDetailSpec = (specUrn: string | undefined) =>
    specUrn === SPEC_URNS.NOTE || specUrn === SPEC_URNS.CLIP;

  const openObjectById = useCallback(
    (objectId: string) => {
      const target = objectsById[objectId];
      if (target) navigateView(resolveViewForSpec(target.spec_urn));
      openObject(objectId);
    },
    [navigateView, objectsById, openObject, resolveViewForSpec]
  );

  /**
   * Toast「查看」: the ONLY automatic-result navigation, user-initiated.
   * 多对象分行时只关闭对应那一行（全部看完才移除 toast 并放弃撤销批）。
   */
  const handleToastViewObject = useCallback(
    (toastId: string, objectId: string, lineIndex?: number) => {
      openObjectById(objectId);
      setToasts((prev) =>
        prev.flatMap((toast) => {
          if (toast.id !== toastId) return [toast];
          if (toast.lines && toast.lines.length > 0) {
            const nextLines = removeToastLine(toast.lines, { index: lineIndex, objectId });
            if (nextLines.length > 0) return [{ ...toast, lines: nextLines }];
          }
          return [];
        })
      );
    },
    [openObjectById]
  );

  /** Toast「拒绝」: roll back this submission and restore the composer draft. */
  const handleRejectToast = useCallback(
    async (toastId: string) => {
      const batch = undoBatchesRef.current.get(toastId);
      const debugEntry = toastDebugRef.current.get(toastId);
      if (!batch) {
        setToasts((prev) => removeToast(prev, toastId));
        toastDebugRef.current.delete(toastId);
        return;
      }
      undoBatchesRef.current.delete(toastId);
      toastDebugRef.current.delete(toastId);
      setToasts((prev) => removeToast(prev, toastId));
      /**
       * AI 调试日志（ADR-008 §5）：「拒绝」本身就是一条最强反馈 —— 自动标
       * `verdict: 'wrong'` 并写说明；用户已经写过的 note 绝不被覆盖。
       */
      if (debugEntry) {
        try {
          const existing = (await repository.listAiDebugLogs()).find(
            (log) => log.log_id === debugEntry.logId
          );
          await persistDebugFeedback(debugEntry.logId, {
            verdict: 'wrong',
            note: existing?.feedback?.note ? existing.feedback.note : REJECT_AUTO_NOTE,
          });
        } catch {
          // 反馈写入失败不能阻断回滚
        }
      }
      // A user rejection inside the 30s undo window clears the possibly
      // already-expired composer ref so it cannot hijack a later composer.
      const restoreHandle = draftHandleRef.current;
      draftHandleRef.current = null;
      /**
       * 切页后拒绝：记录页 composer 未挂载（handle 为空）→ 暂存草稿，
       * 回到记录页时由下方 effect 回填，输入不丢。
       */
      const restoreDraft = (stillMounted: boolean) => {
        if (restoreHandle) {
          restoreHandle.restoreDraft(batch.text, batch.blobs);
        } else if (!stillMounted) {
          pendingDraftRef.current = { text: batch.text, blobs: batch.blobs };
          setPendingDraftTick((t) => t + 1);
        }
      };
      try {
        const result = await rollbackUndoBatch(repository, batch, {
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
        });
        await refreshState();
        restoreDraft(Boolean(restoreHandle));
        const conflictCount = result.skippedIds.length;
        const restoreText = restoreHandle ? '并恢复输入' : '（回到「记录」时恢复输入）';
        pushToast({
          kind: conflictCount > 0 ? 'error' : 'info',
          text:
            conflictCount > 0
              ? `已恢复输入，但 ${conflictCount} 个对象已被后续修改，未回滚。`
              : result.deletedIds.length > 0
                ? `已拒绝本次处理：已删除新建对象${restoreText}。`
                : `已拒绝本次处理：已恢复修改前的字段${restoreText}。`,
          durationMs: conflictCount > 0 ? 6000 : 4000,
        });
      } catch (err) {
        restoreDraft(Boolean(restoreHandle));
        pushToast({
          kind: 'error',
          text: `拒绝失败：${err instanceof Error ? err.message : String(err)}（输入已恢复）`,
          durationMs: 6000,
        });
      }
    },
    [nextClock, persistDebugFeedback, pushToast, refreshState, syncSettings.device_id]
  );

  /** 切页期间拒绝的结果：回到记录页（composer 已挂载并注册 handle）后回填草稿。 */
  useEffect(() => {
    if (view !== 'capture' || loading || !pendingDraftRef.current) return;
    const handle = draftHandleRef.current;
    if (!handle) return;
    const pending = pendingDraftRef.current;
    pendingDraftRef.current = null;
    handle.restoreDraft(pending.text, pending.blobs);
  }, [view, loading, pendingDraftTick]);

  /**
   * 每日结算（ADR-012）：把与时间有关的状态一天推进一次。
   *
   * 设计约束：
   * - 只在启动（`shouldRunSweep` 为真）与设置页「立即扫描」时跑，不做前台常驻定时器；
   * - 写入全部 `actor_kind:'system'` 且整批归一到一个 UndoBatch，复用现有 toast
   *   「拒绝 = 整批撤销」；
   * - 结果非空时按现有分组模板弹一条汇总（日程/待办/联系人归「更新」，账单/剪藏
   *   归「更新」组的注意事项行仍由纯函数的 notice 文案给出）。
   */
  const handleRunDailySweep = useCallback(
    async (trigger: 'scheduled' | 'manual' = 'manual'): Promise<DailySweepSummary | null> => {
      if (dailySweepBusyRef.current) return null;
      dailySweepBusyRef.current = true;
      setDailySweepBusy(true);
      try {
        const run = await runDailySweep({
          repository,
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
          now: new Date(),
          trigger,
        });
        setDailySweepSummary(run.summary);
        // 同步「上次扫描时间」：开关重新打开时 `shouldRunSweep` 立刻看到最新值，
        // 不会因为启动时读到的旧值而多扫一次。
        dailySweepLastAtRef.current = run.summary.at;
        await refreshState();
        if (!hasDailySweepReport(run)) return run.summary;

        // 分组模板：只有**真正写过字段**的对象进「更新」组；纯提醒（逾期待办 /
        // 账单 / 剪藏）不伪造对象行，只以文本行出现在 message 里（否则会把真实
        // 写入挤出 4 行上限）。
        const lines: ToastLine[] = run.landed.map((patch) => ({
          action: 'updated' as const,
          specLabel: dailySweepSpecLabel(patch.spec_urn),
          text:
            patch.reason === 'event_ended'
              ? '已归档（日程结束）'
              : patch.reason === 'todo_overdue_autocomplete'
                ? '逾期自动完成'
                : patch.reason === 'recurrence_reminder_derived'
                  ? '循环提醒已重算到下一次'
                  : '生日/纪念日提醒已重算',
          objectId: patch.object_id,
        }));
        const message =
          run.result.notices.length > 0
            ? `${run.summary.text}\n${run.result.notices.map((n) => `· ${n.text}`).join('\n')}`
            : run.summary.text;

        if (run.batch) {
          undoBatchesRef.current.set(run.batch.id, run.batch);
          pushToast({
            id: run.batch.id,
            kind: 'info',
            text: message,
            durationMs: UNDO_WINDOW_MS,
            rejectable: true,
            ...(lines.length > 0 ? { lines } : {}),
          });
        } else {
          pushToast({ kind: 'info', text: message, durationMs: 8000 });
        }
        return run.summary;
      } catch (err) {
        if (trigger === 'manual') {
          pushToast({
            kind: 'error',
            text: `每日结算失败：${err instanceof Error ? err.message : String(err)}`,
            durationMs: 6000,
          });
        }
        return null;
      } finally {
        dailySweepBusyRef.current = false;
        setDailySweepBusy(false);
      }
    },
    [nextClock, pushToast, refreshState, syncSettings.device_id]
  );

  /**
   * P1-10：全局快捷键 Top10 唯一挂载点（判定在 utils/globalShortcuts + objectShortcuts）。
   * 回调全部读 ref，不进依赖数组：注册一次，App 其余改动零冲突面。
   */
  const globalShortcutCtxRef = useRef<{
    onFind: () => void;
    onUndo: () => boolean;
    notify: (message: string) => void;
    onToggleHelp: () => void;
    onNew: () => void;
  }>({
    onFind: () => {},
    onNew: () => {},
    onUndo: () => false,
    notify: () => {},
    onToggleHelp: () => {},
  });
  globalShortcutCtxRef.current.onFind = () => navigateView('search');
  // R13 ⌘/Ctrl+N：快速新建（当前所在对象类型作为默认标签页，弹窗内 AI 输入框自动聚焦）。
  globalShortcutCtxRef.current.onNew = () => {
    const currentSpec =
      view !== 'objects' && view !== 'capture' && view !== 'search' && view !== 'calendar' && view !== 'history' && view !== 'settings' && view !== 'trash'
        ? objectMenu.objectViewSpec[view as ObjectView]
        : undefined;
    setObjectForm(currentSpec ? { initialSpecUrn: currentSpec } : {});
  };
  globalShortcutCtxRef.current.onUndo = () => {
    // 最近一条可撤销 toast = 最近一次处理（C5：窗口内才生效）。
    const toastId = toasts.length > 0 ? toasts[toasts.length - 1]!.id : null;
    if (!toastId) return false;
    const batch = undoBatchesRef.current.get(toastId);
    if (!batch) return false;
    void handleRejectToast(toastId);
    return true;
  };
  globalShortcutCtxRef.current.notify = (message) => showNotice('info', message);
  globalShortcutCtxRef.current.onToggleHelp = () =>
    setShortcutHelpOpen((open) => !open);
  useEffect(() => {
    const controller = installGlobalShortcuts(() => ({
      isSearchView: () => viewRef.current === 'search',
      onFind: () => globalShortcutCtxRef.current.onFind(),
      onNew: () => globalShortcutCtxRef.current.onNew?.(),
      onUndo: () => globalShortcutCtxRef.current.onUndo(),
      notify: (message) => globalShortcutCtxRef.current.notify(message),
      onToggleHelp: () => globalShortcutCtxRef.current.onToggleHelp(),
    }));
    return controller.dispose;
  }, []);

  /**
   * 启动自动结算（ADR-012 §3）：开关打开 + 距上次满 20h（`shouldRunSweep`）才跑一次。
   *
   * 细节：
   * - 依赖 `dailySweepBootReady`（meta 已读回），不阻塞启动；
   * - `dailySweepBootRef` 保证 StrictMode 双挂载 / effect 重跑也只扫一次；
   * - 失败静默：`handleRunDailySweep('scheduled')` 自己吞掉错误，不影响启动；
   * - 不做前台常驻定时器：一天一次的状态推进不需要后台唤醒（ADR-012 §1.5）。
   */
  useEffect(() => {
    if (!dailySweepBootReady || !dailySweepEnabled) return;
    if (dailySweepBootRef.current) return;
    if (!shouldRunSweep(dailySweepLastAtRef.current, new Date())) return;
    dailySweepBootRef.current = true;
    void handleRunDailySweep('scheduled');
  }, [dailySweepBootReady, dailySweepEnabled, handleRunDailySweep]);

  /** 设置页开关：meta `daily_sweep_enabled` 为权威值。 */
  const handleToggleDailySweep = useCallback(async (next: boolean) => {
    setDailySweepEnabled(next);
    try {
      await repository.setMeta(DAILY_SWEEP_ENABLED_KEY, next);
    } catch {
      // meta 写失败不影响本次会话的开关状态
    }
  }, [repository]);

  /* ---------------------------------------------------------------------- *
   * 到点提醒（ADR-015）：reminder_at / 账单 due_at 真正“响”起来。
   *
   * - 服务端是权威读者（GET /api/repo/reminders/due，只读）；客户端收到
   *   非空清单后：每条写一行 ActivityLog（kind:'system'）→ 弹一条汇总 toast
 *   （每行「查看」跳对象）→ POST /reminders/ack 幂等确认；
 *   - ref 防重入 + 30s 冷却，启动与 visibilitychange 变可见各尝试一次；
 *   - 失败全部静默：提醒是旁路功能，不能影响应用启动主流程；
 *   - 不改任何对象字段（D3：提醒只记录 + 提示，不自动改对象）。
   * ---------------------------------------------------------------------- */
  const dueReminderBusyRef = useRef(false);
  const dueReminderLastRunRef = useRef<number | null>(null);

  const handleCheckDueReminders = useCallback(async (): Promise<DueReminderToastPayload | null> => {
    if (dueReminderBusyRef.current) return null;
    const nowMs = Date.now();
    if (!shouldRunReminderPass(dueReminderLastRunRef.current, nowMs)) return null;
    dueReminderBusyRef.current = true;
    dueReminderLastRunRef.current = nowMs;
    try {
      const pass = await runDueReminderPass({ repository, now: new Date() });
      if (pass.toast) {
        pushToast({
          kind: 'info',
          text: pass.toast.message,
          durationMs: 12000,
          lines: pass.toast.lines.map((line) => ({
            action: 'reminded' as const,
            specLabel: line.specLabel,
            text: line.text,
            objectId: line.objectId,
          })),
        });
      }
      return pass.toast;
    } catch {
      // 失败静默（ADR-015 §5）：仓储不可达 / 网络断开都不打扰用户。
      return null;
    } finally {
      dueReminderBusyRef.current = false;
    }
  }, [repository, pushToast]);

  /**
   * 到点提醒的触发器（P0-6）：启动一次 + 可见时每 60s 一次 + 每次变回可见立即一次。
   *
   * - ticker 只在 `document.visibilityState === 'visible'` 时存在，隐藏即清
   *   （不引入后台常驻 / 系统通知，ADR-015 §1.6 的产品取舍不变）；
   * - 回调经 ref 保持稳定，ticker 不会因为 `handleCheckDueReminders` 重建而叠加；
   * - 30s 冷却与幂等 ack 全在 `handleCheckDueReminders` / `runDueReminderPass` 里，
   *   tick 与「变可见」重复触发同一个 pass 不会重复响铃。
   */
  const dueReminderTickRef = useRef<() => void>(() => undefined);
  dueReminderTickRef.current = () => void handleCheckDueReminders();

  useEffect(() => {
    if (loading) return;
    const ticker = createReminderTicker({ onTick: () => dueReminderTickRef.current() });
    ticker.setVisible(document.visibilityState === 'visible');
    void handleCheckDueReminders();
    const onVisible = () => {
      const visible = document.visibilityState === 'visible';
      ticker.setVisible(visible);
      if (visible) void handleCheckDueReminders();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      ticker.stop();
    };
  }, [loading, handleCheckDueReminders]);

  /* ---------------------------------------------------------------------- *
   * 本地存储与健康（P0-9 / F-06 + E4 / E5 / E7）
   *
   * - `repoHealth`：`GET /api/repo/health` 的一行状态（一致性 / 自愈次数 / 最近
   *   时间 / 重建中 / BlobStore local·s3），由设置页展示；
   * - `repoRebuilding`：`HttpRepository.query()` 读到 `X-Repo-Rebuilding: 1` /
   *   health.rebuilding 时点亮 App 级 banner（下一次成功查询自动熄灭）；
   * - 失败软降级：健康接口不可达 → 设置页显示「未连接」，不影响启动主流程。
   * ---------------------------------------------------------------------- */
  const [repoHealth, setRepoHealth] = useState<RepoHealth | null>(null);
  const [repoHealthLoading, setRepoHealthLoading] = useState(false);
  const [repoHealthError, setRepoHealthError] = useState<string | null>(null);
  const [repoRebuilding, setRepoRebuilding] = useState(false);

  useEffect(() => {
    const subscribe = repository.subscribeRebuilding;
    if (typeof subscribe !== 'function') return;
    return subscribe.call(repository, setRepoRebuilding);
  }, []);

  const handleRefreshRepoHealth = useCallback(async (): Promise<void> => {
    const probe = repository.health;
    if (typeof probe !== 'function') {
      // IndexedDB 逃生阀：没有服务端健康面，直接按「本地可用」降级。
      setRepoHealth({ ok: true });
      setRepoHealthError(null);
      return;
    }
    setRepoHealthLoading(true);
    try {
      const health = await probe.call(repository);
      setRepoHealth(health);
      setRepoHealthError(health.ok ? null : '健康接口未返回 ok。');
    } catch (err) {
      setRepoHealth(null);
      setRepoHealthError(err instanceof Error ? err.message : '无法读取本地存储健康状态。');
    } finally {
      setRepoHealthLoading(false);
    }
  }, []);

  /** 「手动重建」：空请求体，服务端权威重建（不传客户端 objects）。 */
  const handleRebuildDerivedState = useCallback(async (): Promise<number> => {
    const rebuild = repository.rebuildDerivedState;
    if (typeof rebuild !== 'function') throw new Error('当前仓储不支持手动重建。');
    const count = await rebuild.call(repository);
    await handleRefreshRepoHealth();
    return count;
  }, [handleRefreshRepoHealth]);

  /**
   * 启动时读一次健康快照（不把 `repoRebuilding` 放进依赖：health 会回写那个标志，
   * 互相触发的循环会把重建中的 banner 刷掉；重建期间的观察由订阅与查询负责）。
   */
  useEffect(() => {
    if (loading) return;
    void handleRefreshRepoHealth();
  }, [loading, handleRefreshRepoHealth]);

  /**
   * Writes/removes event↔contact attendee relations (src=event, dst=contact,
   * kind='attendee', actor_kind='human'). Queued so rapid multi-select
   * toggles apply in order against the latest persisted relations snapshot.
   */
  const attendeeWriteQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const handleSetEventAttendees = useCallback(
    (eventId: string, contactIds: string[]) => {
      const run = attendeeWriteQueueRef.current.then(async () => {
        const now = new Date().toISOString();
        const allRelations = await repository.listRelations();
        const plan = planAttendeeRelationSync(
          eventId,
          allRelations,
          contactIds,
          'human',
          now
        );
        await Promise.all([
          ...plan.put.map((relation) => repository.putRelation(relation)),
          ...plan.remove.map((relation) => repository.deleteRelation(relation)),
        ]);
        setRelations(await repository.listRelations());
      });
      attendeeWriteQueueRef.current = run.catch(() => undefined);
      return run.catch(async (error) => {
        const latest = await repository.listRelations().catch(() => null);
        if (latest) setRelations(latest);
        showNotice(
          'error',
          `保存参与者失败：${error instanceof Error ? error.message : String(error)}`
        );
        throw error;
      });
    },
    [showNotice]
  );

  const handleNavSelect = useCallback((next: NavView) => {
    setSelectedObjectId(null);
    setMetaOpen(false);
    setTocOpen(false);
    navigateView(next);
  }, [navigateView]);

  const sortPinnedNotes = useCallback((list: ShiguangObject[]) => {
    const pinnedAtOf = (o: ShiguangObject): string | null =>
      o.spec_urn === SPEC_URNS.NOTE &&
      typeof o.payload.pinned_at === 'string' &&
      o.payload.pinned_at
        ? o.payload.pinned_at
        : null;
    if (!list.some((o) => pinnedAtOf(o) !== null)) return list;
    return [...list].sort((a, b) => {
      const pa = pinnedAtOf(a);
      const pb = pinnedAtOf(b);
      if ((pa !== null) !== (pb !== null)) return pa !== null ? -1 : 1;
      if (pa && pb && pa !== pb) return pb.localeCompare(pa);
      return 0;
    });
  }, []);

  const filteredObjects = useMemo(() => {
    const list =
      specFilter === 'all'
        ? objects
        : specFilter === 'unknown'
          ? objects.filter((o) => !objectMenu.knownSpecUrns.has(o.spec_urn))
          : objects.filter((o) => o.spec_urn === specFilter);
    return sortPinnedNotes(list);
  }, [objects, specFilter, sortPinnedNotes, objectMenu]);

  const specCounts = useMemo(() => {
    const counts: Record<string, number> = { all: objects.length, unknown: 0 };
    for (const o of objects) {
      if (!objectMenu.knownSpecUrns.has(o.spec_urn)) {
        counts.unknown = (counts.unknown ?? 0) + 1;
      } else {
        counts[o.spec_urn] = (counts[o.spec_urn] ?? 0) + 1;
      }
    }
    return counts;
  }, [objects, objectMenu]);

  const todoActiveCount = useMemo(
    () =>
      objects.filter((o) => {
        if (o.spec_urn !== SPEC_URNS.TODO) return false;
        const status = normalizeTodoStatus(o.payload.status);
        return status === 'open' || status === 'in_progress';
      }).length,
    [objects]
  );

  /** Live-object counts per custom spec; drives the delete-confirmation copy. */
  const customSpecObjectCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const obj of objects) {
      if (obj.deleted_at || obj.purged_at) continue;
      if (isCustomSpecUrn(obj.spec_urn)) counts[obj.spec_urn] = (counts[obj.spec_urn] ?? 0) + 1;
    }
    return counts;
  }, [objects]);

  const navItems = useMemo(() => {
    const countForChild = (id: string): number | undefined => {
      if (id === 'todo') return todoActiveCount;
      const spec = objectMenu.objectViewSpec[id];
      return spec ? specCounts[spec] ?? 0 : undefined;
    };
    return navItemsBase.map((item) => {
      if (item.children && item.children.length > 0) {
        return {
          ...item,
          // 父项「对象」的角标是全部对象数，子项各自按类型计数。
          count: item.id === 'objects' ? objects.length : item.count,
          children: item.children.map((child) => {
            const count = countForChild(child.id);
            return typeof count === 'number' ? { ...child, count } : child;
          }),
        };
      }
      if (item.id === 'objects') return { ...item, count: objects.length };
      const count = countForChild(item.id);
      return typeof count === 'number' ? { ...item, count } : item;
    });
  }, [navItemsBase, objectMenu, objects.length, specCounts, todoActiveCount]);

  // R13 标签严格化：把用户已有标签作为受控词表随分流请求发给服务端。
  const knownTagsRef = useRef<string[]>([]);
  knownTagsRef.current = Array.from(
    new Set(objects.flatMap((obj) => obj.tags ?? []).filter((tag) => typeof tag === 'string' && tag.trim()))
  ).slice(0, 80);

  const runAITriageForRaw = useCallback(
    async (
      raw: RawEntry,
      attachedBlobs: BlobRecord[],
      localOnly = false,
      options?: {
        scopeHint?: string;
        allowedSpecUrns?: string[];
        targetObjectId?: string;
        /**
         * Whitelist of candidate object_ids injected into this request
         * (ADR-006 §2.1.1): `items[].object_id` may only update one of these.
         */
        candidateIds?: string[];
        /** Prepended to the success notice when new objects were created. */
        noticePrefix?: string;
        /** Undo batch recorder active during a composer submission. */
        undoBatch?: UndoBatch | null;
        /**
         * AI 调试日志记录器（ADR-008）：由提交入口（handleScopeSubmit /
         * 历史重解析）传入，本条会写入 request/response/steps/result。
         * 不传则不记录（例如后台重建路径）。
         */
        debugRecorder?: DebugLogRecorder;
        /**
         * P0-2 ①：home / type 作用域的顶层 answer 也升格为独立回答卡；
         * 不传（或传 object，由 `targetObjectId` 分支处理）时保持原行为。
         */
        answerScope?: AnswerCardScope;
        /** 回答卡头标题（作用于描述，例如「首页」/「待办」）。 */
        answerScopeTitle?: string;
        /** 本次 triage 的 processing_runs.run_id 回调（App 整理中状态跟踪）。 */
        onRunId?: (runId: string) => void;
      }
    ): Promise<TriageRunOutcome> => {
      const modelTag =
        aiSettings.mode === 'custom_openai' ? aiSettings.model_name || 'custom' : '服务端默认';
      const idempotencyKey = buildIdempotencyKey(
        raw.raw_id,
        aiSettings.prompt_version,
        'multi',
        modelTag
      );
      const runId = randomId('run');
      const startTime = new Date().toISOString();
      options?.undoBatch?.runIds.push(runId);

      const pendingRun: ProcessingRun = {
        run_id: runId,
        raw_id: raw.raw_id,
        idempotency_key: `${idempotencyKey}::${Date.now().toString(36).slice(-4)}`,
        provider: aiSettings.provider_label,
        model_name: modelTag,
        prompt_version: aiSettings.prompt_version,
        status: 'running',
        outputs: [],
        created_at: startTime,
        started_at: startTime,
      };
      await repository.putProcessingRun(pendingRun);
      options?.onRunId?.(runId);
      let affectedIds: string[] = [];

      try {
        const requestStartedMs = Date.now();
        const requestBody = {
          raw_id: raw.raw_id,
          text: options?.scopeHint
            ? `${raw.content_text ?? ''}\n\n${options.scopeHint}`
            : (raw.content_text ?? ''),
          modality: raw.modality,
          // 日程参与者实体解析：live 联系人白名单 + 默认「我」（服务端 AI 模块消费）。
          contacts: buildAttendeeContactsPayload(objects),
          self_contact_id: defaultSelfContactId(objects),
          attachments: attachedBlobs.map((b) => {
            const extracted = getExtractedText(b.blob_id);
            return {
              blob_id: b.blob_id,
              mime_type: b.mime_type,
              filename: b.filename,
              data_url: b.data_url,
              ...(extracted ? { extracted_text: extracted } : {}),
            };
          }),
          settings: aiSettings,
          tz_offset_minutes: -new Date().getTimezoneOffset(),
          time_zone:
            typeof Intl !== 'undefined'
              ? Intl.DateTimeFormat().resolvedOptions().timeZone
              : undefined,
          known_tags: knownTagsRef.current,
        };
        // AI 调试日志（ADR-008）：只记路径与体量，不重复存大段上下文。
        options?.debugRecorder?.noteRequest('/api/ai/triage', requestBody, requestStartedMs);
        // R18：移动网络韧性（40s 超时 + 网络类失败最多 1 次短退避重试；离线快速失败）。
        const resp = await resilientFetch('/api/ai/triage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        }, {
          timeoutMs: TRIAGE_REQUEST_TIMEOUT_MS,
          retries: 1,
          retryDelayMs: 800,
          onRetry: (attempt, reason) => {
            options?.debugRecorder?.noteStep(`整理请求重试 #${attempt}：${reason}`);
          },
        });

        const data = (await resp.json()) as {
          error?: string;
          provider?: string;
          model_name?: string;
          prompt_version?: string;
          /** object 作用域问答的直接回答（ADR-004 §2 / ADR-011 answer 契约）。 */
          answer?: unknown;
          /** ADR-019：本次读不到的附件（图片在视觉未启用/失败时出现在这里）。 */
          unreadable?: string[];
          /** ADR-019：视觉通道是否真的用上了 / 是否降级回主 chat。 */
          vision?: { used?: unknown; degraded?: unknown; reason?: unknown };
          items?: Array<{
            spec_urn: string;
            tags?: string[];
            payload: Record<string, unknown>;
            confidence_note?: string;
            /** ADR-006 §2.1.1: update this existing candidate object. */
            object_id?: string;
            temp_id?: string;
            /** 日程参与者 AI 解析结果（服务端 attendee-resolution）。 */
            attendees?: AttendeeResolution;
          }>;
        };

        if (!resp.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        if (Array.isArray(data.unreadable) && data.unreadable.length > 0) {
          draftHandleRef.current?.markUnreadable(data.unreadable);
        }
        const unreadableNotes = Array.isArray(data.unreadable)
          ? data.unreadable.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
          : [];
        const visionDegraded = data.vision?.degraded === true;
        const visionReason =
          typeof data.vision?.reason === 'string' ? data.vision.reason.trim() : '';
        // ADR-011：answer 形状兼容（string / { text, citations? }）统一经 core
        // sanitizeAnswer 清洗；引用白名单过滤在下方拿全本轮 outputs 后做。
        const parsedAnswer = sanitizeAnswer(data.answer);
        options?.debugRecorder?.noteResponse({
          provider: data.provider,
          model: data.model_name,
          answer: parsedAnswer?.text,
        });

        
        const rawItemsCount = (data.items ?? []).length;
        const items = options?.allowedSpecUrns
          ? filterTriageItemsByScope(data.items ?? [], options.allowedSpecUrns)
          : (data.items ?? []);

        const outputs: ProcessingOutputRef[] = [];
        const toastSources: Array<{
          action?: string;
          spec_urn?: string;
          object_id?: string;
          object?: ShiguangObject | null;
          /** P1-12：本行时间由口语时段推断时的行尾标注（无推断时不设）。 */
          timeOfDayAnnotation?: string;
        }> = [];
        /**
         * P1-12：口语时段推断标注 —— 服务端 `normalizeEventTimes` 把
         * 「晚上」等时段词确定性地写进 event `start_at`；这里在客户端复算同一
         * 张表（`resolveDefaultStart` 纯函数），命中且与落库时间一致时把
         * 「按口语时段推断（晚上 → 19:00）」附到该行 toast / 结果条。带明确
         * 钟点（「晚上8点」）不标注；锚点以本条 raw 的 `captured_at` 为准。
         */
        const timeAnnotationFor = (payload: Record<string, unknown>): string | undefined => {
          const annotation = inferTimeOfDayAnnotation(
            raw.content_text ?? '',
            payload.start_at ?? payload.due_at,
            new Date(raw.captured_at)
          );
          return annotation?.label;
        };
        const createdIds: string[] = [];
        /** Audit trail of AI claims the client refused to execute (ADR-006 §2.5). */
        const corrections: string[] = [];
        const pushCorrection = (message: string) => {
          const trimmed = message.trim().slice(0, 120);
          if (trimmed) {
            corrections.push(trimmed);
            options?.debugRecorder?.noteCorrection(trimmed);
          }
        };
        // ADR-019 方案 C：视觉未启用 / 视觉通道失败 → 图片进 unreadable。
        // 服务端已保证 200 + 文字 triage，这里只把事实告知用户与审计链。
        for (const note of unreadableNotes) pushCorrection(`附件未读取：${note}`);
        if (visionDegraded && visionReason) {
          options?.debugRecorder?.noteStep(`视觉通道降级：${visionReason}`);
        }
        /**
         * P0-5：本轮被裁掉的 schema 外字段（AI 常把内置默认字段塞进别的对象，
         * 例如给自定义「书单」注入 status/priority/due_at）。
         */
        const droppedFields = new Set<string>();
        const droppedToastLines = (): ToastLine[] => {
          if (droppedFields.size === 0) return [];
          const text = `已移除未知字段：${Array.from(droppedFields).join('、')}`;
          return [
            {
              action: 'updated',
              specLabel: '字段校验',
              text: text.length > 60 ? `${text.slice(0, 59)}…` : text,
            },
          ];
        };
        let updatedCount = 0;
        let pendingRoute: {
          route: CaptureRoute;
          item: {
            spec_urn: string;
            tags?: string[];
            payload: Record<string, unknown>;
            confidence_note?: string;
          };
        } | null = null;

        const normalizeItem = (item: {
          spec_urn: string;
          tags?: string[];
          payload: Record<string, unknown>;
          confidence_note?: string;
        }, opts?: { partial?: boolean }): Record<string, unknown> => {
          const partial = opts?.partial === true;
          // P0-5 / D-4：落库前按已注册 spec 的 properties 白名单裁剪。AI 会按内置对象
          // 的习惯补上 schema 外字段（A-custom-2 实测：自定义对象被注入
          // status/priority/started_at/due_at/reminder_at/notes）。
          // D-4 写入兑底：未注册 spec（custom_specs 注册完成前的启动时序 / 已删配方）
          // 不再原样放行 —— 保留 title + 未知字段丢弃 + 记 correction（不静默）。
          const crop = cropPayloadForWrite(item.spec_urn, item.payload ?? {});
          if (crop.dropped.length > 0) {
            for (const key of crop.dropped) droppedFields.add(key);
            pushCorrection(`已移除未知字段：${crop.dropped.join('、')}`);
          }
          if (crop.unregisteredFallback) {
            pushCorrection(
              `对象规范 ${item.spec_urn} 当前未注册（可能在启动时序内）：仅保留标题，其余字段未写入`
            );
          }
          const validCheck = validateObjectPayload(item.spec_urn, crop.payload);
          const safePayload: Record<string, unknown> = { ...crop.payload };
          // `partial`（object 作用域局部更新）：AI 只返回要改的字段，缺失 required
          // 并不代表新建/转置，此处不得注入默认值（否则会把 bill.amount 抹成 0、
          // 把 status 改成 unpaid、把 note 派生字段改成默认值）。
          if (!validCheck.valid && !partial) {
            if (item.spec_urn === SPEC_URNS.TODO && !safePayload.status) {
              safePayload.status = 'open';
            }
            if (item.spec_urn === SPEC_URNS.NOTE && !safePayload.content) {
              safePayload.content = raw.content_text ?? '';
            }
            if (item.spec_urn === SPEC_URNS.IDEA && !safePayload.content) {
              safePayload.content = raw.content_text ?? '';
            }
            if (item.spec_urn === SPEC_URNS.TASK && !safePayload.status) {
              safePayload.status = 'queued';
            }
            if (item.spec_urn === SPEC_URNS.TASK && !safePayload.content) {
              safePayload.content = raw.content_text ?? '';
            }
            if (item.spec_urn === SPEC_URNS.MEDIA && !safePayload.media_kind) {
              safePayload.media_kind = 'photo';
            }
            // 账单：按 bill 契约补默认值（ADR-005 定稿 §1）。
            if (item.spec_urn === SPEC_URNS.BILL) {
              const amountNum = Number(safePayload.amount);
              if (!Number.isFinite(amountNum) || amountNum < 0) safePayload.amount = 0;
              else safePayload.amount = Math.round(amountNum * 100) / 100;
              if (typeof safePayload.currency !== 'string' || !safePayload.currency) {
                safePayload.currency = 'CNY';
              }
              if (
                safePayload.billing_cycle !== 'monthly' &&
                safePayload.billing_cycle !== 'quarterly' &&
                safePayload.billing_cycle !== 'yearly'
              ) {
                safePayload.billing_cycle = 'one_time';
              }
              if (
                safePayload.status !== 'paid' &&
                safePayload.status !== 'cancelled'
              ) {
                safePayload.status = 'unpaid';
              }
            }
          }
          if (
            (item.spec_urn === SPEC_URNS.MEDIA || item.spec_urn === SPEC_URNS.NOTE) &&
            attachedBlobs.length > 0 &&
            !Array.isArray(safePayload.media_refs)
          ) {
            safePayload.media_refs = attachedBlobs.map((b) => b.blob_id);
          }
          if (item.spec_urn === SPEC_URNS.NOTE) {
            // 局部更新不得用 buildNotePayload 的默认值（reminder_at/cover_ref/
            // status 等）覆盖既有值；派生字段由下方笔记分支自己维护。
            return partial ? safePayload : buildNotePayload(safePayload);
          }
          if (item.spec_urn === SPEC_URNS.CONTACT) {
            const derived = deriveContactReminderFor(safePayload);
            if (derived) safePayload.reminder_at = derived;
          }
          return safePayload;
        };

        /**
         * Shared partial-update writer (ADR-006 §3.2 / §6 P0): both the
         * object-detail scope (`targetObjectId`) and the `items[].object_id`
         * update path run through this ONE implementation —
         * normalizeItem(partial) → mergeObjectScopedPayload →
         * buildCaptureUpdateOps(action:'supersede', allowNullClear) + derived
         * ops, respecting human field locks. Returns ops without writing;
         * callers persist the object + append the ops.
         */
        const applyAIPartialUpdate = async (
          target: ShiguangObject,
          item: {
            spec_urn: string;
            tags?: string[];
            payload: Record<string, unknown>;
            confidence_note?: string;
          },
          opts?: { summaryPrefix?: string }
        ): Promise<{
          object: ShiguangObject;
          ops: SyncOp[];
          output: ProcessingOutputRef | null;
        }> => {
          const safePayload = normalizeItem(item, { partial: true });
          const now = new Date().toISOString();
          const merged = mergeObjectScopedPayload(target, safePayload, item.tags ?? []);
          if (target.spec_urn === SPEC_URNS.NOTE) {
            // AI 不得改写人工维护的笔记派生字段与展示开关。
            for (const key of [
              'word_count',
              'reading_minutes',
              'last_edited_at',
              'pinned_at',
              'render_mode',
            ]) {
              delete merged.payload[key];
            }
            if (typeof merged.payload.content === 'string') {
              Object.assign(
                merged.payload,
                buildNoteEditPatch(
                  target.payload as NotePayload,
                  { content: merged.payload.content },
                  now
                )
              );
            }
          }
          if (target.spec_urn === SPEC_URNS.CONTACT) {
            const derived = deriveContactReminderFor(merged.payload);
            if (derived && target.field_locks?.['payload.reminder_at']?.locked_by !== 'human') {
              merged.payload.reminder_at = derived;
            }
          }
          const nextStatus =
            target.spec_urn === SPEC_URNS.TODO && typeof merged.payload.status === 'string'
              ? normalizeTodoStatus(merged.payload.status)
              : null;
          const lifecyclePatch = nextStatus
            ? buildTodoStatusPatch(target.payload, nextStatus, now)
            : {};
          if (attachedBlobs.length > 0) {
            const existingRefs = Array.isArray(target.payload.media_refs)
              ? (target.payload.media_refs as string[])
              : [];
            merged.payload.media_refs = Array.from(
              new Set([...existingRefs, ...attachedBlobs.map((b) => b.blob_id)])
            );
          }
          const mediaRefsChanged =
            JSON.stringify(merged.payload.media_refs) !==
            JSON.stringify(target.payload.media_refs ?? []);
          const regularPayload = { ...merged.payload };
          for (const key of Object.keys(lifecyclePatch)) delete regularPayload[key];
          // media_refs 属于 schema-owned 字段，buildCaptureUpdateOps 会跳过，单独追加 op。
          delete regularPayload.media_refs;
          const result = buildCaptureUpdateOps({
            target,
            incomingPayload: regularPayload,
            incomingTags: merged.tags,
            action: 'supersede',
            // 局部更新：mergeObjectScopedPayload 已过滤 required /
            // human-locked 字段，这里允许显式 null 落库清空（reminder_at 置空）。
            allowNullClear: true,
            hlc: nextClock(),
            deviceId: syncSettings.device_id,
            createdAt: now,
            opIdPrefix: `op_${raw.raw_id}_${Date.now().toString(36).slice(-4)}`,
          });
          let updated = result.object;
          const ops: SyncOp[] = [...result.ops];
          if (
            mediaRefsChanged &&
            merged.payload.media_refs !== undefined &&
            !updated.field_locks?.['payload.media_refs']?.locked_by
          ) {
            const mediaOp: SyncOp = {
              op_id: randomId('op'),
              object_id: updated.object_id,
              spec_urn: updated.spec_urn,
              hlc: nextClock(),
              device_id: syncSettings.device_id,
              app_id: 'shiguang-web',
              actor_kind: 'ai',
              op_type: 'set',
              path: 'payload.media_refs',
              merge_hint: 'append',
              value_json: JSON.stringify(merged.payload.media_refs),
              created_at: now,
            };
            updated = applySyncOp(updated, mediaOp).object;
            ops.push(mediaOp);
          }
          for (const [key, value] of Object.entries(lifecyclePatch)) {
            const path = `payload.${key}`;
            if (updated.field_locks?.[path]?.locked_by === 'human') continue;
            if (JSON.stringify(updated.payload[key]) === JSON.stringify(value)) continue;
            const derivedOp: SyncOp = {
              op_id: randomId('op'),
              object_id: updated.object_id,
              spec_urn: updated.spec_urn,
              hlc: nextClock(),
              device_id: syncSettings.device_id,
              app_id: 'shiguang-web',
              actor_kind: 'system',
              op_type: 'set',
              path,
              merge_hint: 'lww',
              value_json: JSON.stringify(value),
              created_at: now,
            };
            updated = applySyncOp(updated, derivedOp).object;
            ops.push(derivedOp);
          }
          let output: ProcessingOutputRef | null = null;
          if (ops.length > 0) {
            const changedFields = Array.from(
              new Set(
                ops
                  .filter((op) => op.path.startsWith('payload.'))
                  .map((op) => op.path.slice('payload.'.length))
              )
            );
            output = {
              object_id: updated.object_id,
              spec_urn: updated.spec_urn,
              action: 'updated',
              summary: `${opts?.summaryPrefix ?? '按作用域更新'}「${getObjectTitle(updated)}」：${
                ops.length
              } 处变更${
                changedFields.length > 0
                  ? `（${changedFields.slice(0, 4).join('、')}${changedFields.length > 4 ? ' 等' : ''}）`
                  : ''
              }`,
            };
          }
          return { object: updated, ops, output };
        };

        /**
         * Persists one existing-object partial update (default target / candidate
         * object_id): undo snapshot → merge → object + ops + derived_from lineage.
         */
        const persistPartialUpdate = async (
          targetObject: ShiguangObject,
          item: {
            spec_urn: string;
            tags?: string[];
            payload: Record<string, unknown>;
            confidence_note?: string;
          },
          opts?: { summaryPrefix?: string }
        ): Promise<{ object: ShiguangObject; output: ProcessingOutputRef | null }> => {
          if (options?.undoBatch) {
            await recordUndoObjectBefore(repository, options.undoBatch, targetObject.object_id);
          }
          const applied = await applyAIPartialUpdate(targetObject, item, opts);
          if (applied.ops.length === 0) return { object: targetObject, output: null };
          const now = new Date().toISOString();
          const persisted: ShiguangObject = {
            ...applied.object,
            raw_entry_ids: Array.from(
              new Set([...(applied.object.raw_entry_ids ?? []), raw.raw_id])
            ),
          };
          await Promise.all([
            repository.putObject(persisted),
            ...applied.ops.map((op) => repository.appendOp(op)),
            repository.putRelation({
              src_id: targetObject.object_id,
              dst_id: raw.raw_id,
              kind: 'derived_from',
              actor_kind: 'ai',
              created_at: now,
            }),
          ]);
          return { object: persisted, output: applied.output };
        };

        // Object-detail scope: default target object for same-spec items without
        // an explicit object_id, while allowing cross-object items (other specs,
        // or object_id hit in 【候选对象】) through the shared write paths.
        const initialTarget = options?.targetObjectId
          ? await repository.getObject(options.targetObjectId)
          : null;
        if (options?.targetObjectId && !initialTarget) {
          throw new Error('找不到当前对象，无法应用作用域输入');
        }
        let targetCurrent: ShiguangObject | null = initialTarget;
        let targetTouched = false;

        const createdEventIds: string[] = [];
        /** 新建 event 的参与者解析结果（与 createdEventIds 同序）。 */
        const createdEventAttendees: Array<{ eventId: string; attendees?: AttendeeResolution }> = [];
        for (const item of items) {
          // ADR-006 §2.1.1: items[].object_id = update this existing object.
          // The id must be in the candidate whitelist (candidates ∪ object-scope
          // target); anything else is dropped and the item falls back to the
          // new-object path (never write to an unknown id).
          const claimedObjectId = typeof item.object_id === 'string' ? item.object_id.trim() : '';
          if (claimedObjectId) {
            const whitelisted =
              claimedObjectId === options?.targetObjectId ||
              (options?.candidateIds ?? []).includes(claimedObjectId);
            const claimedTarget = whitelisted ? await repository.getObject(claimedObjectId) : null;
            if (
              whitelisted &&
              claimedTarget &&
              !claimedTarget.deleted_at &&
              !claimedTarget.purged_at &&
              claimedTarget.spec_urn === item.spec_urn
            ) {
              const isDefaultTarget =
                Boolean(options?.targetObjectId) &&
                claimedTarget.object_id === options?.targetObjectId;
              const applied = await persistPartialUpdate(
                claimedTarget,
                item,
                isDefaultTarget ? undefined : { summaryPrefix: '更新已有对象' }
              );
              if (applied.output) {
                updatedCount += 1;
                outputs.push(applied.output);
                toastSources.push({
                  action: applied.output.action,
                  spec_urn: applied.output.spec_urn,
                  object_id: applied.output.object_id,
                  object: applied.object,
                  timeOfDayAnnotation: timeAnnotationFor(applied.object.payload),
                });
                createdIds.push(claimedTarget.object_id);
                if (isDefaultTarget) {
                  targetCurrent = applied.object;
                  targetTouched = true;
                }
              } else if (isDefaultTarget) {
                // 默认目标对象的局部更新（无可变字段）不写 corrections。
              } else {
                pushCorrection(
                  `item#${items.indexOf(item) + 1} object_id=${claimedObjectId} produced no changes`
                );
              }
              continue;
            }
            pushCorrection(
              `item#${items.indexOf(item) + 1} object_id=${claimedObjectId} not in candidates → created instead`
            );
          }
          // Object-detail scope default target: same-spec item without an
          // explicit object_id merges into the default target object.
          if (
            options?.targetObjectId &&
            initialTarget &&
            !claimedObjectId &&
            item.spec_urn === initialTarget.spec_urn
          ) {
            const currentTarget = targetCurrent ?? initialTarget;
            const applied = await persistPartialUpdate(currentTarget, item);
            if (applied.output) {
              updatedCount += 1;
              outputs.push(applied.output);
              toastSources.push({
                action: applied.output.action,
                spec_urn: applied.output.spec_urn,
                object_id: applied.output.object_id,
                object: applied.object,
                timeOfDayAnnotation: timeAnnotationFor(applied.object.payload),
              });
              createdIds.push(currentTarget.object_id);
              targetCurrent = applied.object;
              targetTouched = true;
            }
            continue;
          }

          const safePayload = normalizeItem(item);
          const incomingTitle = typeof safePayload.title === 'string' ? safePayload.title : '';
          const route = routeCapture(
            {
              text: raw.content_text ?? '',
              specUrns: [item.spec_urn],
              incomingTitle,
            },
            // 作用域化分流只允许在同类对象内合并，避免把媒体/笔记追加到异类对象上。
            objects.filter((o) => o.spec_urn === item.spec_urn)
          );

          if (route.decision === 'append' && route.candidates[0]) {
            // 步骤 1 & 2：从所有对象中寻找相关联的对象，分析是否与该对象的目标相符以决定修改
            const targetId = route.candidates[0].object_id;
            const target = (await repository.getObject(targetId)) ?? null;
            // 步骤 4：如果对象符合修改目标且类型一致，则进行修改/追加；若不符合则走下方的新增分支
            if (target && target.spec_urn === item.spec_urn) {
              const now = new Date().toISOString();
              const isModifyIntent = /(改成|调整|改到|改为|更新|换成|延迟|提前|修改)/.test(raw.content_text ?? '');
              const updateAction = isModifyIntent ? 'supersede' : 'append';
              const merged = buildCaptureUpdateOps({
                target,
                incomingPayload: safePayload,
                incomingTags: Array.isArray(item.tags) ? item.tags : [],
                action: updateAction,
                hlc: nextClock(),
                deviceId: syncSettings.device_id,
                createdAt: now,
                opIdPrefix: `op_${raw.raw_id}_${Date.now().toString(36).slice(-4)}`,
              });
              let updatedObject = merged.object;
              const mergedOps: SyncOp[] = [...merged.ops];
              if (
                target.spec_urn === SPEC_URNS.CONTACT &&
                target.field_locks?.['payload.reminder_at']?.locked_by !== 'human'
              ) {
                const derived = deriveContactReminderFor(updatedObject.payload);
                if (derived && derived !== updatedObject.payload.reminder_at) {
                  const derivedOp: SyncOp = {
                    op_id: randomId('op'),
                    object_id: target.object_id,
                    spec_urn: target.spec_urn,
                    hlc: nextClock(),
                    device_id: syncSettings.device_id,
                    app_id: 'shiguang-web',
                    actor_kind: 'system',
                    op_type: 'set',
                    path: 'payload.reminder_at',
                    merge_hint: 'lww',
                    value_json: JSON.stringify(derived),
                    created_at: now,
                  };
                  updatedObject = applySyncOp(updatedObject, derivedOp).object;
                  mergedOps.push(derivedOp);
                }
              }
              if (options?.undoBatch) {
                await recordUndoObjectBefore(repository, options.undoBatch, target.object_id);
              }
              await Promise.all([
                repository.putObject({
                  ...updatedObject,
                  raw_entry_ids: Array.from(
                    new Set([...(updatedObject.raw_entry_ids ?? []), raw.raw_id])
                  ),
                }),
                ...mergedOps.map((op) => repository.appendOp(op)),
                repository.putRelation({
                  src_id: target.object_id,
                  dst_id: raw.raw_id,
                  kind: 'derived_from',
                  actor_kind: 'ai',
                  created_at: now,
                }),
              ]);
              updatedCount += 1;
              outputs.push({
                object_id: target.object_id,
                spec_urn: target.spec_urn,
                action: 'updated',
                summary: `追加到已有对象「${getObjectTitle(target)}」`,
              });
              toastSources.push({
                action: 'updated',
                spec_urn: target.spec_urn,
                object_id: target.object_id,
                object: updatedObject,
                timeOfDayAnnotation: timeAnnotationFor(updatedObject.payload),
              });
              createdIds.push(target.object_id);
              continue;
            }
          }

          if (route.decision === 'confirm' && route.candidates.length > 0 && !pendingRoute) {
            // 不确定：先交给用户选是合并到某条已有对象，还是新建。
            pendingRoute = { route, item: { ...item, payload: safePayload } };
            continue;
          }

          const hlc = nextClock();
          const now = new Date().toISOString();
          const objectId = randomId('obj');
          const aiCreatedTags = Array.isArray(item.tags) ? item.tags : [];
          const newObj: ShiguangObject = {
            object_id: objectId,
            spec_urn: item.spec_urn,
            schema_version: getSpec(item.spec_urn)?.schema_version ?? '1.0.0',
            raw_entry_ids: [raw.raw_id],
            tags: aiCreatedTags,
            // R13：AI 打的标签记来源为 'ai'（前端用虚线 + AI 标识区分，可一键移除）。
            ...(aiCreatedTags.length > 0
              ? { tag_sources: buildTagSources(aiCreatedTags, aiCreatedTags) }
              : {}),
            privacy: { local_only: localOnly, allow_vector: !localOnly },
            // 新建对象：补齐内置 spec 缺失的可选字段（显式 null / [] / 默认值）。
            payload:
              item.spec_urn === SPEC_URNS.CONTACT
                ? withContactReminderDerived(
                    applySpecCreationDefaults(item.spec_urn, safePayload)
                  )
                : applySpecCreationDefaults(item.spec_urn, safePayload),
            field_locks: {},
            version_hlc: hlc,
            created_at: now,
            updated_at: now,
          };

          if (options?.undoBatch) {
            await recordUndoObjectBefore(repository, options.undoBatch, objectId);
          }
          await Promise.all([
            repository.putObject(newObj),
            repository.putRelation({
              src_id: objectId,
              dst_id: raw.raw_id,
              kind: 'derived_from',
              actor_kind: 'ai',
              created_at: now,
            }),
            repository.appendOp({
              op_id: randomId('op'),
              object_id: objectId,
              spec_urn: item.spec_urn,
              hlc,
              device_id: syncSettings.device_id,
              app_id: 'shiguang-web',
              actor_kind: 'ai',
              op_type: 'set',
              path: 'payload',
              merge_hint: 'lww',
              value_json: JSON.stringify(safePayload),
              created_at: now,
            }),
          ]);

          outputs.push({
            object_id: objectId,
            spec_urn: item.spec_urn,
            action: 'created',
            summary: `新建${getSpecLabel(item.spec_urn)}「${getObjectTitle(newObj)}」`,
          });
          toastSources.push({
            action: 'created',
            spec_urn: item.spec_urn,
            object_id: objectId,
            object: newObj,
            timeOfDayAnnotation: timeAnnotationFor(newObj.payload),
          });
          createdIds.push(objectId);
          if (item.spec_urn === SPEC_URNS.EVENT) {
            createdEventIds.push(objectId);
            createdEventAttendees.push({ eventId: objectId, attendees: item.attendees });
          }
        }

        // 日程参与者链接：优先消费服务端 AI 解析结果（唯一命中 + 默认「我」直接写
        // attendee 关系；多候选/无命中绝不静默猜，转为待确认提示）。
        // 服务端未返回解析（如 agent 路径）时回退旧的客户端唯一标题匹配，并补默认「我」。
        const attendeeNames: string[] = [];
        const attendeeFollowups = new Set<string>();
        if (createdEventIds.length > 0) {
          try {
            const now = new Date().toISOString();
            const serverResolved = createdEventAttendees.some((entry) => Boolean(entry.attendees));
            const relationsToWrite: Array<{
              src_id: string;
              dst_id: string;
              kind: 'attendee';
              actor_kind: 'ai';
              created_at: string;
            }> = [];
            const titleById = new Map<string, string>();
            for (const contact of objects) {
              if (contact.spec_urn === SPEC_URNS.CONTACT) {
                titleById.set(contact.object_id, getObjectTitle(contact));
              }
            }
            if (serverResolved) {
              for (const entry of createdEventAttendees) {
                if (!entry.attendees) continue;
                const ids = attendeeContactIdsFromResolution(
                  entry.attendees,
                  defaultSelfContactId(objects)
                );
                for (const contactId of ids) {
                  relationsToWrite.push({
                    src_id: entry.eventId,
                    dst_id: contactId,
                    kind: 'attendee',
                    actor_kind: 'ai',
                    created_at: now,
                  });
                  const name = titleById.get(contactId);
                  if (name && !attendeeNames.includes(name)) attendeeNames.push(name);
                }
                for (const line of describeAttendeeFollowups(entry.attendees)) {
                  attendeeFollowups.add(line);
                }
              }
            } else {
              const liveContacts = (await repository.listObjects()).filter(
                (o) => o.spec_urn === SPEC_URNS.CONTACT && !o.deleted_at && !o.purged_at
              );
              const matchedContacts = matchAttendeeContacts(
                raw.content_text ?? '',
                liveContacts
              );
              for (const contact of matchedContacts) {
                for (const eventId of createdEventIds) {
                  relationsToWrite.push({
                    src_id: eventId,
                    dst_id: contact.object_id,
                    kind: 'attendee',
                    actor_kind: 'ai',
                    created_at: now,
                  });
                }
                const name = getObjectTitle(contact);
                if (name && !attendeeNames.includes(name)) attendeeNames.push(name);
              }
              // 默认「我」（可移除）：无服务端解析路径也默认带上自我联系人。
              const selfId = defaultSelfContactId(objects);
              const selfObj = findSelfContact(objects);
              if (selfId) {
                for (const eventId of createdEventIds) {
                  if (
                    !relationsToWrite.some(
                      (rel) => rel.src_id === eventId && rel.dst_id === selfId
                    )
                  ) {
                    relationsToWrite.push({
                      src_id: eventId,
                      dst_id: selfId,
                      kind: 'attendee',
                      actor_kind: 'ai',
                      created_at: now,
                    });
                  }
                }
                const selfName = selfObj ? getObjectTitle(selfObj) : '我';
                if (selfName && !attendeeNames.includes(selfName)) attendeeNames.push(selfName);
              }
            }
            if (relationsToWrite.length > 0) {
              await Promise.all(relationsToWrite.map((relation) => repository.putRelation(relation)));
              setRelations(await repository.listRelations());
            }
          } catch {
            // The event itself is already written; attendee linking is best-effort.
            pushCorrection('attendee fallback failed: relations not written');
          }
        }
        if (attendeeFollowups.size > 0) {
          const followupText = Array.from(attendeeFollowups).join('；');
          pushCorrection(`参与者待确认：${followupText}`);
          options?.debugRecorder?.noteStep(`参与者待确认：${followupText}`);
          showNotice('info', `参与者待确认：${followupText}`);
        }

        // Pure Q&A / no-op on the default target keeps the original raw lineage
        // on the target; cross-object-only submissions never touch the target.
        if (options?.targetObjectId && initialTarget && !targetTouched) {
          const hasOtherOutputs = createdIds.some((id) => id !== initialTarget.object_id);
          if (!hasOtherOutputs) {
            const currentTarget = targetCurrent ?? initialTarget;
            if (!(currentTarget.raw_entry_ids ?? []).includes(raw.raw_id)) {
              if (options?.undoBatch) {
                await recordUndoObjectBefore(
                  repository,
                  options.undoBatch,
                  currentTarget.object_id
                );
              }
              const nextTarget: ShiguangObject = {
                ...currentTarget,
                raw_entry_ids: Array.from(
                  new Set([...(currentTarget.raw_entry_ids ?? []), raw.raw_id])
                ),
              };
              await Promise.all([
                repository.putObject(nextTarget),
                repository.putRelation({
                  src_id: nextTarget.object_id,
                  dst_id: raw.raw_id,
                  kind: 'derived_from',
                  actor_kind: 'ai',
                  created_at: new Date().toISOString(),
                }),
              ]);
              targetCurrent = nextTarget;
            }
          }
        }

        // ADR-011：回答引用白名单 = 候选 ids ∪ object 作用域当前对象 id ∪
        // 本轮新建/更新对象 id；越界引用丢弃并记入 output_corrections + 调试日志。
        const resolvedAnswer = resolveClientAnswer(
          parsedAnswer,
          collectAnswerAllowedIds({
            candidateIds: options?.candidateIds,
            targetObjectId: options?.targetObjectId,
            outputIds: [...createdIds, ...outputs.map((output) => output.object_id)],
          }),
          // P0-2 ②：object 作用域 + 模型未给引用 → 补一条真实 id 的兜底引用。
          options?.targetObjectId && initialTarget
            ? {
                objectId: options.targetObjectId,
                specUrn: initialTarget.spec_urn,
                title: getObjectTitle(initialTarget),
              }
            : undefined
        );
        for (const citationCorrection of resolvedAnswer.corrections) {
          pushCorrection(citationCorrection);
        }

        await repository.putProcessingRun({
          ...pendingRun,
          provider: data.provider || pendingRun.provider,
          model_name: data.model_name || pendingRun.model_name,
          status: 'succeeded',
          outputs,
          ...(corrections.length > 0 ? { output_corrections: corrections } : {}),
          finished_at: new Date().toISOString(),
          duration_ms: Math.max(0, Date.now() - Date.parse(startTime)),
        });

        // AI 调试日志（ADR-008）：把本次处理链路浓缩进 steps + 写入对象。
        const debugRecorder = options?.debugRecorder;
        if (debugRecorder) {
          for (const output of outputs) debugRecorder.noteStep(output.summary ?? '');
          if (pendingRoute) {
            debugRecorder.noteStep('触发合并确认（等用户选择合并或新建）');
          }
          if (attendeeNames.length > 0) {
            debugRecorder.noteStep(`关联参与人：${attendeeNames.join('、')}`);
          }
          if (resolvedAnswer.debugSummary) {
            debugRecorder.noteStep(resolvedAnswer.debugSummary);
          }
          const updatedIds = outputs
            .filter((output) => output.action === 'updated')
            .map((output) => output.object_id);
          debugRecorder.noteResult({
            createdIds,
            updatedIds,
            summary:
              outputs.length > 0
                ? formatTriageOutputsNotice(outputs)
                : resolvedAnswer.text
                  ? '只读回答（未写入对象）'
                  : '未产生对象变更',
          });
        }

        await refreshState();

        if (pendingRoute) {
          setRoutePrompt({
            route: pendingRoute.route,
            text: raw.content_text ?? '',
            rawIds: [raw.raw_id],
            items: [pendingRoute.item],
            busy: false,
          });
          return {
            affectedIds,
            kind: 'info',
            message: '这条输入可能属于已有对象，请确认是合并还是新建。',
          };
        }
        if (options?.targetObjectId && initialTarget) {
          const currentTarget = targetCurrent ?? initialTarget;
          const lines = [...formatTriageOutputLines(toastSources), ...droppedToastLines()];
          if (resolvedAnswer.text) {
            // 问答（可带字段变更）：展示独立的 AI 回答卡，纯问答不写任何对象字段。
            setScopeAnswer(
              buildAnswerCardState({
                scope: 'object',
                title: `${getSpecLabel(currentTarget.spec_urn)} · ${getObjectTitle(currentTarget)}`,
                resolved: resolvedAnswer,
                objectId: currentTarget.object_id,
                ...(outputs.length > 0
                  ? { changedSummary: formatTriageOutputsNotice(outputs) }
                  : {}),
              })
            );
          } else if (outputs.length === 0) {
            setScopeAnswer(null);
          }
          affectedIds = createdIds.length > 0 ? createdIds : [currentTarget.object_id];
          // AI 调试日志（ADR-009）：对象作用域问答/局部更新也留下可审计记录。
          options?.debugRecorder?.noteStep(
            outputs.length > 0
              ? `对象作用域写入 ${outputs.length} 处变更`
              : resolvedAnswer.text
                ? '对象作用域问答（未修改对象）'
                : '对象作用域无字段变更'
          );
          options?.debugRecorder?.noteResult({
            createdIds,
            updatedIds: outputs.length > 0 ? [currentTarget.object_id] : [],
            summary:
              outputs.length > 0
                ? formatTriageOutputsNotice(outputs)
                : resolvedAnswer.text
                  ? '只读回答'
                  : '无写入',
          });
          return {
            affectedIds,
            kind: 'info',
            message:
              outputs.length > 0
                ? formatTriageOutputsNotice(outputs)
                : resolvedAnswer.text
                  ? 'AI 已针对当前对象作答（只读回答，未修改对象）。'
                  : '原始输入已保存为原件，AI 未给出可合并到该对象的字段变更（可在「历史」中重新解析）。',
            ...(lines.length > 0 ? { lines } : {}),
          };
        }
        if (createdIds.length > 0) {
          // 输入提交后不自动跳转/不选中对象（避免离开当前视图与滚动位置）；
          // 需要查看结果时由 toast 上的每行「查看」按钮触发。
          const lines = [...formatTriageOutputLines(toastSources), ...droppedToastLines()];
          return {
            affectedIds: createdIds,
            kind: 'info',
            message: `${options?.noticePrefix ?? ''}${formatTriageOutputsNotice(outputs)}${
              attendeeNames.length > 0 ? `关联参与人：${attendeeNames.join('、')}。` : ''
            }`,
            ...(lines.length > 0 ? { lines } : {}),
          };
        }
        if (resolvedAnswer.text && items.length === 0 && options?.answerScope) {
          // P0-2 ①：home / type 作用域也把回答升格为独立回答卡（不再只回 text）。
          setScopeAnswer(
            buildAnswerCardState({
              scope: options.answerScope,
              title: options.answerScopeTitle ?? '',
              resolved: resolvedAnswer,
            })
          );
          return {
            affectedIds,
            kind: 'info',
            message: `AI 已作答（${resolvedAnswer.citations.length} 条依据，未修改任何对象）。`,
          };
        }
        if (resolvedAnswer.text && items.length === 0) {
          // 非 object 作用域的顶层 answer（如跨对象操作的规范命令句式）直接提示给用户。
          return {
            affectedIds,
            kind: 'info',
            message: redactSensitiveAnswer(resolvedAnswer.text).text,
          };
        }
        if (rawItemsCount > 0 && items.length === 0) {
          return {
            affectedIds,
            kind: 'info',
            message: 'AI 返回的结果超出当前作用域，未写入任何对象（原文已保存为原件）。',
          };
        }
        return {
          affectedIds,
          kind: 'info',
          message: '原始输入已保存为原件，AI 未拆解出新的结构化对象（可在「历史」中重新解析）。',
        };
      } catch (err) {
        // R18：把 Load failed / Failed to fetch / 超时 等裸错误转成可读中文；
        // 失败时原件已落库（raw_id 在请求前写入），ingestStore 挂 rawId 可重试、不丢数据。
        const readable = describeRequestFailure(err);
        const message = readable;
        // AI 调试日志（ADR-008）：失败也要留一条（排查时最能定位的就是这条）。
        options?.debugRecorder?.noteError(err);
        const finishedAtIso = new Date().toISOString();
        await repository.putProcessingRun({
          ...pendingRun,
          status: 'failed',
          error_message: message,
          started_at: startTime,
          finished_at: finishedAtIso,
          duration_ms: Math.max(0, Date.parse(finishedAtIso) - Date.parse(startTime)),
        });
        await refreshState();
        const hasOriginalHint = /保留原件|原文已保存/.test(readable);
        return {
          affectedIds,
          kind: 'error',
          message: hasOriginalHint
            ? readable
            : `${readable}（原文已保存为原件，可稍后在「历史」中重新解析）`,
        };
      }
    },
    [aiSettings, nextClock, objects, refreshState, syncSettings.device_id]
  );

  const resolveRoutePrompt = async (targetId: string | null) => {
    if (!routePrompt) return;
    setRoutePrompt((prev) => (prev ? { ...prev, busy: true } : prev));
    try {
      const rawId = routePrompt.rawIds[0];
      const item = routePrompt.items[0];
      const now = new Date().toISOString();

      if (targetId) {
        const target = (await repository.getObject(targetId)) ?? null;
        if (target) {
          const merged = buildCaptureUpdateOps({
            target,
            incomingPayload: item.payload,
            incomingTags: item.tags ?? [],
            action: 'append',
            hlc: nextClock(),
            deviceId: syncSettings.device_id,
            createdAt: now,
            opIdPrefix: `op_${rawId}_${Date.now().toString(36).slice(-4)}`,
          });
          let updatedTarget = merged.object;
          const mergedOps: SyncOp[] = [...merged.ops];
          if (
            target.spec_urn === SPEC_URNS.CONTACT &&
            target.field_locks?.['payload.reminder_at']?.locked_by !== 'human'
          ) {
            const derived = deriveContactReminderFor(updatedTarget.payload);
            if (derived && derived !== updatedTarget.payload.reminder_at) {
              const derivedOp: SyncOp = {
                op_id: randomId('op'),
                object_id: target.object_id,
                spec_urn: target.spec_urn,
                hlc: nextClock(),
                device_id: syncSettings.device_id,
                app_id: 'shiguang-web',
                actor_kind: 'system',
                op_type: 'set',
                path: 'payload.reminder_at',
                merge_hint: 'lww',
                value_json: JSON.stringify(derived),
                created_at: now,
              };
              updatedTarget = applySyncOp(updatedTarget, derivedOp).object;
              mergedOps.push(derivedOp);
            }
          }
          await Promise.all([
            repository.putObject({
              ...updatedTarget,
              raw_entry_ids: Array.from(new Set([...(updatedTarget.raw_entry_ids ?? []), rawId])),
            }),
            ...mergedOps.map((op) => repository.appendOp(op)),
            repository.putRelation({
              src_id: target.object_id,
              dst_id: rawId,
              kind: 'derived_from',
              actor_kind: 'human',
              created_at: now,
            }),
          ]);
          await refreshState();
          navigateView(resolveViewForSpec(target.spec_urn));
          setSelectedObjectId(target.object_id);
          showNotice(
            'info',
            `已合并到「${getObjectTitle(target)}」：${merged.ops.length} 处变更写入人工 OpLog。`
          );
        }
      } else {
        const hlc = nextClock();
        const objectId = randomId('obj');
        const newObj: ShiguangObject = {
          object_id: objectId,
          spec_urn: item.spec_urn,
          schema_version: getSpec(item.spec_urn)?.schema_version ?? '1.0.0',
          raw_entry_ids: [rawId],
          tags: item.tags ?? [],
          privacy: { local_only: false, allow_vector: true },
          payload:
            item.spec_urn === SPEC_URNS.CONTACT
              ? withContactReminderDerived(applySpecCreationDefaults(item.spec_urn, item.payload))
              : applySpecCreationDefaults(
                  item.spec_urn,
                  item.spec_urn === SPEC_URNS.NOTE ? buildNotePayload(item.payload) : item.payload
                ),
          field_locks: {},
          version_hlc: hlc,
          created_at: now,
          updated_at: now,
        };
        await Promise.all([
          repository.putObject(newObj),
          repository.putRelation({
            src_id: objectId,
            dst_id: rawId,
            kind: 'derived_from',
            actor_kind: 'ai',
            created_at: now,
          }),
        ]);
        await refreshState();
        navigateView(resolveViewForSpec(item.spec_urn));
        setSelectedObjectId(objectId);
        showNotice('info', '已作为新对象保存。');
      }
      setRoutePrompt(null);
    } catch (err) {
      setRoutePrompt((prev) => (prev ? { ...prev, busy: false } : prev));
      showNotice('error', err instanceof Error ? err.message : '处理失败');
    }
  };

  /** Creates a structured object for ScopeActionHandler use (no forced navigation). */
  const createScopedObject = async (
    specUrn: string,
    rawPayload: Record<string, unknown>,
    tags: string[] = [],
    rawEntryIds: string[] = [],
    undo?: UndoBatch | null
  ): Promise<ShiguangObject> => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const objectId = randomId('obj');
    const basePayload =
      specUrn === SPEC_URNS.NOTE ? buildNotePayload(rawPayload) : rawPayload;
    const payload =
      specUrn === SPEC_URNS.CONTACT
        ? withContactReminderDerived(applySpecCreationDefaults(specUrn, basePayload))
        : basePayload;
    const newObj: ShiguangObject = {
      object_id: objectId,
      spec_urn: specUrn,
      schema_version: getSpec(specUrn)?.schema_version ?? '1.0.0',
      raw_entry_ids: [...rawEntryIds],
      tags,
      privacy: { local_only: false, allow_vector: true },
      payload,
      field_locks: {},
      version_hlc: hlc,
      created_at: now,
      updated_at: now,
    };
    const op: SyncOp = {
      op_id: randomId('op'),
      object_id: objectId,
      spec_urn: specUrn,
      hlc,
      device_id: syncSettings.device_id,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'set',
      path: 'payload',
      merge_hint: 'lww',
      value_json: JSON.stringify(payload),
      created_at: now,
    };
    if (undo) await recordUndoObjectBefore(repository, undo, objectId);
    await Promise.all([repository.putObject(newObj), repository.appendOp(op)]);
    // 手动/确定性命令创建日程默认带上「我」（attendee 关系，可在参与者里移除）。
    if (specUrn === SPEC_URNS.EVENT) {
      const selfRel = buildDefaultSelfAttendeeRelation(objectId, objects, 'human', now);
      if (selfRel) {
        await repository.putRelation(selfRel);
        setRelations(await repository.listRelations());
      }
    }
    await refreshObjectSlices(objectId, [op]);
    return newObj;
  };

  /**
   * A1 最小 Agent（ADR-007 Phase A）：仅复合/多步意图走 `/api/ai/agent`。
   * 拉取失败 / 空计划 → 返回 null，由调用方回退既有 `/api/ai/triage`。
   * 执行器复用 App 持有的单一写路径 + 同一个 30s UndoBatch（整批可拒绝）。
   */
  const runAIAgentForRaw = async (
    raw: RawEntry,
    input: {
      scopeHint: string;
      candidateBlock: string;
      candidateIds: string[];
      rulesHint: string;
      allowedSpecUrns: string[];
      targetObjectId?: string;
      /** ADR-019：图片附件由服务端记进 corrections（agent 不做视觉）。 */
      attachments?: Array<{ blob_id: string; mime_type: string; filename?: string; data_url?: string }>;
    },
    undoBatch: UndoBatch,
    /** AI 调试日志记录器（ADR-008）：回退为单轮 triage 时由调用方继续写。 */
    debugRecorder?: DebugLogRecorder,
    /** agent 计划真正的 processing_runs.run_id 回调（无计划回退 triage 时不触发）。 */
    onRunId?: (runId: string) => void
  ): Promise<{ outcome: TriageRunOutcome } | null> => {
    type AgentPlanJson = {
      steps?: unknown;
      /** ADR-011：string 或 `{ text, citations? }`。 */
      answer?: unknown;
      corrections?: unknown;
      provider?: string;
      model_name?: string;
      error?: string;
    };
    const modelTag =
      aiSettings.mode === 'custom_openai' ? aiSettings.model_name || 'custom' : '服务端默认';
    const idempotencyKey = buildIdempotencyKey(raw.raw_id, aiSettings.prompt_version, 'agent', modelTag);
    const runId = randomId('run');
    const startTime = new Date().toISOString();
    let data: AgentPlanJson | null = null;
    const requestBody = {
        text: raw.content_text ?? '',
        scope: input.scopeHint,
        candidates: input.candidateBlock,
        schema_digest: buildAgentSchemaDigest(input.allowedSpecUrns),
        rules_hint: input.rulesHint,
        settings: aiSettings,
        tz_offset_minutes: -new Date().getTimezoneOffset(),
        time_zone:
          typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
        allowed_spec_urns: input.allowedSpecUrns,
        ...(input.targetObjectId ? { target_object_id: input.targetObjectId } : {}),
        ...(input.attachments && input.attachments.length > 0
          ? { attachments: input.attachments }
          : {}),
      };

    try {
      const requestStartedMs = Date.now();
      debugRecorder?.noteRequest('/api/ai/agent', requestBody, requestStartedMs);
      const resp = await authFetch('/api/ai/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const json = (await resp.json().catch(() => null)) as AgentPlanJson | null;
      if (!resp.ok || !json) return null;
      data = json;
      const parsedAnswer = sanitizeAnswer(json.answer);
      debugRecorder?.noteResponse({
        provider: typeof json.provider === 'string' ? json.provider : undefined,
        model: typeof json.model_name === 'string' ? json.model_name : undefined,
        answer: parsedAnswer?.text,
      });
    } catch {
      return null;
    }

    const payload = data as unknown as {
      steps?: unknown;
      answer?: unknown;
      corrections?: unknown;
      provider?: string;
      model_name?: string;
    };
    const stepsRaw = payload.steps;
    const steps = Array.isArray(stepsRaw) ? stepsRaw : [];
    const parsedAnswer = sanitizeAnswer(payload.answer);
    const answerText = answerTextOf(parsedAnswer);
    const serverCorrections = Array.isArray(payload.corrections)
      ? payload.corrections.filter((item: unknown): item is string => typeof item === 'string')
      : [];
    // 没有任何可执行步骤（含问答也给不出答案）→ 回退单轮 triage（兼容兜底）。
    if (steps.length === 0 && !answerText) return null;

    const pendingRun: ProcessingRun = {
      run_id: runId,
      raw_id: raw.raw_id,
      idempotency_key: `${idempotencyKey}::${Date.now().toString(36).slice(-4)}`,
      provider: payload.provider || aiSettings.provider_label,
      model_name: payload.model_name || modelTag,
      prompt_version: aiSettings.prompt_version,
      status: 'running',
      outputs: [],
      created_at: startTime,
    };
    undoBatch.runIds.push(runId);
    await repository.putProcessingRun(pendingRun);
    onRunId?.(runId);

    if (steps.length === 0) {
      const resolvedAnswer = resolveClientAnswer(
        parsedAnswer,
        collectAnswerAllowedIds({
          candidateIds: input.candidateIds,
          targetObjectId: input.targetObjectId,
        }),
        // P0-2 ②：object 作用域兜底引用（真实 id，不编造 fields）。
        input.targetObjectId
          ? {
              objectId: input.targetObjectId,
              specUrn:
                objectsById[input.targetObjectId]?.spec_urn ??
                selectedObject?.spec_urn ??
                '',
              title: objectsById[input.targetObjectId]
                ? getObjectTitle(objectsById[input.targetObjectId])
                : '',
            }
          : undefined
      );
      const allCorrections = [...serverCorrections, ...resolvedAnswer.corrections];
      await repository.putProcessingRun({
        ...pendingRun,
        status: 'succeeded',
        outputs: [],
        ...(allCorrections.length > 0 ? { output_corrections: allCorrections } : {}),
        finished_at: new Date().toISOString(),
      });
      // 纯问答（无步骤）：日志里只留一个 answer。
      debugRecorder?.noteStep('模型直接作答（无执行步骤）');
      if (resolvedAnswer.debugSummary) debugRecorder?.noteStep(resolvedAnswer.debugSummary);
      debugRecorder?.noteCorrections(serverCorrections);
      debugRecorder?.noteCorrections(resolvedAnswer.corrections);
      debugRecorder?.noteResult({ summary: '只读回答（未写入对象）' });
      if (input.targetObjectId && resolvedAnswer.text) {
        const target = await repository.getObject(input.targetObjectId);
        if (target) {
          setScopeAnswer(
            buildAnswerCardState({
              scope: 'object',
              title: `${getSpecLabel(target.spec_urn)} · ${getObjectTitle(target)}`,
              resolved: resolvedAnswer,
              objectId: target.object_id,
            })
          );
        }
      }
      await refreshState();
      return {
        outcome: {
          affectedIds: [],
          kind: 'info',
          // P0-7：跨对象顶层 answer 也会上屏，同样做一次敏感原文拦截。
          message: redactSensitiveAnswer(resolvedAnswer.text).text,
        },
      };
    }

    // 对象局部更新原语（patch_object / set_reminder）：mergeObjectScopedPayload
    // 尊重 field_locks / PROTECTED_FIELDS → buildCaptureUpdateOps supersede →
    // 写对象 + OpLog + derived_from 血缘，全部记入同一个 UndoBatch。
    const patchAgentTarget = async (
      target: ShiguangObject,
      incoming: Record<string, unknown>,
      tags: string[],
      summaryPrefix: string
    ): Promise<{ object: ShiguangObject; changed: boolean }> => {
      const merged = mergeObjectScopedPayload(target, incoming, tags);
      if (target.spec_urn === SPEC_URNS.NOTE) {
        for (const key of [
          'word_count',
          'reading_minutes',
          'last_edited_at',
          'pinned_at',
          'render_mode',
        ]) {
          delete merged.payload[key];
        }
      }
      const now = new Date().toISOString();
      const nextStatus =
        target.spec_urn === SPEC_URNS.TODO && typeof merged.payload.status === 'string'
          ? normalizeTodoStatus(merged.payload.status)
          : null;
      const lifecyclePatch = nextStatus
        ? buildTodoStatusPatch(target.payload, nextStatus, now)
        : {};
      const regularPayload = { ...merged.payload };
      for (const key of Object.keys(lifecyclePatch)) delete regularPayload[key];
      const result = buildCaptureUpdateOps({
        target,
        incomingPayload: regularPayload,
        incomingTags: merged.tags,
        action: 'supersede',
        allowNullClear: true,
        hlc: nextClock(),
        deviceId: syncSettings.device_id,
        createdAt: now,
        opIdPrefix: `op_${raw.raw_id}_${Date.now().toString(36).slice(-4)}`,
      });
      let updated = result.object;
      const ops: SyncOp[] = [...result.ops];
      if (target.spec_urn === SPEC_URNS.NOTE && typeof updated.payload.content === 'string') {
        const derivedPatch = buildNoteEditPatch(
          target.payload as NotePayload,
          { content: updated.payload.content },
          now
        );
        for (const [key, value] of Object.entries(derivedPatch)) {
          if (JSON.stringify(updated.payload[key]) === JSON.stringify(value)) continue;
          const derivedOp: SyncOp = {
            op_id: randomId('op'),
            object_id: updated.object_id,
            spec_urn: updated.spec_urn,
            hlc: nextClock(),
            device_id: syncSettings.device_id,
            app_id: 'shiguang-web',
            actor_kind: 'system',
            op_type: 'set',
            path: `payload.${key}`,
            merge_hint: 'lww',
            value_json: JSON.stringify(value),
            created_at: now,
          };
          updated = applySyncOp(updated, derivedOp).object;
          ops.push(derivedOp);
        }
      }
      for (const [key, value] of Object.entries(lifecyclePatch)) {
        const path = `payload.${key}`;
        if (updated.field_locks?.[path]?.locked_by === 'human') continue;
        if (JSON.stringify(updated.payload[key]) === JSON.stringify(value)) continue;
        const derivedOp: SyncOp = {
          op_id: randomId('op'),
          object_id: updated.object_id,
          spec_urn: updated.spec_urn,
          hlc: nextClock(),
          device_id: syncSettings.device_id,
          app_id: 'shiguang-web',
          actor_kind: 'system',
          op_type: 'set',
          path,
          merge_hint: 'lww',
          value_json: JSON.stringify(value),
          created_at: now,
        };
        updated = applySyncOp(updated, derivedOp).object;
        ops.push(derivedOp);
      }
      if (ops.length === 0) return { object: target, changed: false };
      await recordUndoObjectBefore(repository, undoBatch, target.object_id);
      const persisted: ShiguangObject = {
        ...updated,
        raw_entry_ids: Array.from(new Set([...(updated.raw_entry_ids ?? []), raw.raw_id])),
      };
      await repository.putObject(persisted);
      for (const op of ops) await repository.appendOp(op);
      await repository.putRelation({
        src_id: target.object_id,
        dst_id: raw.raw_id,
        kind: 'derived_from',
        actor_kind: 'ai',
        created_at: now,
      });
      void summaryPrefix;
      return { object: persisted, changed: true };
    };

    const createAgentObject = async (
      specUrn: string,
      payload: Record<string, unknown>,
      tags: string[]
    ): Promise<ShiguangObject> => {
      const normalized =
        specUrn === SPEC_URNS.NOTE ? payload : applySpecCreationDefaults(specUrn, payload);
      const created = await createScopedObject(specUrn, normalized, tags, [raw.raw_id], undoBatch);
      await repository.putRelation({
        src_id: created.object_id,
        dst_id: raw.raw_id,
        kind: 'derived_from',
        actor_kind: 'ai',
        created_at: new Date().toISOString(),
      });
      return created;
    };

    // 受控联网（ADR-013）：只有「用户原文里有 URL + 明确要求获取/写笔记 + 非
    // task 运行时」的对话路径才授予 network_read，并注入 fetchPage 执行器。
    // 出站请求体只有 { url, expected_text }（本地原始输入，只用于服务端校验），
    // 绝不带本地对象任何字段。
    const hasAttachments = raw.blob_ids.length > 0;
    const fetchDecision = decideAgentFetchPermission(raw.content_text ?? '', {
      hasAttachments,
    });
    const permissionScopes = resolveAgentPermissionScopes({
      text: raw.content_text ?? '',
      base: ['local_write'],
      hasAttachments,
    });
    const allowControlledFetch = fetchDecision.allowed;
    const fetchPageImpl = allowControlledFetch
      ? (url: string) => fetchPageForAgent(url, raw.content_text ?? '')
      : undefined;

    const planCtx: AgentPlanContext = {
      allowedIds: new Set(input.candidateIds),
      allowedSpecUrns: input.allowedSpecUrns,
      permissionScopes,
      ...(allowControlledFetch && fetchPageImpl
        ? { fetchPage: fetchPageImpl, networkSourceText: raw.content_text ?? '' }
        : {}),
      listObjects: () => repository.listObjects(),
      getObject: (objectId) => repository.getObject(objectId),
      createObject: ({ specUrn, payload, tags }) => createAgentObject(specUrn, payload, tags),
      patchObject: ({ target, payload, tags, summaryPrefix }) =>
        patchAgentTarget(target, payload, tags, summaryPrefix ?? '更新已有对象'),
      createTask: async ({ content, title, tags, permissionScope }) => {
        const derivedTitle = title?.trim() || content.trim().slice(0, 12) || 'AI 任务';
        const payload = applySpecCreationDefaults(SPEC_URNS.TASK, {
          title: derivedTitle,
          content,
          status: 'queued',
          permission_scope: permissionScope ?? 'local_read',
          requested_by: 'human',
        });
        return createAgentObject(SPEC_URNS.TASK, payload, tags);
      },
      putRelation: async ({ srcId, dstId, kind }) => {
        await repository.putRelation({
          src_id: srcId,
          dst_id: dstId,
          kind,
          actor_kind: 'ai',
          created_at: new Date().toISOString(),
        });
      },
    };

    // A2（ADR-007 §3.2）：观察回路 Plan→Act→Observe，最多 3 轮 / 跨轮 5 步 / 90s。
    // 第 1 轮复用上面已经拿到的首份计划（不再多打一次请求）；后续轮由
    // requestPlan 携带 observations 再问模型。
    let agentOutcome: AgentLoopOutcome | null = null;
    const requestAgentPlan = async ({ round, observations, signal }: {
      round: number;
      observations: AgentObservation[];
      signal?: AbortSignal;
    }) => {
      if (round === 1 && steps.length > 0) {
        return {
          steps,
          ...(parsedAnswer ? { answer: parsedAnswer } : {}),
          ...(serverCorrections.length > 0 ? { corrections: serverCorrections } : {}),
        };
      }
      const roundBody = {
        ...requestBody,
        round,
        ...(observations.length > 0 ? { observations } : {}),
      };
      const requestStartedMs = Date.now();
      debugRecorder?.noteRequest('/api/ai/agent', roundBody, requestStartedMs);
      const resp = await authFetch('/api/ai/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(roundBody),
        ...(signal ? { signal } : {}),
      });
      const json = (await resp.json().catch(() => null)) as AgentPlanJson | null;
      if (!resp.ok || !json) return null;
      const roundAnswer = sanitizeAnswer(json.answer);
      debugRecorder?.noteResponse({
        provider: typeof json.provider === 'string' ? json.provider : undefined,
        model: typeof json.model_name === 'string' ? json.model_name : undefined,
        answer: roundAnswer?.text,
      });
      return {
        steps: Array.isArray(json.steps) ? json.steps : [],
        ...(roundAnswer ? { answer: roundAnswer } : {}),
        ...(Array.isArray(json.corrections)
          ? { corrections: json.corrections.filter((c): c is string => typeof c === 'string') }
          : {}),
      };
    };

    /**
     * P0-1 ①：任务门禁（真实阻断）必须落在执行**之前**——否则 UndoBatch 里
     * 已经写入了对象，用户看到的「等待授权」是假的。
     *
     * 判定输入 = `planTaskIntent({text, candidateCount})` + 首份计划的
     * `steps` 形状（`executeAgentLoop` 尚未运行，这里没有任何工具执行）。
     * 命中高影响 → 落 task `awaiting_approval` + `pending_plan`（≤64KB，
     * 超则不持久化）并**立即返回**；UndoBatch 只含 task 创建。
     */
    const preTaskPlan = planTaskIntent({
      text: raw.content_text ?? '',
      candidateCount: input.candidateIds.length,
      // 首份计划的形状（`steps` 未过 sanitize，形状判定只读 tool/args）→
      // 事后复核还会用真实执行的 `roundRecords[].steps` 再判一次。
      plannedSteps: sanitizeAgentSteps(steps).steps,
      permissionScope: 'local_write',
    });
    if (preTaskPlan.requiresApproval) {
      const pendingPlan = buildTaskPendingPlan(steps, raw.content_text ?? '');
      const created = await createAgentObject(
        SPEC_URNS.TASK,
        buildTaskRuntimeCreatePayload(preTaskPlan),
        ['AI 任务']
      );
      await patchAgentTarget(
        created,
        buildTaskAwaitingApprovalUpdate(created.payload, {
          reasons: preTaskPlan.approvalReasons,
          pendingPlan,
          log: pendingPlan
            ? undefined
            : `[系统] 等待用户授权（计划体积超过 64KB，未持久化）：${preTaskPlan.approvalReasons.join('；')}`,
        }),
        [],
        '任务等待授权'
      );
      await repository.putProcessingRun({
        ...pendingRun,
        status: 'succeeded',
        outputs: [
          {
            object_id: created.object_id,
            spec_urn: SPEC_URNS.TASK,
            action: 'created',
            summary: `新建任务「${preTaskPlan.title}」（等待授权，未执行任何工具）`,
          },
        ],
        output_corrections: [
          ...serverCorrections,
          `awaiting_approval: ${preTaskPlan.approvalReasons.join('；')}`,
        ],
        finished_at: new Date().toISOString(),
      });
      debugRecorder?.noteStep(
        `任务门禁：高影响（${preTaskPlan.approvalReasons.join('；')}），已阻断并写入 awaiting_approval`
      );
      debugRecorder?.noteResult({
        createdIds: [created.object_id],
        updatedIds: [],
        summary: '等待授权（零工具执行）',
      });
      await refreshState();
      return {
        outcome: {
          affectedIds: [created.object_id],
          kind: 'info',
          message: `已撤销高影响操作，等待授权：${
            pendingPlan ? '批准后按原计划继续执行' : '批准后重新规划并执行'
          }。`,
          lines: [
            {
              action: 'created',
              specLabel: getSpecLabel(SPEC_URNS.TASK),
              text: `等待授权（${preTaskPlan.approvalReasons.join('；')}）`,
              objectId: created.object_id,
            },
          ],
        },
      };
    }

    // 门禁未命中 → 放行执行（P0-1：门禁只在执行前阻断，通过后复用首份计划）。
    agentOutcome = await executeAgentLoop({ requestPlan: requestAgentPlan, ctx: planCtx });
    if (agentOutcome.unavailable && steps.length === 0) return null;

    const plan = agentOutcome;
    // ADR-011：回答引用白名单 = 候选 ids ∪ object 作用域当前对象 id ∪ 本轮新建/更新对象 id。
    const resolvedAnswer = resolveClientAnswer(
      plan.answer,
      collectAnswerAllowedIds({
        candidateIds: input.candidateIds,
        targetObjectId: input.targetObjectId,
        outputIds: [...plan.createdIds, ...plan.outputs.map((output) => output.object_id)],
      }),
      // P0-2 ②：object 作用域兜底引用（真实 id，不编造 fields）。
      input.targetObjectId
        ? {
            objectId: input.targetObjectId,
            specUrn:
              objectsById[input.targetObjectId]?.spec_urn ?? selectedObject?.spec_urn ?? '',
            title: objectsById[input.targetObjectId]
              ? getObjectTitle(objectsById[input.targetObjectId])
              : '',
          }
        : undefined
    );

    /**
     * P0-1 ②：用真实执行步骤复核高影响门禁。事前只能看到首份计划的形状，
     * 模型可能在后续轮里批量改对象 → 事后命中则回滚本次 UndoBatch
     * （对象回到 before）+ 落 `awaiting_approval` task + `pending_plan`。
     */
    const executedSteps = plan.roundRecords.flatMap((record) => record.steps);
    const postPlan = planTaskIntent({
      text: raw.content_text ?? '',
      candidateCount: input.candidateIds.length,
      plannedSteps: executedSteps,
      permissionScope: 'local_write',
    });
    if (postPlan.requiresApproval) {
      const rollback = await rollbackUndoBatch(repository, undoBatch, {
        deviceId: syncSettings.device_id,
        nextHlc: nextClock,
      });
      await finalizeUndoBatch(repository, undoBatch);
      const pendingPlan = buildTaskPendingPlan(executedSteps, raw.content_text ?? '');
      const created = await createAgentObject(
        SPEC_URNS.TASK,
        buildTaskRuntimeCreatePayload(postPlan),
        ['AI 任务']
      );
      await patchAgentTarget(
        created,
        buildTaskAwaitingApprovalUpdate(created.payload, {
          reasons: postPlan.approvalReasons,
          pendingPlan,
        }),
        [],
        '任务等待授权'
      );
      await repository.putProcessingRun({
        ...pendingRun,
        status: 'succeeded',
        outputs: [
          {
            object_id: created.object_id,
            spec_urn: SPEC_URNS.TASK,
            action: 'created',
            summary: `新建任务「${postPlan.title}」（等待授权）`,
          },
        ],
        output_corrections: [
          ...serverCorrections,
          ...plan.corrections,
          ...resolvedAnswer.corrections,
          `awaiting_approval: ${postPlan.approvalReasons.join('；')}`,
        ],
        finished_at: new Date().toISOString(),
      });
      debugRecorder?.noteStep(
        `任务门禁：执行后复核命中高影响（${postPlan.approvalReasons.join(
          '；'
        )}），已撤销 ${rollback.restoredIds.length} 处写入`
      );
      debugRecorder?.noteResult({
        createdIds: [created.object_id],
        updatedIds: [],
        summary: '已撤销并等待授权',
      });
      await refreshState();
      return {
        outcome: {
          affectedIds: [created.object_id],
          kind: 'info',
          message: `已撤销，等待授权：${postPlan.approvalReasons.join('；')}。${
            pendingPlan ? '批准后按原计划继续执行' : '批准后重新规划并执行'
          }`,
          lines: [
            {
              action: 'created',
              specLabel: getSpecLabel(SPEC_URNS.TASK),
              text: `已撤销 ${rollback.restoredIds.length} 处写入，等待授权`,
              objectId: created.object_id,
            },
          ],
        },
      };
    }

    const corrections = [
      ...serverCorrections,
      ...plan.corrections,
      ...resolvedAnswer.corrections,
    ];
    await repository.putProcessingRun({
      ...pendingRun,
      status: 'succeeded',
      outputs: plan.outputs,
      ...(corrections.length > 0 ? { output_corrections: corrections } : {}),
      finished_at: new Date().toISOString(),
    });

    // AI 调试日志（ADR-008）：agent 的步骤/产出/纠正全部摘要化入日志。
    if (debugRecorder) {
      for (const output of plan.outputs) debugRecorder.noteStep(output.summary ?? '');
      for (const note of plan.relationNotes) debugRecorder.noteStep(`关系：${note}`);
      debugRecorder.noteCorrections(serverCorrections);
      debugRecorder.noteCorrections(plan.corrections);
      debugRecorder.noteCorrections(resolvedAnswer.corrections);
      debugRecorder.noteStep(
        `观察回路：${plan.roundsRequested} 轮 / 止于 ${plan.stopReason} / 步骤成功 ${plan.executedSteps} 跳过 ${plan.skippedSteps}`
      );
      if (resolvedAnswer.debugSummary) {
        debugRecorder.noteStep(resolvedAnswer.debugSummary);
      }
      if (plan.affectedIds.length === 0 && plan.outputs.length === 0 && !resolvedAnswer.text) {
        debugRecorder.noteStep('计划未产生可执行变更');
      }
      const createdIds = plan.outputs
        .filter((output) => output.action === 'created')
        .map((output) => output.object_id);
      const updatedIds = plan.outputs
        .filter((output) => output.action === 'updated')
        .map((output) => output.object_id);
      debugRecorder.noteResult({
        createdIds,
        updatedIds,
        summary: formatAgentOutcomeNotice(plan),
      });
    }

    // 任务对象化（无门禁命中）：建 task → running → 写回每轮观测与终态。
    if (preTaskPlan.isLongTask) {
      const created = await createAgentObject(
        SPEC_URNS.TASK,
        buildTaskRuntimeCreatePayload(preTaskPlan),
        ['AI 任务']
      );
      let taskPatch: Record<string, unknown> = buildTaskStartUpdate(created.payload);
      for (const record of plan.roundRecords) {
        const roundPatch = buildTaskRoundUpdate(
          { ...created.payload, ...taskPatch },
          {
            round: record.round,
            stepResults: record.outcome.stepResults,
            outputs: record.outcome.outputs,
          }
        );
        taskPatch = { ...taskPatch, ...roundPatch };
      }
      const ok = plan.outputs.length > 0 || Boolean(resolvedAnswer.text);
      taskPatch = {
        ...taskPatch,
        ...buildTaskCompletionUpdate(
          { ...created.payload, ...taskPatch },
          {
            ok,
            ...(ok ? { summary: formatAgentOutcomeNotice(plan) } : {}),
            ...(ok ? {} : { errorMessage: plan.corrections[0] ?? '计划未产生可执行变更' }),
          }
        ),
      };
      await patchAgentTarget(created, taskPatch, [], '任务执行完成');
      // P1-11 ③：不再在这里刷新——函数末尾已有一次全量 refreshState，
      // 一次提交收敛为 1 次全量刷新（此前长任务路径会刷新两次）。
      debugRecorder?.noteStep(
        `任务对象化：创建 task「${preTaskPlan.title}」→ ${plan.stopReason}`
      );
    }

    if (input.targetObjectId) {
      if (resolvedAnswer.text) {
        const target = await repository.getObject(input.targetObjectId);
        if (target) {
          setScopeAnswer(
            buildAnswerCardState({
              scope: 'object',
              title: `${getSpecLabel(target.spec_urn)} · ${getObjectTitle(target)}`,
              resolved: resolvedAnswer,
              objectId: target.object_id,
              ...(plan.outputs.length > 0
                ? { changedSummary: formatTriageOutputsNotice(plan.outputs) }
                : {}),
            })
          );
        }
      } else if (plan.outputs.length === 0) {
        setScopeAnswer(null);
      }
    }

    await refreshState();

    //「查看对象」优先落到最后一步产出的对象（多步计划的结果通常在那里）。
    const lastOutputId = plan.outputs.length > 0
      ? plan.outputs[plan.outputs.length - 1].object_id
      : plan.affectedIds[plan.affectedIds.length - 1];
    const affectedIds = lastOutputId
      ? [lastOutputId, ...plan.affectedIds.filter((id) => id !== lastOutputId)]
      : plan.affectedIds;
    const message = formatAgentOutcomeNotice(plan);
    const agentToastSources = await Promise.all(
      plan.outputs.map(async (entry) => ({
        action: entry.action,
        spec_urn: entry.spec_urn,
        object_id: entry.object_id,
        object: await repository.getObject(entry.object_id),
      }))
    );
    const lines = formatTriageOutputLines(agentToastSources);
    return {
      outcome: {
        affectedIds,
        kind: plan.outputs.length === 0 && !resolvedAnswer.text ? 'error' : 'info',
        message:
          corrections.length > 0 && plan.outputs.length === 0 && !resolvedAnswer.text
            ? `${message}（${corrections[0]}）`
            : message,
        ...(lines.length > 0 ? { lines } : {}),
      },
    };
  };

  const buildScopeContext = (
    scope: ScopeComposerScope,
    text: string,
    extras: ScopeComposerExtras,
    undo?: UndoBatch | null
  ): ScopeActionContext => {
    const specUrn = scope.specUrn ?? (scope.kind === 'object' ? selectedObject?.spec_urn : undefined);
    // 输入目标以 scope.objectId 为准（客户端可在选择器里切到其他对象），
    // 未带 id 时才回退到当前详情对象。
    const target = resolveScopeTarget(scope, objectsById, selectedObject);
    const scopedObjects =
      scope.kind === 'object'
        ? target
          ? [target]
          : []
        : scope.kind === 'type'
          ? objects.filter((o) => o.spec_urn === specUrn)
          : extras.selectedSpecUrns?.length
            ? objects.filter((o) => extras.selectedSpecUrns?.includes(o.spec_urn))
            : objects;

    return {
      scope,
      text,
      extras,
      objects: scopedObjects,
      target,
      allObjects: objects,
      mergeObjects: (source, target) => mergeObjects(source, target, undo),
      softDeleteObject: (obj, reason) => softDeleteObject(obj, reason, undefined, 'human', undo),
      aiSettings,
      patchObject: (obj, path, value) => applyHumanFieldPatch(obj, path, value, 'set', undo),
      patchObjectFields: (obj, fields) => applyHumanFieldPatchBatch(obj, fields, undo),
      createObject: (specUrn, payload, tags, rawEntryIds) =>
        createScopedObject(specUrn, payload, tags, rawEntryIds, undo),
      triage: async (hintText) => {
        // R18：作用域命令 / 追问链路同样走网络韧性层（超时 + 重试 + 离线快速失败）。
        const resp = await resilientFetch('/api/ai/triage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: hintText, modality: 'text', settings: aiSettings }),
        }, {
          timeoutMs: TRIAGE_REQUEST_TIMEOUT_MS,
          retries: 1,
          retryDelayMs: 800,
        });
        const data = (await resp.json()) as {
          error?: string;
          items?: Array<{ spec_urn: string; tags?: string[]; payload: Record<string, unknown> }>;
        };
        if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
        return data.items ?? [];
      },
      saveRaw: async (content, modality = 'text') => {
        const raw: RawEntry = {
          raw_id: randomId('raw'),
          modality,
          content_text: content || null,
          blob_ids: [],
          source_device: syncSettings.device_id,
          source_app: 'shiguang-web',
          captured_at: new Date().toISOString(),
          hlc: nextClock(),
        };
        await repository.putRawEntry(raw);
        return raw;
      },
      notify: (message: string, kind = 'info') => showNotice(kind, message),
    };
  };

  /**
   * 真正的提交执行体（写入 + 确定性命令 + AI 整理 + 结果条）。
   * 由下方 `handleScopeSubmit` 入队后以 fire-and-forget 方式启动，不绑定
   * 发起它的 composer 生命周期（切页 / capture 卸载不中断），进度写回应用级
   * `ingestStore` 供指示条与刷新恢复使用。
   */
  const executeScopeSubmit = async (
    taskId: string,
    text: string,
    scope: ScopeComposerScope,
    extras: ScopeComposerExtras = {}
  ) => {
    const markDone = () => {
      ingestRetryPayloadRef.current.delete(taskId);
      ingestStore.complete(taskId);
    };
    const markFailed = (message: string) => {
      ingestStore.fail(taskId, message);
    };
    ingestStore.begin(taskId);
    // 新的作用域输入开始时先收起上一次的 AI 回答卡，避免跨对象串台。
    setScopeAnswer(null);
    // Undo batch: every write of this submission records its BEFORE snapshot
    // so the 30s toast「拒绝」can roll back precisely.
    const undoBatch = createUndoBatch({
      id: randomId('undo'),
      text,
      blobs: extras.blobs ?? [],
    });
    await recordUndoRelationSnapshot(repository, undoBatch);

    /**
     * AI 调试日志（ADR-008）：先建记录器（开关关时是空实现），
     * 真正落库在 finally 里 —— 无论成功/失败/被命令处理器接管都留一条。
     */
    const debugRecorder = createDebugLogRecorder({
      enabled: debugLogsEnabled,
      logId: randomId('aidbg'),
      mode: 'triage',
      scope: describeDebugScope({
        kind: scope.kind,
        specUrn: scope.specUrn,
        objectId: scope.objectId,
        target: objectsById[scope.objectId ?? ''] ?? selectedObject,
        selectedSpecUrns: extras.selectedSpecUrns,
      }),
      inputText: text,
      attachments: extras.blobs?.length ?? 0,
      // 偏好块在后续拼提示时才算准（≤300 字上限 + confidence 排序），先留空。
    });

    /** 把记录器结果落库并返回日志 id（开关关闭时返回 undefined）。 */
    const flushDebugLog = async (): Promise<string | undefined> => {
      if (!debugRecorder.enabled) return undefined;
      try {
        const log = debugRecorder.finish();
        if (!log) return undefined;
        await repository.putAiDebugLog(log);
        await reloadDebugLogs();
        return log.log_id;
      } catch {
        // 日志是旁路数据：写失败不能影响提交结果。
        return undefined;
      }
    };

    const notifyBatchOutcome = async (
      kind: 'info' | 'error',
      message: string,
      preferredObjectId?: string | null,
      lines?: ToastLine[]
    ) => {
      if (!message) return;
      // Scope-command messages（合并/删除/转类型）没有结构化 outputs：从文案里
      // 提取「新增/更新/删除「标题」」句子归入对应动作组；其余保持纯文本。
      const effectiveLines =
        lines && lines.length > 0
          ? lines
          : (() => {
              const parsed = parseTriageMessageLines(message);
              if (parsed.lines.length === 0) return undefined;
              const resolved = parsed.lines.map((line) => {
                if (line.objectId) return line;
                const hit = Array.from(undoBatch.objects.entries()).find(([, entry]) => {
                  const obj = entry?.after ?? entry?.before;
                  return obj ? getObjectTitle(obj) === line.text : false;
                });
                return hit ? { ...line, objectId: hit[0] } : line;
              });
              return resolved;
            })();
      const hasLines = Boolean(effectiveLines && effectiveLines.length > 0);
      // 先落日志再弹 toast：toast 上的「反馈」按钮需要 log_id。
      const debugLogId = await flushDebugLog();
      if (undoBatch.objects.size === 0) {
        if (hasLines) {
          pushToast({
            kind,
            text: message,
            durationMs: 6000,
            lines: effectiveLines,
            ...(debugLogId ? { debugLogId } : {}),
          });
        } else if (debugLogId) {
          pushToast({
            kind,
            text: message,
            durationMs: 5000,
            ...(debugLogId ? { debugLogId } : {}),
          });
        } else {
          showNotice(kind, message);
        }
        return;
      }
      await finalizeUndoBatch(repository, undoBatch);
      const isViewable = (id: string | null | undefined): id is string => {
        if (!id) return false;
        const entry = undoBatch.objects.get(id);
        return Boolean(entry?.after && !entry.after.deleted_at);
      };
      let viewId: string | null = isViewable(preferredObjectId) ? preferredObjectId : null;
      if (!viewId) {
        for (const [id, entry] of undoBatch.objects) {
          if (entry.before === null && isViewable(id)) {
            viewId = id;
            break;
          }
        }
      }
      if (!viewId) {
        for (const id of undoBatch.objects.keys()) {
          if (isViewable(id)) {
            viewId = id;
            break;
          }
        }
      }
      if (debugLogId) toastDebugRef.current.set(undoBatch.id, { logId: debugLogId });
      undoBatchesRef.current.set(undoBatch.id, undoBatch);
      pushToast({
        id: undoBatch.id,
        kind,
        text: message,
        durationMs: UNDO_WINDOW_MS,
        rejectable: true,
        ...(hasLines ? { lines: effectiveLines } : viewId ? { objectId: viewId } : {}),
        ...(debugLogId ? { debugLogId } : {}),
      });
    };

    try {
      // Search scope: 检索意图优先，无命中时 AI 兜底建对象；检索动作权威留痕。
      if (scope.kind === 'search') {
        const clean = text.trim();
        if (!clean) {
          ingestStore.dismiss(taskId);
          return;
        }
        const hits = await handleSearchQuery(clean);
        await repository.putActivityLog({
          log_id: randomId('log'),
          kind: 'search',
          created_at: new Date().toISOString(),
          actor_kind: 'human',
          text: clean,
          scope: 'search',
          hit_count: hits.length,
          triggered_ai: hits.length === 0,
        });
        setActivityLogs(await repository.listActivityLogs());
        if (hits.length > 0) {
          setSearchQuery(clean);
          recordSearchTerm(clean);
          showNotice('info', `检索到 ${hits.length} 条匹配「${clean}」的内容。`);
          markDone();
          return;
        }
        // No lexical hit: clear both inputs and let AI triage create from this intent.
        setSearchQuery('');
      }
      const ctx = buildScopeContext(scope, text, extras, undoBatch);
      const handled = await runScopeActionHandlers(ctx);
      if (handled) {
        debugRecorder.setMode('scope-command');
        debugRecorder.noteStep(
          handled.message ? `命令处理器：${handled.message}` : '命令处理器已接管（无消息）'
        );
        debugRecorder.noteResult({
          createdIds: handled.createdIds ?? [],
          updatedIds: handled.updatedIds ?? [],
          summary: handled.message,
        });
        if (handled.message) {
          await notifyBatchOutcome(
            'info',
            handled.message,
            handled.createdIds?.[0] ?? handled.updatedIds?.[0] ?? null
          );
        } else {
          await flushDebugLog();
        }
        markDone();
        return;
      }

      // Object-detail deterministic fallback: local command before AI.
      if (scope.kind === 'object' && ctx.target) {
        const target = ctx.target;
        const command = parseLocalObjectCommand(text, target);
        if (command) {
          const merged =
            command.merge === 'append'
              ? mergeObjectScopedPayload(target, command.patch).payload
              : { ...target.payload, ...command.patch };
          if (
            target.spec_urn === SPEC_URNS.TODO &&
            command.merge === 'supersede' &&
            typeof merged.status === 'string'
          ) {
            await handleSetTodoStatus(target, normalizeTodoStatus(merged.status), undoBatch);
          }
          const changedFields: string[] = [];
          for (const [key, value] of Object.entries(merged)) {
            if (key === 'status' && command.merge === 'supersede') continue;
            if (JSON.stringify(value) === JSON.stringify(target.payload[key])) continue;
            await applyHumanFieldPatch(target, `payload.${key}`, value, 'set', undoBatch);
            changedFields.push(key);
          }
          await writeReferenceRelations(text, [target.object_id]);
          debugRecorder.setMode('local-command');
          debugRecorder.noteStep(
            changedFields.length > 0
              ? `本地命令写入字段：${changedFields.join('、')}`
              : '本地命令无字段变更'
          );
          debugRecorder.noteResult({
            updatedIds: changedFields.length > 0 ? [target.object_id] : [],
            summary: changedFields.length > 0 ? `已更新字段 ${changedFields.join('、')}` : '无变更',
          });
          await notifyBatchOutcome(
            'info',
            changedFields.length > 0
              ? `已更新「${getObjectTitle(target)}」：${changedFields.join('、')}`
              : `「${getObjectTitle(target)}」无字段变更。`,
            target.object_id
          );
          markDone();
          return;
        }
      }

      await Promise.all((extras.blobs ?? []).map((blob) => repository.putBlob(blob)));

      const hlc = nextClock();
      const raw: RawEntry = {
        raw_id: randomId('raw'),
        modality: extras.modality ?? 'text',
        content_text: text || null,
        blob_ids: (extras.blobs ?? []).map((b) => b.blob_id),
        source_device: syncSettings.device_id,
        source_app: 'shiguang-web',
        captured_at: new Date().toISOString(),
        hlc,
      };
      await repository.putRawEntry(raw);
      undoBatch.rawIds.push(raw.raw_id);
      ingestStore.update(taskId, {
        rawId: raw.raw_id,
        stage: extras.runTriage === false ? 'saving' : 'triage',
      });

      if (extras.runTriage === false) {
        // 仅写入了一个 raw：只刷新 rawEntries 切片，不动其它八个切片。
        setRawEntries(await repository.listRawEntries());
        debugRecorder.setMode('local-command');
        debugRecorder.noteStep('仅保存原件（未调用 AI）');
        await flushDebugLog();
        showNotice('info', '已保存原件。');
        markDone();
        return;
      }

      // 意图规则库：命中规则拼在 scopeHint 之后（RawEntry 原话不变）。
      const intentRulesBlock = buildIntentRulesHint(
        text,
        intentRules,
        scope.kind === 'home' ? 'home' : scope.kind
      );
      // ADR-006 §6 P0：候选对象注入（home / type / object 作用域），拼在 scope 提示之后。
      // object 作用域除【当前对象完整信息】外也注入候选（允许跨对象引用已有 object_id）。
      const candidateBlock =
        scope.kind === 'search'
          ? { block: '', ids: [] as string[] }
          : buildCandidateBlock(text, objects, scope);
      const scopeHintBase = buildScopeHint(
        scope,
        extras.selectedSpecUrns,
        ctx.target,
        candidateBlock.block
      );
      const rulesHint = intentRulesBlock
        ? `${scopeHintBase}\n${intentRulesBlock}`
        : scopeHintBase;
      // 偏好学习（ADR-014）：只注入 enabled 条目（≤300 字），并记录实际注入的 id，
      // 便于调试日志追溯「哪条偏好影响了这次回答」。
      const preferenceContext = buildPreferenceContext(assistantPreferences);
      debugRecorder.notePreferenceIds(preferenceContext.ids);
      const scopeHint = withPreferenceBlock(rulesHint, preferenceContext.block);

      // object 作用域 = 默认目标 + 允许跨对象：allowedSpecUrns 放开为全部已注册 spec，
      // 默认目标仍由 targetObjectId 指定（同 spec 且无独立 object_id 的 items 合并到它）。
      const allowedSpecUrns = resolveAllowedSpecUrns(scope, extras.selectedSpecUrns);
      const targetObjectId =
        scope.kind === 'object' ? ctx.target?.object_id ?? scope.objectId : undefined;
      const candidateIds =
        scope.kind === 'object' && targetObjectId
          ? Array.from(new Set([...candidateBlock.ids, targetObjectId]))
          : candidateBlock.ids;

      // A1 最小 Agent（ADR-007 Phase A）：仅复合/多步意图走 /api/ai/agent；
      // object 作用域同样可走（跨对象多步）；失败或空计划 → 回退既有 triage。
      let outcome: TriageRunOutcome | null = null;
      if (scope.kind === 'home' || scope.kind === 'type' || scope.kind === 'object') {
        const candidateIdsSet = new Set(candidateIds);
        const intentCandidates = objects
          .filter((o) => candidateIdsSet.has(o.object_id))
          .map((o) => ({
            object_id: o.object_id,
            title: getObjectTitle(o),
            spec_urn: o.spec_urn,
          }));
        if (detectAgentIntent(text, intentCandidates)) {
          debugRecorder.setMode('agent');
          const agentResult = await runAIAgentForRaw(
            raw,
            {
              scopeHint: withPreferenceBlock(
                buildScopeHint(scope, extras.selectedSpecUrns, ctx.target),
                preferenceContext.block
              ),
              candidateBlock: candidateBlock.block,
              candidateIds,
              rulesHint: withPreferenceBlock(intentRulesBlock, preferenceContext.block),
              allowedSpecUrns,
              ...(targetObjectId ? { targetObjectId } : {}),
              // ADR-019：附件随 agent 请求上报，图片在服务端记入 corrections。
              attachments: (extras.blobs ?? []).map((b) => ({
                blob_id: b.blob_id,
                mime_type: b.mime_type,
                filename: b.filename,
                ...(b.data_url ? { data_url: b.data_url } : {}),
              })),
            },
            undoBatch,
            debugRecorder,
            (runId) => ingestStore.update(taskId, { runId })
          );
          // agent 没跑起来（端点不可用 / 空计划）→ 回退单轮 triage，日志模式改回来。
          if (agentResult) outcome = agentResult.outcome;
          else debugRecorder.setMode('triage');
        } else {
          debugRecorder.setMode('triage');
        }
      }

      if (!outcome) {
        outcome = await runAITriageForRaw(raw, extras.blobs ?? [], extras.localOnly ?? false, {
          scopeHint,
          allowedSpecUrns,
          targetObjectId,
          candidateIds,
          noticePrefix:
            scope.kind === 'search' ? '没有找到已有内容，已为你创建：' : undefined,
          undoBatch,
          debugRecorder,
          onRunId: (runId) => ingestStore.update(taskId, { runId }),
          // P0-2 ①：home / type / search 也渲染同一张回答卡（object 由 targetObjectId 分支处理）。
          ...(scope.kind === 'object'
            ? {}
            : {
                answerScope: scope.kind as AnswerCardScope,
                answerScopeTitle: describeAnswerCardTitle(scope, extras),
              }),
        });
      }
      // ADR-010：URL 输入新建剪藏后自动补抓正文（仅链接 → 已存档）。
      if (outcome.kind !== 'error' && outcome.affectedIds.length > 0) {
        const captureNote = await enrichCreatedClipsWithCapture(outcome.affectedIds, undoBatch, {
          // 纯 URL 输入（modality='url'）：AI 标题只能从链接猜，页面标题更可信。
          preferCapturedTitle: extras.modality === 'url',
        });
        if (captureNote) {
          outcome = {
            ...outcome,
            message: `${outcome.message}${captureNote}`,
          };
        }
      }
      await writeReferenceRelations(text, outcome.affectedIds);
      // P1-11 ②：「已完成 AI 处理：…」与「已保存原件。」统一为一条分组
      // 结果条 —— 成功路径在组尾补一句原件存档事实，不再暗示需要第二条通知。
      const unifiedMessage =
        outcome.kind === 'error'
          ? outcome.message
          : `${outcome.message}${
              /原件已保存/.test(outcome.message) ? '' : '（原件已保存，可回溯）'
            }`;
      await notifyBatchOutcome(
        outcome.kind,
        unifiedMessage,
        outcome.affectedIds[0] ?? null,
        outcome.lines
      );
      if (outcome.kind === 'error') {
        markFailed(outcome.message);
      } else {
        markDone();
      }
    } catch (err) {
      const message = describeRequestFailure(err, { fallback: '作用域输入处理失败，请稍后重试。' });
      debugRecorder.noteError(err);
      try {
        await notifyBatchOutcome('error', message);
      } catch {
        await flushDebugLog();
        showNotice('error', message);
      }
      markFailed(message);
    }
  };

  /**
   * Unified handler for the bottom ScopeComposer on home, type and object pages.
   *
   * 只负责入队（应用级 ingestStore）并立即返回：输入框立刻清空，允许连续提交
   * 多条并发任务；真正的写入 + AI 整理在 `executeScopeSubmit` 里推进，
   * 不绑定发起它的 composer 生命周期（切页 / capture 卸载不中断）。
   */
  const handleScopeSubmit = async (
    text: string,
    scope: ScopeComposerScope,
    extras: ScopeComposerExtras = {}
  ) => {
    const task = ingestStore.start({
      preview: makeIngestPreview(text, extras.modality ?? 'text'),
      modality: extras.modality ?? 'text',
      scopeKind: scope.kind,
    });
    ingestRetryPayloadRef.current.set(task.id, { text, scope, extras });
    if (ingestRetryPayloadRef.current.size > 40) {
      const oldest = ingestRetryPayloadRef.current.keys().next().value;
      if (oldest) ingestRetryPayloadRef.current.delete(oldest);
    }
    void executeScopeSubmit(task.id, text, scope, extras);
  };

  /* ---------------------------------------------------------------------- *
   * 完成反馈（收尾实现 A）
   * - 待办勾选完成：底部居中「已完成 · 撤销」（4s 悬浮暂停）+ 偶发文案 +
   *   里程碑庆祝（每天最多一次）+ 今日进度（HomeDigestPanel 消费对象刷新）；
   * - 其它对象归档 / 剪藏成功（stowed）：「已收好 · 撤销」；
   * - 任务 / 日程 / 账单状态流转（transition）：仅事件总线脉冲（300ms 回落）。
   * 批量操作不逐行发事件（applyHumanFieldPatchBatch 不发），只由调用方给一次 toast。
   * ---------------------------------------------------------------------- */

  /** 对象状态流转后的统一反馈：脉冲事件 + （归档类）「已收好」短条。 */
  const afterStatusFeedback = useCallback(
    async (
      obj: ShiguangObject,
      fromStatus: string | null,
      toStatus: string | null,
      kind: StatusFeedbackKind,
      ownBatch: UndoBatch | null
    ) => {
      if (!kind) return;
      if (ownBatch) {
        await finalizeUndoBatch(repository, ownBatch);
        completionUndoRef.current.set(ownBatch.id, ownBatch);
      }
      emitCompletionEvent({
        kind: kind === 'stowed' ? 'object-stowed' : 'object-transition',
        objectId: obj.object_id,
        specUrn: obj.spec_urn,
        fromStatus,
        toStatus,
      });
      if (kind === 'stowed') {
        playCompletionChime('stowed');
        setCompletionFeedback({
          id: randomId('cf'),
          kind: 'stowed',
          text: '已收好',
          undoId: ownBatch?.id ?? null,
        });
      }
    },
    [repository]
  );

  /** 待办完成后的瞬间反馈：事件脉冲 + 今日进度 / 偶发文案 / 里程碑 +「已完成 · 撤销」。 */
  const announceTodoCompletion = useCallback(
    async (obj: ShiguangObject, undoId: string | null) => {
      const now = new Date();
      let objectsAfter: ShiguangObject[];
      try {
        objectsAfter = await repository.listObjects();
      } catch {
        objectsAfter = [];
      }
      const moment = noteTodoCompletion({
        objectsAfter,
        now,
        tzOffsetMinutes: -now.getTimezoneOffset(),
      });
      emitCompletionEvent({
        kind: 'todo-completed',
        objectId: obj.object_id,
        specUrn: obj.spec_urn,
        fromStatus: 'open',
        toStatus: 'done',
      });
      playCompletionChime(moment.milestone ? 'milestone' : 'completion');
      setCompletionFeedback({
        id: randomId('cf'),
        kind: 'completion',
        text: '已完成',
        encouragement: moment.encouragement,
        milestone: moment.milestone,
        undoId,
      });
    },
    [repository]
  );

  /** 「已完成 / 已收好」短条上的「撤销」：按 UndoBatch 精确回滚（乐观并发守卫沿用）。 */
  const handleCompletionUndo = useCallback(
    async (undoId: string) => {
      const batch = completionUndoRef.current.get(undoId);
      if (!batch) return;
      completionUndoRef.current.delete(undoId);
      try {
        const result = await rollbackUndoBatch(repository, batch, {
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
        });
        await refreshState();
        if (result.skippedIds.length > 0) {
          showNotice('error', `有 ${result.skippedIds.length} 个对象已被后续修改，未回滚。`);
        }
      } catch (err) {
        showNotice('error', `撤销失败：${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [repository, refreshState, showNotice, syncSettings.device_id, nextClock]
  );

  const applyHumanFieldPatch = async (
    obj: ShiguangObject,
    path: string,
    value: unknown,
    opType: SyncOp['op_type'] = 'set',
    undo?: UndoBatch | null
  ) => {
    // Always patch the freshest persisted copy so concurrent field edits from the
    // workspace queue never resurrect a stale payload snapshot.
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    // 状态流转反馈（待办完成由 handleSetTodoStatus 统一发；这里只管其它对象）。
    const previousStatus =
      typeof latest.payload?.status === 'string' ? latest.payload.status : null;
    const statusKind: StatusFeedbackKind =
      path === 'payload.status'
        ? classifyStatusTransition(
            latest.spec_urn,
            previousStatus,
            typeof value === 'string' ? value : null
          )
        : null;
    const stowOwnBatch =
      statusKind === 'stowed' && latest.spec_urn !== SPEC_URNS.TODO && !undo
        ? createUndoBatch({ id: randomId('undo'), text: '', blobs: [], nowMs: Date.now() })
        : null;
    const effectiveUndo = undo ?? stowOwnBatch ?? null;
    if (effectiveUndo) await recordUndoObjectBefore(repository, effectiveUndo, obj.object_id);
    const hlc = nextClock();
    const now = new Date().toISOString();
    const op: SyncOp = {
      op_id: randomId('op'),
      object_id: latest.object_id,
      spec_urn: latest.spec_urn,
      hlc,
      device_id: syncSettings.device_id,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: opType,
      path,
      merge_hint: 'lww',
      value_json: JSON.stringify(value),
      created_at: now,
    };
    const { object: updated } = applySyncOp(latest, op);
    await Promise.all([repository.putObject(updated), repository.appendOp(op)]);
    const appliedOps: SyncOp[] = [op];

    // Note derived fields (word_count / reading_minutes / last_edited_at) are
    // maintained by system ops so they never clutter the human field-lock list.
    if (latest.spec_urn === SPEC_URNS.NOTE && path.startsWith('payload.')) {
      const fieldKey = path.slice('payload.'.length);
      const patch = buildNoteEditPatch(
        latest.payload as NotePayload,
        { [fieldKey]: value } as Partial<NotePayload>,
        now
      );
      for (const derivedKey of ['word_count', 'reading_minutes', 'last_edited_at'] as const) {
        const derivedValue = patch[derivedKey];
        if (derivedValue === undefined) continue;
        const current = (await repository.getObject(latest.object_id)) ?? updated;
        if (JSON.stringify(derivedValue) === JSON.stringify(current.payload[derivedKey])) continue;
        const derivedOp: SyncOp = {
          op_id: randomId('op'),
          object_id: latest.object_id,
          spec_urn: latest.spec_urn,
          hlc: nextClock(),
          device_id: syncSettings.device_id,
          app_id: 'shiguang-web',
          actor_kind: 'system',
          op_type: 'set',
          path: `payload.${derivedKey}`,
          merge_hint: 'lww',
          value_json: JSON.stringify(derivedValue),
          created_at: now,
        };
        const applied = applySyncOp(current, derivedOp);
        await repository.putObject(applied.object);
        await repository.appendOp(derivedOp);
        appliedOps.push(derivedOp);
      }
    }

    // Contact birthday / anniversaries: derive reminder_at (local 09:00) via a
    // system op so the human field-lock list stays clean.
    if (
      latest.spec_urn === SPEC_URNS.CONTACT &&
      (path === 'payload.birthday' || path === 'payload.anniversaries')
    ) {
      const current = (await repository.getObject(latest.object_id)) ?? updated;
      if (current.field_locks?.['payload.reminder_at']?.locked_by !== 'human') {
        const derived = deriveContactReminderFor(current.payload);
        if (JSON.stringify(derived) !== JSON.stringify(current.payload.reminder_at ?? null)) {
          const reminderOp: SyncOp = {
            op_id: randomId('op'),
            object_id: latest.object_id,
            spec_urn: latest.spec_urn,
            hlc: nextClock(),
            device_id: syncSettings.device_id,
            app_id: 'shiguang-web',
            actor_kind: 'system',
            op_type: 'set',
            path: 'payload.reminder_at',
            merge_hint: 'lww',
            value_json: JSON.stringify(derived),
            created_at: now,
          };
          const applied = applySyncOp(current, reminderOp);
          await repository.putObject(applied.object);
          await repository.appendOp(reminderOp);
          appliedOps.push(reminderOp);
        }
      }
    }

    // ADR-023 循环规则：人改 `recurrence_rule`（或冲突解决后）→ 用 system op 派生
    // `reminder_at`（下一次触发）与人类可读文案 `recurrence`，不给这两个字段加
    // human field lock（否则 daily sweep 就不再滚动派生提醒了）。
    if (
      (latest.spec_urn === SPEC_URNS.TODO || latest.spec_urn === SPEC_URNS.EVENT) &&
      path === 'payload.recurrence_rule'
    ) {
      const current = (await repository.getObject(latest.object_id)) ?? updated;
      const rule = normalizeRecurrenceRule(current.payload?.recurrence_rule);
      if (!rule && current.payload?.recurrence != null) {
        // 停用循环：把人类可读文案也清掉，避免列表里还挂着一条不生效的「重复」。
        const clearOp: SyncOp = {
          op_id: randomId('op'),
          object_id: latest.object_id,
          spec_urn: latest.spec_urn,
          hlc: nextClock(),
          device_id: syncSettings.device_id,
          app_id: 'shiguang-web',
          actor_kind: 'system',
          op_type: 'set',
          path: 'payload.recurrence',
          merge_hint: 'lww',
          value_json: JSON.stringify(null),
          created_at: now,
        };
        const cleared = applySyncOp(current, clearOp);
        await repository.putObject(cleared.object);
        await repository.appendOp(clearOp);
        appliedOps.push(clearOp);
      }
      if (rule) {
        const text = describeRecurrenceRule(rule);
        const derived = deriveRecurrenceReminderAt(
          current.payload as Record<string, unknown>,
          new Date(),
          -new Date().getTimezoneOffset()
        );
        const pendingOps: Array<{ path: string; value: unknown }> = [];
        if (text !== (current.payload?.recurrence ?? null)) {
          pendingOps.push({ path: 'payload.recurrence', value: text });
        }
        if (
          derived !== null &&
          current.field_locks?.['payload.reminder_at']?.locked_by !== 'human' &&
          derived !== (current.payload?.reminder_at ?? null)
        ) {
          pendingOps.push({ path: 'payload.reminder_at', value: derived });
        }
        // 日程（长期循环条目）：start_at 也钉到下一次触发（无 end_at 区间时），
        // 让日程列表/详情的时间就是「下一次发生」。
        const endAt = typeof current.payload?.end_at === 'string' ? current.payload.end_at.trim() : '';
        if (
          latest.spec_urn === SPEC_URNS.EVENT &&
          endAt.length === 0 &&
          derived !== null &&
          current.field_locks?.['payload.start_at']?.locked_by !== 'human' &&
          derived !== (current.payload?.start_at ?? null)
        ) {
          pendingOps.push({ path: 'payload.start_at', value: derived });
        }
        let state = current;
        for (const pending of pendingOps) {
          const ruleOp: SyncOp = {
            op_id: randomId('op'),
            object_id: latest.object_id,
            spec_urn: latest.spec_urn,
            hlc: nextClock(),
            device_id: syncSettings.device_id,
            app_id: 'shiguang-web',
            actor_kind: 'system',
            op_type: 'set',
            path: pending.path,
            merge_hint: 'lww',
            value_json: JSON.stringify(pending.value),
            created_at: now,
          };
          const applied = applySyncOp(state, ruleOp);
          await repository.putObject(applied.object);
          await repository.appendOp(ruleOp);
          appliedOps.push(ruleOp);
          state = applied.object;
        }
      }
    }

    // [[双链]] collection on note content save (A.3): match existing note
    // titles/aliases and write `references` relations; misses are silent.
    if (latest.spec_urn === SPEC_URNS.NOTE && path === 'payload.content' && typeof value === 'string') {
      const links = parseWikiLinks(value);
      if (links.length > 0) {
        const notes = objects.filter((o) => o.spec_urn === SPEC_URNS.NOTE && o.object_id !== latest.object_id);
        const targets = new Set<string>();
        for (const link of links) {
          for (const id of matchWikiLinkToNotes(link, notes)) targets.add(id);
        }
        for (const dstId of targets) {
          await repository.putRelation({
            src_id: latest.object_id,
            dst_id: dstId,
            kind: 'references',
            actor_kind: 'human',
            created_at: now,
          });
        }
        if (targets.size > 0) setRelations(await repository.listRelations());
      }
    }

    // ADR-003 §3.5: 单对象 patch 只刷新受影响切片，不再 9 连全量。
    await refreshObjectSlices(latest.object_id, appliedOps);
    if (statusKind && latest.spec_urn !== SPEC_URNS.TODO) {
      await afterStatusFeedback(
        latest,
        previousStatus,
        typeof value === 'string' ? value : null,
        statusKind,
        stowOwnBatch
      );
    }
  };

  /**
   * Multi-field variant of `applyHumanFieldPatch` (ADR-005 定稿 §1.4): reads
   * the freshest object once, applies every field op in-memory with ascending
   * HLCs, then writes the object once, appends all ops and refreshes the
   * affected slices a single time. Used by「标记已付」so a bill is never left
   * in a half-updated (status written, due date stale) state.
   */
  const applyHumanFieldPatchBatch = async (
    obj: ShiguangObject,
    fields: Record<string, unknown>,
    undo?: UndoBatch | null
  ) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    let updated = latest;
    const ops: SyncOp[] = [];
    const derivesContactReminder =
      latest.spec_urn === SPEC_URNS.CONTACT &&
      ('birthday' in fields || 'anniversaries' in fields) &&
      latest.field_locks?.['payload.reminder_at']?.locked_by !== 'human';
    for (const [fieldKey, value] of Object.entries(fields)) {
      if (derivesContactReminder && fieldKey === 'reminder_at') continue;
      if (JSON.stringify(latest.payload[fieldKey]) === JSON.stringify(value)) continue;
      const hlc = nextClock();
      const now = new Date().toISOString();
      const op: SyncOp = {
        op_id: randomId('op'),
        object_id: latest.object_id,
        spec_urn: latest.spec_urn,
        hlc,
        device_id: syncSettings.device_id,
        app_id: 'shiguang-web',
        actor_kind: 'human',
        op_type: 'set',
        path: `payload.${fieldKey}`,
        merge_hint: 'lww',
        value_json: JSON.stringify(value),
        created_at: now,
      };
      updated = applySyncOp(updated, op).object;
      ops.push(op);
    }
    if (derivesContactReminder) {
      const derived = deriveContactReminderFor(updated.payload);
      if (JSON.stringify(derived) !== JSON.stringify(updated.payload.reminder_at ?? null)) {
        const now = new Date().toISOString();
        const reminderOp: SyncOp = {
          op_id: randomId('op'),
          object_id: latest.object_id,
          spec_urn: latest.spec_urn,
          hlc: nextClock(),
          device_id: syncSettings.device_id,
          app_id: 'shiguang-web',
          actor_kind: 'system',
          op_type: 'set',
          path: 'payload.reminder_at',
          merge_hint: 'lww',
          value_json: JSON.stringify(derived),
          created_at: now,
        };
        updated = applySyncOp(updated, reminderOp).object;
        ops.push(reminderOp);
      }
    }
    if (ops.length === 0) return;
    if (undo) await recordUndoObjectBefore(repository, undo, latest.object_id);
    await repository.putObject(updated);
    for (const op of ops) await repository.appendOp(op);
    await refreshObjectSlices(updated.object_id, ops);
  };

  /**
   * ADR-010：AI triage / agent 新建的剪藏自动补抓正文。输入是 URL 时
   * （modality 'url' 或文本含链接），新建 clip 的 content 往往为空或被模型
   * 编造——这里用服务端 /api/clip/capture 的真实抓取结果回填（只填空白
   * 字段，尊重 crdt）；抓取失败写入警告行（仅链接降级，不静默）。
   * 返回补充提示文案（拼进 toast），无剪藏时返回 null。
   */
  const enrichCreatedClipsWithCapture = useCallback(
    async (
      objectIds: readonly string[],
      undo?: UndoBatch | null,
      opts?: { preferCapturedTitle?: boolean }
    ): Promise<string | null> => {
      const clipIds: string[] = [];
      for (const id of objectIds) {
        const obj = await repository.getObject(id);
        if (obj && obj.spec_urn === SPEC_URNS.CLIP && !obj.deleted_at && !obj.purged_at) {
          if (!clipContentOf(obj).trim()) clipIds.push(obj.object_id);
        }
      }
      if (clipIds.length === 0) return null;
      let archived = 0;
      let linkOnly = 0;
      for (const id of clipIds) {
        const obj = await repository.getObject(id);
        if (!obj) continue;
        const url = clipSourceUrlOf(obj);
        if (!clipHostnameOf(url)) continue;
        const patch: Record<string, unknown> = {};
        try {
          const capture = await captureClip(url);
          if (capture.ok) {
            const data: ClipCaptureSuccess = capture;
            const currentTitle = typeof obj.payload?.title === 'string' ? String(obj.payload.title).trim() : '';
            const currentSite = typeof obj.payload?.site_name === 'string' ? String(obj.payload.site_name).trim() : '';
            // 页面标题比 AI 从 URL 猜的标题更真实：URL-only 输入或 hostname 兑底时替换。
            if (
              data.title &&
              (opts?.preferCapturedTitle || !currentTitle || currentTitle === clipHostnameOf(url))
            ) {
              patch.title = data.title.slice(0, 120);
            }
            if (data.site_name && !currentSite) patch.site_name = data.site_name.slice(0, 120);
            if (data.content_extracted && data.content_markdown.trim()) {
              patch.content = data.content_markdown;
              archived += 1;
            } else {
              patch.content = buildCaptureFallbackNote('no_content', '页面没有可提取的正文（可能是非文章页）');
              linkOnly += 1;
            }
          } else {
            patch.content = buildCaptureFallbackNote(capture.reason, capture.message);
            linkOnly += 1;
          }
        } catch (err) {
          patch.content = buildCaptureFallbackNote(
            'network_error',
            err instanceof Error ? err.message : '抓取服务不可达'
          );
          linkOnly += 1;
        }
        if (Object.keys(patch).length > 0) {
          await applyHumanFieldPatch(obj, 'payload.content', patch.content, 'set', undo);
          if (typeof patch.title === 'string') {
            await applyHumanFieldPatch(obj, 'payload.title', patch.title, 'set', undo);
          }
          if (typeof patch.site_name === 'string') {
            await applyHumanFieldPatch(obj, 'payload.site_name', patch.site_name, 'set', undo);
          }
        }
      }
      if (archived > 0) return `已存档正文（${archived} 条剪藏）`;
      if (linkOnly > 0) return `原文抓取失败：仅存链接（${linkOnly} 条，可在详情页重新抓取）`;
      return null;
    },
    // applyHumanFieldPatch 每渲染重建，但仅在提交事件时调用；deps 保持最新绑定。
    [applyHumanFieldPatch]
  );


  /* ── R13 过期信息收敛（需求 1）：惰性计算 + 手动入口 ─────────────────── */
  const refreshPendingExpiry = useCallback(async () => {
    const [reviews, ledger] = await Promise.all([
      listPendingReviews(repository).catch(() => []),
      loadExpiryUndoLedger(repository).catch(() => ({ entries: [] })),
    ]);
    setPendingReviews(reviews);
    setExpiryUndoEntries(ledger.entries ?? []);
  }, [repository]);

  const handleRunExpiryScan = useCallback(
    async (opts?: { dryRun?: boolean; trigger?: 'scheduled' | 'manual' }) => {
      setExpiryBusy(true);
      try {
        const outcome = await runExpiryPolicy({
          repository,
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
          trigger: opts?.trigger ?? 'manual',
          ...(opts?.dryRun ? { dryRun: true } : {}),
        });
        await refreshState();
        await refreshPendingExpiry();
        if (!opts?.dryRun) {
          if (outcome.landed > 0) {
            showNotice('info', `过期收敛：已自动处理 ${outcome.landed} 条（可在「待确认」撤销）。`);
          } else if (outcome.asks.length > 0) {
            showNotice('info', `过期收敛：${outcome.asks.length} 条等待你在「待确认」里看一下。`);
          }
        }
      } catch (err) {
        showNotice('error', `过期扫描失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setExpiryBusy(false);
      }
    },
    [repository, refreshPendingExpiry, refreshState, showNotice, syncSettings.device_id, nextClock]
  );

  const handleExpiryDecide = useCallback(
    async (entry: PendingReviewEntry, decision: PendingDecision) => {
      setExpiryBusy(true);
      try {
        await decidePendingReview({
          repository,
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
          object: entry.object,
          rule: entry.rule,
          decision,
        });
        await refreshState();
        await refreshPendingExpiry();
      } catch (err) {
        showNotice('error', `处理失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setExpiryBusy(false);
      }
    },
    [repository, refreshPendingExpiry, refreshState, showNotice, syncSettings.device_id, nextClock]
  );

  const handleExpiryApplyAllDefault = useCallback(async () => {
    if (pendingReviews.length === 0) return;
    setExpiryBusy(true);
    try {
      for (const entry of pendingReviews) {
        await decidePendingReview({
          repository,
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
          object: entry.object,
          rule: entry.rule,
          decision: 'apply_default',
        });
      }
      await refreshState();
      await refreshPendingExpiry();
      showNotice('info', `已按默认动作处理 ${pendingReviews.length} 条过期项。`);
    } catch (err) {
      showNotice('error', `批量处理失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExpiryBusy(false);
    }
  }, [pendingReviews, repository, refreshPendingExpiry, refreshState, showNotice, syncSettings.device_id, nextClock]);

  const handleExpiryUndo = useCallback(
    async (entryId: string) => {
      setExpiryBusy(true);
      try {
        const ok = await undoExpiryEntry(repository, {
          deviceId: syncSettings.device_id,
          nextHlc: nextClock,
          entryId,
        });
        await refreshState();
        await refreshPendingExpiry();
        showNotice(ok ? 'info' : 'error', ok ? '已撤销这条自动处理。' : '无法撤销（对象已被改动或已删除）。');
      } catch (err) {
        showNotice('error', `撤销失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setExpiryBusy(false);
      }
    },
    [repository, refreshPendingExpiry, refreshState, showNotice, syncSettings.device_id, nextClock]
  );

  const handleExpiryModeChange = useCallback(
    async (mode: 'ask' | 'auto' | 'off') => {
      setExpiryMode(mode);
      await saveExpiryConfig(repository, { mode }).catch(() => undefined);
      if (mode !== 'off') void handleRunExpiryScan({ trigger: 'manual' });
    },
    [repository, handleRunExpiryScan]
  );

  /**
   * R13 过期策略启动触发：数据加载后读配置，距上次 ≥ 20h 跑一轮惰性扫描；
   * 同时刷新待确认队列与撤销台账。无后台常驻定时器（与 ADR-012 同姿态）。
   */
  useEffect(() => {
    if (loading || expiryBootRef.current) return;
    expiryBootRef.current = true;
    void (async () => {
      try {
        const config = await loadExpiryConfig(repository);
        setExpiryMode(config.mode);
        const lastRunAt = await repository.getMeta<string>(EXPIRY_LAST_RUN_KEY).catch(() => null);
        if (config.enabled && config.mode !== 'off' && shouldRunExpiryPolicy(lastRunAt, new Date())) {
          await handleRunExpiryScan({ trigger: 'scheduled' });
        } else {
          await refreshPendingExpiry();
        }
      } catch {
        await refreshPendingExpiry();
      }
    })();
  }, [loading, repository, handleRunExpiryScan, refreshPendingExpiry]);


  /** R13：上传小附件（联系人头像）→ 落 blob 库并返回 blob_id。 */
  const handleUploadBlob = useCallback(async (file: File): Promise<string | null> => {
    const { fileToBlobRecord } = await import('./utils/crypto');
    const record = await fileToBlobRecord(file);
    const blob: BlobRecord = {
      blob_id: record.blob_id,
      mime_type: record.mime_type,
      size_bytes: record.size_bytes,
      filename: record.filename,
      ...(record.data_url ? { data_url: record.data_url } : {}),
      local_state: 'present',
      created_at: record.created_at,
    };
    await repository.putBlob(blob);
    await refreshState();
    return blob.blob_id;
  }, [refreshState]);

  const handleUpdateFieldConfig = useCallback(
    (specUrn: string, next: ObjectFieldConfig | null) => {
      setFieldConfigMap((prev) => {
        const updated = withSpecFieldConfig(prev, specUrn, next);
        saveCachedFieldConfigs(updated);
        void repository.setMeta(OBJECT_FIELD_CONFIG_META_KEY, updated).catch(() => undefined);
        return updated;
      });
    },
    []
  );

  const handleConfirmAITags = async (obj: ShiguangObject) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const tags = latest.tags ?? [];
    if (tags.length === 0) return;
    const confirmed: Record<string, 'ai' | 'user'> = {};
    for (const tag of tags) confirmed[tag] = 'user';
    await applyHumanFieldPatch(latest, 'tag_sources', confirmed);
    showNotice('info', `已确认 ${tags.length} 个 AI 标签为你的标签。`);
  };

  const handleSaveTags = async (obj: ShiguangObject, tags: string[]) => {
    const prevSources = obj.tag_sources;
    const prevAi = aiTagsOfObject(obj);
    await applyHumanFieldPatch(obj, 'tags', tags);
    // R13：用户增删标签后同步 tag_sources（新加/确认的标签记为 user，保留仍存在的 AI 来源）。
    const nextSources = reconcileTagSources(tags, prevSources, prevAi);
    await applyHumanFieldPatch(obj, 'tag_sources', nextSources);
  };

  const handleCreateObject = async (
    specUrn: string,
    rawPayload: Record<string, unknown>,
    tags: string[],
    options?: { navigate?: boolean }
  ) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const spec = getSpec(specUrn);
    const objectId = randomId('obj');
    const basePayload =
      specUrn === SPEC_URNS.NOTE
        ? buildNotePayload(rawPayload)
        : applySpecCreationDefaults(specUrn, rawPayload);
    const payload =
      specUrn === SPEC_URNS.CONTACT ? withContactReminderDerived(basePayload) : basePayload;
    const newObj: ShiguangObject = {
      object_id: objectId,
      spec_urn: specUrn,
      schema_version: spec?.schema_version ?? '1.0.0',
      raw_entry_ids: [],
      tags,
      privacy: { local_only: false, allow_vector: true },
      payload,
      field_locks: {},
      version_hlc: hlc,
      created_at: now,
      updated_at: now,
    };
    const op: SyncOp = {
      op_id: randomId('op'),
      object_id: objectId,
      spec_urn: specUrn,
      hlc,
      device_id: syncSettings.device_id,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'set',
      path: 'payload',
      merge_hint: 'lww',
      value_json: JSON.stringify(payload),
      created_at: now,
    };
    await repository.putObject(newObj);
    await repository.appendOp(op);
    // 手动创建日程默认带上「我」（attendee 关系，可在参与者里移除）。
    if (specUrn === SPEC_URNS.EVENT) {
      const selfRel = buildDefaultSelfAttendeeRelation(objectId, objects, 'human', now);
      if (selfRel) {
        await repository.putRelation(selfRel);
        setRelations(await repository.listRelations());
      }
    }
    await refreshObjectSlices(objectId, [op]);
    if (options?.navigate === false) {
      // Item 105：表格底部一行式新建保持当前页（不跳转、不打开详情）。
      showNotice('info', `已创建 ${getSpecLabel(specUrn)} 对象。`);
      return;
    }
    navigateView(resolveViewForSpec(specUrn));
    setSelectedObjectId(objectId);
    showNotice('info', `已创建 ${getSpecLabel(specUrn)} 对象，并写入 OpLog。`);
  };

  /**
   * 「标记已付」(ADR-005 定稿 §1.4): the next due date is derived from the
   * PREVIOUS due_at (never from the payment moment), and both changed
   * fields land in one atomic batch write.
   */
  const handleMarkBillPaid = async (obj: ShiguangObject) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const patch = buildBillPaidPatch(latest);
    await applyHumanFieldPatchBatch(latest, {
      due_at: patch.due_at,
      status: patch.status,
    });
    showNotice(
      'info',
      `已将「${getObjectTitle(latest)}」标记已付${
        patch.due_at ? `，下次扣款日 ${patch.due_at}` : '（一次性账单，无下次扣款）'
      }。`
    );
  };

  const handleSetTodoStatus = async (
    obj: ShiguangObject,
    nextStatus: TodoStatus,
    undo?: UndoBatch | null
  ) => {
    // Always transition from the freshest copy; every timestamp update is
    // derived in @shiguang/core so list view, board view and workspace agree.
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const currentStatus = normalizeTodoStatus(latest.payload.status);
    if (currentStatus === nextStatus) return;
    const now = new Date().toISOString();
    const patch = buildTodoStatusPatch(latest.payload, nextStatus, now);
    const isCompletion = nextStatus === 'done' && currentStatus !== 'done';
    // 勾选完成：自建 UndoBatch（「已完成 · 撤销」短条 4s 内可整条撤回）。
    const ownBatch =
      isCompletion && !undo
        ? createUndoBatch({ id: randomId('undo'), text: '', blobs: [], nowMs: Date.now() })
        : null;
    const effectiveUndo = undo ?? ownBatch ?? null;
    await applyHumanFieldPatch(latest, 'payload.status', nextStatus, 'set', effectiveUndo);
    for (const [key, value] of Object.entries(patch)) {
      await applyHumanFieldPatch(latest, `payload.${key}`, value, 'set', effectiveUndo);
    }
    if (isCompletion) {
      if (ownBatch) {
        await finalizeUndoBatch(repository, ownBatch);
        completionUndoRef.current.set(ownBatch.id, ownBatch);
      }
      await announceTodoCompletion(latest, ownBatch?.id ?? null);
    }
  };

  const handleToggleSubtask = async (obj: ShiguangObject, subtaskId: string) => {
    const subtasks = readNestedSubtasks(obj.payload.subtasks);
    const next = mapNestedSubtask(subtasks, subtaskId, (node) => ({ done: !node.done }));
    await applyHumanFieldPatch(obj, 'payload.subtasks', next);
  };

  /** 子任务就地重命名（层级视图，递归定位任意层级节点）。 */
  const handleRenameSubtask = async (obj: ShiguangObject, subtaskId: string, text: string) => {
    const subtasks = readNestedSubtasks(obj.payload.subtasks);
    const next = mapNestedSubtask(subtasks, subtaskId, () => ({ text }));
    await applyHumanFieldPatch(obj, 'payload.subtasks', next);
  };

  const handleAdvanceIdea = async (obj: ShiguangObject) => {
    const current = String(obj.payload.status ?? 'spark');
    const next = current === 'spark' ? 'growing' : 'ready';
    await applyHumanFieldPatch(obj, 'payload.status', next);
    showNotice('info', `灵感成熟度已更新为「${next === 'growing' ? '孵化中' : '可立项'}」。`);
  };

  /**
   * P0-1 ③：批准待授权任务。
   *
   * `payload.pending_plan` 存在 → `buildTaskStartUpdate` → `executeAgentPlan(steps)`
   * **重放原计划**（不重新问模型）→ 完成后写回 → 清 `pending_plan`。
   * `pending_plan` 缺失（旧数据 / 超过 64KB）→ 文案降级为「确认执行」，只记一条
   * 人工授权日志，不编造执行（不重新跑模型也不编造结果）。
   */
  const handleApproveTask = async (obj: ShiguangObject) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const pendingPlan = readTaskPendingPlan(latest.payload);
    if (!pendingPlan) {
      const update = buildTaskStartUpdate(latest.payload);
      await patchTaskObject(latest, update);
      showNotice(
        'info',
        `已确认执行「${getObjectTitle(latest)}」。（无保存的计划，本次只记录人工授权）`
      );
      return;
    }

    await patchTaskObject(latest, buildTaskStartUpdate(latest.payload));
    const undoBatch = createUndoBatch({
      id: randomId('undo'),
      text: pendingPlan.text,
      blobs: [],
    });
    await recordUndoRelationSnapshot(repository, undoBatch);
    let outcome: AgentPlanOutcome | null = null;
    let failure: string | null = null;
    try {
      outcome = await executeAgentPlan({
        steps: pendingPlan.steps,
        ctx: buildAppAgentPlanContext(),
      });
    } catch (err) {
      failure = err instanceof Error ? err.message : '任务重放失败';
    }

    const current = (await repository.getObject(latest.object_id)) ?? latest;
    let taskPatch: Record<string, unknown> = {};
    if (outcome) {
      taskPatch = buildTaskRoundUpdate(current.payload, {
        round: 1,
        stepResults: outcome.stepResults,
        outputs: outcome.outputs,
      });
      const summary =
        outcome.outputs.length > 0
          ? formatAgentOutcomeNotice(outcome)
          : '计划已重放，未产生对象变更';
      taskPatch = {
        ...taskPatch,
        ...buildTaskCompletionUpdate(
          { ...current.payload, ...taskPatch },
          {
            ok: outcome.outputs.length > 0,
            summary,
            ...(outcome.outputs.length > 0
              ? {}
              : { errorMessage: outcome.corrections[0] ?? '计划未产生可执行变更' }),
          }
        ),
      };
    } else {
      taskPatch = {
        ...buildTaskCompletionUpdate(current.payload, {
          ok: false,
          errorMessage: failure ?? '任务重放失败',
        }),
      };
    }
    // 清空 pending_plan（`null` 让 mergeObjectScopedPayload 的可空清空生效）。
    taskPatch = { ...taskPatch, pending_plan: null };

    if (outcome && outcome.outputs.length > 0) {
      await finalizeUndoBatch(repository, undoBatch);
      const lines: ToastLine[] = outcome.outputs.slice(0, 3).map((output) => ({
        action: output.action === 'created' ? 'created' : 'updated',
        specLabel: getSpecLabel(output.spec_urn),
        text: output.summary ?? getSpecLabel(output.spec_urn),
        objectId: output.object_id,
      }));
      const viewId = outcome.outputs[outcome.outputs.length - 1]?.object_id ?? null;
      undoBatchesRef.current.set(undoBatch.id, undoBatch);
      pushToast({
        id: undoBatch.id,
        kind: 'info',
        text: `已批准并继续执行「${getObjectTitle(current)}」：${
          outcome.outputs.length
        } 处变更`,
        durationMs: UNDO_WINDOW_MS,
        rejectable: true,
        ...(lines.length > 0 ? { lines } : viewId ? { objectId: viewId } : {}),
      });
    }
    await patchTaskObject(current, taskPatch);
    showNotice(
      outcome && outcome.outputs.length > 0 ? 'info' : 'error',
      outcome && outcome.outputs.length > 0
        ? `已按保存的计划重放完成（${outcome.outputs.length} 处变更）。`
        : `任务重放未产生变更：${failure ?? outcome?.corrections[0] ?? '计划为空'}`
    );
  };

  /** P0-1 ④：取消待授权任务（status:'failed' + error_message:'用户取消'）。 */
  const handleCancelTask = async (obj: ShiguangObject) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const current = normalizeTaskState(latest.payload.status);
    // 幂等：已 failed 直接提示，不重复写纠正行。
    if (current === 'failed') {
      showNotice('info', `「${getObjectTitle(latest)}」已结束，无需重复取消。`);
      return;
    }
    if (current === 'completed') {
      showNotice('info', `「${getObjectTitle(latest)}」已完成，无法取消。`);
      return;
    }
    await patchTaskObject(latest, buildTaskCancelUpdate(latest.payload));
    showNotice('info', `已取消任务「${getObjectTitle(latest)}」（用户取消）。`);
  };

  /** 人工字段写入（含 system SyncOp / UndoBatch 语义）只用于人工操作。 */
  const patchTaskObject = async (
    target: ShiguangObject,
    patch: Record<string, unknown>
  ) => {
    const latest = (await repository.getObject(target.object_id)) ?? target;
    const now = new Date().toISOString();
    let updated = latest;
    const ops: SyncOp[] = [];
    for (const [key, value] of Object.entries(patch)) {
      if (JSON.stringify(updated.payload[key] ?? null) === JSON.stringify(value ?? null)) {
        continue;
      }
      const op: SyncOp = {
        op_id: randomId('op'),
        object_id: updated.object_id,
        spec_urn: updated.spec_urn,
        hlc: nextClock(),
        device_id: syncSettings.device_id,
        app_id: 'shiguang-web',
        actor_kind: 'system',
        op_type: 'set',
        path: `payload.${key}`,
        merge_hint: 'lww',
        value_json: JSON.stringify(value ?? null),
        created_at: now,
      };
      updated = applySyncOp(updated, op).object;
      ops.push(op);
    }
    if (ops.length === 0) return;
    await repository.putObject(updated);
    for (const op of ops) await repository.appendOp(op);
    await refreshObjectSlices(updated.object_id, ops);
  };

  /**
   * App 级 agent 执行上下文（批准后续跑用）：单一写路径 + 全量候选
   * （重放原计划时模型已经给出真实 id，这里不再限制 candidate 白名单；
   * `pending_plan` 本来就只包含执行过的 steps）。
   */
  const buildAppAgentPlanContext = (): AgentPlanContext => ({
    allowedIds: new Set(objects.map((o) => o.object_id)),
    listObjects: () => repository.listObjects(),
    getObject: (objectId) => repository.getObject(objectId),
    createObject: async ({ specUrn, payload, tags }) => {
      const created = await createObjectFromPlan(specUrn, payload, tags);
      return created;
    },
    patchObject: async ({ target, payload, tags }) => {
      const latest = (await repository.getObject(target.object_id)) ?? target;
      const merged = mergeObjectScopedPayload(latest, payload, tags);
      const patch: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(merged.payload)) {
        if (JSON.stringify(latest.payload[key] ?? null) === JSON.stringify(value ?? null)) {
          continue;
        }
        patch[key] = value;
      }
      await patchTaskObject(latest, patch);
      const next = (await repository.getObject(target.object_id)) ?? latest;
      return { object: next, changed: Object.keys(patch).length > 0 };
    },
    createTask: async ({ content, title, tags, permissionScope }) => {
      const derivedTitle = title?.trim() || content.trim().slice(0, 12) || 'AI 任务';
      const payload = applySpecCreationDefaults(SPEC_URNS.TASK, {
        title: derivedTitle,
        content,
        status: 'queued',
        permission_scope: permissionScope ?? 'local_read',
        requested_by: 'human',
      });
      return createObjectFromPlan(SPEC_URNS.TASK, payload, tags);
    },
    putRelation: async ({ srcId, dstId, kind }) => {
      await repository.putRelation({
        src_id: srcId,
        dst_id: dstId,
        kind,
        actor_kind: 'ai',
        created_at: new Date().toISOString(),
      });
    },
  });

  /** 批准后重放使用的最小对象创建（同 `createScopedObject` 但无 raw 血缘）。 */
  const createObjectFromPlan = async (
    specUrn: string,
    rawPayload: Record<string, unknown>,
    tags: string[] = []
  ): Promise<ShiguangObject> => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const objectId = randomId('obj');
    const basePayload =
      specUrn === SPEC_URNS.NOTE
        ? buildNotePayload(rawPayload)
        : applySpecCreationDefaults(specUrn, rawPayload);
    const payload =
      specUrn === SPEC_URNS.CONTACT ? withContactReminderDerived(basePayload) : basePayload;
    const newObj: ShiguangObject = {
      object_id: objectId,
      spec_urn: specUrn,
      schema_version: getSpec(specUrn)?.schema_version ?? '1.0.0',
      raw_entry_ids: [],
      tags,
      privacy: { local_only: false, allow_vector: true },
      payload,
      field_locks: {},
      version_hlc: hlc,
      created_at: now,
      updated_at: now,
    };
    const op: SyncOp = {
      op_id: randomId('op'),
      object_id: objectId,
      spec_urn: specUrn,
      hlc,
      device_id: syncSettings.device_id,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'set',
      path: 'payload',
      merge_hint: 'lww',
      value_json: JSON.stringify(payload),
      created_at: now,
    };
    await Promise.all([repository.putObject(newObj), repository.appendOp(op)]);
    await refreshObjectSlices(objectId, [op]);
    return newObj;
  };

  const handlePromoteIdeaToNote = async (obj: ShiguangObject) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const noteId = randomId('obj');
    const noteObj: ShiguangObject = {
      object_id: noteId,
      spec_urn: SPEC_URNS.NOTE,
      schema_version: getSpec(SPEC_URNS.NOTE)?.schema_version ?? '1.0.0',
      raw_entry_ids: [...obj.raw_entry_ids],
      tags: [...obj.tags],
      privacy: { ...obj.privacy },
      payload: buildNotePayload({
        title: getObjectTitle(obj),
        summary: String(obj.payload.trigger_context ?? '由灵感对象孵化生成的结构化笔记。'),
        content: `${String(obj.payload.content ?? '')}\n\n### 待验证问题\n\n${String(obj.payload.next_question ?? '')}`.trim(),
        category: '灵感孵化',
      }),
      field_locks: {},
      version_hlc: hlc,
      created_at: now,
      updated_at: now,
    };
    await repository.putObject(noteObj);
    await repository.putRelation({
      src_id: noteId,
      dst_id: obj.object_id,
      kind: 'derived_from',
      actor_kind: 'human',
      created_at: now,
    });
    // writes a relation too — keep the full refresh for this multi-store path
    await refreshState();
    navigateView('note');
    setSelectedObjectId(noteId);
    showNotice('info', '已从灵感孵化出新的笔记对象，并建立 derived_from 关系链。');
  };

  const handleToggleFieldLock = async (obj: ShiguangObject, fieldPath: string) => {
    const locks = { ...(obj.field_locks ?? {}) };
    if (locks[fieldPath]?.locked_by === 'human') {
      delete locks[fieldPath];
      showNotice('info', `已解除字段 ${fieldPath} 的人工锁。`);
    } else {
      locks[fieldPath] = {
        locked_by: 'human',
        hlc: nextClock(),
        updated_at: new Date().toISOString(),
      };
      showNotice('info', `已锁定字段 ${fieldPath}，AI 重解析将不会覆盖此字段。`);
    }
    const updated: ShiguangObject = { ...obj, field_locks: locks, updated_at: new Date().toISOString() };
    await repository.putObject(updated);
    await refreshObjectSlices(updated.object_id);
  };

  const handleReparseRaw = async (raw: RawEntry, hooks?: { taskId?: string }) => {
    setReparseBusyId(raw.raw_id);
    // ADR-014：偏好块只注入每轮上下文（重解析同样算一轮），并记录实际注入的 id。
    const preferenceContext = buildPreferenceContext(assistantPreferences);
    // AI 调试日志（ADR-008）：历史重解析也是一次完整链路，同样留痕。
    const debugRecorder = createDebugLogRecorder({
      enabled: debugLogsEnabled,
      logId: randomId('aidbg'),
      mode: 'triage',
      scope: { scope_kind: 'none', scope_label: '历史重解析' },
      inputText: raw.content_text ?? '',
      attachments: raw.blob_ids.length,
      preferenceIds: preferenceContext.ids,
    });
    try {
      const attached = raw.blob_ids.map((id) => blobsById[id]).filter(Boolean);
      const outcome = await runAITriageForRaw(raw, attached, false, {
        scopeHint: preferenceContext.block,
        debugRecorder,
        ...(hooks?.taskId
          ? {
              onRunId: (runId: string) =>
                ingestStore.update(hooks.taskId!, { runId, rawId: raw.raw_id, stage: 'triage' }),
            }
          : {}),
      });
      let debugLogId: string | undefined;
      try {
        const log = debugRecorder.finish();
        if (log) {
          await repository.putAiDebugLog(log);
          await reloadDebugLogs();
          debugLogId = log.log_id;
        }
      } catch {
        // 日志写失败不影响重解析结果
      }
      pushToast({
        kind: outcome.kind,
        text: outcome.message,
        durationMs: 6000,
        ...(outcome.affectedIds[0] ? { objectId: outcome.affectedIds[0] } : {}),
        ...(debugLogId ? { debugLogId } : {}),
      });
      if (hooks?.taskId) {
        if (outcome.kind === 'error') {
          ingestStore.fail(hooks.taskId, outcome.message, { retryable: true });
        } else {
          ingestRetryPayloadRef.current.delete(hooks.taskId);
          ingestStore.complete(hooks.taskId);
        }
      }
    } catch (err) {
      if (hooks?.taskId) {
        ingestStore.fail(hooks.taskId, describeRequestFailure(err, { fallback: '重试失败，已保留原件可重试' }), {
          retryable: true,
        });
      }
      throw err;
    } finally {
      setReparseBusyId(null);
    }
  };

  /**
   * 整理失败 / 刷新中断后的重试入口（指示条里的「重试」）：
   * - 有原件（rawId）→ 走既有 `handleReparseRaw` 重新整理同一原件；
   * - 无原件（连保存原件都没完成）→ 用内存里保留的原始提交参数重新入队。
   */
  const handleIngestRetry = async (taskId: string) => {
    const task = ingestStore.getSnapshot().tasks.find((entry) => entry.id === taskId);
    if (!task || isActiveIngestStage(task.stage)) return;
    const raw = task.rawId
      ? rawEntries.find((entry) => entry.raw_id === task.rawId)
      : undefined;
    if (raw) {
      ingestStore.restart(taskId);
      try {
        await handleReparseRaw(raw, { taskId });
      } catch {
        // 错误已写入 store + toast（handleReparseRaw 内部处理）。
      }
      return;
    }
    const payload = ingestRetryPayloadRef.current.get(taskId);
    if (payload) {
      ingestStore.dismiss(taskId);
      await handleScopeSubmit(payload.text, payload.scope, payload.extras);
      return;
    }
    ingestStore.fail(taskId, '找不到可重试的原件或原始输入，请重新提交。', {
      retryable: false,
    });
  };

  // Re-run the latest assistant prompt on the object's first raw entry.
  const handleReparseObject = async (obj: ShiguangObject) => {
    const rawId = obj.raw_entry_ids?.[0];
    if (!rawId) return;
    const raw = rawEntries.find((entry) => entry.raw_id === rawId);
    if (!raw) {
      showNotice('error', '找不到该对象关联的原始输入，无法重新解析。');
      return;
    }
    await handleReparseRaw(raw);
  };

  /** Shared primitive: soft-delete one object (tombstone, restorable). */
  const softDeleteObject = async (
    obj: ShiguangObject,
    reason?: string,
    nextSelectionId?: string | null,
    actorKind: SyncOp['actor_kind'] = 'human',
    undo?: UndoBatch | null
  ) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    if (isSelfContactProtected(latest)) {
      showNotice('info', '「我」是自我联系人，不能删除；可在联系人详情里编辑资料。');
      return;
    }
    if (undo) await recordUndoObjectBefore(repository, undo, latest.object_id);
    const hlc = nextClock();
    const now = new Date().toISOString();
    const op = buildSoftDeleteOp(latest, {
      opId: randomId('op'),
      hlc,
      deviceId: syncSettings.device_id,
      createdAt: now,
      actorKind,
      reason: reason ?? null,
    });
    const { object: deleted } = applySyncOp(latest, op);
    await repository.putObject(deleted);
    await repository.appendOp(op);
    setSelectedObjectId((prev) => (prev === latest.object_id ? (nextSelectionId ?? null) : prev));
    await refreshObjectSlices(latest.object_id, [op]);
  };

  /**
   * Shared primitive: merge `source` INTO `target` (field union, text append,
   * raw lineage union, typed `merged_into` relation) then soft-delete the
   * source. All target writes + the source tombstone are system derived ops
   * (`actor_kind: 'system'`), so merging never creates human field locks
   * (existing human locks are preserved and locked target fields are skipped).
   */
  const mergeObjects = async (
    source: ShiguangObject,
    target: ShiguangObject,
    undo?: UndoBatch | null
  ) => {
    if (source.object_id === target.object_id) return { conflicts: [] };
    const latestSource = (await repository.getObject(source.object_id)) ?? source;
    const latestTarget = (await repository.getObject(target.object_id)) ?? target;
    const merged = mergeObjectPayloads(latestTarget, latestSource);
    const now = new Date().toISOString();
    const ops = buildMergeTargetOps(latestTarget, latestSource, merged, {
      deviceId: syncSettings.device_id,
      createdAt: now,
      nextHlc: () => nextClock(),
      nextOpId: () => randomId('op'),
    });
    if (undo) {
      if (ops.length > 0) await recordUndoObjectBefore(repository, undo, latestTarget.object_id);
      await recordUndoObjectBefore(repository, undo, latestSource.object_id);
    }
    if (ops.length > 0) {
      let updated = latestTarget;
      const appliedOps: SyncOp[] = [];
      for (const op of ops) {
        const result = applySyncOp(updated, op);
        if (result.applied) {
          updated = result.object;
          appliedOps.push(op);
        }
      }
      if (appliedOps.length > 0) {
        await repository.putObject(updated);
        for (const op of appliedOps) await repository.appendOp(op);
        await refreshObjectSlices(updated.object_id, appliedOps);
      }
    }
    await repository.putRelation(
      buildMergedIntoRelation(latestSource.object_id, latestTarget.object_id, now)
    );
    await softDeleteObject(
      latestSource,
      mergedIntoReason(latestTarget.object_id),
      latestTarget.object_id,
      'system',
      undo
    );
    setRelations(await repository.listRelations());
    return { conflicts: merged.conflicts };
  };

  /**
   * 删除 = 立即执行 + 30s 可恢复（P2-9）。
   *
   * 口径（mainstream-alignment：「删除即进回收站 + ⌘Z」）：
   * - 不再先弹确认：点删除就落 `deleted_at` 墓碑，列表与检索里立刻消失；
   * - 同一次删除写成一个 UndoBatch（`undoBatchesRef`），toast「恢复」与 `⌘Z`
   *   走的是同一个批次，回滚语义与提交后的「拒绝」完全一致；
   * - 30 天后墓碑从设置页 / 回收站页不可再恢复，只能彻底删除（`handlePurge`）。
   */
  const handleSoftDelete = async (obj: ShiguangObject) => {
    const batch = createUndoBatch({ id: randomId('undo'), text: '', blobs: [] });
    try {
      // 删除立即生效（落 deleted_at 墓碑 + 移出检索），同时把 BEFORE 快照记进
      // 同一个 UndoBatch：toast「恢复」与 ⌘Z 都走 `handleRejectToast` 那条回滚路径。
      await recordUndoRelationSnapshot(repository, batch);
      await softDeleteObject(obj, undefined, null, 'human', batch);
      await finalizeUndoBatch(repository, batch);
      undoBatchesRef.current.set(batch.id, batch);
      setMetaOpen(false);
      setTocOpen(false);
      pushToast({
        id: batch.id,
        kind: 'info',
        text: `已删除「${getObjectTitle(obj)}」· 30 天内可在「回收站」找回，或按 ⌘Z 撤回。`,
        durationMs: UNDO_WINDOW_MS,
        rejectable: true,
        objectId: obj.object_id,
      });
    } catch (err) {
      await refreshState();
      pushToast({
        kind: 'error',
        text: `删除失败：${err instanceof Error ? err.message : String(err)}`,
        durationMs: 6000,
      });
    }
  };

  const handleRestore = async (obj: ShiguangObject) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const op = buildRestoreOp(latest, {
      opId: randomId('op'),
      hlc: nextClock(),
      deviceId: syncSettings.device_id,
      createdAt: new Date().toISOString(),
    });
    const result = applySyncOp(latest, op);
    if (!result.applied) {
      if (result.reason === 'merged_source_restore_forbidden') {
        const targetId = mergedIntoTargetId(latest.delete_reason);
        const target = targetId ? objectsById[targetId] : null;
        const targetLabel = target
          ? `「${getObjectTitle(target)}」`
          : targetId
            ? `「${targetId}」`
            : '其它对象';
        showNotice(
          'error',
          `无法恢复「${getObjectTitle(latest)}」：该对象已在合并时并入${targetLabel}，不能单独恢复（merged_source_restore_forbidden）。`
        );
        return;
      }
      showNotice('error', `无法恢复对象：${result.reason}`);
      return;
    }
    await repository.putObject(result.object);
    await repository.appendOp(op);
    await refreshObjectSlices(latest.object_id, [op]);
    showNotice('info', '已恢复软删除对象，检索索引同步重建。');
  };

  const handlePurge = async (obj: ShiguangObject) => {
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const now = new Date().toISOString();
    const mediaRefs = Array.isArray(latest.payload.media_refs)
      ? (latest.payload.media_refs as string[])
      : [];
    for (const refId of mediaRefs) {
      await repository.purgeBlob(refId);
    }
    const op = buildPurgeOp(latest, {
      opId: randomId('op'),
      hlc: nextClock(),
      deviceId: syncSettings.device_id,
      createdAt: now,
    });
    const { object: purged } = applySyncOp(latest, op);
    await repository.putObject(purged);
    await repository.appendOp(op);
    setSelectedObjectId(null);
    setMetaOpen(false);
    setTocOpen(false);
    await refreshObjectSlices(latest.object_id, [op]);
    showNotice('info', '已完成隐私彻底抹除：内容与关联附件已清空。');
  };

  const handleRebuildIndex = async () => {
    const count = await repository.rebuildAll(objects);
    await refreshState();
    return count;
  };

  const handleCreateSnapshot = async () => {
    const now = new Date().toISOString();
    for (const obj of objects) {
      await repository.putSnapshot({
        snapshot_id: randomId('snap'),
        object_id: obj.object_id,
        through_hlc: obj.version_hlc,
        payload_json: JSON.stringify(obj.payload),
        created_at: now,
      });
    }
    // only the snapshots slice changed
    setSnapshots(await repository.listSnapshots());
    return objects.length;
  };

  const handleExportJSON = async () => {
    const bundle = await repository.exportBundle(syncSettings.device_id);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(
      `shiguang-backup-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
      'application/json;charset=utf-8'
    );
    showNotice('info', '已导出全量 JSON 备份包（含原始输入、附件引用、对象与 OpLog）。');
  };

  const handleExportMarkdown = async () => {
    const bundle = await repository.exportBundle(syncSettings.device_id);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(
      `shiguang-archive-${stamp}.md`,
      bundleToMarkdownArchive(bundle),
      'text/markdown;charset=utf-8'
    );
    showNotice('info', '已导出 Markdown 归档文件。');
  };

  const handleImportJSON = async (bundle: ExportBundle) => {
    const res = await repository.importBundle(bundle);
    // The bundle may carry custom_specs: re-validate + register through the
    // shared quarantine path before the UI refresh (ADR-005 定稿 §4.2).
    await syncCustomSpecsFromRepo();
    leaveStaleCustomViews();
    await refreshState();
    return res;
  };

  const handleSaveAISettings = async (next: AISettings) => {
    setAiSettings(next);
    await repository.setMeta('ai_settings', next);
  };

  const handleSaveSyncSettings = async (next: SyncSettings) => {
    setSyncSettings(next);
    await repository.setMeta('sync_settings', next);
  };

  /** 意图规则库：写入仓储 meta，下次 triage 立即生效。 */
  const handleSaveIntentRules = async (next: IntentRule[]) => {
    setIntentRules(next);
    await repository.setMeta(INTENT_RULES_META_KEY, next);
  };

  const handleResetSeed = async () => {
    setSelectedObjectId(null);
    await repository.resetAll();
    // resetAll wipes custom_specs too: unregister removed recipes and leave
    // any custom view whose definition no longer exists.
    await syncCustomSpecsFromRepo();
    leaveStaleCustomViews();
    await refreshState();
  };

  /** Leaves every view whose custom spec is no longer registered (delete / reset / import). */
  const leaveStaleCustomViews = useCallback(() => {
    const isStale = (viewId: string) =>
      viewId.startsWith('custom:') &&
      !listSpecs().some((spec) => spec.spec_urn === viewId.slice('custom:'.length));
    setVisitedViews((prev) => prev.filter((v) => !isStale(v)));
    if (isStale(viewRef.current)) {
      navigateView('objects');
    }
  }, [navigateView]);

  /** Registers a user-created recipe (settings panel / sidebar wizard). */
  const handleCreateCustomSpec = async (spec: SpecDefinition) => {
    await repository.putCustomSpec(spec);
    registerSpec(spec);
    setCustomSpecs((prev) => [...prev.filter((s) => s.spec_urn !== spec.spec_urn), spec]);
    setSpecRegistryVersion((v) => v + 1);
    showNotice('info', `已创建自定义对象「${spec.title}」，已接入导航、作用域输入与检索。`);
  };

  /**
   * Deletes a custom recipe (ADR-005 定稿 §4.3): existing objects keep their
   * payloads and fall back to the unknown-spec read-only projection, their
   * SearchDocs are rebuilt immediately, and any open view of that type is
   * force-closed (the panel asks for confirmation when objects exist).
   */
  const handleDeleteCustomSpec = async (specUrn: string) => {
    await repository.removeCustomSpec(specUrn);
    unregisterSpec(specUrn);
    for (const obj of objects.filter((o) => o.spec_urn === specUrn)) {
      await repository.putObject(obj);
    }
    setCustomSpecs((prev) => prev.filter((s) => s.spec_urn !== specUrn));
    setSpecRegistryVersion((v) => v + 1);
    if (viewRef.current === customViewIdForSpec(specUrn)) {
      navigateView('objects');
    }
    setVisitedViews((prev) => prev.filter((v) => v !== customViewIdForSpec(specUrn)));
    await refreshState();
    showNotice('info', '已删除自定义对象定义，已有对象保留为只读降级并重建检索索引。');
  };

  const objectTabOptions = useMemo(
    () =>
      objectMenu.specFilters.map((f) => ({
        id: f.id,
        label: f.label,
        count: specCounts[f.id] ?? 0,
      })),
    [specCounts, objectMenu]
  );

  const findNavEntry = (id: string) => {
    for (const item of navItems) {
      if (item.id === id) return item;
      const child = item.children?.find((entry) => entry.id === id);
      if (child) return child;
    }
    return undefined;
  };
  const currentNavLabel = findNavEntry(view)?.label ?? '记录';

  /** P1-1：首页「今天要处理的」行的主动作 —— 待办「完成」。 */
  const handleDigestCompleteTodo = useCallback(
    (obj: ShiguangObject) => handleSetTodoStatus(obj, 'done'),
    [handleSetTodoStatus]
  );

  /** P1-1：首页「今天要处理的」行的主动作 —— 账单「标记已付」（30s 可拒绝）。 */
  const handleDigestPayBill = useCallback(
    (obj: ShiguangObject) => {
      const batch = createUndoBatch({ id: randomId('undo'), text: '', blobs: [] });
      void (async () => {
        await recordUndoRelationSnapshot(repository, batch);
        await recordUndoObjectBefore(repository, batch, obj.object_id);
        const patch = buildBillPaidPatch(obj, new Date());
        await applyHumanFieldPatchBatch(obj, {
          status: patch.status,
          due_at: patch.due_at,
        }, batch);
        await finalizeUndoBatch(repository, batch);
        undoBatchesRef.current.set(batch.id, batch);
        const dueText = patch.due_at ? `，下次扣款日 ${patch.due_at}` : '（一次性账单）';
        pushToast({
          id: batch.id,
          kind: 'info',
          text: `已将「${getObjectTitle(obj)}」标记已付${dueText}。`,
          durationMs: UNDO_WINDOW_MS,
          rejectable: true,
          objectId: obj.object_id,
        });
      })().catch((err) => {
        pushToast({
          kind: 'error',
          text: `标记已付失败：${err instanceof Error ? err.message : String(err)}`,
          durationMs: 6000,
        });
      });
    },
    [applyHumanFieldPatchBatch, pushToast]
  );

  /**
   * P1-2 ③：依据行整行点击 → openObjectById + 目标详情高亮命中字段。
   *
   * 高亮走 ObjectWorkspace 已有的 `#workspace-field-<key>` 锚点（不修改
   * ObjectWorkspace 本体，跨轨道零冲突）：导航后短暂窗口内找到第一个命中
   * 字段行，`scrollIntoView` + 内联描边（2s 后还原）；字段不在通用字段栈
   * （hero 字段）时静默跳过——导航本身已经到达目标对象。
   */
  const openObjectWithCitationFields = useCallback(
    (objectId: string, fields?: string[]) => {
      openObjectById(objectId);
      const keys = (fields ?? []).map((field) => field.trim()).filter(Boolean);
      if (keys.length === 0) return;
      const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.setTimeout(() => {
        let anchor: HTMLElement | null = null;
        for (const key of keys) {
          anchor = document.getElementById(`workspace-field-${key}`);
          if (anchor) break;
        }
        if (!anchor) return;
        anchor.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
        const previousOutline = anchor.style.outline;
        const previousOffset = anchor.style.outlineOffset;
        anchor.style.outline = '2px solid var(--sg-accent)';
        anchor.style.outlineOffset = '2px';
        anchor.setAttribute('data-answer-field-highlight', '');
        window.setTimeout(() => {
          anchor!.style.outline = previousOutline;
          anchor!.style.outlineOffset = previousOffset;
          anchor!.removeAttribute('data-answer-field-highlight');
        }, 2000);
      }, 60);
    },
    [openObjectById]
  );

  /**
   * AI 回答卡（ADR-004 §2 answer 契约 / P0-2 ①）：回答是**独立产物**，
   * home / type / search / object 四个作用域都渲染同一张卡，不再要求 objectId。
   * `scopeFilter` 只用来避免作用域之间的卡串台（null = 不限制）。
   * P1-2：依据区升格为 `<section role="region">` +「字段名：值」证据行，
   * 整行可 Tab + Enter 跳转对象并高亮命中字段；对象已删除 → 行仍可聚焦
   * （aria-disabled）并提示「对象已删除」；无依据时不渲染区块。
   */
  const renderScopeAnswerCard = (scopeFilter?: AnswerCardScope | null) => {
    if (!scopeAnswer) return null;
    if (scopeFilter && scopeAnswer.scope !== scopeFilter) return null;
    return (
      <div
        role="status"
        aria-label="AI 回答"
        className="mb-3 rounded-xl border border-accent/30 bg-accent-soft px-3.5 py-3 text-title text-ink"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-1.5 text-meta font-medium text-accent min-w-0">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">AI 回答{scopeAnswer.title ? ` · ${scopeAnswer.title}` : ''}</span>
          </div>
          <button
            type="button"
            aria-label="关闭 AI 回答"
            onClick={() => setScopeAnswer(null)}
            className="shrink-0 rounded p-0.5 text-ink-muted hover:text-ink"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-ink">{scopeAnswer.answer}</p>
        {/* P1-2：无依据时不渲染区块（不写「暂无依据」）；有依据才升格为
            一级 region，标题「依据 N 条」供读屏在「AI 回答」之后播报。 */}
        {scopeAnswer.citations && scopeAnswer.citations.length > 0 && (
          <section
            role="region"
            aria-labelledby="answer-basis-title"
            data-answer-basis
            className="mt-2 border-t border-accent/20 pt-2"
          >
            <h4 id="answer-basis-title" className="text-meta font-medium text-accent">
              依据 {scopeAnswer.citations.length} 条
            </h4>
            <ul className="mt-1 space-y-1">
              {scopeAnswer.citations.map((citation) => {
                const target = objectsById[citation.object_id];
                const title =
                  citation.title?.trim() || (target ? getObjectTitle(target) : '') || citation.object_id;
                // P1-2 ⑥：对象已删除/不存在 → 行仍可聚焦但 disabled +「对象已删除」。
                const missing = !target || Boolean(target.deleted_at) || Boolean(target.purged_at);
                const evidenceRows = buildAnswerEvidenceRows(
                  citation.fields ?? [],
                  target?.payload ?? null
                );
                return (
                  <li key={citation.object_id} data-answer-citation={citation.object_id}>
                    <button
                      type="button"
                      // P1-2 ⑥：已删除对象用 aria-disabled（原生 disabled 会让
                      // 行彻底失焦，违背「仍可聚焦并给出提示」验收）；点击不跳转。
                      {...(missing ? { 'aria-disabled': true } : {})}
                      onClick={() => {
                        if (missing) return;
                        openObjectWithCitationFields(citation.object_id, citation.fields);
                      }}
                      aria-label={
                        missing
                          ? `查看引用对象 ${title}：对象已删除`
                          : `查看引用对象 ${title}${evidenceRows.length > 0 ? `，命中 ${evidenceRows.map((r) => r.field).join('、')}` : ''}`
                      }
                      data-answer-citation-deleted={missing ? '' : undefined}
                      className={`flex w-full flex-col gap-1 rounded-md px-1.5 py-1 text-left hover:bg-accent-solid/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                        missing ? 'cursor-not-allowed opacity-60' : ''
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="shrink-0 rounded bg-accent-solid/15 px-1.5 py-0.5 text-meta font-medium text-accent">
                          {getSpecLabel(citation.spec_urn)}
                        </span>
                        <span className="truncate text-meta font-medium text-ink">{title}</span>
                        {missing && (
                          <span className="shrink-0 text-meta text-status-warning">对象已删除</span>
                        )}
                      </span>
                      {/* P1-2 ②：字段 chips 升级为「字段名：值」证据行（值从 payload
                          取，最长 40 字截断；payload 缺值时只列字段名，不编造）。 */}
                      {evidenceRows.length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {evidenceRows.map((row) => (
                            <span
                              key={row.field}
                              data-answer-evidence-field={row.field}
                              className="rounded bg-ink/5 px-1.5 py-0.5 text-meta text-ink-muted dark:bg-white/10"
                            >
                              {row.value ? `${row.field}: ${row.value}` : row.field}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {scopeAnswer.dropped > 0 && (
          <p
            className="mt-2 border-t border-accent/20 pt-2 text-meta text-status-warning"
            aria-label="未通过校验的引用"
          >
            {scopeAnswer.dropped} 条引用未通过校验
          </p>
        )}
        {scopeAnswer.changedSummary && (
          <p className="mt-2 border-t border-accent/20 pt-2 text-meta text-ink-muted">
            {scopeAnswer.changedSummary}
          </p>
        )}
      </div>
    );
  };

  const renderObjectPane = (paneView: ObjectView) => {
    // media / idea / task / clip 详情内嵌在各自专属视图中，不走通用 ObjectWorkspace。
    // note / bill / 自定义对象详情复用 ObjectWorkspace（SchemaPayloadForm 自动渲染表单）。
    // 布局契约：详情页与类型页共用同一套「页头/内容 flex-1 内部滚动 + composer shrink-0
    // 固定底部」外壳，保证底部输入框在任何内容长度下都停在视口底部、不被裁剪。
    // Item 84：只有笔记（整页内容型）走整页详情；剪藏由 ClipView 内部整页渲染；
    // 其余对象（待办 / 视觉 / 灵感 / 任务 / 账单 / 日程 / 联系人 / 自定义）统一在右侧侧边栏展开。
    if (selectedObject && view === paneView && paneView === 'note') {
      const paneLabel = findNavEntry(paneView)?.label ?? currentNavLabel;
      return (
        <div className="flex flex-col h-full min-h-0">
        <div className="min-h-0 flex-1 overflow-hidden">
        <div className="h-full min-h-0 space-y-2 sm:space-y-3">
            <ObjectWorkspace
            obj={selectedObject}
            blobsById={blobsById}
            opCount={workspaceOpCount}
            backLabel={`返回${paneLabel}`}
            onBack={closeObjectDetail}
            onSetTodoStatus={handleSetTodoStatus}
            onDelete={handleSoftDelete}
            onOpenMetadata={() => {
              setTocOpen(false);
              setMetaOpen((open) => !open);
            }}
            metaPanelOpen={metaOpen}
            tocOpen={tocOpen}
            onOpenToc={() => {
              setMetaOpen(false);
              setTocOpen(true);
            }}
            onCloseToc={() => setTocOpen(false)}
            onSaveField={applyHumanFieldPatch}
            onSaveTags={handleSaveTags}
            onConfirmAITags={handleConfirmAITags}
            onUploadBlob={handleUploadBlob}
            onPromoteIdeaToNote={handlePromoteIdeaToNote}
            onApproveTask={handleApproveTask}
            onCancelTask={handleCancelTask}
            onReparseObject={handleReparseObject}
              reparseBusy={Boolean(
                selectedObject.raw_entry_ids?.[0] &&
                  reparseBusyId === selectedObject.raw_entry_ids[0]
              )}
            relations={relations}
            contacts={contactObjects}
            events={eventObjects}
            onSetEventAttendees={handleSetEventAttendees}
            onOpenObjectById={openObjectById}
            />
        </div>
        </div>
        <MobileComposerDock active={view === paneView}>
          {renderScopeAnswerCard('object')}
          <ScopeComposer
            scope={{
              kind: 'object',
              specUrn: selectedObject.spec_urn,
              objectId: selectedObject.object_id,
            }}
            scopeLabel={getObjectTitle(selectedObject)}
            mentionCandidates={mentionCandidates}
            objects={objects}
            draftHandleRef={draftHandleRef}
            visionAvailable={visionAvailable !== false}
            submitting={submitting}
            onSubmit={handleScopeSubmit}
          />
        </MobileComposerDock>
        </div>
      );
    }
    if (paneView === 'todo') {
      return (
        <div className="flex flex-col h-full min-h-0">
          <div className="flex-1 min-h-0 overflow-hidden">
            <TodoView
              objects={objects}
              blobsById={blobsById}
              onSelect={(o) => openObjectById(o.object_id)}
              onSetTodoStatus={handleSetTodoStatus}
              onToggleSubtask={handleToggleSubtask}
              onRenameSubtask={handleRenameSubtask}
              onCreate={() => setObjectForm({ initialSpecUrn: SPEC_URNS.TODO })}
              onQuickCreate={async (payload, tags) => {
                await handleCreateObject(SPEC_URNS.TODO, payload, tags, { navigate: false });
              }}
              onGoCapture={() => navigateView('capture')}
            />
          </div>
          <MobileComposerDock active={view === paneView}>
            <ScopeComposer
              scope={{ kind: 'type', specUrn: SPEC_URNS.TODO }}
              mentionCandidates={mentionCandidates}
              objects={objects}
              draftHandleRef={draftHandleRef}
              visionAvailable={visionAvailable !== false}
              submitting={submitting}
              onSubmit={handleScopeSubmit}
            />
          </MobileComposerDock>
        </div>
      );
    }
    if (paneView === 'objects') {
      const objectTypeChildren = navItems.find((item) => item.id === 'objects')?.children ?? [];
      const mobileRowClass =
        'flex min-h-10 w-full items-center gap-2 px-2 py-1 text-left text-title transition-colors active:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40';
      return (
        <>
          {/* R15 移动端「对象」Tab：对象类型总览页（对象类型 + 待确认收件箱 + 历史 / 回收站 / 设置 / 快捷键）。
              桌面端仍为原对象浏览器（hidden md:block 保持原样）。 */}
          <div data-mobile-objects-overview className="min-w-0 space-y-2 md:hidden">
            <header className="flex items-center justify-between gap-2">
              <h1 data-mobile-page-title className="sg-large-title truncate">对象</h1>
              <button
                type="button"
                aria-label="新建对象"
                onClick={() => setObjectForm({})}
                className="inline-flex h-9 min-w-9 items-center justify-center rounded-full bg-accent-solid text-white shadow-[var(--sg-shadow-card)] transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 dark:text-slate-950"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>

            <section aria-label="对象类型">
              <h2 className="px-1 pb-0.5 text-meta leading-4 font-semibold text-ink-muted">对象类型</h2>
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]">
                {objectTypeChildren.map((child) => {
                  const Icon = child.icon;
                  const count =
                    specCounts[objectMenu.objectViewSpec[child.id] ?? ''] ?? 0;
                  return (
                    <button
                      key={child.id}
                      type="button"
                      data-mobile-object-type={child.id}
                      onClick={() => navigateView(child.id as NavView)}
                      className={mobileRowClass}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0 text-accent" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{child.label}</span>
                      {count > 0 && (
                        <span className="text-meta leading-4 tabular-nums text-ink-muted">{count}</span>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/60" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </section>

            <section aria-label="收件箱">
              <h2 className="px-1 pb-0.5 text-meta leading-4 font-semibold text-ink-muted">收件箱</h2>
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]">
                <button
                  type="button"
                  data-mobile-objects-tool="pending"
                  onClick={() => navigateView('pending')}
                  className={mobileRowClass}
                >
                  <Inbox className="h-[18px] w-[18px] shrink-0 text-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">待确认</span>
                  {pendingReviews.length > 0 && (
                    <span className="text-meta leading-4 tabular-nums text-ink-muted">
                      {pendingReviews.length}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/60" aria-hidden="true" />
                </button>
              </div>
            </section>

            <section aria-label="工具">
              <h2 className="px-1 pb-0.5 text-meta leading-4 font-semibold text-ink-muted">工具</h2>
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]">
                {[
                  { id: 'history', label: '历史', icon: History, count: undefined as number | undefined, onClick: () => navigateView('history') },
                  { id: 'trash', label: '回收站', icon: Trash2, count: deletedObjects.length, onClick: () => navigateView('trash') },
                  { id: 'settings', label: '设置', icon: Settings, count: undefined as number | undefined, onClick: () => navigateView('settings') },
                  { id: 'shortcuts', label: '快捷键', icon: Keyboard, count: undefined as number | undefined, onClick: () => setShortcutHelpOpen(true) },
                ].map((row) => {
                  const Icon = row.icon;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      data-mobile-objects-tool={row.id}
                      onClick={row.onClick}
                      className={mobileRowClass}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0 text-ink-muted" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{row.label}</span>
                      {typeof row.count === 'number' && row.count > 0 && (
                        <span className="text-meta leading-4 tabular-nums text-ink-muted">{row.count}</span>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/60" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* 移动端非「记录」页签不常驻底部 AI 输入框，右下角「+」点击展开输入。 */}
          <MobileComposerDock active={view === 'objects'} desktop={false}>
            {renderScopeAnswerCard('home')}
            <ScopeComposer
              scope={{ kind: 'home' }}
              mentionCandidates={mentionCandidates}
              draftHandleRef={draftHandleRef}
              visionAvailable={visionAvailable !== false}
              submitting={submitting}
              autoTriage={aiSettings.auto_triage_on_capture}
              onSubmit={handleScopeSubmit}
            />
          </MobileComposerDock>

          {/* 桌面端对象浏览器（原样保留，手机隐藏）。 */}
          <div data-desktop-objects-browser className="hidden space-y-3 sm:space-y-5 md:block">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:items-end sm:gap-3">
            {/* R7：对象名归侧边栏，页面内只留一行图标 + 计数（统一 objectCountText）。 */}
            <header data-page-header data-chrome aria-label="全部对象" className="flex min-w-0 flex-1 items-center gap-2">
              <Layers className="h-[18px] w-[18px] text-accent shrink-0 max-md:hidden" aria-hidden="true" />
              <h1 data-mobile-page-title className="sg-large-title truncate md:hidden">全部对象</h1>
              <span data-page-count className="text-meta leading-4 tabular-nums text-ink-muted whitespace-nowrap">
                {filteredObjects.length === objects.length
                  ? `共 ${objects.length} 条`
                  : `共 ${filteredObjects.length} / ${objects.length} 条`}
              </span>
            </header>
            <button
              type="button"
              onClick={() =>
                setObjectForm({
                  initialSpecUrn:
                    specFilter === 'unknown' || specFilter === 'all'
                      ? undefined
                      : specFilter,
                })
              }
              aria-label="新建对象"
              title="新建对象（⌘/Ctrl+N）"
              className="sg-page-cta inline-flex h-11 sm:h-7 shrink-0 items-center justify-center gap-1.5 rounded-md bg-accent-solid px-2.5 text-meta font-medium leading-4 text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建对象</span>
            </button>
          </div>
          <UnderlineTabBar
            items={objectTabOptions}
            activeId={specFilter}
            onChange={setSpecFilter}
            ariaLabel="按对象类型筛选"
          />

          {filteredObjects.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface py-16 px-6 text-center space-y-2" data-empty-state>
              <p className="text-title font-medium text-ink">暂无对象</p>
              <button
                type="button"
                onClick={() => navigateView('capture')}
                className="text-meta text-accent hover:underline"
              >
                去记录
              </button>
            </div>
          ) : specFilter === SPEC_URNS.NOTE ? (
            <NotesView
              objects={filteredObjects}
              blobsById={blobsById}
              onSelect={(o) => openObjectById(o.object_id)}
              onCreate={() => setObjectForm({ initialSpecUrn: SPEC_URNS.NOTE })}
            />
          ) : (
            <div className="space-y-3">
              {filteredObjects.map((obj) => (
                <div key={obj.object_id} data-object-row={obj.object_id}>
                  <ObjectCard
                    obj={obj}
                    blobsById={blobsById}
                    onSelect={(o) => openObjectById(o.object_id)}
                    onSetTodoStatus={handleSetTodoStatus}
                    onToggleSubtask={handleToggleSubtask}
                    onAdvanceIdea={handleAdvanceIdea}
                    onApproveTask={handleApproveTask}
                  />
                </div>
              ))}
            </div>
          )}
          </div>
        </>
      );
    }
    const typeSpec = objectMenu.objectViewSpec[paneView];
    if (!typeSpec) return null;
    const typeObjects = sortPinnedNotes(objects.filter((o) => o.spec_urn === typeSpec));
    const isCustomType = isCustomSpecUrn(typeSpec);
    // Item 115（P1-3）：其它对象页同样走一行式复合新建（不跳弹窗；App 侧只传一个可选回调）。
    const quickCreateForType = async (payload: Record<string, unknown>, tags: string[]) => {
      await handleCreateObject(typeSpec, payload, tags, { navigate: false });
    };
    return (
      <div className="flex flex-col h-full min-h-0">
        {/* P2-1 + R13：外层不滚动；列表页由 ObjectPageShell 固定页头/工具条、内容区独立滚动；
            详情页由 DetailScaffold 固定返回栏/操作条、正文区独立滚动。 */}
        <div className="min-h-0 flex-1 overflow-hidden overflow-x-hidden">
        <div className="h-full min-h-0">
        {paneView === 'note' ? (
          <NotesView
            objects={typeObjects}
            blobsById={blobsById}
            onSelect={(o) => openObjectById(o.object_id)}
            onCreate={() => setObjectForm({ initialSpecUrn: SPEC_URNS.NOTE })}
            onQuickCreate={quickCreateForType}
          />
        ) : paneView === 'media' ? (
          <MediaView
            objects={typeObjects}
            blobsById={blobsById}
            onSelect={(o) => openObjectById(o.object_id)}
            onMarkReviewed={async (o, reviewedAt) => {
              await applyHumanFieldPatch(o, 'payload.reviewed_at', reviewedAt);
            }}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
            selectedObject={null}
            onBackToList={closeObjectDetail}
            onOpenMetadata={() => {
              setTocOpen(false);
              setMetaOpen((open) => !open);
            }}
            metaPanelOpen={metaOpen}
            onDelete={handleSoftDelete}
            onReparseObject={handleReparseObject}
          />
        ) : paneView === 'idea' ? (
          <IdeaView
            objects={typeObjects}
            relations={relations}
            blobsById={blobsById}
            selectedObjectId={null}
            onSelect={(o) => openObjectById(o.object_id)}
            onBack={closeObjectDetail}
            onAdvanceIdea={handleAdvanceIdea}
            onSetMaturity={(o, next) => applyHumanFieldPatch(o, 'payload.status', next)}
            onSaveField={applyHumanFieldPatch}
            onSaveTags={handleSaveTags}
            onConfirmAITags={handleConfirmAITags}
            onPromoteToNote={handlePromoteIdeaToNote}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
            onOpenMetadata={() => {
              setTocOpen(false);
              setMetaOpen((open) => !open);
            }}
            metaPanelOpen={metaOpen}
            onDelete={handleSoftDelete}
            onReparseObject={handleReparseObject}
            onOpenObjectById={(objectId) => openObjectById(objectId)}
          />
        ) : paneView === 'task' ? (
          <TaskView
            objects={typeObjects}
            blobsById={blobsById}
            selectedObjectId={null}
            onSelect={(o) => openObjectById(o.object_id)}
            onBack={closeObjectDetail}
            onApproveTask={handleApproveTask}
            onCancelTask={handleCancelTask}
            onSetState={(o, next) => applyHumanFieldPatch(o, 'payload.status', next)}
            onSaveField={applyHumanFieldPatch}
            onSaveTags={handleSaveTags}
            onCreate={(preset) =>
              setObjectForm({
                initialSpecUrn: typeSpec,
                initialPayload: preset?.status ? { status: preset.status } : undefined,
              })
            }
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
            onOpenMetadata={() => {
              setTocOpen(false);
              setMetaOpen((open) => !open);
            }}
            metaPanelOpen={metaOpen}
            onDelete={handleSoftDelete}
            onReparseObject={handleReparseObject}
          />
        ) : paneView === 'clip' ? (
          <ClipView
            objects={typeObjects}
            selectedObjectId={
              selectedObject && selectedObject.spec_urn === SPEC_URNS.CLIP && view === paneView
                ? selectedObject.object_id
                : null
            }
            onSelect={(o) => openObjectById(o.object_id)}
            onBack={() => setSelectedObjectId(null)}
            onMarkReviewed={async (o, reviewedAt) => {
              await applyHumanFieldPatch(o, 'payload.reviewed_at', reviewedAt);
            }}
            onSaveField={applyHumanFieldPatch}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
          />
        ) : paneView === 'bill' ? (
          <BillView
            objects={typeObjects}
            ops={syncOps}
            onSelect={(o) => openObjectById(o.object_id)}
            onMarkPaid={handleMarkBillPaid}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
          />
        ) : paneView === 'event' ? (
          <EventView
            objects={typeObjects}
            relations={relations}
            contacts={contactObjects}
            onSelect={(o) => openObjectById(o.object_id)}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
            onSetStatus={(o, next) => applyHumanFieldPatch(o, 'payload.status', next)}
          />
        ) : paneView === 'contact' ? (
          <ContactView
            objects={typeObjects}
            blobsById={blobsById}
            onSelect={(o) => openObjectById(o.object_id)}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
          />
        ) : isCustomType ? (
          <GenericObjectView
            specUrn={typeSpec}
            objects={typeObjects}
            onSelect={(o) => openObjectById(o.object_id)}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
          />
        ) : (
          <GenericObjectView
            specUrn={typeSpec}
            objects={typeObjects}
            onSelect={(o) => openObjectById(o.object_id)}
            onCreate={() => setObjectForm({ initialSpecUrn: typeSpec })}
            onQuickCreate={quickCreateForType}
            onGoCapture={() => navigateView('capture')}
          />
        )}
        </div>
        </div>
        <MobileComposerDock active={view === paneView}>
          {/* 类型页里打开了对象详情时，回答卡归 'object'；切换页签则归 'type'。 */}
          {renderScopeAnswerCard('object')}
          {!(selectedObject && selectedObject.spec_urn === typeSpec && view === paneView) &&
            renderScopeAnswerCard('type')}
          <ScopeComposer
            scope={
              selectedObject && selectedObject.spec_urn === typeSpec && view === paneView
                ? { kind: 'object', specUrn: typeSpec, objectId: selectedObject.object_id }
                : { kind: 'type', specUrn: typeSpec }
            }
            mentionCandidates={mentionCandidates}
            objects={objects}
            draftHandleRef={draftHandleRef}
            visionAvailable={visionAvailable !== false}
            submitting={submitting}
            onSubmit={handleScopeSubmit}
          />
        </MobileComposerDock>
      </div>
    );
    };

  if (authRequired) {
    return (
      <LoginGate
        onLogin={(token) => {
          setAuthToken(token);
          setAuthRequired(false);
          setLoading(true);
          window.location.reload();
        }}
      />
    );
  }

  // Item 107：桌面详情抽屉打开时给外壳打标记，主内容区让位 480px（CSS `sg-app-main`）。
  const detailDrawerOpen = Boolean(
    selectedObject &&
      isObjectView &&
      selectedObject.spec_urn === objectMenu.objectViewSpec[view] &&
      !isFullPageDetailSpec(selectedObject.spec_urn) &&
      view !== 'note' &&
      view !== 'clip'
  );

  /** Item 112：媒体详情的共享三图标操作组（元数据 / AI 整理 / 删除）。 */
  const renderMediaDetailActions = (detailObj: ShiguangObject) => (
    <DetailPanelActions
      specLabel="视觉"
      metaPanelOpen={metaOpen}
      onOpenMetadata={() => {
        setTocOpen(false);
        setMetaOpen((open) => !open);
      }}
      onReparse={() => void handleReparseObject(detailObj)}
      reparseBusy={Boolean(
        detailObj.raw_entry_ids?.[0] && reparseBusyId === detailObj.raw_entry_ids[0]
      )}
      hasRawEntry={(detailObj.raw_entry_ids?.length ?? 0) > 0}
      onDelete={() => handleSoftDelete(detailObj)}
      deleted={Boolean(detailObj.deleted_at)}
    />
  );

  /**
   * Item 104：对象详情内容渲染器 —— App 共享详情抽屉与日历右侧侧边栏二级详情共用同一套
   * 组件接线（Idea / Task / Media / ObjectWorkspace）。参数名保持 closeObjectDetail /
   * openObjectById（与原抽屉分支一致，既有源码回归断言沿用）。
   */
  const renderObjectDetailContent = (
    detailObj: ShiguangObject,
    closeObjectDetail: () => void,
    openObjectById: (objectId: string) => void
  ) => (
    <>
      {detailObj.spec_urn === SPEC_URNS.IDEA ? (
        <IdeaDetailView
          obj={detailObj}
          objects={objects}
          relations={relations}
          onBack={closeObjectDetail}
          onAdvanceIdea={handleAdvanceIdea}
          onSetMaturity={(o, next) => applyHumanFieldPatch(o, 'payload.status', next)}
          onSaveField={applyHumanFieldPatch}
          onSaveTags={handleSaveTags}
          onConfirmAITags={handleConfirmAITags}
          onPromoteToNote={handlePromoteIdeaToNote}
          onOpenMetadata={() => {
            setTocOpen(false);
            setMetaOpen((open) => !open);
          }}
          metaPanelOpen={metaOpen}
          onDelete={handleSoftDelete}
          onReparseObject={handleReparseObject}
          reparseBusy={Boolean(
            detailObj.raw_entry_ids?.[0] && reparseBusyId === detailObj.raw_entry_ids[0]
          )}
          onOpenObjectById={openObjectById}
        />
      ) : detailObj.spec_urn === SPEC_URNS.TASK ? (
        <TaskDetailView
          key={detailObj.object_id}
          obj={detailObj}
          blobsById={blobsById}
          onBack={closeObjectDetail}
          onApproveTask={handleApproveTask}
          onCancelTask={handleCancelTask}
          onSetState={(o, next) => applyHumanFieldPatch(o, 'payload.status', next)}
          onSaveField={applyHumanFieldPatch}
          onSaveTags={handleSaveTags}
          onOpenMetadata={() => {
            setTocOpen(false);
            setMetaOpen((open) => !open);
          }}
          metaPanelOpen={metaOpen}
          onDelete={handleSoftDelete}
          onReparseObject={handleReparseObject}
          reparseBusy={Boolean(
            detailObj.raw_entry_ids?.[0] && reparseBusyId === detailObj.raw_entry_ids[0]
          )}
        />
      ) : detailObj.spec_urn === SPEC_URNS.MEDIA ? (
        <DetailScaffold
          actions={renderMediaDetailActions(detailObj)}
          backLabel="返回视觉"
          onBack={closeObjectDetail}
          objectId={detailObj.object_id}
          contentClassName="space-y-4"
        >
          <MediaDetail
            obj={detailObj}
            blobsById={blobsById}
            onMarkReviewed={async (o, reviewedAt) => {
              await applyHumanFieldPatch(o, 'payload.reviewed_at', reviewedAt);
            }}
          />
        </DetailScaffold>
      ) : (
        <ObjectWorkspace
          obj={detailObj}
          blobsById={blobsById}
          opCount={syncOps.filter((op) => op.object_id === detailObj.object_id).length}
          backLabel="关闭"
          onBack={closeObjectDetail}
          onSetTodoStatus={handleSetTodoStatus}
          onDelete={handleSoftDelete}
          onOpenMetadata={() => {
            setTocOpen(false);
            setMetaOpen((open) => !open);
          }}
          metaPanelOpen={metaOpen}
          tocOpen={tocOpen}
          onOpenToc={() => {
            setMetaOpen(false);
            setTocOpen(true);
          }}
          onCloseToc={() => setTocOpen(false)}
          onSaveField={applyHumanFieldPatch}
          onSaveTags={handleSaveTags}
          onConfirmAITags={handleConfirmAITags}
          onUploadBlob={handleUploadBlob}
          onPromoteIdeaToNote={handlePromoteIdeaToNote}
          onApproveTask={handleApproveTask}
          onCancelTask={handleCancelTask}
          onReparseObject={handleReparseObject}
          reparseBusy={Boolean(
            detailObj.raw_entry_ids?.[0] &&
              reparseBusyId === detailObj.raw_entry_ids[0]
          )}
          relations={relations}
          contacts={contactObjects}
          events={eventObjects}
          onSetEventAttendees={handleSetEventAttendees}
          onOpenObjectById={openObjectById}
        />
      )}
    </>
  );

  return (
    <FieldConfigProvider value={{ map: fieldConfigMap, updateConfig: handleUpdateFieldConfig }}>
    <div
      className="sg-app-shell bg-canvas text-ink flex overflow-hidden"
      data-detail-drawer-open={detailDrawerOpen ? 'true' : undefined}
    >
      {/* Progressive Responsive Left Sidebar (Desktop Expanded -> Tablet Icon Rail -> Mobile Drawer) */}
      <ProgressiveSidebar
        items={navItems}
        activeId={view}
        onSelect={handleNavSelect}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      />

      {/* Main Column. 对象 UI 反馈 R3：顶部整条取消（原「图标+标题+主题切换」条与
          页内对象名双重重复），页面内容列直接顶到视口；主题切换挪到 ProgressiveSidebar
          底部工具区，页面标题由各视图的 ObjectPageHeader 承担（单一来源）。 */}
      <div className="sg-app-main flex-1 min-w-0 flex flex-col">
        {/* 服务端派生索引重建中（P0-9 / E5）：重建期间 /query 返回 [] 并带
            `X-Repo-Rebuilding: 1`，不清掉就会把「重建中」误判成「数据丢了」。
            下一次成功查询 / health 报 rebuilding:false 自动消失。 */}
        {repoRebuilding && (
          <div
            role="status"
            aria-live="polite"
            data-repo-rebuilding
            className="flex shrink-0 items-center gap-2 border-b border-line bg-accent-soft px-4 py-2 text-meta text-accent sm:px-6"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>检索索引重建中，稍后自动刷新（期间搜索结果可能为空）。</span>
          </div>
        )}
        {/* Content + Optional Desktop Inspector. min-h-0 is required: this row is a
            flex item of the shell column, and `min-height:auto` would let tall
            panes push the row past the viewport height (double scrollbar / clipped
            composer). */}
        <div className="flex-1 flex min-w-0 min-h-0">
          <main
            className={`flex-1 min-w-0 w-full flex flex-col ${OBJECT_SPACING.pagePaddingX} ${OBJECT_SPACING.pagePaddingY} ${view === 'capture' ? 'max-md:pb-0' : 'max-md:pb-8'} ${
              view === 'capture'
                ? // D-6.3 移动端：≤sm 收紧内边距，三秒面板纵向堆叠（flex-col 已保证）
                  'items-center justify-center overflow-hidden'
                : view === 'calendar'
                  ? 'overflow-y-auto md:overflow-hidden'
                  : isFixedSkeletonView
                    ? 'overflow-hidden'
                    : 'overflow-y-auto'
            }`}
          >
            {loading ? (
              <div className="w-full max-w-4xl space-y-4">
                <div className="h-36 rounded-lg border border-line bg-surface animate-pulse" />
              </div>
            ) : view === 'capture' ? (
              <HomeDigestPanel
                objects={objects}
                activityLogs={activityLogs}
                dailySweepSummary={dailySweepSummary}
                reloadKey={homeDigestReloadKey}
                onOpenObject={(objectId) => openObjectById(objectId)}
                onCompleteTodo={handleDigestCompleteTodo}
                onPayBill={handleDigestPayBill}
              >
                {/* 「正在整理 N 条…」常驻指示（应用级 ingestStore：跨页 / 刷新可恢复）。 */}
                <IngestStatusBar
                  tasks={ingestTasks}
                  history={ingestHistory}
                  onRetry={(taskId) => void handleIngestRetry(taskId)}
                  onDismiss={(taskId) => {
                    ingestRetryPayloadRef.current.delete(taskId);
                    ingestStore.dismiss(taskId);
                  }}
                />
                {renderScopeAnswerCard('home')}
                {/* P1-3：撤销窗口内的批次内嵌结果条（Item 114：每日结算事实已在
                    HomeDigestPanel 单源展示，这里不再重复「今日推进」行）。 */}
                {view === 'capture' && dockToastIds.size > 0 && (
                  <div className="mb-3">
                    <ResultDock
                      toasts={toasts}
                      pinnedIds={dockToastIds}
                      onExpire={handleToastExpire}
                      onDismiss={handleToastDismiss}
                      onViewObject={handleToastViewObject}
                      onReject={(toastId) => void handleRejectToast(toastId)}
                      onSaveFeedback={handleToastSaveFeedback}
                      onPause={handleToastPause}
                      onResume={handleToastResume}
                    />
                  </div>
                )}
                <ScopeComposer
                  scope={{ kind: 'home' }}
                  mentionCandidates={mentionCandidates}
                  draftHandleRef={draftHandleRef}
                  visionAvailable={visionAvailable !== false}
                  active={view === 'capture'}
                  submitting={submitting}
                  autoTriage={aiSettings.auto_triage_on_capture}
                  onSubmit={handleScopeSubmit}
                />
              </HomeDigestPanel>
            ) : (
              <div className="flex-1 min-h-0 w-full flex flex-col">
                {objectMenu.objectViewList
                  .filter((paneView) => visitedViews.includes(paneView as NavView))
                  .map((paneView) => (
                    <KeepAlivePane
                      key={paneView}
                      active={view === paneView}
                      className={`w-full min-w-0 flex-1 min-h-0${
                        paneView === 'objects' ? '' : ' sg-view-pane--clip'
                      }`}
                    >
                      {renderObjectPane(paneView as ObjectView)}
                    </KeepAlivePane>
                  ))}

                {visitedViews.includes('calendar') && (
                  <KeepAlivePane
                    active={view === 'calendar'}
                    className="w-full min-w-0 md:flex-1 md:min-h-0"
                  >
                    <div className="w-full min-w-0 max-w-7xl mx-auto md:flex md:min-h-0 md:flex-1 md:flex-col">
                      <GlobalCalendarView
                        objects={objects}
                        relations={relations}
                        onSelect={(o) => openObjectById(o.object_id)}
                        renderObjectDetail={(obj, options) =>
                          renderObjectDetailContent(obj, options.onBack, options.onOpenObjectById)
                        }
                        onDetailObjectChange={(obj) => {
                          setCalendarDetailObjectId(obj ? obj.object_id : null);
                          if (!obj) setMetaOpen(false);
                        }}
                      />
                      <MobileComposerDock active={view === 'calendar'} desktop={false}>
                        {renderScopeAnswerCard('home')}
                        <ScopeComposer
                          scope={{ kind: 'home' }}
                          mentionCandidates={mentionCandidates}
                          draftHandleRef={draftHandleRef}
                          visionAvailable={visionAvailable !== false}
                          submitting={submitting}
                          autoTriage={aiSettings.auto_triage_on_capture}
                          onSubmit={handleScopeSubmit}
                        />
                      </MobileComposerDock>
                    </div>
                  </KeepAlivePane>
                )}

                {visitedViews.includes('search') && (
                  <KeepAlivePane
                    active={view === 'search'}
                    className="w-full min-w-0"
                  >
                    <div className="w-full min-w-0 max-w-4xl mx-auto">
                      <SearchView
                      active={view === 'search'}
                      query={searchQuery}
                      onQueryChange={setSearchQuery}
                      searchDocs={searchDocs}
                      objectsById={objectsById}
                      relations={relations}
                      blobsById={blobsById}
                      onQuery={handleSearchQuery}
                      semantic={{ enabled: semanticRecall, retriever: semanticRetriever }}
                      onQueryMeasured={handleSearchMeasured}
                      onSelectObject={(o) => openObjectById(o.object_id)}
                      onRebuildIndex={handleRebuildIndex}
                    />
                    {renderScopeAnswerCard('search')}
                    <MobileComposerDock active={view === 'search'}>
                      <ScopeComposer
                        scope={{ kind: 'search' }}
                        draftValue={searchQuery}
                        onDraftChange={setSearchQuery}
                        mentionCandidates={mentionCandidates}
                        draftHandleRef={draftHandleRef}
                        visionAvailable={visionAvailable !== false}
                        submitting={submitting}
                        onSubmit={handleScopeSubmit}
                      />
                    </MobileComposerDock>
                    </div>
                  </KeepAlivePane>
                )}

                {visitedViews.includes('pending') && (
                  <KeepAlivePane active={view === 'pending'} className="w-full min-w-0">
                    <div className="w-full min-w-0 max-w-4xl mx-auto">
                      <PendingReviewView
                        entries={pendingReviews}
                        undoEntries={expiryUndoEntries}
                        objects={objects}
                        busy={expiryBusy}
                        mode={expiryMode}
                        onModeChange={(mode) => void handleExpiryModeChange(mode)}
                        onDecide={(entry, decision) => void handleExpiryDecide(entry, decision)}
                        onApplyAllDefault={() => void handleExpiryApplyAllDefault()}
                        onUndoEntry={(entryId) => void handleExpiryUndo(entryId)}
                        onScanNow={() => void handleRunExpiryScan({ trigger: 'manual' })}
                        onOpenObject={(obj) => openObjectById(obj.object_id)}
                      />
                    </div>
                  </KeepAlivePane>
                )}

                {visitedViews.includes('history') && (
                  <KeepAlivePane
                    active={view === 'history'}
                    className="w-full min-w-0"
                  >
                    <div className="w-full min-w-0 max-w-4xl mx-auto">
                      <HistoryView
                      rawEntries={rawEntries}
                      processingRuns={processingRuns}
                      syncOps={syncOps}
                      activityLogs={activityLogs}
                      snapshots={snapshots}
                      objectsById={objectsById}
                      reparseBusyId={reparseBusyId}
                      onReparseRaw={handleReparseRaw}
                      onSelectObject={(o) => openObjectById(o.object_id)}
                      onCreateSnapshot={handleCreateSnapshot}
                      onOpenAiDebugLogs={() => {
                        navigateView('settings');
                        window.setTimeout(() => {
                          document
                            .querySelector('[data-ai-debug-log-panel]')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                      }}
                    />
                    </div>
                  </KeepAlivePane>
                )}

                {visitedViews.includes('trash') && (
                  <KeepAlivePane active={view === 'trash'} className="w-full min-w-0">
                    <div className="w-full min-w-0 max-w-4xl mx-auto">
                      <TrashView
                        deletedObjects={deletedObjects}
                        onRestore={handleRestore}
                        onPurge={handlePurge}
                        onOpenObject={(objectId: string) => void openObjectById(objectId)}
                      />
                    </div>
                  </KeepAlivePane>
                )}

                {visitedViews.includes('settings') && (
                  <KeepAlivePane
                    active={view === 'settings'}
                    className="w-full min-w-0"
                  >
                    <div className="w-full min-w-0 max-w-4xl mx-auto">
                      <SettingsView
                      aiSettings={aiSettings}
                      syncSettings={syncSettings}
                      theme={theme}
                      semanticRecall={semanticRecall}
                      searchPerf={searchPerf}
                      onToggleSemanticRecall={handleToggleSemanticRecall}
                      stats={{
                        objects: objects.length,
                        rawEntries: rawEntries.length,
                        blobs: blobs.length,
                        ops: syncOps.length,
                      }}
                      onSaveAISettings={handleSaveAISettings}
                      onSaveSyncSettings={handleSaveSyncSettings}
                      intentRules={intentRules}
                      onSaveIntentRules={handleSaveIntentRules}
                      onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                      onExportJSON={handleExportJSON}
                      onExportMarkdown={handleExportMarkdown}
                      onImportJSON={handleImportJSON}
                      onResetSeed={handleResetSeed}
                      deletedObjects={deletedObjects}
                      onOpenTrash={() => navigateView('trash')}
                      customSpecs={customSpecs}
                      customSpecObjectCounts={customSpecObjectCounts}
                      onCreateCustomSpec={handleCreateCustomSpec}
                      onDeleteCustomSpec={handleDeleteCustomSpec}
                      feedbackPrefs={feedbackPrefs}
                      onToggleFeedbackMotion={(next) => {
                        setFeedbackPrefs(writeFeedbackPrefs({ motion: next }));
                      }}
                      onToggleFeedbackSound={(next) => {
                        setFeedbackPrefs(writeFeedbackPrefs({ sound: next }));
                      }}
                      debugLogsEnabled={debugLogsEnabled}
                      onToggleDebugLogs={handleToggleDebugLogs}
                      aiDebugLogs={aiDebugLogs}
                      objectsById={objectsById}
                      onReloadDebugLogs={reloadDebugLogs}
                      onDeleteDebugLog={handleDeleteDebugLog}
                      onRestoreDebugLog={handleRestoreDebugLog}
                      onClearDebugLogs={handleClearDebugLogs}
                      onSaveDebugFeedback={handleSaveDebugFeedback}
                      onOpenObjectById={(objectId) => void openObjectById(objectId)}
                      assistantPreferences={assistantPreferences}
                      onSaveAssistantPreferences={handleSaveAssistantPreferences}
                      onDistillPreferences={handleDistillPreferences}
                      onClusterPreferencesOffline={handleClusterPreferencesOffline}
                      debugLogFocusId={debugLogFocusId}
                      onDebugLogFocusHandled={() => setDebugLogFocusId(null)}
                      onDebugLogFocus={(logId) => setDebugLogFocusId(logId)}
                      dailySweepEnabled={dailySweepEnabled}
                      dailySweepSummary={dailySweepSummary}
                      dailySweepBusy={dailySweepBusy}
                      onToggleDailySweep={handleToggleDailySweep}
                      onRunDailySweepNow={() => void handleRunDailySweep('manual')}
                      repoHealth={repoHealth}
                      repoHealthLoading={repoHealthLoading}
                      repoHealthError={repoHealthError}
                      onRefreshRepoHealth={() => void handleRefreshRepoHealth()}
                      onRebuildDerivedState={handleRebuildDerivedState}
                      onOcrObjectSaved={async (obj) => {
                        // OCR 保存的视觉对象走普通 putObject 路径；刷新该对象切片并提示。
                        await refreshObjectSlices(obj.object_id);
                        showNotice('info', 'OCR 文本已保存为视觉对象，可在「视觉」与检索中找到。', {
                          objectId: obj.object_id,
                        });
                      }}
                    />
                    </div>
                  </KeepAlivePane>
                )}
              </div>
            )}
          </main>

        </div>
        <MobileTabBar
          items={navItems}
          activeId={view}
          onSelect={handleNavSelect}
        />
      </div>

      {/* Item 84：共享对象详情右侧侧边栏（PC 右侧 drawover / 移动端底部 Sheet）。
          笔记与剪藏走整页路由，其余对象统一在这里展开，复用同一套详情容器与样式。 */}
      {detailDrawerOpen && selectedObject ? (
        <ObjectDetailDrawer
          open
          onClose={closeObjectDetail}
          title={getObjectTitle(selectedObject)}
        >
          {renderObjectDetailContent(selectedObject, closeObjectDetail, openObjectById)}
        </ObjectDetailDrawer>
      ) : null}

      {/* Floating metadata drawer: overlays from the right without squeezing content.
          P0-11：真焦点陷阱（打开聚焦首元素 / Tab 循环 / Esc 关闭 / 关闭归还焦点 / 背景 inert）。 */}
      {workspaceObject && metaOpen && (
        <div
          ref={metaDrawerRef}
          tabIndex={-1}
          className="fixed inset-0 z-50 flex justify-end focus:outline-none max-md:items-end"
          role="dialog"
          aria-modal="true"
          aria-label="对象元数据档案"
          data-object-meta-drawer
        >
          <div
            className="absolute inset-0 bg-black/20 backdrop-blur-[1px] dark:bg-black/50"
            onClick={() => setMetaOpen(false)}
            aria-hidden="true"
          />
          <div
            className="sg-drawer-enter relative z-10 h-full w-full max-w-[420px] border-l border-line bg-surface shadow-[var(--sg-shadow-popover)] focus:outline-none max-md:h-[88dvh] max-md:max-h-[88dvh] max-md:max-w-none max-md:rounded-t-3xl max-md:border-l-0 max-md:border-t max-md:shadow-[var(--sg-shadow-sheet)] max-md:pb-[env(safe-area-inset-bottom,0px)]"
          >
            <ObjectMetaPanel
              obj={workspaceObject}
              blobsById={blobsById}
              rawEntries={rawEntries}
              processingRuns={processingRuns}
              relations={relations}
              objectsById={objectsById}
              ops={syncOps}
              onClose={() => setMetaOpen(false)}
              onSaveField={applyHumanFieldPatch}
              onSaveTags={handleSaveTags}
              onReparseRaw={handleReparseRaw}
              onSoftDelete={handleSoftDelete}
              onRestore={handleRestore}
              onPurge={handlePurge}
              onSelectObjectById={(id) => {
                if (view === 'calendar') {
                  setCalendarDetailObjectId(id);
                  setMetaOpen(false);
                } else {
                  openObjectById(id);
                }
              }}
              onToggleFieldLock={handleToggleFieldLock}
            />
          </div>
        </div>
      )}

      {objectForm && (
        <ObjectFormModal
          initialSpecUrn={objectForm.initialSpecUrn}
          initialPayload={objectForm.initialPayload}
          onClose={() => setObjectForm(null)}
          onCreate={handleCreateObject}
          onAICommand={async (text, specUrn) => {
            await handleScopeSubmit(text, { kind: 'type', specUrn }, {});
          }}
        />
      )}

      {/* P1-11 ①：合并确认改判行 —— 不再是全屏模态，浮层就地呈现
          （两段式语义保留：明确选「合并到 X」/「仍要新建」才写入；忽略 =
          只关闭行，原件已保存）。不阻塞当前视图，不抢焦点。 */}
      {routePrompt && (
        <div className="sg-route-prompt pointer-events-none fixed bottom-6 left-6 z-[60] flex w-[420px] max-w-[calc(100vw-2rem)] flex-col items-stretch">
          <CaptureRoutePrompt
            route={routePrompt.route}
            text={routePrompt.text}
            busy={routePrompt.busy}
            plannedPayload={routePrompt.items[0]?.payload}
            onMerge={(objectId) => resolveRoutePrompt(objectId)}
            onCreate={() => resolveRoutePrompt(null)}
            onDismiss={() => {
              setRoutePrompt(null);
              showNotice('info', '已忽略合并确认：原件已保存，可在「历史」中重新解析。');
            }}
          />
        </div>
      )}

      {/* P1-10：`?` 只读快捷键总表（无动作、Esc 关）。 */}
      <ShortcutHelp open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} />

      {/* Bottom-right toast host: notices + AI result「查看对象」/「拒绝」。
          P1-3：撤销窗口内的批次同时内嵌在首页结果条（ResultDock），
          浮层里隐藏对应卡，避免同一份结果出现两遍。 */}
      {/* 完成反馈：底部居中短条「已完成 / 已收好 · 撤销」+ 里程碑轻量庆祝。 */}
      <CompletionFeedbackLayer
        feedback={completionFeedback}
        onUndo={(undoId) => void handleCompletionUndo(undoId)}
        onDismiss={(id) =>
          setCompletionFeedback((current) => (current && current.id === id ? null : current))
        }
      />
      <ToastHost
        // 结果条只在记录页内嵌渲染；切到其它页时由右下角浮层承接（同一份
        // toast / 同一个 30s 截止时间），不再因切页而把结果条藏掉。
        toasts={toasts.filter(
          (toast) => !(view === 'capture' && dockToastIds.has(toast.id))
        )}
        onExpire={handleToastExpire}
        onDismiss={handleToastDismiss}
        onViewObject={handleToastViewObject}
        onReject={(toastId) => void handleRejectToast(toastId)}
        onSaveFeedback={handleToastSaveFeedback}
        onPause={handleToastPause}
        onResume={handleToastResume}
      />
    </div>
    </FieldConfigProvider>
  );
}
