/**
 * 应用级「整理中」状态仓库（跨页面 / 可恢复）。
 *
 * 背景：提交后的 triage（`handleScopeSubmit`）此前只有一个 App 组件的
 * `submitting` 布尔值，且结果条只渲染在首页 `capture` 视图里 —— 切页后
 * 看不到「正在整理」、结果条被隐藏、30s 倒计时因卸载而重启；刷新页面则
 * 全部客户端状态丢失，服务端残留的 `processing_runs.status='running'`
 * 无人认领。
 *
 * 本模块是**模块级单例仓库**（不绑定任何组件生命周期）：
 * - 发起中的任务在页面切换（capture 卸载）后依然保留在 store 里；
 * - 每个任务逐条记录阶段 / 输入摘要 / rawId / runId / 错误，可并发多条；
 * - 任务镜像到 localStorage（仅摘要，不存正文/附件），刷新后可恢复为
 *   「已中断 · 可重试」；
 * - `reconcileServerRuns` 启动时把服务端 `raw_entries + processing_runs`
 *   里未完成 / 未认领的 run 收敛回任务列表（见 ADR-008 数据面）。
 *
 * 纯状态机部分（不依赖 React / 浏览器 API），单测见 `ingestStore.test.ts`。
 */
import type { ProcessingRun, RawEntry } from '@shiguang/core';
import { randomId } from '../../utils/crypto';

export const INGEST_STORAGE_KEY = 'shiguang_ingest_tasks_v1';
/** 保留的任务条数上限（含失败 / 中断可重试项，最旧的先淘汰）。 */
export const MAX_INGEST_TASKS = 20;
/** 输入摘要长度上限（localStorage 只存摘要，不存原文）。 */
export const MAX_INGEST_PREVIEW_CHARS = 40;

/**
 * 任务阶段：
 * - `saving`：写入原件 / 本地命令处理中；
 * - `triage`：AI 分流整理中（服务端 `processing_runs` 已建 running）；
 * - `error`：整理失败（有 rawId 时可重试）；
 * - `interrupted`：刷新 / 会话中断留下的未完成任务（有 rawId 时可重试）。
 * 成功完成后任务直接从 store 移除（结果由既有 30s 可拒绝结果条承接）。
 */
export type IngestStage = 'saving' | 'triage' | 'error' | 'interrupted';

export interface IngestTask {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** 输入内容摘要（≤40 字）。 */
  preview: string;
  modality: string;
  scopeKind: string;
  stage: IngestStage;
  rawId: string | null;
  runId: string | null;
  error: string | null;
  /** 有 rawId 时可用历史重解析路径重试同一原件。 */
  retryable: boolean;
  /** 来源：本会话提交 / localStorage 恢复 / 服务端未完成 run 恢复。 */
  origin: 'session' | 'storage' | 'server';
}

export interface IngestSnapshot {
  tasks: readonly IngestTask[];
}

export interface IngestStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StartIngestInput {
  preview?: string;
  text?: string;
  modality?: string;
  scopeKind?: string;
  stage?: 'saving' | 'triage';
}

export interface ReconcileInput {
  rawEntries: readonly RawEntry[];
  processingRuns: readonly ProcessingRun[];
  /** 本会话仍在执行中的 run_id（永不判为中断）。 */
  liveRunIds?: ReadonlySet<string>;
}

export interface ReconcileSummary {
  added: number;
  updated: number;
  removed: number;
}

export function isActiveIngestStage(stage: IngestStage): boolean {
  return stage === 'saving' || stage === 'triage';
}

/** 输入摘要：压缩空白 + 截断（附件 / 空文本给兜底文案）。 */
export function makeIngestPreview(text: string, modality = 'text'): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) {
    if (modality === 'image') return '（图片）';
    if (modality === 'audio') return '（语音）';
    if (modality === 'video') return '（视频）';
    if (modality === 'file') return '（文件）';
    return '（无文字内容）';
  }
  return clean.length > MAX_INGEST_PREVIEW_CHARS
    ? `${clean.slice(0, MAX_INGEST_PREVIEW_CHARS - 1)}…`
    : clean;
}

function rawPreview(raw: RawEntry | undefined): string {
  if (!raw) return '（原件已保存）';
  return makeIngestPreview(raw.content_text ?? '', raw.modality);
}

function parseStoredTasks(raw: string | null): IngestTask[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { tasks?: unknown }).tasks)
      ? ((parsed as { tasks: unknown[] }).tasks)
      : [];
  const out: IngestTask[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Partial<IngestTask>;
    if (typeof t.id !== 'string' || !t.id) continue;
    const stage = t.stage as IngestStage;
    if (!['saving', 'triage', 'error', 'interrupted'].includes(stage)) continue;
    const createdAt = typeof t.createdAt === 'number' ? t.createdAt : Date.now();
    out.push({
      id: t.id,
      createdAt,
      updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : createdAt,
      preview: typeof t.preview === 'string' ? t.preview : '（无文字内容）',
      modality: typeof t.modality === 'string' ? t.modality : 'text',
      scopeKind: typeof t.scopeKind === 'string' ? t.scopeKind : 'home',
      stage,
      rawId: typeof t.rawId === 'string' ? t.rawId : null,
      runId: typeof t.runId === 'string' ? t.runId : null,
      error: typeof t.error === 'string' ? t.error : null,
      retryable: Boolean(t.retryable),
      origin: 'storage',
    });
  }
  return out;
}

export interface IngestStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): IngestSnapshot;
  start(input: StartIngestInput): IngestTask;
  update(id: string, patch: Partial<Omit<IngestTask, 'id' | 'createdAt'>>): void;
  /** 成功完成：移出 store（结果由结果条 / toast 承接）。 */
  complete(id: string): void;
  fail(id: string, message: string, options?: { retryable?: boolean; runId?: string }): void;
  /** 重试开始：回到 `triage` 阶段并清掉上次错误。 */
  restart(id: string): void;
  /** 用户手动忽略失败 / 中断项。 */
  dismiss(id: string): void;
  /** 从 localStorage 恢复；仍在进行中的阶段 → `interrupted`（刷新必中断）。 */
  hydrate(): void;
  /** 启动时把服务端未完成 / 未认领的 run 收敛进任务列表（幂等）。 */
  reconcileServerRuns(input: ReconcileInput): ReconcileSummary;
  /** 测试 / 极端重置用：清空内存与持久化。 */
  reset(): void;
}

export function createIngestStore(options?: {
  storage?: IngestStorage | null;
  now?: () => number;
  key?: string;
}): IngestStore {
  const storage = options?.storage ?? null;
  const now = options?.now ?? (() => Date.now());
  const key = options?.key ?? INGEST_STORAGE_KEY;
  const listeners = new Set<() => void>();
  let tasks: IngestTask[] = [];
  let snapshot: IngestSnapshot = { tasks };

  const persist = () => {
    if (!storage) return;
    try {
      const kept = [...tasks]
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(-MAX_INGEST_TASKS);
      storage.setItem(key, JSON.stringify({ version: 1, tasks: kept }));
    } catch {
      // localStorage 不可用 / 超限：状态仍在内存里，不阻断整理流程。
    }
  };

  const emit = () => {
    snapshot = { tasks };
    persist();
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch {
        // 单个订阅者异常不影响其它订阅者。
      }
    }
  };

  const replace = (next: IngestTask[]) => {
    tasks = next;
    emit();
  };

  const capTasks = (next: IngestTask[]): IngestTask[] => {
    if (next.length <= MAX_INGEST_TASKS) return next;
    // 面板显示优先保留最新任务（最旧且非活动项先淘汰）。
    const sorted = [...next].sort((a, b) => a.createdAt - b.createdAt);
    const dropped = sorted.slice(0, next.length - MAX_INGEST_TASKS);
    const droppedIds = new Set(dropped.map((t) => t.id));
    return next.filter((t) => !droppedIds.has(t.id));
  };

  const store: IngestStore = {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
    start(input) {
      const ts = now();
      const task: IngestTask = {
        id: randomId('ing'),
        createdAt: ts,
        updatedAt: ts,
        preview: input.preview ?? makeIngestPreview(input.text ?? '', input.modality ?? 'text'),
        modality: input.modality ?? 'text',
        scopeKind: input.scopeKind ?? 'home',
        stage: input.stage ?? 'saving',
        rawId: null,
        runId: null,
        error: null,
        retryable: false,
        origin: 'session',
      };
      replace(capTasks([...tasks, task]));
      return task;
    },
    update(id, patch) {
      let changed = false;
      const next = tasks.map((task) => {
        if (task.id !== id) return task;
        changed = true;
        return { ...task, ...patch, id: task.id, createdAt: task.createdAt, updatedAt: now() };
      });
      if (changed) replace(next);
    },
    complete(id) {
      if (!tasks.some((task) => task.id === id)) return;
      replace(tasks.filter((task) => task.id !== id));
    },
    fail(id, message, failOptions) {
      let changed = false;
      const next = tasks.map((task) => {
        if (task.id !== id) return task;
        changed = true;
        const retryable = failOptions?.retryable ?? Boolean(task.rawId);
        return {
          ...task,
          stage: 'error' as IngestStage,
          error: message,
          retryable,
          ...(failOptions?.runId ? { runId: failOptions.runId } : {}),
          updatedAt: now(),
        };
      });
      if (changed) replace(next);
    },
    restart(id) {
      let changed = false;
      const next = tasks.map((task) => {
        if (task.id !== id) return task;
        changed = true;
        return { ...task, stage: 'triage' as IngestStage, error: null, updatedAt: now() };
      });
      if (changed) replace(next);
    },
    dismiss(id) {
      if (!tasks.some((task) => task.id === id)) return;
      replace(tasks.filter((task) => task.id !== id));
    },
    hydrate() {
      if (!storage) return;
      let raw: string | null = null;
      try {
        raw = storage.getItem(key);
      } catch {
        raw = null;
      }
      const stored = parseStoredTasks(raw);
      const live = tasks.filter((task) => task.origin === 'session');
      const liveIds = new Set(live.map((task) => task.id));
      const liveRawIds = new Set(live.map((task) => task.rawId).filter(Boolean));
      const recovered: IngestTask[] = [];
      for (const storedTask of stored) {
        if (liveIds.has(storedTask.id)) continue;
        if (storedTask.rawId && liveRawIds.has(storedTask.rawId)) continue;
        if (isActiveIngestStage(storedTask.stage)) {
          // 页面刷新会杀掉发起请求的 fetch 链：未完成 → 已中断，可重试。
          recovered.push({
            ...storedTask,
            stage: 'interrupted',
            error: storedTask.rawId
              ? '页面刷新，整理已中断（可重试同一原件）'
              : '页面刷新，整理已中断（原件未保存，需重新提交）',
            retryable: Boolean(storedTask.rawId),
            origin: 'storage',
          });
        } else {
          recovered.push({
            ...storedTask,
            retryable: storedTask.retryable && Boolean(storedTask.rawId),
            origin: 'storage',
          });
        }
      }
      replace(capTasks([...live, ...recovered]));
    },
    reconcileServerRuns(input) {
      const liveRunIds = input.liveRunIds ?? new Set<string>();
      const rawById = new Map(input.rawEntries.map((raw) => [raw.raw_id, raw] as const));
      const orderedRuns = [...input.processingRuns].sort((a, b) =>
        String(a.created_at).localeCompare(String(b.created_at))
      );
      let next = [...tasks];
      let added = 0;
      let updated = 0;
      let removed = 0;
      const findTask = (run: ProcessingRun): IngestTask | undefined =>
        next.find(
          (task) =>
            (task.runId && task.runId === run.run_id) ||
            (task.rawId && task.rawId === run.raw_id)
        );
      for (const run of orderedRuns) {
        if (liveRunIds.has(run.run_id)) continue;
        const existing = findTask(run);
        const finished = run.status === 'succeeded';
        const failed = run.status === 'failed';
        const unfinished = run.status === 'pending' || run.status === 'running';
        if (finished) {
          // 服务端已成功：本地遗留的中断 / 失败占位不再需要（对象已由 refreshState 读回）。
          if (existing && !isActiveIngestStage(existing.stage)) {
            next = next.filter((task) => task.id !== existing.id);
            removed += 1;
          }
          continue;
        }
        if (failed) {
          const message = run.error_message || 'AI 分流请求失败';
          if (existing) {
            if (isActiveIngestStage(existing.stage)) continue;
            const sameError = existing.stage === 'error' && existing.error === message;
            if (!sameError) {
              next = next.map((task) =>
                task.id === existing.id
                  ? {
                      ...task,
                      stage: 'error' as IngestStage,
                      error: message,
                      runId: run.run_id,
                      rawId: task.rawId ?? run.raw_id,
                      retryable: Boolean(task.rawId ?? run.raw_id),
                      updatedAt: now(),
                    }
                  : task
              );
              updated += 1;
            }
            continue;
          }
          const ts = Date.parse(run.created_at) || now();
          next.push({
            id: randomId('ing'),
            createdAt: ts,
            updatedAt: now(),
            preview: rawPreview(rawById.get(run.raw_id)),
            modality: rawById.get(run.raw_id)?.modality ?? 'text',
            scopeKind: 'home',
            stage: 'error',
            rawId: run.raw_id,
            runId: run.run_id,
            error: message,
            retryable: Boolean(rawById.get(run.raw_id)),
            origin: 'server',
          });
          added += 1;
          continue;
        }
        if (!unfinished) continue;
        if (existing) continue; // 本地已有同 raw / run 的占位（含 hydration 的 interrupted）
        const ts = Date.parse(run.created_at) || now();
        next.push({
          id: randomId('ing'),
          createdAt: ts,
          updatedAt: now(),
          preview: rawPreview(rawById.get(run.raw_id)),
          modality: rawById.get(run.raw_id)?.modality ?? 'text',
          scopeKind: 'home',
          stage: 'interrupted',
          rawId: run.raw_id,
          runId: run.run_id,
          error: '服务端显示仍在整理，但本次会话收不到结果，可重试',
          retryable: Boolean(rawById.get(run.raw_id)),
          origin: 'server',
        });
        added += 1;
      }
      if (added > 0 || updated > 0 || removed > 0) {
        replace(capTasks(next));
      }
      return { added, updated, removed };
    },
    reset() {
      if (storage) {
        try {
          storage.removeItem(key);
        } catch {
          // ignore
        }
      }
      replace([]);
    },
  };
  // 创建即从 localStorage 恢复一次（刷新语义）：未完成项先变「已中断」，
  // 避免在正式 hydrate 之前提交新任务时把旧镜像覆盖丢失。
  if (storage) store.hydrate();
  return store;
}

function defaultStorage(): IngestStorage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 模块级单例：App / 小组件 / 恢复逻辑共用同一份状态（跨页面不卸载）。 */
export const ingestStore: IngestStore = createIngestStore({ storage: defaultStorage() });

/** 中文阶段文案（指示条逐条展示用）。 */
export const INGEST_STAGE_LABELS: Record<IngestStage, string> = {
  saving: '保存原件',
  triage: 'AI 整理中',
  error: '整理失败',
  interrupted: '已中断',
};

/** 折叠态文案（纯函数，便于单测/断言）。 */
export function describeIngestSummary(
  activeCount: number,
  problemCount: number
): { text: string; tone: 'active' | 'problem' } | null {
  if (activeCount > 0 && problemCount > 0) {
    return { text: `正在整理 ${activeCount} 条…另有 ${problemCount} 条未完成`, tone: 'active' };
  }
  if (activeCount > 0) {
    return { text: `正在整理 ${activeCount} 条…`, tone: 'active' };
  }
  if (problemCount > 0) {
    return { text: `${problemCount} 条未完成整理`, tone: 'problem' };
  }
  return null;
}
