import { AlertTriangle, Plus, Repeat, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import { useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Chip } from '../../components/ui/Chip'
import { useSubscriptions } from '../../hooks/useSpendlyData'
import { formatMoney, formatShortDate, parseMoneyMinor } from '../../lib/format'
import { useUiStore } from '../../stores/useUiStore'

type SortKey = 'cost' | 'next' | 'name'

const CADENCE_MULTIPLIERS: Record<string, number> = {
  Monthly: 12,
  'Every 2 weeks': 26,
  Weekly: 52,
  Yearly: 1,
}

export function SubscriptionsPage() {
  const [sortBy, setSortBy] = useState<SortKey>('cost')
  const [addOpen, setAddOpen] = useState(false)
  const [serviceName, setServiceName] = useState('')
  const [cadence, setCadence] = useState('Monthly')
  const [amountInput, setAmountInput] = useState('')
  const [nextDate, setNextDate] = useState(() =>
    new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
  )
  const showToast = useUiStore((s) => s.showToast)

  const headerRight = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <select
          aria-label="Sort subscriptions"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
        >
          <option value="cost">Sort: cost</option>
          <option value="next">Sort: next charge</option>
          <option value="name">Sort: name</option>
        </select>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Add</span>
        </Button>
      </div>
    ),
    [sortBy],
  )
  useShellHeader('Subscriptions', headerRight)

  const subsQ = useSubscriptions()
  const all = useMemo(() => subsQ.data ?? [], [subsQ.data])
  const pending = useMemo(
    () => all.filter((s) => s.status === 'pending'),
    [all],
  )
  const active = useMemo(() => {
    const list = all.filter((s) => s.status !== 'pending')
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.service.localeCompare(b.service)
      if (sortBy === 'next') return a.nextChargeDate.localeCompare(b.nextChargeDate)
      return b.perYearMinor - a.perYearMinor
    })
  }, [all, sortBy])

  if (subsQ.status === 'loading') return <PageSkeleton />
  if (subsQ.status === 'error') {
    return <ErrorState error={subsQ.error} onRetry={subsQ.refetch} />
  }

  const monthlyMinor = active
    .filter((s) => s.status !== 'possibly-cancelled')
    .reduce((sum, s) => sum + Math.round(s.perYearMinor / 12), 0)
  const yearlyMinor = active
    .filter((s) => s.status !== 'possibly-cancelled')
    .reduce((sum, s) => sum + s.perYearMinor, 0)
  const nextUp = [...active]
    .filter((s) => s.status !== 'possibly-cancelled')
    .sort((a, b) => a.nextChargeDate.localeCompare(b.nextChargeDate))[0]

  const confirm = async (id: string, name: string) => {
    await getApi().subscriptions.confirm(id)
    bumpDataVersion()
    showToast(`Tracking ${name}`)
  }

  const dismiss = async (id: string) => {
    await getApi().subscriptions.dismiss(id)
    bumpDataVersion()
    showToast('Dismissed detection')
  }

  const remove = async (id: string, name: string) => {
    await getApi().subscriptions.remove(id)
    bumpDataVersion()
    showToast(`Removed ${name}`)
  }

  const handleAdd = async () => {
    const minor = parseMoneyMinor(amountInput)
    if (!serviceName.trim() || !minor || minor <= 0) return
    const mult = CADENCE_MULTIPLIERS[cadence] ?? 12
    await getApi().subscriptions.create({
      service: serviceName.trim(),
      cadenceLabel: cadence,
      nextChargeDate: nextDate,
      eachTimeMinor: minor,
      perYearMinor: minor * mult,
      currency: 'USD',
    })
    bumpDataVersion()
    setAddOpen(false)
    setServiceName('')
    setAmountInput('')
    showToast(`Added ${serviceName.trim()}`)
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
            {active.filter((s) => s.status !== 'possibly-cancelled').length}{' '}
            active subscriptions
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
            {formatMoney(item.eachTimeMinor, item.currency)} ·{' '}
            {item.confidenceNote}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => void dismiss(item.id)}>
              Not a subscription
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void confirm(item.id, item.service)}
            >
              Track it
            </Button>
          </div>
        </div>
      ))}

      {active.length === 0 ? (
        <EmptyState
          title="No recurring subscriptions tracked yet"
          description="Import two or more statements so Spendly can detect recurring charges, or add a subscription manually."
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              Add subscription
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile compact list */}
          <Card className="md:hidden py-1 px-3.5 divide-y divide-line">
            {active.map((sub) => (
              <div
                key={sub.id}
                className="py-3 flex items-center gap-2.5"
              >
                <span className="w-7 h-7 rounded-[8px] bg-sunken border border-line grid place-items-center text-[12px] font-semibold text-ink2 flex-none">
                  {sub.service[0]}
                </span>
                <div className="flex-1 min-w-0">
                  <Link
                    to={`/transactions?q=${encodeURIComponent(sub.service)}`}
                    className="block font-medium text-ink no-underline truncate"
                  >
                    {sub.service}
                  </Link>
                  <div className="text-[12px] text-muted">
                    {sub.cadenceLabel} · next {formatShortDate(sub.nextChargeDate)}
                  </div>
                </div>
                <div className="text-right">
                  <div>{formatMoney(sub.eachTimeMinor, sub.currency)}</div>
                  <div className="text-[11px] text-muted">
                    {formatMoney(sub.perYearMinor, sub.currency)} / yr
                  </div>
                </div>
              </div>
            ))}
          </Card>

          {/* Tablet / desktop table */}
          <Card className="hidden md:block p-0 overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[600px]">
              <thead>
                <tr className="border-b border-line text-[12px] text-muted">
                  <th className="px-3 h-8 font-medium">Service</th>
                  <th className="px-3 h-8 font-medium">Billed</th>
                  <th className="px-3 h-8 font-medium hidden lg:table-cell">
                    Last charge
                  </th>
                  <th className="px-3 h-8 font-medium">Next charge</th>
                  <th className="px-3 h-8 font-medium text-right">Each time</th>
                  <th className="px-3 h-8 font-medium text-right">Per year</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {active.map((sub) => (
                  <tr
                    key={sub.id}
                    className={
                      sub.status === 'possibly-cancelled' ? 'opacity-65' : ''
                    }
                  >
                    <td className="px-3 h-11 font-medium">
                      <span className="inline-flex items-center gap-2 flex-wrap">
                        <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2 flex-none">
                          {sub.service[0]}
                        </span>
                        <Link
                          to={`/transactions?q=${encodeURIComponent(sub.service)}`}
                          className="text-ink no-underline hover:underline"
                        >
                          {sub.service}
                        </Link>
                        {sub.status === 'price-changed' ? (
                          <Chip tone="warn" title={sub.confidenceNote}>
                            <AlertTriangle className="w-3 h-3" />
                            Price changed
                          </Chip>
                        ) : sub.status === 'possibly-cancelled' ? (
                          <Chip title={sub.confidenceNote}>
                            Possibly cancelled
                          </Chip>
                        ) : null}
                      </span>
                    </td>
                    <td className="px-3 h-11 text-muted">{sub.cadenceLabel}</td>
                    <td className="px-3 h-11 text-muted hidden lg:table-cell">
                      {formatShortDate(sub.lastChargeDate)}
                    </td>
                    <td className="px-3 h-11">
                      {formatShortDate(sub.nextChargeDate)}
                    </td>
                    <td className="px-3 h-11 text-right">
                      {formatMoney(sub.eachTimeMinor, sub.currency)}
                    </td>
                    <td className="px-3 h-11 text-right">
                      {formatMoney(sub.perYearMinor, sub.currency)}
                    </td>
                    <td className="px-2 h-11 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="w-7 h-7 text-muted hover:text-crit-ink"
                        aria-label={`Remove ${sub.service}`}
                        onClick={() => void remove(sub.id, sub.service)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {/* Add subscription dialog */}
      {addOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-sub-title"
          className="fixed inset-0 z-50 grid place-items-end md:place-items-center p-0 md:p-4"
          style={{ backgroundColor: 'var(--scrim)' }}
        >
          <div
            className="w-full md:max-w-[420px] bg-surface border border-line rounded-t-[16px] md:rounded-[12px] p-5"
            style={{ boxShadow: 'var(--shadow)' }}
          >
            <h2
              id="add-sub-title"
              className="font-display text-[18px] font-semibold m-0 mb-3"
            >
              Add subscription
            </h2>

            <div className="flex flex-col gap-3 mb-4">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-muted">Service name</span>
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="e.g. Spotify"
                  className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Amount ($)</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="15.49"
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Billed</span>
                  <select
                    value={cadence}
                    onChange={(e) => setCadence(e.target.value)}
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  >
                    {Object.keys(CADENCE_MULTIPLIERS).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-muted">Next charge date</span>
                <input
                  type="date"
                  value={nextDate}
                  onChange={(e) => setNextDate(e.target.value)}
                  className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <Button onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!serviceName.trim() || !parseMoneyMinor(amountInput)}
                onClick={() => void handleAdd()}
              >
                Save subscription
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
