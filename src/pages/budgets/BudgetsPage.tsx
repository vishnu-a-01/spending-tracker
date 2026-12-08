import { AlertTriangle, Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Card } from '../../components/ui/Card'
import { CategoryDot } from '../../components/ui/CategoryDot'
import { Chip } from '../../components/ui/Chip'
import { useBudgets } from '../../hooks/useSpendlyData'
import { formatMoney } from '../../lib/format'

function currentYearMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function BudgetsPage() {
  const [month, setMonth] = useState(currentYearMonth)
  const headerRight = useMemo(
    () => (
      <input
        type="month"
        aria-label="Budget month"
        value={month}
        onChange={(e) => setMonth(e.target.value)}
        className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
      />
    ),
    [month],
  )
  useShellHeader('Budgets', headerRight)

  const budgetsQ = useBudgets(month)

  if (budgetsQ.status === 'loading') return <PageSkeleton />
  if (budgetsQ.status === 'error') {
    return <ErrorState error={budgetsQ.error} onRetry={budgetsQ.refetch} />
  }

  const items = budgetsQ.data ?? []
  const totalSpent = items.reduce((acc, b) => acc + b.spentMinor, 0)
  const totalLimit = items.reduce((acc, b) => acc + b.limitMinor, 0)
  const remaining = totalLimit - totalSpent
  const overallRatio = totalLimit > 0 ? Math.min(totalSpent / totalLimit, 1) : 0

  if (items.length === 0) {
    return (
      <EmptyState
        title="No budgets configured"
        description="Set a monthly limit per category to track spending against your plan."
      />
    )
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_260px] gap-4 items-start">
      <Card className="py-1.5 px-4 divide-y divide-line">
        {items.map((b) => {
          const ratio = b.limitMinor > 0 ? b.spentMinor / b.limitMinor : 0
          const over = b.spentMinor > b.limitMinor
          const near = !over && ratio >= 0.85
          const barVar = over ? 'var(--crit)' : near ? 'var(--warn)' : 'var(--accent)'

          return (
            <div
              key={b.id}
              className="grid grid-cols-1 sm:grid-cols-[130px_1fr_160px_132px] items-center gap-2 sm:gap-3.5 py-3"
            >
              <span className="flex items-center gap-2 font-medium">
                <CategoryDot token={b.colorToken} />
                {b.categoryName}
              </span>

              <div
                className="h-2 rounded-full overflow-hidden"
                style={{
                  backgroundColor: `color-mix(in srgb, ${barVar} 20%, var(--surface))`,
                }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(ratio, 1) * 100}%`,
                    backgroundColor: barVar,
                  }}
                />
              </div>

              <div className="sm:text-right">
                {formatMoney(b.spentMinor, b.currency)}{' '}
                <span className="text-[12px] text-muted">
                  of {formatMoney(b.limitMinor, b.currency)}
                </span>
              </div>

              <div className="sm:text-right">
                {over ? (
                  <Chip tone="crit">
                    <AlertTriangle className="w-3 h-3" />
                    Over by {formatMoney(b.spentMinor - b.limitMinor, b.currency)}
                  </Chip>
                ) : near ? (
                  <Chip tone="warn">
                    <AlertTriangle className="w-3 h-3" />
                    Near limit
                  </Chip>
                ) : (
                  <Chip tone="good">
                    <Check className="w-3 h-3" />
                    On track
                  </Chip>
                )}
              </div>
            </div>
          )
        })}
      </Card>

      <div className="flex flex-col gap-4 order-first xl:order-last">
        <Card className="py-3.5 px-4">
          <div className="text-[12px] text-ink2">Left this month</div>
          <div className="text-[22px] font-semibold">
            {formatMoney(remaining, 'USD')}
          </div>
          <div className="text-[12px] text-muted">
            {formatMoney(totalSpent, 'USD')} of {formatMoney(totalLimit, 'USD')} spent
          </div>
          <div
            className="h-2 rounded-full overflow-hidden mt-2.5"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--warn) 20%, var(--surface))',
            }}
          >
            <div
              className="h-full rounded-full bg-warn"
              style={{ width: `${overallRatio * 100}%` }}
            />
          </div>
        </Card>

        <p className="text-[12px] text-muted m-0">
          Limits repeat every month until you change them.
        </p>
      </div>
    </div>
  )
}
