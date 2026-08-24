// What the scraper is doing, and on which configuration.
//
// The distinction this module exists for: the config file is one thing, and
// the configuration the scraping thread has actually loaded is another. Saving
// a search and the scraper taking it up are two separate events, and only the
// monitor knows when the second one happened — so it says so, and nothing here
// infers it. `config.status` is that answer:
//
//   current  the scraper is running exactly what is on disk
//   stale    it is still running an older version; the change has not landed
//   unknown  it has not loaded anything yet (starting, or the file is broken)
//
// The versions are hashes of the config files: the saved one is hashed now,
// the loaded one was hashed when the monitor read them. Comparing hashes is
// the only unambiguous form of the question — a timestamp written by this app
// would only prove that *this app* saved something.

import { request } from './client'
import type { PauseState, ScrapingState } from './config'

/** One phase of the scraping loop, as `control.py` reports it. */
export type Phase =
  | 'starting'
  | 'waiting_for_config'
  | 'waiting_for_credentials'
  | 'idle'
  | 'searching'
  | 'updating'
  | 'pausing'
  | 'paused'
  | 'error'

export interface PhaseState {
  name: Phase
  /** ISO timestamp of when this phase started — not when it was last polled. */
  since: string
  /** Whatever else is worth saying: the item being searched, why it is waiting. */
  detail: string
}

/** One (product, platform) pair, as the change report names them. */
export interface ChangedPair {
  item: string
  marketplace: string
}

/** What was in a change the scraper took up: the parts, not the file. */
export interface ConfigChange {
  added: ChangedPair[]
  removed: ChangedPair[]
  /** Switched back on. */
  enabled: ChangedPair[]
  /** Switched off, on the search itself or on its platform. */
  disabled: ChangedPair[]
  /** Phrases or filters edited. */
  modified: ChangedPair[]
  /** Platforms whose own settings changed — every search on them is affected. */
  marketplaces: string[]
  /** The `[monitor]` section: when and how often searches run. */
  schedule: boolean
  /** Anything the snapshot cannot itemise: users, AI, tokens. */
  general: boolean
}

/**
 * A change the scraper took up *while running*, and what it cost.
 *
 * `config.status === 'current'` only says the versions agree — which they also
 * do before anything has ever changed. This says a specific change landed,
 * what was in it, and whether a search had to be dropped for it. It is what
 * lets the app tell the user their edit is in use, rather than leaving them to
 * watch two hashes.
 */
export interface AppliedChange {
  /** Rises once per change, so a new notice is distinguishable from a re-poll. */
  seq: number
  /** ISO timestamp of when the scraper took it up. */
  at: string
  version: string
  change: ConfigChange
  /**
   * The search abandoned so the change could take effect, when there was one.
   *
   * `reason` is why it could not be allowed to finish: `removed`, `disabled`,
   * `modified`, or `marketplace` when its platform's settings changed.
   */
  interrupted: { item: string; marketplace: string; reason: string } | null
  /**
   * What became of the search that was *running* when the change landed.
   *
   * `applied` are the settings it took into the search it was already doing —
   * filters read once per listing, so the very next listing is judged by them.
   * `deferred` are the ones it could not: they went into the URL it is paging
   * through, and no amount of wishing changes a request already made. Naming
   * them is the point. A tick next to a setting that is not in force is the one
   * thing this whole display exists to prevent.
   */
  live: { item: string; marketplace: string; applied: string[]; deferred: string[] } | null
}

/** Saved configuration versus the one the scraper actually loaded. */
export interface ConfigSync {
  status: 'current' | 'stale' | 'unknown'
  /** Hash of the config files as they are on disk now. */
  saved_version: string | null
  /** Hash of the files as they were when the monitor read them. */
  loaded_version: string | null
  /** Modification time of the newest config file, in epoch seconds. */
  saved_at: number | null
  loaded_at: string | null
  /** The last change taken up while running, or null if there has been none. */
  applied: AppliedChange | null
}

/** One (product, platform) pair as the scraper holds it. */
export interface ScraperSearch {
  item: string
  marketplace: string
  market_type: string | null
  enabled: boolean
  search_phrases: string[]
  /** The search's options with every default applied, secrets masked. */
  options: Record<string, unknown>
  /** True when this exact pair is being searched right now. */
  running: boolean
  started_at?: string | null
  last_started_at?: string | null
  last_finished_at?: string | null
  /**
   * How its last run ended.
   *
   * `superseded` is not a failure: the search was dropped part-way because the
   * user replaced the configuration under it, which is the monitor doing what
   * it was asked.
   */
  last_outcome?: 'finished' | 'cancelled' | 'failed' | 'superseded' | 'stopped' | null
  /** How many new listings its last run turned up. */
  last_found?: number | null
  next_run?: string | null
  /**
   * Its slot has passed and it is waiting its turn, not running late.
   *
   * The scheduler holds a timestamp for every search whether or not anything
   * can run right now, so a search queued behind a long one carries a
   * `next_run` in the past. Rendering that timestamp as a time would produce
   * "próxima ejecución: hace ocho minutos", which is not a thing that can be
   * true — so the monitor says which of the two it is and the screen says
   * "en cuanto le toque".
   */
  due_now?: boolean
  /**
   * Deleted from the config while it was running.
   *
   * Shown until it ends, because it *is* still running: hiding it would claim
   * the scraper had already stopped.
   */
  removed?: boolean
}

/** When a round of re-checks happens, as the monitor resolved it. */
export interface ReviewScheduleState {
  /**
   * `fixed`, `random`, `times`, or `default` when the config says nothing and
   * these are the monitor's own numbers rather than a setting anyone made.
   */
  mode: 'fixed' | 'random' | 'times' | 'default'
  /** Seconds. The fixed interval, or the floor of the random range. */
  interval: number | null
  max_interval: number | null
  start_at: string[]
  /** Listings one round re-checks. */
  batch: number
  default: boolean
}

/** How the re-checking of stored listings is going. */
export interface UpdatesState {
  /** Null before the first config load. False when no platform can be read. */
  enabled: boolean | null
  /** Whether re-checks get a browser of their own and run alongside searching. */
  parallel: boolean
  /** How stale a listing has to be, in seconds. */
  interval: number | null
  running: boolean
  marketplaces: string[]
  /** Stored listings overdue for a re-check when the queue was last built. */
  pending: number | null
  current: { marketplace: string; listing_id: string; since: string } | null
  last: {
    at: string
    checked: number
    updated: number
    removed: number
    failed: number
    skipped: number
    pending: number
  } | null
  started_at: string | null
  /**
   * When the next round is due, as the monitor planned it.
   *
   * Drawn once when a round ends and stored, not computed on request: a random
   * interval asked twice gives two answers, and a "next review" that moves
   * every time the page refreshes is worse than none at all. Null when nothing
   * is scheduled.
   */
  next_run?: string | null
  /** When a round last actually ran — distinct from what that round found. */
  last_run?: string | null
  /** Listings per round, as configured. */
  batch?: number | null
  /** The schedule deciding the next round. Absent on an older monitor. */
  schedule?: ReviewScheduleState | null
  /** Which lane the review runs on: `updates` when it has one of its own. */
  lane?: string | null
}

export interface ScraperState {
  phase: PhaseState
  phases: Phase[]
  pause: PauseState
  /**
   * Stopped, paused or running, as the monitor says it.
   *
   * The same three-way answer `/api/status` carries. Needed here because the
   * *phase* cannot tell "Pausar" from "Detener": `pause.py` keeps one switch,
   * so both come out as the phase `paused`.
   */
  run_state?: 'running' | 'paused' | 'stopped'
  scraping: ScrapingState
  config: ConfigSync & {
    files: string[]
    /** Why the saved version could not be read, when it could not. */
    error: string | null
    /** The resolved configuration the scraper is running, secrets masked. */
    effective: Record<string, unknown> | null
  }
  searches: ScraperSearch[]
  /** Distinct products the scraper will search. Zero is a valid answer. */
  search_count: number
  active_count: number
  updates: UpdatesState
}

export async function fetchScraperState(signal?: AbortSignal): Promise<ScraperState> {
  return request<ScraperState>('/api/scraper/state', { signal })
}

/** One line of the monitor's log, as the server's ring buffer holds it. */
export interface LogRecord {
  id: number
  /** Epoch seconds, float. */
  time: number
  /** `HH:MM:SS` in the monitor's own timezone, already formatted. */
  iso_time: string
  level: string
  levelno: number
  logger: string
  message: string
  location: string
  /** The structured payload of an `aimm_event` log call, when there was one. */
  extra?: Record<string, unknown>
  exc_text?: string | null
}

export interface LogSnapshot {
  records: LogRecord[]
  /** How many records the server's ring buffer holds at most. */
  capacity: number
}

export async function fetchLogs(
  options: { limit?: number; level?: string; signal?: AbortSignal } = {},
): Promise<LogSnapshot> {
  const { limit = 500, level = 'DEBUG', signal } = options
  const query = `limit=${limit}&level=${encodeURIComponent(level)}`
  return request<LogSnapshot>(`/api/logs?${query}`, { signal })
}

/**
 * Where the log stream lives.
 *
 * Same origin as the page, so it follows the dev proxy without being told
 * about it; `ws:` or `wss:` to match how the page itself was loaded.
 */
export function logStreamUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws/stream`
}
