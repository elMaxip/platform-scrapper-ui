// Talk to the monitor's listing API.
//
// The feed is incremental: the server stamps every write with a monotonic
// revision, so a sync is "give me everything above my cursor", repeated until
// the server says there is nothing left. A first load starts at cursor 0 and
// walks the whole corpus; a refresh moves only what actually changed.

import type { DeleteResponse, ListingRecord, SyncResponse } from './types'
import { demoFetch } from '../demo/server'

/** Page size per request. The server caps this at 2000 (`MAX_LIMIT`). */
const PAGE_SIZE = 1000

/** Server-side cap on one delete request (`MAX_DELETE_KEYS`). */
const MAX_DELETE_KEYS = 5000

export class ApiError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number
  /** The monitor is not reachable at all (not running, or wrong port). */
  readonly offline: boolean
  /** The parsed error body, when the server sent one. */
  readonly payload: unknown

  constructor(message: string, status: number, offline = false, payload?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.offline = offline
    this.payload = payload
  }
}

/**
 * The CSRF token the server set as a readable cookie at login.
 *
 * Absent in open (loopback) mode, where the server does not check it — which is
 * how this app normally runs, through the dev proxy. Sent when present so the
 * app keeps working against a monitor exposed with `--webui-host`.
 */
function csrfToken(): string {
  const match = document.cookie.match(/(?:^|; )aimm_csrf=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : ''
}

/** `json` serializes the body and adds the headers a write needs. */
export interface RequestOptions extends Omit<RequestInit, 'body'> {
  json?: unknown
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { json, headers, ...init } = options
  const finalHeaders = new Headers(headers)
  if (json !== undefined) finalHeaders.set('Content-Type', 'application/json')
  // Every write needs the token, body or no body: the server checks it on the
  // method, and a bodyless POST (force a scrape) is still a write.
  const writing = !['GET', 'HEAD', undefined].includes(init.method?.toUpperCase())
  if (writing || json !== undefined) {
    const token = csrfToken()
    if (token) finalHeaders.set('X-CSRF-Token', token)
  }

  // The demo build answers in the browser. A constant at build time, so the
  // normal build folds this to `fetch` and the demo modules are dropped.
  const send = import.meta.env.VITE_DEMO ? demoFetch : fetch
  let response: Response
  try {
    response = await send(path, {
      credentials: 'same-origin',
      ...init,
      headers: finalHeaders,
      body: json === undefined ? undefined : JSON.stringify(json),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('No se pudo contactar al monitor', 0, true)
  }
  if (response.status === 401) {
    throw new ApiError('La sesión del monitor expiró o requiere autenticación', 401)
  }
  if (!response.ok) {
    // A rejected config write answers with a JSON body explaining why; keep it
    // on the error so the caller can show the loader's own message.
    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      payload = undefined
    }
    throw new ApiError(
      `El monitor respondió HTTP ${response.status}`,
      response.status,
      false,
      payload,
    )
  }
  return (await response.json()) as T
}

export interface SyncResult {
  /** Records changed since the requested cursor, tombstones included. */
  records: ListingRecord[]
  /** The cursor to send on the next sync. */
  cursor: number
  /** Where the store's revision counter is now. */
  revision: number
  /** Identity of the store; a change means the local copy must be rebuilt. */
  epoch: string
}

/**
 * Drain every page above `since`.
 *
 * `onProgress` reports records fetched so far, which is what the first (long)
 * load shows while it walks the corpus.
 */
export async function fetchListings(
  since = 0,
  options: { signal?: AbortSignal; onProgress?: (fetched: number) => void } = {},
): Promise<SyncResult> {
  const { signal, onProgress } = options
  const records: ListingRecord[] = []
  let cursor = since
  let revision = 0
  let epoch = ''
  let more = true

  while (more) {
    const page = await request<SyncResponse>(
      `/api/listings?since=${cursor}&limit=${PAGE_SIZE}`,
      { signal },
    )
    // A store that was cleared and rebuilt hands back a new epoch: anything
    // pulled under the previous one is stale, so start the page set over.
    if (epoch && page.epoch !== epoch) {
      return fetchListings(0, options)
    }
    epoch = page.epoch
    revision = page.revision
    cursor = page.cursor
    records.push(...page.records)
    more = page.more
    onProgress?.(records.length)
  }

  return { records, cursor, revision, epoch }
}

/**
 * Delete listings by their `marketplace:id` keys.
 *
 * Permanent on the server: the record becomes a tombstone, so the monitor will
 * not record that listing again even if a later search turns it up.
 */
export async function deleteListings(keys: string[]): Promise<DeleteResponse> {
  if (keys.length === 0) {
    return { deleted: 0, requested: 0, skipped: 0, revision: 0 }
  }

  // The server rejects an oversized batch outright, so a "delete this whole
  // group" over a very large group is split into requests it will accept.
  const totals: DeleteResponse = { deleted: 0, requested: 0, skipped: 0, revision: 0 }
  for (let start = 0; start < keys.length; start += MAX_DELETE_KEYS) {
    const batch = keys.slice(start, start + MAX_DELETE_KEYS)
    const result = await request<DeleteResponse>('/api/listings/delete', {
      method: 'POST',
      json: { keys: batch },
    })
    totals.deleted += result.deleted
    totals.requested += result.requested
    totals.skipped += result.skipped
    totals.revision = result.revision
  }
  return totals
}
