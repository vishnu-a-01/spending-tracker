import type { HTMLAttributes } from 'react'

export type ChipTone = 'neutral' | 'info' | 'good' | 'warn' | 'crit'

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: ChipTone
}

const toneClasses: Record<ChipTone, string> = {
  neutral: 'bg-surface border border-line text-ink2',
  info: 'bg-accent-wash border border-transparent text-accent-ink',
  good: 'bg-good-wash border border-transparent text-good-ink',
  warn: 'bg-warn-wash border border-transparent text-warn-ink',
  crit: 'bg-crit-wash border border-transparent text-crit-ink',
}

export function Chip({ tone = 'neutral', className = '', ...props }: ChipProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[12px] whitespace-nowrap',
        toneClasses[tone],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  )
}
