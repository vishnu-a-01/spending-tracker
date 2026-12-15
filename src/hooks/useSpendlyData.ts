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

export function useSpendOverTime(
  range: DateRange,
  bucket: 'day' | 'month' = 'month',
  accountId?: string,
) {
  const key = JSON.stringify(['spendOverTime', range, bucket, accountId ?? 'all'])
  return useFacadeQuery(
    () =>
      getApi().analytics.spendOverTime(
        range,
        bucket,
        accountId === 'all' ? undefined : accountId,
      ),
    key,
  )
}

export function useSpendByCategory(range: DateRange, accountId?: string) {
  const key = JSON.stringify(['byCategory', range, accountId ?? 'all'])
  return useFacadeQuery(
    () =>
      getApi().analytics.byCategory(
        range,
        accountId === 'all' ? undefined : accountId,
      ),
    key,
  )
}

export function useTopMerchants(range: DateRange, limit = 5, accountId?: string) {
  const key = JSON.stringify(['topMerchants', range, limit, accountId ?? 'all'])
  return useFacadeQuery(
    () =>
      getApi().analytics.topMerchants(
        range,
        limit,
        accountId === 'all' ? undefined : accountId,
      ),
    key,
  )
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

export function useRules() {
  return useFacadeQuery(() => getApi().rules.list(), 'rules')
}

export function useIgnoredAccounts() {
  return useFacadeQuery(() => getApi().ignoredAccounts.list(), 'ignoredAccounts')
}

export function useStorageUsage() {
  return useFacadeQuery(() => getApi().data.usage(), 'storageUsage')
}
