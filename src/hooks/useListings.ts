// Load the monitor's listing feed and keep it in memory.
//
// The corpus is a few tens to a few thousand rows, so the whole thing lives in
// a Map keyed by `marketplace:id`; the monitor's own dashboard mirrors it into
// IndexedDB, but that only pays off for a store this app does not need to
// survive a reload. Refreshes are incremental all the same — the API is built
// around a cursor, and asking only for what changed is both cheaper and what
// makes a delete show up without a full re-read.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, deleteListings, fetchListings } from '../api/client'
import type { ListingRecord } from '../api/types'
import type { Listing } from '../lib/normalize'
import { buildListing } from '../lib/normalize'
import type { Group } from '../lib/groups'
import { buildGroups } from '../lib/groups'

export type LoadStatus = 'loading' | 'refreshing' | 'ready' | 'error'

export interface ListingsState {
  listings: Listing[]
  groups: Group[]
  status: LoadStatus
  error: ApiError | null
  /** Records pulled so far during the first load. */
  progress: number
  /** When the local copy was last brought up to date. */
  lastSync: number
  refresh: () => Promise<void>
  /** Delete listings on the server, permanently. Returns how many went. */
  remove: (keys: string[]) => Promise<number>
}

/**
 * @param trackerGroups Qué seguimiento pertenece a qué grupo, leído del
 *   config. Es lo único de la agrupación que las publicaciones no pueden
 *   contestar solas: el scraper sella una página seguida con el nombre del
 *   seguimiento, porque para él ese *es* el ítem detrás.
 */
export function useListings(trackerGroups?: Map<string, string>): ListingsState {
  const [records, setRecords] = useState<Map<string, ListingRecord>>(() => new Map())
  const [status, setStatus] = useState<LoadStatus>('loading')
  const [error, setError] = useState<ApiError | null>(null)
  const [progress, setProgress] = useState(0)
  const [lastSync, setLastSync] = useState(0)

  const cursor = useRef(0)
  const epoch = useRef('')
  // The sync in flight, so a new one supersedes it instead of racing it. React
  // in development mounts effects twice, which means the first load is aborted
  // before it can finish; a plain "one at a time" guard would let that aborted
  // load block the real one and leave the app spinning forever.
  const running = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    const signal = controller.signal

    const firstLoad = cursor.current === 0
    setStatus(firstLoad ? 'loading' : 'refreshing')

    try {
      const result = await fetchListings(cursor.current, {
        signal,
        onProgress: firstLoad ? setProgress : undefined,
      })
      if (signal.aborted) return

      // A new epoch means the store was cleared and rebuilt underneath us, so
      // the rows held locally describe listings that no longer exist.
      const rebuilt = epoch.current !== '' && result.epoch !== epoch.current
      epoch.current = result.epoch
      cursor.current = result.cursor

      setRecords((previous) => {
        const next = rebuilt ? new Map<string, ListingRecord>() : new Map(previous)
        for (const record of result.records) {
          // Tombstones carry no listing data — they say "drop this row".
          if (record.deleted) next.delete(record.key)
          else next.set(record.key, record)
        }
        return next
      })
      setError(null)
      setStatus('ready')
      setLastSync(Date.now())
    } catch (caught) {
      if (signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
        return
      }
      setError(
        caught instanceof ApiError
          ? caught
          : new ApiError('Error inesperado al leer las publicaciones', 0),
      )
      setStatus('error')
    } finally {
      if (running.current === controller) running.current = null
    }
  }, [])

  useEffect(() => {
    void load()
    return () => running.current?.abort()
  }, [load])

  const remove = useCallback(async (keys: string[]) => {
    const result = await deleteListings(keys)
    // Drop them locally rather than waiting for the next sync: the server has
    // already tombstoned them, and the cursor moves past those revisions on the
    // next refresh anyway.
    setRecords((previous) => {
      const next = new Map(previous)
      for (const key of keys) next.delete(key)
      return next
    })
    return result.deleted
  }, [])

  const listings = useMemo(
    () => [...records.values()].map(buildListing),
    [records],
  )
  const groups = useMemo(() => buildGroups(listings, trackerGroups), [listings, trackerGroups])

  return { listings, groups, status, error, progress, lastSync, refresh: load, remove }
}
