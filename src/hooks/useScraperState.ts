// The scraper's own account of itself.
//
// Everything this hook holds comes from the monitor: the phase it is in, the
// searches it has loaded, the configuration version it is running. None of it
// is derived from the config file this app can also read — that file is what
// the user *saved*, and the whole point of this screen is that the two can
// differ for a while.
//
// Refreshing is event-driven where the project already has events: the log
// socket carries a record for everything the monitor does, so a pulse from it
// is the cue to re-read. The timer underneath is a floor, not the mechanism —
// slow while nothing is happening, quicker while something is.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { ScraperState } from '../api/scraper'
import { fetchScraperState } from '../api/scraper'

/** Floor cadence while the monitor is quiet. */
const IDLE_POLL_MS = 12000

/** While a search or an update is under way, ask more often. */
const BUSY_POLL_MS = 4000

/** Shortest gap between two log-driven refreshes, so a burst is not a flood. */
const PULSE_THROTTLE_MS = 1500

export interface ScraperStateHook {
  state: ScraperState | null
  status: 'loading' | 'ready' | 'error'
  error: ApiError | null
  refresh: () => Promise<void>
}

/**
 * @param pulse A counter that rises whenever the monitor logs something.
 *              Every rise schedules a re-read, throttled.
 */
export function useScraperState(pulse = 0): ScraperStateHook {
  const [state, setState] = useState<ScraperState | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState<ApiError | null>(null)
  const mounted = useRef(true)
  // Read by the poll timer, which is installed once and must not be torn down
  // and rebuilt every time the monitor starts or stops working.
  const busy = useRef(false)
  const lastRead = useRef(0)

  const refresh = useCallback(async () => {
    lastRead.current = Date.now()
    try {
      const next = await fetchScraperState()
      if (!mounted.current) return
      setState(next)
      setError(null)
      setStatus('ready')
      busy.current =
        next.scraping.running ||
        next.scraping.cancelling ||
        next.updates.running ||
        next.scraping.run_requested !== null
    } catch (caught) {
      if (!mounted.current) return
      if (caught instanceof DOMException && caught.name === 'AbortError') return
      setError(
        caught instanceof ApiError
          ? caught
          : new ApiError('No se pudo leer el estado del scraper', 0),
      )
      setStatus('error')
      busy.current = false
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    // `refresh` awaits the request before it touches state, so nothing renders
    // synchronously here; the lint rule cannot see past the async boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
    // One repeating timeout rather than an interval, so the cadence can follow
    // what the monitor is doing without restarting the effect.
    let timer = 0
    const tick = () => {
      timer = window.setTimeout(
        async () => {
          await refresh()
          if (mounted.current) tick()
        },
        busy.current ? BUSY_POLL_MS : IDLE_POLL_MS,
      )
    }
    tick()
    return () => {
      mounted.current = false
      window.clearTimeout(timer)
    }
  }, [refresh])

  useEffect(() => {
    if (pulse === 0) return
    const waited = Date.now() - lastRead.current
    const delay = Math.max(0, PULSE_THROTTLE_MS - waited)
    const timer = window.setTimeout(() => void refresh(), delay)
    return () => window.clearTimeout(timer)
  }, [pulse, refresh])

  return { state, status, error, refresh }
}
