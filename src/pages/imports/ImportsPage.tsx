import { Download, FileText, Undo2, Upload } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { bumpDataVersion, getApi } from '../../api'
import { useShellActions, useShellHeader } from '../../app/shellContext'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageSkeleton } from '../../components/feedback/Skeleton'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Chip } from '../../components/ui/Chip'
import { useImports, useStorageUsage } from '../../hooks/useSpendlyData'
import { formatBytes, formatLongDate, formatShortDate } from '../../lib/format'

export function ImportsPage() {
  const { triggerFilePicker } = useShellActions()
  const headerRight = useMemo(
    () => (
      <Button variant="primary" onClick={triggerFilePicker} className="hidden md:inline-flex">
        <Upload className="w-3.5 h-3.5" />
        Import file
      </Button>
    ),
    [triggerFilePicker],
  )
  useShellHeader('Imports', headerRight)

  const importsQ = useImports()
  const usageQ = useStorageUsage()

  const handleUndo = async (id: string) => {
    await getApi().imports.undo(id)
    bumpDataVersion()
  }

  const handleExport = async () => {
    const blob = await getApi().data.export()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'spendly-backup.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (importsQ.status === 'loading') return <PageSkeleton />
  if (importsQ.status === 'error') {
    return <ErrorState error={importsQ.error} onRetry={importsQ.refetch} />
  }

  const items = importsQ.data ?? []

  return (
    <div className="flex flex-col gap-4 h-full">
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
        <Card className="p-0 overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[660px]">
            <thead>
              <tr className="border-b border-line text-[12px] text-muted">
                <th className="px-3 h-8 font-medium">File</th>
                <th className="px-3 h-8 font-medium">Type</th>
                <th className="px-3 h-8 font-medium">Imported</th>
                <th className="px-3 h-8 font-medium">Rows kept</th>
                <th className="px-3 h-8 font-medium">Covers</th>
                <th className="px-3 h-8 font-medium">Account</th>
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
                  <td className="px-3 h-11 text-muted">{item.fileType}</td>
                  <td className="px-3 h-11 text-muted">
                    {formatLongDate(item.importedAt)}
                  </td>
                  <td className="px-3 h-11">
                    {item.status === 'draft'
                      ? `${item.rowsTotal} to review`
                      : `${item.rowsKept} of ${item.rowsTotal}`}
                  </td>
                  <td className="px-3 h-11 text-muted">
                    {item.periodStart && item.periodEnd
                      ? `${formatShortDate(item.periodStart)} to ${formatShortDate(item.periodEnd)}`
                      : '—'}
                  </td>
                  <td className="px-3 h-11 text-muted">
                    {item.accountName ?? 'Not chosen'}
                  </td>
                  <td className="px-3 h-11 text-right">
                    {item.status === 'draft' ? (
                      <Link
                        to={`/import/${item.id}/review`}
                        className="inline-flex items-center justify-center h-[26px] px-2.5 text-[12px] font-medium rounded-[6px] bg-accent text-on-accent no-underline hover:opacity-90"
                      >
                        Resume review
                      </Link>
                    ) : (
                      <Button size="sm" onClick={() => void handleUndo(item.id)}>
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
      )}

      <Card className="mt-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold m-0">Your data</h2>
            <p className="text-[13px] text-muted mt-0.5 mb-0">
              {usageQ.data
                ? `${usageQ.data.transactionCount} transactions in ${usageQ.data.accountCount} accounts, stored only in this browser. Using ${formatBytes(usageQ.data.usedBytes)}.`
                : 'Stored only in this browser.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void handleExport()}>
              <Download className="w-3.5 h-3.5" />
              Export backup
            </Button>
            <Button variant="danger" disabled title="Implemented in Phase 3">
              Delete everything
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}
