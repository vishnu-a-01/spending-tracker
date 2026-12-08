import type { ReactNode } from 'react'
import { Card } from '../ui/Card'

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <Card className="flex flex-col items-center justify-center text-center py-10 px-6 gap-2">
      <h3 className="font-display text-[16px] font-semibold text-ink m-0">{title}</h3>
      <p className="text-ink2 text-[13px] max-w-sm m-0">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </Card>
  )
}
