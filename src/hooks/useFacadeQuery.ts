import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { getDataVersion, subscribeDataVersion } from '../api'

export type QueryStatus = 'loading' | 'ready' | 'error'

export interface QueryResult<T> {
  data: T | null
  status: QueryStatus
  error: unknown
  refetch: () => void
}

interface QueryState<T> {
  resolvedKey: string | null
  data: T | null
  error: unknown
  hasError: boolean
}

/**
 * Wraps an async facade call with standard loading / ready / error states
 * and automatically refetches when facade dataVersion changes.
 */
export function useFacadeQuery<T>(
  fetcher: () => Promise<T>,
  depsKey: string,
): QueryResult<T> {
  const dataVersion = useSyncExternalStore(subscribeDataVersion, getDataVersion)
  const [tick, setTick] = useState(0)
  const requestKey = `${depsKey}|v${dataVersion}|t${tick}`

  const [state, setState] = useState<QueryState<T>>({
    resolvedKey: null,
    data: null,
    error: null,
    hasError: false,
  })

  const refetch = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    let active = true

    fetcher()
      .then((result) => {
        if (!active) return
        setState({
          resolvedKey: requestKey,
          data: result,
          error: null,
          hasError: false,
        })
      })
      .catch((err: unknown) => {
        if (!active) return
        setState({
          resolvedKey: requestKey,
          data: null,
          error: err,
          hasError: true,
        })
      })

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey])

  const status: QueryStatus =
    state.resolvedKey !== requestKey
      ? 'loading'
      : state.hasError
        ? 'error'
        : 'ready'

  return {
    data: status === 'ready' ? state.data : null,
    status,
    error: status === 'error' ? state.error : null,
    refetch,
  }
}
