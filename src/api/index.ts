import { createMockProvider } from './mockProvider'
import type { SpendlyApi } from './types'

export * from './types'

/**
 * Provider factory / singleton facade seam.
 * Uses an in-memory mock provider until the local IndexedDB provider is wired in.
 */
let activeProvider: SpendlyApi = createMockProvider()
const versionListeners = new Set<() => void>()
let dataVersion = 0

export function getApi(): SpendlyApi {
  return activeProvider
}

export function setApiProvider(provider: SpendlyApi): void {
  activeProvider = provider
  bumpDataVersion()
}

export function getDataVersion(): number {
  return dataVersion
}

export function bumpDataVersion(): void {
  dataVersion += 1
  versionListeners.forEach((fn) => fn())
}

export function subscribeDataVersion(listener: () => void): () => void {
  versionListeners.add(listener)
  return () => versionListeners.delete(listener)
}
