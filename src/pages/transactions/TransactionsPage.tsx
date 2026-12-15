import { ArrowDown, ArrowUp, EyeOff, Search, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import type { Transaction, TxDirection } from '../../api/types'
import { useShellActions, useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { CategoryDot } from '../../components/ui/CategoryDot'
import { Chip } from '../../components/ui/Chip'
import {
  useAccounts,
  useCategories,
  useRules,
  useTransactions,
} from '../../hooks/useSpendlyData'
import { formatLongDate, formatMoney, formatShortDate } from '../../lib/format'

type SortField = 'date' | 'merchant' | 'amount'
type SortDir = 'asc' | 'desc'

const PAGE_SIZE = 50

export function TransactionsPage() {
  useShellHeader('Transactions')
  const { triggerFilePicker } = useShellActions()
  const [searchParams, setSearchParams] = useSearchParams()

  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [fromDate, setFromDate] = useState(searchParams.get('from') ?? '')
  const [toDate, setToDate] = useState(searchParams.get('to') ?? '')
  const [accountId, setAccountId] = useState(searchParams.get('account') ?? 'all')
  const [categoryId, setCategoryId] = useState(
    searchParams.get('category') ?? 'all',
  )
  const [direction, setDirection] = useState<TxDirection>(
    (searchParams.get('dir') as TxDirection) || 'all',
  )
  const [sortBy, setSortBy] = useState<SortField>(
    (searchParams.get('sort') as SortField) || 'date',
  )
  const [sortDir, setSortDir] = useState<SortDir>(
    (searchParams.get('order') as SortDir) || 'desc',
  )
  const [page, setPage] = useState(1)

  const [selectedTxId, setSelectedTxId] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [merchantDraft, setMerchantDraft] = useState('')
  const [savedToast, setSavedToast] = useState(false)

  // Keep URL query params synced with active filters
  useEffect(() => {
    const next = new URLSearchParams()
    if (search.trim()) next.set('q', search.trim())
    if (fromDate) next.set('from', fromDate)
    if (toDate) next.set('to', toDate)
    if (accountId !== 'all') next.set('account', accountId)
    if (categoryId !== 'all') next.set('category', categoryId)
    if (direction !== 'all') next.set('dir', direction)
    if (sortBy !== 'date') next.set('sort', sortBy)
    if (sortDir !== 'desc') next.set('order', sortDir)
    setSearchParams(next, { replace: true })
  }, [
    search,
    fromDate,
    toDate,
    accountId,
    categoryId,
    direction,
    sortBy,
    sortDir,
    setSearchParams,
  ])

  const txQ = useTransactions(
    {
      search,
      range: fromDate || toDate ? { from: fromDate, to: toDate } : undefined,
      accountId,
      categoryId,
      direction,
      sortBy,
      sortDir,
    },
    { page, pageSize: PAGE_SIZE },
  )
  const categoriesQ = useCategories()
  const accountsQ = useAccounts()
  const rulesQ = useRules()

  const categories = useMemo(() => categoriesQ.data ?? [], [categoriesQ.data])
  const accounts = accountsQ.data ?? []
  const rules = useMemo(() => rulesQ.data ?? [], [rulesQ.data])

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )

  const selectedTx: Transaction | null = useMemo(() => {
    if (!selectedTxId || !txQ.data) return null
    return txQ.data.items.find((t) => t.id === selectedTxId) ?? null
  }, [selectedTxId, txQ.data])

  const openDrawer = (tx: Transaction) => {
    setSelectedTxId(tx.id)
    setNoteDraft(tx.note ?? '')
    setMerchantDraft(tx.merchant)
    setSavedToast(false)
  }

  const hasActiveFilters = Boolean(
    search.trim() ||
      fromDate ||
      toDate ||
      accountId !== 'all' ||
      categoryId !== 'all' ||
      direction !== 'all',
  )

  const clearFilters = () => {
    setSearch('')
    setFromDate('')
    setToDate('')
    setAccountId('all')
    setCategoryId('all')
    setDirection('all')
    setPage(1)
  }

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortBy(field)
      setSortDir(field === 'merchant' ? 'asc' : 'desc')
    }
    setPage(1)
  }

  const flashSaved = () => {
    setSavedToast(true)
    setTimeout(() => setSavedToast(false), 1400)
  }

  const handleCategoryUpdate = async (tx: Transaction, nextCategoryId: string) => {
    await getApi().transactions.update(tx.id, {
      categoryId: nextCategoryId || null,
    })
    bumpDataVersion()
    flashSaved()
  }

  const handleNoteSave = async (tx: Transaction) => {
    if ((tx.note ?? '') === noteDraft) return
    await getApi().transactions.update(tx.id, { note: noteDraft })
    bumpDataVersion()
    flashSaved()
  }

  const handleMerchantSave = async (tx: Transaction) => {
    const trimmed = merchantDraft.trim()
    if (!trimmed || trimmed === tx.merchant) {
      setMerchantDraft(tx.merchant)
      return
    }
    await getApi().transactions.update(tx.id, { merchant: trimmed })
    bumpDataVersion()
    flashSaved()
  }

  const matchingRule = useMemo(() => {
    if (!selectedTx) return null
    return (
      rules.find(
        (r) =>
          r.merchant.toLowerCase() === selectedTx.merchant.toLowerCase() &&
          r.categoryId === selectedTx.categoryId,
      ) ?? null
    )
  }, [rules, selectedTx])

  const handleRuleToggle = async () => {
    if (!selectedTx || !selectedTx.categoryId) return
    if (matchingRule) {
      await getApi().rules.remove(matchingRule.id)
    } else {
      await getApi().rules.create({
        merchant: selectedTx.merchant,
        categoryId: selectedTx.categoryId,
      })
    }
    bumpDataVersion()
    flashSaved()
  }

  const handleIgnoreAccountToggle = async () => {
    if (!selectedTx?.counterpartyAccount) return
    if (selectedTx.ignored) {
      await getApi().ignoredAccounts.remove(selectedTx.counterpartyAccount)
    } else {
      await getApi().ignoredAccounts.add(
        selectedTx.counterpartyAccount,
        selectedTx.counterpartyAccount,
      )
    }
    bumpDataVersion()
    flashSaved()
  }

  const totalCount = txQ.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  const sortIndicator = (field: SortField) => {
    if (sortBy !== field) return null
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 inline ml-1" />
    )
  }

  return (
    <div className="flex flex-col gap-3.5 h-full">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-muted">
            <Search className="w-3.5 h-3.5 flex-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Merchant, note or amount"
              className="bg-transparent border-0 outline-none text-ink text-[13px] w-44"
            />
          </label>

          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value)
              setPage(1)
            }}
            className="h-8 px-2 rounded-[6px] border border-line-strong bg-surface text-ink text-[12px]"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value)
              setPage(1)
            }}
            className="h-8 px-2 rounded-[6px] border border-line-strong bg-surface text-ink text-[12px]"
          />

          <select
            aria-label="Account"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value)
              setPage(1)
            }}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.mask ? ` ••${a.mask}` : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Category"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value)
              setPage(1)
            }}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">All categories</option>
            <option value="uncategorized">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Direction"
            value={direction}
            onChange={(e) => {
              setDirection(e.target.value as TxDirection)
              setPage(1)
            }}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">In and out</option>
            <option value="out">Money out</option>
            <option value="in">Money in</option>
          </select>

          {hasActiveFilters ? (
            <Button size="sm" variant="ghost" onClick={clearFilters}>
              Clear
            </Button>
          ) : null}
        </div>

        {txQ.data ? (
          <span className="text-[12px] text-muted whitespace-nowrap">
            {formatMoney(txQ.data.totals.outMinor, txQ.data.totals.currency)} out ·{' '}
            {formatMoney(txQ.data.totals.inMinor, txQ.data.totals.currency)} in
            {txQ.data.totals.ignoredCount ? (
              <span> · {txQ.data.totals.ignoredCount} ignored</span>
            ) : null}
          </span>
        ) : null}
      </div>

      {/* Main ledger + responsive detail drawer */}
      {txQ.status === 'loading' ? (
        <PageSkeleton />
      ) : txQ.status === 'error' ? (
        <ErrorState error={txQ.error} onRetry={txQ.refetch} />
      ) : txQ.data && txQ.data.items.length === 0 ? (
        <EmptyState
          title={
            hasActiveFilters ? 'No matching transactions' : 'No transactions yet'
          }
          description={
            hasActiveFilters
              ? 'Try widening your search or clearing one of the active filters.'
              : 'Import a bank or card statement to see your transactions here.'
          }
          action={
            hasActiveFilters ? (
              <Button onClick={clearFilters}>Clear filters</Button>
            ) : (
              <Button variant="primary" onClick={triggerFilePicker}>
                <Upload className="w-3.5 h-3.5" />
                Import statement
              </Button>
            )
          }
        />
      ) : (
        <div
          className={`relative grid gap-4 flex-1 min-h-0 ${
            selectedTx ? 'grid-cols-1 xl:grid-cols-[1fr_310px]' : 'grid-cols-1'
          }`}
        >
          {/* Desktop / tablet table & mobile list */}
          <Card className="p-0 overflow-hidden flex flex-col min-h-0">
            {/* Mobile compact list (<768px) */}
            <div className="md:hidden divide-y divide-line overflow-y-auto px-3.5">
              {(txQ.data?.items ?? []).map((tx) => {
                const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => openDrawer(tx)}
                    className={`w-full text-left bg-transparent border-0 py-3 flex items-center gap-2.5 cursor-pointer ${
                      tx.ignored ? 'opacity-60' : ''
                    }`}
                  >
                    <span className="w-7 h-7 rounded-[8px] bg-sunken border border-line grid place-items-center text-[12px] font-semibold text-ink2 flex-none">
                      {tx.merchant[0]}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium text-ink truncate">
                        {tx.merchant}
                      </span>
                      <span className="flex items-center gap-1.5 text-[12px] text-muted">
                        <span>{formatShortDate(tx.date)}</span>
                        <span>·</span>
                        {tx.ignored ? (
                          <span>Ignored</span>
                        ) : (
                          <>
                            <CategoryDot token={cat?.colorToken} />
                            <span className="truncate">
                              {cat?.name ?? 'Uncategorized'}
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                    <span
                      className={`font-medium whitespace-nowrap ${
                        tx.ignored
                          ? 'line-through text-muted'
                          : tx.amountMinor > 0
                            ? 'text-good-ink'
                            : 'text-ink'
                      }`}
                    >
                      {formatMoney(tx.amountMinor, tx.currency, { signed: true })}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Tablet / desktop table (>=768px) */}
            <div className="hidden md:block overflow-auto flex-1">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 bg-surface z-10">
                  <tr className="border-b border-line text-[12px] text-muted">
                    <th className="px-3 h-8 font-medium w-[92px]">
                      <button
                        type="button"
                        onClick={() => toggleSort('date')}
                        className="bg-transparent border-0 p-0 text-inherit font-inherit cursor-pointer hover:text-ink"
                      >
                        Date{sortIndicator('date')}
                      </button>
                    </th>
                    <th className="px-3 h-8 font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort('merchant')}
                        className="bg-transparent border-0 p-0 text-inherit font-inherit cursor-pointer hover:text-ink"
                      >
                        Merchant{sortIndicator('merchant')}
                      </button>
                    </th>
                    <th className="px-3 h-8 font-medium w-[156px]">Category</th>
                    <th className="px-3 h-8 font-medium text-right w-[124px]">
                      <button
                        type="button"
                        onClick={() => toggleSort('amount')}
                        className="bg-transparent border-0 p-0 text-inherit font-inherit cursor-pointer hover:text-ink"
                      >
                        Amount{sortIndicator('amount')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(txQ.data?.items ?? []).map((tx) => {
                    const cat = tx.categoryId
                      ? categoryMap.get(tx.categoryId)
                      : undefined
                    const active = selectedTx?.id === tx.id
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => openDrawer(tx)}
                        className={`cursor-pointer transition-colors duration-150 ${
                          active ? 'bg-accent-wash' : 'hover:bg-sunken/60'
                        } ${tx.ignored ? 'opacity-60' : ''}`}
                      >
                        <td className="px-3 h-10 text-[12px] text-muted whitespace-nowrap">
                          {formatShortDate(tx.date)}
                        </td>
                        <td className="px-3 h-10 font-medium text-ink">
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2 flex-none">
                              {tx.merchant[0]}
                            </span>
                            <span className="truncate">{tx.merchant}</span>
                            {tx.note ? (
                              <span className="text-[11px] text-muted truncate max-w-[140px]">
                                · {tx.note}
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-3 h-10">
                          <span className="inline-flex items-center gap-1.5">
                            <Chip>
                              <CategoryDot token={cat?.colorToken} />
                              {cat?.name ?? 'Uncategorized'}
                            </Chip>
                            {tx.ignored ? (
                              <Chip>
                                <EyeOff className="w-3 h-3" />
                                Ignored
                              </Chip>
                            ) : null}
                          </span>
                        </td>
                        <td
                          className={`px-3 h-10 text-right whitespace-nowrap ${
                            tx.ignored
                              ? 'line-through text-muted'
                              : tx.amountMinor > 0
                                ? 'text-good-ink'
                                : ''
                          }`}
                        >
                          {formatMoney(tx.amountMinor, tx.currency, {
                            signed: true,
                          })}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination footer */}
            <div className="mt-auto px-3.5 py-2.5 border-t border-line flex items-center justify-between text-[12px] text-muted bg-surface">
              <span>
                {(page - 1) * PAGE_SIZE + 1} to{' '}
                {Math.min(page * PAGE_SIZE, totalCount)} of {totalCount}{' '}
                transaction{totalCount === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </Card>

          {/* Detail Drawer: docked on desktop (xl), overlay on tablet/mobile */}
          {selectedTx ? (
            <div
              className="drawer-backdrop fixed inset-0 z-40 flex justify-end xl:static xl:inset-auto xl:block"
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedTxId(null)
              }}
            >
              <Card
                className="w-full sm:w-[340px] xl:w-full h-full rounded-none sm:rounded-l-[12px] xl:rounded-[10px] flex flex-col gap-4 overflow-y-auto"
                style={{ boxShadow: 'var(--shadow)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold min-w-0">
                    <span className="w-[24px] h-[24px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] text-ink2 flex-none">
                      {selectedTx.merchant[0]}
                    </span>
                    <span className="truncate">{selectedTx.merchant}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {savedToast ? (
                      <span className="text-[11px] text-good-ink font-medium">
                        Saved
                      </span>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Close detail drawer"
                      onClick={() => setSelectedTxId(null)}
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                <div>
                  <div
                    className={`text-[24px] font-semibold leading-tight ${
                      selectedTx.amountMinor > 0 ? 'text-good-ink' : ''
                    }`}
                  >
                    {formatMoney(selectedTx.amountMinor, selectedTx.currency, {
                      signed: true,
                    })}
                  </div>
                  <div className="text-[12px] text-muted mt-0.5">
                    {formatLongDate(selectedTx.date)} · {selectedTx.accountLabel}
                  </div>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Merchant name</span>
                  <input
                    type="text"
                    value={merchantDraft}
                    onChange={(e) => setMerchantDraft(e.target.value)}
                    onBlur={() => void handleMerchantSave(selectedTx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleMerchantSave(selectedTx)
                    }}
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Category</span>
                  <select
                    value={selectedTx.categoryId ?? ''}
                    onChange={(e) =>
                      void handleCategoryUpdate(selectedTx, e.target.value)
                    }
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Note</span>
                  <input
                    type="text"
                    value={noteDraft}
                    placeholder="Add a note"
                    onChange={(e) => setNoteDraft(e.target.value)}
                    onBlur={() => void handleNoteSave(selectedTx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleNoteSave(selectedTx)
                    }}
                    className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                  />
                </label>

                {selectedTx.categoryId ? (
                  <div className="flex items-start justify-between gap-3 pt-1">
                    <span className="text-[13px] text-ink">
                      Always file <b>{selectedTx.merchant}</b> under{' '}
                      <b>{categoryMap.get(selectedTx.categoryId)?.name}</b>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(matchingRule)}
                      onClick={() => void handleRuleToggle()}
                      className={`w-8 h-[18px] rounded-full border-0 relative flex-none cursor-pointer transition-colors duration-150 ${
                        matchingRule ? 'bg-accent' : 'bg-line-strong'
                      }`}
                    >
                      <span
                        className={`block w-3.5 h-3.5 rounded-full bg-on-accent absolute top-[2px] transition-all duration-150 ${
                          matchingRule ? 'right-[2px]' : 'left-[2px]'
                        }`}
                      />
                    </button>
                  </div>
                ) : null}

                {selectedTx.counterpartyAccount ? (
                  <div className="rounded-[8px] border border-line bg-sunken/60 p-3 flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[13px] text-ink font-medium">
                        Ignore all transfers with{' '}
                        <span className="font-mono">
                          {selectedTx.counterpartyAccount}
                        </span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-label={`Ignore all transactions to and from ${selectedTx.counterpartyAccount}`}
                        aria-checked={Boolean(selectedTx.ignored)}
                        onClick={() => void handleIgnoreAccountToggle()}
                        className={`w-8 h-[18px] rounded-full border-0 relative flex-none cursor-pointer transition-colors duration-150 ${
                          selectedTx.ignored ? 'bg-accent' : 'bg-line-strong'
                        }`}
                      >
                        <span
                          className={`block w-3.5 h-3.5 rounded-full bg-on-accent absolute top-[2px] transition-all duration-150 ${
                            selectedTx.ignored ? 'right-[2px]' : 'left-[2px]'
                          }`}
                        />
                      </button>
                    </div>
                    <p className="text-[11.5px] text-muted m-0">
                      Excludes all transactions to and from{' '}
                      <span className="font-mono">
                        {selectedTx.counterpartyAccount}
                      </span>{' '}
                      from totals and Dashboard to prevent double counting
                      between checking and savings.
                    </p>
                  </div>
                ) : null}

                <div className="mt-auto border-t border-line pt-3 flex flex-col gap-1">
                  <div className="text-[12px] text-muted">
                    From the file · row {selectedTx.sourceRowNumber} of{' '}
                    {selectedTx.sourceFileName}
                  </div>
                  <div className="text-[11px] font-mono text-muted">
                    ID: {selectedTx.id}
                  </div>
                  <div className="font-mono text-[12px] mt-1 whitespace-pre-line break-words text-ink2 bg-sunken rounded-[6px] p-2">
                    {selectedTx.rawText}
                  </div>
                </div>
              </Card>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
