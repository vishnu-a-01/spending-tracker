import { parseMoneyMinor } from '../lib/format'
import type { ColumnRole, DraftRow, RowIssue, SourceColumn } from './types'

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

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

export async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return new Uint8Array(digest)
}

export function bytesToHex(bytes: Uint8Array): string {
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

export function isValidDateText(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (/^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}$/.test(trimmed)) {
    return !Number.isNaN(Date.parse(trimmed))
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number)
    const dt = new Date(y, m - 1, d)
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
  }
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
