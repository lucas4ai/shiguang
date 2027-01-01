import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ChevronRight,
  Copy,
  DatabaseZap,
  Download,
  RefreshCw,
  Upload,
  RotateCcw,
  Sun,
  Moon,
} from 'lucide-react';
import {
  DEFAULT_EMBEDDING_SETTINGS,
  EMBEDDING_PROVIDER_LABELS,
  listSpecs,
  type AISettings,
  type AiDebugLog,
  type AssistedPreference,
  type DebugLogVerdict,
  type EmbeddingSettings,
  type ExportBundle,
  type PreferenceCandidate,
  type ShiguangObject,
  type SpecDefinition,
  type SyncSettings,
} from '@shiguang/core';
import {
  createSilenceWav,
  embedTexts,
  fetchAIProviders,
  transcribeAudio,
  type AIEngineDescription,
} from '../services/aiClient';
import { formatFullTime } from '../utils/format';
import { CustomObjectPanel } from './custom/CustomObjectPanel';
import { IntentRulePanel } from './custom/IntentRulePanel';
import { AiDebugLogPanel } from './settings/AiDebugLogPanel';
import { PreferenceLearningPanel } from './settings/PreferenceLearningPanel';
import { DailySweepPanel } from './settings/DailySweepPanel';
import { FeedbackPanel } from './settings/FeedbackPanel';
import { OcrPanel } from './ocr/OcrPanel';
import { SemanticIndexPanel } from './settings/SemanticIndexPanel';
import { ExternalServicesPanel } from './settings/ExternalServicesPanel';
import type { IntentRule } from '../utils/intentRules';
import type { DailySweepSummary } from '../utils/dailySweep';
import type { CompletionFeedbackPrefs } from '../utils/completionFeedback';
import type { RepoHealth } from '../adapters/repository';

interface SettingsViewProps {
  aiSettings: AISettings;
  syncSettings: SyncSettings;
  theme: 'light' | 'dark';
  stats: {
    objects: number;
    rawEntries: number;
    blobs: number;
    ops: number;
  };
  deletedObjects: ShiguangObject[];
  semanticRecall: boolean;
  searchPerf: { p95Ms: number | null; lastMs: number | null; samples: number };
  onToggleSemanticRecall: (next: boolean) => void;
  /** 打开独立「回收站」页（P2-9）：设置页只留入口与计数。 */
  onOpenTrash: () => void;
  onSaveAISettings: (next: AISettings) => Promise<void>;
  onSaveSyncSettings: (next: SyncSettings) => Promise<void>;
  onToggleTheme: () => void;
  onExportJSON: () => Promise<void>;
  onExportMarkdown: () => Promise<void>;
  onImportJSON: (bundle: ExportBundle) => Promise<{ objects: number; rawEntries: number; ops: number }>;
  onResetSeed: () => Promise<void>;
  customSpecs: SpecDefinition[];
  /** Live-object count per custom spec urn (delete confirmation copy). */
  customSpecObjectCounts: Record<string, number>;
  onCreateCustomSpec: (spec: SpecDefinition) => Promise<void>;
  onDeleteCustomSpec: (specUrn: string) => Promise<void>;
  /** 意图规则库（ADR-004）：预置 + 自定义，存在 meta `intent_rules`（服务端数据目录）。 */
  intentRules: IntentRule[];
  onSaveIntentRules: (rules: IntentRule[]) => Promise<void>;
  /** AI 调试日志开关（ADR-008）：localStorage + meta `ai_debug_logs_enabled`。 */
  debugLogsEnabled: boolean;
  onToggleDebugLogs: (next: boolean) => void | Promise<void>;
  aiDebugLogs: AiDebugLog[];
  objectsById: Record<string, ShiguangObject>;
  onReloadDebugLogs: () => Promise<void>;
  onDeleteDebugLog: (logId: string) => Promise<void>;
  /** 删除后的撤销窗口（P2-7 ⑤）：把原行写回。 */
  onRestoreDebugLog: (log: AiDebugLog) => Promise<void>;
  onClearDebugLogs: () => Promise<void>;
  onSaveDebugFeedback: (
    logId: string,
    patch: { verdict?: DebugLogVerdict; note?: string }
  ) => Promise<void>;
  onOpenObjectById: (objectId: string) => void;
  /** 偏好学习（ADR-014）：meta `assistant_preferences`，只影响提示词。 */
  assistantPreferences: AssistedPreference[];
  onSaveAssistantPreferences: (next: AssistedPreference[]) => Promise<void>;
  onDistillPreferences: () => Promise<{
    candidates: PreferenceCandidate[];
    considered: number;
    rejected: number;
    provider?: string;
    model?: string;
    source: 'model' | 'offline';
  }>;
  onClusterPreferencesOffline: () => {
    candidates: PreferenceCandidate[];
    considered: number;
    rejected: number;
    source: 'model' | 'offline';
  };
  /** 偏好「依据」跳转：定位并展开某条 AI 调试日志（ADR-014）。 */
  debugLogFocusId: string | null;
  onDebugLogFocusHandled: () => void;
  onDebugLogFocus: (logId: string) => void;
  /** 完成反馈（收尾实现 A）：动效与庆祝 / 提示音开关（集中在设置页一项）。 */
  feedbackPrefs: CompletionFeedbackPrefs;
  onToggleFeedbackMotion: (next: boolean) => void;
  onToggleFeedbackSound: (next: boolean) => void;
  /** 每日结算（ADR-012）：开关 + 上次摘要 + 「立即扫描」。 */
  dailySweepEnabled: boolean;
  dailySweepSummary: DailySweepSummary | null;
  dailySweepBusy: boolean;
  onToggleDailySweep: (next: boolean) => void | Promise<void>;
  onRunDailySweepNow: () => void;
  /** 本地存储与健康（P0-9）：`GET /api/repo/health` 的一行状态。 */
  repoHealth: RepoHealth | null;
  repoHealthLoading: boolean;
  /** 健康接口不可达时的错误文案（非 null 时显示「未连接」）。 */
  repoHealthError: string | null;
  onRefreshRepoHealth: () => void;
  /** 服务端权威派生状态全量重建（空请求体），返回重建后的条目数。 */
  onRebuildDerivedState: () => Promise<number>;
  /** OCR 面板保存为视觉对象后刷新 App 级状态（对象 / 检索索引）。 */
  onOcrObjectSaved?: (obj: ShiguangObject) => void | Promise<void>;
}

export function SettingsView({
  aiSettings,
  syncSettings,
  theme,
  stats,
  deletedObjects,
  semanticRecall,
  searchPerf,
  onToggleSemanticRecall,
  onOpenTrash,
  onSaveAISettings,
  onSaveSyncSettings,
  onToggleTheme,
  onExportJSON,
  onExportMarkdown,
  onImportJSON,
  onResetSeed,
  customSpecs,
  customSpecObjectCounts,
  onCreateCustomSpec,
  onDeleteCustomSpec,
  intentRules,
  onSaveIntentRules,
  feedbackPrefs,
  onToggleFeedbackMotion,
  onToggleFeedbackSound,
  debugLogsEnabled,
  onToggleDebugLogs,
  aiDebugLogs,
  objectsById,
  onReloadDebugLogs,
  onDeleteDebugLog,
  onRestoreDebugLog,
  onClearDebugLogs,
  onSaveDebugFeedback,
  onOpenObjectById,
  assistantPreferences,
  onSaveAssistantPreferences,
  onDistillPreferences,
  onClusterPreferencesOffline,
  debugLogFocusId,
  onDebugLogFocusHandled,
  onDebugLogFocus,
  dailySweepEnabled,
  dailySweepSummary,
  dailySweepBusy,
  onToggleDailySweep,
  onRunDailySweepNow,
  repoHealth,
  repoHealthLoading,
  repoHealthError,
  onRefreshRepoHealth,
  onRebuildDerivedState,
  onOcrObjectSaved,
}: SettingsViewProps) {
  const specs = listSpecs();
  const [aiDraft, setAiDraft] = useState<AISettings>(aiSettings);
  const [embeddingDraft, setEmbeddingDraft] = useState<EmbeddingSettings>(
    aiSettings.embedding ?? DEFAULT_EMBEDDING_SETTINGS
  );
  const [engineStatus, setEngineStatus] = useState<AIEngineDescription | null>(null);
  const [embeddingTest, setEmbeddingTest] = useState<{
    state: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });
  const [asrTest, setAsrTest] = useState<{
    state: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });
  const [syncDraft, setSyncDraft] = useState<SyncSettings>(syncSettings);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  /** 手动重建按钮的忙碌态与结果文案（P0-9）。 */
  const [rebuildState, setRebuildState] = useState<{
    state: 'idle' | 'running' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  /** BlobStore 描述（`local` / `s3 (endpoint=…, bucket=…, prefix=…)`）→ 短标签。 */
  const blobStoreLabel =
    repoHealth?.blob_store === undefined
      ? '—'
      : repoHealth.blob_store === 'local'
        ? 'local（本机数据目录）'
        : repoHealth.blob_store.startsWith('s3')
          ? 's3（远程对象存储）'
          : repoHealth.blob_store;

  /** Item 114（P1-4）：运行状态默认只展示用户可读结论；技术路径 / Blob 后端
      收进折叠的「诊断信息」，并提供一键复制诊断。 */
  const diagnosticsText = [
    '运行状态诊断（拾光）',
    `连接：${
      repoHealthError ? '未连接' : repoHealth === null ? (repoHealthLoading ? '读取中…' : '未连接') : '已连接'
    }`,
    `索引一致性：${
      repoHealth?.derived_consistent === undefined
        ? '—'
        : repoHealth.derived_consistent
          ? '一致'
          : '漂移待自愈'
    }`,
    `自愈：${
      repoHealth?.drift_repaired_count === undefined
        ? '—'
        : `${repoHealth.drift_repaired_count} 次${
            repoHealth.last_drift_repair_at ? ` · ${formatFullTime(repoHealth.last_drift_repair_at)}` : ''
          }`
    }`,
    `重建：${
      repoHealth?.rebuilding === undefined ? '—' : repoHealth.rebuilding ? '重建中' : '空闲'
    }`,
    `Blob：${blobStoreLabel}`,
    `数据目录：${repoHealth?.data_dir ?? '—'}`,
  ].join('\n');
  const copyDiagnostics = async () => {
    try {
      await navigator.clipboard?.writeText(diagnosticsText);
      setFeedback('已复制诊断信息。');
    } catch {
      setFeedback('复制失败：当前环境不允许访问剪贴板。');
    }
  };

  useEffect(() => {
    let active = true;
    fetchAIProviders()
      .then((status) => {
        if (active) setEngineStatus(status);
      })
      .catch(() => {
        if (active) setEngineStatus(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const embeddingProviderOptions = useMemo(() => {
    const options = [
      { id: 'openai_compatible', label: EMBEDDING_PROVIDER_LABELS.openai_compatible },
      { id: 'google', label: EMBEDDING_PROVIDER_LABELS.google },
    ];
    for (const provider of engineStatus?.embedding.providers ?? []) {
      if (!options.some((option) => option.id === provider.id)) {
        options.push({ id: provider.id, label: provider.label });
      }
    }
    return options;
  }, [engineStatus]);

  const handleSaveAI = async () => {
    await onSaveAISettings({ ...aiDraft, embedding: embeddingDraft });
    setFeedback('已保存 AI 路由与 Embedding 适配配置。');
  };

  const handleTestEmbedding = async () => {
    setEmbeddingTest({ state: 'testing', message: '' });
    try {
      const result = await embedTexts(['拾光 · 多模态个人中枢的语义向量探针'], {
        ...embeddingDraft,
        enabled: true,
      });
      setEmbeddingTest({
        state: 'ok',
        message: `${result.provider} · ${result.model} · ${result.dimension} 维 · ${result.latency_ms}ms`,
      });
    } catch (err) {
      setEmbeddingTest({
        state: 'error',
        message: err instanceof Error ? err.message : '向量接口测试失败',
      });
    }
  };

  const handleTestASR = async () => {
    setAsrTest({ state: 'testing', message: '' });
    try {
      const result = await transcribeAudio(createSilenceWav());
      setAsrTest({
        state: 'ok',
        message: `${result.provider} · ${result.model} · ${result.latency_ms}ms${
          result.duration_ms ? ` · 音频 ${(result.duration_ms / 1000).toFixed(1)}s` : ''
        }（静音探针，文本为空属正常）`,
      });
    } catch (err) {
      setAsrTest({
        state: 'error',
        message: err instanceof Error ? err.message : '语音接口测试失败',
      });
    }
  };

  const handleSaveSync = async () => {
    await onSaveSyncSettings(syncDraft);
    setFeedback('已保存本地节点与同步通道配置。');
  };

  /** 「手动重建」：空请求体，走后端权威（P0-9）。 */
  const handleRebuildDerivedState = async () => {
    setRebuildState({ state: 'running', message: '正在重建检索索引…' });
    try {
      const count = await onRebuildDerivedState();
      setRebuildState({
        state: 'ok',
        message: `已重建 ${count} 条检索文档（服务端权威，未使用客户端快照）。`,
      });
    } catch (err) {
      setRebuildState({
        state: 'error',
        message: err instanceof Error ? err.message : '重建失败',
      });
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportBundle;
      if (parsed.format !== 'shiguang-export-v1') {
        setFeedback('导入失败：文件格式不是有效的 shiguang-export-v1 JSON 包。');
        return;
      }
      const res = await onImportJSON(parsed);
      setFeedback(
        `导入完成：已合并 ${res.objects} 个对象、${res.rawEntries} 条原始输入与 ${res.ops} 条操作日志。`
      );
    } catch (err) {
      setFeedback(`导入失败：${err instanceof Error ? err.message : '无法解析 JSON 文件'}`);
    }
  };

  return (
    <div className="sg-section-stack max-w-4xl" data-settings-root>
      <div className="space-y-0.5" data-chrome>
        <h2
          className="sg-large-title text-hero font-semibold text-ink"
          data-mobile-page-title
        >设置</h2>
      </div>

      {feedback && (
        <p
          role="status"
          aria-live="polite"
          data-settings-feedback
          className="text-label text-accent bg-accent-soft rounded-md sg-settings-btn"
        >
          {feedback}
        </p>
      )}

      {/* ============================ 组零：外观 ============================ */}
      <section className="sg-settings-group" data-settings-group="appearance">
        <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
          <h3 className="text-section font-semibold tracking-normal text-ink">外观</h3>
        </div>
        <section className="rounded-lg border border-line bg-surface sg-settings-card" data-settings-theme>
          <div className="sg-settings-row">
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-title font-semibold text-ink">主题</h3>
              <p className="text-meta text-ink-muted">当前：{theme === 'dark' ? '深色' : '浅色'}主题</p>
            </div>
            <button
              type="button"
              data-settings-theme-toggle
              onClick={onToggleTheme}
              className="sg-settings-btn inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
              {theme === 'dark' ? '浅色' : '深色'}
            </button>
          </div>
        </section>
      </section>

      {/* ============================ 组一：数据 ============================ */}
      <section className="sg-settings-group" data-settings-group="data">
        <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
          <h3 className="text-section font-semibold tracking-normal text-ink">数据</h3>
        </div>

        <section className="rounded-lg border border-line bg-surface sg-settings-card">
          <div className="sg-settings-row flex-wrap items-start">
            <div className="min-w-0 space-y-0.5">
              <h3 className="text-title font-semibold text-ink">数据与存储</h3>
              <p className="text-meta text-ink-muted tabular-nums">
                {stats.objects} 对象 · {stats.rawEntries} 原始输入 · {stats.blobs} 附件 · {stats.ops} 日志
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2" data-settings-actions>
            <button
              type="button"
              onClick={onExportJSON}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md bg-accent-solid text-label font-medium text-white transition-colors hover:bg-accent-hover"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              导出 JSON
            </button>
            <button
              type="button"
              onClick={onExportMarkdown}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              导出 Markdown
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                handleImportFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              导入 JSON
            </button>
          </div>

          <div
            className="sg-settings-row border-t border-line pt-2"
            data-settings-trash
          >
            <button
              type="button"
              data-settings-trash-open
              onClick={onOpenTrash}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              回收站
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-surface-muted px-1.5 tabular-nums text-ink-muted">
                {deletedObjects.length}
              </span>
            </button>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="sg-settings-btn inline-flex items-center gap-1.5 rounded text-label font-medium text-ink-muted transition-colors hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 dark:hover:text-red-400"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                重置示例数据
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-meta">
                <span className="text-red-600 dark:text-red-400">清空全部记录？</span>
                <button
                  type="button"
                  onClick={async () => {
                    await onResetSeed();
                    setConfirmReset(false);
                    setFeedback('已重置为初始示例数据。');
                  }}
                  className="sg-settings-btn inline-flex items-center rounded-md bg-red-600 text-label font-medium text-white hover:bg-red-700"
                >
                  确认重置
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="sg-settings-btn inline-flex items-center rounded-md text-label font-medium text-ink-muted hover:text-ink"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </section>

        <section
          className="rounded-lg border border-line bg-surface sg-settings-card"
          data-repo-health
        >
          <div className="sg-settings-row">
            <h3 className="text-title font-semibold text-ink">运行状态</h3>
            <button
              type="button"
              onClick={onRefreshRepoHealth}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              刷新
            </button>
          </div>

          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-meta sm:grid-cols-2" role="status" aria-live="polite">
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
              <dt className="text-ink-muted">连接</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealthError
                  ? '未连接'
                  : repoHealth === null
                    ? repoHealthLoading
                      ? '读取中…'
                      : '未连接'
                    : '已连接'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
              <dt className="text-ink-muted">索引一致性</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealth?.derived_consistent === undefined
                  ? '—'
                  : repoHealth.derived_consistent
                    ? '一致'
                    : '漂移待自愈'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
              <dt className="text-ink-muted">自愈</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealth?.drift_repaired_count === undefined
                  ? '—'
                  : `${repoHealth.drift_repaired_count} 次`}
                {repoHealth?.last_drift_repair_at
                  ? ` · ${formatFullTime(repoHealth.last_drift_repair_at)}`
                  : ''}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
              <dt className="text-ink-muted">重建</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealth?.rebuilding === undefined
                  ? '—'
                  : repoHealth.rebuilding
                    ? '重建中'
                    : '空闲'}
              </dd>
            </div>
          </dl>

          {/* Item 114（P1-4）：内部实现（Blob 后端 / 数据目录绝对路径）默认收起。 */}
          <details className="group" data-repo-diagnostics>
            <summary className="flex cursor-pointer list-none items-center gap-1 text-meta text-ink-muted marker:content-none">
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              诊断信息
            </summary>
            <dl className="mt-1.5 grid grid-cols-1 gap-x-6 gap-y-2 text-meta sm:grid-cols-2">
              <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
                <dt className="text-ink-muted">Blob</dt>
                <dd className="font-medium tabular-nums text-ink">{blobStoreLabel}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
                <dt className="shrink-0 text-ink-muted">数据目录</dt>
                <dd
                  className="max-w-[60%] truncate font-mono text-meta text-ink"
                  title={repoHealth?.data_dir ?? ''}
                >
                  {repoHealth?.data_dir ?? '—'}
                </dd>
              </div>
            </dl>
          </details>

          <div className="flex flex-wrap items-center gap-2" data-settings-actions>
            <button
              type="button"
              onClick={() => void handleRebuildDerivedState()}
              disabled={rebuildState.state === 'running'}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-60"
            >
              <DatabaseZap className="h-3.5 w-3.5" aria-hidden="true" />
              {rebuildState.state === 'running' ? '重建中…' : '重建检索索引'}
            </button>
            <button
              type="button"
              data-settings-copy-diagnostics
              onClick={() => void copyDiagnostics()}
              className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              复制诊断信息
            </button>
            {rebuildState.message && (
              <span
                className={`text-meta ${
                  rebuildState.state === 'error' ? 'text-red-600 dark:text-red-400' : 'text-ink-muted'
                }`}
              >
                {rebuildState.message}
              </span>
            )}
            {repoHealthError && (
              <span className="text-label text-red-600 dark:text-red-400">{repoHealthError}</span>
            )}
          </div>
        </section>
      </section>

      {/* ============================ 组二：自动化 ============================ */}
      <section className="sg-settings-group" data-settings-group="automation">
        <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
          <h3 className="text-section font-semibold tracking-normal text-ink">自动化</h3>
        </div>

        <DailySweepPanel
          enabled={dailySweepEnabled}
          onToggleEnabled={onToggleDailySweep}
          summary={dailySweepSummary}
          busy={dailySweepBusy}
          onRunNow={onRunDailySweepNow}
        />

        <FeedbackPanel
          prefs={feedbackPrefs}
          onToggleMotion={onToggleFeedbackMotion}
          onToggleSound={onToggleFeedbackSound}
        />
      </section>

      {/* ============================ 高级（折叠） ============================ */}
      <section className="sg-settings-group" data-settings-group="advanced">
        <details className="group" data-settings-advanced>
          <summary className="flex cursor-pointer select-none items-center justify-between gap-2 border-b border-line pb-2 marker:content-none">
            <span className="flex items-center gap-1.5 text-title font-semibold tracking-normal text-ink">
              <ChevronRight
                className="h-3.5 w-3.5 text-ink-muted transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              高级
            </span>
          </summary>

          <div className="sg-settings-group pt-2">
            {/* Item 114（P1-4）：开发者面板按主题分组，默认折叠（搜索 / AI 引擎与调试 / 意图规则 / 同步 / 自定义对象）。 */}
            <AdvancedGroup id="search" title="搜索与检索">
            <section className="rounded-lg border border-line bg-surface sg-settings-card">
              <h3 className="text-title font-semibold text-ink">检索与语义召回</h3>
              <SemanticIndexPanel />
              <label className="inline-flex cursor-pointer select-none items-center gap-2 text-meta text-ink">
                <input
                  type="checkbox"
                  checked={semanticRecall}
                  onChange={(e) => onToggleSemanticRecall(e.target.checked)}
                  className="h-4 w-4 accent-[var(--sg-accent)]"
                />
                <span>浏览器端语义召回（实验）</span>
              </label>
              <p className="text-meta text-ink-muted tabular-nums">
                最近检索：{searchPerf.samples} 次 · p95{' '}
                {searchPerf.p95Ms === null ? '—' : `${searchPerf.p95Ms.toFixed(2)}ms`} · 最近{' '}
                {searchPerf.lastMs === null ? '—' : `${searchPerf.lastMs.toFixed(2)}ms`}
              </p>
            </section>

            <section className="sg-settings-group" data-settings-services>
              <ExternalServicesPanel />
              <OcrPanel
                deviceId={syncSettings.device_id}
                onSaved={onOcrObjectSaved}
              />
            </section>
            </AdvancedGroup>

            <AdvancedGroup id="ai" title="AI 引擎与调试">
            <AiDebugLogPanel
              enabled={debugLogsEnabled}
              onToggleEnabled={onToggleDebugLogs}
              logs={aiDebugLogs}
              objectsById={objectsById}
              onReload={onReloadDebugLogs}
              onDeleteLog={onDeleteDebugLog}
              onRestoreLog={onRestoreDebugLog}
              onClearLogs={onClearDebugLogs}
              onSaveFeedback={onSaveDebugFeedback}
              onSelectObject={onOpenObjectById}
              focusLogId={debugLogFocusId}
              onFocusHandled={onDebugLogFocusHandled}
            />

            <PreferenceLearningPanel
              preferences={assistantPreferences}
              onSavePreferences={onSaveAssistantPreferences}
              aiDebugLogs={aiDebugLogs}
              onDistill={onDistillPreferences}
              onClusterOffline={onClusterPreferencesOffline}
              onOpenDebugLog={(logId) => onDebugLogFocus(logId)}
            />

            <section className="rounded-lg border border-line bg-surface sg-settings-card">
              <h3 className="text-title font-semibold text-ink">AI 引擎（BYO-AI）</h3>

              <div className="flex w-fit items-center gap-1 rounded-lg bg-surface-muted p-1">
                <button
                  type="button"
                  onClick={() => setAiDraft({ ...aiDraft, mode: 'builtin', provider_label: '内置云端 AI' })}
                  className={`sg-settings-btn rounded-md text-label font-medium transition-colors ${
                    aiDraft.mode === 'builtin'
                      ? 'border border-line bg-surface text-ink'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  内置服务端 AI
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setAiDraft({ ...aiDraft, mode: 'custom_openai', provider_label: 'OpenAI 兼容节点' })
                  }
                  className={`sg-settings-btn rounded-md text-label font-medium transition-colors ${
                    aiDraft.mode === 'custom_openai'
                      ? 'border border-line bg-surface text-ink'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  自定义 OpenAI 兼容
                </button>
              </div>

              {aiDraft.mode === 'custom_openai' && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="byo-base-url" className="sg-field-label">
                      Base URL
                    </label>
                    <input
                      id="byo-base-url"
                      type="url"
                      value={aiDraft.base_url}
                      onChange={(e) => setAiDraft({ ...aiDraft, base_url: e.target.value })}
                      placeholder="https://llm-api.fuxinsoft.cn/v1"
                      className="sg-settings-input sg-settings-field font-mono text-ink"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="byo-model" className="sg-field-label">
                      模型名称
                    </label>
                    <input
                      id="byo-model"
                      type="text"
                      value={aiDraft.model_name}
                      onChange={(e) => setAiDraft({ ...aiDraft, model_name: e.target.value })}
                      placeholder="glm-5.x-fx"
                      className="sg-settings-input sg-settings-field font-mono text-ink"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <label htmlFor="prompt-version" className="sg-field-label">
                      提示词版本标签
                    </label>
                    <input
                      id="prompt-version"
                      type="text"
                      value={aiDraft.prompt_version}
                      onChange={(e) => setAiDraft({ ...aiDraft, prompt_version: e.target.value })}
                      className="sg-settings-input sg-settings-field w-40 font-mono text-ink"
                    />
                  </div>
                  <label className="flex cursor-pointer select-none items-center gap-2 pb-1 text-meta text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={aiDraft.auto_triage_on_capture}
                      onChange={(e) =>
                        setAiDraft({ ...aiDraft, auto_triage_on_capture: e.target.checked })
                      }
                      className="rounded border-line-strong text-accent focus:ring-accent"
                    />
                    <span>记录时自动 AI 分流</span>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleSaveAI}
                  className="sg-settings-btn rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
                >
                  保存 AI 配置
                </button>
              </div>
            </section>

            <section className="rounded-lg border border-line bg-surface sg-settings-card">
              <div className="sg-settings-row">
                <h3 className="text-title font-semibold text-ink">Embedding 引擎</h3>
                <label className="flex cursor-pointer select-none items-center gap-2 text-meta text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={embeddingDraft.enabled}
                    onChange={(e) => setEmbeddingDraft({ ...embeddingDraft, enabled: e.target.checked })}
                    className="rounded border-line-strong text-accent focus:ring-accent"
                  />
                  <span>启用向量引擎</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="embedding-provider" className="sg-field-label">
                    适配器
                  </label>
                  <select
                    id="embedding-provider"
                    value={embeddingDraft.provider}
                    onChange={(e) => {
                      const provider = e.target.value;
                      setEmbeddingDraft({
                        ...embeddingDraft,
                        provider,
                        provider_label: EMBEDDING_PROVIDER_LABELS[provider] ?? provider,
                        ...(provider === 'google'
                          ? { model_name: 'gemini-embedding-2', dimension: 3072 }
                          : {
                              model_name: 'wemm-embedding-omni-0.9b',
                              base_url: embeddingDraft.base_url || 'http://localhost:7860/v1',
                              dimension: 1024,
                            }),
                      });
                    }}
                    className="sg-settings-input sg-settings-field text-ink"
                  >
                    {embeddingProviderOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="embedding-model" className="sg-field-label">
                    模型名称
                  </label>
                  <input
                    id="embedding-model"
                    type="text"
                    value={embeddingDraft.model_name}
                    onChange={(e) => setEmbeddingDraft({ ...embeddingDraft, model_name: e.target.value })}
                    placeholder={embeddingDraft.provider === 'google' ? 'gemini-embedding-2' : 'wemm-embedding-omni-0.9b'}
                    className="sg-settings-input sg-settings-field font-mono text-ink"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="embedding-base-url" className="sg-field-label">
                    Base URL
                  </label>
                  <input
                    id="embedding-base-url"
                    type="url"
                    value={embeddingDraft.base_url}
                    onChange={(e) => setEmbeddingDraft({ ...embeddingDraft, base_url: e.target.value })}
                    disabled={embeddingDraft.provider === 'google'}
                    placeholder="http://localhost:7860/v1"
                    className="sg-settings-input sg-settings-field font-mono text-ink disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="embedding-dimension" className="sg-field-label">
                    向量维度（0 = 端点默认）
                  </label>
                  <input
                    id="embedding-dimension"
                    type="number"
                    min={0}
                    value={embeddingDraft.dimension}
                    onChange={(e) =>
                      setEmbeddingDraft({ ...embeddingDraft, dimension: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="sg-settings-input sg-settings-field font-mono text-ink"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleTestEmbedding}
                  disabled={embeddingTest.state === 'testing' || !embeddingDraft.enabled}
                  className="sg-settings-btn rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
                >
                  {embeddingTest.state === 'testing' ? '测试中…' : '测试向量接口'}
                </button>
                {embeddingTest.message && (
                  <span
                    role={embeddingTest.state === 'error' ? 'alert' : 'status'}
                    aria-live={embeddingTest.state === 'error' ? 'assertive' : 'polite'}
                    className={`text-meta ${
                      embeddingTest.state === 'error' ? 'text-red-600 dark:text-red-400' : 'text-ink-muted'
                    }`}
                  >
                    {embeddingTest.message}
                  </span>
                )}
              </div>

              {engineStatus && (
                <p className="text-meta text-ink-muted">
                  服务端默认 {engineStatus.embedding.default_provider} · 当前生效{' '}
                  {engineStatus.embedding.active_provider ?? '未配置'}
                  {engineStatus.embedding.providers.map(
                    (provider) =>
                      ` · ${provider.label}${provider.configured ? ' 可用' : ' 未配置'}${
                        provider.key_source === 'loopback' ? '（本机免密钥）' : ''
                      }`
                  )}
                </p>
              )}
            </section>

            <section className="rounded-lg border border-line bg-surface sg-settings-card">
              <h3 className="text-title font-semibold text-ink">语音转文字（ASR）</h3>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleTestASR}
                  disabled={asrTest.state === 'testing'}
                  className="sg-settings-btn rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
                >
                  {asrTest.state === 'testing' ? '测试中…' : '测试语音接口'}
                </button>
                {asrTest.message && (
                  <span
                    role={asrTest.state === 'error' ? 'alert' : 'status'}
                    aria-live={asrTest.state === 'error' ? 'assertive' : 'polite'}
                    className={`text-meta ${
                      asrTest.state === 'error' ? 'text-red-600 dark:text-red-400' : 'text-ink-muted'
                    }`}
                  >
                    {asrTest.message}
                  </span>
                )}
              </div>

              {engineStatus?.asr && (
                <p className="text-meta text-ink-muted">
                  服务端默认 {engineStatus.asr.default_provider} · 当前生效{' '}
                  {engineStatus.asr.active_provider ?? '未配置'}
                  {engineStatus.asr.providers.map(
                    (provider) =>
                      ` · ${provider.label}${provider.configured ? ' 可用' : ' 未配置'}${
                        provider.key_source === 'loopback' ? '（本机免密钥）' : ''
                      }`
                  )}
                </p>
              )}
            </section>
            </AdvancedGroup>

            <AdvancedGroup id="intent-rules" title="意图规则">
              <IntentRulePanel rules={intentRules} onSave={onSaveIntentRules} />
            </AdvancedGroup>

            <AdvancedGroup id="sync" title="同步与设备">
            <p data-sync-channel className="text-meta text-ink-muted">
              多端同步：未实现（共享同一服务端数据）
            </p>

            <section className="rounded-lg border border-line bg-surface sg-settings-card">
              <label htmlFor="device-id" className="sg-field-label">
                设备标识
              </label>
              <input
                id="device-id"
                type="text"
                value={syncDraft.device_id}
                onChange={(e) => setSyncDraft({ ...syncDraft, device_id: e.target.value })}
                className="sg-settings-input sg-settings-field max-w-sm font-mono text-ink"
              />
              <div className="flex justify-end" data-settings-actions>
                <button
                  type="button"
                  onClick={handleSaveSync}
                  className="sg-settings-btn rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted"
                >
                  保存节点名
                </button>
              </div>
            </section>
            </AdvancedGroup>

            <AdvancedGroup id="custom" title="自定义对象">
            <CustomObjectPanel
              customSpecs={customSpecs}
              existingSpecUrns={specs.map((spec) => spec.spec_urn)}
              objectCounts={customSpecObjectCounts}
              onCreateCustomSpec={onCreateCustomSpec}
              onDeleteCustomSpec={onDeleteCustomSpec}
            />

            <section className="rounded-lg border border-line bg-surface sg-settings-card" data-spec-browser>
              <h3 className="text-title font-semibold text-ink">对象规范</h3>
              <ul className="flex flex-wrap gap-1.5">
                {specs.map((spec) => (
                  <li
                    key={spec.spec_urn}
                    title={spec.description}
                    className="rounded-md bg-surface-muted px-2 py-1 text-label font-medium text-ink-secondary"
                  >
                    {spec.title}
                  </li>
                ))}
              </ul>
            </section>
            </AdvancedGroup>
          </div>
        </details>
      </section>
    </div>
  );
}

/** Item 114：高级区内的折叠分组（默认折叠；标题 + 箭头，嵌套于「高级」details 内）。 */
function AdvancedGroup({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-lg border border-line bg-surface" data-advanced-group={id}>
      <summary className="flex cursor-pointer select-none list-none items-center gap-1.5 px-3 py-2 text-title font-semibold text-ink marker:content-none">
        <ChevronRight
          className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        {title}
      </summary>
      <div className="sg-settings-group border-t border-line p-3">{children}</div>
    </details>
  );
}
