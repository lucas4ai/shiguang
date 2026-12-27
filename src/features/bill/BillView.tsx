/**
 * 账单视图（ADR-005 定稿 §0/§5）：列表 + 页头三行统计 + 应用内待扣横幅。
 * 日历视图已按仲裁删除（180 行无增量价值）；统计按币种分组，禁止跨币种相加；
 * `now` 不冻结（keep-alive 面板跨天后依然正确）。
 */
import { useMemo, useState } from 'react';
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
  ListTools,
  MetaChip,
  SearchInput,
  ObjectPageHeader,
  StatusBadge,
  TagRow,
} from '../../components/shared';
import { DENSITY } from '../../design';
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
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
}

export default function BillView({
  objects,
  ops,
  onSelect,
  onMarkPaid,
  onCreate,
  onGoCapture,
}: BillViewProps) {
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

  /** S1.5 摘要槽：只保留 label+value 两行紧凑 stat（无 hint 解释行）。 */
  const renderStats = () => (
    <HeaderStrip
      name="bill"
      stats={[
        {
          label: '本月已付',
          value: formatMoneyByCurrency(stats.monthPaidByCurrency, formatMoney),
          icon: Check,
        },
        {
          label: '未来 7 天待扣',
          value: formatMoneyByCurrency(stats.upcoming7ByCurrency, formatMoney),
          tone: stats.upcoming7Count > 0 ? 'accent' : 'default',
          icon: BellRing,
        },
        {
          label: '订阅年化成本',
          value: formatMoneyByCurrency(stats.annualSubscriptionByCurrency, formatMoney),
        },
      ]}
    />
  );

  const renderList = () => {
    if (bills.length === 0) {
      return (
        <EmptyState
          icon={Wallet}
          title="还没有账单"
          description="点「新建账单」或直接说一句话。"
          action={
            <>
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
                className={`flex items-center gap-3 ${DENSITY.rowPadding} transition-colors hover:bg-surface-muted/60`}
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
                      className={`block text-[14px] font-semibold tabular-nums ${
                        status === 'cancelled' ? 'text-ink-muted line-through' : 'text-ink'
                      }`}
                    >
                      {formatMoney(amount, currency)}
                    </span>
                    <span className="block text-[11px] leading-4 text-ink-muted">
                      {typeof obj.payload?.billing_cycle === 'string' ? obj.payload.billing_cycle : ''}
                    </span>
                  </span>
                </button>
                {onMarkPaid && status !== 'paid' && status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => void onMarkPaid(obj)}
                    className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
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
    <div className={DENSITY.sectionGap}>
      <ObjectPageHeader
        icon={Wallet}
        title="账单"
        descriptionTitle="记账与订阅付费提醒：按下次扣款日排序、即将扣款高亮，标记已付自动推算下一周期。"
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建账单"
              title="新建账单"
              className={DENSITY.button.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建账单</span>
            </button>
          ) : undefined
        }
      />

      {renderStats()}

      {bills.length > 0 && (
        <div className="flex items-center justify-between gap-2">
          <CountLine
            total={bills.length}
            shown={visibleBills.length}
            unit="笔账单"
            extra={stats.overdueCount > 0 ? <span>{stats.overdueCount} 笔已逾期</span> : undefined}
            name="bill"
          />
          <ListTools
            name="bill"
            search={
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                ariaLabel="在账单中搜索"
                name="bill"
                resultAnnouncement={`账单：${visibleBills.length} 笔`}
                onClear={() => setSearchQuery('')}
              />
            }
            sort={
              <SortSelect
                options={BILL_SORT_OPTIONS}
                value={sortBy}
                onChange={setSortBy}
                ariaLabel="账单排序方式"
                specUrn={SPEC_URNS.BILL}
              />
            }
          />
        </div>
      )}

      <div className="min-w-0">{renderList()}</div>
    </div>
  );
}
