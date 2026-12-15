import { Check, FileText, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import type { ImportProgress, ImportStage } from '../../api/types'
import { useShellHeader } from '../../app/shellContext'
import { ErrorState } from '../../components/feedback/ErrorState'
import { Skeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'

const STAGES: { id: ImportStage; label: string }[] = [
  { id: 'read', label: 'Read the file' },
  { id: 'detect', label: 'Detect the format' },
  { id: 'parse', label: 'Extract rows' },
  { id: 'validate', label: 'Validate dates and amounts' },
  { id: 'duplicates', label: 'Check for duplicates' },
]

export function ParsingPage() {
  const { draftId } = useParams()
  const navigate = useNavigate()
  useShellHeader('Importing')

  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [password, setPassword] = useState('')
  const [unlocking, setUnlocking] = useState(false)

  useEffect(() => {
    if (!draftId) return
    let active = true
    let navTimer: ReturnType<typeof setTimeout> | undefined

    const unsub = getApi().imports.onProgress(draftId, (next) => {
      if (!active) return
      setProgress(next)
      if (!next.error && next.percent >= 100) {
        navTimer = setTimeout(() => {
          navigate(`/import/${draftId}/review`, { replace: true })
        }, 200)
      }
    })

    return () => {
      active = false
      if (navTimer) clearTimeout(navTimer)
      unsub()
    }
  }, [draftId, navigate])

  const handleCancel = async () => {
    if (draftId) {
      await getApi().imports.discard(draftId)
      bumpDataVersion()
    }
    navigate('/imports')
  }

  if (!draftId) {
    return (
      <ErrorState
        error={{ kind: 'draft-not-found', draftId: '' }}
        onRetry={() => navigate('/welcome')}
      />
    )
  }

  const handleUnlock = async () => {
    if (!draftId || !password) return
    setUnlocking(true)
    try {
      await getApi().imports.retryWithPassword(draftId, password)
      setPassword('')
    } finally {
      setUnlocking(false)
    }
  }

  if (progress?.error?.kind === 'pdf-password-required') {
    return (
      <div className="max-w-[480px] mx-auto pt-4">
        <Card className="p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-[10px] bg-warn-wash text-warn-ink grid place-items-center flex-none">
              <Lock className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-[17px] font-semibold m-0">
                Password-protected PDF
              </h2>
              <p className="text-[12px] text-muted m-0">
                Enter the document password to read its rows. Nothing leaves your
                browser.
              </p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void handleUnlock()
            }}
            className="flex items-center gap-2"
          >
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="PDF password"
              className="flex-1 h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={!password || unlocking}
            >
              {unlocking ? 'Unlocking...' : 'Unlock'}
            </Button>
            <Button variant="ghost" onClick={handleCancel}>
              Cancel
            </Button>
          </form>
        </Card>
      </div>
    )
  }

  if (progress?.error) {
    return (
      <div className="max-w-[620px] mx-auto pt-2">
        <ErrorState error={progress.error} onRetry={() => navigate('/welcome')} />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 max-w-[620px] mx-auto pt-2">
      <Card className="p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-[10px] bg-accent-wash text-accent-ink grid place-items-center flex-none">
              <FileText className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="font-semibold text-ink truncate">
                Reading statement
              </div>
              <div className="text-[12px] text-muted">
                {[
                  progress?.fileType ?? null,
                  progress?.pageCount ? `${progress.pageCount} pages` : null,
                  progress?.rowCount !== undefined ? `${progress.rowCount} rows found` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Preparing file'}
              </div>
            </div>
          </div>
          <Button variant="ghost" onClick={handleCancel}>
            Cancel
          </Button>
        </div>

        <div className="mt-4 border-t border-line divide-y divide-line">
          {STAGES.map((stage) => {
            const done =
              progress?.completedStages.includes(stage.id) ||
              (progress?.percent ?? 0) >= 100
            const active = !done && progress?.stage === stage.id
            const detail = done
              ? stage.id === 'parse' && progress?.rowCount !== undefined
                ? `${progress.rowCount} rows`
                : stage.id === 'read' && progress?.pageCount
                  ? `${progress.pageCount} pages`
                  : 'Done'
              : active
                ? stage.id === 'parse' && progress?.rowCount !== undefined
                  ? `${progress.rowCount} rows...`
                  : 'Running...'
                : 'Waiting'

            return (
              <div
                key={stage.id}
                className="grid grid-cols-[22px_1fr_auto] items-center gap-2.5 h-[38px]"
              >
                <span
                  className={
                    done
                      ? 'w-[18px] h-[18px] rounded-full bg-good-wash text-good-ink grid place-items-center'
                      : active
                        ? 'w-[18px] h-[18px] rounded-full border-2 border-accent-wash border-t-accent animate-spin'
                        : 'w-[18px] h-[18px] rounded-full border-[1.5px] border-line-strong'
                  }
                >
                  {done ? <Check className="w-3 h-3" /> : null}
                </span>
                <span className={done || active ? 'text-ink' : 'text-muted'}>
                  {stage.label}
                </span>
                <span className="text-[12px] text-muted">{detail}</span>
              </div>
            )
          })}
        </div>

        <div className="h-1 rounded-full bg-accent-wash overflow-hidden mt-4">
          <div
            className="h-full bg-accent transition-all duration-200"
            style={{ width: `${progress?.percent ?? 5}%` }}
          />
        </div>
      </Card>

      <Card className="p-2">
        <div className="divide-y divide-line">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="grid grid-cols-4 gap-4 py-2.5 px-2">
              <Skeleton className="h-2.5 w-16" />
              <Skeleton className="h-2.5 w-36" />
              <Skeleton className="h-2.5 w-14" />
              <Skeleton className="h-2.5 w-20" />
            </div>
          ))}
        </div>
      </Card>

      <p className="text-[12px] text-muted text-center m-0">
        The review table opens as soon as checks finish.
      </p>
    </div>
  )
}
