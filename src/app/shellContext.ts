import { createContext, useContext, useEffect, type ReactNode } from 'react'

export interface HeaderConfig {
  title: string
  right?: ReactNode
  dimNav?: boolean
}

export interface ShellContextValue {
  setHeader: (config: HeaderConfig) => void
  triggerFilePicker: () => void
  startMockImport: (file: File) => Promise<void>
}

export const ShellContext = createContext<ShellContextValue | null>(null)

export function useShellHeader(title: string, right?: ReactNode, dimNav = false) {
  const ctx = useContext(ShellContext)
  useEffect(() => {
    ctx?.setHeader({ title, right, dimNav })
  }, [ctx, title, right, dimNav])
}

export function useShellActions(): ShellContextValue {
  const ctx = useContext(ShellContext)
  if (!ctx) throw new Error('useShellActions must be used inside AppShell')
  return ctx
}
