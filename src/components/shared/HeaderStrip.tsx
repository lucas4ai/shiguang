import React from 'react';
import type { ComponentType } from 'react';

export interface HeaderStripStat {
  /** 安静标签：「本月已付」「未来 7 天待扣」「3 个未回看」… */
  label: string;
  /** 主值（金额 / 计数），等宽数字。 */
  value: React.ReactNode;
  /** @deprecated 信息密度 v2：hint 解释行不再渲染，保留字段仅兼容旧调用。 */
  hint?: string;
  /** 值使用强调色（逾期 / 待处理）。 */
  tone?: 'default' | 'accent' | 'danger';
  icon?: ComponentType<{ className?: string }>;
}

export interface HeaderStripProps {
  /** 事实单元（2–3 列网格）。**全部为零 / 空时整条不渲染**。 */
  stats?: HeaderStripStat[];
  /** 横幅事实（「逾期 2 笔 · 未来 7 天待扣 3 笔」这类一句话摘要）。 */
  banner?: React.ReactNode;
  /** 横幅图标（默认无）。 */
  bannerIcon?: ComponentType<{ className?: string }>;
  /** 横幅是否用强调底色（默认 true，`bg-accent-soft`）。 */
  bannerTone?: 'accent' | 'danger' | 'plain';
  /** 数据锚点（`data-header-strip` 之外的可选标识，用于单页区分）。 */
  name?: string;
}

/**
 * 判断事实单元是否「非零」：计数 0 / 空字符串 / 金额占位符都算空事实。
 *
 * 金额类事实的空值是格式化后的占位符 `'—'`（`formatMoneyByCurrency` 在没有任何
 * 币种记录时返回它），零金额是 `'¥0.00'` —— 去掉货币符号 / 千分位 / 分隔符后
 * 只剩 `0` 的那一类同样算空。这样「只有非零事实才渲染」对计数与金额是同一套判定。
 */
export function isNonZeroStat(stat: HeaderStripStat): boolean {
  const v = stat.value;
  if (v === null || v === undefined || v === false) return false;
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0;
  if (typeof v !== 'string') return true;
  const text = v.trim();
  if (text.length === 0) return false;
  const stripped = text.replace(/[¥$€£,.\s·—–-]/g, '');
  if (stripped.length === 0) return false;
  if (/^\d+$/.test(stripped)) return !/^0+$/.test(stripped);
  return true;
}

/**
 * S1.5 摘要槽（P2-2 / object-view-matrix §1.1）：页头下、视图条上的**唯一**摘要位。
 *
 * 由 Bill 的三行统计条与 Contact 的生日横幅泛化而来，供 10 个对象共用：
 * - **只有非零事实才渲染**；一条事实都没有时返回 `null`（不占位、不留空白行）；
 * - `role="status"` + `aria-live="polite"`：数据变化时读屏播报一句摘要；
 * - 光格克制版式：1px 分隔、无阴影、2/6/12 圆角、等宽数字。
 */
export function HeaderStrip({
  stats,
  banner,
  bannerIcon: BannerIcon,
  bannerTone = 'accent',
  name,
}: HeaderStripProps) {
  const visibleStats = (stats ?? []).filter(isNonZeroStat);
  const hasBanner = banner !== null && banner !== undefined && banner !== false && banner !== '';

  if (visibleStats.length === 0 && !hasBanner) return null;

  const bannerClass =
    bannerTone === 'danger'
      ? 'border-status-danger/30 bg-status-danger/10'
      : bannerTone === 'plain'
        ? 'border-line bg-surface'
        : 'border-line bg-accent-soft';
  const iconClass = bannerTone === 'danger' ? 'text-status-danger' : 'text-accent';

  return (
    <div className="space-y-2" data-header-strip={name ?? ''} data-chrome>
      {visibleStats.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="grid grid-cols-3 gap-x-2 gap-y-0.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 sm:gap-x-6 sm:px-3.5 sm:py-2"
        >
          {visibleStats.map((stat) => {
            const Icon = stat.icon;
            const valueClass =
              stat.tone === 'danger'
                ? 'text-status-danger'
                : stat.tone === 'accent'
                  ? 'text-accent'
                  : 'text-ink';
            return (
              <div key={stat.label} className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-1 text-meta leading-4 text-ink-muted">
                  {Icon ? <Icon className="h-3 w-3 shrink-0" /> : null}
                  <span className="truncate">{stat.label}</span>
                </p>
                <p className={`truncate text-body font-semibold leading-5 tabular-nums sm:text-title ${valueClass}`}>{stat.value}</p>
              </div>
            );
          })}
        </div>
      )}

      {hasBanner && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-meta leading-4 text-ink sm:px-3 sm:py-2 ${bannerClass}`}
        >
          {BannerIcon ? (
            <BannerIcon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${iconClass}`} aria-hidden="true" />
          ) : null}
          <span className="min-w-0 leading-5">{banner}</span>
        </div>
      )}
    </div>
  );
}
