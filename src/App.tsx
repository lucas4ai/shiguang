import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Inbox,
  PenLine,
  Search,
  History,
  Settings,
  Menu,
  Sun,
  Moon,
  X,
} from 'lucide-react';
import {
  SPEC_URNS,
  applySyncOp,
  buildIdempotencyKey,
  buildSearchDoc,
  tickHLC,
  validateObjectPayload,
  type AISettings,
  type BlobRecord,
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
} from '@shiguang/core';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  repository,
} from './adapters/indexeddb-repo';
import { ObjectCard } from './components/ObjectCard';
import { ObjectInspector } from './components/ObjectInspector';
import { ProgressiveSidebar, type SidebarNavItem } from './components/ProgressiveSidebar';
import { UnderlineTabBar } from './components/UnderlineTabBar';
import { CaptureComposer, type CaptureSubmitPayload } from './features/CaptureComposer';
import { SearchView } from './features/SearchView';
import { HistoryView } from './features/HistoryView';
import { SettingsView } from './features/SettingsView';
import { randomId } from './utils/crypto';
import {
  bundleToMarkdownArchive,
  getObjectTitle,
  getSpecLabel,
  triggerFileDownload,
} from './utils/format';

type NavView = 'capture' | 'objects' | 'search' | 'history' | 'settings';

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
  { id: 'objects', label: '对象', icon: Inbox },
  { id: 'search', label: '检索', icon: Search },
  { id: 'history', label: '历史', icon: History },
  { id: 'settings', label: '设置', icon: Settings },
];

export default function App() {
  const [view, setView] = useState<NavView>('capture');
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

  const [specFilter, setSpecFilter] = useState<string>('all');
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reparseBusyId, setReparseBusyId] = useState<string | null>(null);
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
      if (savedAI) setAiSettings(savedAI);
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

  const selectedObject = selectedObjectId ? objectsById[selectedObjectId] ?? null : null;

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

  const runAITriageForRaw = useCallback(
    async (raw: RawEntry, attachedBlobs: BlobRecord[], localOnly = false) => {
      const modelTag =
        aiSettings.mode === 'custom_openai' ? aiSettings.model_name || 'custom' : 'gemini-helium';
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

        for (const item of data.items ?? []) {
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

          const hlc = nextClock();
          const now = new Date().toISOString();
          const objectId = randomId('obj');
          const newObj: ShiguangObject = {
            object_id: objectId,
            spec_urn: item.spec_urn,
            schema_version: '1.0.0',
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
        if (createdIds.length > 0) {
          setSelectedObjectId(createdIds[0]);
          showNotice('info', `已完成 AI 分流，生成 ${createdIds.length} 个结构化对象。`);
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
      op_type: opType,
      path,
      merge_hint: 'lww',
      value_json: JSON.stringify(value),
      created_at: now,
    };
    const { object: updated } = applySyncOp(obj, op);
    await repository.putObject(updated);
    await repository.appendOp(op);
    await refreshState();
  };

  const handleToggleTodoDone = async (obj: ShiguangObject) => {
    const nextStatus = obj.payload.status === 'done' ? 'open' : 'done';
    await applyHumanFieldPatch(obj, 'payload.status', nextStatus);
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
    showNotice('info', '已写入 deleted_at 软删除墓碑并移出检索索引。');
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

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === view)?.label ?? '记录';

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      {/* Progressive Responsive Left Sidebar (Desktop Expanded -> Tablet Icon Rail -> Mobile Drawer) */}
      <ProgressiveSidebar
        items={NAV_ITEMS}
        activeId={view}
        onSelect={setView}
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
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="md:hidden font-display font-bold text-ink whitespace-nowrap">
                拾光
              </span>
              <span className="md:hidden text-ink-muted" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-ink whitespace-nowrap truncate">
                {currentNavLabel}
              </span>
              {selectedObject && (
                <>
                  <span className="hidden sm:inline text-ink-muted" aria-hidden="true">
                    /
                  </span>
                  <span className="hidden sm:inline text-ink-muted truncate max-w-[240px]">
                    {getSpecLabel(selectedObject.spec_urn)} · {getObjectTitle(selectedObject)}
                  </span>
                </>
              )}
            </div>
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
        {/* Notice banner */}
        {notice && (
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
                : 'px-4 sm:px-6 lg:px-8 py-6 max-w-4xl mx-auto'
            }`}
          >
            {loading ? (
              <div className="w-full max-w-2xl space-y-4">
                <div className="h-36 rounded-2xl border border-line bg-surface animate-pulse" />
              </div>
            ) : view === 'capture' ? (
              <div key="view-capture" className="sg-view-enter w-full max-w-2xl -mt-12">
                <CaptureComposer
                  submitting={submitting}
                  autoTriage={aiSettings.auto_triage_on_capture}
                  onSubmit={handleCaptureSubmit}
                />
              </div>
            ) : view === 'objects' ? (
              <div key="view-objects" className="sg-view-enter space-y-5">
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
                      onClick={() => setView('capture')}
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
                        selected={selectedObjectId === obj.object_id}
                        onSelect={(o) => setSelectedObjectId(o.object_id)}
                        onToggleTodoDone={handleToggleTodoDone}
                        onToggleSubtask={handleToggleSubtask}
                        onAdvanceIdea={handleAdvanceIdea}
                        onApproveTask={handleApproveTask}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : view === 'search' ? (
              <div key="view-search" className="sg-view-enter">
                <SearchView
                  searchDocs={searchDocs}
                  objectsById={objectsById}
                  blobsById={blobsById}
                  onSelectObject={(o) => setSelectedObjectId(o.object_id)}
                  onRebuildIndex={handleRebuildIndex}
                />
              </div>
            ) : view === 'history' ? (
              <div key="view-history" className="sg-view-enter">
                <HistoryView
                  rawEntries={rawEntries}
                  processingRuns={processingRuns}
                  syncOps={syncOps}
                  snapshots={snapshots}
                  objectsById={objectsById}
                  reparseBusyId={reparseBusyId}
                  onReparseRaw={handleReparseRaw}
                  onSelectObject={(o) => setSelectedObjectId(o.object_id)}
                  onCreateSnapshot={handleCreateSnapshot}
                />
              </div>
            ) : (
              <div key="view-settings" className="sg-view-enter">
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
              </div>
            )}
          </main>

          {/* Desktop Right Inspector */}
          {selectedObject && (
            <div className="hidden xl:block w-[420px] shrink-0 sticky top-14 h-[calc(100vh-3.5rem)]">
              <ObjectInspector
                obj={selectedObject}
                blobsById={blobsById}
                rawEntries={rawEntries}
                processingRuns={processingRuns}
                relations={relations}
                ops={syncOps}
                onClose={() => setSelectedObjectId(null)}
                onUpdateField={applyHumanFieldPatch}
                onSimulateAIMerge={handleSimulateAIMerge}
                onReparseRaw={handleReparseRaw}
                onPromoteIdeaToNote={handlePromoteIdeaToNote}
                onApproveTask={handleApproveTask}
                onSoftDelete={handleSoftDelete}
                onPurge={handlePurge}
                onSelectObjectById={(id) => setSelectedObjectId(id)}
                onToggleFieldLock={handleToggleFieldLock}
              />
            </div>
          )}
        </div>
      </div>

      {/* Tablet/Mobile Inspector Sheet */}
      {selectedObject && (
        <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setSelectedObjectId(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md h-full">
            <ObjectInspector
              obj={selectedObject}
              blobsById={blobsById}
              rawEntries={rawEntries}
              processingRuns={processingRuns}
              relations={relations}
              ops={syncOps}
              onClose={() => setSelectedObjectId(null)}
              onUpdateField={applyHumanFieldPatch}
              onSimulateAIMerge={handleSimulateAIMerge}
              onReparseRaw={handleReparseRaw}
              onPromoteIdeaToNote={handlePromoteIdeaToNote}
              onApproveTask={handleApproveTask}
              onSoftDelete={handleSoftDelete}
              onPurge={handlePurge}
              onSelectObjectById={(id) => setSelectedObjectId(id)}
              onToggleFieldLock={handleToggleFieldLock}
            />
          </div>
        </div>
      )}
    </div>
  );
}
