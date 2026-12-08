import { AlertTriangle } from 'lucide-react'
import { describeError } from '../../lib/errors'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'

export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown
  onRetry?: () => void
}) {
  const { title, detail } = describeError(error)
  return (
    <Card className="flex flex-col items-start gap-2 border-crit bg-crit-wash/40">
      <div className="flex items-center gap-2 text-crit-ink font-semibold text-[13px]">
        <AlertTriangle className="w-4 h-4 flex-none" />
        <span>{title}</span>
      </div>
      <p className="text-ink2 text-[13px] m-0">{detail}</p>
      {onRetry ? (
        <Button size="sm" onClick={onRetry} className="mt-1">
          Try again
        </Button>
      ) : null}
    </Card>
  )
}
