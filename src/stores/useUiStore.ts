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

interface UiState {
  theme: ThemeMode
  sidebarCollapsed: boolean
  activeTransactionDrawerId: string | null
  setTheme: (theme: ThemeMode) => void
  toggleTheme: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  openTransactionDrawer: (txId: string) => void
  closeTransactionDrawer: () => void
}

export const useUiStore = create<UiState>((set, get) => ({
  theme: readInitialTheme(),
  sidebarCollapsed: readInitialSidebar(),
  activeTransactionDrawerId: null,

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
}))
