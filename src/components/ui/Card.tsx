import type { HTMLAttributes } from 'react'

export function Card({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={[
        'bg-surface border border-line rounded-[10px] p-4 min-w-0',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  )
}
