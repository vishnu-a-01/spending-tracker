import {
  generateTransactionId,
  parseMoneyMinor,
  parsePdfStatement,
  suggestColumnRole,
  validateDraftRows,
} from './pdfParser'
import type {
  Account,
  AccountInput,
  BudgetInput,
  BudgetStatus,
  Category,
  DraftCell,
  DraftRow,
  ImportDraft,
  ImportProgress,
  ImportSummary,
  PageRequest,
  RowIssue,
  SourceColumn,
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

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  out.push(current.trim())
  return out
}

async function parseCsvFile(
  file: File,
  existingIds: Set<string>,
): Promise<{ columns: SourceColumn[]; rows: DraftRow[]; issues: RowIssue[] }> {
  const text = await file.text()
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length < 2) {
    throw { kind: 'parse-failed', stage: 'parse' } satisfies SpendlyError
  }
  const headers = parseCsvLine(lines[0])
  const columns: SourceColumn[] = headers.map((h, idx) => ({
    id: `col-${idx}`,
    header: h || `Column ${idx + 1}`,
    suggestedRole: suggestColumnRole(h),
  }))

  const dateColId =
    columns.find((c) => c.suggestedRole === 'date')?.id ?? columns[0].id
  const amountColId =
    columns.find(
      (c) =>
        c.suggestedRole === 'amount' ||
        c.suggestedRole === 'amount_out' ||
        c.suggestedRole === 'amount_in',
    )?.id ?? null
  const balanceColId =
    columns.find((c) => c.header.toLowerCase().includes('balance'))?.id ?? null

  const rows: DraftRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i])
    const cells: Record<string, DraftCell> = {}
    columns.forEach((col, idx) => {
      const raw = values[idx] ?? ''
      cells[col.id] = { raw }
    })
    const rowId = await generateTransactionId({
      accountNumber: file.name,
      date: cells[dateColId]?.raw ?? '',
      amount: amountColId ? (cells[amountColId]?.raw ?? '') : '',
      balance: balanceColId ? (cells[balanceColId]?.raw ?? '') : '',
    })
    const isDuplicate = existingIds.has(rowId)
    rows.push({
      rowId,
      rowNumber: i,
      selected: !isDuplicate,
      isDuplicate,
      duplicateSource: isDuplicate ? 'Already imported' : undefined,
      editedColumns: [],
      cells,
    })
  }
  const issues = validateDraftRows(rows, columns)
  return { columns, rows, issues }
}

function toIsoDateOrOriginal(raw: string): string {
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  const parsed = new Date(trimmed)
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear()
    const m = String(parsed.getMonth() + 1).padStart(2, '0')
    const d = String(parsed.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return trimmed
}

export function createMockProvider(options: MockProviderOptions = {}): SpendlyApi {
  const delayMs = options.delayMs ?? 40
  let failNext: SpendlyError | null = options.failNext ?? null

  let accounts: Account[] = []
  const categories: Category[] = []
  let importsList: ImportSummary[] = []
  let transactions: Transaction[] = []
  let subscriptions: Subscription[] = []
  let budgets: BudgetStatus[] = []
  const drafts = new Map<string, ImportDraft>()

  const progressSnapshots = new Map<string, ImportProgress>()
  const progressListeners = new Map<string, Set<(p: ImportProgress) => void>>()
  const parsePromises = new Map<string, Promise<void>>()
  const cancelledDrafts = new Set<string>()

  const emitProgress = (draftId: string, progress: ImportProgress) => {
    progressSnapshots.set(draftId, progress)
    const listeners = progressListeners.get(draftId)
    if (listeners) {
      listeners.forEach((cb) => cb(progress))
    }
  }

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
      await wait(Math.min(delayMs, 30))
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
        const createdAt = new Date().toISOString()

        const initialDraft: ImportDraft = {
          draftId,
          fileName: file.name,
          fileSizeBytes: file.size,
          fileType,
          createdAt,
          columns: [],
          rows: [],
          issues: [],
        }
        drafts.set(draftId, initialDraft)
        importsList = [
          {
            id: draftId,
            fileName: file.name,
            fileType,
            status: 'draft',
            importedAt: createdAt,
            rowsKept: 0,
            rowsTotal: 0,
            periodStart: '',
            periodEnd: '',
          },
          ...importsList,
        ]

        emitProgress(draftId, {
          draftId,
          stage: 'read',
          completedStages: [],
          percent: 5,
          fileType,
        })

        const existingIds = new Set(transactions.map((t) => t.id))

        const parseTask = (async () => {
          try {
            if (fileType === 'PDF') {
              const parsed = await parsePdfStatement(file, {
                existingTransactionIds: existingIds,
                isCancelled: () => cancelledDrafts.has(draftId),
                onProgress: (update) => {
                  emitProgress(draftId, {
                    draftId,
                    fileType,
                    ...update,
                  })
                },
              })

              if (cancelledDrafts.has(draftId)) return

              const completedDraft: ImportDraft = {
                ...initialDraft,
                pageCount: parsed.pageCount,
                columns: parsed.columns,
                rows: parsed.rows,
                issues: parsed.issues,
                metadata: parsed.metadata,
              }
              drafts.set(draftId, completedDraft)

              importsList = importsList.map((item) =>
                item.id === draftId
                  ? {
                      ...item,
                      rowsTotal: parsed.rows.length,
                      rowsKept: parsed.rows.filter((r) => r.selected).length,
                      periodStart: parsed.metadata.summaryDateRange?.from ?? '',
                      periodEnd: parsed.metadata.summaryDateRange?.to ?? '',
                    }
                  : item,
              )
            } else if (fileType === 'CSV') {
              emitProgress(draftId, {
                draftId,
                stage: 'parse',
                completedStages: ['read', 'detect'],
                percent: 50,
                fileType,
              })
              const parsed = await parseCsvFile(file, existingIds)
              if (cancelledDrafts.has(draftId)) return

              drafts.set(draftId, {
                ...initialDraft,
                columns: parsed.columns,
                rows: parsed.rows,
                issues: parsed.issues,
              })
              importsList = importsList.map((item) =>
                item.id === draftId
                  ? {
                      ...item,
                      rowsTotal: parsed.rows.length,
                      rowsKept: parsed.rows.filter((r) => r.selected).length,
                    }
                  : item,
              )
              emitProgress(draftId, {
                draftId,
                stage: 'duplicates',
                completedStages: ['read', 'detect', 'parse', 'validate', 'duplicates'],
                percent: 100,
                fileType,
                rowCount: parsed.rows.length,
                processedRows: parsed.rows.length,
              })
            } else {
              throw { kind: 'parse-failed', stage: 'detect' } satisfies SpendlyError
            }
          } catch (err) {
            if (cancelledDrafts.has(draftId)) return
            const typedError: SpendlyError =
              typeof err === 'object' && err !== null && 'kind' in err
                ? (err as SpendlyError)
                : { kind: 'parse-failed', stage: 'parse' }
            const prev = progressSnapshots.get(draftId)
            emitProgress(draftId, {
              draftId,
              stage: prev?.stage ?? 'parse',
              completedStages: prev?.completedStages ?? [],
              percent: prev?.percent ?? 0,
              fileType,
              error: typedError,
            })
          }
        })()

        parsePromises.set(draftId, parseTask)
        return { draftId }
      },

      onProgress(draftId, cb) {
        let listeners = progressListeners.get(draftId)
        if (!listeners) {
          listeners = new Set()
          progressListeners.set(draftId, listeners)
        }
        listeners.add(cb)

        const latest = progressSnapshots.get(draftId)
        if (latest) {
          queueMicrotask(() => cb(latest))
        }

        return () => {
          listeners.delete(cb)
          if (listeners.size === 0) progressListeners.delete(draftId)
        }
      },

      async getDraft(draftId) {
        const pending = parsePromises.get(draftId)
        if (pending) {
          await pending
        }
        await maybeFail()
        const draft = drafts.get(draftId)
        if (!draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }
        return structuredClone(draft)
      },

      async validate(draftId, rows: DraftRow[]) {
        await wait(Math.min(delayMs, 20))
        const draft = drafts.get(draftId)
        if (!draft) return []
        return validateDraftRows(rows, draft.columns)
      },

      async commit(draftId, opts) {
        await maybeFail()
        const draft = drafts.get(draftId)
        if (!draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }

        let account = accounts.find((a) => a.id === opts.accountId)
        if (!account && (draft.metadata?.accountNumber || draft.metadata?.bankName)) {
          const acctNum = draft.metadata.accountNumber ?? ''
          account = {
            id: opts.accountId || `acc-${Date.now()}`,
            name: draft.metadata.bankName ?? 'Bank Account',
            mask: acctNum.length >= 4 ? acctNum.slice(-4) : undefined,
            currency: 'USD',
          }
          accounts = [...accounts, account]
        }

        const dateCol = draft.columns.find((c) => c.suggestedRole === 'date')
        const descCol = draft.columns.find((c) => c.suggestedRole === 'description')
        const amtCol = draft.columns.find((c) => c.suggestedRole === 'amount')
        const outCol = draft.columns.find((c) => c.suggestedRole === 'amount_out')
        const inCol = draft.columns.find((c) => c.suggestedRole === 'amount_in')

        const selected = opts.rows.filter((r) => r.selected)
        const accountLabel = account
          ? `${account.name}${account.mask ? ` ••${account.mask}` : ''}`
          : 'Unassigned account'

        const committedTxs: Transaction[] = selected.map((row) => {
          const rawDate = dateCol ? (row.cells[dateCol.id]?.raw ?? '') : ''
          const rawDesc = descCol ? (row.cells[descCol.id]?.raw ?? '') : ''
          let amountMinor: number
          if (amtCol) {
            amountMinor = parseMoneyMinor(row.cells[amtCol.id]?.raw ?? '') ?? 0
          } else {
            const outMinor = outCol
              ? (parseMoneyMinor(row.cells[outCol.id]?.raw ?? '') ?? 0)
              : 0
            const inMinor = inCol
              ? (parseMoneyMinor(row.cells[inCol.id]?.raw ?? '') ?? 0)
              : 0
            amountMinor = inMinor > 0 ? inMinor : -Math.abs(outMinor)
          }

          const firstLineDesc = rawDesc.split('\n')[0]?.trim() || 'Transaction'
          return {
            id: row.rowId,
            date: toIsoDateOrOriginal(rawDate),
            merchant: firstLineDesc,
            categoryId: null,
            accountId: account?.id ?? opts.accountId,
            accountLabel,
            amountMinor,
            currency: account?.currency ?? 'USD',
            sourceFileName: draft.fileName,
            sourceRowNumber: row.rowNumber,
            rawText: rawDesc,
          }
        })

        const existingIds = new Set(transactions.map((t) => t.id))
        const newTxs = committedTxs.filter((t) => !existingIds.has(t.id))
        transactions = [...newTxs, ...transactions]

        const importId = `imp-${Date.now()}`
        const now = new Date().toISOString()

        importsList = [
          {
            id: importId,
            fileName: draft.fileName,
            fileType: draft.fileType,
            status: 'committed',
            importedAt: now,
            rowsKept: newTxs.length,
            rowsTotal: opts.rows.length,
            periodStart: draft.metadata?.summaryDateRange?.from ?? '',
            periodEnd: draft.metadata?.summaryDateRange?.to ?? '',
            accountId: account?.id ?? opts.accountId,
            accountName: accountLabel,
          },
          ...importsList.filter((i) => i.id !== draftId),
        ]
        drafts.delete(draftId)
        progressSnapshots.delete(draftId)
        parsePromises.delete(draftId)

        return {
          importId,
          accountId: account?.id ?? opts.accountId,
          importedCount: newTxs.length,
          skippedCount: opts.rows.length - newTxs.length,
        }
      },

      async discard(draftId) {
        cancelledDrafts.add(draftId)
        await maybeFail()
        drafts.delete(draftId)
        progressSnapshots.delete(draftId)
        parsePromises.delete(draftId)
        importsList = importsList.filter((i) => i.id !== draftId)
      },

      async list() {
        await maybeFail()
        return structuredClone(importsList)
      },

      async undo(importId) {
        await maybeFail()
        const target = importsList.find((i) => i.id === importId)
        if (target) {
          transactions = transactions.filter((t) => t.sourceFileName !== target.fileName)
        }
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
        const byMonth = new Map<string, number>()
        for (const tx of transactions) {
          if (tx.amountMinor >= 0) continue
          const bucket = tx.date.slice(0, 7)
          byMonth.set(bucket, (byMonth.get(bucket) ?? 0) + Math.abs(tx.amountMinor))
        }
        return [...byMonth.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([bucket, amountMinor]) => {
            const dt = new Date(`${bucket}-01T00:00:00`)
            const label = Number.isNaN(dt.getTime())
              ? bucket
              : new Intl.DateTimeFormat('en-US', { month: 'short' }).format(dt)
            return { bucket, label, amountMinor, currency: 'USD' as const }
          })
      },

      async byCategory() {
        await maybeFail()
        return []
      },

      async topMerchants(_range, limit) {
        await maybeFail()
        const map = new Map<string, { count: number; amountMinor: number }>()
        for (const tx of transactions) {
          if (tx.amountMinor >= 0) continue
          const prev = map.get(tx.merchant) ?? { count: 0, amountMinor: 0 }
          map.set(tx.merchant, {
            count: prev.count + 1,
            amountMinor: prev.amountMinor + Math.abs(tx.amountMinor),
          })
        }
        return [...map.entries()]
          .sort((a, b) => b[1].amountMinor - a[1].amountMinor)
          .slice(0, limit)
          .map(([merchant, stats]) => ({
            merchant,
            count: stats.count,
            amountMinor: stats.amountMinor,
            currency: 'USD' as const,
          }))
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
