import { getApi } from '../api'
import type { DateRange, PageRequest, TxFilter } from '../api/types'
import { useFacadeQuery } from './useFacadeQuery'

export function useHasData() {
  return useFacadeQuery(() => getApi().hasData(), 'hasData')
}

export function useSpendSummary(range: DateRange, accountId?: string) {
  const key = JSON.stringify(['summary', range, accountId ?? 'all'])
  return useFacadeQuery(
    () => getApi().analytics.summary(range, accountId === 'all' ? undefined : accountId),
    key,
  )
}

export function useSpendOverTime(range: DateRange, bucket: 'day' | 'month' = 'month') {
  const key = JSON.stringify(['spendOverTime', range, bucket])
  return useFacadeQuery(() => getApi().analytics.spendOverTime(range, bucket), key)
}

export function useSpendByCategory(range: DateRange) {
  const key = JSON.stringify(['byCategory', range])
  return useFacadeQuery(() => getApi().analytics.byCategory(range), key)
}

export function useTopMerchants(range: DateRange, limit = 5) {
  const key = JSON.stringify(['topMerchants', range, limit])
  return useFacadeQuery(() => getApi().analytics.topMerchants(range, limit), key)
}

export function useTransactions(filter: TxFilter, page: PageRequest) {
  const key = JSON.stringify(['transactions', filter, page])
  return useFacadeQuery(() => getApi().transactions.query(filter, page), key)
}

export function useSubscriptions() {
  return useFacadeQuery(() => getApi().subscriptions.list(), 'subscriptions')
}

export function useUpcomingCharges(days = 30) {
  return useFacadeQuery(() => getApi().subscriptions.upcoming(days), `upcoming:${days}`)
}

export function useBudgets(month: string) {
  return useFacadeQuery(() => getApi().budgets.list(month), `budgets:${month}`)
}

export function useImports() {
  return useFacadeQuery(() => getApi().imports.list(), 'imports')
}

export function useCategories() {
  return useFacadeQuery(() => getApi().categories.list(), 'categories')
}

export function useAccounts() {
  return useFacadeQuery(() => getApi().accounts.list(), 'accounts')
}

export function useStorageUsage() {
  return useFacadeQuery(() => getApi().data.usage(), 'storageUsage')
}
