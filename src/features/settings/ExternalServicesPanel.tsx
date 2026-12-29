/**
 * 设置页「外部服务」健康检查面板（owner 需求 10）。
 *
 * 列出全部外部依赖（从服务端现有配置自动枚举：SiliconFlow OCR / 语义向量、
 * Chat 主引擎与候选池、Gemini 回退、视觉通道、通用 Embedding、ASR、
 * S3/MinIO、本机文档解析工具），每项显示：名称、用途、是否已配置（+ 掩码
 * key）、模型与端点、一键检测结果（连通性 / 延迟 / 模型可用性 / 错误原因与
 * 可操作提示）、最近检测时间。
 *
 * 次级信息层级（克制）：发丝线分隔的列表行，不用彩色大徽标；异常只给红字
 * 与一行提示。页面加载自动检测一次，结果在浏览器缓存 10 分钟（服务端另缓
 * 存 5 分钟），刷新页面不会重复打外部 API；「一键检测」强制重探。
 */
import { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { usesHttpRepository } from '../../adapters/repository';
import {
  fetchServiceHealth,
  loadCachedServiceHealth,
  mergeServiceHealthRow,
  saveCachedServiceHealth,
  type ExternalServiceResult,
  type ExternalServicesHealth,
} from '../../services/serviceHealthClient';
import { formatShortTime } from '../../utils/format';

function hostOf(url: string): string {
  if (!url) return '';
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function statusLabel(row: ExternalServiceResult): string {
  switch (row.result.status) {
    case 'ok':
      return '正常';
    case 'error':
      return '异常';
    case 'unconfigured':
      return '未配置';
    default:
      return '未探测';
  }
}

function statusTone(row: ExternalServiceResult): string {
  if (row.result.status === 'ok') return 'text-ink-secondary';
  if (row.result.status === 'error') return 'text-red-600 dark:text-red-400';
  return 'text-ink-muted';
}

function configLabel(row: ExternalServiceResult): string {
  const base = (() => {
    if (!row.configured) return '未配置';
    if (row.has_key && row.key_masked) return `已配置 · 密钥 ${row.key_masked}`;
    if (row.key_source === 'loopback') return '已配置 · 本机免密钥';
    if (row.kind === 'local') return '已配置';
    return '已配置';
  })();
  const role =
    row.semantic_role === 'active'
      ? ' · 语义检索生效中'
      : row.semantic_role === 'fallback'
        ? ' · 语义检索回退候选'
        : '';
  const threshold =
    row.semantic_role && typeof row.min_similarity === 'number'
      ? ` · 阈值 ${row.min_similarity.toFixed(2)}`
      : '';
  return `${base}${role}${threshold}`;
}

export function ExternalServicesPanel() {
  const serverMode = usesHttpRepository();
  const [health, setHealth] = useState<ExternalServicesHealth | null>(null);
  const [loading, setLoading] = useState<'idle' | 'all' | 'auto'>('idle');
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);

  const runAll = useCallback(async (refresh: boolean) => {
    setLoading(refresh ? 'all' : 'auto');
    setError(null);
    try {
      const next = await fetchServiceHealth({ refresh });
      setHealth(next);
      setFromCache(next.cached);
      saveCachedServiceHealth(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取外部服务状态失败');
    } finally {
      setLoading('idle');
    }
  }, []);

  useEffect(() => {
    if (!serverMode) return;
    const cached = loadCachedServiceHealth();
    if (cached) {
      setHealth(cached.health);
      setFromCache(true);
      return;
    }
    void runAll(false);
  }, [serverMode, runAll]);

  const runOne = useCallback(async (id: string) => {
    setRowBusy((prev) => ({ ...prev, [id]: true }));
    setError(null);
    try {
      const res = await fetchServiceHealth({ refresh: true, only: id });
      const row = res.services[0];
      if (row) {
        setHealth((prev) => {
          const base: ExternalServicesHealth =
            prev ?? { checked_at: res.checked_at, duration_ms: 0, timeout_ms: res.timeout_ms, cached: false, services: [] };
          const merged = mergeServiceHealthRow(base, row);
          saveCachedServiceHealth(merged);
          return merged;
        });
        setFromCache(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '检测失败');
    } finally {
      setRowBusy((prev) => ({ ...prev, [id]: false }));
    }
  }, []);

  if (!serverMode) {
    return (
      <section className="rounded-lg border border-line bg-surface sg-card-pad" data-external-services>
        <h3 className="flex items-center gap-1.5 text-title font-semibold text-ink">
          <Activity className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          外部依赖检测
        </h3>
        <p className="mt-1 text-meta text-ink-muted leading-relaxed">
          当前使用浏览器本地仓储（IndexedDB 逃生阀），外部依赖检测由服务端执行，此处不可用。
        </p>
      </section>
    );
  }

  return (
    <section
      className="rounded-lg border border-line bg-surface sg-card-pad space-y-3"
      data-external-services
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-1.5 text-title font-semibold text-ink">
            <Activity className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            外部依赖检测
          </h3>
          <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
            从服务端配置自动枚举全部外部依赖，逐项发轻量请求（模型列表 / 可达性，单项 5s 超时）。
            密钥只显示掩码；检测结果缓存 10 分钟，刷新页面不会重复打外部 API。
          </p>
          {health?.semantic && (
            <p className="text-meta text-ink-muted leading-relaxed" data-services-semantic-active>
              语义检索当前生效：
              {health.semantic.provider
                ? `${health.semantic.provider.label}（${health.semantic.provider.id} · ${health.semantic.provider.model}）`
                : '未配置'}
              {' · '}降级链{' '}
              {[...health.semantic.chain.map((p) => `${p.id}`), '关键词'].join(' → ')}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          {health && (
            <span className="text-meta text-ink-muted tabular-nums whitespace-nowrap">
              {fromCache ? '缓存结果 · ' : ''}最近检测 {formatShortTime(health.checked_at)}
            </span>
          )}
          <button
            type="button"
            onClick={() => void runAll(true)}
            disabled={loading !== 'idle'}
            data-services-check-all
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading !== 'idle' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {loading === 'all' ? '检测中…' : loading === 'auto' ? '自动检测中…' : '全部检测'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-meta text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {!health && loading !== 'idle' && (
        <p className="text-meta text-ink-muted" role="status">
          正在逐项探测外部服务…
        </p>
      )}

      {health && (
        <ul className="divide-y divide-line" data-services-list>
          {health.services.map((row) => {
            const busy = rowBusy[row.id] === true;
            const host = hostOf(row.base_url);
            return (
              <li key={row.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-meta font-medium text-ink">{row.name}</span>
                      <span className="text-meta text-ink-muted">{row.purpose}</span>
                    </div>
                    <p className="text-meta text-ink-muted tabular-nums truncate">
                      {configLabel(row)}
                      {row.model ? ` · ${row.model}` : ''}
                      {host ? ` · ${host}` : ''}
                    </p>
                  </div>

                  <div className="flex items-start gap-3 shrink-0">
                    <div className="text-right space-y-0.5 max-w-[26rem]">
                      <p className={`text-meta font-medium tabular-nums ${statusTone(row)}`}>
                        {statusLabel(row)}
                        {row.result.status === 'ok' && typeof row.result.latency_ms === 'number'
                          ? ` · ${row.result.latency_ms}ms`
                          : ''}
                        {row.result.status === 'ok' && row.result.model_available === true
                          ? ' · 模型可用'
                          : ''}
                        {row.result.status === 'error' && row.result.model_available === false
                          ? ' · 模型缺失'
                          : ''}
                      </p>
                      {row.result.status === 'error' && (
                        <p className="text-meta text-red-600 dark:text-red-400 break-words">
                          {row.result.message}
                        </p>
                      )}
                      {row.result.status === 'error' && row.result.hint && (
                        <p className="text-meta text-ink-muted break-words">{row.result.hint}</p>
                      )}
                      {row.result.status === 'ok' && (
                        <p className="text-meta text-ink-muted break-words">{row.result.message}</p>
                      )}
                      {row.result.status === 'unconfigured' && row.result.hint && (
                        <p className="text-meta text-ink-muted break-words">{row.result.hint}</p>
                      )}
                      <p className="text-meta text-ink-muted tabular-nums">
                        最近检测 {formatShortTime(row.result.checked_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void runOne(row.id)}
                      disabled={busy}
                      data-services-check={row.id}
                      aria-label={`检测 ${row.name}`}
                      className="inline-flex min-h-6 items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-meta text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                      {busy ? '检测中' : '检测'}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
