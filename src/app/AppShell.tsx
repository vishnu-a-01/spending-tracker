import {
  History,
  LayoutGrid,
  List,
  Lock,
  Moon,
  Repeat,
  Sun,
  Target,
  Upload,
} from 'lucide-react'
import {
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { getApi } from '../api'
import { Toast } from '../components/feedback/Toast'
import { Button } from '../components/ui/Button'
import { describeError } from '../lib/errors'
import { useUiStore } from '../stores/useUiStore'
import { ShellContext, type HeaderConfig } from './shellContext'

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutGrid },
  { to: '/transactions', label: 'Transactions', icon: List },
  { to: '/subscriptions', label: 'Subscriptions', icon: Repeat },
  { to: '/budgets', label: 'Budgets', icon: Target },
  { to: '/imports', label: 'Imports', icon: History },
] as const

export function AppShell() {
  const { theme, toggleTheme, enqueueFiles, showToast } = useUiStore()
  const navigate = useNavigate()
  const location = useLocation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [header, setHeader] = useState<HeaderConfig>({ title: 'Spendly' })

  const startImport = useCallback(
    async (file: File) => {
      const { draftId } = await getApi().imports.start(file)
      navigate(`/import/${draftId}`)
    },
    [navigate],
  )

  const triggerFilePicker = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const contextValue = useMemo(
    () => ({ setHeader, triggerFilePicker, startImport }),
    [triggerFilePicker, startImport],
  )

  const isImportFlow = location.pathname.startsWith('/import/')

  return (
    <ShellContext.Provider value={contextValue}>
      <div className="flex flex-col-reverse md:flex-row h-full min-h-screen bg-page text-ink">
        {/* Sidebar on tablet/desktop; bottom navigation bar on phone (<768px) */}
        <aside
          aria-label="Primary navigation"
          className="flex md:flex-col flex-none bg-sunken border-t md:border-t-0 md:border-r border-line px-1 py-1.5 md:px-2.5 md:py-4 xl:w-[208px] md:w-16 xl:px-3 md:items-center xl:items-stretch gap-0 md:gap-5 z-10"
        >
          {/* Wordmark */}
          <NavLink
            to="/welcome"
            title="First run / Welcome"
            className="hidden md:flex items-center gap-2.5 px-0 xl:px-2 py-0.5 font-display text-[16px] font-semibold text-ink no-underline"
          >
            <span className="brand-mark" aria-hidden="true" />
            <span className="hidden xl:inline">Spendly</span>
          </NavLink>

          {/* Navigation links */}
          <nav
            className={`flex md:flex-col flex-1 md:flex-none gap-0 md:gap-0.5 ${
              header.dimNav ? 'opacity-45' : ''
            }`}
          >
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
              const forceImportsActive = to === '/imports' && isImportFlow
              return (
                <NavLink
                  key={to}
                  to={to}
                  title={label}
                  className={({ isActive }) => {
                    const active = isActive || forceImportsActive
                    return [
                      'flex flex-1 md:flex-none flex-col md:flex-row items-center justify-center xl:justify-start gap-1 md:gap-2.5 py-1.5 md:p-2.5 xl:px-2 xl:py-[7px] rounded-[6px] no-underline text-[10px] md:text-[13px] transition-colors duration-150',
                      active
                        ? 'text-accent-ink md:text-ink md:bg-surface font-semibold md:shadow-[0_0_0_1px_var(--line)]'
                        : 'text-ink2 hover:text-ink hover:bg-surface/60',
                    ].join(' ')
                  }}
                >
                  <Icon className="w-5 h-5 md:w-4 md:h-4 flex-none" />
                  <span className="md:hidden xl:inline">{label}</span>
                </NavLink>
              )
            })}
          </nav>

          {/* Footer: Import CTA + local-only note (hidden on phone; top bar handles import) */}
          <div className="hidden md:flex flex-col gap-2.5 mt-auto">
            <Button
              variant="primary"
              onClick={triggerFilePicker}
              className="w-10 h-10 p-0 xl:w-full xl:h-8 xl:px-3"
              title="Import statement file"
            >
              <Upload className="w-4 h-4 flex-none" />
              <span className="hidden xl:inline">Import file</span>
            </Button>
            <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-muted px-1">
              <Lock className="w-3 h-3 flex-none" />
              <span>Stored only in this browser</span>
            </div>
          </div>
        </aside>

        {/* Main column */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          <header className="h-[52px] md:h-14 flex-none flex items-center justify-between px-4 md:px-6 border-b border-line bg-page gap-3">
            <h1 className="font-display text-[17px] font-semibold text-ink m-0 truncate">
              {header.title}
            </h1>
            <div className="flex items-center gap-2">
              {header.right}
              <Button
                variant="primary"
                size="icon"
                onClick={triggerFilePicker}
                className="md:hidden"
                aria-label="Import file"
                title="Import file"
              >
                <Upload className="w-4 h-4" />
              </Button>
              <Button
                variant="default"
                size="icon"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </Button>
            </div>
          </header>

          <main className="flex-1 min-h-0 overflow-y-auto p-4 md:px-6 md:py-5">
            <Outlet />
          </main>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.xlsx,.xls,.csv"
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (files.length === 0) return
            if (files.length > 1) {
              enqueueFiles(files.slice(1))
              showToast(`Queued ${files.length - 1} additional file${files.length - 1 === 1 ? '' : 's'} for review`)
            }
            try {
              await startImport(files[0])
            } catch (err) {
              const { title, detail } = describeError(err)
              showToast(`${title}. ${detail}`)
            }
          }}
        />
        <Toast />
      </div>
    </ShellContext.Provider>
  )
}
