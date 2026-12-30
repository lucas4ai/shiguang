/**
 * 顶层 ErrorBoundary：任一子树渲染抛错时给出可读兜底页（而不是卸载整棵树 →
 * 暗色主题整屏纯黑）。只兜渲染期异常；事件处理器 / 异步异常由各自 catch 负责。
 */
import React from 'react';
import { describeRenderError } from '../../utils/renderError';

interface AppErrorBoundaryState {
  error: unknown | null;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  override state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    // 保留到 console 供桌面端排查（iPhone 上看不到 console，兜底页负责展示摘要）。
    console.error('[shiguang] render error', error, info?.componentStack ?? '');
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleDismiss = () => {
    this.setState({ error: null });
  };

  override render(): React.ReactNode {
    if (this.state.error === null) return this.props.children;
    const { title, detail, hint } = describeRenderError(this.state.error);
    return (
      <div
        data-app-error-boundary
        role="alert"
        className="fixed inset-0 z-[100] flex items-center justify-center bg-canvas px-5 text-ink"
      >
        <div className="sg-card w-full max-w-sm space-y-2 p-4">
          <h1 className="text-title font-semibold text-ink">{title}</h1>
          <p
            data-app-error-detail
            className="break-words rounded-md bg-surface-muted px-2 py-1.5 font-mono text-meta text-ink-secondary"
          >
            {detail}
          </p>
          <p className="text-meta leading-5 text-ink-muted">{hint}</p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              data-app-error-reload
              onClick={this.handleReload}
              className="inline-flex min-h-9 flex-1 items-center justify-center rounded-md bg-accent-solid px-3 text-body font-medium text-white"
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={this.handleDismiss}
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-line px-3 text-body text-ink-secondary"
            >
              再试一次
            </button>
          </div>
        </div>
      </div>
    );
  }
}
