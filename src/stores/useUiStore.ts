import { create } from 'zustand'

export type ThemeMode = 'light' | 'dark'

const THEME_STORAGE_KEY = 'spendly-theme'
const SIDEBAR_STORAGE_KEY = 'spendly-sidebar-collapsed'

function readInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme
    if (attr === 'dark' || attr === 'light') return attr
  }
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark'
  }
  return 'light'
}

function readInitialSidebar(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // ignore
  }
}

let toastTimer: ReturnType<typeof setTimeout> | null = null

interface UiState {
  theme: ThemeMode
  sidebarCollapsed: boolean
  activeTransactionDrawerId: string | null
  toastMessage: string | null
  queuedFiles: File[]
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  openTransactionDrawer: (txId: string) => void
  closeTransactionDrawer: () => void
  showToast: (message: string) => void
  dismissToast: () => void
  enqueueFiles: (files: File[]) => void
  shiftQueuedFile: () => File | undefined
}

export const useUiStore = create<UiState>((set, get) => ({
  theme: readInitialTheme(),
  sidebarCollapsed: readInitialSidebar(),
  activeTransactionDrawerId: null,
  toastMessage: null,
  queuedFiles: [],

  setTheme: (theme) => {
    applyThemeToDom(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark'
    applyThemeToDom(next)
    set({ theme: next })
  },

  setSidebarCollapsed: (collapsed) => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed))
    } catch {
      // ignore
    }
    set({ sidebarCollapsed: collapsed })
  },

  openTransactionDrawer: (txId) => set({ activeTransactionDrawerId: txId }),
  closeTransactionDrawer: () => set({ activeTransactionDrawerId: null }),

  showToast: (message) => {
    if (toastTimer) clearTimeout(toastTimer)
    set({ toastMessage: message })
    toastTimer = setTimeout(() => {
      set({ toastMessage: null })
      toastTimer = null
    }, 3000)
  },

  dismissToast: () => {
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = null
    set({ toastMessage: null })
  },

  enqueueFiles: (files) =>
    set((state) => ({ queuedFiles: [...state.queuedFiles, ...files] })),

  shiftQueuedFile: () => {
    const current = get().queuedFiles
    if (current.length === 0) return undefined
    const [first, ...rest] = current
    set({ queuedFiles: rest })
    return first
  },
}))
