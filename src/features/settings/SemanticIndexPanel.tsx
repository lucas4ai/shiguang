/**
 * 语义索引状态 + provider 切换 + 手动重建（需求 8 后续：provider 可切换）。
 *
 * 服务端把每个对象的向量缓存在数据目录 `embeddings` 集合，每行带
 * provider / model / dimension / content_hash；这里只读状态、切换当前生效
 * 的 embedding provider（auto / local / siliconflow）并触发后台重嵌入，不暴露
 * 任何 key（只显示模型名与主机名）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { usesHttpRepository } from '../../adapters/repository';
import {
  fetchSemanticStatus,
  reindexSemantic,
  setSemanticProvider,
  type SemanticEmbeddingProviderChoice,
  type SemanticIndexStatus,
} from '../../services/hybridSearch';
import { formatFullTime } from '../../utils/format';

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url || '—';
  }
}

const CHOICE_OPTIONS: Array<{ id: SemanticEmbeddingProviderChoice; label: string; desc: string }> = [
  {
    id: 'auto',
    label: '自动（优先本地 AI_EMBEDDING_*，未配置再退 SiliconFlow）',
    desc: '推荐：沿用已有的 WeMM embedding 服务；本地不可用时回退 SiliconFlow，最后退回关键词。',
  },
  { id: 'local', label: '本地既有 AI_EMBEDDING_*（WeMM）', desc: '优先使用项目现成的本地 embedding 服务。' },
  { id: 'siliconflow', label: 'SiliconFlow · BAAI/bge-m3', desc: '优先使用 SiliconFlow 免费 embedding（需 SILICONFLOW_API_KEY）。' },
];

export function SemanticIndexPanel() {
  const serverMode = usesHttpRepository();
  const [status, setStatus] = useState<SemanticIndexStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [draftChoice, setDraftChoice] = useState<SemanticEmbeddingProviderChoice>('auto');
  const [note, setNote] = useState<string | null>(null);
  const choiceTouchedRef = useRef(false);

  const applyStatus = useCallback((next: SemanticIndexStatus) => {
    setStatus(next);
    if (!choiceTouchedRef.current) setDraftChoice(next.choice);
  }, []);

  const load = useCallback(async () => {
    if (!serverMode) return;
    try {
      applyStatus(await fetchSemanticStatus());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取语义索引状态失败');
    }
  }, [serverMode, applyStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReindex = async () => {
    setBusy(true);
    setNote(null);
    try {
      const result = await reindexSemantic(true);
      setNote(
        result.queued > 0
          ? `已排队 ${result.queued} 条对象等待重嵌入（后台分批进行，失败 30s 后重试）。`
          : '没有需要重嵌入的对象（内容与 provider 空间都未变化）。'
      );
      applyStatus(result.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : '重建语义索引失败');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyProvider = async () => {
    setSwitching(true);
    setNote(null);
    try {
      const result = await setSemanticProvider(draftChoice);
      choiceTouchedRef.current = false;
      applyStatus(result.status);
      setNote(
        `已切换为「${result.choice}」：旧空间的向量自动失效，已排队 ${result.queued} 条重嵌入。`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换语义 provider 失败');
    } finally {
      setSwitching(false);
    }
  };

  if (!serverMode) {
    return (
      <p className="text-meta text-ink-muted leading-relaxed">
        当前使用浏览器本地仓储（IndexedDB 逃生阀），服务端混合检索不可用；打开「浏览器端语义召回（实验）」
        时才会在浏览器侧懒建向量。默认部署（服务端仓储）自动启用关键词 + 语义混合检索。
      </p>
    );
  }

  const primary = status?.provider ?? null;
  const fallback = status?.fallback ?? null;
  const chainIds = status ? status.chain.map((p) => p.id) : [];
  const chainLabel = [...chainIds, '关键词'].join(' → ') || '关键词';
  const dimLabel = primary
    ? primary.dimension > 0
      ? String(primary.dimension)
      : '端点决定'
    : '—';
  const providerDirty = status !== null && draftChoice !== status.choice;

  return (
    <div className="space-y-2.5" data-semantic-index>
      {status ? (
        <dl
          className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-meta sm:grid-cols-2"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">当前生效 provider</dt>
            <dd className="font-medium text-ink truncate" title={primary?.label ?? ''}>
              {primary ? `${primary.label}（${primary.id}）` : '未配置'}
              {status.choice !== status.configured_choice ? ` · 已手动切换` : ''}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">模型 / 维度</dt>
            <dd className="font-medium text-ink truncate" title={primary?.model ?? ''}>
              {primary ? `${primary.model} · ${dimLabel}` : '—'}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">端点</dt>
            <dd className="font-mono text-meta text-ink-secondary truncate">
              {primary ? hostOf(primary.base_url) : '—'}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">相似度阈值</dt>
            <dd className="font-medium tabular-nums text-ink">
              {primary ? primary.min_similarity.toFixed(2) : '—'}
              {fallback ? ` · 回退 ${fallback.min_similarity.toFixed(2)}` : ''}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">向量覆盖率（主空间）</dt>
            <dd className="font-medium tabular-nums text-ink">
              {status.indexed} / {status.total_active}
              {status.pending > 0 ? ` · 待处理 ${status.pending}` : ''}
              {fallback && fallback.indexed > 0 ? ` · 回退空间 ${fallback.indexed}` : ''}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">降级链</dt>
            <dd className="font-medium text-ink truncate" data-semantic-chain>
              {chainLabel}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 whitespace-nowrap text-ink-muted">最近入库</dt>
            <dd className="font-medium tabular-nums text-ink">
              {status.last_indexed_at ? formatFullTime(status.last_indexed_at) : '—'}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-meta text-ink-muted">{error ?? '读取语义索引状态…'}</p>
      )}

      {status && !status.enabled && (
        <p className="text-meta text-ink-muted leading-relaxed">
          尚未配置任何语义 embedding provider：填写本地 <code className="font-mono">AI_EMBEDDING_*</code>
          {' '}或 <code className="font-mono">SILICONFLOW_API_KEY</code> 后重启服务。
        </p>
      )}

      {/* Provider switch */}
      <div className="space-y-1.5 border-t border-line pt-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="min-w-0 flex-1">
            <label htmlFor="semantic-provider-select" className="text-meta font-medium text-ink-secondary">
              Embedding provider（语义检索向量）
            </label>
            <select
              id="semantic-provider-select"
              value={draftChoice}
              onChange={(e) => {
                choiceTouchedRef.current = true;
                setDraftChoice(e.target.value as SemanticEmbeddingProviderChoice);
              }}
              data-semantic-provider
              className="mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-meta text-ink focus:border-accent focus:outline-none"
            >
              {CHOICE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void handleApplyProvider()}
            disabled={switching || !providerDirty}
            data-semantic-provider-apply
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-2 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
          >
            {switching ? '切换中…' : '应用并重建'}
          </button>
        </div>
        <p className="text-meta text-ink-muted leading-relaxed">
          切换 provider 或模型变更后，旧模型空间的向量自动失效（不会与新向量混用比较），
          已索引对象逐个重嵌入；阈值按各自模型分布校准（bge-m3 0.45 / WeMM 0.50）。
        </p>
        {providerDirty && (
          <p className="text-meta text-accent" role="status">
            将切换为「{draftChoice}」并重建语义索引（旧向量失效，后台分批重嵌入）。
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => void handleReindex()}
          disabled={busy}
          data-semantic-reindex
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
          {busy ? '提交中…' : '重建语义索引'}
        </button>
        <button
          type="button"
          onClick={() => void load()}
          disabled={busy || switching}
          className="inline-flex items-center gap-1 rounded text-meta text-ink-muted hover:text-ink transition-colors disabled:opacity-60"
        >
          刷新状态
        </button>
        {note && <span className="text-meta text-ink-muted">{note}</span>}
        {status?.last_error && (
          <span className="text-meta text-red-600 dark:text-red-400">
            最近错误：{status.last_error}（本次查询已自动退回下一 provider / 关键词检索）
          </span>
        )}
        {error && <span className="text-meta text-red-600 dark:text-red-400">{error}</span>}
      </div>
    </div>
  );
}
