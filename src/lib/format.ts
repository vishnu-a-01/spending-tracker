import type { CurrencyCode } from '../api/types'

/**
 * Format integer minor units (e.g. 341260 -> "$3,412.60").
 * Signed mode prepends explicit "−" (Unicode minus) or "+".
 */
export function formatMoney(
  minor: number,
  currency: CurrencyCode = 'USD',
  opts: { signed?: boolean; locale?: string } = {},
): string {
  const major = Math.abs(minor) / 100
  const formatted = new Intl.NumberFormat(opts.locale ?? 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major)

  if (opts.signed) {
    if (minor < 0) return `−${formatted}`
    if (minor > 0) return `+${formatted}`
    return formatted
  }
  return minor < 0 ? `−${formatted}` : formatted
}

export function formatShortDate(iso: string, locale = 'en-US'): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date)
}

export function formatLongDate(iso: string, locale = 'en-US'): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

export function parseMoneyMinor(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,\s]/g, '')
  if (!cleaned) return null
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  return Math.round(num * 100)
}
