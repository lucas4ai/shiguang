import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CheckSquare,
  Cpu,
  FileText,
  History,
  Image as ImageIcon,
  Layers,
  Menu,
  Moon,
  PenLine,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  SPEC_URNS,
  applySyncOp,
  buildCaptureUpdateOps,
  buildIdempotencyKey,
  buildSearchDoc,
  buildTodoStatusPatch,
  normalizeTodoStatus,
  getSpec,
  mergeAISettings,
  routeCapture,
  tickHLC,
  validateObjectPayload,
  type AISettings,
  type BlobRecord,
  type CaptureRoute,
  type ExportBundle,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingOutputRef,
  type ProcessingRun,
  type RawEntry,
  type SearchDoc,
  type ShiguangObject,
  type SubtaskItem,
  type SyncOp,
  type SyncSettings,
  type TodoStatus,
} from '@shiguang/core';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  repository,
} from './adapters/indexeddb-repo';
import { ObjectCard } from './components/ObjectCard';
import { ObjectMetaPanel } from './components/ObjectMetaPanel';
import { ProgressiveSidebar, type SidebarNavItem } from './components/ProgressiveSidebar';
import { ShiguangLogo } from './components/logo/ShiguangLogo';
import { UnderlineTabBar } from './components/UnderlineTabBar';
import { CaptureComposer, type CaptureSubmitPayload } from './features/CaptureComposer';
import { CaptureRoutePrompt } from './features/CaptureRoutePrompt';
import { ObjectFormModal } from './features/ObjectFormModal';
import { ObjectWorkspace } from './features/ObjectWorkspace';
import { SearchView } from './features/SearchView';
import { HistoryView } from './features/HistoryView';
import { TodoView } from './features/TodoView';
import { SettingsView } from './features/SettingsView';
import { randomId } from './utils/crypto';
import {
  bundleToMarkdownArchive,
  getObjectTitle,
  getSpecLabel,
  triggerFileDownload,
} from './utils/format';
import { TYPE_SCALE } from './utils/typography';

type NavView =
  | 'capture'
  | 'todo'
  | 'note'
  | 'media'
  | 'idea'
  | 'task'
  | 'clip'
  | 'objects'
  | 'search'
  | 'history'
  | 'settings';

type ObjectView = 'todo' | 'note' | 'media' | 'idea' | 'task' | 'clip' | 'objects';

const OBJECT_VIEW_SPEC: Record<ObjectView, string | null> = {
  todo: SPEC_URNS.TODO,
  note: SPEC_URNS.NOTE,
  media: SPEC_URNS.MEDIA,
  idea: SPEC_URNS.IDEA,
  task: SPEC_URNS.TASK,
  clip: SPEC_URNS.CLIP,
  objects: null,
};

const OBJECT_VIEW_LIST = Object.keys(OBJECT_VIEW_SPEC) as ObjectView[];
const OBJECT_VIEWS = new Set<NavView>(OBJECT_VIEW_LIST);

const SPEC_TO_VIEW: Record<string, NavView> = {
  [SPEC_URNS.TODO]: 'todo',
  [SPEC_URNS.NOTE]: 'note',
  [SPEC_URNS.MEDIA]: 'media',
  [SPEC_URNS.IDEA]: 'idea',
  [SPEC_URNS.TASK]: 'task',
  [SPEC_URNS.CLIP]: 'clip',
};

function getViewForSpec(specUrn: string): NavView {
  return SPEC_TO_VIEW[specUrn] ?? 'objects';
}

const SPEC_FILTERS = [
  { id: 'all', label: '全部' },
  { id: SPEC_URNS.TODO, label: '待办' },
  { id: SPEC_URNS.NOTE, label: '笔记' },
  { id: SPEC_URNS.MEDIA, label: '视觉' },
  { id: SPEC_URNS.IDEA, label: '灵感' },
  { id: SPEC_URNS.TASK, label: '任务' },
  { id: SPEC_URNS.CLIP, label: '剪藏' },
  { id: 'unknown', label: '扩展' },
] as const;

const KNOWN_SPEC_SET = new Set<string>(Object.values(SPEC_URNS));

const NAV_ITEMS: Array<SidebarNavItem<NavView>> = [
  { id: 'capture', label: '记录', icon: PenLine },
  {
    id: 'objects',
    label: '对象',
    icon: Layers,
    children: [
      { id: 'todo', label: '待办', icon: CheckSquare },
      { id: 'note', label: '笔记', icon: FileText },
      { id: 'media', label: '视觉', icon: ImageIcon },
      { id: 'idea', label: '灵感', icon: Sparkles },
      { id: 'task', label: '任务', icon: Cpu },
      { id: 'clip', label: '剪藏', icon: Bookmark },
    ],
  },
  { id: 'search', label: '检索', icon: Search, section: '工具' },
  { id: 'history', label: '历史', icon: History },
  { id: 'settings', label: '设置', icon: Settings },
];

const NAV_LABEL_MAP: Record<NavView, string> = {
  capture: '记录',
  objects: '对象',
  todo: '待办',
  note: '笔记',
  media: '视觉',
  idea: '灵感',
  task: '任务',
  clip: '剪藏',
  search: '检索',
  history: '历史',
  settings: '设置',
};

const NAV_ICON_MAP: Record<NavView, React.ComponentType<{ className?: string }>> = {
  capture: PenLine,
  objects: Layers,
  todo: CheckSquare,
  note: FileText,
  media: ImageIcon,
  idea: Sparkles,
  task: Cpu,
  clip: Bookmark,
  search: Search,
  history: History,
  settings: Settings,
};

const NAV_VIEW_SET = new Set<NavView>([
  'capture',
  'objects',
  'todo',
  'note',
  'media',
  'idea',
  'task',
  'clip',
  'search',
  'history',
  'settings',
]);

function getInitialView(): NavView {
  if (typeof window === 'undefined') return 'capture';
  const saved = window.localStorage.getItem('shiguang_last_view');
  return saved && NAV_VIEW_SET.has(saved as NavView) ? (saved as NavView) : 'capture';
}

/**
 * Plays the one-shot enter animation only on first mount, then drops the
 * animation class so toggling an ancestor's `hidden` never replays it.
 */
function EnterOnce({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    if (!entering) return;
    const timer = window.setTimeout(() => setEntering(false), 240);
    return () => window.clearTimeout(timer);
  }, [entering]);
  return (
    <div className={`${className} ${entering ? 'sg-view-enter' : ''}`.trim()}>{children}</div>
  );
}

/**
 * Keep-alive pane: mounted on first visit, kept in the DOM afterwards and
 * hidden with the `hidden` attribute (display:none, non-focusable, out of tab order).
 * First mount plays `sg-view-enter`; later activations play a short
 * `sg-view-switch-enter` transition, while the outgoing pane fades out via
 * `sg-view-switch-exit`.
 */
function KeepAlivePane({
  active,
  outgoing = false,
  className = '',
  children,
}: {
  active: boolean;
  outgoing?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [entering, setEntering] = useState(true);
  const [switching, setSwitching] = useState(false);
  const wasActiveRef = useRef(active);

  useEffect(() => {
    if (!entering) return;
    const timer = window.setTimeout(() => setEntering(false), 240);
    return () => window.clearTimeout(timer);
  }, [entering]);

  useEffect(() => {
    if (!active) {
      wasActiveRef.current = false;
      setSwitching(false);
      return;
    }
    if (wasActiveRef.current) return;
    wasActiveRef.current = true;
    if (entering) return;
    setSwitching(true);
    const timer = window.setTimeout(() => setSwitching(false), 400);
    return () => window.clearTimeout(timer);
  }, [active, entering]);

  const classes = [
    'sg-view-pane',
    'col-start-1',
    'row-start-1',
    className,
    entering ? 'sg-view-enter' : '',
    active && switching ? 'sg-view-switch-enter' : '',
    outgoing ? 'sg-view-switch-exit' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      hidden={!active && !outgoing}
      aria-hidden={outgoing ? true : undefined}
      className={classes}
    >
      {children}
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<NavView>(getInitialView);
  const [visitedViews, setVisitedViews] = useState<NavView[]>(() => [getInitialView()]);
  const [outgoingView, setOutgoingView] = useState<NavView | null>(null);
  const viewRef = useRef<NavView>(view);
  const scrollByViewRef = useRef<Partial<Record<NavView, number>>>({});
  const outgoingTimerRef = useRef<number | null>(null);

  const navigateView = useCallback((next: NavView) => {
    const current = viewRef.current;
    if (typeof window !== 'undefined') {
      scrollByViewRef.current[current] = window.scrollY;
    }
    if (current !== next) {
      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (outgoingTimerRef.current) {
        window.clearTimeout(outgoingTimerRef.current);
        outgoingTimerRef.current = null;
      }
      if (reduceMotion) {
        setOutgoingView(null);
      } else {
        setOutgoingView(current);
        outgoingTimerRef.current = window.setTimeout(() => {
          setOutgoingView(null);
          outgoingTimerRef.current = null;
        }, 200);
      }
    }
    viewRef.current = next;
    setVisitedViews((prev) => (prev.includes(next) ? prev : [...prev, next]));
    setView(next);
  }, []);

  useEffect(() => {
    return () => {
      if (outgoingTimerRef.current) window.clearTimeout(outgoingTimerRef.current);
    };
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('shiguang_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  const [loading, setLoading] = useState(true);
  const [objects, setObjects] = useState<ShiguangObject[]>([]);
  const [blobs, setBlobs] = useState<BlobRecord[]>([]);
  const [rawEntries, setRawEntries] = useState<RawEntry[]>([]);
  const [processingRuns, setProcessingRuns] = useState<ProcessingRun[]>([]);
  const [relations, setRelations] = useState<ObjectRelation[]>([]);
  const [syncOps, setSyncOps] = useState<SyncOp[]>([]);
  const [snapshots, setSnapshots] = useState<ObjectSnapshot[]>([]);
  const [searchDocs, setSearchDocs] = useState<SearchDoc[]>([]);

  const [aiSettings, setAiSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [syncSettings, setSyncSettings] = useState<SyncSettings>(DEFAULT_SYNC_SETTINGS);
  const [lastHLC, setLastHLC] = useState<string | null>(null);

  const [specFilter, setSpecFilter] = useState<string>(() => {
    if (typeof window === 'undefined') return 'all';
    const saved = window.localStorage.getItem('shiguang_spec_filter');
    if (saved === 'all' || saved === 'unknown' || (saved && KNOWN_SPEC_SET.has(saved))) {
      return saved;
    }
    return 'all';
  });
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reparseBusyId, setReparseBusyId] = useState<string | null>(null);
  const [objectForm, setObjectForm] = useState<{
    initialSpecUrn?: string;
  } | null>(null);
  const [metaOpen, setMetaOpen] = useState(false);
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
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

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

  const showNotice = useCallback((kind: 'info' | 'error', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }, []);

  const refreshState = useCallback(async () => {
    const [o, b, r, pr, rel, ops, snaps, docs] = await Promise.all([
      repository.listObjects(),
      repository.listBlobs(),
      repository.listRawEntries(),
      repository.listProcessingRuns(),
      repository.listRelations(),
      repository.listOps(),
      repository.listSnapshots(),
      repository.query(''),
    ]);
    setObjects(o);
    setBlobs(b);
    setRawEntries(r);
    setProcessingRuns(pr);
    setRelations(rel);
    setSyncOps(ops);
    setSnapshots(snaps);
    setSearchDocs(docs);
    if (ops.length > 0) {
      setLastHLC(ops[0].hlc);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await repository.ensureSeeded();
      const [savedAI, savedSync] = await Promise.all([
        repository.getMeta<AISettings>('ai_settings'),
        repository.getMeta<SyncSettings>('sync_settings'),
      ]);
      if (!active) return;
      if (savedAI) setAiSettings(mergeAISettings(savedAI));
      if (savedSync) {
        setSyncSettings(savedSync);
      } else {
        await repository.setMeta('sync_settings', DEFAULT_SYNC_SETTINGS);
      }
      await refreshState();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshState]);

  const nextClock = useCallback(() => {
    const hlc = tickHLC(lastHLC, syncSettings.device_id);
    setLastHLC(hlc);
    return hlc;
  }, [lastHLC, syncSettings.device_id]);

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

  const isObjectView = OBJECT_VIEWS.has(view);
  const selectedObject = selectedObjectId ? objectsById[selectedObjectId] ?? null : null;
  const workspaceObject = isObjectView ? selectedObject : null;
  const workspaceOpCount = useMemo(
    () => (selectedObject ? syncOps.filter((op) => op.object_id === selectedObject.object_id).length : 0),
    [selectedObject, syncOps]
  );

  const openObject = useCallback((objectId: string) => {
    setSelectedObjectId(objectId);
    setMetaOpen(false);
  }, []);

  const openObjectById = useCallback(
    (objectId: string) => {
      const target = objectsById[objectId];
      if (target) navigateView(getViewForSpec(target.spec_urn));
      openObject(objectId);
    },
    [navigateView, objectsById, openObject]
  );

  const handleNavSelect = useCallback((next: NavView) => {
    setSelectedObjectId(null);
    setMetaOpen(false);
    navigateView(next);
  }, [navigateView]);

  const filteredObjects = useMemo(() => {
    if (specFilter === 'all') return objects;
    if (specFilter === 'unknown') {
      return objects.filter((o) => !KNOWN_SPEC_SET.has(o.spec_urn));
    }
    return objects.filter((o) => o.spec_urn === specFilter);
  }, [objects, specFilter]);

  const specCounts = useMemo(() => {
    const counts: Record<string, number> = { all: objects.length, unknown: 0 };
    for (const o of objects) {
      if (!KNOWN_SPEC_SET.has(o.spec_urn)) {
        counts.unknown = (counts.unknown ?? 0) + 1;
      } else {
        counts[o.spec_urn] = (counts[o.spec_urn] ?? 0) + 1;
      }
    }
    return counts;
  }, [objects]);

  const todoActiveCount = useMemo(
    () =>
      objects.filter((o) => {
        if (o.spec_urn !== SPEC_URNS.TODO) return false;
        const status = normalizeTodoStatus(o.payload.status);
        return status === 'open' || status === 'in_progress';
      }).length,
    [objects]
  );

  const navItems = useMemo(
    () =>
      NAV_ITEMS.map((item) => {
        if (item.id === 'objects') {
          return {
            ...item,
            count: objects.length,
            children: item.children?.map((child) => {
              if (child.id === 'todo') return { ...child, count: todoActiveCount };
              const spec = OBJECT_VIEW_SPEC[child.id as ObjectView];
              return { ...child, count: spec ? specCounts[spec] ?? 0 : undefined };
            }),
          };
        }
        if (item.id === 'todo') return { ...item, count: todoActiveCount };
        return item;
      }),
    [objects.length, specCounts, todoActiveCount]
  );

  const runAITriageForRaw = useCallback(
    async (raw: RawEntry, attachedBlobs: BlobRecord[], localOnly = false) => {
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
      };
      await repository.putProcessingRun(pendingRun);

      try {
        const resp = await fetch('/api/ai/triage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            raw_id: raw.raw_id,
            text: raw.content_text ?? '',
            modality: raw.modality,
            attachments: attachedBlobs.map((b) => ({
              blob_id: b.blob_id,
              mime_type: b.mime_type,
              filename: b.filename,
              data_url: b.data_url,
            })),
            settings: aiSettings,
            tz_offset_minutes: -new Date().getTimezoneOffset(),
            time_zone:
              typeof Intl !== 'undefined'
                ? Intl.DateTimeFormat().resolvedOptions().timeZone
                : undefined,
          }),
        });

        const data = (await resp.json()) as {
          error?: string;
          provider?: string;
          model_name?: string;
          prompt_version?: string;
          items?: Array<{
            spec_urn: string;
            tags?: string[];
            payload: Record<string, unknown>;
            confidence_note?: string;
          }>;
        };

        if (!resp.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }

        const outputs: ProcessingOutputRef[] = [];
        const createdIds: string[] = [];
        let updatedCount = 0;
        let firstResultSpec: string | null = null;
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
        }): Record<string, unknown> => {
          const validCheck = validateObjectPayload(item.spec_urn, item.payload ?? {});
          const safePayload: Record<string, unknown> = { ...(item.payload ?? {}) };
          if (!validCheck.valid) {
            if (item.spec_urn === SPEC_URNS.TODO && !safePayload.status) {
              safePayload.status = 'open';
            }
            if (item.spec_urn === SPEC_URNS.NOTE && !safePayload.body_md) {
              safePayload.body_md = raw.content_text ?? '';
            }
            if (item.spec_urn === SPEC_URNS.IDEA && !safePayload.body) {
              safePayload.body = raw.content_text ?? '';
            }
            if (item.spec_urn === SPEC_URNS.TASK && !safePayload.state) {
              safePayload.state = 'queued';
            }
            if (item.spec_urn === SPEC_URNS.TASK && !safePayload.goal) {
              safePayload.goal = raw.content_text ?? '';
            }
            if (item.spec_urn === SPEC_URNS.MEDIA && !safePayload.media_kind) {
              safePayload.media_kind = 'photo';
            }
          }
          if (
            (item.spec_urn === SPEC_URNS.MEDIA || item.spec_urn === SPEC_URNS.NOTE) &&
            attachedBlobs.length > 0 &&
            !Array.isArray(safePayload.media_refs)
          ) {
            safePayload.media_refs = attachedBlobs.map((b) => b.blob_id);
          }
          return safePayload;
        };

        for (const item of data.items ?? []) {
          const safePayload = normalizeItem(item);
          const incomingTitle = typeof safePayload.title === 'string' ? safePayload.title : '';
          const route = routeCapture(
            {
              text: raw.content_text ?? '',
              specUrns: [item.spec_urn],
              incomingTitle,
            },
            objects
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
              await repository.putObject({
                ...merged.object,
                raw_entry_ids: Array.from(
                  new Set([...(merged.object.raw_entry_ids ?? []), raw.raw_id])
                ),
              });
              for (const op of merged.ops) {
                await repository.appendOp(op);
              }
              await repository.putRelation({
                src_id: target.object_id,
                dst_id: raw.raw_id,
                kind: 'derived_from',
                actor_kind: 'ai',
                created_at: now,
              });
              updatedCount += 1;
              outputs.push({
                object_id: target.object_id,
                spec_urn: target.spec_urn,
                action: 'updated',
                summary: `追加到已有对象「${getObjectTitle(target)}」`,
              });
              createdIds.push(target.object_id);
              if (!firstResultSpec) firstResultSpec = target.spec_urn;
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
          const newObj: ShiguangObject = {
            object_id: objectId,
            spec_urn: item.spec_urn,
            schema_version: getSpec(item.spec_urn)?.schema_version ?? '1.0.0',
            raw_entry_ids: [raw.raw_id],
            tags: Array.isArray(item.tags) ? item.tags : [],
            privacy: { local_only: localOnly, allow_vector: !localOnly },
            payload: safePayload,
            field_locks: {},
            version_hlc: hlc,
            created_at: now,
            updated_at: now,
          };

          await repository.putObject(newObj);
          await repository.putRelation({
            src_id: objectId,
            dst_id: raw.raw_id,
            kind: 'derived_from',
            actor_kind: 'ai',
            created_at: now,
          });
          await repository.appendOp({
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
          });

          outputs.push({
            object_id: objectId,
            spec_urn: item.spec_urn,
            action: 'created',
            summary: item.confidence_note || getObjectTitle(newObj),
          });
          createdIds.push(objectId);
          if (!firstResultSpec) firstResultSpec = item.spec_urn;
        }

        await repository.putProcessingRun({
          ...pendingRun,
          provider: data.provider || pendingRun.provider,
          model_name: data.model_name || pendingRun.model_name,
          status: 'succeeded',
          outputs,
          finished_at: new Date().toISOString(),
        });

        await refreshState();

        if (pendingRoute) {
          setRoutePrompt({
            route: pendingRoute.route,
            text: raw.content_text ?? '',
            rawIds: [raw.raw_id],
            items: [pendingRoute.item],
            busy: false,
          });
          showNotice('info', '这条输入可能属于已有对象，请确认是合并还是新建。');
        } else if (createdIds.length > 0 || updatedCount > 0) {
          const targetId = createdIds[0] || selectedObjectId;
          const freshObj = targetId ? await repository.getObject(targetId) : null;
          const firstParsedItem = data.items?.[0];
          const specUrn = freshObj?.spec_urn || firstParsedItem?.spec_urn;
          const specLabel = specUrn ? getSpecLabel(specUrn) : '对象';
          const tagsList = freshObj && Array.isArray(freshObj.tags) && freshObj.tags.length > 0
            ? freshObj.tags
            : (Array.isArray(firstParsedItem?.tags) ? firstParsedItem.tags : []);
          const actionVerb = updatedCount > 0 ? '追加' : '新增';
          const formattedTags = tagsList
            .slice(0, 3)
            .map((t) => (t.startsWith('#') ? t : `#${t}`))
            .join(' ');
          const tagsStr = formattedTags ? ` ，标签：${formattedTags}` : '';
          showNotice('info', `${actionVerb} ${specLabel}${tagsStr}`);
        } else {
          showNotice('info', '原始输入已保存，AI 未拆解出新的结构化对象。');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI 分流请求失败';
        await repository.putProcessingRun({
          ...pendingRun,
          status: 'failed',
          error_message: message,
          finished_at: new Date().toISOString(),
        });
        await refreshState();
        showNotice('error', `${message}（原始输入已安全保存在本地）`);
      }
    },
    [aiSettings, nextClock, refreshState, showNotice, syncSettings.device_id]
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
          await repository.putObject({
            ...merged.object,
            raw_entry_ids: Array.from(new Set([...(merged.object.raw_entry_ids ?? []), rawId])),
          });
          for (const op of merged.ops) {
            await repository.appendOp(op);
          }
          await repository.putRelation({
            src_id: target.object_id,
            dst_id: rawId,
            kind: 'derived_from',
            actor_kind: 'human',
            created_at: now,
          });
          await refreshState();
          navigateView(getViewForSpec(target.spec_urn));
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
          payload: item.payload,
          field_locks: {},
          version_hlc: hlc,
          created_at: now,
          updated_at: now,
        };
        await repository.putObject(newObj);
        await repository.putRelation({
          src_id: objectId,
          dst_id: rawId,
          kind: 'derived_from',
          actor_kind: 'ai',
          created_at: now,
        });
        await refreshState();
        navigateView(getViewForSpec(item.spec_urn));
        setSelectedObjectId(objectId);
        showNotice('info', '已作为新对象保存。');
      }
      setRoutePrompt(null);
    } catch (err) {
      setRoutePrompt((prev) => (prev ? { ...prev, busy: false } : prev));
      showNotice('error', err instanceof Error ? err.message : '处理失败');
    }
  };

  const handleCaptureSubmit = async (payload: CaptureSubmitPayload) => {
    setSubmitting(true);
    try {
      for (const blob of payload.blobs) {
        await repository.putBlob(blob);
      }

      const hlc = nextClock();
      const raw: RawEntry = {
        raw_id: randomId('raw'),
        modality: payload.modality,
        content_text: payload.text || null,
        blob_ids: payload.blobs.map((b) => b.blob_id),
        source_device: syncSettings.device_id,
        source_app: 'shiguang-web',
        captured_at: new Date().toISOString(),
        hlc,
      };
      await repository.putRawEntry(raw);

      if (payload.runTriage) {
        await runAITriageForRaw(raw, payload.blobs, payload.localOnly);
      } else {
        await refreshState();
        showNotice('info', '已保存原件。');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const applyHumanFieldPatch = async (
    obj: ShiguangObject,
    path: string,
    value: unknown,
    opType: SyncOp['op_type'] = 'set'
  ) => {
    // Always patch the freshest persisted copy so concurrent field edits from the
    // workspace queue never resurrect a stale payload snapshot.
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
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
    await repository.putObject(updated);
    await repository.appendOp(op);
    await refreshState();
  };

  const handleSaveTags = async (obj: ShiguangObject, tags: string[]) => {
    await applyHumanFieldPatch(obj, 'tags', tags);
  };

  const handleCreateObject = async (
    specUrn: string,
    payload: Record<string, unknown>,
    tags: string[]
  ) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const spec = getSpec(specUrn);
    const objectId = randomId('obj');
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
    await refreshState();
    navigateView(getViewForSpec(specUrn));
    setSelectedObjectId(objectId);
    showNotice('info', `已创建 ${getSpecLabel(specUrn)} 对象，并写入 OpLog。`);
  };

  /** Todoist-style inline quick add: persist immediately without leaving the list. */
  const handleQuickCreateTodo = async (
    title: string,
    priority: string = 'normal',
    dueAt: string | null = null
  ) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const objectId = randomId('obj');
    const payload: Record<string, unknown> = {
      title,
      status: 'open',
      priority: priority || 'normal',
      started_at: now,
      due_at: dueAt ?? null,
      reminder_at: null,
      notes: '',
      subtasks: [],
    };
    const newObj: ShiguangObject = {
      object_id: objectId,
      spec_urn: SPEC_URNS.TODO,
      schema_version: getSpec(SPEC_URNS.TODO)?.schema_version ?? '1.0.0',
      raw_entry_ids: [],
      tags: [],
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
      spec_urn: SPEC_URNS.TODO,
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
    await refreshState();
  };

  const handleSetTodoStatus = async (obj: ShiguangObject, nextStatus: TodoStatus) => {
    // Always transition from the freshest copy; every timestamp update is
    // derived in @shiguang/core so list view, board view and workspace agree.
    const latest = (await repository.getObject(obj.object_id)) ?? obj;
    const currentStatus = normalizeTodoStatus(latest.payload.status);
    if (currentStatus === nextStatus) return;
    const now = new Date().toISOString();
    const patch = buildTodoStatusPatch(latest.payload, nextStatus, now);
    await applyHumanFieldPatch(latest, 'payload.status', nextStatus);
    for (const [key, value] of Object.entries(patch)) {
      await applyHumanFieldPatch(latest, `payload.${key}`, value);
    }
  };

  const handleToggleSubtask = async (obj: ShiguangObject, subtaskId: string) => {
    const subtasks = Array.isArray(obj.payload.subtasks)
      ? (obj.payload.subtasks as SubtaskItem[])
      : [];
    const next = subtasks.map((st) => (st.id === subtaskId ? { ...st, done: !st.done } : st));
    await applyHumanFieldPatch(obj, 'payload.subtasks', next);
  };

  const handleAdvanceIdea = async (obj: ShiguangObject) => {
    const current = String(obj.payload.maturity ?? 'spark');
    const next = current === 'spark' ? 'growing' : 'ready';
    await applyHumanFieldPatch(obj, 'payload.maturity', next);
    showNotice('info', `灵感成熟度已更新为「${next === 'growing' ? '孵化中' : '可立项'}」。`);
  };

  const handleApproveTask = async (obj: ShiguangObject) => {
    const logs = Array.isArray(obj.payload.logs) ? [...(obj.payload.logs as string[])] : [];
    const stamp = new Date().toTimeString().slice(0, 5);
    await applyHumanFieldPatch(obj, 'payload.state', 'running');
    const refreshed = (await repository.getObject(obj.object_id)) ?? obj;
    await applyHumanFieldPatch(refreshed, 'payload.logs', [
      ...logs,
      `${stamp} 人工已授权执行权限（${String(obj.payload.permission_scope ?? 'exec')}），任务进入运行队列`,
    ]);
    showNotice('info', '已记录人工授权并更新任务状态为执行中。');
  };

  const handlePromoteIdeaToNote = async (obj: ShiguangObject) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const noteId = randomId('obj');
    const noteObj: ShiguangObject = {
      object_id: noteId,
      spec_urn: SPEC_URNS.NOTE,
      schema_version: '1.0.0',
      raw_entry_ids: [...obj.raw_entry_ids],
      tags: [...obj.tags],
      privacy: { ...obj.privacy },
      payload: {
        title: getObjectTitle(obj),
        summary: String(obj.payload.trigger_context ?? '由灵感对象孵化生成的结构化笔记。'),
        body_md: `${String(obj.payload.body ?? '')}\n\n### 待验证问题\n\n${String(obj.payload.next_question ?? '')}`.trim(),
        category: '灵感孵化',
      },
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
    await refreshState();
  };

  const handleSimulateAIMerge = async (obj: ShiguangObject): Promise<string> => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const aiOpTitle: SyncOp = {
      op_id: randomId('op'),
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      hlc,
      device_id: 'ai_worker',
      app_id: 'shiguang-triage',
      actor_kind: 'ai',
      op_type: 'set',
      path: 'payload.title',
      merge_hint: 'lww',
      value_json: JSON.stringify('[AI建议改写] 自动重命名标题'),
      created_at: now,
    };

    const result = applySyncOp(obj, aiOpTitle);
    if (!result.applied && result.reason === 'blocked_by_human_lock') {
      return '护栏生效：payload.title 已被人工锁定，AI 写入补丁被拒绝，保留了人工内容。';
    }

    // Also try appending a new tag (always safe via append union!)
    const tagOp: SyncOp = {
      op_id: randomId('op'),
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      hlc: nextClock(),
      device_id: 'ai_worker',
      app_id: 'shiguang-triage',
      actor_kind: 'ai',
      op_type: 'add',
      path: 'tags',
      merge_hint: 'append',
      value_json: JSON.stringify(['AI补全标签']),
      created_at: now,
    };
    const nextObj = applySyncOp(result.object, tagOp).object;
    await repository.putObject(nextObj);
    await repository.appendOp(aiOpTitle);
    await repository.appendOp(tagOp);
    await refreshState();
    return result.applied
      ? '该标题尚未人工锁定，AI 补丁已按 LWW 合并（并追加了新标签）。点击标题旁的锁图标即可开启保护。'
      : `合并结果：${result.reason}`;
  };

  const handleReparseRaw = async (raw: RawEntry) => {
    setReparseBusyId(raw.raw_id);
    try {
      const attached = raw.blob_ids.map((id) => blobsById[id]).filter(Boolean);
      await runAITriageForRaw(raw, attached);
    } finally {
      setReparseBusyId(null);
    }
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

  const handleSoftDelete = async (obj: ShiguangObject) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const op: SyncOp = {
      op_id: randomId('op'),
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      hlc,
      device_id: syncSettings.device_id,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'delete_soft',
      path: 'deleted_at',
      value_json: JSON.stringify(now),
      created_at: now,
    };
    const { object: deleted } = applySyncOp(obj, op);
    await repository.putObject(deleted);
    await repository.appendOp(op);
    setSelectedObjectId(null);
    await refreshState();
    showNotice('info', `已删除「${getObjectTitle(obj)}」`);
  };

  const handlePurge = async (obj: ShiguangObject) => {
    const hlc = nextClock();
    const now = new Date().toISOString();
    const mediaRefs = Array.isArray(obj.payload.media_refs)
      ? (obj.payload.media_refs as string[])
      : [];
    for (const refId of mediaRefs) {
      await repository.purgeBlob(refId);
    }
    const op: SyncOp = {
      op_id: randomId('op'),
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      hlc,
      device_id: syncSettings.device_id,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'purge',
      path: '*',
      created_at: now,
    };
    const { object: purged } = applySyncOp(obj, op);
    await repository.putObject(purged);
    await repository.appendOp(op);
    setSelectedObjectId(null);
    await refreshState();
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
    await refreshState();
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

  const handleResetSeed = async () => {
    setSelectedObjectId(null);
    await repository.resetAll();
    await refreshState();
  };

  const objectTabOptions = useMemo(
    () =>
      SPEC_FILTERS.map((f) => ({
        id: f.id,
        label: f.label,
        count: specCounts[f.id] ?? 0,
      })),
    [specCounts]
  );

  const currentNavLabel = NAV_LABEL_MAP[view] ?? '记录';
  const CurrentNavIcon = NAV_ICON_MAP[view] ?? Layers;

  const renderObjectPane = (paneView: ObjectView) => {
    if (selectedObject && view === paneView) {
      const paneLabel = NAV_LABEL_MAP[paneView] ?? currentNavLabel;
      return (
        <EnterOnce key={selectedObject.object_id} className="w-full">
          <ObjectWorkspace
            obj={selectedObject}
            blobsById={blobsById}
            opCount={workspaceOpCount}
            backLabel={`返回${paneLabel}`}
            onBack={() => setSelectedObjectId(null)}
            onSetTodoStatus={handleSetTodoStatus}
            onDelete={handleSoftDelete}
            onOpenMetadata={() => setMetaOpen(true)}
            onSaveField={applyHumanFieldPatch}
            onSaveTags={handleSaveTags}
            onPromoteIdeaToNote={handlePromoteIdeaToNote}
            onApproveTask={handleApproveTask}
            onReparseObject={handleReparseObject}
            reparseBusy={Boolean(
              selectedObject.raw_entry_ids?.[0] &&
                reparseBusyId === selectedObject.raw_entry_ids[0]
            )}
          />
        </EnterOnce>
      );
    }
    if (paneView === 'todo') {
      return (
        <TodoView
          objects={objects}
          blobsById={blobsById}
          onSelect={(o) => openObjectById(o.object_id)}
          onSetTodoStatus={handleSetTodoStatus}
          onToggleSubtask={handleToggleSubtask}
          onDeleteTodo={handleSoftDelete}
          onCreate={() => setObjectForm({ initialSpecUrn: SPEC_URNS.TODO })}
          onCreateQuickTodo={handleQuickCreateTodo}
          onGoCapture={() => navigateView('capture')}
        />
      );
    }
    if (paneView === 'objects') {
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <h2 className={`${TYPE_SCALE.pageTitle} text-ink`}>
                全部对象
              </h2>
              <p className={TYPE_SCALE.pageDesc}>
                按 Schema 展示全部字段，支持创建、编辑、软删除与检索索引同步。
              </p>
            </div>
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
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
              新建对象
            </button>
          </div>
          <UnderlineTabBar
            items={objectTabOptions}
            activeId={specFilter}
            onChange={setSpecFilter}
            ariaLabel="按对象类型筛选"
          />

          {filteredObjects.length === 0 ? (
            <div className="rounded-lg border border-line bg-surface py-16 px-6 text-center space-y-2">
              <p className="text-sm font-medium text-ink">暂无对象</p>
              <button
                type="button"
                onClick={() => navigateView('capture')}
                className="text-xs text-accent hover:underline"
              >
                去记录
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredObjects.map((obj) => (
                <ObjectCard
                  key={obj.object_id}
                  obj={obj}
                  blobsById={blobsById}
                  onSelect={(o) => openObjectById(o.object_id)}
                  onSetTodoStatus={handleSetTodoStatus}
                  onToggleSubtask={handleToggleSubtask}
                  onAdvanceIdea={handleAdvanceIdea}
                  onApproveTask={handleApproveTask}
                />
              ))}
            </div>
          )}
        </div>
      );
    }
    const typeSpec = OBJECT_VIEW_SPEC[paneView];
    if (!typeSpec) return null;
    const typeObjects = objects.filter((o) => o.spec_urn === typeSpec);
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className={`${TYPE_SCALE.pageTitle} text-ink`}>
              {getSpecLabel(typeSpec)}
            </h2>
            <p className={TYPE_SCALE.pageDesc}>
              {getSpecLabel(typeSpec)}对象的专属视图，按 Schema 展示全部字段。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setObjectForm({ initialSpecUrn: typeSpec })}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            新建{getSpecLabel(typeSpec)}
          </button>
        </div>

        {typeObjects.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface py-16 px-6 text-center space-y-2">
            <p className="text-sm font-medium text-ink">
              暂无{getSpecLabel(typeSpec)}
            </p>
            <p className="text-xs text-ink-muted">
              点击「新建{getSpecLabel(typeSpec)}」，或去「记录」捕捉一条内容。
            </p>
            <button
              type="button"
              onClick={() => navigateView('capture')}
              className="text-xs text-accent hover:underline"
            >
              去记录
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {typeObjects.map((obj) => (
              <ObjectCard
                key={obj.object_id}
                obj={obj}
                blobsById={blobsById}
                onSelect={(o) => openObjectById(o.object_id)}
                onSetTodoStatus={handleSetTodoStatus}
                onToggleSubtask={handleToggleSubtask}
                onAdvanceIdea={handleAdvanceIdea}
                onApproveTask={handleApproveTask}
              />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      {/* Progressive Responsive Left Sidebar (Desktop Expanded -> Tablet Icon Rail -> Mobile Drawer) */}
      <ProgressiveSidebar
        items={navItems}
        activeId={view}
        onSelect={handleNavSelect}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Contextual Top Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-line bg-surface/95 backdrop-blur-sm px-4 sm:px-6 h-14 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden rounded-md p-2 -ml-2 text-ink-secondary hover:bg-surface-muted hover:text-ink"
            >
              <Menu className="w-5 h-5" />
            </button>
            {selectedObject ? (
              <div className="flex items-center gap-2 text-sm min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedObjectId(null)}
                  className="flex items-center gap-1.5 text-ink-muted hover:text-ink transition-colors font-medium shrink-0"
                >
                  <CurrentNavIcon className="w-4 h-4 text-accent" />
                  <span>{currentNavLabel}</span>
                </button>
                <span className="text-ink-muted/50" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-ink whitespace-nowrap truncate max-w-[200px] sm:max-w-[360px]">
                  {getSpecLabel(selectedObject.spec_urn)} · {getObjectTitle(selectedObject)}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 text-sm min-w-0">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/10 text-accent shrink-0">
                  <CurrentNavIcon className="w-4 h-4" />
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-ink text-[15px] tracking-normal">
                    {currentNavLabel}
                  </span>
                  {view === 'todo' && (
                    <span className="rounded-full bg-accent-soft text-accent px-2 py-0.5 text-xs font-medium tabular-nums">
                      {todoActiveCount > 0 ? `${todoActiveCount} 项待处理` : '全部搞定'}
                    </span>
                  )}
                  {view === 'objects' && (
                    <span className="rounded-full bg-surface-muted text-ink-muted px-2 py-0.5 text-xs font-medium tabular-nums">
                      {objects.length} 个对象
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="rounded-md p-2 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>
        {/* Notice banner for non-capture views */}
        {notice && view !== 'capture' && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`px-4 sm:px-6 py-2 text-xs border-b border-line flex items-center justify-between gap-4 ${
              notice.kind === 'error'
                ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                : 'bg-accent-soft text-accent'
            }`}
          >
            <span className="mx-auto max-w-5xl w-full">{notice.text}</span>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => setNotice(null)}
              className="shrink-0 p-0.5 opacity-80 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Content + Optional Desktop Inspector */}
        <div className="flex-1 flex min-w-0">
          <main
            className={`flex-1 min-w-0 w-full ${
              view === 'capture'
                ? 'flex items-center justify-center px-4 sm:px-6 py-10'
                : isObjectView
                  ? 'px-4 sm:px-6 lg:px-8 py-6'
                  : 'px-4 sm:px-6 lg:px-8 py-6 max-w-4xl mx-auto'
            }`}
          >
            {loading ? (
              <div className="w-full max-w-2xl space-y-4">
                <div className="h-36 rounded-2xl border border-line bg-surface animate-pulse" />
              </div>
            ) : (
              <div className="grid w-full min-w-0">
                {visitedViews.includes('capture') && (
                  <KeepAlivePane
                    active={view === 'capture'}
                    outgoing={outgoingView === 'capture'}
                    className="w-full max-w-2xl mx-auto -mt-12 space-y-3"
                  >
                    {notice && (
                      <div
                        role={notice.kind === 'error' ? 'alert' : 'status'}
                        className={`rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-3 shadow-sm ${
                          notice.kind === 'error'
                            ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-900'
                            : 'bg-surface border border-line text-ink'
                        }`}
                      >
                        <span className="font-medium">{notice.text}</span>
                        <button
                          type="button"
                          aria-label="关闭提示"
                          onClick={() => setNotice(null)}
                          className="shrink-0 p-0.5 text-ink-muted hover:text-ink"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <CaptureComposer
                      active={view === 'capture'}
                      submitting={submitting}
                      autoTriage={aiSettings.auto_triage_on_capture}
                      onSubmit={handleCaptureSubmit}
                    />
                  </KeepAlivePane>
                )}

                {OBJECT_VIEW_LIST.filter((paneView) => visitedViews.includes(paneView)).map(
                  (paneView) => (
                    <KeepAlivePane
                      key={paneView}
                      active={view === paneView}
                      outgoing={outgoingView === paneView}
                      className="w-full min-w-0"
                    >
                      {renderObjectPane(paneView)}
                    </KeepAlivePane>
                  )
                )}

                {visitedViews.includes('search') && (
                  <KeepAlivePane
                    active={view === 'search'}
                    outgoing={outgoingView === 'search'}
                    className="w-full min-w-0"
                  >
                    <SearchView
                      active={view === 'search'}
                      searchDocs={searchDocs}
                      objectsById={objectsById}
                      blobsById={blobsById}
                      onSelectObject={(o) => openObjectById(o.object_id)}
                      onRebuildIndex={handleRebuildIndex}
                    />
                  </KeepAlivePane>
                )}

                {visitedViews.includes('history') && (
                  <KeepAlivePane
                    active={view === 'history'}
                    outgoing={outgoingView === 'history'}
                    className="w-full min-w-0"
                  >
                    <HistoryView
                      rawEntries={rawEntries}
                      processingRuns={processingRuns}
                      syncOps={syncOps}
                      snapshots={snapshots}
                      objectsById={objectsById}
                      reparseBusyId={reparseBusyId}
                      onReparseRaw={handleReparseRaw}
                      onSelectObject={(o) => openObjectById(o.object_id)}
                      onCreateSnapshot={handleCreateSnapshot}
                    />
                  </KeepAlivePane>
                )}

                {visitedViews.includes('settings') && (
                  <KeepAlivePane
                    active={view === 'settings'}
                    outgoing={outgoingView === 'settings'}
                    className="w-full min-w-0"
                  >
                    <SettingsView
                      aiSettings={aiSettings}
                      syncSettings={syncSettings}
                      theme={theme}
                      stats={{
                        objects: objects.length,
                        rawEntries: rawEntries.length,
                        blobs: blobs.length,
                        ops: syncOps.length,
                      }}
                      onSaveAISettings={handleSaveAISettings}
                      onSaveSyncSettings={handleSaveSyncSettings}
                      onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                      onExportJSON={handleExportJSON}
                      onExportMarkdown={handleExportMarkdown}
                      onImportJSON={handleImportJSON}
                      onResetSeed={handleResetSeed}
                    />
                  </KeepAlivePane>
                )}
              </div>
            )}
          </main>


          {/* Desktop right metadata archive (read-only) */}
          {workspaceObject && (
            <div className="hidden xl:block w-[380px] shrink-0 sticky top-14 h-[calc(100vh-3.5rem)]">
              <ObjectMetaPanel
                obj={workspaceObject}
                blobsById={blobsById}
                rawEntries={rawEntries}
                processingRuns={processingRuns}
                relations={relations}
                ops={syncOps}
                onClose={() => setSelectedObjectId(null)}
                onSimulateAIMerge={handleSimulateAIMerge}
                onReparseRaw={handleReparseRaw}
                onSoftDelete={handleSoftDelete}
                onPurge={handlePurge}
                onSelectObjectById={openObjectById}
                onToggleFieldLock={handleToggleFieldLock}
              />
            </div>
          )}
        </div>
      </div>

      {/* Tablet/Mobile metadata archive sheet */}
      {workspaceObject && metaOpen && (
        <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMetaOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-sm h-full">
            <ObjectMetaPanel
              obj={workspaceObject}
              blobsById={blobsById}
              rawEntries={rawEntries}
              processingRuns={processingRuns}
              relations={relations}
              ops={syncOps}
              onClose={() => setMetaOpen(false)}
              onSimulateAIMerge={handleSimulateAIMerge}
              onReparseRaw={handleReparseRaw}
              onSoftDelete={handleSoftDelete}
              onPurge={handlePurge}
              onSelectObjectById={openObjectById}
              onToggleFieldLock={handleToggleFieldLock}
            />
          </div>
        </div>
      )}

      {objectForm && (
        <ObjectFormModal
          initialSpecUrn={objectForm.initialSpecUrn}
          onClose={() => setObjectForm(null)}
          onCreate={handleCreateObject}
        />
      )}

      {routePrompt && (
        <CaptureRoutePrompt
          route={routePrompt.route}
          text={routePrompt.text}
          busy={routePrompt.busy}
          plannedPayload={routePrompt.items[0]?.payload}
          onMerge={(objectId) => resolveRoutePrompt(objectId)}
          onCreate={() => resolveRoutePrompt(null)}
          onDismiss={() => setRoutePrompt(null)}
        />
      )}
    </div>
  );
}
