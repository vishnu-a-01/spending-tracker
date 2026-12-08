import { AlertTriangle, Check, Copy, FileText, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import { useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Chip } from '../../components/ui/Chip'
import { useAccounts } from '../../hooks/useSpendlyData'
import { useImportDraftStore } from '../../stores/useImportDraftStore'

type FilterTab = 'all' | 'errors' | 'duplicates' | 'edited'

export function ReviewPage() {
  const { draftId } = useParams()
  const navigate = useNavigate()
  const { data: accounts } = useAccounts()

  const {
    fileName,
    columns,
    columnRoles,
    rows,
    issues,
    undoStack,
    loadDraft,
    toggleRowSelected,
    updateCell,
    setIssues,
    undo,
    clearDraft,
  } = useImportDraftStore()

  const [loadedDraftId, setLoadedDraftId] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [tab, setTab] = useState<FilterTab>('all')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [committing, setCommitting] = useState(false)
  const [committedCount, setCommittedCount] = useState<number | null>(null)

  const headerRight = useMemo(
    () => (
      <div className="flex items-center gap-2">
        {fileName ? (
          <Chip className="hidden sm:inline-flex">
            <FileText className="w-3 h-3" />
            {fileName}
          </Chip>
        ) : null}
        <Chip>Not saved yet</Chip>
      </div>
    ),
    [fileName],
  )
  useShellHeader('Review import', headerRight)

  useEffect(() => {
    if (!draftId) return
    let active = true
    getApi()
      .imports.getDraft(draftId)
      .then((draft) => {
        if (!active) return
        loadDraft(draft)
        setError(null)
        setLoadedDraftId(draftId)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err)
        setLoadedDraftId(draftId)
      })
    return () => {
      active = false
    }
  }, [draftId, loadDraft])

  const effectiveAccountId = selectedAccountId || accounts?.[0]?.id || ''
  const status = !draftId
    ? 'error'
    : loadedDraftId !== draftId
      ? 'loading'
      : error
        ? 'error'
        : 'ready'

  const selectedRows = rows.filter((r) => r.selected)
  const selectedIds = new Set(selectedRows.map((r) => r.rowId))
  const blockingIssues = issues.filter((i) => selectedIds.has(i.rowId))
  const duplicateCount = rows.filter((r) => r.isDuplicate).length
  const editedCount = rows.filter((r) => r.editedColumns.length > 0).length

  const visibleRows = rows.filter((r) => {
    if (tab === 'errors') return issues.some((i) => i.rowId === r.rowId)
    if (tab === 'duplicates') return r.isDuplicate
    if (tab === 'edited') return r.editedColumns.length > 0
    return true
  })

  const handleCellChange = async (rowId: string, colId: string, raw: string) => {
    if (!draftId) return
    updateCell(rowId, colId, raw)
    const nextRows = useImportDraftStore.getState().rows
    const nextIssues = await getApi().imports.validate(draftId, nextRows)
    setIssues(nextIssues)
  }

  const handleDiscard = async () => {
    if (draftId) {
      await getApi().imports.discard(draftId)
    }
    clearDraft()
    bumpDataVersion()
    navigate('/imports')
  }

  const handleCommit = async () => {
    if (!draftId) return
    setCommitting(true)
    try {
      const res = await getApi().imports.commit(draftId, {
        accountId: effectiveAccountId,
        rows,
      })
      bumpDataVersion()
      setCommittedCount(res.importedCount)
    } finally {
      setCommitting(false)
    }
  }

  if (status === 'loading') return <PageSkeleton />
  if (status === 'error') {
    return (
      <ErrorState
        error={error ?? { kind: 'draft-not-found', draftId: draftId ?? '' }}
        onRetry={() => navigate('/imports')}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4 h-full min-h-[480px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Row filter"
          className="inline-flex border border-line-strong rounded-[6px] bg-surface overflow-hidden"
        >
          {(
            [
              ['all', 'All', rows.length],
              ['errors', 'Errors', issues.length],
              ['duplicates', 'Duplicates', duplicateCount],
              ['edited', 'Edited', editedCount],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`px-3 h-[30px] text-[13px] border-0 border-r last:border-r-0 border-line cursor-pointer inline-flex items-center gap-1.5 ${
                tab === key
                  ? 'bg-accent-wash text-accent-ink font-semibold'
                  : 'bg-transparent text-ink2 hover:bg-sunken'
              }`}
            >
              <span>{label}</span>
              <span className="text-[11px] text-muted">{count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button onClick={undo} disabled={undoStack.length === 0}>
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex-1 flex flex-col justify-center">
          <EmptyState
            title="No extracted rows in this draft"
            description="Parsed rows from your statement will appear here once the file import pipeline is connected."
          />
        </div>
      ) : (
        <Card className="p-0 overflow-x-auto flex-1">
          <table className="w-full border-collapse text-left min-w-[740px]">
            <thead>
              <tr className="bg-sunken border-b border-line-strong">
                <th className="w-10 px-3 py-2 text-[12px] text-muted font-medium">
                  Sel
                </th>
                <th className="w-10 px-2 py-2 text-[12px] text-muted font-medium text-right">
                  #
                </th>
                {columns.map((col) => {
                  const role = columnRoles[col.id] ?? col.suggestedRole
                  return (
                    <th key={col.id} className="px-3 py-2.5 align-top">
                      <div className="font-mono text-[12px] font-medium text-ink">
                        {col.header}
                      </div>
                      <span
                        className={`inline-block mt-1 text-[11px] px-1.5 py-0.5 rounded-[4px] ${
                          role === 'ignore'
                            ? 'text-muted border border-dashed border-line-strong'
                            : 'bg-accent-wash text-accent-ink'
                        }`}
                      >
                        {role}
                      </span>
                    </th>
                  )
                })}
                <th className="px-3 py-2 text-[12px] text-muted font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visibleRows.map((row) => {
                const rowIssue = issues.find((i) => i.rowId === row.rowId)
                const isEdited = row.editedColumns.length > 0
                return (
                  <tr
                    key={row.rowId}
                    className={row.isDuplicate ? 'bg-sunken text-muted' : ''}
                  >
                    <td className="px-3 h-[34px]">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={() => toggleRowSelected(row.rowId)}
                        aria-label={`Select row ${row.rowNumber}`}
                      />
                    </td>
                    <td className="px-2 h-[34px] text-right text-[12px] text-muted font-mono">
                      {row.rowNumber}
                    </td>
                    {columns.map((col) => {
                      const role = columnRoles[col.id] ?? col.suggestedRole
                      const cellIssue = issues.find(
                        (i) => i.rowId === row.rowId && i.columnId === col.id,
                      )
                      const raw = row.cells[col.id]?.raw ?? ''
                      return (
                        <td
                          key={col.id}
                          className={`px-2 h-[34px] font-mono text-[12px] border-r border-line last:border-r-0 ${
                            role === 'ignore' ? 'text-muted' : ''
                          } ${
                            cellIssue
                              ? 'bg-crit-wash text-crit-ink shadow-[inset_0_0_0_1.5px_var(--crit)]'
                              : ''
                          }`}
                        >
                          <input
                            value={raw}
                            onChange={(e) =>
                              void handleCellChange(row.rowId, col.id, e.target.value)
                            }
                            aria-label={`Row ${row.rowNumber} ${col.header}`}
                            className="w-full bg-transparent border-0 outline-none font-mono text-[12px] text-inherit"
                          />
                        </td>
                      )
                    })}
                    <td className="px-3 h-[34px]">
                      {rowIssue ? (
                        <Chip tone="crit">
                          <AlertTriangle className="w-3 h-3" />
                          {rowIssue.code}
                        </Chip>
                      ) : row.isDuplicate ? (
                        <Chip>
                          <Copy className="w-3 h-3" />
                          Duplicate
                        </Chip>
                      ) : isEdited ? (
                        <Chip tone="info">Edited</Chip>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
        <div className="flex flex-wrap items-center gap-3">
          <b className="text-ink">
            {selectedRows.length} of {rows.length} rows selected
          </b>
          {blockingIssues.length > 0 ? (
            <Chip tone="crit">
              <AlertTriangle className="w-3 h-3" />
              Fix {blockingIssues.length} error{blockingIssues.length === 1 ? '' : 's'} to continue
            </Chip>
          ) : (
            <Chip tone="good">
              <Check className="w-3 h-3" />
              No errors
            </Chip>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="danger" onClick={handleDiscard}>
            Discard import
          </Button>
          <Button
            variant="primary"
            disabled={blockingIssues.length > 0 || selectedRows.length === 0}
            onClick={() => setConfirmOpen(true)}
          >
            Approve and import {selectedRows.length} rows
          </Button>
        </div>
      </div>

      {confirmOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-dialog-title"
          className="fixed inset-0 z-50 grid place-items-end md:place-items-center p-0 md:p-4"
          style={{ backgroundColor: 'var(--scrim)' }}
        >
          <div
            className="w-full md:max-w-[460px] bg-surface border border-line rounded-t-[16px] md:rounded-[12px] p-5"
            style={{ boxShadow: 'var(--shadow)' }}
          >
            {committedCount !== null ? (
              <div className="flex flex-col gap-3">
                <Chip tone="good" className="self-start">
                  <Check className="w-3 h-3" />
                  Saved locally
                </Chip>
                <h2
                  id="approve-dialog-title"
                  className="font-display text-[18px] font-semibold text-ink m-0"
                >
                  {committedCount} transactions imported
                </h2>
                <p className="text-ink2 m-0">
                  Saved to this browser. You can undo this import later from Imports.
                </p>
                <div className="flex justify-end gap-2 mt-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      clearDraft()
                      navigate('/dashboard')
                    }}
                  >
                    Go to Dashboard
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <h2
                  id="approve-dialog-title"
                  className="font-display text-[18px] font-semibold text-ink m-0"
                >
                  Import {selectedRows.length} transactions?
                </h2>
                <p className="text-[13px] text-muted mt-1 mb-0">
                  From {fileName}
                </p>

                <dl className="grid grid-cols-[120px_1fr] border-t border-line my-3.5 text-[13px]">
                  <dt className="py-2 border-b border-line text-muted flex items-center">
                    Account
                  </dt>
                  <dd className="py-2 border-b border-line m-0 flex justify-end">
                    <select
                      value={effectiveAccountId}
                      onChange={(e) => setSelectedAccountId(e.target.value)}
                      className="h-8 px-2 rounded-[6px] border border-line-strong bg-surface text-ink text-[13px]"
                    >
                      {(accounts ?? []).length === 0 ? (
                        <option value="">No accounts yet</option>
                      ) : (
                        (accounts ?? []).map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                            {acc.mask ? ` ••${acc.mask}` : ''}
                          </option>
                        ))
                      )}
                    </select>
                  </dd>
                  <dt className="py-2 border-b border-line text-muted">Left out</dt>
                  <dd className="py-2 border-b border-line m-0 text-right">
                    {rows.length - selectedRows.length} rows
                  </dd>
                </dl>

                <p className="text-[12px] text-muted mb-4 mt-0">
                  Saved to this browser. You can undo this import later from Imports.
                </p>

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                  <Button
                    disabled={committing}
                    onClick={() => setConfirmOpen(false)}
                  >
                    Back to review
                  </Button>
                  <Button
                    variant="primary"
                    disabled={committing}
                    onClick={() => void handleCommit()}
                  >
                    {committing
                      ? 'Importing...'
                      : `Import ${selectedRows.length} transactions`}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
