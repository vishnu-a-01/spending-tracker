import { parseMoneyMinor } from '../lib/format'
import {
  categorizeTransaction,
  cleanMerchantName,
  DEFAULT_CATEGORIES,
  detectSubscriptionsFromTransactions,
  extractCounterpartyAccount,
  normalizeAccountRef,
} from './categorizer'
import { db, ensureCategoriesSeeded } from './db'
import { validateDraftRows } from './statementUtils'
import type {
  Account,
  AccountInput,
  BudgetInput,
  BudgetStatus,
  CategoryTotal,
  ColumnRole,
  DateRange,
  DraftRow,
  IgnoredAccount,
  ImportDraft,
  ImportProgress,
  ImportSummary,
  MerchantTotal,
  PageRequest,
  Rule,
  RuleInput,
  SeriesPoint,
  SpendlyApi,
  SpendlyError,
  Subscription,
  SubscriptionInput,
  Transaction,
  TxFilter,
} from './types'

const ACCEPTED_EXTENSIONS = ['.pdf', '.xlsx', '.xls', '.csv']

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

function detectFileType(fileName: string): 'PDF' | 'CSV' | 'Excel' | null {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.pdf')) return 'PDF'
  if (lower.endsWith('.csv')) return 'CSV'
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return 'Excel'
  return null
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function normalizeIsoDate(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed

  // DD Mon YYYY (e.g. 02 Mar 2026)
  const dmyWord = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})$/)
  if (dmyWord) {
    const day = Number(dmyWord[1])
    const month = MONTHS[dmyWord[2].toLowerCase()]
    let year = Number(dmyWord[3])
    if (year < 100) year += 2000
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`
    }
  }

  // Mon DD, YYYY (e.g. Oct 2, 2026)
  const mdyWord = trimmed.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})$/)
  if (mdyWord) {
    const month = MONTHS[mdyWord[1].toLowerCase()]
    const day = Number(mdyWord[2])
    let year = Number(mdyWord[3])
    if (year < 100) year += 2000
    if (month && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY
  const slash = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (slash) {
    const a = Number(slash[1])
    const b = Number(slash[2])
    let year = Number(slash[3])
    if (year < 100) year += 2000
    // Prefer DD/MM when first value > 12; otherwise DD/MM if <= 12 & b <= 12 (AU/EU bank default)
    const day = b > 12 ? b : a
    const month = b > 12 ? a : b
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`
    }
  }

  const fallback = new Date(trimmed)
  if (!Number.isNaN(fallback.getTime())) {
    return `${fallback.getFullYear()}-${pad2(fallback.getMonth() + 1)}-${pad2(fallback.getDate())}`
  }
  return trimmed
}

function inDateRange(isoDate: string, range?: DateRange): boolean {
  if (!range || (!range.from && !range.to)) return true
  if (range.from && isoDate < range.from) return false
  if (range.to && isoDate > range.to) return false
  return true
}

function getPreviousRange(range: DateRange): DateRange | null {
  if (!range.from || !range.to) return null
  const fromDt = new Date(`${range.from}T00:00:00`)
  const toDt = new Date(`${range.to}T00:00:00`)
  if (Number.isNaN(fromDt.getTime()) || Number.isNaN(toDt.getTime())) return null

  const spanDays = Math.max(
    1,
    Math.round((toDt.getTime() - fromDt.getTime()) / 86_400_000) + 1,
  )
  const prevTo = new Date(fromDt.getTime() - 86_400_000)
  const prevFrom = new Date(prevTo.getTime() - (spanDays - 1) * 86_400_000)

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  return { from: fmt(prevFrom), to: fmt(prevTo) }
}

function calcPercentChange(current: number, previous: number): number | null {
  if (previous === 0) return null
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10
}

function formatMonthLabel(ym: string): string {
  const dt = new Date(`${ym}-01T00:00:00`)
  if (Number.isNaN(dt.getTime())) return ym
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: '2-digit',
  }).format(dt)
}

function formatDayLabel(iso: string): string {
  const dt = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(dt.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(dt)
}

interface BackupPayload {
  version: number
  exportedAt: string
  accounts: Account[]
  categories?: typeof DEFAULT_CATEGORIES
  imports: ImportSummary[]
  transactions: Transaction[]
  rules: Rule[]
  subscriptions: Subscription[]
  budgets: BudgetStatus[]
  ignoredAccounts?: IgnoredAccount[]
}

async function getIgnoredRefSet(): Promise<Set<string>> {
  const rows = await db.ignoredAccounts.toArray()
  return new Set(rows.map((r) => normalizeAccountRef(r.accountRef)))
}

function getCounterpartyRef(tx: Transaction): string | null {
  return tx.counterpartyAccount ?? extractCounterpartyAccount(tx.rawText)
}

function isTxIgnored(tx: Transaction, ignoredRefs: Set<string>): boolean {
  if (ignoredRefs.size === 0) return false
  const cp = getCounterpartyRef(tx)
  if (!cp) return false
  return ignoredRefs.has(normalizeAccountRef(cp))
}

export function createLocalProvider(): SpendlyApi {
  const progressSnapshots = new Map<string, ImportProgress>()
  const progressListeners = new Map<string, Set<(p: ImportProgress) => void>>()
  const parsePromises = new Map<string, Promise<void>>()
  const pendingFiles = new Map<string, File>()
  const cancelledDrafts = new Set<string>()

  const emitProgress = (draftId: string, progress: ImportProgress) => {
    progressSnapshots.set(draftId, progress)
    const listeners = progressListeners.get(draftId)
    if (listeners) {
      listeners.forEach((cb) => cb(progress))
    }
  }

  const runParseTask = (
    draftId: string,
    file: File,
    fileType: 'PDF' | 'CSV' | 'Excel',
    initialDraft: ImportDraft,
    password?: string,
  ) => {
    const task = (async () => {
      try {
        const existingTxs = await db.transactions.toArray()
        const existingSources = new Map<string, string>(
          existingTxs.map((t) => [
            t.id,
            `${t.sourceFileName} · row ${t.sourceRowNumber}`,
          ]),
        )

        if (fileType === 'PDF') {
          const { parsePdfStatement } = await import('./pdfParser')
          const parsed = await parsePdfStatement(file, {
            password,
            existingTransactionSources: existingSources,
            isCancelled: () => cancelledDrafts.has(draftId),
            onProgress: (update) => {
              emitProgress(draftId, { draftId, fileType, ...update })
            },
          })

          if (cancelledDrafts.has(draftId)) return

          const columnRoles: Record<string, ColumnRole> = {}
          for (const col of parsed.columns) {
            columnRoles[col.id] = col.suggestedRole
          }

          const completedDraft: ImportDraft = {
            ...initialDraft,
            pageCount: parsed.pageCount,
            columns: parsed.columns,
            columnRoles,
            rows: parsed.rows,
            issues: parsed.issues,
            metadata: parsed.metadata,
          }

          await db.transaction('rw', [db.drafts, db.imports], async () => {
            await db.drafts.put(completedDraft)
            await db.imports.update(draftId, {
              rowsTotal: parsed.rows.length,
              rowsKept: parsed.rows.filter((r) => r.selected).length,
              periodStart: normalizeIsoDate(
                parsed.metadata.summaryDateRange?.from ?? '',
              ),
              periodEnd: normalizeIsoDate(
                parsed.metadata.summaryDateRange?.to ?? '',
              ),
            })
          })
          pendingFiles.delete(draftId)
        } else {
          const { parseTabularStatement } = await import('./tabularParser')
          const parsed = await parseTabularStatement(file, fileType, {
            existingTransactionSources: existingSources,
            onProgress: (update) => {
              emitProgress(draftId, { draftId, fileType, ...update })
            },
          })

          if (cancelledDrafts.has(draftId)) return

          const columnRoles: Record<string, ColumnRole> = {}
          for (const col of parsed.columns) {
            columnRoles[col.id] = col.suggestedRole
          }

          const completedDraft: ImportDraft = {
            ...initialDraft,
            columns: parsed.columns,
            columnRoles,
            rows: parsed.rows,
            issues: parsed.issues,
            metadata: parsed.metadata,
          }

          await db.transaction('rw', [db.drafts, db.imports], async () => {
            await db.drafts.put(completedDraft)
            await db.imports.update(draftId, {
              rowsTotal: parsed.rows.length,
              rowsKept: parsed.rows.filter((r) => r.selected).length,
              periodStart: normalizeIsoDate(
                parsed.metadata.summaryDateRange?.from ?? '',
              ),
              periodEnd: normalizeIsoDate(
                parsed.metadata.summaryDateRange?.to ?? '',
              ),
            })
          })
          pendingFiles.delete(draftId)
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
        // Keep draft + file in memory if password is required so user can unlock
        if (typedError.kind !== 'pdf-password-required') {
          pendingFiles.delete(draftId)
          await db.transaction('rw', [db.drafts, db.imports], async () => {
            await db.drafts.delete(draftId)
            await db.imports.delete(draftId)
          })
        }
      }
    })()

    parsePromises.set(draftId, task)
  }

  return {
    async hasData() {
      await ensureCategoriesSeeded()
      const count = await db.transactions.count()
      return count > 0
    },

    imports: {
      async start(file: File) {
        await ensureCategoriesSeeded()
        const fileType = detectFileType(file.name)
        if (!fileType) {
          throw {
            kind: 'unsupported-file-type',
            accepted: ACCEPTED_EXTENSIONS,
          } satisfies SpendlyError
        }

        const draftId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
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

        const initialSummary: ImportSummary = {
          id: draftId,
          fileName: file.name,
          fileType,
          status: 'draft',
          importedAt: createdAt,
          rowsKept: 0,
          rowsTotal: 0,
          periodStart: '',
          periodEnd: '',
        }

        await db.transaction('rw', [db.drafts, db.imports], async () => {
          await db.drafts.put(initialDraft)
          await db.imports.put(initialSummary)
        })

        pendingFiles.set(draftId, file)
        emitProgress(draftId, {
          draftId,
          stage: 'read',
          completedStages: [],
          percent: 5,
          fileType,
        })

        runParseTask(draftId, file, fileType, initialDraft)
        return { draftId }
      },

      async retryWithPassword(draftId: string, password: string) {
        const file = pendingFiles.get(draftId)
        const draft = await db.drafts.get(draftId)
        if (!file || !draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }
        emitProgress(draftId, {
          draftId,
          stage: 'detect',
          completedStages: ['read'],
          percent: 20,
          fileType: draft.fileType,
        })
        runParseTask(draftId, file, draft.fileType, draft, password)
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
        } else {
          // If page was reloaded after parsing already saved to IndexedDB, jump straight to review
          void db.drafts.get(draftId).then((draft) => {
            if (draft && draft.rows.length > 0) {
              cb({
                draftId,
                stage: 'duplicates',
                completedStages: ['read', 'detect', 'parse', 'validate', 'duplicates'],
                percent: 100,
                fileType: draft.fileType,
                pageCount: draft.pageCount,
                rowCount: draft.rows.length,
                processedRows: draft.rows.length,
              })
            }
          })
        }

        return () => {
          listeners.delete(cb)
          if (listeners.size === 0) progressListeners.delete(draftId)
        }
      },

      async getDraft(draftId) {
        await ensureCategoriesSeeded()
        const pending = parsePromises.get(draftId)
        if (pending) {
          await pending
        }
        const draft = await db.drafts.get(draftId)
        if (!draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }
        return draft
      },

      async saveDraft(draftId, patch) {
        const existing = await db.drafts.get(draftId)
        if (!existing) return
        const next: ImportDraft = {
          ...existing,
          ...(patch.rows ? { rows: patch.rows } : {}),
          ...(patch.columnRoles ? { columnRoles: patch.columnRoles } : {}),
          ...(patch.issues ? { issues: patch.issues } : {}),
        }
        await db.transaction('rw', [db.drafts, db.imports], async () => {
          await db.drafts.put(next)
          if (patch.rows) {
            await db.imports.update(draftId, {
              rowsTotal: patch.rows.length,
              rowsKept: patch.rows.filter((r) => r.selected).length,
            })
          }
        })
      },

      async validate(draftId, rows: DraftRow[], columnRoles?: Record<string, ColumnRole>) {
        const draft = await db.drafts.get(draftId)
        if (!draft) return []
        return validateDraftRows(rows, draft.columns, columnRoles ?? draft.columnRoles)
      },

      async commit(draftId, opts) {
        await ensureCategoriesSeeded()
        const draft = await db.drafts.get(draftId)
        if (!draft) {
          throw { kind: 'draft-not-found', draftId } satisfies SpendlyError
        }

        const roles = opts.columnRoles ?? draft.columnRoles ?? {}
        const roleOf = (colId: string, fallback: ColumnRole) => roles[colId] ?? fallback

        const dateCol = draft.columns.find(
          (c) => roleOf(c.id, c.suggestedRole) === 'date',
        )
        const descCol = draft.columns.find(
          (c) => roleOf(c.id, c.suggestedRole) === 'description',
        )
        const amtCol = draft.columns.find(
          (c) => roleOf(c.id, c.suggestedRole) === 'amount',
        )
        const outCol = draft.columns.find(
          (c) => roleOf(c.id, c.suggestedRole) === 'amount_out',
        )
        const inCol = draft.columns.find(
          (c) => roleOf(c.id, c.suggestedRole) === 'amount_in',
        )

        const importId = `imp-${Date.now()}`
        const now = new Date().toISOString()

        const result = await db.transaction(
          'rw',
          [
            db.accounts,
            db.transactions,
            db.imports,
            db.drafts,
            db.rules,
            db.subscriptions,
            db.ignoredAccounts,
          ],
          async () => {
            let account = opts.accountId
              ? await db.accounts.get(opts.accountId)
              : undefined

            if (!account) {
              const acctNum = draft.metadata?.accountNumber ?? ''
              const mask = acctNum.replace(/\s+/g, '').slice(-4) || undefined
              const name = draft.metadata?.bankName || 'Primary Account'
              // Reuse existing account with same name + mask if present
              const allAccounts = await db.accounts.toArray()
              account = allAccounts.find(
                (a) => a.name === name && (a.mask ?? '') === (mask ?? ''),
              )
              if (!account) {
                account = {
                  id: `acc-${Date.now()}`,
                  name,
                  mask,
                  currency: 'USD',
                }
                await db.accounts.put(account)
              }
            }

            const accountLabel = `${account.name}${account.mask ? ` ••${account.mask}` : ''}`
            const userRules = await db.rules.toArray()
            const existingIds = new Set(await db.transactions.toCollection().primaryKeys())
            const selected = opts.rows.filter((r) => r.selected)

            const toInsert: Transaction[] = []
            for (const row of selected) {
              if (existingIds.has(row.rowId)) continue
              existingIds.add(row.rowId)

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

              const merchant = cleanMerchantName(rawDesc)
              const categoryId = categorizeTransaction(
                merchant,
                rawDesc,
                amountMinor,
                userRules,
              )

              toInsert.push({
                id: row.rowId,
                importId,
                date: normalizeIsoDate(rawDate),
                merchant,
                categoryId,
                accountId: account.id,
                accountLabel,
                amountMinor,
                currency: account.currency,
                sourceFileName: draft.fileName,
                sourceRowNumber: row.rowNumber,
                rawText: rawDesc,
                counterpartyAccount: extractCounterpartyAccount(rawDesc),
              })
            }

            if (toInsert.length > 0) {
              await db.transactions.bulkPut(toInsert)
            }

            const sortedDates = toInsert
              .map((t) => t.date)
              .filter(Boolean)
              .sort()
            const periodStart =
              normalizeIsoDate(draft.metadata?.summaryDateRange?.from ?? '') ||
              sortedDates[0] ||
              ''
            const periodEnd =
              normalizeIsoDate(draft.metadata?.summaryDateRange?.to ?? '') ||
              sortedDates[sortedDates.length - 1] ||
              ''

            await db.imports.delete(draftId)
            await db.imports.put({
              id: importId,
              fileName: draft.fileName,
              fileType: draft.fileType,
              status: 'committed',
              importedAt: now,
              rowsKept: toInsert.length,
              rowsTotal: opts.rows.length,
              periodStart,
              periodEnd,
              accountId: account.id,
              accountName: accountLabel,
            })

            await db.drafts.delete(draftId)

            // Refresh detected recurring subscriptions (excluding ignored internal transfers)
            const ignoredRefs = new Set(
              (await db.ignoredAccounts.toArray()).map((r) =>
                normalizeAccountRef(r.accountRef),
              ),
            )
            const allTxs = (await db.transactions.toArray()).filter(
              (t) => !isTxIgnored(t, ignoredRefs),
            )
            const existingSubs = await db.subscriptions.toArray()
            const updatedSubs = detectSubscriptionsFromTransactions(allTxs, existingSubs)
            await db.subscriptions.bulkPut(updatedSubs)

            return {
              importId,
              accountId: account.id,
              importedCount: toInsert.length,
              skippedCount: opts.rows.length - toInsert.length,
            }
          },
        )

        progressSnapshots.delete(draftId)
        parsePromises.delete(draftId)
        return result
      },

      async discard(draftId) {
        cancelledDrafts.add(draftId)
        await db.transaction('rw', [db.drafts, db.imports], async () => {
          await db.drafts.delete(draftId)
          await db.imports.delete(draftId)
        })
        progressSnapshots.delete(draftId)
        parsePromises.delete(draftId)
      },

      async list() {
        await ensureCategoriesSeeded()
        const items = await db.imports.orderBy('importedAt').reverse().toArray()
        // Keep drafts pinned at the top
        return [
          ...items.filter((i) => i.status === 'draft'),
          ...items.filter((i) => i.status !== 'draft'),
        ]
      },

      async undo(importId) {
        await db.transaction('rw', [db.transactions, db.imports], async () => {
          await db.transactions.where('importId').equals(importId).delete()
          await db.imports.delete(importId)
        })
      },
    },

    transactions: {
      async query(filter: TxFilter, pageReq: PageRequest) {
        await ensureCategoriesSeeded()
        let list = await db.transactions.toArray()

        if (filter.range && (filter.range.from || filter.range.to)) {
          list = list.filter((tx) => inDateRange(tx.date, filter.range))
        }
        if (filter.accountId && filter.accountId !== 'all') {
          list = list.filter((tx) => tx.accountId === filter.accountId)
        }
        if (filter.uncategorizedOnly || filter.categoryId === 'uncategorized') {
          list = list.filter((tx) => tx.categoryId === null)
        } else if (filter.categoryId && filter.categoryId !== 'all') {
          list = list.filter((tx) => tx.categoryId === filter.categoryId)
        }
        if (filter.direction === 'out') {
          list = list.filter((tx) => tx.amountMinor < 0)
        } else if (filter.direction === 'in') {
          list = list.filter((tx) => tx.amountMinor > 0)
        }
        if (filter.search && filter.search.trim()) {
          const q = filter.search.trim().toLowerCase()
          list = list.filter((tx) => {
            const amountStr = (Math.abs(tx.amountMinor) / 100).toFixed(2)
            return (
              tx.merchant.toLowerCase().includes(q) ||
              tx.rawText.toLowerCase().includes(q) ||
              (tx.note?.toLowerCase().includes(q) ?? false) ||
              tx.id.toLowerCase().includes(q) ||
              amountStr.includes(q)
            )
          })
        }

        const sortBy = filter.sortBy ?? 'date'
        const sortDir = filter.sortDir ?? 'desc'
        const mul = sortDir === 'asc' ? 1 : -1

        list.sort((a, b) => {
          if (sortBy === 'merchant') return a.merchant.localeCompare(b.merchant) * mul
          if (sortBy === 'amount') return (a.amountMinor - b.amountMinor) * mul
          const dateCmp = a.date.localeCompare(b.date) * mul
          if (dateCmp !== 0) return dateCmp
          return (a.sourceRowNumber - b.sourceRowNumber) * mul
        })

        const ignoredRefs = await getIgnoredRefSet()
        let outMinor = 0
        let inMinor = 0
        let ignoredCount = 0
        const annotated = list.map((tx) => {
          const counterpartyAccount = getCounterpartyRef(tx)
          const ignored = counterpartyAccount
            ? ignoredRefs.has(normalizeAccountRef(counterpartyAccount))
            : false
          if (ignored) {
            ignoredCount += 1
          } else if (tx.amountMinor < 0) {
            outMinor += Math.abs(tx.amountMinor)
          } else if (tx.amountMinor > 0) {
            inMinor += tx.amountMinor
          }
          return { ...tx, counterpartyAccount, ignored }
        })

        const visible = filter.excludeIgnored
          ? annotated.filter((t) => !t.ignored)
          : annotated

        const start = (pageReq.page - 1) * pageReq.pageSize
        const items = visible.slice(start, start + pageReq.pageSize)

        return {
          items,
          total: visible.length,
          page: pageReq.page,
          pageSize: pageReq.pageSize,
          totals: { outMinor, inMinor, ignoredCount, currency: 'USD' },
        }
      },

      async update(id, patch) {
        const existing = await db.transactions.get(id)
        if (!existing) throw { kind: 'unknown' } satisfies SpendlyError
        const updated: Transaction = {
          ...existing,
          ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
          ...(patch.note !== undefined ? { note: patch.note } : {}),
          ...(patch.merchant !== undefined ? { merchant: patch.merchant.trim() || existing.merchant } : {}),
        }
        await db.transactions.put(updated)
        return updated
      },
    },

    analytics: {
      async summary(range: DateRange, accountId?: string) {
        await ensureCategoriesSeeded()
        const ignoredRefs = await getIgnoredRefSet()
        let all = (await db.transactions.toArray()).filter(
          (t) => !isTxIgnored(t, ignoredRefs),
        )
        if (accountId && accountId !== 'all') {
          all = all.filter((t) => t.accountId === accountId)
        }

        const current = all.filter((t) => inDateRange(t.date, range))
        const prevRange = getPreviousRange(range)
        const previous = prevRange
          ? all.filter((t) => inDateRange(t.date, prevRange))
          : []

        const sumMetrics = (rows: Transaction[]) => {
          let spent = 0
          let income = 0
          for (const t of rows) {
            if (t.amountMinor < 0) spent += Math.abs(t.amountMinor)
            else if (t.amountMinor > 0) income += t.amountMinor
          }
          return { spent, income, net: income - spent }
        }

        const cur = sumMetrics(current)
        const prev = sumMetrics(previous)

        const subs = await db.subscriptions.toArray()
        const activeSubs = subs.filter((s) => s.status === 'active')
        const subsMonthlyMinor = activeSubs.reduce((sum, s) => sum + s.eachTimeMinor, 0)

        const committedImports = (await db.imports.orderBy('importedAt').reverse().toArray()).filter(
          (i) => i.status === 'committed',
        )
        const latestImport = committedImports[0]
        const lastImportLabel = latestImport
          ? `Last import ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(new Date(latestImport.importedAt))} · ${latestImport.fileName}`
          : undefined

        return {
          spent: {
            currentMinor: cur.spent,
            previousMinor: prev.spent,
            percentChange: prevRange ? calcPercentChange(cur.spent, prev.spent) : null,
            currency: 'USD',
          },
          income: {
            currentMinor: cur.income,
            previousMinor: prev.income,
            percentChange: prevRange ? calcPercentChange(cur.income, prev.income) : null,
            currency: 'USD',
          },
          net: {
            currentMinor: cur.net,
            previousMinor: prev.net,
            percentChange: prevRange ? calcPercentChange(cur.net, prev.net) : null,
            currency: 'USD',
          },
          activeSubscriptionsCount: activeSubs.length,
          subscriptionsMonthlyMinor: subsMonthlyMinor,
          currency: 'USD',
          lastImportLabel,
        }
      },

      async spendOverTime(range: DateRange, bucket: 'day' | 'month', accountId?: string) {
        const ignoredRefs = await getIgnoredRefSet()
        let rows = (await db.transactions.toArray()).filter(
          (t) => !isTxIgnored(t, ignoredRefs),
        )
        if (accountId && accountId !== 'all') {
          rows = rows.filter((t) => t.accountId === accountId)
        }
        rows = rows.filter((t) => t.amountMinor < 0 && inDateRange(t.date, range))

        const totals = new Map<string, number>()
        for (const tx of rows) {
          if (!tx.date) continue
          const key = bucket === 'month' ? tx.date.slice(0, 7) : tx.date.slice(0, 10)
          totals.set(key, (totals.get(key) ?? 0) + Math.abs(tx.amountMinor))
        }

        const points: SeriesPoint[] = [...totals.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([key, amountMinor]) => ({
            bucket: key,
            label: bucket === 'month' ? formatMonthLabel(key) : formatDayLabel(key),
            amountMinor,
            currency: 'USD',
          }))
        return points
      },

      async byCategory(range: DateRange, accountId?: string) {
        await ensureCategoriesSeeded()
        const categories = await db.categories.toArray()
        const catMap = new Map(categories.map((c) => [c.id, c]))
        const ignoredRefs = await getIgnoredRefSet()

        let rows = (await db.transactions.toArray()).filter(
          (t) => !isTxIgnored(t, ignoredRefs),
        )
        if (accountId && accountId !== 'all') {
          rows = rows.filter((t) => t.accountId === accountId)
        }
        rows = rows.filter((t) => t.amountMinor < 0 && inDateRange(t.date, range))

        const totals = new Map<string, number>()
        for (const tx of rows) {
          const catId = tx.categoryId ?? 'uncategorized'
          totals.set(catId, (totals.get(catId) ?? 0) + Math.abs(tx.amountMinor))
        }

        const result: CategoryTotal[] = [...totals.entries()]
          .map(([catId, amountMinor]) => {
            const cat = catMap.get(catId)
            return {
              categoryId: catId,
              categoryName: cat?.name ?? 'Uncategorized',
              colorToken: cat?.colorToken,
              amountMinor,
              currency: 'USD' as const,
            }
          })
          .sort((a, b) => b.amountMinor - a.amountMinor)

        return result
      },

      async topMerchants(range: DateRange, limit: number, accountId?: string) {
        const ignoredRefs = await getIgnoredRefSet()
        let rows = (await db.transactions.toArray()).filter(
          (t) => !isTxIgnored(t, ignoredRefs),
        )
        if (accountId && accountId !== 'all') {
          rows = rows.filter((t) => t.accountId === accountId)
        }
        rows = rows.filter((t) => t.amountMinor < 0 && inDateRange(t.date, range))

        const totals = new Map<string, { count: number; amountMinor: number }>()
        for (const tx of rows) {
          const prev = totals.get(tx.merchant) ?? { count: 0, amountMinor: 0 }
          totals.set(tx.merchant, {
            count: prev.count + 1,
            amountMinor: prev.amountMinor + Math.abs(tx.amountMinor),
          })
        }

        const list: MerchantTotal[] = [...totals.entries()]
          .sort((a, b) => b[1].amountMinor - a[1].amountMinor)
          .slice(0, limit)
          .map(([merchant, stats]) => ({
            merchant,
            count: stats.count,
            amountMinor: stats.amountMinor,
            currency: 'USD',
          }))
        return list
      },
    },

    subscriptions: {
      async list() {
        const all = await db.subscriptions.toArray()
        return all.filter((s) => s.status !== 'dismissed')
      },
      async upcoming(days: number) {
        const subs = (await db.subscriptions.toArray()).filter(
          (s) => s.status === 'active' || s.status === 'price-changed',
        )
        const now = Date.now()
        const cutoff = now + days * 86_400_000
        return subs
          .filter((s) => {
            const ms = Date.parse(s.nextChargeDate)
            return Number.isNaN(ms) || ms <= cutoff
          })
          .sort((a, b) => a.nextChargeDate.localeCompare(b.nextChargeDate))
          .map((s) => ({
            subscriptionId: s.id,
            service: s.service,
            chargeDate: s.nextChargeDate,
            amountMinor: s.eachTimeMinor,
            currency: s.currency,
          }))
      },
      async confirm(id) {
        await db.subscriptions.update(id, { status: 'active' })
      },
      async dismiss(id) {
        await db.subscriptions.update(id, { status: 'dismissed' })
      },
      async create(input: SubscriptionInput) {
        const created: Subscription = {
          id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          service: input.service.trim(),
          cadenceLabel: input.cadenceLabel,
          lastChargeDate: new Date().toISOString().slice(0, 10),
          nextChargeDate: input.nextChargeDate,
          eachTimeMinor: input.eachTimeMinor,
          perYearMinor: input.perYearMinor,
          currency: input.currency,
          status: 'active',
        }
        await db.subscriptions.put(created)
        return created
      },
      async remove(id) {
        await db.subscriptions.delete(id)
      },
    },

    budgets: {
      async list(month: string) {
        await ensureCategoriesSeeded()
        // Carry forward the most recent limit per category defined on or before `month`
        const allBudgets = await db.budgets.toArray()
        const latestByCategory = new Map<string, BudgetStatus>()
        for (const b of allBudgets) {
          if (b.month > month) continue
          const prev = latestByCategory.get(b.categoryId)
          if (!prev || b.month > prev.month) {
            latestByCategory.set(b.categoryId, b)
          }
        }
        const effectiveBudgets = [...latestByCategory.values()]
        if (effectiveBudgets.length === 0) return []

        const ignoredRefs = await getIgnoredRefSet()
        const monthTxs = (
          await db.transactions
            .filter((t) => t.amountMinor < 0 && t.date.startsWith(month))
            .toArray()
        ).filter((t) => !isTxIgnored(t, ignoredRefs))

        const spentByCat = new Map<string, number>()
        for (const tx of monthTxs) {
          if (!tx.categoryId) continue
          spentByCat.set(
            tx.categoryId,
            (spentByCat.get(tx.categoryId) ?? 0) + Math.abs(tx.amountMinor),
          )
        }
        return effectiveBudgets
          .map((b) => ({
            ...b,
            month,
            spentMinor: spentByCat.get(b.categoryId) ?? 0,
          }))
          .sort((a, b) => b.limitMinor - a.limitMinor)
      },

      async suggest(month: string) {
        await ensureCategoriesSeeded()
        const ignoredRefs = await getIgnoredRefSet()
        const allOutflows = (await db.transactions.toArray()).filter(
          (t) =>
            t.amountMinor < 0 &&
            t.categoryId &&
            t.categoryId !== 'cat-transfers' &&
            t.categoryId !== 'cat-income' &&
            !isTxIgnored(t, ignoredRefs),
        )
        if (allOutflows.length === 0) return []

        const distinctMonths = [...new Set(allOutflows.map((t) => t.date.slice(0, 7)))]
          .filter(Boolean)
          .sort()
          .slice(-3)
        const monthSet = new Set(distinctMonths)
        const monthDivisor = Math.max(1, distinctMonths.length)

        const totalsByCat = new Map<string, number>()
        for (const tx of allOutflows) {
          if (!tx.categoryId || !monthSet.has(tx.date.slice(0, 7))) continue
          totalsByCat.set(
            tx.categoryId,
            (totalsByCat.get(tx.categoryId) ?? 0) + Math.abs(tx.amountMinor),
          )
        }

        const suggestions: BudgetInput[] = []
        for (const [categoryId, totalMinor] of totalsByCat.entries()) {
          const avgMinor = totalMinor / monthDivisor
          // Round up to nearest $25 ($2500 minor units) with a $25 floor
          const roundedMinor = Math.max(2500, Math.ceil(avgMinor / 2500) * 2500)
          suggestions.push({
            categoryId,
            month,
            limitMinor: roundedMinor,
            currency: 'USD',
          })
        }
        return suggestions.sort((a, b) => b.limitMinor - a.limitMinor)
      },

      async upsert(input: BudgetInput) {
        await ensureCategoriesSeeded()
        const existing = await db.budgets
          .where('[categoryId+month]')
          .equals([input.categoryId, input.month])
          .first()
        if (existing) {
          await db.budgets.update(existing.id, { limitMinor: input.limitMinor })
        } else {
          const cat = await db.categories.get(input.categoryId)
          await db.budgets.put({
            id: `b-${input.categoryId}-${input.month}`,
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
        const target = await db.budgets.get(id)
        if (target) {
          // Remove all monthly entries for this category so carried-forward limits are cleanly removed
          await db.budgets.where('categoryId').equals(target.categoryId).delete()
        } else {
          await db.budgets.delete(id)
        }
      },
    },

    categories: {
      async list() {
        await ensureCategoriesSeeded()
        return db.categories.toArray()
      },
    },

    accounts: {
      async list() {
        return db.accounts.toArray()
      },
      async create(input: AccountInput) {
        const created: Account = {
          id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: input.name.trim(),
          mask: input.mask?.trim() || undefined,
          currency: input.currency,
        }
        await db.accounts.put(created)
        return created
      },
    },

    rules: {
      async list() {
        return db.rules.toArray()
      },
      async create(input: RuleInput) {
        const normalized = input.merchant.trim()
        const lower = normalized.toLowerCase()
        const existing = (await db.rules.toArray()).find(
          (r) => r.merchant.toLowerCase() === lower,
        )
        const rule: Rule = {
          id: existing?.id ?? `rule-${Date.now()}`,
          merchant: normalized,
          categoryId: input.categoryId,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
        }
        await db.transaction('rw', [db.rules, db.transactions], async () => {
          await db.rules.put(rule)
          // Retroactively apply rule to existing transactions for this merchant
          const matching = await db.transactions
            .filter((t) => t.merchant.toLowerCase() === lower)
            .toArray()
          if (matching.length > 0) {
            await db.transactions.bulkPut(
              matching.map((t) => ({ ...t, categoryId: input.categoryId })),
            )
          }
        })
        return rule
      },
      async remove(id: string) {
        await db.rules.delete(id)
      },
    },

    ignoredAccounts: {
      async list() {
        return db.ignoredAccounts.toArray()
      },
      async add(accountRef: string, label?: string) {
        const normalized = normalizeAccountRef(accountRef)
        const existing = await db.ignoredAccounts
          .where('accountRef')
          .equals(normalized)
          .first()
        if (existing) return existing
        const created: IgnoredAccount = {
          id: `ign-${normalized}`,
          accountRef: normalized,
          label: label?.trim() || accountRef.trim(),
          createdAt: new Date().toISOString(),
        }
        await db.ignoredAccounts.put(created)
        return created
      },
      async remove(accountRef: string) {
        const normalized = normalizeAccountRef(accountRef)
        await db.ignoredAccounts.where('accountRef').equals(normalized).delete()
      },
    },

    data: {
      async export() {
        await ensureCategoriesSeeded()
        const payload: BackupPayload = {
          version: 2,
          exportedAt: new Date().toISOString(),
          accounts: await db.accounts.toArray(),
          categories: await db.categories.toArray(),
          imports: await db.imports.where('status').equals('committed').toArray(),
          transactions: await db.transactions.toArray(),
          rules: await db.rules.toArray(),
          subscriptions: await db.subscriptions.toArray(),
          budgets: await db.budgets.toArray(),
          ignoredAccounts: await db.ignoredAccounts.toArray(),
        }
        return new Blob([JSON.stringify(payload, null, 2)], {
          type: 'application/json',
        })
      },

      async restore(file: File) {
        let parsed: BackupPayload
        try {
          parsed = JSON.parse(await file.text()) as BackupPayload
        } catch {
          throw { kind: 'invalid-backup-file' } satisfies SpendlyError
        }
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !Array.isArray(parsed.transactions) ||
          !Array.isArray(parsed.accounts)
        ) {
          throw { kind: 'invalid-backup-file' } satisfies SpendlyError
        }

        await db.transaction(
          'rw',
          [
            db.accounts,
            db.categories,
            db.imports,
            db.drafts,
            db.transactions,
            db.rules,
            db.subscriptions,
            db.budgets,
            db.ignoredAccounts,
          ],
          async () => {
            await Promise.all([
              db.accounts.clear(),
              db.imports.clear(),
              db.drafts.clear(),
              db.transactions.clear(),
              db.rules.clear(),
              db.subscriptions.clear(),
              db.budgets.clear(),
              db.ignoredAccounts.clear(),
            ])
            if (parsed.categories && parsed.categories.length > 0) {
              await db.categories.clear()
              await db.categories.bulkPut(parsed.categories)
            } else {
              await db.categories.bulkPut(DEFAULT_CATEGORIES)
            }
            if (parsed.accounts.length > 0) await db.accounts.bulkPut(parsed.accounts)
            if (parsed.imports?.length) await db.imports.bulkPut(parsed.imports)
            if (parsed.transactions.length > 0) {
              await db.transactions.bulkPut(parsed.transactions)
            }
            if (parsed.rules?.length) await db.rules.bulkPut(parsed.rules)
            if (parsed.subscriptions?.length) {
              await db.subscriptions.bulkPut(parsed.subscriptions)
            }
            if (parsed.budgets?.length) await db.budgets.bulkPut(parsed.budgets)
            if (parsed.ignoredAccounts?.length) {
              await db.ignoredAccounts.bulkPut(parsed.ignoredAccounts)
            }
          },
        )
      },

      async clear() {
        await db.transaction(
          'rw',
          [
            db.accounts,
            db.imports,
            db.drafts,
            db.transactions,
            db.rules,
            db.subscriptions,
            db.budgets,
            db.ignoredAccounts,
          ],
          async () => {
            await Promise.all([
              db.accounts.clear(),
              db.imports.clear(),
              db.drafts.clear(),
              db.transactions.clear(),
              db.rules.clear(),
              db.subscriptions.clear(),
              db.budgets.clear(),
              db.ignoredAccounts.clear(),
            ])
          },
        )
      },

      async usage() {
        const [transactionCount, accountCount] = await Promise.all([
          db.transactions.count(),
          db.accounts.count(),
        ])
        let usedBytes = 0
        let quotaBytes = 0
        if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
          try {
            const est = await navigator.storage.estimate()
            usedBytes = est.usage ?? 0
            quotaBytes = est.quota ?? 0
          } catch {
            // ignore estimate failures
          }
        }
        return { transactionCount, accountCount, usedBytes, quotaBytes }
      },
    },
  }
}
