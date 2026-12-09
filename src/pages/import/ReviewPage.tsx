import { AlertTriangle, Check, Copy, FileText, Search, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import type { ColumnRole } from '../../api/types'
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

const PAGE_SIZE = 100

const ROLE_OPTIONS: { value: ColumnRole; label: string }[] = [
  { value: 'date', label: 'Date' },
  { value: 'description', label: 'Description' },
  { value: 'amount', label: 'Amount' },
  { value: 'amount_out', label: 'Amount out' },
  { value: 'amount_in', label: 'Amount in' },
  { value: 'reference', label: 'Reference' },
  { value: 'ignore', label: 'Ignore' },
]

export function ReviewPage() {
  const { draftId } = useParams()
  const navigate = useNavigate()
  const { data: accounts } = useAccounts()

  const {
    fileName,
    metadata,
    columns,
    columnRoles,
    rows,
    issues,
    undoStack,
    loadDraft,
    setColumnRole,
    toggleRowSelected,
    toggleAllSelected,
    updateCell,
    setIssues,
    undo,
    clearDraft,
  } = useImportDraftStore()

  const [loadedDraftId, setLoadedDraftId] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [tab, setTab] = useState<FilterTab>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [editingCell, setEditingCell] = useState<{
    rowId: string
    colId: string
    draftValue: string
  } | null>(null)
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

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows])
  const selectedIds = useMemo(
    () => new Set(selectedRows.map((r) => r.rowId)),
    [selectedRows],
  )
  const blockingIssues = useMemo(
    () => issues.filter((i) => selectedIds.has(i.rowId)),
    [issues, selectedIds],
  )
  const duplicateCount = useMemo(
    () => rows.filter((r) => r.isDuplicate).length,
    [rows],
  )
  const editedCount = useMemo(
    () => rows.filter((r) => r.editedColumns.length > 0).length,
    [rows],
  )

  const issueByRow = useMemo(() => {
    const map = new Map<string, typeof issues>()
    for (const issue of issues) {
      const list = map.get(issue.rowId) ?? []
      list.push(issue)
      map.set(issue.rowId, list)
    }
    return map
  }, [issues])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (tab === 'errors' && !issueByRow.has(r.rowId)) return false
      if (tab === 'duplicates' && !r.isDuplicate) return false
      if (tab === 'edited' && r.editedColumns.length === 0) return false
      if (q) {
        if (r.rowId.toLowerCase().includes(q)) return true
        return columns.some((col) =>
          (r.cells[col.id]?.raw ?? '').toLowerCase().includes(q),
        )
      }
      return true
    })
  }, [rows, tab, search, columns, issueByRow])

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE
    return filteredRows.slice(start, start + PAGE_SIZE)
  }, [filteredRows, safePage])

  const allSelected = rows.length > 0 && selectedRows.length === rows.length

  const commitCellEdit = async (rowId: string, colId: string, raw: string) => {
    setEditingCell(null)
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
    <div className="flex flex-col gap-3.5 h-full min-h-[480px]">
      {/* Statement metadata strip */}
      {metadata ? (
        <Card className="py-2.5 px-3.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12px]">
          {metadata.bankName ? (
            <span>
              <span className="text-muted">Bank: </span>
              <b className="text-ink">{metadata.bankName}</b>
            </span>
          ) : null}
          {metadata.name ? (
            <span>
              <span className="text-muted">Holder: </span>
              <span className="text-ink">{metadata.name}</span>
            </span>
          ) : null}
          {metadata.accountNumber ? (
            <span>
              <span className="text-muted">Account: </span>
              <span className="font-mono text-ink">{metadata.accountNumber}</span>
            </span>
          ) : null}
          {metadata.summaryDateRange ? (
            <span>
              <span className="text-muted">Period: </span>
              <span className="text-ink">
                {metadata.summaryDateRange.from} – {metadata.summaryDateRange.to}
              </span>
            </span>
          ) : null}
          {metadata.dateSummaryPrinted ? (
            <span>
              <span className="text-muted">Printed: </span>
              <span className="text-ink">{metadata.dateSummaryPrinted}</span>
            </span>
          ) : null}
          <span title={`SHA-256: ${metadata.documentHash}`}>
            <span className="text-muted">Hash: </span>
            <span className="font-mono text-ink2">
              {metadata.documentHash.slice(0, 12)}
            </span>
          </span>
        </Card>
      ) : null}

      {/* Filter tabs + search + undo */}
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
              onClick={() => {
                setTab(key)
                setPage(1)
              }}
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

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 h-8 px-2.5 rounded-[6px] border border-line-strong bg-surface text-muted">
            <Search className="w-3.5 h-3.5 flex-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Find in rows"
              className="bg-transparent border-0 outline-none text-ink text-[13px] w-40"
            />
          </label>
          <Button onClick={undo} disabled={undoStack.length === 0}>
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </Button>
        </div>
      </div>

      {/* As-is review table */}
      {rows.length === 0 ? (
        <div className="flex-1 flex flex-col justify-center">
          <EmptyState
            title="No extracted rows in this draft"
            description="No transaction rows were found in this file."
          />
        </div>
      ) : (
        <Card className="p-0 overflow-hidden flex-1 flex flex-col min-h-0">
          <div className="overflow-auto flex-1">
            <table className="w-full border-collapse text-left min-w-[820px]">
              <thead className="sticky top-0 z-10">
                <tr className="bg-sunken border-b border-line-strong">
                  <th className="w-10 px-3 py-2 text-[12px] text-muted font-medium">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) => toggleAllSelected(e.target.checked)}
                      aria-label="Select all rows"
                    />
                  </th>
                  <th className="w-11 px-2 py-2 text-[12px] text-muted font-medium text-right">
                    #
                  </th>
                  <th className="w-[116px] px-2.5 py-2 text-[12px] text-muted font-medium">
                    ID
                  </th>
                  {columns.map((col) => {
                    const role = columnRoles[col.id] ?? col.suggestedRole
                    return (
                      <th key={col.id} className="px-3 py-2 align-top">
                        <div className="font-mono text-[12px] font-medium text-ink">
                          {col.header}
                        </div>
                        <select
                          aria-label={`Map ${col.header}`}
                          value={role}
                          onChange={(e) =>
                            setColumnRole(col.id, e.target.value as ColumnRole)
                          }
                          className={`mt-1 text-[11px] px-1.5 py-0.5 rounded-[4px] border cursor-pointer ${
                            role === 'ignore'
                              ? 'bg-transparent text-muted border-dashed border-line-strong'
                              : 'bg-accent-wash text-accent-ink border-transparent'
                          }`}
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </th>
                    )
                  })}
                  <th className="px-3 py-2 text-[12px] text-muted font-medium w-[124px]">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {pagedRows.map((row) => {
                  const rowIssues = issueByRow.get(row.rowId) ?? []
                  const firstIssue = rowIssues[0]
                  const isEdited = row.editedColumns.length > 0
                  return (
                    <tr
                      key={row.rowId}
                      className={row.isDuplicate ? 'bg-sunken text-muted' : ''}
                    >
                      <td className="px-3 py-1.5 align-top">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={() => toggleRowSelected(row.rowId)}
                          aria-label={`Select row ${row.rowNumber}`}
                        />
                      </td>
                      <td className="px-2 py-1.5 align-top text-right text-[12px] text-muted font-mono">
                        {row.rowNumber}
                      </td>
                      <td
                        className="px-2.5 py-1.5 align-top text-[11px] text-muted font-mono select-all"
                        title={row.rowId}
                      >
                        {row.rowId}
                      </td>
                      {columns.map((col) => {
                        const role = columnRoles[col.id] ?? col.suggestedRole
                        const cellIssue = rowIssues.find((i) => i.columnId === col.id)
                        const isCellEdited = row.editedColumns.includes(col.id)
                        const raw = row.cells[col.id]?.raw ?? ''
                        const isEditing =
                          editingCell?.rowId === row.rowId &&
                          editingCell.colId === col.id
                        const isNumeric =
                          role === 'amount' ||
                          role === 'amount_out' ||
                          role === 'amount_in' ||
                          col.header.toLowerCase().includes('balance')

                        return (
                          <td
                            key={col.id}
                            onClick={() => {
                              if (!isEditing) {
                                setEditingCell({
                                  rowId: row.rowId,
                                  colId: col.id,
                                  draftValue: raw,
                                })
                              }
                            }}
                            className={`relative px-2.5 py-1.5 align-top font-mono text-[12px] border-r border-line last:border-r-0 cursor-text ${
                              isNumeric ? 'text-right whitespace-nowrap' : ''
                            } ${role === 'ignore' ? 'text-muted' : ''} ${
                              cellIssue
                                ? 'bg-crit-wash text-crit-ink shadow-[inset_0_0_0_1.5px_var(--crit)]'
                                : isEditing
                                  ? 'bg-raised shadow-[inset_0_0_0_2px_var(--accent)]'
                                  : ''
                            }`}
                          >
                            {isCellEdited && !isEditing ? (
                              <span
                                aria-hidden="true"
                                className="absolute top-0 right-0 w-0 h-0 border-4 border-transparent border-t-accent border-r-accent"
                              />
                            ) : null}
                            {isEditing ? (
                              <input
                                autoFocus
                                value={editingCell.draftValue}
                                onChange={(e) =>
                                  setEditingCell({
                                    rowId: row.rowId,
                                    colId: col.id,
                                    draftValue: e.target.value,
                                  })
                                }
                                onBlur={() =>
                                  void commitCellEdit(
                                    row.rowId,
                                    col.id,
                                    editingCell.draftValue,
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    void commitCellEdit(
                                      row.rowId,
                                      col.id,
                                      editingCell.draftValue,
                                    )
                                  } else if (e.key === 'Escape') {
                                    setEditingCell(null)
                                  }
                                }}
                                aria-label={`Row ${row.rowNumber} ${col.header}`}
                                className={`w-full bg-transparent border-0 outline-none font-mono text-[12px] text-ink ${
                                  isNumeric ? 'text-right' : ''
                                }`}
                              />
                            ) : (
                              <span className="whitespace-pre-line break-words">
                                {raw}
                              </span>
                            )}
                          </td>
                        )
                      })}
                      <td className="px-3 py-1.5 align-top">
                        {firstIssue ? (
                          <Chip tone="crit">
                            <AlertTriangle className="w-3 h-3" />
                            {firstIssue.code}
                          </Chip>
                        ) : row.isDuplicate ? (
                          <Chip title={row.duplicateSource}>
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
          </div>

          {filteredRows.length > PAGE_SIZE ? (
            <div className="px-3.5 py-2 border-t border-line bg-surface flex items-center justify-between text-[12px] text-muted">
              <span>
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredRows.length)} of{' '}
                {filteredRows.length} rows
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span>
                  Page {safePage} of {totalPages}
                </span>
                <Button
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      )}

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
        <div className="flex flex-wrap items-center gap-3">
          <b className="text-ink">
            {selectedRows.length} of {rows.length} rows selected
          </b>
          {duplicateCount > 0 ? (
            <span className="text-[12px] text-muted">
              {duplicateCount} duplicate{duplicateCount === 1 ? '' : 's'}
            </span>
          ) : null}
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

      {/* Approve confirmation dialog */}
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
                        <option value="">
                          {metadata?.bankName
                            ? `${metadata.bankName}${metadata.accountNumber ? ` (${metadata.accountNumber})` : ''}`
                            : 'Create account automatically'}
                        </option>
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
                  {metadata?.summaryDateRange ? (
                    <>
                      <dt className="py-2 border-b border-line text-muted">Period</dt>
                      <dd className="py-2 border-b border-line m-0 text-right">
                        {metadata.summaryDateRange.from} – {metadata.summaryDateRange.to}
                      </dd>
                    </>
                  ) : null}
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
