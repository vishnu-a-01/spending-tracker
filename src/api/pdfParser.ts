import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import type { TextItem, TextMarkedContent } from 'pdfjs-dist/types/src/display/api'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type {
  ColumnRole,
  DraftCell,
  DraftRow,
  ImportMetadata,
  ImportStage,
  RowIssue,
  SourceColumn,
  SpendlyError,
} from './types'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

const HEADER_KEYWORDS = [
  'date',
  'amount',
  'balance',
  'details',
  'description',
  'narration',
  'debit',
  'credit',
  'withdrawal',
  'deposit',
]

interface PositionedItem {
  str: string
  x: number
  y: number
}

interface VisualLine {
  y: number
  items: PositionedItem[]
}

interface ColumnBound {
  id: string
  name: string
  x: number
  minX: number
}

export interface ParsedStatementResult {
  pageCount: number
  columns: SourceColumn[]
  rows: DraftRow[]
  issues: RowIssue[]
  metadata: ImportMetadata
}

export interface ParseProgressUpdate {
  stage: ImportStage
  completedStages: ImportStage[]
  percent: number
  pageCount?: number
  rowCount?: number
  processedRows?: number
}

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return 'str' in item
}

function groupItemsIntoLines(
  items: (TextItem | TextMarkedContent)[],
  yTolerance = 2.5,
): VisualLine[] {
  const sorted: PositionedItem[] = items
    .filter((it): it is TextItem => isTextItem(it) && it.str.trim().length > 0)
    .map((it) => ({
      str: it.str.trim(),
      x: it.transform[4],
      y: it.transform[5],
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x)

  const lines: VisualLine[] = []
  for (const item of sorted) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(last.y - item.y) <= yTolerance) {
      last.items.push(item)
    } else {
      lines.push({ y: item.y, items: [item] })
    }
  }

  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x)
  }
  return lines
}

function isHeaderLine(line: VisualLine): boolean {
  if (line.items.length < 3) return false
  const lowers = line.items.map((i) => i.str.toLowerCase())
  const hasDate = lowers.some((s) => s.includes('date'))
  const matches = lowers.filter((s) =>
    HEADER_KEYWORDS.some((kw) => s.includes(kw)),
  ).length
  return hasDate && matches >= 2
}

function computeColumnBounds(headerItems: PositionedItem[]): ColumnBound[] {
  return headerItems.map((col, idx) => {
    let minX = -Infinity
    if (idx > 0) {
      const prev = headerItems[idx - 1]
      const gap = col.x - prev.x
      minX = gap > 120 ? Math.max(prev.x + 20, col.x - 45) : (prev.x + col.x) / 2
    }
    return { id: `col-${idx}`, name: col.str, x: col.x, minX }
  })
}

function resolveColumnIndex(x: number, columns: ColumnBound[]): number {
  let idx = 0
  for (let i = 1; i < columns.length; i++) {
    if (x >= columns[i].minX) idx = i
  }
  return idx
}

export function suggestColumnRole(header: string): ColumnRole {
  const h = header.toLowerCase().trim()
  if (h.includes('date')) return 'date'
  if (h.includes('balance')) return 'ignore'
  if (h.includes('withdrawal') || h.includes('debit') || h.includes('out')) {
    return 'amount_out'
  }
  if (h.includes('deposit') || h.includes('credit') || h.includes('in')) {
    return 'amount_in'
  }
  if (h.includes('amount')) return 'amount'
  if (h.includes('ref') || h.includes('chq') || h.includes('cheque')) {
    return 'reference'
  }
  if (
    h.includes('detail') ||
    h.includes('description') ||
    h.includes('narration') ||
    h.includes('merchant') ||
    h.includes('particular')
  ) {
    return 'description'
  }
  return 'ignore'
}

function findFieldValue(lines: VisualLine[], labelRegex: RegExp): string | null {
  for (const line of lines) {
    if (line.items.length >= 2 && labelRegex.test(line.items[0].str)) {
      return line.items
        .slice(1)
        .map((i) => i.str)
        .join(' ')
        .trim()
    }
    const joined = line.items.map((i) => i.str).join(' ')
    const inlineMatch = joined.match(
      new RegExp(`^${labelRegex.source}\\s*[:\\-]?\\s+(.+)$`, 'i'),
    )
    if (inlineMatch) return inlineMatch[1].trim()
  }
  return null
}

function extractAccountNumber(lines: VisualLine[]): string | null {
  const bsb = findFieldValue(lines, /^bsb$/i)
  let accountNumber = findFieldValue(lines, /^account\s+number$/i)
  if (accountNumber && bsb && !accountNumber.includes(bsb)) {
    accountNumber = `${bsb} ${accountNumber}`
  }
  return accountNumber ?? null
}

function extractDateRange(
  text: string | undefined | null,
): { from: string | null; to: string | null } | null {
  if (!text) return null
  const rangePattern =
    /\bfrom\s+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s*(?:-|–|—|to)\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i
  const match = text.match(rangePattern)
  if (!match) return null
  return { from: match[1].trim(), to: match[2].trim() }
}

function extractBankName(
  pdfInfo: Record<string, unknown> | undefined,
  pageLines: VisualLine[],
): string | null {
  const author = typeof pdfInfo?.Author === 'string' ? pdfInfo.Author.trim() : ''
  if (author) return author
  const allText = pageLines
    .map((l) => l.items.map((i) => i.str).join(' '))
    .join('\n')
  const teamMatch = allText.match(/\bThe\s+([A-Za-z0-9 &]+?)\s+Team\b/i)
  if (teamMatch) return teamMatch[1].trim()
  const urlMatch = allText.match(/\b([a-z0-9-]+)\.(?:com|com\.au|net|org)\b/i)
  if (urlMatch) return urlMatch[1]
  return null
}

function normalizeIdPart(value: string | undefined | null): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ')
}

function toBase62(value: bigint, length: number): string {
  let n = value
  let out = ''
  while (n > 0n) {
    out = BASE62[Number(n % 62n)] + out
    n /= 62n
  }
  return out.padStart(length, '0')
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return new Uint8Array(digest)
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = ''
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0')
  }
  return hex
}

export async function generateTransactionId(parts: {
  accountNumber: string | null
  date: string
  amount: string
  balance: string
}): Promise<string> {
  const payload = [
    normalizeIdPart(parts.accountNumber),
    normalizeIdPart(parts.date),
    normalizeIdPart(parts.amount),
    normalizeIdPart(parts.balance),
  ].join('|')
  const encoded = new TextEncoder().encode(payload)
  const hashBytes = await sha256Bytes(encoded)
  const view = new DataView(
    hashBytes.buffer,
    hashBytes.byteOffset,
    hashBytes.byteLength,
  )
  const uint64 = view.getBigUint64(0, false)
  return toBase62(uint64, 11)
}

export function parseMoneyMinor(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, '')
  if (!cleaned) return null
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  return Math.round(num * 100)
}

export function isValidDateText(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  // DD Mon YYYY (e.g. 02 Mar 2026)
  if (/^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}$/.test(trimmed)) {
    return !Number.isNaN(Date.parse(trimmed))
  }
  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number)
    const dt = new Date(y, m - 1, d)
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
  }
  // DD/MM/YYYY or MM/DD/YYYY (check plausible month/day ranges)
  const slash = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (slash) {
    const a = Number(slash[1])
    const b = Number(slash[2])
    const validDM = a >= 1 && a <= 31 && b >= 1 && b <= 12
    const validMD = a >= 1 && a <= 12 && b >= 1 && b <= 31
    return validDM || validMD
  }
  return !Number.isNaN(Date.parse(trimmed))
}

export function validateDraftRows(
  rows: DraftRow[],
  columns: SourceColumn[],
  roleOverrides?: Record<string, ColumnRole>,
): RowIssue[] {
  const issues: RowIssue[] = []
  const roleOf = (col: SourceColumn) => roleOverrides?.[col.id] ?? col.suggestedRole

  const dateCol = columns.find((c) => roleOf(c) === 'date')
  const amountCols = columns.filter((c) => {
    const r = roleOf(c)
    return r === 'amount' || r === 'amount_out' || r === 'amount_in'
  })

  for (const row of rows) {
    if (dateCol) {
      const rawDate = row.cells[dateCol.id]?.raw ?? ''
      if (!isValidDateText(rawDate)) {
        issues.push({
          rowId: row.rowId,
          columnId: dateCol.id,
          code: rawDate.trim() ? 'invalid-date' : 'missing-required',
        })
      }
    }

    for (const col of amountCols) {
      const rawAmt = row.cells[col.id]?.raw?.trim() ?? ''
      if (rawAmt && parseMoneyMinor(rawAmt) === null) {
        issues.push({
          rowId: row.rowId,
          columnId: col.id,
          code: 'invalid-amount',
        })
      }
    }
  }

  return issues
}

export async function parsePdfStatement(
  file: File,
  opts: {
    existingTransactionIds?: Set<string>
    onProgress?: (update: ParseProgressUpdate) => void
    isCancelled?: () => boolean
  } = {},
): Promise<ParsedStatementResult> {
  const { existingTransactionIds, onProgress, isCancelled } = opts

  onProgress?.({
    stage: 'read',
    completedStages: [],
    percent: 10,
  })

  const arrayBuffer = await file.arrayBuffer()
  const rawBytes = new Uint8Array(arrayBuffer)
  const documentHash = bytesToHex(await sha256Bytes(rawBytes))

  if (isCancelled?.()) {
    throw { kind: 'parse-failed', stage: 'read' } satisfies SpendlyError
  }

  onProgress?.({
    stage: 'detect',
    completedStages: ['read'],
    percent: 22,
  })

  const loadingTask = getDocument({
    data: rawBytes.slice(),
    useSystemFonts: true,
    verbosity: 0,
  })

  let doc
  try {
    doc = await loadingTask.promise
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'PasswordException') {
      throw { kind: 'pdf-password-required' } satisfies SpendlyError
    }
    throw { kind: 'parse-failed', stage: 'detect' } satisfies SpendlyError
  }

  const pageCount = doc.numPages
  const metadataResult = await doc.getMetadata().catch(() => ({ info: undefined }))
  const pdfInfo = metadataResult.info as Record<string, unknown> | undefined

  onProgress?.({
    stage: 'parse',
    completedStages: ['read', 'detect'],
    percent: 30,
    pageCount,
  })

  interface RawExtractedRow {
    rowNumber: number
    cells: Record<string, string>
  }

  const rawRows: RawExtractedRow[] = []
  let activeColumns: ColumnBound[] | null = null
  let firstColumns: SourceColumn[] = []
  let firstPageLines: VisualLine[] = []
  let lastPageLines: VisualLine[] = []
  let accountNumber: string | null = null
  let currentRow: RawExtractedRow | null = null

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    if (isCancelled?.()) {
      await loadingTask.destroy()
      throw { kind: 'parse-failed', stage: 'parse' } satisfies SpendlyError
    }

    const page = await doc.getPage(pageNum)
    const { items } = await page.getTextContent()
    if (!items.length) continue

    const lines = groupItemsIntoLines(items)
    if (pageNum === 1) {
      firstPageLines = lines
      accountNumber = extractAccountNumber(lines)
    }
    lastPageLines = lines

    const headerIdx = lines.findIndex(isHeaderLine)
    if (headerIdx === -1) continue

    const pageBounds = computeColumnBounds(lines[headerIdx].items)
    if (!activeColumns) {
      activeColumns = pageBounds
      firstColumns = pageBounds.map((col) => ({
        id: col.id,
        header: col.name,
        suggestedRole: suggestColumnRole(col.name),
      }))
    } else {
      // Align column IDs with the first detected header
      activeColumns = pageBounds.map((col, idx) => ({
        ...col,
        id: firstColumns[idx]?.id ?? col.id,
      }))
    }

    const firstColId = activeColumns[0].id

    for (let i = headerIdx + 1; i < lines.length; i++) {
      const line = lines[i]
      if (line.y < 40) continue

      const cells: Record<string, string> = {}
      for (const c of activeColumns) cells[c.id] = ''

      for (const item of line.items) {
        const col = activeColumns[resolveColumnIndex(item.x, activeColumns)]
        cells[col.id] = cells[col.id] ? `${cells[col.id]} ${item.str}` : item.str
      }

      const hasFirstCol = Boolean(cells[firstColId])
      const hasOtherCol = activeColumns.slice(1).some((c) => Boolean(cells[c.id]))

      if (hasFirstCol && hasOtherCol) {
        currentRow = { rowNumber: rawRows.length + 1, cells }
        rawRows.push(currentRow)
      } else if (hasFirstCol && !hasOtherCol) {
        currentRow = null
      } else if (currentRow) {
        for (const col of activeColumns) {
          if (cells[col.id]) {
            currentRow.cells[col.id] = currentRow.cells[col.id]
              ? `${currentRow.cells[col.id]}\n${cells[col.id]}`
              : cells[col.id]
          }
        }
      }
    }

    const parsePct = 30 + Math.round((pageNum / pageCount) * 45)
    onProgress?.({
      stage: 'parse',
      completedStages: ['read', 'detect'],
      percent: parsePct,
      pageCount,
      rowCount: rawRows.length,
    })
  }

  await loadingTask.destroy()

  if (firstColumns.length === 0 || rawRows.length === 0) {
    throw { kind: 'pdf-no-table' } satisfies SpendlyError
  }

  onProgress?.({
    stage: 'validate',
    completedStages: ['read', 'detect', 'parse'],
    percent: 82,
    pageCount,
    rowCount: rawRows.length,
    processedRows: rawRows.length,
  })

  const dateColId =
    firstColumns.find((c) => c.suggestedRole === 'date')?.id ?? firstColumns[0].id
  const amountColId =
    firstColumns.find(
      (c) =>
        c.suggestedRole === 'amount' ||
        c.suggestedRole === 'amount_out' ||
        c.suggestedRole === 'amount_in',
    )?.id ?? null
  const balanceColId =
    firstColumns.find((c) => c.header.toLowerCase().includes('balance'))?.id ?? null

  // Build DraftRows with deterministic 11-char Base62 IDs
  const rows: DraftRow[] = []
  const seenInFile = new Set<string>()

  for (const rawRow of rawRows) {
    const baseId = await generateTransactionId({
      accountNumber,
      date: rawRow.cells[dateColId] ?? '',
      amount: amountColId ? (rawRow.cells[amountColId] ?? '') : '',
      balance: balanceColId ? (rawRow.cells[balanceColId] ?? '') : '',
    })

    const isExistingDup = existingTransactionIds?.has(baseId) ?? false
    const isIntraFileDup = seenInFile.has(baseId)
    seenInFile.add(baseId)

    const cells: Record<string, DraftCell> = {}
    for (const col of firstColumns) {
      const raw = rawRow.cells[col.id] ?? ''
      cells[col.id] = {
        raw,
        parsed:
          col.suggestedRole === 'amount' ||
          col.suggestedRole === 'amount_out' ||
          col.suggestedRole === 'amount_in'
            ? parseMoneyMinor(raw)
            : raw,
      }
    }

    rows.push({
      rowId: isIntraFileDup ? `${baseId}_${rawRow.rowNumber}` : baseId,
      rowNumber: rawRow.rowNumber,
      selected: !isExistingDup,
      isDuplicate: isExistingDup,
      duplicateSource: isExistingDup ? 'Already imported' : undefined,
      editedColumns: [],
      cells,
    })
  }

  const issues = validateDraftRows(rows, firstColumns)

  onProgress?.({
    stage: 'duplicates',
    completedStages: ['read', 'detect', 'parse', 'validate'],
    percent: 94,
    pageCount,
    rowCount: rows.length,
    processedRows: rows.length,
  })

  // Extract statement metadata
  const firstPageText = firstPageLines
    .map((l) => l.items.map((i) => i.str).join(' '))
    .join('\n')

  let name = findFieldValue(firstPageLines, /^account\s+(?:name|holder)$/i)
  if (!name) {
    const dearMatch = firstPageText.match(/^Dear\s+(.+?),?\s*$/im)
    if (dearMatch) name = dearMatch[1].trim()
  }

  const bankName = extractBankName(pdfInfo, [...firstPageLines, ...lastPageLines])
  const pdfTitle = typeof pdfInfo?.Title === 'string' ? pdfInfo.Title : undefined
  const pdfCreationDate =
    typeof pdfInfo?.CreationDate === 'string' ? pdfInfo.CreationDate.trim() : undefined

  let summaryDateRange =
    extractDateRange(pdfTitle) ?? extractDateRange(firstPageText)
  if (!summaryDateRange && rows.length > 0) {
    summaryDateRange = {
      from: rows[0].cells[dateColId]?.raw || null,
      to: rows[rows.length - 1].cells[dateColId]?.raw || null,
    }
  }

  const createdMatch = firstPageText.match(/^Created\s+(.+)$/im)
  const letterDateMatch = firstPageText.match(
    /^(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})$/m,
  )
  const dateSummaryPrinted =
    createdMatch?.[1]?.trim() ??
    pdfCreationDate ??
    letterDateMatch?.[1]?.trim() ??
    null

  const metadata: ImportMetadata = {
    name: name ?? null,
    accountNumber,
    bankName,
    summaryDateRange,
    dateSummaryPrinted,
    transactionCount: rows.length,
    documentHash,
  }

  onProgress?.({
    stage: 'duplicates',
    completedStages: ['read', 'detect', 'parse', 'validate', 'duplicates'],
    percent: 100,
    pageCount,
    rowCount: rows.length,
    processedRows: rows.length,
  })

  return {
    pageCount,
    columns: firstColumns,
    rows,
    issues,
    metadata,
  }
}
