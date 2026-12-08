import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import type { Transaction, TxDirection } from '../../api/types'
import { useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { CategoryDot } from '../../components/ui/CategoryDot'
import { Chip } from '../../components/ui/Chip'
import { useAccounts, useCategories, useTransactions } from '../../hooks/useSpendlyData'
import { formatLongDate, formatMoney, formatShortDate } from '../../lib/format'

export function TransactionsPage() {
  useShellHeader('Transactions')
  const [searchParams, setSearchParams] = useSearchParams()

  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [accountId, setAccountId] = useState(searchParams.get('account') ?? 'all')
  const [categoryId, setCategoryId] = useState(searchParams.get('category') ?? 'all')
  const [direction, setDirection] = useState<TxDirection>(
    (searchParams.get('dir') as TxDirection) || 'all',
  )
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)

  useEffect(() => {
    const next = new URLSearchParams()
    if (search) next.set('q', search)
    if (accountId !== 'all') next.set('account', accountId)
    if (categoryId !== 'all') next.set('category', categoryId)
    if (direction !== 'all') next.set('dir', direction)
    setSearchParams(next, { replace: true })
  }, [search, accountId, categoryId, direction, setSearchParams])

  const txQ = useTransactions(
    { search, accountId, categoryId, direction },
    { page: 1, pageSize: 25 },
  )
  const categoriesQ = useCategories()
  const accountsQ = useAccounts()

  const categoryMap = new Map((categoriesQ.data ?? []).map((c) => [c.id, c]))

  const handleCategoryUpdate = async (tx: Transaction, nextCategoryId: string) => {
    const updated = await getApi().transactions.update(tx.id, {
      categoryId: nextCategoryId || null,
    })
    setSelectedTx(updated)
    bumpDataVersion()
  }

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-muted">
            <Search className="w-3.5 h-3.5 flex-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Merchant, note or amount"
              className="bg-transparent border-0 outline-none text-ink text-[13px] w-44"
            />
          </label>

          <select
            aria-label="Account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">All accounts</option>
            {(accountsQ.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.mask ? ` ••${a.mask}` : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">All categories</option>
            {(categoriesQ.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Direction"
            value={direction}
            onChange={(e) => setDirection(e.target.value as TxDirection)}
            className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
          >
            <option value="all">In and out</option>
            <option value="out">Money out</option>
            <option value="in">Money in</option>
          </select>
        </div>

        {txQ.data ? (
          <span className="text-[12px] text-muted">
            {formatMoney(txQ.data.totals.outMinor, txQ.data.totals.currency)} out ·{' '}
            {formatMoney(txQ.data.totals.inMinor, txQ.data.totals.currency)} in
          </span>
        ) : null}
      </div>

      {txQ.status === 'loading' ? (
        <PageSkeleton />
      ) : txQ.status === 'error' ? (
        <ErrorState error={txQ.error} onRetry={txQ.refetch} />
      ) : txQ.data && txQ.data.items.length === 0 ? (
        <EmptyState
          title={
            search || accountId !== 'all' || categoryId !== 'all' || direction !== 'all'
              ? 'No matching transactions'
              : 'No transactions yet'
          }
          description={
            search || accountId !== 'all' || categoryId !== 'all' || direction !== 'all'
              ? 'Try widening your search or clearing one of the active filters.'
              : 'Import a bank or card statement to see your transactions here.'
          }
          action={
            search || accountId !== 'all' || categoryId !== 'all' || direction !== 'all' ? (
              <Button
                onClick={() => {
                  setSearch('')
                  setAccountId('all')
                  setCategoryId('all')
                  setDirection('all')
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div
          className={`grid gap-4 flex-1 min-h-0 ${
            selectedTx ? 'grid-cols-1 xl:grid-cols-[1fr_290px]' : 'grid-cols-1'
          }`}
        >
          <Card className="p-0 overflow-hidden flex flex-col">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-line text-[12px] text-muted">
                    <th className="px-3 h-8 font-medium w-[84px]">Date</th>
                    <th className="px-3 h-8 font-medium">Merchant</th>
                    <th className="px-3 h-8 font-medium w-[150px]">Category</th>
                    <th className="px-3 h-8 font-medium text-right w-[116px]">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(txQ.data?.items ?? []).map((tx) => {
                    const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
                    const active = selectedTx?.id === tx.id
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => setSelectedTx(tx)}
                        className={`cursor-pointer transition-colors duration-150 ${
                          active ? 'bg-accent-wash' : 'hover:bg-sunken/60'
                        }`}
                      >
                        <td className="px-3 h-10 text-[12px] text-muted">
                          {formatShortDate(tx.date)}
                        </td>
                        <td className="px-3 h-10 font-medium text-ink">
                          <span className="inline-flex items-center gap-2">
                            <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] font-semibold text-ink2 flex-none">
                              {tx.merchant[0]}
                            </span>
                            {tx.merchant}
                          </span>
                        </td>
                        <td className="px-3 h-10">
                          <Chip>
                            <CategoryDot token={cat?.colorToken} />
                            {cat?.name ?? 'Uncategorized'}
                          </Chip>
                        </td>
                        <td
                          className={`px-3 h-10 text-right ${
                            tx.amountMinor > 0 ? 'text-good-ink' : ''
                          }`}
                        >
                          {formatMoney(tx.amountMinor, tx.currency, { signed: true })}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-auto px-3.5 py-2.5 border-t border-line flex items-center justify-between text-[12px] text-muted">
              <span>
                Showing {txQ.data?.items.length ?? 0} of {txQ.data?.total ?? 0} transactions
              </span>
            </div>
          </Card>

          {selectedTx ? (
            <Card className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  <span className="w-[22px] h-[22px] rounded-[6px] bg-sunken border border-line grid place-items-center text-[11px] text-ink2">
                    {selectedTx.merchant[0]}
                  </span>
                  <span>{selectedTx.merchant}</span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close detail drawer"
                  onClick={() => setSelectedTx(null)}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div>
                <div className="text-[24px] font-semibold leading-tight">
                  {formatMoney(selectedTx.amountMinor, selectedTx.currency, { signed: true })}
                </div>
                <div className="text-[12px] text-muted">
                  {formatLongDate(selectedTx.date)} · {selectedTx.accountLabel}
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[12px] text-muted">Category</span>
                <select
                  value={selectedTx.categoryId ?? ''}
                  onChange={(e) => void handleCategoryUpdate(selectedTx, e.target.value)}
                  className="h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                >
                  <option value="">Uncategorized</option>
                  {(categoriesQ.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="mt-auto border-t border-line pt-3">
                <div className="text-[12px] text-muted">
                  From the file · row {selectedTx.sourceRowNumber} of {selectedTx.sourceFileName}
                </div>
                <div className="font-mono text-[12px] mt-1 break-all text-ink2">
                  {selectedTx.rawText}
                </div>
              </div>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  )
}
