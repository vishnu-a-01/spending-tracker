import { Calendar, Search, Table2, BarChart3, Upload } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useShellActions, useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { CategoryDot } from '../../components/ui/CategoryDot'
import {
  useAccounts,
  useCategories,
  useSpendByCategory,
  useSpendOverTime,
  useSpendSummary,
  useTopMerchants,
  useTransactions,
  useUpcomingCharges,
} from '../../hooks/useSpendlyData'
import { formatMoney, formatShortDate } from '../../lib/format'
import { useFiltersStore, type PeriodPreset } from '../../stores/useFiltersStore'

const PERIOD_LABELS: { id: PeriodPreset; label: string }[] = [
  { id: 'all-time', label: 'All time' },
  { id: 'this-month', label: 'This month' },
  { id: 'last-3-months', label: 'Last 3 months' },
  { id: 'this-year', label: 'This year' },
  { id: 'custom', label: 'Custom' },
]

function monthEndDate(ym: string): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!y || !m) return `${ym}-31`
  const lastDay = new Date(y, m, 0).getDate()
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
}

function formatAxisCompact(minor: number): string {
  const major = minor / 100
  if (major === 0) return '$0'
  if (major >= 1000) return `$${(major / 1000).toFixed(major % 1000 === 0 ? 0 : 1)}K`
  return `$${Math.round(major)}`
}

export function DashboardPage() {
  const navigate = useNavigate()
  const { triggerFilePicker } = useShellActions()
  const [quickSearch, setQuickSearch] = useState('')
  const [monthTableView, setMonthTableView] = useState(false)
  const [categoryTableView, setCategoryTableView] = useState(false)

  const headerRight = useMemo(
    () => (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const q = quickSearch.trim()
          navigate(q ? `/transactions?q=${encodeURIComponent(q)}` : '/transactions')
        }}
        className="hidden sm:flex items-center gap-2 h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-muted"
      >
        <Search className="w-3.5 h-3.5 flex-none" />
        <input
          type="search"
          value={quickSearch}
          onChange={(e) => setQuickSearch(e.target.value)}
          placeholder="Search transactions"
          aria-label="Search transactions"
          className="bg-transparent border-0 outline-none text-ink text-[13px] w-44"
        />
      </form>
    ),
    [quickSearch, navigate],
  )
  useShellHeader('Dashboard', headerRight)

  const {
    period,
    customRange,
    accountId,
    setPeriod,
    setCustomRange,
    setAccountId,
    getActiveRange,
  } = useFiltersStore()
  const range = getActiveRange()

  const summaryQ = useSpendSummary(range, accountId)
  const seriesQ = useSpendOverTime(range, 'month', accountId)
  const byCategoryQ = useSpendByCategory(range, accountId)
  const merchantsQ = useTopMerchants(range, 5, accountId)
  const upcomingQ = useUpcomingCharges(30)
  const recentQ = useTransactions(
    {
      range: range.from || range.to ? range : undefined,
      accountId: accountId === 'all' ? undefined : accountId,
      excludeIgnored: true,
    },
    { page: 1, pageSize: 5 },
  )
  const accountsQ = useAccounts()
  const categoriesQ = useCategories()

  const categoryMap = useMemo(
    () => new Map((categoriesQ.data ?? []).map((c) => [c.id, c])),
    [categoriesQ.data],
  )

  const activePeriodLabel =
    period === 'custom'
      ? `${range.from || 'Start'} – ${range.to || 'Now'}`
      : (PERIOD_LABELS.find((p) => p.id === period)?.label ?? 'All time')

  const maxCategory = useMemo(() => {
    if (!byCategoryQ.data || byCategoryQ.data.length === 0) return 1
    return Math.max(...byCategoryQ.data.map((c) => c.amountMinor), 1)
  }, [byCategoryQ.data])

  const buildTransactionsLink = (extra: Record<string, string | undefined>) => {
    const params = new URLSearchParams()
    if (range.from) params.set('from', range.from)
    if (range.to) params.set('to', range.to)
    if (accountId !== 'all') params.set('account', accountId)
    for (const [k, v] of Object.entries(extra)) {
      if (v) params.set(k, v)
    }
    const qs = params.toString()
    return qs ? `/transactions?${qs}` : '/transactions'
  }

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
  const totalTxCount = recentQ.data?.total ?? 0

  const noDataAtAll =
    period === 'all-time' &&
    accountId === 'all' &&
    totalTxCount === 0 &&
    (summary?.spent.currentMinor ?? 0) === 0 &&
    (summary?.income.currentMinor ?? 0) === 0

  if (noDataAtAll) {
    return (
      <EmptyState
        title="No spending data yet"
        description="Import a bank or card statement (PDF, Excel or CSV) to see your monthly spending, categories, and top merchants."
        action={
          <Button variant="primary" onClick={triggerFilePicker}>
            <Upload className="w-3.5 h-3.5" />
            Import statement
          </Button>
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Unified filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-line-strong rounded-[6px] bg-surface overflow-hidden">
            {PERIOD_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPeriod(item.id)}
                className={`px-2.5 sm:px-3 h-[30px] text-[12px] sm:text-[13px] border-0 border-r last:border-r-0 border-line cursor-pointer inline-flex items-center gap-1 ${
                  period === item.id
                    ? 'bg-accent-wash text-accent-ink font-semibold'
                    : 'bg-transparent text-ink2 hover:bg-sunken'
                }`}
              >
                {item.id === 'custom' ? (
                  <Calendar className="w-3 h-3" />
                ) : null}
                {item.label}
              </button>
            ))}
          </div>

          {period === 'custom' ? (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Start date"
                value={customRange.from}
                onChange={(e) =>
                  setCustomRange({ ...customRange, from: e.target.value })
                }
                className="h-8 px-2 rounded-[6px] border border-line-strong bg-surface text-ink text-[12px]"
              />
              <span className="text-muted text-[12px]">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customRange.to}
                onChange={(e) =>
                  setCustomRange({ ...customRange, to: e.target.value })
                }
                className="h-8 px-2 rounded-[6px] border border-line-strong bg-surface text-ink text-[12px]"
              />
            </div>
          ) : null}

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

      {/* Four headline KPIs */}
      {summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Spent</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.spent.currentMinor, summary.currency)}
            </div>
            <div className="text-[12px] text-muted">
              {summary.spent.percentChange !== null ? (
                <span
                  className={
                    summary.spent.percentChange > 0
                      ? 'text-crit-ink font-medium'
                      : 'text-good-ink font-medium'
                  }
                >
                  {summary.spent.percentChange > 0 ? '▲' : '▼'}{' '}
                  {Math.abs(summary.spent.percentChange)}% vs prior period
                </span>
              ) : (
                activePeriodLabel
              )}
            </div>
          </Card>

          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Income</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.income.currentMinor, summary.currency)}
            </div>
            <div className="text-[12px] text-muted">
              {summary.income.percentChange !== null ? (
                <span
                  className={
                    summary.income.percentChange >= 0
                      ? 'text-good-ink font-medium'
                      : 'text-crit-ink font-medium'
                  }
                >
                  {summary.income.percentChange >= 0 ? '▲' : '▼'}{' '}
                  {Math.abs(summary.income.percentChange)}% vs prior period
                </span>
              ) : (
                activePeriodLabel
              )}
            </div>
          </Card>

          <Card className="py-3 px-4">
            <div className="text-[12px] text-ink2">Net</div>
            <div className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">
              {formatMoney(summary.net.currentMinor, summary.currency, {
                signed: true,
              })}
            </div>
            <div className="text-[12px] text-muted">
              {summary.net.percentChange !== null
                ? `${summary.net.percentChange > 0 ? '+' : ''}${summary.net.percentChange}% vs prior`
                : 'Income minus spent'}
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

      {/* Main 6-column dashboard grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4">
        {/* Spending over time (Recharts BarChart + table toggle) */}
        <Card className="md:col-span-2 xl:col-span-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold m-0">Spending by month</h2>
              <span className="text-[12px] text-muted">
                Click a bar to inspect that month
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMonthTableView((v) => !v)}
              aria-pressed={monthTableView}
            >
              {monthTableView ? (
                <>
                  <BarChart3 className="w-3.5 h-3.5" />
                  Chart view
                </>
              ) : (
                <>
                  <Table2 className="w-3.5 h-3.5" />
                  View as table
                </>
              )}
            </Button>
          </div>

          {series.length === 0 ? (
            <div className="h-[196px] grid place-items-center text-[13px] text-muted">
              No spending data for this period.
            </div>
          ) : monthTableView ? (
            <div className="max-h-[200px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th className="py-1.5 font-medium">Month</th>
                    <th className="py-1.5 font-medium text-right">Spent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {series.map((pt) => (
                    <tr
                      key={pt.bucket}
                      className="cursor-pointer hover:bg-sunken/60"
                      onClick={() =>
                        navigate(
                          buildTransactionsLink({
                            from: `${pt.bucket}-01`,
                            to: monthEndDate(pt.bucket),
                          }),
                        )
                      }
                    >
                      <td className="py-1.5">{pt.label}</td>
                      <td className="py-1.5 text-right font-medium">
                        {formatMoney(pt.amountMinor, pt.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-[196px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={series}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--line)"
                    strokeDasharray="0"
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--muted)', fontSize: 11 }}
                    axisLine={{ stroke: 'var(--line-strong)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatAxisCompact}
                    tick={{ fill: 'var(--muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--accent-wash)', opacity: 0.45 }}
                    contentStyle={{
                      backgroundColor: 'var(--raised)',
                      border: '1px solid var(--line-strong)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: 'var(--ink)',
                    }}
                    formatter={(val) => [
                      formatMoney(Number(val ?? 0), 'USD'),
                      'Spent',
                    ]}
                  />
                  <Bar
                    dataKey="amountMinor"
                    fill="var(--s1)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(_data, index) => {
                      const bucket = series[index]?.bucket
                      if (!bucket) return
                      navigate(
                        buildTransactionsLink({
                          from: `${bucket}-01`,
                          to: monthEndDate(bucket),
                        }),
                      )
                    }}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        {/* By category */}
        <Card className="xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold m-0">By category</h2>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setCategoryTableView((v) => !v)}
              aria-pressed={categoryTableView}
            >
              {categoryTableView ? 'Bars' : 'Table'}
            </Button>
          </div>

          {categories.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-muted">
              No category totals yet.
            </div>
          ) : categoryTableView ? (
            <div className="max-h-[200px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th className="py-1 font-medium">Category</th>
                    <th className="py-1 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {categories.map((cat) => (
                    <tr
                      key={cat.categoryId}
                      className="cursor-pointer hover:bg-sunken/60"
                      onClick={() =>
                        navigate(
                          buildTransactionsLink({ category: cat.categoryId }),
                        )
                      }
                    >
                      <td className="py-1.5 flex items-center gap-1.5">
                        <CategoryDot token={cat.colorToken} />
                        {cat.categoryName}
                      </td>
                      <td className="py-1.5 text-right">
                        {formatMoney(cat.amountMinor, cat.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex flex-col gap-1 max-h-[200px] overflow-y-auto pr-0.5">
              {categories.slice(0, 8).map((cat) => (
                <Link
                  key={cat.categoryId}
                  to={buildTransactionsLink({ category: cat.categoryId })}
                  className="grid grid-cols-[106px_1fr_76px] items-center gap-2 h-[25px] text-ink no-underline hover:bg-sunken/60 rounded px-1 -mx-1"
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

        {/* Top merchants */}
        <Card className="xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">Top merchants</h2>
            <Link
              to={buildTransactionsLink({})}
              className="text-[12px] text-accent-ink no-underline hover:underline"
            >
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
                <Link
                  key={m.merchant}
                  to={buildTransactionsLink({ q: m.merchant })}
                  className="flex items-center gap-2.5 h-[30px] text-ink no-underline hover:bg-sunken/60 rounded px-1 -mx-1"
                >
                  <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2 flex-none">
                    {m.merchant[0]}
                  </span>
                  <span className="flex-1 min-w-0 truncate">
                    {m.merchant}{' '}
                    <span className="text-[12px] text-muted">
                      · {m.count} {m.count === 1 ? 'visit' : 'visits'}
                    </span>
                  </span>
                  <span>{formatMoney(m.amountMinor, m.currency)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        {/* Upcoming charges */}
        <Card className="xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">Upcoming charges</h2>
            <Link
              to="/subscriptions"
              className="text-[12px] text-accent-ink no-underline hover:underline"
            >
              Subscriptions
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-muted">
              No confirmed recurring charges yet.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {upcoming.slice(0, 5).map((u) => (
                <div
                  key={u.subscriptionId}
                  className="flex items-center gap-2.5 h-[30px]"
                >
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

        {/* Recent transactions */}
        <Card className="md:col-span-2 xl:col-span-2 flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[13px] font-semibold m-0">
              Recent transactions
            </h2>
            <Link
              to={buildTransactionsLink({})}
              className="text-[12px] text-accent-ink no-underline hover:underline"
            >
              View all {totalTxCount > 0 ? totalTxCount : ''}
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-muted">
              No transactions in this period.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {recent.map((tx) => {
                const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
                return (
                  <Link
                    key={tx.id}
                    to={buildTransactionsLink({ q: tx.merchant })}
                    className="flex items-center gap-2.5 h-[30px] text-ink no-underline hover:bg-sunken/60 rounded px-1 -mx-1"
                  >
                    <CategoryDot token={cat?.colorToken} />
                    <span className="flex-1 min-w-0 truncate">
                      {tx.merchant}
                    </span>
                    <span className={tx.amountMinor > 0 ? 'text-good-ink' : ''}>
                      {formatMoney(tx.amountMinor, tx.currency, { signed: true })}
                    </span>
                  </Link>
                )
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
