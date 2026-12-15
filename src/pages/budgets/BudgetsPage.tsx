import { AlertTriangle, Check, Plus, Sparkles, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import { useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { CategoryDot } from '../../components/ui/CategoryDot'
import { Chip } from '../../components/ui/Chip'
import { useBudgets, useCategories } from '../../hooks/useSpendlyData'
import { formatMoney, parseMoneyMinor } from '../../lib/format'
import { useUiStore } from '../../stores/useUiStore'

function currentYearMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function monthEndDate(ym: string): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!y || !m) return `${ym}-31`
  const lastDay = new Date(y, m, 0).getDate()
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
}

export function BudgetsPage() {
  const [month, setMonth] = useState(currentYearMonth)
  const [addOpen, setAddOpen] = useState(false)
  const [newCategoryId, setNewCategoryId] = useState('')
  const [newLimitInput, setNewLimitInput] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLimitInput, setEditLimitInput] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const showToast = useUiStore((s) => s.showToast)

  const headerRight = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <input
          type="month"
          aria-label="Budget month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
        />
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Add budget</span>
        </Button>
      </div>
    ),
    [month],
  )
  useShellHeader('Budgets', headerRight)

  const budgetsQ = useBudgets(month)
  const categoriesQ = useCategories()

  const items = useMemo(() => budgetsQ.data ?? [], [budgetsQ.data])
  const categories = useMemo(() => categoriesQ.data ?? [], [categoriesQ.data])

  const budgetedCatIds = useMemo(
    () => new Set(items.map((b) => b.categoryId)),
    [items],
  )
  const availableCategories = useMemo(
    () =>
      categories.filter(
        (c) =>
          !budgetedCatIds.has(c.id) &&
          c.id !== 'cat-income' &&
          c.id !== 'cat-transfers',
      ),
    [categories, budgetedCatIds],
  )

  const handleSuggest = async () => {
    setSuggesting(true)
    try {
      const suggested = await getApi().budgets.suggest(month)
      if (suggested.length === 0) {
        showToast('Import transactions first so limits can be suggested.')
        return
      }
      for (const s of suggested) {
        await getApi().budgets.upsert(s)
      }
      bumpDataVersion()
      showToast(`Created ${suggested.length} suggested budgets`)
    } finally {
      setSuggesting(false)
    }
  }

  const handleAddBudget = async () => {
    const catId = newCategoryId || availableCategories[0]?.id
    const minor = parseMoneyMinor(newLimitInput)
    if (!catId || !minor || minor <= 0) return
    await getApi().budgets.upsert({
      categoryId: catId,
      month,
      limitMinor: minor,
      currency: 'USD',
    })
    bumpDataVersion()
    setAddOpen(false)
    setNewCategoryId('')
    setNewLimitInput('')
    showToast('Budget added')
  }

  const handleInlineSave = async (categoryId: string) => {
    const minor = parseMoneyMinor(editLimitInput)
    setEditingId(null)
    if (!minor || minor <= 0) return
    await getApi().budgets.upsert({
      categoryId,
      month,
      limitMinor: minor,
      currency: 'USD',
    })
    bumpDataVersion()
    showToast('Budget limit updated')
  }

  const handleRemove = async (id: string) => {
    await getApi().budgets.remove(id)
    bumpDataVersion()
    showToast('Budget removed')
  }

  if (budgetsQ.status === 'loading') return <PageSkeleton />
  if (budgetsQ.status === 'error') {
    return <ErrorState error={budgetsQ.error} onRetry={budgetsQ.refetch} />
  }

  const totalSpent = items.reduce((acc, b) => acc + b.spentMinor, 0)
  const totalLimit = items.reduce((acc, b) => acc + b.limitMinor, 0)
  const remaining = totalLimit - totalSpent
  const overallRatio = totalLimit > 0 ? Math.min(totalSpent / totalLimit, 1) : 0
  const overallColorVar =
    totalSpent > totalLimit
      ? 'var(--crit)'
      : overallRatio >= 0.85
        ? 'var(--warn)'
        : 'var(--accent)'

  const needsLook = items
    .map((b) => ({
      ...b,
      pct: b.limitMinor > 0 ? Math.round((b.spentMinor / b.limitMinor) * 100) : 0,
    }))
    .filter((b) => b.pct >= 85)
    .sort((a, b) => b.pct - a.pct)

  return (
    <div className="flex flex-col gap-4">
      {items.length === 0 ? (
        <EmptyState
          title="No budgets configured"
          description="Set a monthly limit per category, or let Spendly suggest limits from your last 3 months of spending."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="primary"
                disabled={suggesting}
                onClick={() => void handleSuggest()}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {suggesting ? 'Calculating...' : 'Suggest limits from spending'}
              </Button>
              <Button onClick={() => setAddOpen(true)}>
                <Plus className="w-3.5 h-3.5" />
                Add budget
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_268px] gap-4 items-start">
          <Card className="py-1.5 px-4 divide-y divide-line">
            {items.map((b) => {
              const ratio = b.limitMinor > 0 ? b.spentMinor / b.limitMinor : 0
              const over = b.spentMinor > b.limitMinor
              const near = !over && ratio >= 0.85
              const barVar = over
                ? 'var(--crit)'
                : near
                  ? 'var(--warn)'
                  : 'var(--accent)'
              const isEditing = editingId === b.id

              return (
                <div
                  key={b.id}
                  className="grid grid-cols-1 sm:grid-cols-[136px_1fr_170px_138px_28px] items-center gap-2 sm:gap-3 py-3"
                >
                  <Link
                    to={`/transactions?category=${encodeURIComponent(b.categoryId)}&from=${month}-01&to=${monthEndDate(month)}`}
                    className="flex items-center gap-2 font-medium text-ink no-underline hover:underline truncate"
                  >
                    <CategoryDot token={b.colorToken} />
                    <span className="truncate">{b.categoryName}</span>
                  </Link>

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
                      of{' '}
                      {isEditing ? (
                        <input
                          autoFocus
                          type="text"
                          value={editLimitInput}
                          onChange={(e) => setEditLimitInput(e.target.value)}
                          onBlur={() => void handleInlineSave(b.categoryId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              void handleInlineSave(b.categoryId)
                            } else if (e.key === 'Escape') {
                              setEditingId(null)
                            }
                          }}
                          aria-label={`Edit limit for ${b.categoryName}`}
                          className="w-20 h-6 px-1.5 rounded border border-accent bg-raised text-ink text-[12px] text-right"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(b.id)
                            setEditLimitInput((b.limitMinor / 100).toFixed(2))
                          }}
                          title="Click to edit monthly limit"
                          className="bg-transparent border-0 p-0 text-inherit underline decoration-dotted cursor-pointer hover:text-ink"
                        >
                          {formatMoney(b.limitMinor, b.currency)}
                        </button>
                      )}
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

                  <Button
                    size="icon"
                    variant="ghost"
                    className="w-7 h-7 text-muted hover:text-crit-ink justify-self-end"
                    aria-label={`Remove ${b.categoryName} budget`}
                    onClick={() => void handleRemove(b.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )
            })}
          </Card>

          <div className="flex flex-col md:flex-row xl:flex-col gap-4 order-first xl:order-last">
            <Card className="py-3.5 px-4 flex-1">
              <div className="text-[12px] text-ink2">
                {remaining >= 0 ? 'Left this month' : 'Over budget this month'}
              </div>
              <div
                className={`text-[22px] font-semibold ${
                  remaining < 0 ? 'text-crit-ink' : ''
                }`}
              >
                {formatMoney(Math.abs(remaining), 'USD')}
              </div>
              <div className="text-[12px] text-muted">
                {formatMoney(totalSpent, 'USD')} of {formatMoney(totalLimit, 'USD')}{' '}
                spent
              </div>
              <div
                className="h-2 rounded-full overflow-hidden mt-2.5"
                style={{
                  backgroundColor: `color-mix(in srgb, ${overallColorVar} 20%, var(--surface))`,
                }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${overallRatio * 100}%`,
                    backgroundColor: overallColorVar,
                  }}
                />
              </div>
            </Card>

            {needsLook.length > 0 ? (
              <Card className="py-3.5 px-4 flex-1">
                <h2 className="text-[13px] font-semibold m-0 mb-2">
                  Needs a look
                </h2>
                <div className="divide-y divide-line">
                  {needsLook.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center gap-2 h-[30px]"
                    >
                      <CategoryDot token={b.colorToken} />
                      <span className="flex-1 min-w-0 truncate">
                        {b.categoryName}
                      </span>
                      <span className="text-[12px] text-muted">{b.pct}%</span>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            <p className="text-[12px] text-muted m-0 hidden xl:block">
              Limits repeat every month until you change them. Click any limit to
              edit inline.
            </p>
          </div>
        </div>
      )}

      {/* Add budget dialog */}
      {addOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-budget-title"
          className="fixed inset-0 z-50 grid place-items-end md:place-items-center p-0 md:p-4"
          style={{ backgroundColor: 'var(--scrim)' }}
        >
          <div
            className="w-full md:max-w-[420px] bg-surface border border-line rounded-t-[16px] md:rounded-[12px] p-5"
            style={{ boxShadow: 'var(--shadow)' }}
          >
            <h2
              id="add-budget-title"
              className="font-display text-[18px] font-semibold m-0 mb-3"
            >
              Add monthly budget
            </h2>

            {availableCategories.length === 0 ? (
              <p className="text-ink2 mb-4">
                Every spending category already has a budget. Click any limit in
                the list to edit it inline.
              </p>
            ) : (
              <div className="flex flex-col gap-3 mb-4">
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Category</span>
                  <select
                    value={newCategoryId || availableCategories[0]?.id || ''}
                    onChange={(e) => setNewCategoryId(e.target.value)}
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  >
                    {availableCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">
                    Monthly limit ($)
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={newLimitInput}
                    onChange={(e) => setNewLimitInput(e.target.value)}
                    placeholder="e.g. 400"
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  />
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button onClick={() => setAddOpen(false)}>Cancel</Button>
              {availableCategories.length > 0 ? (
                <Button
                  variant="primary"
                  disabled={!parseMoneyMinor(newLimitInput)}
                  onClick={() => void handleAddBudget()}
                >
                  Save budget
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
