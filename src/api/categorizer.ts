import type { Category, Rule, Subscription, Transaction } from './types'

/**
 * Standard categories with fixed series colors (s1–s8) per the Spendly design system.
 * Seeded once into IndexedDB on first DB open.
 */
export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-housing', name: 'Housing', colorToken: 's1' },
  { id: 'cat-groceries', name: 'Groceries', colorToken: 's2' },
  { id: 'cat-transport', name: 'Transport', colorToken: 's3' },
  { id: 'cat-dining', name: 'Dining', colorToken: 's4' },
  { id: 'cat-shopping', name: 'Shopping', colorToken: 's5' },
  { id: 'cat-subscriptions', name: 'Subscriptions', colorToken: 's6' },
  { id: 'cat-utilities', name: 'Utilities', colorToken: 's7' },
  { id: 'cat-health', name: 'Health & Fitness', colorToken: 's8' },
  { id: 'cat-income', name: 'Income' },
  { id: 'cat-transfers', name: 'Transfers' },
  { id: 'cat-cash', name: 'Cash' },
  { id: 'cat-other', name: 'Other' },
]

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
}

/**
 * Cleans raw bank statement narration into a readable merchant label
 * while preserving the original narration in `tx.rawText`.
 */
export function cleanMerchantName(rawDescription: string): string {
  const firstLine = rawDescription
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0)

  if (!firstLine) return 'Transaction'

  // Specific cleanups for common verbose bank strings
  if (/uber\s*\*?\s*eats/i.test(firstLine)) return 'Uber Eats'
  if (/uber\s*\*?\s*trip/i.test(firstLine)) return 'Uber'
  if (/transportfornsw|opal/i.test(firstLine)) return 'Transport for NSW'
  if (/anytime\s*fitness/i.test(firstLine)) return 'Anytime Fitness'
  if (/^coles\b/i.test(firstLine)) return 'Coles'
  if (/woolworths|ww\s*metro/i.test(firstLine)) return 'Woolworths'
  if (/^aldi\b/i.test(firstLine)) return 'ALDI'
  if (/netflix/i.test(firstLine)) return 'Netflix'
  if (/spotify/i.test(firstLine)) return 'Spotify'
  if (/amazon|amzn/i.test(firstLine)) return 'Amazon'
  if (/wholefds|whole\s*foods/i.test(firstLine)) return 'Whole Foods'
  if (/trader\s*joe/i.test(firstLine)) return "Trader Joe's"
  if (/apple\.com\/bill|icloud/i.test(firstLine)) return 'Apple'
  if (/^salary\s+/i.test(firstLine)) {
    const rest = firstLine.replace(/^salary\s+/i, '').trim()
    return `Salary · ${toTitleCase(rest)}`
  }

  let cleaned = firstLine
    .replace(/^(POS|EFTPOS|VISA|DEBIT|CARD)\s+\d*\s*/i, '')
    .replace(/\b(AUS|AU|NSW|VIC|QLD|WA|SA|USA|US|CA|TX|NY)\b/g, '')
    .replace(/\bSYDNEY\b|\bMELBOURNE\b|\bBRISBANE\b|\bPERTH\b/gi, '')
    .replace(/\b[A-Z]{2,3}\*\s*/g, '')
    .replace(/#\d+/g, '')
    .replace(/\b\d{4,}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

  if (!cleaned) cleaned = firstLine

  // Convert ALL-CAPS merchant names to Title Case for readability
  if (cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned)) {
    cleaned = toTitleCase(cleaned)
  }

  return cleaned
}

const KEYWORD_RULES: { pattern: RegExp; categoryId: string }[] = [
  { pattern: /\b(salary|payroll|wages|direct credit|dividend)\b/i, categoryId: 'cat-income' },
  { pattern: /\b(transfer|payid|osko|bpay|venmo|zelle|internal)\b/i, categoryId: 'cat-transfers' },
  { pattern: /\b(atm\s*withdrawal|cash\s*out|atm\b)\b/i, categoryId: 'cat-cash' },
  { pattern: /\b(rent|mortgage|apartment|real\s*estate|property|strata)\b/i, categoryId: 'cat-housing' },
  {
    pattern:
      /\b(coles|woolworths|aldi|iga|harris\s*farm|whole\s*foods|wholefds|trader\s*joe|costco|grocer|supermarket|mart)\b/i,
    categoryId: 'cat-groceries',
  },
  {
    pattern:
      /\b(uber\s*eats|doordash|menulog|deliveroo|starbucks|cafe|coffee|bakery|mcdonald|kfc|hungry\s*jack|domino|pizza|sushi|thai|indian|ramen|grill|burger|kitchen|restaurant|bistro|chipotle|subway|nando|guzman)\b/i,
    categoryId: 'cat-dining',
  },
  {
    pattern:
      /\b(transportfornsw|opal|myki|uber\b|didi|ola|taxi|cab|shell|bp\b|ampol|caltex|7-eleven|metro\s*petroleum|fuel|parking|wilson|linkt|toll)\b/i,
    categoryId: 'cat-transport',
  },
  {
    pattern:
      /\b(netflix|spotify|disney|hulu|stan|binge|prime\s*video|youtube|icloud|apple\.com|openai|chatgpt|claude|github|patreon|nyt|subscription|membership)\b/i,
    categoryId: 'cat-subscriptions',
  },
  {
    pattern:
      /\b(anytime\s*fitness|gym|fitness|chemist|pharmacy|doctor|medical|dental|physio|optometrist|medicare|bupa|medibank)\b/i,
    categoryId: 'cat-health',
  },
  {
    pattern:
      /\b(electricity|energy|origin|agl|telstra|optus|vodafone|nbn|internet|water|gas|council|utility|insurance)\b/i,
    categoryId: 'cat-utilities',
  },
  {
    pattern:
      /\b(amazon|amzn|ebay|kmart|target|big\s*w|bunnings|jb\s*hi-fi|officeworks|ikea|uniqlo|zara|h&m|nike|adidas|myer|david\s*jones|apple\s*store|chemist\s*warehouse)\b/i,
    categoryId: 'cat-shopping',
  },
]

/**
 * Extracts a counterparty account number from a transaction details string
 * (e.g. "Transfer to xx6370 CommBank app" -> "xx6370", "Transfer from **6370" -> "**6370"),
 * while deliberately ignoring debit/credit card references like "Card xx0035".
 */
export function extractCounterpartyAccount(rawText: string): string | null {
  if (!rawText) return null

  // 1. Explicit transfer/account context with masked number (e.g. "to xx6370", "from **6370", "account ••6370")
  const maskedContext = rawText.match(
    /\b(?:to|from|account|acct|a\/c)\s+(?:account\s+|acct\s+)?((?:xx|\*{2,4}|•{2,4})\d{3,6})\b/i,
  )
  if (maskedContext) return maskedContext[1]

  // 2. Explicit transfer/account context with full numeric account (optional BSB prefix)
  const fullContext = rawText.match(
    /\b(?:transfer\s+(?:to|from)|(?:to|from)\s+(?:account|acct|a\/c))\s+(?:bsb\s+\d{3}-?\d{3}\s+)?(\d{6,12})\b/i,
  )
  if (fullContext) return fullContext[1]

  // 3. Standalone masked account token not preceded by "Card"
  const lines = rawText.split(/\r?\n/)
  for (const line of lines) {
    if (/^\s*card\b/i.test(line)) continue
    const masked = line.match(/\b((?:xx|\*{2,4}|•{2,4})\d{3,6})\b/i)
    if (masked && !/\bcard\s+$/i.test(line.slice(0, masked.index ?? 0))) {
      return masked[1]
    }
  }

  return null
}

/**
 * Normalizes an account reference so "xx6370", "XX6370", "**6370", and "••6370"
 * resolve to the same canonical key ("xx6370").
 */
export function normalizeAccountRef(ref: string): string {
  const trimmed = ref.trim().toLowerCase()
  const maskedDigits = trimmed.match(/^(?:xx|\*{2,4}|•{2,4})(\d{3,6})$/)
  if (maskedDigits) return `xx${maskedDigits[1]}`
  return trimmed.replace(/\s+/g, '')
}

export function categorizeTransaction(
  merchant: string,
  rawText: string,
  amountMinor: number,
  userRules: Rule[],
): string | null {
  const merchantLower = merchant.toLowerCase().trim()

  // 1. User-created rules always win
  const matchedRule = userRules.find(
    (r) => r.merchant.toLowerCase().trim() === merchantLower,
  )
  if (matchedRule) return matchedRule.categoryId

  // 2. Built-in keyword heuristics
  const haystack = `${merchant} ${rawText}`
  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(haystack)) {
      // Avoid filing a debit as Income unless it's actually an inflow
      if (rule.categoryId === 'cat-income' && amountMinor < 0) continue
      return rule.categoryId
    }
  }

  // Positive inflows without transfer keywords default to Income
  if (amountMinor > 0) return 'cat-income'

  return null
}

/**
 * Recurring-charge detector from committed outflows.
 * Preserves confirmed/dismissed statuses, flags price changes and possibly-cancelled charges,
 * and marks newly detected recurring merchants as 'pending'.
 */
export function detectSubscriptionsFromTransactions(
  transactions: Transaction[],
  existing: Subscription[],
): Subscription[] {
  const existingByService = new Map(
    existing.map((s) => [s.service.toLowerCase(), s]),
  )

  // Latest overall transaction date in the database (reference "today" for overdue checks)
  const latestOverallDate = transactions
    .map((t) => t.date)
    .filter(Boolean)
    .sort()
    .pop()
  const refMs = latestOverallDate ? Date.parse(latestOverallDate) : Date.now()

  const byMerchant = new Map<string, Transaction[]>()
  for (const tx of transactions) {
    if (tx.amountMinor >= 0) continue
    if (tx.categoryId === 'cat-transfers' || tx.categoryId === 'cat-cash') continue
    const key = tx.merchant.toLowerCase()
    const list = byMerchant.get(key) ?? []
    list.push(tx)
    byMerchant.set(key, list)
  }

  const nextList: Subscription[] = [...existing]

  for (const [key, txs] of byMerchant.entries()) {
    const prev = existingByService.get(key)
    if (prev?.status === 'dismissed') continue
    if (txs.length < 2) continue

    const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date))
    const intervals: number[] = []
    for (let i = 1; i < sorted.length; i++) {
      const prevMs = Date.parse(sorted[i - 1].date)
      const currMs = Date.parse(sorted[i].date)
      if (Number.isNaN(prevMs) || Number.isNaN(currMs)) continue
      const days = Math.round((currMs - prevMs) / 86_400_000)
      if (days > 0) intervals.push(days)
    }
    if (intervals.length === 0) continue

    const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length
    const latestAmt = Math.abs(sorted[sorted.length - 1].amountMinor)
    const prevAmt = Math.abs(sorted[sorted.length - 2].amountMinor)

    // Allow up to 25% price variance to still catch price changes on recurring bills
    const maxAllowedDiff = Math.max(300, Math.round(latestAmt * 0.25))
    const isConsistentAmount = sorted.every(
      (t) => Math.abs(Math.abs(t.amountMinor) - latestAmt) <= maxAllowedDiff,
    )
    if (!isConsistentAmount) continue

    let cadenceLabel: string | null = null
    let perYearMultiplier = 12
    let stepDays = 30
    if (avgInterval >= 26 && avgInterval <= 34) {
      cadenceLabel = 'Monthly'
      perYearMultiplier = 12
      stepDays = 30
    } else if (avgInterval >= 13 && avgInterval <= 15 && sorted.length >= 3) {
      cadenceLabel = 'Every 2 weeks'
      perYearMultiplier = 26
      stepDays = 14
    } else if (avgInterval >= 6 && avgInterval <= 8 && sorted.length >= 4) {
      cadenceLabel = 'Weekly'
      perYearMultiplier = 52
      stepDays = 7
    }

    if (!cadenceLabel) continue

    const latest = sorted[sorted.length - 1]
    const lastMs = Date.parse(latest.date)
    const nextMs = Number.isNaN(lastMs) ? NaN : lastMs + stepDays * 86_400_000
    const nextDate = Number.isNaN(nextMs)
      ? latest.date
      : new Date(nextMs).toISOString().slice(0, 10)

    const priceChanged = prevAmt > 0 && latestAmt !== prevAmt
    const possiblyCancelled =
      !Number.isNaN(nextMs) && !Number.isNaN(refMs) && refMs - nextMs > 14 * 86_400_000

    const formatCents = (m: number) => `$${(m / 100).toFixed(2)}`
    const note = priceChanged
      ? `Price changed from ${formatCents(prevAmt)} to ${formatCents(latestAmt)}`
      : possiblyCancelled
        ? `Expected around ${nextDate}, not seen since`
        : `${cadenceLabel}, seen ${sorted.length} times.`

    if (prev) {
      prev.lastChargeDate = latest.date
      prev.nextChargeDate = nextDate
      prev.eachTimeMinor = latestAmt
      prev.perYearMinor = latestAmt * perYearMultiplier
      prev.confidenceNote = note
      if (prev.status !== 'pending') {
        prev.status = possiblyCancelled
          ? 'possibly-cancelled'
          : priceChanged
            ? 'price-changed'
            : 'active'
      }
    } else {
      nextList.push({
        id: `sub-${key.replace(/[^a-z0-9]/g, '-')}`,
        service: latest.merchant,
        cadenceLabel,
        lastChargeDate: latest.date,
        nextChargeDate: nextDate,
        eachTimeMinor: latestAmt,
        perYearMinor: latestAmt * perYearMultiplier,
        currency: latest.currency,
        status: 'pending',
        confidenceNote: note,
      })
    }
  }

  return nextList
}
