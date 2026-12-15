import { create } from 'zustand'
import type { DateRange, TxDirection } from '../api/types'

export type PeriodPreset =
  | 'this-month'
  | 'last-3-months'
  | 'this-year'
  | 'all-time'
  | 'custom'

function toIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function getPresetRange(
  preset: Exclude<PeriodPreset, 'custom'>,
): DateRange {
  if (preset === 'all-time') return { from: '', to: '' }
  const now = new Date()
  const end = toIsoDate(now)
  if (preset === 'this-month') {
    return {
      from: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)),
      to: end,
    }
  }
  if (preset === 'last-3-months') {
    return {
      from: toIsoDate(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
      to: end,
    }
  }
  return { from: toIsoDate(new Date(now.getFullYear(), 0, 1)), to: end }
}

interface FiltersState {
  period: PeriodPreset
  customRange: DateRange
  accountId: string
  categoryId: string
  direction: TxDirection
  search: string
  setPeriod: (period: PeriodPreset) => void
  setCustomRange: (range: DateRange) => void
  setAccountId: (accountId: string) => void
  setCategoryId: (categoryId: string) => void
  setDirection: (direction: TxDirection) => void
  setSearch: (search: string) => void
  resetFilters: () => void
  getActiveRange: () => DateRange
}

export const useFiltersStore = create<FiltersState>((set, get) => ({
  period: 'all-time',
  customRange: getPresetRange('this-month'),
  accountId: 'all',
  categoryId: 'all',
  direction: 'all',
  search: '',

  setPeriod: (period) => set({ period }),
  setCustomRange: (customRange) => set({ period: 'custom', customRange }),
  setAccountId: (accountId) => set({ accountId }),
  setCategoryId: (categoryId) => set({ categoryId }),
  setDirection: (direction) => set({ direction }),
  setSearch: (search) => set({ search }),

  resetFilters: () =>
    set({
      period: 'all-time',
      customRange: getPresetRange('this-month'),
      accountId: 'all',
      categoryId: 'all',
      direction: 'all',
      search: '',
    }),

  getActiveRange: () => {
    const state = get()
    if (state.period === 'custom') return state.customRange
    return getPresetRange(state.period)
  },
}))
