/**
 * 账单视图（ADR-005 定稿 §0/§5）：列表 + 页头三行统计 + 应用内待扣横幅。
 * 日历视图已按仲裁删除（180 行无增量价值）；统计按币种分组，禁止跨币种相加；
 * `now` 不冻结（keep-alive 面板跨天后依然正确）。
 */
import { useMemo, useState, type FormEvent } from 'react';
import {
  BellRing,
  Check,
  Plus,
  Wallet,
} from 'lucide-react';
import { SPEC_URNS, type ShiguangObject, type SyncOp } from '@shiguang/core';
import {
  CountLine,
  EmptyState,
  HeaderStrip,
  MetaChip,
  SearchInput,
  ObjectPageHeader,
  StatusBadge,
  TagRow,
} from '../../components/shared';
import { TYPE_SCALE } from '../../utils/typography';
import './scopeHandler';
import {
  billAmountOf,
  billStatusOf,
  formatBillDueMeta,
  formatMoney,
  BILL_SORT_OPTIONS,
  sortBillsBy,
  type BillSortKey,
} from './billUtils';
import { computeBillStats, formatMoneyByCurrency } from './billStats';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';

export interface BillViewProps {
  objects: ShiguangObject[];
  /** OpLog 留痕：本月已付由 status=paid 操作派生（payload 不再存 paid_at）。 */
  ops: SyncOp[];
  /** 打开一条账单（行点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /** 标记已付：单次原子 patch 写 status=paid + 锚定 due_at。 */
  onMarkPaid?: (obj: ShiguangObject) => void | Promise<void>;
  /** 新建账单（弹窗表单）。 */
  onCreate?: () => void;
  /** 快速添加：仅标题 + 金额。 */
  onQuickCreate?: (title: string, amount: number) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
}

export default function BillView({
  objects,
  ops,
  onSelect,
  onMarkPaid,
  onCreate,
  onQuickCreate,
  onGoCapture,
}: BillViewProps) {
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  const [sortBy, setSortBy] = useState<BillSortKey>(() => readSortValue(BILL_SORT_OPTIONS, SPEC_URNS.BILL));
  const [searchQuery, setSearchQuery] = useState('');

  const bills = useMemo(
    () =>
      sortBillsBy(
        objects.filter((obj) => obj.spec_urn === SPEC_URNS.BILL && !obj.deleted_at),
        sortBy
      ),
    [objects, sortBy]
  );

  /** 页内搜索（P2-3）：名称 / 分类 / 账户 / 计费周期 / 标签。 */
  const visibleBills = useMemo(
    () =>
      [
        ...filterByQuery(bills, searchQuery, (obj) =>
          [
            String(obj.payload?.title ?? ''),
            String(obj.payload?.category ?? ''),
            String(obj.payload?.account ?? ''),
            String(obj.payload?.billing_cycle ?? ''),
            ...(Array.isArray(obj.tags) ? obj.tags : []),
          ].join(' ')
        ),
      ],
    [bills, searchQuery]
  );

  // 不冻结：keep-alive 面板不会重挂载，每次渲染都取当前时间。
  const now = new Date();
  const stats = useMemo(
    () => computeBillStats(bills, ops, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bills, ops]
  );

  const handleQuickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    const amount = Number(quickAmount);
    if (!title) {
      setQuickError('请输入账单名称');
      return;
    }
    if (!quickAmount.trim() || !Number.isFinite(amount) || amount < 0) {
      setQuickError('请输入有效金额（>=0）');
      return;
    }
    if (!onQuickCreate) return;
    setQuickSaving(true);
    setQuickError(null);
    try {
      await onQuickCreate(title, amount);
      setQuickTitle('');
      setQuickAmount('');
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setQuickSaving(false);
    }
  };

  /** S1.5 摘要槽：三行统计泛化为 `HeaderStrip`，只有非零事实才渲染（P2-2）。 */
  const renderStats = () => (
    <HeaderStrip
      name="bill"
      stats={[
        {
          label: '本月已付',
          value: formatMoneyByCurrency(stats.monthPaidByCurrency, formatMoney),
          hint: `${stats.monthPaidCount} 笔已付（按操作留痕）`,
          icon: Check,
        },
        {
          label: '未来 7 天待扣',
          value: formatMoneyByCurrency(stats.upcoming7ByCurrency, formatMoney),
          hint: `${stats.upcoming7Count} 笔将扣`,
          tone: stats.upcoming7Count > 0 ? 'accent' : 'default',
          icon: BellRing,
        },
        {
          label: '订阅年化成本',
          value: formatMoneyByCurrency(stats.annualSubscriptionByCurrency, formatMoney),
          hint: '按周期折算一年',
        },
      ]}
    />
  );

  /** 应用内待扣横幅（v1 提醒方案：未来 7 天 + 逾期，不做系统推送）。 */
  const renderReminderBanner = () => {
    if (stats.overdueCount === 0 && stats.upcoming7Count === 0) return null;
    const overduePart = stats.overdueCount > 0
      ? `逾期 ${stats.overdueCount} 笔（${formatMoneyByCurrency(stats.overdueByCurrency, formatMoney)}）`
      : null;
    const upcomingPart = stats.upcoming7Count > 0
      ? `未来 7 天待扣 ${stats.upcoming7Count} 笔（${formatMoneyByCurrency(stats.upcoming7ByCurrency, formatMoney)}）`
      : null;
    return (
      <HeaderStrip
        name="bill-reminder"
        bannerTone={stats.overdueCount > 0 ? 'danger' : 'accent'}
        banner={
          <>
            {overduePart && (
              <span className="font-medium text-status-danger">{overduePart}</span>
            )}
            {overduePart && upcomingPart && ' · '}
            {upcomingPart}
            {' —— 建议尽快处理'}
          </>
        }
      />
    );
  };

  const renderList = () => {
    if (bills.length === 0) {
      return (
        <EmptyState
          icon={Wallet}
          title="还没有账单"
          description="在上方输入名称与金额快速添加，或点击「新建账单」补全计费周期、下次扣款日与分类。"
          action={
            <>
              {onCreate && (
                <button
                  type="button"
                  onClick={onCreate}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  新建账单
                </button>
              )}
              {onGoCapture && (
                <button
                  type="button"
                  onClick={onGoCapture}
                  className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      );
    }

    return (
      <div className="overflow-hidden rounded-lg border border-line bg-surface py-1">
        <div className="divide-y divide-line/60">
          {visibleBills.map((obj) => {
            const status = billStatusOf(obj);
            const amount = billAmountOf(obj);
            const currency =
              typeof obj.payload?.currency === 'string' && obj.payload.currency
                ? obj.payload.currency
                : 'CNY';
            const dueRaw =
              typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
            const due = dueRaw ? formatBillDueMeta(dueRaw, now) : null;
            const category =
              typeof obj.payload?.category === 'string' ? obj.payload.category.trim() : '';
            const account =
              typeof obj.payload?.account === 'string' ? obj.payload.account.trim() : '';
            return (
              <div
                key={obj.object_id}
                data-object-row={obj.object_id}
                className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-muted/60"
              >
                <button
                  type="button"
                  onClick={() => onSelect(obj)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <StatusBadge specUrn={SPEC_URNS.BILL} status={status} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate ${TYPE_SCALE.cardTitle} text-ink`}>
                      {String(obj.payload?.title ?? '未命名账单')}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {category && <MetaChip tone="muted">{category}</MetaChip>}
                      {account && <MetaChip tone="muted">{account}</MetaChip>}
                      {due && (
                        <MetaChip
                          tone={due.soon ? 'accent' : 'muted'}
                          className={
                            due.overdue
                              ? 'border-red-500/40 text-red-600 dark:text-red-400'
                              : due.soon
                                ? 'font-medium'
                                : ''
                          }
                        >
                          {due.text}
                        </MetaChip>
                      )}
                      <TagRow tags={obj.tags ?? []} max={3} />
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span
                      className={`block text-[15px] font-semibold tabular-nums ${
                        status === 'cancelled' ? 'text-ink-muted line-through' : 'text-ink'
                      }`}
                    >
                      {formatMoney(amount, currency)}
                    </span>
                    <span className="block text-[10px] leading-3.5 text-ink-muted">
                      {typeof obj.payload?.billing_cycle === 'string' ? obj.payload.billing_cycle : ''}
                    </span>
                  </span>
                </button>
                {onMarkPaid && status !== 'paid' && status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => void onMarkPaid(obj)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    标记已付
                  </button>
                )}
                {status === 'paid' && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-status-success">
                    <Check className="h-3 w-3" aria-hidden="true" />
                    已付
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <ObjectPageHeader
        icon={Wallet}
        title="账单"
        description="记账与订阅付费提醒：按下次扣款日排序、即将扣款高亮，标记已付自动推算下一周期。"
        meta={`${bills.length} 笔账单`}
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              新建账单
            </button>
          ) : undefined
        }
      />

      {renderStats()}

      {renderReminderBanner()}

      {onQuickCreate && (
        <form
          onSubmit={handleQuickSubmit}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 transition-colors focus-within:border-accent"
        >
          <Plus className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => {
              setQuickTitle(e.target.value);
              if (quickError) setQuickError(null);
            }}
            disabled={quickSaving}
            placeholder="账单名称，如 房租 / iCloud"
            aria-label="快速添加账单名称"
            className={`min-w-[140px] flex-1 bg-transparent ${TYPE_SCALE.quickAddInput} text-ink placeholder:text-ink-muted focus:outline-none disabled:opacity-60`}
          />
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min={0}
            value={quickAmount}
            onChange={(e) => {
              setQuickAmount(e.target.value);
              if (quickError) setQuickError(null);
            }}
            disabled={quickSaving}
            placeholder="金额"
            aria-label="快速添加账单金额"
            className={`w-24 rounded-md border border-line bg-canvas px-2 py-1 ${TYPE_SCALE.quickAddInput} text-ink tabular-nums placeholder:text-ink-muted focus:border-accent focus:outline-none disabled:opacity-60`}
          />
          <button
            type="submit"
            disabled={quickSaving}
            className="rounded-md border border-line-strong bg-surface px-3 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent disabled:opacity-50"
          >
            {quickSaving ? '添加中…' : '添加'}
          </button>
          {quickError && (
            <span className="w-full text-[11px] text-red-600 dark:text-red-400">{quickError}</span>
          )}
        </form>
      )}

      {bills.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CountLine total={bills.length} shown={visibleBills.length} unit="笔账单" name="bill" />
          <div className="flex items-center gap-2">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在账单中搜索"
              name="bill"
              resultAnnouncement={`账单：${visibleBills.length} 笔`}
              onClear={() => setSearchQuery('')}
            />
            <SortSelect
              options={BILL_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="账单排序方式"
              specUrn={SPEC_URNS.BILL}
            />
          </div>
        </div>
      )}

      <div className="min-w-0">{renderList()}</div>
    </div>
  );
}
