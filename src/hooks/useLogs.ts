// The monitor's own log, live.
//
// The server already keeps every record in a ring buffer and already fans new
// ones out over `/ws/stream`; this is only the browser end of that. Nothing
// here is a second logging system — the records are the monitor's, formatted
// by the monitor, and this hook just holds the last few hundred of them.
//
// Two sources, in order: a snapshot of the buffer so the console is not empty
// on arrival, then the socket for everything after. Records carry a monotonic
// `id` from the server, which is what de-duplicates the overlap between the
// two — a record can perfectly well arrive on the socket while the snapshot
// that also contains it is still in flight.
//
// The buffer here is bounded for the same reason the server's is: a monitor
// left open for a day would otherwise grow a tab's memory without limit.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { LogRecord } from '../api/scraper'
import { fetchLogs, logStreamUrl } from '../api/scraper'
import { LOG_LIMIT, mergeRecords } from '../lib/scraperState'

export { LOG_LIMIT }

/** How long to wait before dialling again after the socket drops. */
const RECONNECT_MS = 3000

export type StreamStatus = 'connecting' | 'live' | 'offline'

export interface Logs {
  records: LogRecord[]
  /** Whether new records are arriving on their own. */
  stream: StreamStatus
  /**
   * Bumped once per record received.
   *
   * The one event channel this app has: a screen that wants to re-read the
   * scraper's state when something happens can watch this instead of polling
   * harder.
   */
  pulse: number
  /** Empty the console. The server's buffer is untouched. */
  clear: () => void
  /** Re-read the server's buffer from scratch. */
  reload: () => Promise<void>
}

export function useLogs(enabled = true): Logs {
  const [records, setRecords] = useState<LogRecord[]>([])
  const [stream, setStream] = useState<StreamStatus>('connecting')
  const [pulse, setPulse] = useState(0)
  const mounted = useRef(true)

  const reload = useCallback(async () => {
    try {
      const snapshot = await fetchLogs({ limit: LOG_LIMIT })
      if (!mounted.current) return
      setRecords((current) => mergeRecords(current, snapshot.records))
    } catch {
      // The console simply stays as it is; the status pill already says the
      // monitor is unreachable, and a second complaint here adds nothing.
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    mounted.current = true
    // `reload` awaits the request before it touches state, so nothing renders
    // synchronously here; the lint rule cannot see past the async boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()

    let socket: WebSocket | null = null
    let retry = 0

    const connect = () => {
      if (!mounted.current) return
      setStream('connecting')
      try {
        socket = new WebSocket(logStreamUrl())
      } catch {
        retry = window.setTimeout(connect, RECONNECT_MS)
        return
      }
      socket.onopen = () => mounted.current && setStream('live')
      socket.onmessage = (event) => {
        if (!mounted.current) return
        let payload: { type?: string; record?: LogRecord }
        try {
          payload = JSON.parse(String(event.data))
        } catch {
          return
        }
        if (payload.type !== 'log' || !payload.record) return
        const record = payload.record
        setRecords((current) => mergeRecords(current, [record]))
        setPulse((count) => count + 1)
      }
      socket.onclose = () => {
        if (!mounted.current) return
        setStream('offline')
        // Straight back in: the usual reason for a close is the monitor being
        // restarted, and the console should follow it back up. A reload of the
        // buffer catches whatever was logged while the socket was down.
        retry = window.setTimeout(() => {
          void reload()
          connect()
        }, RECONNECT_MS)
      }
      socket.onerror = () => socket?.close()
    }

    connect()
    return () => {
      mounted.current = false
      window.clearTimeout(retry)
      if (socket) {
        // Drop the handler first: a close we asked for must not schedule a
        // reconnect for a screen that is going away.
        socket.onclose = null
        socket.close()
      }
    }
  }, [enabled, reload])

  return {
    records,
    stream,
    pulse,
    clear: useCallback(() => setRecords([]), []),
    reload,
  }
}
