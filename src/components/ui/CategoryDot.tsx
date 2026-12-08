import type { SeriesColorToken } from '../../api/types'

export function CategoryDot({ token }: { token?: SeriesColorToken }) {
  const color = token ? `var(--${token})` : 'var(--line-strong)'
  return (
    <span
      aria-hidden="true"
      className="inline-block w-2 h-2 rounded-full flex-none"
      style={{ backgroundColor: color }}
    />
  )
}
