import type {
  Account,
  AccountInput,
  BudgetInput,
  BudgetStatus,
  Category,
  ImportDraft,
  ImportProgress,
  ImportStage,
  ImportSummary,
  PageRequest,
  RowIssue,
  SpendlyApi,
  SpendlyError,
  Subscription,
  Transaction,
  TxFilter,
} from './types'

export interface MockProviderOptions {
  delayMs?: number
  failNext?: SpendlyError | null
}

const ACCEPTED_EXTENSIONS = ['.pdf', '.xlsx', '.xls', '.csv']

function detectFileType(fileName: string): 'PDF' | 'CSV' | 'Excel' | null {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.pdf')) return 'PDF'
  if (lower.endsWith('.csv')) return 'CSV'
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return 'Excel'
  return null
}

function wait(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

export function createMockProvider(options: MockProviderOptions = {}): SpendlyApi {
  const delayMs = options.delayMs ?? 80
  let failNext: SpendlyError | null = options.failNext ?? null

  let accounts: Account[] = []
  const categories: Category[] = []
  let importsList: ImportSummary[] = []
  let transactions: Transaction[] = []
  let subscriptions: Subscription[] = []
  let budgets: BudgetStatus[] = []
  const drafts = new Map<string, ImportDraft>()

  const maybeFail = async () => {
    await wait(delayMs)
    if (failNext) {
      const err = failNext
      failNext = null
      throw err
    }
  }

  return {
    async hasData() {
      await wait(Math.min(delayMs, 40))
      return transactions.length > 0
    },

    imports: {
      async start(file: File) {
        await maybeFail()
        const fileType = detectFileType(file.name)
        if (!fileType) {
          throw {
            kind: 'unsupported-file-type',
            accepted: ACCEPTED_EXTENSIONS,
          } satisfies SpendlyError
        }
        const draftId = `draft-${Date.now()}`
        const draft: ImportDraft = {
          draftId,
          fileName: file.name,
          fileSizeBytes: file.size,
          fileType,
          createdAt: new Date().toISOString(),
          columns: [],
          rows: [],
          issues: [],
        }
        drafts.set(draftId, draft)
        importsList = [
          {
            id: draftId,
            fileName: file.name,
            fileType,
            status: 'draft',
            importedAt: draft.createdAt,
            rowsKept: 0,
            rowsTotal: 0,
            periodStart: '',
            periodEnd: '',
          },
          ...importsList,
        ]
        return { draftId }
      },

      onProgress(draftId, cb) {
        const draft = drafts.get(draftId)
        const stages: ImportStage[] = ['read', 'detect', 'parse', 'validate', 'duplicates']
        let index = 0
        let cancelled = false

        const tick = () => {
          if (cancelled) return
          const stage = stages[index]
          const completedStages = stages.slice(0, index)
          const percent = Math.round(((index + 1) / stages.length) * 100)
          const progress: ImportProgress = {
            draftId,
            stage,
            completedStages,
            percent,
            fileType: draft?.fileType,
            pageCount: draft?.pageCount,
            rowCount: index >= 2 ? (draft?.rows.length ?? 0) : undefined,
            processedRows: index >= 3 ? (draft?.rows.length ?? 0) : undefined,
          }
          cb(progress)
          index += 1
          if (index < stages.length) {
            timer = setTimeout(tick, Math.max(delayMs * 2, 180))
          }
        }

        let timer = setTimeout(tick, 80)
        return () => {
          cancelled = true
          clearTimeout(timer)
        }
      },

      async getDraft(draftId) {
        await maybeFail()
        const draft = drafts.get(draftId)
        if (!draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }
        return structuredClone(draft)
      },

      async validate() {
        await wait(Math.min(delayMs, 40))
        const issues: RowIssue[] = []
        return issues
      },

      async commit(draftId, opts) {
        await maybeFail()
        const draft = drafts.get(draftId)
        if (!draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }
        const selected = opts.rows.filter((r) => r.selected)
        const account = accounts.find((a) => a.id === opts.accountId)
        const importId = `imp-${Date.now()}`
        const now = new Date().toISOString()

        importsList = [
          {
            id: importId,
            fileName: draft.fileName,
            fileType: draft.fileType,
            status: 'committed',
            importedAt: now,
            rowsKept: selected.length,
            rowsTotal: opts.rows.length,
            periodStart: '',
            periodEnd: '',
            accountId: opts.accountId,
            accountName: account
              ? `${account.name}${account.mask ? ` ••${account.mask}` : ''}`
              : undefined,
          },
          ...importsList.filter((i) => i.id !== draftId),
        ]
        drafts.delete(draftId)
        return {
          importId,
          accountId: opts.accountId,
          importedCount: selected.length,
          skippedCount: opts.rows.length - selected.length,
        }
      },

      async discard(draftId) {
        await maybeFail()
        drafts.delete(draftId)
        importsList = importsList.filter((i) => i.id !== draftId)
      },

      async list() {
        await maybeFail()
        return structuredClone(importsList)
      },

      async undo(importId) {
        await maybeFail()
        importsList = importsList.filter((i) => i.id !== importId)
      },
    },

    transactions: {
      async query(filter: TxFilter, pageReq: PageRequest) {
        await maybeFail()
        let filtered = [...transactions]
        if (filter.search) {
          const q = filter.search.toLowerCase()
          filtered = filtered.filter(
            (tx) =>
              tx.merchant.toLowerCase().includes(q) ||
              tx.rawText.toLowerCase().includes(q) ||
              (tx.note?.toLowerCase().includes(q) ?? false),
          )
        }
        if (filter.accountId && filter.accountId !== 'all') {
          filtered = filtered.filter((tx) => tx.accountId === filter.accountId)
        }
        if (filter.categoryId && filter.categoryId !== 'all') {
          filtered = filtered.filter((tx) => tx.categoryId === filter.categoryId)
        }
        if (filter.uncategorizedOnly) {
          filtered = filtered.filter((tx) => tx.categoryId === null)
        }
        if (filter.direction === 'out') {
          filtered = filtered.filter((tx) => tx.amountMinor < 0)
        } else if (filter.direction === 'in') {
          filtered = filtered.filter((tx) => tx.amountMinor > 0)
        }

        const outMinor = filtered
          .filter((t) => t.amountMinor < 0)
          .reduce((acc, t) => acc + Math.abs(t.amountMinor), 0)
        const inMinor = filtered
          .filter((t) => t.amountMinor > 0)
          .reduce((acc, t) => acc + t.amountMinor, 0)

        const start = (pageReq.page - 1) * pageReq.pageSize
        const items = filtered.slice(start, start + pageReq.pageSize)

        return {
          items: structuredClone(items),
          total: filtered.length,
          page: pageReq.page,
          pageSize: pageReq.pageSize,
          totals: { outMinor, inMinor, currency: 'USD' },
        }
      },

      async update(id, patch) {
        await maybeFail()
        const idx = transactions.findIndex((tx) => tx.id === id)
        if (idx === -1) throw { kind: 'unknown' } satisfies SpendlyError
        const updated: Transaction = {
          ...transactions[idx],
          ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
          ...(patch.note !== undefined ? { note: patch.note } : {}),
        }
        transactions[idx] = updated
        return structuredClone(updated)
      },
    },

    analytics: {
      async summary(_range, accountId) {
        await maybeFail()
        const scoped = accountId
          ? transactions.filter((t) => t.accountId === accountId)
          : transactions
        const spentMinor = scoped
          .filter((t) => t.amountMinor < 0)
          .reduce((acc, t) => acc + Math.abs(t.amountMinor), 0)
        const incomeMinor = scoped
          .filter((t) => t.amountMinor > 0)
          .reduce((acc, t) => acc + t.amountMinor, 0)
        const activeSubs = subscriptions.filter((s) => s.status !== 'pending')
        const subsMonthly = activeSubs.reduce((acc, s) => acc + s.eachTimeMinor, 0)

        return {
          spent: {
            currentMinor: spentMinor,
            previousMinor: 0,
            percentChange: null,
            currency: 'USD',
          },
          income: {
            currentMinor: incomeMinor,
            previousMinor: 0,
            percentChange: null,
            currency: 'USD',
          },
          net: {
            currentMinor: incomeMinor - spentMinor,
            previousMinor: 0,
            percentChange: null,
            currency: 'USD',
          },
          activeSubscriptionsCount: activeSubs.length,
          subscriptionsMonthlyMinor: subsMonthly,
          currency: 'USD',
        }
      },

      async spendOverTime() {
        await maybeFail()
        return []
      },

      async byCategory() {
        await maybeFail()
        return []
      },

      async topMerchants() {
        await maybeFail()
        return []
      },
    },

    subscriptions: {
      async list() {
        await maybeFail()
        return structuredClone(subscriptions)
      },
      async upcoming() {
        await maybeFail()
        return []
      },
      async confirm(id) {
        await maybeFail()
        subscriptions = subscriptions.map((s) =>
          s.id === id ? { ...s, status: 'active' } : s,
        )
      },
      async dismiss(id) {
        await maybeFail()
        subscriptions = subscriptions.filter((s) => s.id !== id)
      },
    },

    budgets: {
      async list(month) {
        await maybeFail()
        return structuredClone(budgets.filter((b) => b.month === month))
      },
      async upsert(input: BudgetInput) {
        await maybeFail()
        const existing = budgets.find(
          (b) => b.categoryId === input.categoryId && b.month === input.month,
        )
        if (existing) {
          existing.limitMinor = input.limitMinor
        } else {
          const cat = categories.find((c) => c.id === input.categoryId)
          budgets.push({
            id: `b-${Date.now()}`,
            categoryId: input.categoryId,
            categoryName: cat?.name ?? input.categoryId,
            colorToken: cat?.colorToken,
            month: input.month,
            spentMinor: 0,
            limitMinor: input.limitMinor,
            currency: input.currency,
          })
        }
      },
      async remove(id) {
        await maybeFail()
        budgets = budgets.filter((b) => b.id !== id)
      },
    },

    categories: {
      async list() {
        await maybeFail()
        return structuredClone(categories)
      },
    },

    accounts: {
      async list() {
        await maybeFail()
        return structuredClone(accounts)
      },
      async create(input: AccountInput) {
        await maybeFail()
        const created: Account = {
          id: `acc-${Date.now()}`,
          ...input,
        }
        accounts = [...accounts, created]
        return structuredClone(created)
      },
    },

    rules: {
      async create() {
        await maybeFail()
      },
    },

    data: {
      async export() {
        await maybeFail()
        const payload = JSON.stringify(
          { accounts, importsList, transactions, subscriptions, budgets },
          null,
          2,
        )
        return new Blob([payload], { type: 'application/json' })
      },
      async restore() {
        await maybeFail()
      },
      async clear() {
        await maybeFail()
        accounts = []
        transactions = []
        importsList = []
        subscriptions = []
        budgets = []
        drafts.clear()
      },
      async usage() {
        await maybeFail()
        return {
          transactionCount: transactions.length,
          accountCount: accounts.length,
          usedBytes: 0,
          quotaBytes: 0,
        }
      },
    },
  }
}
