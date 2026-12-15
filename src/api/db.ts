import Dexie, { type EntityTable } from 'dexie'
import { DEFAULT_CATEGORIES } from './categorizer'
import type {
  Account,
  BudgetStatus,
  Category,
  IgnoredAccount,
  ImportDraft,
  ImportSummary,
  Rule,
  Subscription,
  Transaction,
} from './types'

class SpendlyDatabase extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  categories!: EntityTable<Category, 'id'>
  imports!: EntityTable<ImportSummary, 'id'>
  drafts!: EntityTable<ImportDraft, 'draftId'>
  transactions!: EntityTable<Transaction, 'id'>
  rules!: EntityTable<Rule, 'id'>
  subscriptions!: EntityTable<Subscription, 'id'>
  budgets!: EntityTable<BudgetStatus, 'id'>
  ignoredAccounts!: EntityTable<IgnoredAccount, 'id'>

  constructor() {
    super('spendly-db')
    this.version(1).stores({
      accounts: 'id, name',
      categories: 'id, name',
      imports: 'id, status, importedAt',
      drafts: 'draftId, createdAt',
      transactions: 'id, importId, date, accountId, categoryId, merchant',
      rules: 'id, merchant, categoryId',
      subscriptions: 'id, status, nextChargeDate',
      budgets: 'id, [categoryId+month], month',
    })
    this.version(2).stores({
      accounts: 'id, name',
      categories: 'id, name',
      imports: 'id, status, importedAt',
      drafts: 'draftId, createdAt',
      transactions: 'id, importId, date, accountId, categoryId, merchant',
      rules: 'id, merchant, categoryId',
      subscriptions: 'id, status, nextChargeDate',
      budgets: 'id, [categoryId+month], month',
      ignoredAccounts: 'id, &accountRef',
    })
  }
}

export const db = new SpendlyDatabase()

let seedPromise: Promise<void> | null = null

export function ensureCategoriesSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const count = await db.categories.count()
      if (count === 0) {
        await db.categories.bulkPut(DEFAULT_CATEGORIES)
      }
    })().catch((err) => {
      seedPromise = null
      throw err
    })
  }
  return seedPromise
}
