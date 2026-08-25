// Is the monitor up, is it paused, and is it scraping right now?
//
// "Up" is not something the API reports — it is the API answering at all. The
// monitor embeds this server in its own process, so a reachable /api/status
// means the process is alive, and a failed request means it is not running (or
// not where the proxy points).
//
// The four levers, and what each one really does:
//
//   iniciar  — releases the stop and lets the scraper work. It does *not* mean
//              "search everything now": the intervals the user configured are
//              exactly what they configured, and a search that ran four minutes
//              before the monitor was stopped is not due again because somebody
//              pressed a button. The monitor remembers when each search last
//              ran, across restarts, so this runs what is ready and nothing
//              else. "Buscar ahora" is the lever that overrides the schedule,
//              and it is a separate one.
//   pausar   — cuts the running search off at the next checkpoint and starts
//              nothing new. Every browser, tab and signed-in session is left
//              open, so resuming costs one search rather than one sign-in.
//   detener  — the same interruption, and then the browsers are closed and the
//              resources released. There is nothing to resume into; the way
//              back is "Iniciar".
//   reanudar — releases a pause and goes back to the schedule.
//
// Pausar and detener both land at the loop's next checkpoint (seconds), not
// instantly: Playwright belongs to the thread that opened the page, and a
// request handler cannot close one it does not own.

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import type { MonitorStatus, MonitorVersion, RunState, ScrapingState } from '../api/config'
import { fetchStatus, forceRun, setPaused } from '../api/config'
import type { AppliedChange, ConfigSync, PhaseState } from '../api/scraper'
import { appliedSentence } from '../lib/scraperState'

export type MonitorState = 'unknown' | 'running' | 'paused' | 'down'

/**
 * Which of the three states the monitor is in, as the monitor says it.
 *
 * Read from `run_state` and only reconstructed from the pause switch when
 * talking to a monitor that predates that field — never guessed from whether a
 * search happens to be running, which is what used to make "Detener" and
 * "Pausar" produce the same pair of buttons.
 */
export function runStateOf(status: MonitorStatus): RunState {
  if (status.run_state) return status.run_state
  if (!status.paused) return 'running'
  return status.pause?.force ? 'stopped' : 'paused'
}

/** How often the status pill re-checks. Cheap call, no scraping involved. */
const POLL_MS = 15000

/** While something is actually happening, ask more often. */
const BUSY_POLL_MS = 4000

const IDLE_SCRAPING: ScrapingState = {
  running: false,
  current: null,
  lanes: [],
  last: null,
  run_requested: null,
  cancelling: false,
  blocked: {},
}

export interface Monitor {
  state: MonitorState
  /**
   * Stopped, paused or running — the monitor's own answer, and what the
   * controls are built from.
   *
   *   stopped  → "Iniciar", and nothing else. The stop cut off what was
   *              running; there is nothing to resume.
   *   paused   → "Reanudar", and nothing else. Starting is not the way back
   *              from a pause.
   *   running  → "Pausar" and "Detener".
   *
   * `unknown` while the first poll is in flight, and after the monitor stops
   * answering: offering any of the three then would be offering an action
   * nobody can carry out.
   */
  runState: RunState | 'unknown'
  /** True when the pause also stopped the search that was running. */
  forcePaused: boolean
  /** What the scraping loop is doing, as the monitor last reported it. */
  scraping: ScrapingState
  /** The phase the loop reports it is in, or null before the first answer. */
  phase: PhaseState | null
  /**
   * Whether the scraper is running the configuration that is on disk.
   *
   * `stale` is the state worth interrupting for: the user saved something and
   * the scraper has not read it yet. It is never inferred here — the monitor
   * compares a hash of the files as they are with a hash of the files as it
   * read them, and this is that answer.
   */
  configSync: ConfigSync['status']
  /**
   * Whether the scraper has a browser worth looking at.
   *
   * True when it is running with a virtual screen behind it, which in practice
   * means in a container. It is what decides whether to offer the live view of
   * its Chromium — the way to answer a CAPTCHA or a verification code without
   * being at the machine.
   */
  vncEnabled: boolean
  /**
   * Which build of the monitor is answering, or null when it does not say.
   *
   * Rides the poll every screen already makes rather than getting an endpoint
   * of its own, because the moment it is wanted is a restart: the container was
   * just replaced and the question is whether the page in front of you is
   * talking to the new one.
   */
  version: MonitorVersion | null
  /**
   * The change the scraper most recently took up while running, or null.
   *
   * Separate from `configSync`, and the pair is the point: `current` says the
   * versions agree, which they also do on a monitor where nothing has ever
   * changed. This says a specific change landed and what was in it — the
   * question the user is actually asking after they press save.
   */
  applied: AppliedChange | null
  /**
   * That change in a sentence, until the user dismisses it.
   *
   * Kept apart from `message`, which reports what a button the user just
   * pressed did and belongs next to that button. This one is nobody's click:
   * it is the scraper saying it has taken up an edit, and it has to reach the
   * user wherever they are — including screens with no monitor controls on
   * them at all.
   */
  appliedNotice: string | null
  dismissApplied: () => void
  /** True while a control action is in flight. */
  busy: boolean
  /** Result of the last action, for the UI to show. */
  message: string | null
  clearMessage: () => void
  refresh: () => Promise<void>
  pause: () => Promise<void>
  /** Stop: abandon the search under way *and* close every browser. */
  pauseNow: () => Promise<void>
  resume: () => Promise<void>
  /**
   * Release the stop and let the schedule take over.
   *
   * Distinct from `searchNow`, and the distinction is the whole of section 4 of
   * this app's brief: starting the scraper is not an instruction to override
   * every interval the user set.
   */
  start: () => Promise<void>
  /** Search everything now, whatever the schedule says. */
  searchNow: () => Promise<void>
}

export function useMonitor(): Monitor {
  const [state, setState] = useState<MonitorState>('unknown')
  const [runState, setRunState] = useState<RunState | 'unknown'>('unknown')
  const [forcePaused, setForcePaused] = useState(false)
  const [scraping, setScraping] = useState<ScrapingState>(IDLE_SCRAPING)
  const [phase, setPhase] = useState<PhaseState | null>(null)
  const [configSync, setConfigSync] = useState<ConfigSync['status']>('unknown')
  const [vncEnabled, setVncEnabled] = useState(false)
  const [version, setVersion] = useState<MonitorVersion | null>(null)
  const [applied, setApplied] = useState<AppliedChange | null>(null)
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const mounted = useRef(true)
  // The last change already announced. The poll returns the same notice for as
  // long as it stands, and re-raising it on every poll would put the message
  // back seconds after the user dismissed it.
  const announced = useRef<number | null>(null)
  // False until the first answer has been read, which is what tells a change
  // that just landed from one that landed before this tab existed.
  const polled = useRef(false)
  // Read by the poll timer, which is installed once and must not restart every
  // time the monitor starts or stops scraping.
  const active = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const status = await fetchStatus()
      if (!mounted.current) return
      setState(status.paused ? 'paused' : 'running')
      setRunState(runStateOf(status))
      setForcePaused(Boolean(status.pause?.force))
      setPhase(status.phase ?? null)
      setConfigSync(status.config_sync?.status ?? 'unknown')
      setVncEnabled(status.vnc_enabled === true)
      setVersion(status.version ?? null)
      const landed = status.config_sync?.applied ?? null
      setApplied(landed)
      // Said once per change, wherever the user happens to be looking: saving
      // and the scraper taking it up are two different events, and only the
      // second one is worth interrupting for.
      if (landed && landed.seq !== announced.current) {
        // A change the scraper took up before this tab was opened is history,
        // not news, so the first poll adopts whatever it finds in silence.
        const news = polled.current
        announced.current = landed.seq
        if (news) setAppliedNotice(appliedSentence(landed))
      }
      polled.current = true
      const live = { ...IDLE_SCRAPING, ...(status.scraping ?? {}) }
      setScraping(live)
      active.current = live.running || live.cancelling || live.run_requested !== null
    } catch (caught) {
      if (!mounted.current) return
      // Anything other than "unreachable" still proves the process is alive.
      setState(caught instanceof ApiError && caught.offline ? 'down' : 'running')
      // Whatever it was doing, we no longer know: an unreachable monitor has no
      // state to offer buttons for, and the last one we saw is a guess.
      if (caught instanceof ApiError && caught.offline) setRunState('unknown')
      active.current = false
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    // `refresh` awaits the request before it touches state, so nothing renders
    // synchronously here; the lint rule cannot see past the async boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
    // One repeating timeout rather than an interval, so the cadence can follow
    // what the monitor is doing without tearing the effect down and up again.
    let timer = 0
    const tick = () => {
      timer = window.setTimeout(async () => {
        await refresh()
        if (mounted.current) tick()
      }, active.current ? BUSY_POLL_MS : POLL_MS)
    }
    tick()
    return () => {
      mounted.current = false
      window.clearTimeout(timer)
    }
  }, [refresh])

  const act = useCallback(
    async (action: () => Promise<string>) => {
      setBusy(true)
      try {
        setMessage(await action())
      } catch (caught) {
        setMessage(
          caught instanceof ApiError && caught.offline
            ? 'El monitor no responde. ¿Está corriendo?'
            : `No se pudo completar la acción: ${caught instanceof Error ? caught.message : caught}`,
        )
      } finally {
        setBusy(false)
        await refresh()
      }
    },
    [refresh],
  )

  const pause = useCallback(
    () =>
      act(async () => {
        await setPaused(true)
        // A pause that waited for the current search to end was a pause that
        // did nothing for the twenty minutes a Facebook pass takes.
        return 'Pausado: la búsqueda en curso se corta en el próximo punto seguro. Los navegadores quedan abiertos. Para volver, “Reanudar”.'
      }),
    [act],
  )

  const pauseNow = useCallback(
    () =>
      act(async () => {
        await setPaused(true, true)
        return 'Deteniendo: la búsqueda en curso se corta en el próximo punto seguro y se cierran los navegadores. Para volver, “Iniciar”.'
      }),
    [act],
  )

  const resume = useCallback(
    () =>
      act(async () => {
        await setPaused(false)
        return 'Reanudado: sigue con los navegadores que quedaron abiertos y vuelve a buscar según la programación.'
      }),
    [act],
  )

  /**
   * Release the stop and let the scraper work.
   *
   * Not `searchNow`, which is what this used to call. "Iniciar" meaning "search
   * everything this instant" made the configured intervals decorative: every
   * start was a full pass over every product, whatever their timers said. The
   * monitor now keeps each search's last run across restarts, so simply
   * releasing the switch runs the ones that are ready and leaves the rest on
   * their timers — which is what the button says.
   */
  const start = useCallback(
    () =>
      act(async () => {
        await setPaused(false)
        return 'Scraper activo: ejecuta las búsquedas que ya estén listas y deja al resto esperando su intervalo.'
      }),
    [act],
  )

  const searchNow = useCallback(
    () =>
      act(async () => {
        // Asking a paused monitor to search would be two contradictory orders,
        // so the switch is released first — as it always was here.
        await setPaused(false)
        const result = await forceRun()
        if (!result.accepted) {
          const item = result.scraping.current?.item
          return item
            ? `Ya hay una búsqueda en curso (${item}); espera a que termine.`
            : 'Ya hay una búsqueda en curso; espera a que termine.'
        }
        return 'Iniciado: buscando todos los productos ahora.'
      }),
    [act],
  )

  return {
    state,
    runState,
    forcePaused,
    scraping,
    phase,
    configSync,
    vncEnabled,
    version,
    applied,
    appliedNotice,
    dismissApplied: () => setAppliedNotice(null),
    busy,
    message,
    clearMessage: () => setMessage(null),
    refresh,
    pause,
    pauseNow,
    resume,
    start,
    searchNow,
  }
}
