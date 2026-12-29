import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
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

  const googleKeySource =
    engineStatus?.embedding.providers.find((provider) => provider.id === 'google')?.key_source ??
    engineStatus?.chat.providers.find((provider) => provider.id === 'gemini')?.key_source;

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
          className="sg-large-title text-display font-semibold tracking-tight text-ink sm:text-display"
          data-mobile-page-title
          title="数据（导出 / 导入 · 主题 · 软删恢复）· 自动化（每日结算 · 提醒）· 高级（折叠）。日常只需要第一组，其余默认收起。"
        >设置</h2>
        <p className="text-meta text-ink-secondary">数据 · 自动化 · 高级，日常只需第一组。</p>
      </div>

      {feedback && (
        <p
          role="status"
          aria-live="polite"
          data-settings-feedback
          className="text-meta text-accent bg-accent-soft rounded-md px-3.5 py-2"
        >
          {feedback}
        </p>
      )}

      {/* ============================ 组一：数据 ============================
          导出 / 导入 · 主题 · 软删恢复（+ 数据健康与检索开关，都是「本地数据」范畴）。
          只删「预留未实现 / 零使用」的项，已实现功能一律保留（只是搬进这一组）。 */}
      <section className="space-y-2.5" data-settings-group="data">
        <div className="flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
          <h3 className="text-title font-semibold tracking-wide text-ink">数据</h3>
        </div>

        {/* Data sovereignty & Export */}
        <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-title font-semibold text-ink">本地存储与无损导出</h3>
              <p className="text-meta text-ink-muted tabular-nums">
                当前数据目录（服务端）：{stats.objects} 个对象 · {stats.rawEntries} 条原始输入 · {stats.blobs} 个内容寻址附件 · {stats.ops} 条 OpLog
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? '切换为浅色' : '切换为深色'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onExportJSON}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              导出 JSON 全量包
            </button>
            <button
              type="button"
              onClick={onExportMarkdown}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              导出 Markdown 归档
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
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              导入 JSON 包
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="ml-auto inline-flex min-h-6 items-center gap-1.5 rounded text-meta text-ink-muted hover:text-red-600 dark:hover:text-red-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置示例数据
              </button>
            ) : (
              <div className="ml-auto flex items-center gap-2 text-meta">
                <span className="text-red-600 dark:text-red-400">
                  将清空全部记录（服务端数据目录 / 浏览器本地库）并重新加载示例
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await onResetSeed();
                    setConfirmReset(false);
                    setFeedback('已重置为初始示例数据。');
                  }}
                  className="inline-flex min-h-6 items-center rounded bg-red-600 px-2.5 py-1 text-white font-medium hover:bg-red-700"
                >
                  确认重置
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="inline-flex min-h-6 items-center rounded text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  取消
                </button>
              </div>
            )}
          </div>

          {/* 软删除恢复（P2-9）：从设置页搬进独立「回收站」页——设置页只留入口与计数，
              不再把整张墓碑长列表塞进设置。 */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3"
            data-settings-trash
          >
            <p className="text-meta text-ink-muted tabular-nums">
              回收站：{deletedObjects.length} 条软删除墓碑 · 30 天内可恢复
            </p>
            <button
              type="button"
              data-settings-trash-open
              onClick={onOpenTrash}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              打开回收站
            </button>
          </div>
        </section>

        {/* 动效与庆祝（收尾实现 A）：所有完成反馈动效开关集中在这一项里。 */}
        <FeedbackPanel
          prefs={feedbackPrefs}
          onToggleMotion={onToggleFeedbackMotion}
          onToggleSound={onToggleFeedbackSound}
        />

        {/* 本地存储与健康（P0-9）：一次接入清掉 E4（漂移自愈指标）/ E5（重建中）/ E7（BlobStore）。
            服务端 `/api/repo/health` 是权威读者；前端只展示，不在本地推断一致性。 */}
        <section
          className="rounded-lg border border-line bg-surface sg-card-pad space-y-3"
          data-repo-health
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-title font-semibold text-ink">本地存储与健康</h3>
              <p className="text-meta text-ink-muted leading-relaxed">
                数据落在服务端数据目录（<code className="font-mono">SHIGUANG_DATA_DIR</code>），
                检索派生索引（search_docs / 倒排 / 文档分词）由服务端维护与自愈。
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshRepoHealth}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              刷新状态
            </button>
          </div>

          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-meta sm:grid-cols-2" role="status" aria-live="polite">
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-ink-muted">连接</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealthError
                  ? '未连接（健康接口不可达）'
                  : repoHealth === null
                    ? repoHealthLoading
                      ? '读取中…'
                      : '未连接'
                    : '已连接'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-ink-muted">派生索引一致性</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealth?.derived_consistent === undefined
                  ? '—'
                  : repoHealth.derived_consistent
                    ? '一致'
                    : '存在漂移（等待自愈）'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-ink-muted">已自愈</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealth?.drift_repaired_count === undefined
                  ? '—'
                  : `${repoHealth.drift_repaired_count} 次`}
                {repoHealth?.last_drift_repair_at
                  ? ` · 最近 ${formatFullTime(repoHealth.last_drift_repair_at)}`
                  : ''}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-ink-muted">索引重建</dt>
              <dd className="font-medium tabular-nums text-ink">
                {repoHealth?.rebuilding === undefined
                  ? '—'
                  : repoHealth.rebuilding
                    ? '正在后台重建（期间搜索结果可能为空）'
                    : '空闲'}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-ink-muted">Blob 存储</dt>
              <dd className="font-medium tabular-nums text-ink">{blobStoreLabel}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-ink-muted">数据目录</dt>
              <dd className="max-w-[60%] truncate font-mono text-meta text-ink" title={repoHealth?.data_dir ?? ''}>
                {repoHealth?.data_dir ?? '—'}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleRebuildDerivedState()}
              disabled={rebuildState.state === 'running'}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-60"
            >
              <DatabaseZap className="h-3.5 w-3.5" aria-hidden="true" />
              {rebuildState.state === 'running' ? '重建中…' : '手动重建检索索引'}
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
              <span className="text-meta text-red-600 dark:text-red-400">{repoHealthError}</span>
            )}
          </div>

          <p className="text-meta text-ink-muted leading-relaxed">
            手动重建走后端权威：空请求体、服务端用自己的 objects 全量重建，
            不使用浏览器快照（多端场景不会用陈旧快照覆盖索引）。
          </p>
        </section>

        <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-3">
          <div className="space-y-0.5">
            <h3 className="text-title font-semibold text-ink">检索与语义召回</h3>
            <p className="text-meta text-ink-muted leading-relaxed">
              默认是「关键词倒排 + 语义向量」混合检索：服务端按当前生效的 embedding
              provider（优先本地 <code className="font-mono text-meta">AI_EMBEDDING_*</code>，未配置时回退
              SiliconFlow <code className="font-mono text-meta">BAAI/bge-m3</code>）
              对对象（标题 + 摘要 + 标签 + 正文）建向量索引，查询时向量召回 + 关键词召回用 RRF
              融合；对象新建/修改时增量更新、删除时清理，启动时自动回填。向量服务不可用时
              自动退回关键词检索并在检索页提示。
            </p>
          </div>
          <SemanticIndexPanel />
          <label className="inline-flex items-center gap-2 text-meta text-ink cursor-pointer select-none">
            <input
              type="checkbox"
              checked={semanticRecall}
              onChange={(e) => onToggleSemanticRecall(e.target.checked)}
              className="h-4 w-4 accent-[var(--sg-accent)]"
            />
            <span>浏览器端语义召回（IndexedDB 模式，实验）</span>
            <span className="text-meta text-ink-muted">仅本地逃生阀生效 · 本地偏好</span>
          </label>
          <p className="text-meta text-ink-muted tabular-nums">
            最近检索：{searchPerf.samples} 次采样 · p95{' '}
            {searchPerf.p95Ms === null ? '—' : `${searchPerf.p95Ms.toFixed(2)}ms`} · 最近一次{' '}
            {searchPerf.lastMs === null ? '—' : `${searchPerf.lastMs.toFixed(2)}ms`}
          </p>
      </section>
      </section>

      {/* ============================ 组二：自动化 ============================
          每日结算开关 + 上次摘要 · 提醒说明。都是「不用你点、系统自己该做的事」，
          这一组不做配置面板细分，只放开关和状态。 */}
      <section className="space-y-2.5" data-settings-group="automation">
        <div className="flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
          <h3 className="text-title font-semibold tracking-wide text-ink">自动化</h3>
        </div>

        {/* 每日结算（ADR-012）：一天一次的时间状态推进，开关 + 上次摘要 + 立即扫描。 */}
        <DailySweepPanel
          enabled={dailySweepEnabled}
          onToggleEnabled={onToggleDailySweep}
          summary={dailySweepSummary}
          busy={dailySweepBusy}
          onRunNow={onRunDailySweepNow}
        />

        {/* 到点提醒说明：客户端 pass 已实现，有意不做后台定时器（P0-12 口径）。 */}
        <section
          className="rounded-lg border border-line bg-surface sg-card-pad space-y-2"
          data-reminder-notes
        >
          <h3 className="text-title font-semibold text-ink">到点提醒</h3>
          <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
            页面开着时每分钟检查一次 <code className="font-mono">reminder_at</code>：
            到点弹一条只读提醒（可「查看」跳到对象），不会自动改对象、不会自动导航。
            浏览器关掉就不响——<strong className="font-medium text-ink-secondary">有意不做后台常驻定时器</strong>，
            也不申请系统通知权限。
          </p>
          <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
            点了「知道了」就写 ack，同一条不会重复响；切回标签页会立刻补跑一次。
          </p>
        </section>
      </section>

      {/* ============================ 组三：外部服务 ============================
          OCR 图片识字 +（下方）外部服务健康检查。都是「依赖外部能力」的次级信息，
          样式克制：不抢数据库/自动化两组的铳点。 */}
      <section className="space-y-2.5" data-settings-group="services">
        <div className="flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
          <h3 className="text-title font-semibold tracking-wide text-ink">外部服务</h3>
        </div>

        <ExternalServicesPanel />

        <OcrPanel
          deviceId={syncSettings.device_id}
          onSaved={onOcrObjectSaved}
        />
      </section>

      {/* ============================ 组三：高级（折叠） ============================
          自定义配方 · AI 节点 · 意图规则 · 调试日志 · 偏好 · Embedding/ASR · 检索实验。
          默认收起：日常不用看，出了问题或要调教时才展开。 */}
      <section className="space-y-2.5" data-settings-group="advanced">
        <details className="group" data-settings-advanced>
          <summary className="flex cursor-pointer items-center justify-between gap-2 border-b border-line pb-1.5 select-none marker:content-none">
            <span className="flex items-center gap-1.5 text-title font-semibold tracking-wide text-ink">
              <ChevronRight
                className="h-3.5 w-3.5 text-ink-muted transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              高级
            </span>
          </summary>

          <div className="space-y-4 sm:space-y-5 pt-3">
          {/* AI 调试日志（ADR-008）：用户输入 → 系统处理 → 用户反馈 → 可导出审计。 */}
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

          {/* 偏好学习（ADR-014）：从「AI 调试日志」的 👎/🤔 反馈提炼候选偏好，用户逐条采纳才注入提示词。 */}
          <PreferenceLearningPanel
            preferences={assistantPreferences}
            onSavePreferences={onSaveAssistantPreferences}
            aiDebugLogs={aiDebugLogs}
            onDistill={onDistillPreferences}
            onClusterOffline={onClusterPreferencesOffline}
            onOpenDebugLog={(logId) => onDebugLogFocus(logId)}
          />

          {/* AI Engine Routing（ADR-008 BYO-AI）：服务端代理转发，客户端不接触密钥。 */}
          <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-4">
            <div className="space-y-1">
              <h3 className="text-title font-semibold text-ink">AI 理解引擎路由（BYO-AI）</h3>
              <p className="text-meta text-ink-muted leading-relaxed">
                服务端默认按 <code className="font-mono text-meta">AI_CHAT_*</code> 环境变量路由（OpenAI 兼容网关），未配置时自动回退到 Gemini；也可切换为自定义 OpenAI 兼容节点（由服务端代理转发防 CORS，客户端不接触密钥）。
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-surface-muted rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setAiDraft({ ...aiDraft, mode: 'builtin', provider_label: '内置云端 AI' })}
                className={`px-3 py-1.5 text-meta font-medium rounded-md transition-colors ${
                  aiDraft.mode === 'builtin'
                    ? 'bg-surface text-ink border border-line'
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
                className={`px-3 py-1.5 text-meta font-medium rounded-md transition-colors ${
                  aiDraft.mode === 'custom_openai'
                    ? 'bg-surface text-ink border border-line'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                自定义 OpenAI 兼容
              </button>
            </div>

            {aiDraft.mode === 'custom_openai' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <label htmlFor="byo-base-url" className="text-meta font-medium text-ink-secondary">
                    Base URL
                  </label>
                  <input
                    id="byo-base-url"
                    type="url"
                    value={aiDraft.base_url}
                    onChange={(e) => setAiDraft({ ...aiDraft, base_url: e.target.value })}
                    placeholder="https://llm-api.fuxinsoft.cn/v1"
                    className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="byo-model" className="text-meta font-medium text-ink-secondary">
                    模型名称
                  </label>
                  <input
                    id="byo-model"
                    type="text"
                    value={aiDraft.model_name}
                    onChange={(e) => setAiDraft({ ...aiDraft, model_name: e.target.value })}
                    placeholder="glm-5.x-fx"
                    className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none"
                  />
                </div>
                <p className="sm:col-span-2 text-meta text-ink-muted">
                  当 Base URL 与服务端默认网关一致时自动复用服务端密钥；指向其他需鉴权的网关时，请在服务端配置 BYO_AI_API_KEY。
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-end gap-5">
                <div className="space-y-1.5">
                  <label htmlFor="prompt-version" className="text-meta font-medium text-ink-secondary">
                    提示词版本标签（参与幂等键计算）
                  </label>
                  <input
                    id="prompt-version"
                    type="text"
                    value={aiDraft.prompt_version}
                    onChange={(e) => setAiDraft({ ...aiDraft, prompt_version: e.target.value })}
                    className="w-40 rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2 text-meta text-ink-secondary pb-2 cursor-pointer select-none">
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
                className="rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
              >
                保存 AI 配置
              </button>
            </div>
          </section>

          {/* 意图规则库（ADR-004）：预置规则 + 自定义规则，命中后注入 triage 请求文本 */}
          <IntentRulePanel rules={intentRules} onSave={onSaveIntentRules} />

          {/* Embedding engine routing */}
          <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-title font-semibold text-ink">Embedding 引擎适配</h3>
                <p className="text-meta text-ink-muted leading-relaxed">
                  向量化统一由服务端适配层代理，本地 WeMM-Embedding-Omni 与 Google Gemini Embedding
                  共用 <code className="font-mono text-meta">/api/ai/embed</code> 契约，后续新增引擎按同一接口扩展。
                </p>
              </div>
              <label className="flex items-center gap-2 text-meta text-ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={embeddingDraft.enabled}
                  onChange={(e) => setEmbeddingDraft({ ...embeddingDraft, enabled: e.target.checked })}
                  className="rounded border-line-strong text-accent focus:ring-accent"
                />
                <span>启用向量引擎</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="embedding-provider" className="text-meta font-medium text-ink-secondary">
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
                  className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-meta text-ink focus:border-accent focus:outline-none"
                >
                  {embeddingProviderOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="embedding-model" className="text-meta font-medium text-ink-secondary">
                  模型名称
                </label>
                <input
                  id="embedding-model"
                  type="text"
                  value={embeddingDraft.model_name}
                  onChange={(e) => setEmbeddingDraft({ ...embeddingDraft, model_name: e.target.value })}
                  placeholder={embeddingDraft.provider === 'google' ? 'gemini-embedding-2' : 'wemm-embedding-omni-0.9b'}
                  className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="embedding-base-url" className="text-meta font-medium text-ink-secondary">
                  Base URL
                </label>
                <input
                  id="embedding-base-url"
                  type="url"
                  value={embeddingDraft.base_url}
                  onChange={(e) => setEmbeddingDraft({ ...embeddingDraft, base_url: e.target.value })}
                  disabled={embeddingDraft.provider === 'google'}
                  placeholder="http://localhost:7860/v1"
                  className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none disabled:opacity-50"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="embedding-dimension" className="text-meta font-medium text-ink-secondary">
                  向量维度（0 = 使用端点默认）
                </label>
                <input
                  id="embedding-dimension"
                  type="number"
                  min={0}
                  value={embeddingDraft.dimension}
                  onChange={(e) =>
                    setEmbeddingDraft({ ...embeddingDraft, dimension: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleTestEmbedding}
                disabled={embeddingTest.state === 'testing' || !embeddingDraft.enabled}
                className="rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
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

            {embeddingDraft.provider === 'google' && (
              <p className="text-meta text-ink-muted leading-relaxed border border-line rounded-md bg-surface-muted px-3 py-2">
                {googleKeySource === 'gemini_env'
                  ? 'Google 引擎复用服务端现有的 GEMINI_API_KEY，无需修改任何 Google 相关环境变量，也不影响 AI Studio 部署。'
                  : 'Google 引擎需要服务端提供 GEMINI_API_KEY（部署时注入即可）。请勿改动已有的 Google 环境变量；其它引擎改用 AI_* 变量，互不影响。'}
              </p>
            )}

            {engineStatus && (
              <p className="text-meta text-ink-muted leading-relaxed">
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

          {/* Speech-to-text engine (ASR) */}
          <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-4">
            <div className="space-y-1">
              <h3 className="text-title font-semibold text-ink">语音转文字（ASR）</h3>
              <p className="text-meta text-ink-muted leading-relaxed">
                录音上传统一由服务端转发到 OpenAI 兼容的{' '}
                <code className="font-mono text-meta">/v1/audio/transcriptions</code> 端点，本地默认
                Qwen3-ASR-1.7B；浏览器只收发文本，不接触任何密钥。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleTestASR}
                disabled={asrTest.state === 'testing'}
                className="rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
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
              <p className="text-meta text-ink-muted leading-relaxed">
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

          {/* 多端同步（P2-6 收敛）：WebDAV / S3 / 自托管这些「可保存选项」在后端
              （ADR-008 Phase 2/3 传输层）根本不存在，存了也无人消费。整块降级为一句只读
              说明 + ADR 指向；保留 `data-sync-channel` 锚点（QA 脚本按它断言「无 select /
              无 option」）。设备标识也跟着删：它只影响导入包里的来源字段，不值得占一个
              设置项（导出包仍会写当前默认节点名）。
              注意：「Blob 存储 local·s3」是 env 驱动的服务端 BlobStore（见上方健康行），
              与此处的同步通道同名异义。 */}
          <section
            className="rounded-lg border border-line bg-surface sg-card-pad space-y-2"
            data-sync-channel
          >
            <h3 className="text-title font-semibold text-ink">多端同步（本版本未实现）</h3>
            <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
              当前是单点部署：访问同一个服务的浏览器 / 设备共享同一份服务端数据，不需要同步通道。
              WebDAV 增量包、S3 对象存储中继、自托管中继节点均属 ADR-008 Phase 2/3，本版本没有任何
              传输层代码，因此这里不提供任何可保存的通道开关
              （参见 <code className="font-mono">docs/adr/008-server-side-persistence.md</code> §7）。
            </p>
          </section>

          {/* 设备标识（HLC 节点名）保留：它确实写进 SyncOp / 导出包，是真实现的字段，
              只是从「同步通道」里搬出来，不再和那堆预留选项混在一起。 */}
          <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-2">
            <label
              htmlFor="device-id"
              className="text-meta font-medium text-ink-secondary"
            >
              当前设备标识（HLC 节点名）
            </label>
            <input
              id="device-id"
              type="text"
              value={syncDraft.device_id}
              onChange={(e) => setSyncDraft({ ...syncDraft, device_id: e.target.value })}
              className="w-full max-w-sm rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta text-ink focus:border-accent focus:outline-none"
            />
            <p className="text-meta text-ink-muted">
              写入 SyncOp 的节点名，导入/导出包与 OpLog 靠它区分来源。
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveSync}
                className="rounded-md border border-line-strong bg-surface px-3.5 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
              >
                保存节点名
              </button>
            </div>
          </section>

          {/* 自定义对象创建与管理（ADR-005 定稿 §4）：侧边栏不再有「+ 新建对象」，
              创建入口就在此处；新建的定义出现在侧边栏「对象」二级菜单里。 */}
          <CustomObjectPanel
            customSpecs={customSpecs}
            existingSpecUrns={specs.map((spec) => spec.spec_urn)}
            objectCounts={customSpecObjectCounts}
            onCreateCustomSpec={onCreateCustomSpec}
            onDeleteCustomSpec={onDeleteCustomSpec}
          />

          {/* Spec Registry Browser：P2-6 收敛——raw JSON 浏览器是开发者控制台而非用户功能。
              只保留对象规范列表与一句「字段契约」说明，视图不再展开 actions / merge_rules /
              完整 JSON（设置页只留用户真正会用的东西）。 */}
          <section className="rounded-lg border border-line bg-surface sg-card-pad space-y-3" data-spec-browser>
            <div className="space-y-1">
              <h3 className="text-title font-semibold text-ink">已注册对象规范（@shiguang/spec v1）</h3>
              <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
                只增不减原则：未知字段原样透传，第三方或高版本未知 spec_urn 自动降级为通用只读卡片。
                字段契约（<code className="font-mono">actions</code> /{' '}
                <code className="font-mono">merge_rules</code> / 原始 JSON）不在界面上展开——
                它是开发文档，见 <code className="font-mono">docs/schema-contract.md</code>。
              </p>
            </div>

            <ul className="flex flex-wrap gap-1.5">
              {specs.map((spec) => (
                <li
                  key={spec.spec_urn}
                  title={spec.description}
                  className="rounded-md bg-surface-muted px-3 py-1.5 text-meta font-medium text-ink-secondary"
                >
                  {spec.title}
                  <span className="ml-1.5 font-mono text-meta text-ink-muted">
                    {spec.spec_urn.replace(/^urn:shiguang:object:/, '').replace(/:\d+$/, '')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          </div>
        </details>
      </section>
    </div>
  );
}
