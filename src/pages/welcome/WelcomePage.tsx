import { Upload } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import { useShellActions, useShellHeader } from '../../app/shellContext'
import { Button } from '../../components/ui/Button'
import { Chip } from '../../components/ui/Chip'
import { describeError } from '../../lib/errors'
import { useUiStore } from '../../stores/useUiStore'

const ACCEPTED = ['.pdf', '.xlsx', '.xls', '.csv']

export function WelcomePage() {
  useShellHeader('Welcome', undefined, true)
  const { triggerFilePicker, startImport } = useShellActions()
  const { enqueueFiles, showToast } = useUiStore()
  const [dragging, setDragging] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleFile = async (file: File) => {
    setErrorMsg(null)
    try {
      await startImport(file)
    } catch (err) {
      const { title, detail } = describeError(err)
      setErrorMsg(`${title}. ${detail}`)
    }
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    const files = Array.from(e.dataTransfer.files)
    if (files.length === 0) return
    if (files.length > 1) {
      enqueueFiles(files.slice(1))
      showToast(`Queued ${files.length - 1} more file${files.length - 1 === 1 ? '' : 's'} to review next`)
    }
    void handleFile(files[0])
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className="min-h-full flex flex-col items-center justify-center gap-6 py-6"
    >
      <div
        className={`w-full max-w-[560px] rounded-[14px] border-[1.5px] border-dashed px-6 py-9 text-center flex flex-col items-center gap-2.5 transition-colors duration-150 ${
          dragging
            ? 'border-accent bg-accent-wash/40'
            : 'border-line-strong bg-surface'
        }`}
      >
        <span className="w-11 h-11 rounded-[12px] bg-accent-wash text-accent-ink grid place-items-center">
          <Upload className="w-[22px] h-[22px]" />
        </span>
        <h2 className="font-display text-[20px] font-semibold text-ink mt-1.5 mb-0">
          Drop a statement to get started
        </h2>
        <p className="text-ink2 max-w-[380px] m-0 mb-2">
          PDF, Excel or CSV from your bank or card. You check every row before
          anything is saved.
        </p>

        <Button variant="primary" onClick={triggerFilePicker}>
          Choose a file
        </Button>

        <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
          {ACCEPTED.map((ext) => (
            <Chip key={ext}>{ext}</Chip>
          ))}
        </div>

        {errorMsg ? (
          <p className="text-crit-ink text-[12px] mt-2 mb-0" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-[560px]">
        {[
          ['1', 'Import a file', 'Read on this device. Nothing is uploaded.'],
          ['2', 'Review the rows', 'See the file as-is and fix anything off.'],
          ['3', 'See your spending', 'Charts by month, category and merchant.'],
        ].map(([num, title, desc]) => (
          <div key={num} className="text-[12px] text-ink2">
            <span className="inline-grid place-items-center w-5 h-5 rounded-full border border-line-strong text-[11px] font-semibold text-ink mb-1.5">
              {num}
            </span>
            <b className="block text-[13px] text-ink">{title}</b>
            {desc}
          </div>
        ))}
      </div>
    </div>
  )
}
