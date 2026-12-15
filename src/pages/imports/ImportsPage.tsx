import {
  AlertTriangle,
  Download,
  EyeOff,
  FileText,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import type { ImportSummary } from '../../api/types'
import { useShellActions, useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Chip } from '../../components/ui/Chip'
import {
  useIgnoredAccounts,
  useImports,
  useStorageUsage,
} from '../../hooks/useSpendlyData'
import { formatBytes, formatLongDate, formatShortDate } from '../../lib/format'
import { useUiStore } from '../../stores/useUiStore'

export function ImportsPage() {
  const { triggerFilePicker } = useShellActions()
  const navigate = useNavigate()
  const restoreInputRef = useRef<HTMLInputElement>(null)
  const showToast = useUiStore((s) => s.showToast)

  const [undoTarget, setUndoTarget] = useState<ImportSummary | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [actionError, setActionError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const headerRight = useMemo(
    () => (
      <Button
        variant="primary"
        onClick={triggerFilePicker}
        className="hidden md:inline-flex"
      >
        <Upload className="w-3.5 h-3.5" />
        Import file
      </Button>
    ),
    [triggerFilePicker],
  )
  useShellHeader('Imports', headerRight)

  const importsQ = useImports()
  const usageQ = useStorageUsage()
  const ignoredAccountsQ = useIgnoredAccounts()

  const confirmUndo = async () => {
    if (!undoTarget) return
    setBusy(true)
    setActionError(null)
    try {
      await getApi().imports.undo(undoTarget.id)
      bumpDataVersion()
      showToast(`Removed ${undoTarget.rowsKept} rows from ${undoTarget.fileName}`)
      setUndoTarget(null)
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  const handleDiscardDraft = async (draftId: string) => {
    await getApi().imports.discard(draftId)
    bumpDataVersion()
    showToast('Draft discarded')
  }

  const handleExport = async () => {
    setActionError(null)
    try {
      const blob = await getApi().data.export()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `spendly-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      showToast('Backup downloaded')
    } catch (err) {
      setActionError(err)
    }
  }

  const handleRestoreFile = async (file: File) => {
    setBusy(true)
    setActionError(null)
    try {
      await getApi().data.restore(file)
      bumpDataVersion()
      showToast('Backup restored')
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  const handleRemoveIgnoredAccount = async (accountRef: string) => {
    await getApi().ignoredAccounts.remove(accountRef)
    bumpDataVersion()
    showToast(`Re-enabled transfers with ${accountRef}`)
  }

  const confirmDeleteAll = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return
    setBusy(true)
    setActionError(null)
    try {
      await getApi().data.clear()
      bumpDataVersion()
      setDeleteDialogOpen(false)
      setDeleteConfirmText('')
      showToast('All local data cleared')
      navigate('/welcome')
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  if (importsQ.status === 'loading') return <PageSkeleton />
  if (importsQ.status === 'error') {
    return <ErrorState error={importsQ.error} onRetry={importsQ.refetch} />
  }

  const items = importsQ.data ?? []
  const ignoredAccounts = ignoredAccountsQ.data ?? []
  const usage = usageQ.data
  const storageNearlyFull =
    Boolean(usage && usage.quotaBytes > 0 && usage.usedBytes / usage.quotaBytes >= 0.8)

  return (
    <div className="flex flex-col gap-4 h-full">
      {actionError ? <ErrorState error={actionError} /> : null}

      {storageNearlyFull && usage ? (
        <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-[10px] bg-warn-wash text-warn-ink">
          <AlertTriangle className="w-4 h-4 flex-none" />
          <span className="flex-1 text-[13px]">
            <b>Browser storage is nearly full</b> ({formatBytes(usage.usedBytes)}{' '}
            of {formatBytes(usage.quotaBytes)}). Export a backup to keep a safe
            copy.
          </span>
          <Button size="sm" onClick={() => void handleExport()}>
            <Download className="w-3.5 h-3.5" />
            Export backup
          </Button>
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          title="No files imported yet"
          description="Drop a PDF, Excel or CSV bank statement to get started."
          action={
            <Button variant="primary" onClick={triggerFilePicker}>
              <Upload className="w-3.5 h-3.5" />
              Import file
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile card list */}
          <div className="md:hidden flex flex-col gap-2.5">
            {items.map((item) => (
              <Card key={item.id} className="p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-muted flex-none" />
                  <b className="flex-1 min-w-0 truncate">{item.fileName}</b>
                  {item.status === 'draft' ? (
                    <Chip tone="warn">Draft</Chip>
                  ) : null}
                </div>
                <div className="text-[12px] text-muted">
                  {formatLongDate(item.importedAt)} ·{' '}
                  {item.status === 'draft'
                    ? `${item.rowsTotal} to review`
                    : `${item.rowsKept} of ${item.rowsTotal} rows`}
                  {item.periodStart && item.periodEnd
                    ? ` · ${formatShortDate(item.periodStart)} to ${formatShortDate(item.periodEnd)}`
                    : ''}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[12px] text-muted">
                    {item.accountName ?? 'Account not chosen'}
                  </span>
                  {item.status === 'draft' ? (
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        to={`/import/${item.id}/review`}
                        className="inline-flex items-center justify-center h-[26px] px-2.5 text-[12px] font-medium rounded-[6px] bg-accent text-on-accent no-underline"
                      >
                        Resume review
                      </Link>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleDiscardDraft(item.id)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                  ) : (
                    <Button size="sm" onClick={() => setUndoTarget(item)}>
                      <Undo2 className="w-3 h-3" />
                      Undo
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>

          {/* Tablet / desktop table */}
          <Card className="hidden md:block p-0 overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[680px]">
              <thead>
                <tr className="border-b border-line text-[12px] text-muted">
                  <th className="px-3 h-8 font-medium">File</th>
                  <th className="px-3 h-8 font-medium hidden lg:table-cell">
                    Type
                  </th>
                  <th className="px-3 h-8 font-medium">Imported</th>
                  <th className="px-3 h-8 font-medium">Rows kept</th>
                  <th className="px-3 h-8 font-medium hidden lg:table-cell">
                    Covers
                  </th>
                  <th className="px-3 h-8 font-medium hidden lg:table-cell">
                    Account
                  </th>
                  <th className="px-3 h-8 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 h-11 font-medium">
                      <span className="inline-flex items-center gap-2">
                        <FileText className="w-4 h-4 text-muted flex-none" />
                        <span>{item.fileName}</span>
                        {item.status === 'draft' ? (
                          <Chip tone="warn">Draft</Chip>
                        ) : null}
                      </span>
                    </td>
                    <td className="px-3 h-11 text-muted hidden lg:table-cell">
                      {item.fileType}
                    </td>
                    <td className="px-3 h-11 text-muted">
                      {formatLongDate(item.importedAt)}
                    </td>
                    <td className="px-3 h-11">
                      {item.status === 'draft'
                        ? `${item.rowsTotal} to review`
                        : `${item.rowsKept} of ${item.rowsTotal}`}
                    </td>
                    <td className="px-3 h-11 text-muted hidden lg:table-cell">
                      {item.periodStart && item.periodEnd
                        ? `${formatShortDate(item.periodStart)} to ${formatShortDate(item.periodEnd)}`
                        : '—'}
                    </td>
                    <td className="px-3 h-11 text-muted hidden lg:table-cell">
                      {item.accountName ?? 'Not chosen'}
                    </td>
                    <td className="px-3 h-11 text-right">
                      {item.status === 'draft' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/import/${item.id}/review`}
                            className="inline-flex items-center justify-center h-[26px] px-2.5 text-[12px] font-medium rounded-[6px] bg-accent text-on-accent no-underline hover:opacity-90"
                          >
                            Resume review
                          </Link>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleDiscardDraft(item.id)}
                            title="Discard draft"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      ) : (
                        <Button size="sm" onClick={() => setUndoTarget(item)}>
                          <Undo2 className="w-3 h-3" />
                          Undo import
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <Card className="mt-auto flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold m-0">Your data</h2>
            <p className="text-[13px] text-muted mt-0.5 mb-0">
              {usage
                ? `${usage.transactionCount} transactions in ${usage.accountCount} account${usage.accountCount === 1 ? '' : 's'}, stored locally in IndexedDB.${usage.usedBytes > 0 ? ` Using ${formatBytes(usage.usedBytes)}.` : ''}`
                : 'Stored only in this browser.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void handleExport()} disabled={busy}>
              <Download className="w-3.5 h-3.5" />
              Export backup
            </Button>
            <Button
              onClick={() => restoreInputRef.current?.click()}
              disabled={busy}
            >
              <Upload className="w-3.5 h-3.5" />
              Restore backup
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => setDeleteDialogOpen(true)}
            >
              Delete everything
            </Button>
          </div>
        </div>

        {ignoredAccounts.length > 0 ? (
          <div className="border-t border-line pt-3 flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-muted inline-flex items-center gap-1.5 mr-1">
              <EyeOff className="w-3.5 h-3.5" />
              Ignored transfer accounts:
            </span>
            {ignoredAccounts.map((acc) => (
              <Chip key={acc.id}>
                <span className="font-mono">{acc.label}</span>
                <button
                  type="button"
                  aria-label={`Stop ignoring ${acc.label}`}
                  onClick={() => void handleRemoveIgnoredAccount(acc.accountRef)}
                  className="bg-transparent border-0 p-0 text-muted hover:text-ink cursor-pointer inline-flex"
                >
                  <X className="w-3 h-3" />
                </button>
              </Chip>
            ))}
          </div>
        ) : null}
      </Card>

      <input
        ref={restoreInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void handleRestoreFile(file)
        }}
      />

      {undoTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="undo-dialog-title"
          className="fixed inset-0 z-50 grid place-items-center p-4"
          style={{ backgroundColor: 'var(--scrim)' }}
        >
          <div
            className="w-full max-w-[420px] bg-surface border border-line rounded-[12px] p-5"
            style={{ boxShadow: 'var(--shadow)' }}
          >
            <h2
              id="undo-dialog-title"
              className="font-display text-[18px] font-semibold m-0"
            >
              Undo import of {undoTarget.fileName}?
            </h2>
            <p className="text-ink2 mt-2 mb-4">
              This will permanently remove {undoTarget.rowsKept} imported
              transaction{undoTarget.rowsKept === 1 ? '' : 's'} from local
              storage.
            </p>
            <div className="flex justify-end gap-2">
              <Button disabled={busy} onClick={() => setUndoTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void confirmUndo()}
              >
                {busy ? 'Removing...' : `Remove ${undoTarget.rowsKept} rows`}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {deleteDialogOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-all-title"
          className="fixed inset-0 z-50 grid place-items-center p-4"
          style={{ backgroundColor: 'var(--scrim)' }}
        >
          <div
            className="w-full max-w-[440px] bg-surface border border-line rounded-[12px] p-5"
            style={{ boxShadow: 'var(--shadow)' }}
          >
            <h2
              id="delete-all-title"
              className="font-display text-[18px] font-semibold text-crit-ink m-0"
            >
              Delete all local data?
            </h2>
            <p className="text-ink2 mt-2 mb-3">
              This clears all transactions, accounts, drafts, rules, ignored
              accounts, budgets, subscriptions, and imports from IndexedDB. Type{' '}
              <b>DELETE</b> below to confirm.
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE"
              className="w-full h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px] mb-4"
            />
            <div className="flex justify-end gap-2">
              <Button
                disabled={busy}
                onClick={() => {
                  setDeleteDialogOpen(false)
                  setDeleteConfirmText('')
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={busy || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                onClick={() => void confirmDeleteAll()}
              >
                {busy ? 'Deleting...' : 'Delete everything'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
