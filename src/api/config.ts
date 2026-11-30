// Config file and monitor-control endpoints.
//
// The monitor's config lives in one TOML file (`~/.ai-marketplace-monitor/
// config.toml`). The API hands it over as raw text plus a scan of its sections
// with their parsed fields, and takes it back as raw text: there is no
// per-field endpoint, so editing means splicing the text and PUTting the whole
// file. The server validates what it receives with the real config loader, so a
// bad edit is rejected with the loader's own message instead of being written.

import { ApiError, request } from './client'
import { demoDownload } from '../demo/server'
import type { ConfigSync, PhaseState } from './scraper'
import type { Analysis } from '../lib/trackers'

/** One `[section.name]` header found in the file. */
export interface ConfigSection {
  /** Full name, e.g. `item.playstation 5`. */
  name: string
  /** Part before the first dot, e.g. `item`. */
  prefix: string
  /** Part after the first dot, e.g. `playstation 5`. Empty when there is none. */
  suffix: string
  /** 0-based line of the `[header]`. */
  line_start: number
  /** Exclusive upper bound: the next header, or the line count. */
  line_end: number
  /** The section's key/value pairs, as parsed by tomllib. */
  fields: Record<string, unknown>
}

export interface ConfigFile {
  /** The file's text, with secrets replaced by `mask_token`. */
  content: string
  /** Modification time; sent back on write to detect a concurrent edit. */
  mtime: number
  has_masked_secrets: boolean
  /** The placeholder standing in for secrets, e.g. `<REDACTED>`. */
  mask_token: string
  sections: ConfigSection[]
}

/**
 * The three states the monitor can be in, as the monitor itself reports them.
 *
 * `paused` and `stopped` are both "held back" and are not the same thing: a
 * pause left the search under way to finish and is undone by resuming, while a
 * stop cut it off and closed the browsers and is undone by starting again.
 * Telling them apart is the whole reason this is reported rather than inferred:
 * from two booleans the interface used to offer "Iniciar" and "Reanudar" side
 * by side after either one, which is two answers to a question with one.
 */
export type RunState = 'running' | 'paused' | 'stopped'

export interface MonitorStatus {
  config_files: { id: string; path: string; name: string; mtime: number; size: number }[]
  urls: string[]
  auth_mode: string
  open: boolean
  paused: boolean
  /** Absent on a monitor older than this field; derive from `pause` then. */
  run_state?: RunState
  pause: PauseState
  scraping: ScrapingState
  /** What the scraping loop is doing at the coarsest grain, and since when. */
  phase: PhaseState
  /**
   * Whether the scraper has taken up the configuration that is on disk.
   *
   * Carried on the cheap poll every screen already makes, because "your change
   * has not reached the scraper yet" is worth saying wherever the user is
   * looking. The detail behind it lives on `/api/scraper/state`.
   */
  config_sync: ConfigSync
  vnc_enabled: boolean
  /**
   * Which build of the monitor is answering.
   *
   * Absent on a monitor older than this field — an image built before it was
   * added answers the same poll without it, and that is a fact worth showing
   * rather than papering over. See `lib/version.ts`.
   */
  version?: MonitorVersion
}

/** The monitor's own version, and how much the number is worth. */
export interface MonitorVersion {
  value: string
  /**
   * `tag` is the git tag the image was built from — the released version.
   * `package` is what the installed package metadata says, which in this fork
   * still tracks upstream and is therefore *not* the released version.
   */
  source: 'tag' | 'package'
}

export interface PauseState {
  paused: boolean
  /** ISO timestamp of when the pause started, or null when running. */
  since: string | null
  /**
   * Whether the pause also asked the running search to stop.
   *
   * A plain pause only holds back what has not started; a forced one abandons
   * the search under way and closes the browser.
   */
  force: boolean
}

/** One job under way, on one lane. */
export interface LaneJob {
  /** `main`, `updates`, or a marketplace section name. */
  lane: string
  item: string
  marketplace: string
  started_at: string
}

/** What the monitor's scraping loop is doing right now. */
export interface ScrapingState {
  running: boolean
  /**
   * The one job worth naming in a one-line summary.
   *
   * The main lane's when it has one, so a monitor doing what it has always done
   * reports what it has always reported. `lanes` is the whole answer.
   */
  current: LaneJob | null
  /**
   * Every job under way, one entry per lane.
   *
   * More than one only when the platforms are set to search in parallel, or the
   * review of stored listings has a browser of its own. Absent on a monitor
   * that predates lanes, hence the optional.
   */
  lanes?: LaneJob[]
  last: {
    item: string
    marketplace: string
    started_at: string
    finished_at: string
    outcome: 'finished' | 'cancelled' | 'failed'
  } | null
  run_requested: { requested_at: string; reason: string } | null
  /** A stop was asked for and the scraping loop has not acted on it yet. */
  cancelling: boolean
  /**
   * What that stop will leave standing, while one is pending.
   *
   * `pause` keeps every browser and tab open; `stop` closes them. Both cut the
   * running search off at the next checkpoint — the difference is only what
   * survives, which is what makes one of them resumable. Null when nothing is
   * being stopped.
   */
  cancel_mode?: 'pause' | 'stop' | null
  /**
   * Searches told to end early, which the loop has not reached yet.
   *
   * `marketplace` is null when the whole product was stopped rather than one
   * of its platforms. Shown so a button that takes a few seconds to land does
   * not look like a button that did nothing.
   */
  stops?: { item: string; marketplace: string | null; scope: 'search' | 'platform'; at: string }[]
  /** The product picked to run next, jumping the queue. Null for the usual order. */
  next_search?: { item: string; reason: string; at: string } | null
  /**
   * Marketplaces the monitor is deliberately leaving alone, by section name.
   *
   * A site that answers with a sign-in wall instead of the page asked for gets
   * a cooldown, growing with each refusal. Both the search and the listing
   * refresher read the same one, so neither keeps knocking.
   */
  blocked: Record<
    string,
    {
      reason: string
      seconds_left: number
      seconds: number
      strikes: number
      until_iso: string
      since: string
    }
  >
}

/** The answer to `POST /api/monitor/run`. */
export interface RunResult {
  ok: boolean
  accepted: boolean
  status: 'requested' | 'already_requested' | 'already_running'
  paused: boolean
  scraping: ScrapingState
}

export async function fetchConfigFile(signal?: AbortSignal): Promise<ConfigFile> {
  return request<ConfigFile>('/api/config/file/primary', { signal })
}

export interface SaveResult {
  ok: boolean
  mtime: number
  /** The config loader's complaint when the file was rejected. */
  error?: string
  /** True when someone else wrote the file since it was read. */
  conflict?: boolean
}

/**
 * Write the whole config file back.
 *
 * A rejected write (invalid config) answers 400 and a concurrent edit answers
 * 409, both with a JSON body — neither is an exception here, because both are
 * things the form has to show inline rather than treat as a broken request.
 */
export async function saveConfigFile(content: string, baseMtime: number): Promise<SaveResult> {
  try {
    const body = await request<{ ok: boolean; mtime: number }>('/api/config/file/primary', {
      method: 'PUT',
      json: { content, base_mtime: baseMtime },
    })
    return { ok: true, mtime: body.mtime }
  } catch (error) {
    if (error instanceof ApiError && (error.status === 400 || error.status === 409)) {
      const payload = error.payload as { error?: string; mtime?: number } | undefined
      return {
        ok: false,
        mtime: payload?.mtime ?? baseMtime,
        error: payload?.error ?? error.message,
        conflict: error.status === 409,
      }
    }
    throw error
  }
}

export async function fetchStatus(signal?: AbortSignal): Promise<MonitorStatus> {
  return request<MonitorStatus>('/api/status', { signal })
}

/**
 * Move the pause switch.
 *
 * `force` is the difference between "stop starting new searches" and "stop the
 * one you are running". The forced stop is a request the monitor picks up at
 * its next checkpoint — Playwright belongs to the scraping thread, so the
 * server cannot close a browser from a request handler — which is why the
 * answer carries `scraping` for the caller to watch.
 */
export async function setPaused(
  paused: boolean,
  force = false,
): Promise<PauseState & { run_state?: RunState }> {
  return request<PauseState & { run_state?: RunState }>('/api/monitor/pause', {
    method: 'POST',
    json: { paused, force },
  })
}

/**
 * Search everything now, whatever the schedule says.
 *
 * Refused (`accepted: false`) while a search is already running rather than
 * queued behind it: a second full pass on top of the first is exactly the kind
 * of concurrent traffic the monitor exists to avoid.
 */
export async function forceRun(): Promise<RunResult> {
  return request<RunResult>('/api/monitor/run', { method: 'POST' })
}

/**
 * End one search early and let the scraper carry on with the next.
 *
 * With `marketplace`, only that platform of that product stops. Without it,
 * the product is done for this pass — including the platforms it has not
 * started yet, which is the difference between stopping a search and stopping
 * whichever page happens to be open.
 *
 * Nothing is closed and nothing else is touched: this is not a pause, and the
 * loop is behaving perfectly. Like every control here it is a request the
 * scraping thread picks up at its next checkpoint, so `scraping` comes back
 * for the caller to watch.
 */
export async function stopSearch(
  item: string,
  marketplace?: string | null,
): Promise<{ ok: boolean; scraping: ScrapingState }> {
  return request<{ ok: boolean; scraping: ScrapingState }>('/api/scraper/search/stop', {
    method: 'POST',
    json: { item, marketplace: marketplace ?? null },
  })
}

/**
 * What "ejecutar ahora" answers with: what was promoted, and what it ended.
 *
 * `stopped` is empty when nothing was running, which is the difference between
 * "empieza ahora" and "termina esa y empieza la tuya" — the only two things the
 * button can honestly say. `paused` is here because this does not release the
 * pause switch: a paused monitor told to search would be obeying two
 * contradictory instructions.
 */
export interface RunNowResult {
  ok: boolean
  next_search: { item: string } | null
  stopped: { item: string; marketplace: string | null }[]
  paused: boolean
  scraping: ScrapingState
}

/**
 * Search one product now, ending whatever is running to get to it.
 *
 * The two requests below sent together, because that pair is what "ahora"
 * means: the promotion says what runs next, and the stop is what makes "next"
 * arrive in seconds instead of at the end of the pass. What it ends finishes
 * the way the stop button ends a search — as if it had run out, browser kept,
 * queue continued — so this is not a cancellation and the scraper stays in the
 * state it was in.
 */
export async function runSearchNow(item: string): Promise<RunNowResult> {
  return request<RunNowResult>('/api/scraper/search/run', {
    method: 'POST',
    json: { item },
  })
}

/**
 * Put one product at the head of the queue. `null` hands the order back.
 *
 * Deliberately does not touch the search under way: the promise is the *next*
 * one, and cutting off the current search is the other button.
 */
export async function setNextSearch(
  item: string | null,
): Promise<{ ok: boolean; scraping: ScrapingState }> {
  return request<{ ok: boolean; scraping: ScrapingState }>('/api/scraper/search/next', {
    method: 'POST',
    json: { item },
  })
}

/**
 * What is stored for one marketplace — never what it contains.
 *
 * Counts, domains and dates only. A cookie value *is* the session, so the
 * server has no way to read one back out and neither does this.
 */
export interface SessionInfo {
  saved: boolean
  /**
   * Whether the config carries a username and password for this platform.
   *
   * The other way in: Facebook can still sign itself in from credentials, so a
   * platform with those is not "without a session" in the sense that matters.
   * Absent on an older monitor, which is read as false.
   */
  credentials?: boolean
  cookies: number
  domains: string[]
  /** When the session was last written. */
  saved_at: string | null
  /** The furthest-out cookie expiry; a date in the past explains a lot. */
  expires_at: string | null
  /** `imported` when it came from the user's browser, `browser` when the monitor saved it. */
  source: string | null
  /**
   * Stored but not yet in a browser.
   *
   * The monitor loads it between jobs, or on its next start. This is the
   * difference between "nothing happened" and "it will happen shortly", which
   * is otherwise invisible.
   */
  pending: boolean
}

export interface ImportResult {
  ok: boolean
  imported: number
  /** Cookies that belonged to some other site and were dropped. */
  ignored: number
  /**
   * Cookies of this site's bot check, dropped on purpose.
   *
   * A different reason from `ignored`, which is why it is a different number:
   * these did come from the right site. They are the browser's own device
   * identity, and the one in an export belongs to the browser it came from —
   * replaying it here would make the identity and the browser disagree. The
   * monitor earns its own on the first page it is served.
   */
  dropped: number
  domains: string[]
  session: SessionInfo
}

export async function fetchSessions(signal?: AbortSignal): Promise<Record<string, SessionInfo>> {
  const body = await request<{ sessions: Record<string, SessionInfo> }>(
    '/api/marketplace/sessions',
    { signal },
  )
  return body.sessions
}

/**
 * Hand a marketplace a session copied from the user's own browser.
 *
 * `cookies` is whatever they pasted: a cookie-manager export, a Playwright
 * storageState, or the bare `Cookie:` header line. The server works out which.
 * It is stored immediately and loaded into the running browser by the monitor
 * between jobs, so a search under way finishes on the session it started with.
 */
export async function importSession(
  marketplace: string,
  cookies: string,
): Promise<ImportResult> {
  return request<ImportResult>(`/api/marketplace/${encodeURIComponent(marketplace)}/session`, {
    method: 'POST',
    json: { cookies },
  })
}

/**
 * Load the stored session into the browser again, without re-pasting it.
 *
 * For a session that is still good but is not in the browser profile: the site
 * logged us out, or the monitor was restarted with a profile that never took
 * the import.
 */
export async function reapplySession(marketplace: string): Promise<{ session: SessionInfo }> {
  return request<{ session: SessionInfo }>(
    `/api/marketplace/${encodeURIComponent(marketplace)}/session/apply`,
    { method: 'POST' },
  )
}

export async function clearSession(marketplace: string): Promise<{ session: SessionInfo }> {
  return request<{ session: SessionInfo }>(
    `/api/marketplace/${encodeURIComponent(marketplace)}/session`,
    { method: 'DELETE' },
  )
}

/** Where the browser should go to download one group as a spreadsheet. */
export function groupCsvUrl(item: string): string {
  if (import.meta.env.VITE_DEMO) return demoDownload('csv', item)
  return `/api/listings/export.csv?item=${encodeURIComponent(item)}`
}

/**
 * Wake the monitor: the server touches the config file, its watcher cuts the
 * sleep short, and every scheduled search runs immediately.
 */
export async function runNow(): Promise<{ ok: boolean; message?: string }> {
  return request<{ ok: boolean; message?: string }>('/api/monitor/restart', { method: 'POST' })
}

/**
 * Leer una página de producto y decir qué se encontró en ella.
 *
 * El paso "analizar página", antes de escribir nada en la configuración. La
 * respuesta nombra la estrategia detrás de **cada campo**, y eso no es un
 * detalle: un título publicado como JSON-LD y uno adivinado desde el `<h1>`
 * valen distinto, y este es el único momento en que se le puede decir a alguien
 * cuál de los dos está mirando.
 *
 * `skip` es lo que manda "reintentar extracción": las estrategias que
 * produjeron el campo que el usuario marcó como incorrecto. Descartarlas hace
 * hablar a la siguiente, en vez de volver a preguntar y recibir lo mismo.
 *
 * El servidor pide la página directamente, no con el navegador del scraper —
 * ese le pertenece al hilo que scrapea. Una página que se arma entera en
 * JavaScript vuelve vacía acá, y eso **no** impide crear el seguimiento: al
 * crearlo, el monitor la lee con el navegador de verdad.
 */
export async function analyzeTrackedPage(
  url: string,
  skip: string[] = [],
): Promise<Analysis> {
  return request<Analysis>('/api/track/analyze', {
    method: 'POST',
    json: { url, skip },
  })
}
