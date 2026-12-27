import React, { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';

/**
 * F-07 最小登录卡片：只接收部署方配置的 `SHIGUANG_AUTH_TOKEN`。
 * 首次输入后存入 localStorage（`shiguang_auth_token`），之后所有 API 请求
 * 自动附带 `Authorization: Bearer <token>`；未启用认证的本机回环部署永远看不到此页。
 */
export interface LoginGateProps {
  onLogin: (token: string) => void;
  /** 401 或认证失败时的提示文案（可选）。 */
  notice?: string;
}

export function LoginGate({ onLogin, notice }: LoginGateProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = value.trim();
    if (!token) {
      setError('请输入访问令牌（SHIGUANG_AUTH_TOKEN）。');
      return;
    }
    setError('');
    setSubmitting(true);
    onLogin(token);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 text-ink">
      <main className="w-full max-w-sm rounded-lg border border-line bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/10 text-accent">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold tracking-normal text-ink">拾光 · 需要访问令牌</h1>
            <p className="text-[11px] leading-4 text-ink-muted">本地优先的个人多模态中枢</p>
          </div>
        </div>

        <p className="mt-4 text-[13px] leading-6 text-ink-secondary">
          此部署已开启访问认证。请输入管理员配置的访问令牌（<code className="rounded bg-surface-muted px-1 py-0.5 text-[11px]">SHIGUANG_AUTH_TOKEN</code>），
          令牌仅保存在当前浏览器本地。
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="shiguang-auth-token" className="block text-[12px] font-medium text-ink">
              访问令牌
            </label>
            <input
              id="shiguang-auth-token"
              name="token"
              type="password"
              autoComplete="current-password"
              autoFocus
              spellCheck={false}
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                if (error) setError('');
              }}
              placeholder="粘贴 SHIGUANG_AUTH_TOKEN"
              aria-invalid={error ? true : undefined}
              aria-describedby={error || notice ? 'shiguang-auth-message' : undefined}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            />
          </div>

          {(error || notice) && (
            <p
              id="shiguang-auth-message"
              role="alert"
              className="text-[12px] leading-5 text-status-danger"
            >
              {error || notice}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-[12px] font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60 dark:text-slate-950"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            进入拾光
          </button>
        </form>
      </main>
    </div>
  );
}
