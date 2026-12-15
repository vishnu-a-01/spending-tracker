/**
 * Shared Facade Contract & DTO Types (Layer 1 <-> Layer 2 seam).
 *
 * Rules:
 * - Money is integer minor units (e.g. cents) plus ISO currency code. No floats cross the facade.
 * - Dates are ISO strings (YYYY-MM-DD or full ISO timestamp).
 * - Errors are typed discriminated unions; raw strings from logic are never shown to users.
 */

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'AUD' | 'CAD'

export interface Money {
  /** Integer minor units (e.g. 1549 = $15.49). Positive for magnitude; sign handled by direction or signed fields. */
  minor: number
  currency: CurrencyCode
}

export type Unsubscribe = () => void

export type SpendlyError =
  | { kind: 'unsupported-file-type'; accepted: string[] }
  | { kind: 'pdf-no-table' }
  | { kind: 'pdf-password-required' }
  | { kind: 'parse-failed'; stage: ImportStage }
  | { kind: 'draft-not-found'; draftId: string }
  | { kind: 'commit-failed' }
  | { kind: 'storage-quota-exceeded' }
  | { kind: 'invalid-backup-file' }
  | { kind: 'unknown' }

export type ImportStage = 'read' | 'detect' | 'parse' | 'validate' | 'duplicates'

export interface ImportProgress {
  draftId: string
  stage: ImportStage
  completedStages: ImportStage[]
  percent: number
  rowCount?: number
  processedRows?: number
  fileType?: 'PDF' | 'CSV' | 'Excel'
  pageCount?: number
  error?: SpendlyError
}

export type ColumnRole =
  | 'date'
  | 'description'
  | 'amount'
  | 'amount_out'
  | 'amount_in'
  | 'reference'
  | 'ignore'

export interface SourceColumn {
  id: string
  header: string
  suggestedRole: ColumnRole
}

export interface DraftCell {
  raw: string
  parsed?: string | number | null
}

export interface DraftRow {
  rowId: string
  rowNumber: number
  selected: boolean
  isDuplicate: boolean
  duplicateSource?: string
  editedColumns: string[]
  cells: Record<string, DraftCell>
}

export interface RowIssue {
  rowId: string
  columnId: string
  code: 'invalid-date' | 'invalid-amount' | 'missing-required'
}

export interface ImportMetadata {
  name: string | null
  accountNumber: string | null
  bankName: string | null
  summaryDateRange: { from: string | null; to: string | null } | null
  dateSummaryPrinted: string | null
  transactionCount: number
  documentHash: string
}

export interface ImportDraft {
  draftId: string
  fileName: string
  fileSizeBytes: number
  fileType: 'PDF' | 'CSV' | 'Excel'
  pageCount?: number
  createdAt: string
  metadata?: ImportMetadata
  columns: SourceColumn[]
  columnRoles?: Record<string, ColumnRole>
  rows: DraftRow[]
  issues: RowIssue[]
}

export interface ImportResult {
  importId: string
  accountId: string
  importedCount: number
  skippedCount: number
}

export interface ImportSummary {
  id: string
  fileName: string
  fileType: 'PDF' | 'CSV' | 'Excel'
  status: 'draft' | 'committed'
  importedAt: string
  rowsKept: number
  rowsTotal: number
  periodStart: string
  periodEnd: string
  accountId?: string
  accountName?: string
}

export interface Account {
  id: string
  name: string
  mask?: string
  currency: CurrencyCode
}

export interface AccountInput {
  name: string
  mask?: string
  currency: CurrencyCode
}

export type SeriesColorToken = 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7' | 's8'

export interface Category {
  id: string
  name: string
  colorToken?: SeriesColorToken
}

export type TxDirection = 'all' | 'out' | 'in'

export interface DateRange {
  from: string // ISO YYYY-MM-DD
  to: string   // ISO YYYY-MM-DD
}

export interface TxFilter {
  search?: string
  range?: DateRange
  accountId?: string
  categoryId?: string
  direction?: TxDirection
  uncategorizedOnly?: boolean
  excludeIgnored?: boolean
  sortBy?: 'date' | 'merchant' | 'amount'
  sortDir?: 'asc' | 'desc'
}

export interface PageRequest {
  page: number
  pageSize: number
}

export interface Totals {
  outMinor: number
  inMinor: number
  ignoredCount?: number
  currency: CurrencyCode
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface Transaction {
  id: string
  importId: string
  date: string
  merchant: string
  categoryId: string | null
  accountId: string
  accountLabel: string
  amountMinor: number // negative = outflow, positive = inflow
  currency: CurrencyCode
  note?: string
  sourceFileName: string
  sourceRowNumber: number
  rawText: string
  counterpartyAccount?: string | null
  ignored?: boolean
}

export interface IgnoredAccount {
  id: string
  accountRef: string
  label: string
  createdAt: string
}

export interface PeriodDelta {
  currentMinor: number
  previousMinor: number
  percentChange: number | null
  currency: CurrencyCode
}

export interface Summary {
  spent: PeriodDelta
  income: PeriodDelta
  net: PeriodDelta
  activeSubscriptionsCount: number
  subscriptionsMonthlyMinor: number
  currency: CurrencyCode
  lastImportLabel?: string
}

export interface SeriesPoint {
  bucket: string // e.g. '2026-10' or '2026-10-01'
  label: string  // e.g. 'Oct'
  amountMinor: number
  currency: CurrencyCode
}

export interface CategoryTotal {
  categoryId: string
  categoryName: string
  colorToken?: SeriesColorToken
  amountMinor: number
  currency: CurrencyCode
}

export interface MerchantTotal {
  merchant: string
  count: number
  amountMinor: number
  currency: CurrencyCode
}

export type SubscriptionStatus =
  | 'active'
  | 'pending'
  | 'price-changed'
  | 'possibly-cancelled'
  | 'dismissed'

export interface SubscriptionInput {
  service: string
  cadenceLabel: string
  nextChargeDate: string
  eachTimeMinor: number
  perYearMinor: number
  currency: CurrencyCode
}

export interface Subscription {
  id: string
  service: string
  cadenceLabel: string
  lastChargeDate: string
  nextChargeDate: string
  eachTimeMinor: number
  perYearMinor: number
  currency: CurrencyCode
  status: SubscriptionStatus
  confidenceNote?: string
}

export interface UpcomingCharge {
  subscriptionId: string
  service: string
  chargeDate: string
  amountMinor: number
  currency: CurrencyCode
}

export interface BudgetStatus {
  id: string
  categoryId: string
  categoryName: string
  colorToken?: SeriesColorToken
  month: string // YYYY-MM
  spentMinor: number
  limitMinor: number
  currency: CurrencyCode
}

export interface BudgetInput {
  categoryId: string
  month: string
  limitMinor: number
  currency: CurrencyCode
}

export interface Rule {
  id: string
  merchant: string
  categoryId: string
  createdAt: string
}

export interface RuleInput {
  merchant: string
  categoryId: string
}

export interface StorageUsage {
  transactionCount: number
  accountCount: number
  usedBytes: number
  quotaBytes: number
}

export interface SpendlyApi {
  hasData(): Promise<boolean>
  imports: {
    start(file: File): Promise<{ draftId: string }>
    retryWithPassword(draftId: string, password: string): Promise<void>
    onProgress(draftId: string, cb: (p: ImportProgress) => void): Unsubscribe
    getDraft(draftId: string): Promise<ImportDraft>
    saveDraft(
      draftId: string,
      patch: { rows?: DraftRow[]; columnRoles?: Record<string, ColumnRole>; issues?: RowIssue[] },
    ): Promise<void>
    validate(
      draftId: string,
      rows: DraftRow[],
      columnRoles?: Record<string, ColumnRole>,
    ): Promise<RowIssue[]>
    commit(
      draftId: string,
      opts: { accountId: string; rows: DraftRow[]; columnRoles?: Record<string, ColumnRole> },
    ): Promise<ImportResult>
    discard(draftId: string): Promise<void>
    list(): Promise<ImportSummary[]>
    undo(importId: string): Promise<void>
  }
  transactions: {
    query(
      filter: TxFilter,
      page: PageRequest,
    ): Promise<Page<Transaction> & { totals: Totals }>
    update(
      id: string,
      patch: { categoryId?: string | null; note?: string; merchant?: string },
    ): Promise<Transaction>
  }
  analytics: {
    summary(range: DateRange, accountId?: string): Promise<Summary>
    spendOverTime(
      range: DateRange,
      bucket: 'day' | 'month',
      accountId?: string,
    ): Promise<SeriesPoint[]>
    byCategory(range: DateRange, accountId?: string): Promise<CategoryTotal[]>
    topMerchants(
      range: DateRange,
      limit: number,
      accountId?: string,
    ): Promise<MerchantTotal[]>
  }
  subscriptions: {
    list(): Promise<Subscription[]>
    upcoming(days: number): Promise<UpcomingCharge[]>
    confirm(id: string): Promise<void>
    dismiss(id: string): Promise<void>
    create(input: SubscriptionInput): Promise<Subscription>
    remove(id: string): Promise<void>
  }
  budgets: {
    list(month: string): Promise<BudgetStatus[]>
    suggest(month: string): Promise<BudgetInput[]>
    upsert(b: BudgetInput): Promise<void>
    remove(id: string): Promise<void>
  }
  categories: {
    list(): Promise<Category[]>
  }
  accounts: {
    list(): Promise<Account[]>
    create(a: AccountInput): Promise<Account>
  }
  rules: {
    list(): Promise<Rule[]>
    create(r: RuleInput): Promise<Rule>
    remove(id: string): Promise<void>
  }
  ignoredAccounts: {
    list(): Promise<IgnoredAccount[]>
    add(accountRef: string, label?: string): Promise<IgnoredAccount>
    remove(accountRef: string): Promise<void>
  }
  data: {
    export(): Promise<Blob>
    restore(file: File): Promise<void>
    clear(): Promise<void>
    usage(): Promise<StorageUsage>
  }
}
