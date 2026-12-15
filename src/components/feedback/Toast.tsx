import { X } from 'lucide-react'
import { useUiStore } from '../../stores/useUiStore'

export function Toast() {
  const { toastMessage, dismissToast } = useUiStore()
  if (!toastMessage) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-5 right-4 z-50 flex items-center gap-2.5 bg-raised border border-line-strong text-ink rounded-[8px] px-3.5 py-2 text-[13px]"
      style={{ boxShadow: 'var(--shadow)' }}
    >
      <span>{toastMessage}</span>
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss notification"
        className="bg-transparent border-0 p-0.5 text-muted hover:text-ink cursor-pointer inline-flex"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
