import { Repeat } from 'lucide-react'
import { bumpDataVersion, getApi } from '../../api'
import { useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { useSubscriptions } from '../../hooks/useSpendlyData'
import { formatMoney, formatShortDate } from '../../lib/format'

export function SubscriptionsPage() {
  useShellHeader('Subscriptions')
  const subsQ = useSubscriptions()

  if (subsQ.status === 'loading') return <PageSkeleton />
  if (subsQ.status === 'error') {
    return <ErrorState error={subsQ.error} onRetry={subsQ.refetch} />
  }

  const all = subsQ.data ?? []
  const pending = all.filter((s) => s.status === 'pending')
  const active = all.filter((s) => s.status !== 'pending')

  const monthlyMinor = active.reduce((sum, s) => sum + s.eachTimeMinor, 0)
  const yearlyMinor = active.reduce((sum, s) => sum + s.perYearMinor, 0)
  const nextUp = active[0]

  const confirm = async (id: string) => {
    await getApi().subscriptions.confirm(id)
    bumpDataVersion()
  }

  const dismiss = async (id: string) => {
    await getApi().subscriptions.dismiss(id)
    bumpDataVersion()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
        <Card className="py-3 px-4">
          <div className="text-[12px] text-ink2">Per month</div>
          <div className="text-[22px] font-semibold">
            {formatMoney(monthlyMinor, 'USD')}
          </div>
          <div className="text-[12px] text-muted">
            {active.length} active subscriptions
          </div>
        </Card>
        <Card className="py-3 px-4">
          <div className="text-[12px] text-ink2">Per year</div>
          <div className="text-[22px] font-semibold">
            {formatMoney(yearlyMinor, 'USD')}
          </div>
          <div className="text-[12px] text-muted">At current prices</div>
        </Card>
        <Card className="py-3 px-4 col-span-2 md:col-span-1">
          <div className="text-[12px] text-ink2">Next charge</div>
          <div className="text-[22px] font-semibold">
            {nextUp ? formatShortDate(nextUp.nextChargeDate) : '—'}
          </div>
          <div className="text-[12px] text-muted">
            {nextUp
              ? `${nextUp.service} · ${formatMoney(nextUp.eachTimeMinor, nextUp.currency)}`
              : 'No active charges'}
          </div>
        </Card>
      </div>

      {pending.map((item) => (
        <div
          key={item.id}
          className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-[10px] bg-accent-wash text-ink"
        >
          <Repeat className="w-4 h-4 flex-none text-accent-ink" />
          <span className="flex-1 min-w-[200px]">
            <b>{item.service} looks like a subscription.</b>{' '}
            {item.confidenceNote}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => void dismiss(item.id)}>
              Not a subscription
            </Button>
            <Button size="sm" variant="primary" onClick={() => void confirm(item.id)}>
              Track it
            </Button>
          </div>
        </div>
      ))}

      {active.length === 0 ? (
        <EmptyState
          title="No recurring subscriptions yet"
          description="Import two or more monthly statements so Spendly can detect recurring charges."
        />
      ) : (
        <Card className="p-0 overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[540px]">
            <thead>
              <tr className="border-b border-line text-[12px] text-muted">
                <th className="px-3 h-8 font-medium">Service</th>
                <th className="px-3 h-8 font-medium">Billed</th>
                <th className="px-3 h-8 font-medium">Last charge</th>
                <th className="px-3 h-8 font-medium">Next charge</th>
                <th className="px-3 h-8 font-medium text-right">Each time</th>
                <th className="px-3 h-8 font-medium text-right">Per year</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {active.map((sub) => (
                <tr key={sub.id}>
                  <td className="px-3 h-10 font-medium">
                    <span className="inline-flex items-center gap-2">
                      <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2">
                        {sub.service[0]}
                      </span>
                      {sub.service}
                    </span>
                  </td>
                  <td className="px-3 h-10 text-muted">{sub.cadenceLabel}</td>
                  <td className="px-3 h-10 text-muted">
                    {formatShortDate(sub.lastChargeDate)}
                  </td>
                  <td className="px-3 h-10">{formatShortDate(sub.nextChargeDate)}</td>
                  <td className="px-3 h-10 text-right">
                    {formatMoney(sub.eachTimeMinor, sub.currency)}
                  </td>
                  <td className="px-3 h-10 text-right">
                    {formatMoney(sub.perYearMinor, sub.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
