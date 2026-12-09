import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const targetPath = './sample.pdf'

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

function groupItemsIntoLines(items, yTolerance = 2.5) {
  // console.log('table')
  // console.table(items)
  const sorted = items
    .filter((it) => 'str' in it && it.str.trim().length > 0)
    .map((it) => ({
      str: it.str.trim(),
      x: it.transform[4],
      y: it.transform[5],
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x)
  //  console.log('sorted')
  // console.table(sorted)
  const lines = []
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

function isHeaderLine(line) {
  if (line.items.length < 3) return false
  const lowers = line.items.map((i) => i.str.toLowerCase())
  const hasDate = lowers.some((s) => s.includes('date'))
  const matches = lowers.filter((s) =>
    HEADER_KEYWORDS.some((kw) => s.includes(kw)),
  ).length
  return hasDate && matches >= 2
}

function computeColumnBounds(headerItems) {
  return headerItems.map((col, idx) => {
    let minX = -Infinity
    if (idx > 0) {
      const prev = headerItems[idx - 1]
      const gap = col.x - prev.x
      minX = gap > 120 ? Math.max(prev.x + 20, col.x - 45) : (prev.x + col.x) / 2
    }
    return { name: col.str, x: col.x, minX }
  })
}

function resolveColumnIndex(x, columns) {
  let idx = 0
  for (let i = 1; i < columns.length; i++) {
    if (x >= columns[i].minX) idx = i
  }
  return idx
}

function extractAccountNumber(lines) {
  const bsb = findFieldValue(lines, /^bsb$/i)
  let accountNumber = findFieldValue(lines, /^account\s+number$/i)
  if (accountNumber && bsb && !accountNumber.includes(bsb)) {
    accountNumber = `${bsb} ${accountNumber}`
  }
  return accountNumber ?? null
}

function normalizeIdPart(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ')
}

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

function toBase62(value, length) {
  let n = value
  let out = ''
  while (n > 0n) {
    out = BASE62[Number(n % 62n)] + out
    n /= 62n
  }
  return out.padStart(length, '0')
}

export function generateTransactionId({ accountNumber, date, amount, balance }) {
  const payload = [
    normalizeIdPart(accountNumber),
    normalizeIdPart(date),
    normalizeIdPart(amount),
    normalizeIdPart(balance),
  ].join('|')
  // First 64 bits of SHA-256 encoded in base62 (0-9A-Za-z) = 11 alphanumeric chars
  const uint64 = createHash('sha256').update(payload).digest().readBigUInt64BE(0)
  return toBase62(uint64, 11)
}

export async function parseRowData(buffer, accountNumberOverride = null) {
  const doc = await getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  }).promise

  const rows = []
  let accountNumber = accountNumberOverride
  let activeColumns = null
  let currentRow = null

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum)
    const { items } = await page.getTextContent()
    if (!items.length) continue

    const lines = groupItemsIntoLines(items)
    if (pageNum === 1 && !accountNumber) {
      accountNumber = extractAccountNumber(lines)
    }

    const headerIdx = lines.findIndex(isHeaderLine)
    if (headerIdx === -1) continue

    activeColumns = computeColumnBounds(lines[headerIdx].items)
    const firstColName = activeColumns[0].name
    const dateCol = activeColumns.find((c) => /date/i.test(c.name))?.name ?? firstColName
    const amountCol = activeColumns.find((c) => /amount|withdrawal|debit|deposit|credit/i.test(c.name))?.name
    const balanceCol = activeColumns.find((c) => /balance/i.test(c.name))?.name

    for (let i = headerIdx + 1; i < lines.length; i++) {
      const line = lines[i]
      // Skip page footer region (timestamps, legal disclaimers, version strings)
      if (line.y < 40) continue

      const cells = Object.fromEntries(activeColumns.map((c) => [c.name, '']))
      for (const item of line.items) {
        const col = activeColumns[resolveColumnIndex(item.x, activeColumns)]
        cells[col.name] = cells[col.name]
          ? `${cells[col.name]} ${item.str}`
          : item.str
      }

      const hasFirstCol = Boolean(cells[firstColName])
      const hasOtherCol = activeColumns.slice(1).some((c) => Boolean(cells[c.name]))

      if (hasFirstCol && hasOtherCol) {
        const id = generateTransactionId({
          accountNumber,
          date: cells[dateCol],
          amount: amountCol ? cells[amountCol] : '',
          balance: balanceCol ? cells[balanceCol] : '',
        })
        currentRow = { id, ...cells }
        rows.push(currentRow)
      } else if (hasFirstCol && !hasOtherCol) {
        // Standalone prose line (e.g. end-of-statement note) — not a table row
        currentRow = null
      } else if (currentRow) {
        // Continuation line (e.g. wrapped transaction details / card / value date)
        for (const col of activeColumns) {
          if (cells[col.name]) {
            currentRow[col.name] = currentRow[col.name]
              ? `${currentRow[col.name]}\n${cells[col.name]}`
              : cells[col.name]
          }
        }
      }
    }
  }

  return JSON.stringify(rows, null, 2)
}

function findFieldValue(lines, labelRegex) {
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

function extractDateRange(text) {
  if (!text) return null
  const rangePattern =
    /\bfrom\s+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s*(?:-|–|—|to)\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i
  const match = text.match(rangePattern)
  if (!match) return null
  return { from: match[1].trim(), to: match[2].trim() }
}

function extractBankName(pdfInfo, pageLines) {
  if (pdfInfo?.Author && pdfInfo.Author.trim()) {
    return pdfInfo.Author.trim()
  }
  const allText = pageLines
    .map((l) => l.items.map((i) => i.str).join(' '))
    .join('\n')
  const teamMatch = allText.match(/\bThe\s+([A-Za-z0-9 &]+?)\s+Team\b/i)
  if (teamMatch) return teamMatch[1].trim()
  const urlMatch = allText.match(/\b([a-z0-9-]+)\.(?:com|com\.au|net|org)\b/i)
  if (urlMatch) return urlMatch[1]
  return null
}

export async function parseTransactionMetadata(buffer, parsedRows = null) {
  const documentHash = createHash('sha256').update(buffer).digest('hex')

  const doc = await getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  }).promise

  const { info: pdfInfo } = await doc.getMetadata()

  const firstPage = await doc.getPage(1)
  const firstPageLines = groupItemsIntoLines((await firstPage.getTextContent()).items)
  const firstPageText = firstPageLines
    .map((l) => l.items.map((i) => i.str).join(' '))
    .join('\n')

  // Also check last non-empty page for closing bank signature / footer if needed
  let lastPageLines = []
  for (let p = doc.numPages; p >= 1; p--) {
    const page = await doc.getPage(p)
    const { items } = await page.getTextContent()
    if (items.length > 0) {
      lastPageLines = groupItemsIntoLines(items)
      break
    }
  }

  // 1. Account holder name
  let name = findFieldValue(firstPageLines, /^account\s+(?:name|holder)$/i)
  if (!name) {
    const dearMatch = firstPageText.match(/^Dear\s+(.+?),?\s*$/im)
    if (dearMatch) name = dearMatch[1].trim()
  }

  // 2. Account number & bank name
  const accountNumber = extractAccountNumber(firstPageLines)
  const bankName = extractBankName(pdfInfo, [...firstPageLines, ...lastPageLines])

  // 5. Transaction count (compute rows once if not passed in)
  const rows = parsedRows ?? JSON.parse(await parseRowData(buffer, accountNumber))
  const transactionCount = rows.length

  // 3. Summary date range
  let summaryDateRange =
    extractDateRange(pdfInfo?.Title) ?? extractDateRange(firstPageText)
  if (!summaryDateRange && rows.length > 0) {
    const dateKey =
      Object.keys(rows[0]).find((k) => /date/i.test(k)) ??
      Object.keys(rows[0]).find((k) => k !== 'id')
    if (dateKey) {
      summaryDateRange = {
        from: rows[0][dateKey] || null,
        to: rows[rows.length - 1][dateKey] || null,
      }
    }
  }

  // 4. Date summary printed
  const createdMatch = firstPageText.match(/^Created\s+(.+)$/im)
  const letterDateMatch = firstPageText.match(
    /^(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})$/m,
  )
  const dateSummaryPrinted =
    createdMatch?.[1]?.trim() ??
    pdfInfo?.CreationDate?.trim() ??
    letterDateMatch?.[1]?.trim() ??
    null

  return JSON.stringify(
    {
      name: name ?? null,
      accountNumber: accountNumber ?? null,
      bankName: bankName ?? null,
      summaryDateRange: summaryDateRange ?? null,
      dateSummaryPrinted,
      transactionCount,
      documentHash,
    },
    null,
    2,
  )
}

async function run(filePath) {
  const absolutePath = resolve(filePath)
  const info = await stat(absolutePath)
  const buffer = await readFile(absolutePath)
  const ext = extname(absolutePath).toLowerCase()

  console.log(`File: ${basename(absolutePath)}`)
  console.log(`Path: ${absolutePath}`)
  console.log(`Type: ${ext || '(no extension)'}`)
  console.log(`Size: ${info.size} bytes`)

  if (ext === '.pdf') {
    const json = await parseRowData(buffer)
    const rows = JSON.parse(json)
    const metadataJson = await parseTransactionMetadata(buffer, rows)
    console.log('--- Metadata ---')
    console.log(metadataJson)
    console.log(`Extracted rows: ${rows.length}`)
    console.table(rows.slice(0, 10))
  } else {
    const text = buffer.toString('utf8')
    const lines = text.split(/\r?\n/)
    console.log(`Lines: ${lines.length}`)
    console.log('--- Preview (first 10 lines) ---')
    console.log(lines.slice(0, 10).join('\n'))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run(process.argv[2] ?? targetPath).catch((err) => {
    console.error('Failed to read file:', err.message)
    process.exit(1)
  })
}
