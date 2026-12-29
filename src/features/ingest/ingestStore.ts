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
/** 最近整理记录（含成功 / 失败耗时）持久化条数上限（排查 / 调优用）。 */
export const MAX_INGEST_HISTORY = 20;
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
  /** 入队时间（= 下方 queuedAt 的兼容别名）。 */
  createdAt: number;
  updatedAt: number;
  /** R18 耗时字段：queued_at / started_at / finished_at / duration_ms（毫秒时间戳 / 毫秒耗时）。 */
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  /** 重试次数（每次 restart +1）。 */
  attempts: number;
  /** 输入内容摘要（≤40 字）。 */
  preview: string;
  modality: string;
  scopeKind: string;
  stage: IngestStage;
  rawId: string | null;
  runId: string | null;
  error: string | null;
  /** 失败原因（与 error 同源，独立字段便于排查统计）。 */
  failureReason: string | null;
  /** 有 rawId 时可用历史重解析路径重试同一原件。 */
  retryable: boolean;
  /** 来源：本会话提交 / localStorage 恢复 / 服务端未完成 run 恢复。 */
  origin: 'session' | 'storage' | 'server';
}

/** R18：一次整理尝试的耗时记录（成功 / 失败都记；持久化最近 N 条，便于排查调优）。 */
export interface IngestHistoryEntry {
  id: string;
  taskId: string;
  preview: string;
  scopeKind: string;
  status: 'done' | 'error';
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number;
  /** finished_at - (started_at ?? queued_at) */
  durationMs: number;
  error: string | null;
}

export interface IngestSnapshot {
  tasks: readonly IngestTask[];
  history: readonly IngestHistoryEntry[];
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

/** 耗时展示：`12.4s` / `1m 05s`（<0.1s 显示 0.0s；无记录显示 `—`）。 */
export function formatIngestDuration(durationMs: number | null | undefined): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return '—';
  if (durationMs < 60_000) return `${(durationMs / 1000).toFixed(1)}s`;
  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/** 面板逐条耗时文案：`整理耗时 12.4s` / `失败 8.1s` / 进行中 `已用 3.0s`。 */
export function describeIngestTaskTiming(
  task: Pick<IngestTask, 'stage' | 'durationMs' | 'startedAt' | 'queuedAt'>,
  now?: number
): string {
  if (isActiveIngestStage(task.stage)) {
    const base = task.startedAt ?? task.queuedAt;
    const elapsed = Math.max(0, (now ?? Date.now()) - base);
    return `已用 ${formatIngestDuration(elapsed)}`;
  }
  // 旧任务 / 刷新中断的任务可能没有耗时记录：不重复显示状态词（阶段标签已展示）。
  if (task.stage === 'error') {
    return task.durationMs == null ? '' : `失败 ${formatIngestDuration(task.durationMs)}`;
  }
  if (task.stage === 'interrupted') {
    return task.durationMs == null ? '' : `中断 ${formatIngestDuration(task.durationMs)}`;
  }
  return task.durationMs == null ? '' : `整理耗时 ${formatIngestDuration(task.durationMs)}`;
}

/** 历史记录行文案：`整理耗时 12.4s` / 失败 `失败 8.1s`。 */
export function describeIngestHistoryTiming(entry: Pick<IngestHistoryEntry, 'status' | 'durationMs'>): string {
  return entry.status === 'error'
    ? `失败 ${formatIngestDuration(entry.durationMs)}`
    : `整理耗时 ${formatIngestDuration(entry.durationMs)}`;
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

function readPersisted(raw: string | null): { tasks: unknown[]; history: unknown[] } {
  if (!raw) return { tasks: [], history: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { tasks: [], history: [] };
  }
  if (Array.isArray(parsed)) return { tasks: parsed, history: [] };
  if (parsed && typeof parsed === 'object') {
    const record = parsed as { tasks?: unknown; history?: unknown };
    return {
      tasks: Array.isArray(record.tasks) ? record.tasks : [],
      history: Array.isArray(record.history) ? record.history : [],
    };
  }
  return { tasks: [], history: [] };
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseStoredTasks(raw: string | null): IngestTask[] {
  return parseStoredTaskList(readPersisted(raw).tasks);
}

function parseStoredTaskList(list: unknown[]): IngestTask[] {
  const out: IngestTask[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Partial<IngestTask>;
    if (typeof t.id !== 'string' || !t.id) continue;
    const stage = t.stage as IngestStage;
    if (!['saving', 'triage', 'error', 'interrupted'].includes(stage)) continue;
    const createdAt = typeof t.createdAt === 'number' ? t.createdAt : Date.now();
    const queuedAt = numberOrNull(t.queuedAt) ?? createdAt;
    const startedAt = numberOrNull(t.startedAt);
    const finishedAt = numberOrNull(t.finishedAt);
    const durationMs =
      numberOrNull(t.durationMs) ??
      (finishedAt !== null ? Math.max(0, finishedAt - (startedAt ?? queuedAt)) : null);
    out.push({
      id: t.id,
      createdAt,
      queuedAt,
      startedAt,
      finishedAt,
      durationMs,
      attempts: typeof t.attempts === 'number' ? t.attempts : 0,
      updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : createdAt,
      preview: typeof t.preview === 'string' ? t.preview : '（无文字内容）',
      modality: typeof t.modality === 'string' ? t.modality : 'text',
      scopeKind: typeof t.scopeKind === 'string' ? t.scopeKind : 'home',
      stage,
      rawId: typeof t.rawId === 'string' ? t.rawId : null,
      runId: typeof t.runId === 'string' ? t.runId : null,
      error: typeof t.error === 'string' ? t.error : null,
      failureReason:
        typeof t.failureReason === 'string'
          ? t.failureReason
          : typeof t.error === 'string'
            ? t.error
            : null,
      retryable: Boolean(t.retryable),
      origin: 'storage',
    });
  }
  return out;
}

function parseStoredHistory(raw: string | null): IngestHistoryEntry[] {
  const list = readPersisted(raw).history;
  const out: IngestHistoryEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const h = item as Partial<IngestHistoryEntry>;
    if (typeof h.id !== 'string' || typeof h.taskId !== 'string') continue;
    if (h.status !== 'done' && h.status !== 'error') continue;
    const finishedAt = numberOrNull(h.finishedAt);
    if (finishedAt === null) continue;
    const queuedAt = numberOrNull(h.queuedAt) ?? finishedAt;
    const startedAt = numberOrNull(h.startedAt);
    const durationMs = numberOrNull(h.durationMs) ?? Math.max(0, finishedAt - (startedAt ?? queuedAt));
    out.push({
      id: h.id,
      taskId: h.taskId,
      preview: typeof h.preview === 'string' ? h.preview : '（无文字内容）',
      scopeKind: typeof h.scopeKind === 'string' ? h.scopeKind : 'home',
      status: h.status,
      queuedAt,
      startedAt,
      finishedAt,
      durationMs,
      error: typeof h.error === 'string' ? h.error : null,
    });
  }
  return out.slice(-MAX_INGEST_HISTORY);
}

export interface IngestStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): IngestSnapshot;
  start(input: StartIngestInput): IngestTask;
  /** 开始执行（记录 started_at）；入队后由执行体调用。 */
  begin(id: string): void;
  update(id: string, patch: Partial<Omit<IngestTask, 'id' | 'createdAt'>>): void;
  /** 成功完成：记录耗时到 history 并移出 tasks（结果由结果条 / toast 承接）。 */
  complete(id: string): void;
  /** 失败：记录 finished_at / duration_ms / failureReason，并写入 history 供排查。 */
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
  let history: IngestHistoryEntry[] = [];
  let snapshot: IngestSnapshot = { tasks, history };

  const persist = () => {
    if (!storage) return;
    try {
      const kept = [...tasks]
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(-MAX_INGEST_TASKS);
      const keptHistory = history.slice(-MAX_INGEST_HISTORY);
      storage.setItem(
        key,
        JSON.stringify({ version: 2, tasks: kept, history: keptHistory })
      );
    } catch {
      // localStorage 不可用 / 超限：状态仍在内存里，不阻断整理流程。
    }
  };

  const emit = () => {
    snapshot = { tasks, history };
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

  const recordHistory = (task: IngestTask, status: 'done' | 'error', finishedAt: number, durationMs: number, error: string | null) => {
    const entry: IngestHistoryEntry = {
      id: randomId('ingh'),
      taskId: task.id,
      preview: task.preview,
      scopeKind: task.scopeKind,
      status,
      queuedAt: task.queuedAt,
      startedAt: task.startedAt,
      finishedAt,
      durationMs,
      error,
    };
    history = [...history, entry].slice(-MAX_INGEST_HISTORY);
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
        queuedAt: ts,
        startedAt: null,
        finishedAt: null,
        durationMs: null,
        attempts: 0,
        preview: input.preview ?? makeIngestPreview(input.text ?? '', input.modality ?? 'text'),
        modality: input.modality ?? 'text',
        scopeKind: input.scopeKind ?? 'home',
        stage: input.stage ?? 'saving',
        rawId: null,
        runId: null,
        error: null,
        failureReason: null,
        retryable: false,
        origin: 'session',
      };
      replace(capTasks([...tasks, task]));
      return task;
    },
    begin(id) {
      const ts = now();
      let changed = false;
      const next = tasks.map((task) => {
        if (task.id !== id) return task;
        changed = true;
        return {
          ...task,
          startedAt: task.startedAt ?? ts,
          finishedAt: null,
          durationMs: null,
          updatedAt: ts,
        };
      });
      if (changed) replace(next);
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
      const task = tasks.find((entry) => entry.id === id);
      if (!task) return;
      const finishedAt = now();
      const base = task.startedAt ?? task.queuedAt;
      const durationMs = Math.max(0, finishedAt - base);
      recordHistory(task, 'done', finishedAt, durationMs, null);
      replace(tasks.filter((entry) => entry.id !== id));
    },
    fail(id, message, failOptions) {
      const ts = now();
      const existing = tasks.find((task) => task.id === id);
      if (!existing) return;
      const retryable = failOptions?.retryable ?? Boolean(existing.rawId);
      const base = existing.startedAt ?? existing.queuedAt;
      const durationMs = Math.max(0, ts - base);
      const failedTask: IngestTask = {
        ...existing,
        stage: 'error' as IngestStage,
        error: message,
        failureReason: message,
        finishedAt: ts,
        durationMs,
        retryable,
        ...(failOptions?.runId ? { runId: failOptions.runId } : {}),
        updatedAt: ts,
      };
      recordHistory(failedTask, 'error', ts, durationMs, message);
      replace(tasks.map((task) => (task.id === id ? failedTask : task)));
    },
    restart(id) {
      const ts = now();
      let changed = false;
      const next = tasks.map((task) => {
        if (task.id !== id) return task;
        changed = true;
        return {
          ...task,
          stage: 'triage' as IngestStage,
          error: null,
          failureReason: null,
          startedAt: ts,
          finishedAt: null,
          durationMs: null,
          attempts: (task.attempts ?? 0) + 1,
          updatedAt: ts,
        };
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
      const storedHistory = parseStoredHistory(raw);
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
      history = [...history, ...storedHistory].slice(-MAX_INGEST_HISTORY);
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
                      failureReason: message,
                      finishedAt: numberOrNull(Date.parse(run.finished_at ?? '')) ?? now(),
                      durationMs:
                        task.durationMs ??
                        Math.max(
                          0,
                          (numberOrNull(Date.parse(run.finished_at ?? '')) ?? now()) -
                            (task.startedAt ?? task.queuedAt)
                        ),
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
          const finishedTs = numberOrNull(Date.parse(run.finished_at ?? '')) ?? now();
          next.push({
            id: randomId('ing'),
            createdAt: ts,
            queuedAt: ts,
            startedAt: ts,
            finishedAt: finishedTs,
            durationMs: Math.max(0, finishedTs - ts),
            attempts: 0,
            updatedAt: now(),
            preview: rawPreview(rawById.get(run.raw_id)),
            modality: rawById.get(run.raw_id)?.modality ?? 'text',
            scopeKind: 'home',
            stage: 'error',
            rawId: run.raw_id,
            runId: run.run_id,
            error: message,
            failureReason: message,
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
          queuedAt: ts,
          startedAt: ts,
          finishedAt: null,
          durationMs: null,
          attempts: 0,
          updatedAt: now(),
          preview: rawPreview(rawById.get(run.raw_id)),
          modality: rawById.get(run.raw_id)?.modality ?? 'text',
          scopeKind: 'home',
          stage: 'interrupted',
          rawId: run.raw_id,
          runId: run.run_id,
          error: '服务端显示仍在整理，但本次会话收不到结果，可重试',
          failureReason: '服务端显示仍在整理，但本次会话收不到结果，可重试',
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
      history = [];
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
