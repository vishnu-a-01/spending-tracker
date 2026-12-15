import * as XLSX from 'xlsx'
import { parseMoneyMinor } from '../lib/format'
import type { ParseProgressUpdate } from './pdfParser'
import {
  bytesToHex,
  generateTransactionId,
  sha256Bytes,
  suggestColumnRole,
  validateDraftRows,
} from './statementUtils'
import type {
  DraftCell,
  DraftRow,
  ImportMetadata,
  RowIssue,
  SourceColumn,
  SpendlyError,
} from './types'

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

function extractMatrixFromExcel(buffer: ArrayBuffer): string[][] {
  const workbook = XLSX.read(buffer, { type: 'array', raw: false })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) {
    throw { kind: 'parse-failed', stage: 'parse' } satisfies SpendlyError
  }
  const sheet = workbook.Sheets[sheetName]
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  })
  return rawMatrix
    .map((row) => row.map((cell) => String(cell ?? '').trim()))
    .filter((row) => row.some((cell) => cell.length > 0))
}

function extractMatrixFromCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => parseCsvLine(l))
}

export async function parseTabularStatement(
  file: File,
  fileType: 'CSV' | 'Excel',
  opts: {
    existingTransactionSources?: Map<string, string>
    onProgress?: (update: ParseProgressUpdate) => void
  } = {},
): Promise<{
  columns: SourceColumn[]
  rows: DraftRow[]
  issues: RowIssue[]
  metadata: ImportMetadata
}> {
  const { existingTransactionSources, onProgress } = opts

  onProgress?.({
    stage: 'read',
    completedStages: [],
    percent: 15,
  })

  const arrayBuffer = await file.arrayBuffer()
  const documentHash = bytesToHex(await sha256Bytes(new Uint8Array(arrayBuffer)))

  onProgress?.({
    stage: 'detect',
    completedStages: ['read'],
    percent: 35,
  })

  const matrix =
    fileType === 'Excel'
      ? extractMatrixFromExcel(arrayBuffer)
      : extractMatrixFromCsv(new TextDecoder().decode(arrayBuffer))

  if (matrix.length < 2) {
    throw { kind: 'parse-failed', stage: 'parse' } satisfies SpendlyError
  }

  onProgress?.({
    stage: 'parse',
    completedStages: ['read', 'detect'],
    percent: 60,
    rowCount: matrix.length - 1,
  })

  // Find header row (first row with >= 2 non-empty cells)
  let headerIdx = matrix.findIndex(
    (row) => row.filter((c) => c.length > 0).length >= 2,
  )
  if (headerIdx === -1) headerIdx = 0

  const headers = matrix[headerIdx]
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
  const seenInFile = new Set<string>()

  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const values = matrix[i]
    const cells: Record<string, DraftCell> = {}
    columns.forEach((col, idx) => {
      const raw = values[idx] ?? ''
      cells[col.id] = {
        raw,
        parsed:
          col.suggestedRole === 'amount' ||
          col.suggestedRole === 'amount_out' ||
          col.suggestedRole === 'amount_in'
            ? parseMoneyMinor(raw)
            : raw,
      }
    })

    const baseId = await generateTransactionId({
      accountNumber: file.name,
      date: cells[dateColId]?.raw ?? '',
      amount: amountColId ? (cells[amountColId]?.raw ?? '') : '',
      balance: balanceColId ? (cells[balanceColId]?.raw ?? '') : '',
    })

    const existingSource = existingTransactionSources?.get(baseId)
    const isDuplicate = Boolean(existingSource)
    const isIntraFileDup = seenInFile.has(baseId)
    seenInFile.add(baseId)

    rows.push({
      rowId: isIntraFileDup ? `${baseId}_${i}` : baseId,
      rowNumber: rows.length + 1,
      selected: !isDuplicate,
      isDuplicate,
      duplicateSource: existingSource,
      editedColumns: [],
      cells,
    })
  }

  onProgress?.({
    stage: 'validate',
    completedStages: ['read', 'detect', 'parse'],
    percent: 85,
    rowCount: rows.length,
    processedRows: rows.length,
  })

  const issues = validateDraftRows(rows, columns)

  const summaryDateRange =
    rows.length > 0
      ? {
          from: rows[0].cells[dateColId]?.raw || null,
          to: rows[rows.length - 1].cells[dateColId]?.raw || null,
        }
      : null

  const metadata: ImportMetadata = {
    name: null,
    accountNumber: null,
    bankName: null,
    summaryDateRange,
    dateSummaryPrinted: null,
    transactionCount: rows.length,
    documentHash,
  }

  onProgress?.({
    stage: 'duplicates',
    completedStages: ['read', 'detect', 'parse', 'validate', 'duplicates'],
    percent: 100,
    rowCount: rows.length,
    processedRows: rows.length,
  })

  return { columns, rows, issues, metadata }
}
