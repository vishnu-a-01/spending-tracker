import { useMemo } from 'react'
import { Link } from 'react-router'
import { useShellHeader } from '../../app/shellContext'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Card } from '../../components/ui/Card'
import { CategoryDot } from '../../components/ui/CategoryDot'
import {
  useAccounts,
  useSpendByCategory,
  useSpendOverTime,
  useSpendSummary,
  useTopMerchants,
  useTransactions,
  useUpcomingCharges,
} from '../../hooks/useSpendlyData'
import { formatMoney, formatShortDate } from '../../lib/format'
import { useFiltersStore, type PeriodPreset } from '../../stores/useFiltersStore'

const PERIOD_LABELS: { id: Exclude<PeriodPreset, 'custom'>; label: string }[] = [
  { id: 'this-month', label: 'This month' },
  { id: 'last-3-months', label: 'Last 3 months' },
  { id: 'this-year', label: 'This year' },
]

export function DashboardPage() {
  useShellHeader('Dashboard')
  const { period, accountId, setPeriod, setAccountId, getActiveRange } = useFiltersStore()
  const range = getActiveRange()

  const summaryQ = useSpendSummary(range, accountId)
  const seriesQ = useSpendOverTime(range, 'month')
  const byCategoryQ = useSpendByCategory(range)
  const merchantsQ = useTopMerchants(range, 5)
  const upcomingQ = useUpcomingCharges(30)
  const recentQ = useTransactions({}, { page: 1, pageSize: 5 })
  const accountsQ = useAccounts()

  const activePeriodLabel =
    PERIOD_LABELS.find((p) => p.id === period)?.label ?? `${range.from} – ${range.to}`

  const maxCategory = useMemo(() => {
    if (!byCategoryQ.data || byCategoryQ.data.length === 0) return 1
    return Math.max(...byCategoryQ.data.map((c) => c.amountMinor), 1)
  }, [byCategoryQ.data])

  const maxSeries = useMemo(() => {
    if (!seriesQ.data || seriesQ.data.length === 0) return 1
    return Math.max(...seriesQ.data.map((p) => p.amountMinor), 1)
  }, [seriesQ.data])

  if (summaryQ.status === 'loading') return <PageSkeleton />
  if (summaryQ.status === 'error') {
    return <ErrorState error={summaryQ.error} onRetry={summaryQ.refetch} />
  }

  const summary = summaryQ.data
  const series = seriesQ.data ?? []
  const categories = byCategoryQ.data ?? []
  const merchants = merchantsQ.data ?? []
  const upcoming = upcomingQ.data ?? []
  const recent = recentQ.data?.items ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-line-strong rounded-[6px] bg-surface overflow-hidden">
            {PERIOD_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPeriod(item.id)}
                className={`px-3 h-[30px] text-[13px] border-0 border-r last:border-r-0 border-line cursor-pointer ${
                  period === item.id
                    ? 'bg-accent-wash text-accent-ink font-semibold'
                    : 'bg-transparent text-ink2 hover:bg-sunken'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Account filter"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">All accounts</option>
            {(accountsQ.data ?? []).map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
                {acc.mask ? ` ••${acc.mask}` : ''}
              </option>
            ))}
          </select>
        </div>

        {summary?.lastImportLabel ? (
          <span className="text-[12px] text-muted hidden xl:inline">
            {summary.lastImportLabel}
          </span>
        ) : null}
      </div>

      {summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Spent</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.spent.currentMinor, summary.currency)}
            </div>
            <div className="text-[12px] text-muted">
              {summary.spent.percentChange !== null ? (
                <span className="text-crit-ink font-medium">
                  {summary.spent.percentChange > 0 ? '▲' : '▼'}{' '}
                  {Math.abs(summary.spent.percentChange)}% vs previous
                </span>
              ) : (
                'No prior period data'
              )}
            </div>
          </Card>

          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Income</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.income.currentMinor, summary.currency)}
            </div>
            <div className="text-[12px] text-muted">
              {summary.income.percentChange !== null
                ? `${summary.income.percentChange}% vs previous`
                : 'No prior period data'}
            </div>
          </Card>

          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Net</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.net.currentMinor, summary.currency, { signed: true })}
            </div>
            <div className="text-[12px] text-muted">
              {summary.net.percentChange !== null
                ? `${summary.net.percentChange}% vs previous`
                : 'No prior period data'}
            </div>
          </Card>

          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Subscriptions</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.subscriptionsMonthlyMinor, summary.currency)}
            </div>
            <div className="text-[12px] text-muted">
              {summary.activeSubscriptionsCount} active · per month
            </div>
          </Card>
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4">
        <Card className="md:col-span-2 xl:col-span-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">Spending by month</h2>
            <span className="text-[12px] text-muted">{activePeriodLabel}</span>
          </div>
          {series.length === 0 ? (
            <div className="h-[160px] grid place-items-center text-[13px] text-muted">
              No spending data for this period.
            </div>
          ) : (
            <div className="grid grid-cols-12 items-end gap-1.5 h-[160px] pt-4 border-b border-line-strong">
              {series.map((pt) => {
                const pct = Math.max(8, Math.round((pt.amountMinor / maxSeries) * 100))
                return (
                  <div
                    key={pt.bucket}
                    className="flex flex-col items-center justify-end h-full gap-1.5"
                    title={`${pt.label}: ${formatMoney(pt.amountMinor, pt.currency)}`}
                  >
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div
                        className="w-full max-w-[24px] rounded-t-[4px] bg-s1"
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className="text-[11px] text-muted">{pt.label}</span>
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">By category</h2>
            <span className="text-[12px] text-muted">{activePeriodLabel}</span>
          </div>
          {categories.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-muted">
              No category totals yet.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {categories.map((cat) => (
                <Link
                  key={cat.categoryId}
                  to={`/transactions?category=${encodeURIComponent(cat.categoryId)}`}
                  className="grid grid-cols-[106px_1fr_72px] items-center gap-2 h-[25px] text-ink no-underline hover:bg-sunken/60 rounded px-1 -mx-1"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <CategoryDot token={cat.colorToken} />
                    <span className="truncate">{cat.categoryName}</span>
                  </span>
                  <span className="h-2">
                    <span
                      className="block h-full rounded-r-[4px]"
                      style={{
                        width: `${(cat.amountMinor / maxCategory) * 100}%`,
                        backgroundColor: cat.colorToken
                          ? `var(--${cat.colorToken})`
                          : 'var(--line-strong)',
                      }}
                    />
                  </span>
                  <span className="text-right">
                    {formatMoney(cat.amountMinor, cat.currency)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">Top merchants</h2>
            <Link to="/transactions" className="text-[12px] text-accent-ink no-underline hover:underline">
              All merchants
            </Link>
          </div>
          {merchants.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-muted">
              No merchants yet.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {merchants.map((m) => (
                <div key={m.merchant} className="flex items-center gap-2.5 h-[30px]">
                  <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2 flex-none">
                    {m.merchant[0]}
                  </span>
                  <span className="flex-1 min-w-0 truncate">
                    {m.merchant}{' '}
                    <span className="text-[12px] text-muted">· {m.count} visits</span>
                  </span>
                  <span>{formatMoney(m.amountMinor, m.currency)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">Upcoming charges</h2>
            <Link to="/subscriptions" className="text-[12px] text-accent-ink no-underline hover:underline">
              Subscriptions
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-muted">
              No upcoming charges detected.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {upcoming.map((u) => (
                <div key={u.subscriptionId} className="flex items-center gap-2.5 h-[30px]">
                  <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2 flex-none">
                    {u.service[0]}
                  </span>
                  <span className="flex-1 min-w-0 truncate">
                    {u.service}{' '}
                    <span className="text-[12px] text-muted">
                      · {formatShortDate(u.chargeDate)}
                    </span>
                  </span>
                  <span>{formatMoney(u.amountMinor, u.currency)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="md:col-span-2 xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">Recent transactions</h2>
            <Link to="/transactions" className="text-[12px] text-accent-ink no-underline hover:underline">
              View all
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-muted">
              No transactions imported yet.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {recent.map((tx) => (
                <div key={tx.id} className="flex items-center gap-2.5 h-[30px]">
                  <span className="flex-1 min-w-0 truncate">{tx.merchant}</span>
                  <span className={tx.amountMinor > 0 ? 'text-good-ink' : ''}>
                    {formatMoney(tx.amountMinor, tx.currency, { signed: true })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
