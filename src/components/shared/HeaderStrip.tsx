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
                <p className="flex items-center gap-1 text-[11px] leading-4 text-ink-muted">
                  {Icon ? <Icon className="h-3 w-3 shrink-0" /> : null}
                  <span className="truncate">{stat.label}</span>
                </p>
                <p className={`truncate text-[13px] font-semibold leading-5 tabular-nums sm:text-sm ${valueClass}`}>{stat.value}</p>
              </div>
            );
          })}
        </div>
      )}

      {hasBanner && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[12px] leading-4 text-ink sm:px-3 sm:py-2 ${bannerClass}`}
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

/** S4 计数行（`共 N 条 · 当前显示 M 条` + 筛选态「清除筛选」）。 */
export interface CountLineProps {
  /** 全部条数。 */
  total: number;
  /** 当前显示条数（筛选后）。 */
  shown: number;
  /** 计数单位（条 / 篇 / 个 / 位 / 台）。 */
  unit?: string;
  /** 筛选态额外说明（如「· 3 个分类」）。 */
  extra?: React.ReactNode;
  /** 有筛选时提供「清除筛选」按钮。 */
  onClearFilter?: () => void;
  /** 数据锚点。 */
  name?: string;
  /**
   * 手机端（<768px）隐藏：顶栏 badge 已带唯一计数（信息密度 v2「计数只出现一次」），
   * 页内计数行不再重复；真发生筛选时的唯一恢复路径是弹层里的状态过滤（选中即全量）。
   * 桌面（≥768px）保持原行为（常显 / 筛选时带「清除筛选」）。
   */
  mobile?: boolean;
}

/**
 * S4 计数行：`共 N 条 · 当前显示 M 条`。10 个列表页固定同一句文案，
 * `role="status" aria-live="polite"` 让筛选变化被播报一次。
 *
 * 信息密度 v2：手机端未筛选时不渲染（与筛选 tab 的每条计数重复，不提供新信息），
 * 只有真发生筛选（shown !== total 或有「清除筛选」）时这行才携带信息 → 桌面常显。
 */
export function CountLine({
  total,
  shown,
  unit = '条',
  extra,
  onClearFilter,
  name,
  mobile = false,
}: CountLineProps) {
  const filtered = shown !== total;
  // 手机端计数行整体隐藏（含筛选态）—— badge 是唯一计数；桌面行为不变。
  if (mobile) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-count-line={name ?? ''}
      data-chrome
      className={`flex flex-wrap items-center justify-between gap-2 text-[11px] leading-4 tabular-nums text-ink-muted ${
        filtered || onClearFilter ? '' : 'max-sm:hidden'
      }`.trim()}
    >
      <span>
        共 {total} {unit} · 当前显示 {shown} {unit}
        {extra ? <> · {extra}</> : null}
      </span>
      {filtered && onClearFilter ? (
        <button type="button" onClick={onClearFilter} className="text-accent hover:underline">
          清除筛选
        </button>
      ) : null}
    </div>
  );
}
