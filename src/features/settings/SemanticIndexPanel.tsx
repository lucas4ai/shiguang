/**
 * 语义索引状态 + 手动重建（需求 8，设置页「检索与语义召回」区块内的次级信息）。
 *
 * 服务端把每个对象的向量缓存在数据目录 `embeddings` 集合；这里只读状态与
 * 触发一次后台回填，不暴露任何 key（只显示模型名与主机名）。
 */
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { usesHttpRepository } from '../../adapters/repository';
import {
  fetchSemanticStatus,
  reindexSemantic,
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

export function SemanticIndexPanel() {
  const serverMode = usesHttpRepository();
  const [status, setStatus] = useState<SemanticIndexStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!serverMode) return;
    try {
      setStatus(await fetchSemanticStatus());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取语义索引状态失败');
    }
  }, [serverMode]);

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
          ? `已排队 ${result.queued} 条对象等待向量化（后台分批进行，失败 30s 后重试）。`
          : '没有需要向量化的对象（内容未变化）。'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '重建语义索引失败');
    } finally {
      setBusy(false);
    }
  };

  if (!serverMode) {
    return (
      <p className="text-meta text-ink-muted leading-relaxed">
        当前使用浏览器本地仓储（IndexedDB 逃生阀），服务端混合检索不可用；打开「语义召回（实验）」时
        才会在浏览器侧懒建向量。默认部署（服务端仓储）自动启用关键词 + 语义混合检索。
      </p>
    );
  }

  return (
    <div className="space-y-2" data-semantic-index>
      {status ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-meta sm:grid-cols-2" role="status" aria-live="polite">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-muted">语义模型</dt>
            <dd className="font-medium text-ink truncate" title={`${status.model} · ${status.base_url}`}>
              {status.model}
              {status.enabled ? '' : '（未配置 key）'}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-muted">向量覆盖率</dt>
            <dd className="font-medium tabular-nums text-ink">
              {status.indexed} / {status.total_active}
              {status.pending > 0 ? ` · 待处理 ${status.pending}` : ''}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-muted">端点</dt>
            <dd className="font-mono text-meta text-ink-secondary truncate">{hostOf(status.base_url)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-muted">最近入库</dt>
            <dd className="font-medium tabular-nums text-ink">
              {status.last_indexed_at ? formatFullTime(status.last_indexed_at) : '—'}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-meta text-ink-muted">{error ?? '读取语义索引状态…'}</p>
      )}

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
          disabled={busy}
          className="inline-flex items-center gap-1 rounded text-meta text-ink-muted hover:text-ink transition-colors disabled:opacity-60"
        >
          刷新状态
        </button>
        {note && <span className="text-meta text-ink-muted">{note}</span>}
        {status?.last_error && (
          <span className="text-meta text-red-600 dark:text-red-400">
            最近错误：{status.last_error}（本次查询已自动退回关键词检索）
          </span>
        )}
        {error && <span className="text-meta text-red-600 dark:text-red-400">{error}</span>}
      </div>
    </div>
  );
}
