// The monitor, simulated: one in-memory process the demo's fake server reads.
//
// It is a small version of the real loop, not a recording of it. A recording
// would show a search that never finishes differently and buttons that do
// nothing; this has a scheduler that picks the next search, lanes that run
// side by side, a review round that re-reads stored listings and finds price
// drops, a pause switch, a config file whose saves take a moment to land, and
// a log that narrates all of it — the four things the interface exists to show.
//
// Everything is driven by one timer and the wall clock. Time is compressed — a
// search that takes twenty minutes on Facebook takes twenty seconds here — and
// the schedule the screens show is the one this loop will actually keep, so a
// "próxima ejecución en 40 s" is true.

import type { ConfigFile, MonitorStatus, RunNowResult, RunResult, ScrapingState, SessionInfo } from '../api/config'
import type {
  AppliedChange,
  ConfigChange,
  LogFileContent,
  LogFileInfo,
  LogFileList,
  LogRecord,
  PhaseState,
  ResourceState,
  ScraperSearch,
  ScraperState,
  UpdatesState,
} from '../api/scraper'
import type { DeleteResponse, ListingRecord, SyncResponse } from '../api/types'
import type { Analysis } from '../lib/trackers'
import { TRACKED_PAGES, clp, placeholderImage } from './catalog'
import type { DemoConfig, Fields } from './configFile'
import { ALL_PLATFORMS, asList, platformsOf, readDemoConfig, scanSections, validateDemoConfig } from './configFile'
import type { Random } from './random'
import { hashText, seeded } from './random'
import { DEMO_USER, SEED_CONFIG, iso, makeListing, makeTracked, productFor, seedListings } from './seed'

const SECOND = 1000
const LOG_CAPACITY = 500
/** A config save reaches the scraper this long after it is written. */
const RELOAD_DELAY = 1800
/** A stop is honoured at the loop's next checkpoint, not instantly. */
const CHECKPOINT_DELAY = 1500
const GAP_BETWEEN_SEARCHES = 18 * SECOND
const REVIEW_EVERY = 75 * SECOND
const REVIEW_STEP = 1800
const BLOCK_SECONDS = 180

type RunState = 'running' | 'paused' | 'stopped'
type Outcome = NonNullable<ScraperSearch['last_outcome']>

interface Step {
  at: number
  run: () => void
}

interface Lane {
  lane: string
  marketplace: string
  startsAt: number
  endsAt: number
  steps: Step[]
  found: number
  /** The platform answered with a captcha wall instead of results. */
  failed: boolean
  done: boolean
}

interface Job {
  item: string
  startedAt: number
  lanes: Lane[]
}

interface SearchMeta {
  last_started_at: string | null
  last_finished_at: string | null
  last_outcome: Outcome | null
  last_found: number | null
}

interface Review {
  running: boolean
  queue: string[]
  done: number
  total: number
  updated: number
  startedAt: number
  stepAt: number
  nextAt: number
  lastRun: number | null
  last: UpdatesState['last']
}

type Listener = (record: LogRecord) => void

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function clock(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function stamp(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock(ms)}`
}

const LEVELS: Record<string, number> = { DEBUG: 10, INFO: 20, WARNING: 30, ERROR: 40 }

function metaKey(item: string, marketplace: string): string {
  return `${item}|${marketplace}`
}

function firstPhrase(fields: Fields, item: string): string {
  return asList(fields.search_phrases)[0] ?? item
}

export class World {
  private random: Random = seeded(Date.now() % 100000)
  private readonly epoch = hashText(String(Date.now())) + hashText('demo-epoch')

  // The config file, and the version of it the scraper has loaded.
  private content = SEED_CONFIG
  private mtime = Date.now() / 1000 - 3 * 3600
  private loadedContent = SEED_CONFIG
  private loadedAt = Date.now() - 3 * 3600_000
  private config: DemoConfig = readDemoConfig(SEED_CONFIG)
  private applied: AppliedChange | null = null
  private appliedSeq = 0
  private reloadAt: number | null = null

  // The scraping loop.
  private runState: RunState = 'running'
  private pauseSince: number | null = null
  private pauseForce = false
  private phase: PhaseState = { name: 'starting', since: iso(Date.now()), detail: 'Starting the monitor.' }
  private job: Job | null = null
  private last: ScrapingState['last'] = null
  private runRequested: ScrapingState['run_requested'] = null
  private nextSearch: ScrapingState['next_search'] = null
  private stops: NonNullable<ScrapingState['stops']> = []
  private cancelAt: number | null = null
  private blocked = new Map<string, { until: number; since: number; strikes: number }>()
  private meta = new Map<string, SearchMeta>()
  private itemNext = new Map<string, number>()
  private nextSearchAt = Date.now() + 6 * SECOND
  private review: Review = {
    running: false,
    queue: [],
    done: 0,
    total: 0,
    updated: 0,
    startedAt: 0,
    stepAt: 0,
    nextAt: Date.now() + 40 * SECOND,
    lastRun: Date.now() - 50 * 60_000,
    last: null,
  }
  private trackerReads = new Map<string, number>()

  // The listing store.
  private records = new Map<string, ListingRecord>()
  private revision = 0

  // The log.
  private logs: LogRecord[] = []
  private logId = 0
  private listeners = new Set<Listener>()
  private fileHistory: string[] = []

  private sessions: Record<string, SessionInfo> = {
    facebook: this.session(true, 7, ['facebook.com']),
    mercadolibre: this.session(true, 22, ['mercadolibre.cl', 'www.mercadolibre.cl']),
    lider: this.session(false, 0, []),
    sodimac: this.session(false, 0, []),
  }

  private timer = 0
  private cpu = 12

  constructor() {
    const now = Date.now()
    for (const record of seedListings(now)) this.records.set(record.key, record)
    this.revision = this.records.size
    this.review.last = { at: iso(now - 50 * 60_000), checked: 10, updated: 2, removed: 0, failed: 0, skipped: 0, pending: 14 }
    this.seedHistory(now)
    this.seedRuns(now)
    this.logStartup()
  }

  start(): void {
    if (this.timer) return
    this.timer = window.setInterval(() => this.tick(), 500)
  }

  // ------------------------------------------------------------------ logs

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private log(level: keyof typeof LEVELS, message: string, extra?: Record<string, unknown>, logger = 'monitor'): void {
    const now = Date.now()
    this.logId += 1
    const record: LogRecord = {
      id: this.logId,
      time: now / 1000,
      iso_time: clock(now),
      level,
      levelno: LEVELS[level],
      logger,
      message: logger === 'monitor' ? ' ' + message : message,
      location: `monitor:${4000 + (hashText(message).charCodeAt(0) % 900)}`,
      ...(extra ? { extra } : {}),
    }
    this.logs.push(record)
    if (this.logs.length > LOG_CAPACITY) this.logs.shift()
    for (const listener of this.listeners) listener(record)
  }

  private logStartup(): void {
    this.log('INFO', 'Backend (monitor) 0.10.2-demo — simulated in the browser, nothing is being scraped.')
    this.log('DEBUG', 'config file /data/config.toml')
    this.log('INFO', 'Successfully launched chromium via patchright (existing profile).', { kind: 'browser_ready', lane: null })
    this.log('INFO', 'Reviewing stored listings in a browser of its own, alongside the searches.', { kind: 'review_lane', started: true })
    for (const [item, entry] of this.config.items) {
      if (platformsOf(entry).length === 0) continue
      this.log('INFO', `Scheduling to search for ${item} ${this.intervalText(entry.fields)}`)
    }
    this.log('INFO', `Searching ${this.parallel() ? 'platforms at the same time' : 'one platform after another'}.`, { kind: 'parallel_pass' })
  }

  /** Every search ran before the page was opened: the monitor has been up for weeks. */
  private seedRuns(now: number): void {
    const random = seeded(7)
    for (const [item, entry] of this.config.items) {
      const ago = random.int(8, 40) * 60_000
      for (const marketplace of platformsOf(entry)) {
        const meta = this.metaOf(item, marketplace)
        meta.last_started_at = iso(now - ago)
        meta.last_finished_at = iso(now - ago + random.int(40, 600) * SECOND)
        meta.last_outcome = 'finished'
        meta.last_found = random.pick([0, 0, 1, 2])
      }
    }
  }

  /** Older lines for the rotated files: what a monitor writes over a day. */
  private seedHistory(now: number): void {
    const random = seeded(42)
    const lines: string[] = []
    let at = now - 26 * 3600_000
    const items = [...this.config.items.keys()]
    while (at < now - 3600_000) {
      const item = random.pick(items)
      lines.push(`${stamp(at)} INFO     Searching facebook for ${item}`)
      at += random.int(20, 90) * SECOND
      lines.push(`${stamp(at)} DEBUG    ${random.int(12, 24)} result(s) on the search page for ${item}`)
      if (random.chance(0.3)) {
        at += random.int(5, 20) * SECOND
        lines.push(`${stamp(at)} INFO     1 new listings for ${item} are found.`)
      } else {
        lines.push(`${stamp(at)} INFO     0 new listings for ${item} are found.`)
      }
      if (random.chance(0.05)) {
        lines.push(`${stamp(at)} WARNING  Mercado Libre redirected to captcha instead of serving the page. Leaving it alone for 15 minutes.`)
      }
      at += random.int(8, 30) * 60_000
    }
    this.fileHistory = lines
  }

  // ------------------------------------------------------------------ config

  private parallel(): boolean {
    return this.config.monitor.parallel_marketplaces !== false
  }

  private intervalText(fields: Fields): string {
    const own = fields.search_interval ?? this.config.monitor.search_interval ?? '30m'
    const max = fields.search_interval ? fields.max_search_interval : this.config.monitor.max_search_interval
    return max ? `every ${own} to ${max}` : `every ${own}`
  }

  configFile(): ConfigFile {
    return {
      content: this.content,
      mtime: this.mtime,
      has_masked_secrets: this.content.includes('<REDACTED>'),
      mask_token: '<REDACTED>',
      sections: scanSections(this.content),
    }
  }

  /** PUT /api/config/file/primary: `[status, body]`, the way the server answers. */
  writeConfig(content: string, baseMtime: number | null): [number, Record<string, unknown>] {
    if (baseMtime !== null && Math.abs(baseMtime - this.mtime) > 0.001) {
      return [409, { ok: false, error: 'conflict: the file changed on disk since it was read', mtime: this.mtime }]
    }
    const error = validateDemoConfig(content)
    if (error) return [400, { ok: false, error, mtime: this.mtime }]
    this.content = content
    this.mtime = Math.max(Date.now() / 1000, this.mtime + 0.01)
    this.reloadAt = Date.now() + RELOAD_DELAY
    this.log('INFO', 'Configuration file saved from the web UI.')
    return [200, { ok: true, mtime: this.mtime }]
  }

  private reload(now: number): void {
    const before = this.config
    const after = readDemoConfig(this.content)
    const change = this.diff(before, after)
    this.config = after
    this.loadedContent = this.content
    this.loadedAt = now
    this.reloadAt = null

    let interrupted: AppliedChange['interrupted'] = null
    if (this.job) {
      const hit =
        change.removed.find((pair) => pair.item === this.job?.item) ??
        change.disabled.find((pair) => pair.item === this.job?.item)
      if (hit) {
        interrupted = { item: hit.item, marketplace: hit.marketplace, reason: change.removed.includes(hit) ? 'removed' : 'disabled' }
        this.finishJob(now, 'superseded')
      }
    }
    for (const pair of [...change.added, ...change.enabled, ...change.modified]) {
      // Something new is worth seeing run: queue it soon rather than in an hour.
      this.itemNext.set(pair.item, Math.min(this.itemNext.get(pair.item) ?? Infinity, now + 6 * SECOND))
    }
    for (const [name, fields] of after.trackers) {
      if (!before.trackers.has(name) && fields.enabled !== false) this.trackerReads.set(name, now + 3 * SECOND)
    }

    this.appliedSeq += 1
    this.applied = {
      seq: this.appliedSeq,
      at: iso(now),
      version: hashText(this.content),
      change,
      interrupted,
      live: null,
    }
    const parts = [
      change.added.length && `${change.added.length} added`,
      change.removed.length && `${change.removed.length} removed`,
      change.modified.length && `${change.modified.length} modified`,
      change.schedule && 'schedule',
    ].filter(Boolean)
    this.log('INFO', `Configuration reloaded while running${parts.length ? `: ${parts.join(', ')}` : ''}.`, {
      kind: 'config_applied',
      seq: this.appliedSeq,
    })
  }

  private diff(before: DemoConfig, after: DemoConfig): ConfigChange {
    const pairs = (config: DemoConfig) => {
      const map = new Map<string, { item: string; marketplace: string; on: boolean; text: string }>()
      for (const [item, entry] of config.items) {
        const on = new Set(platformsOf(entry))
        for (const marketplace of ALL_PLATFORMS) {
          const own = entry.platforms.get(marketplace)
          if (!on.has(marketplace) && own === undefined && !['facebook', 'mercadolibre'].includes(marketplace)) continue
          map.set(metaKey(item, marketplace), {
            item,
            marketplace,
            on: on.has(marketplace),
            text: JSON.stringify([entry.fields, own ?? {}]),
          })
        }
      }
      return map
    }
    const old = pairs(before)
    const now = pairs(after)
    const change: ConfigChange = { added: [], removed: [], enabled: [], disabled: [], modified: [], marketplaces: [], schedule: false, general: false }
    for (const [key, entry] of now) {
      const was = old.get(key)
      const pair = { item: entry.item, marketplace: entry.marketplace }
      if (!was) change.added.push(pair)
      else if (was.on && !entry.on) change.disabled.push(pair)
      else if (!was.on && entry.on) change.enabled.push(pair)
      else if (was.text !== entry.text) change.modified.push(pair)
    }
    for (const [key, entry] of old) {
      if (!now.has(key)) change.removed.push({ item: entry.item, marketplace: entry.marketplace })
    }
    change.schedule = JSON.stringify(before.monitor) !== JSON.stringify(after.monitor)
    const general = (config: DemoConfig) =>
      [...config.sectionText].filter(([name]) => !name.startsWith('item.') && name !== 'monitor').join('\n')
    change.general = general(before) !== general(after)
    return change
  }

  // ------------------------------------------------------------------ the loop

  private tick(): void {
    const now = Date.now()
    if (this.reloadAt !== null && now >= this.reloadAt) this.reload(now)
    for (const [name, at] of this.trackerReads) {
      if (now >= at) {
        this.trackerReads.delete(name)
        this.readTracker(name, now)
      }
    }

    if (this.cancelAt !== null && now >= this.cancelAt) {
      this.cancelAt = null
      if (this.job) this.finishJob(now, 'cancelled')
      if (this.review.running) this.endReview(now)
    }

    if (this.runState === 'running') {
      this.applyStops(now)
      if (this.job) this.advanceJob(now)
      else if (this.shouldStartSearch(now)) this.startJob(now)
      if (this.review.running) this.advanceReview(now)
      else if (now >= this.review.nextAt) this.startReview(now)
    }

    this.updatePhase(now)
    this.cpu += (this.targetCpu() - this.cpu) * 0.2 + (this.random.next() - 0.5) * 4
  }

  private updatePhase(now: number): void {
    let next: PhaseState
    if (this.runState !== 'running') {
      next = this.cancelAt !== null
        ? { name: 'pausing', since: this.phase.since, detail: 'Stopping at the next safe point.' }
        : {
            name: 'paused',
            since: this.phase.since,
            detail:
              this.runState === 'stopped'
                ? 'Stopped from the web UI: the browsers were closed.'
                : 'Paused from the web UI: the running search was cut off, and the browsers are still open.',
          }
    } else if (this.job) next = { name: 'searching', since: this.phase.since, detail: this.job.item }
    else if (this.review.running) next = { name: 'updating', since: this.phase.since, detail: 'Reviewing stored listings.' }
    else next = { name: 'idle', since: this.phase.since, detail: 'Waiting for the next scheduled search.' }
    if (next.name !== this.phase.name || next.detail !== this.phase.detail) next.since = iso(now)
    this.phase = next
  }

  private enabledItems(): string[] {
    return [...this.config.items].filter(([, entry]) => platformsOf(entry).length > 0).map(([item]) => item)
  }

  private dueAt(item: string, now: number): number {
    if (!this.itemNext.has(item)) {
      // Spread the first round out, in file order, so the screen shows a queue.
      const index = this.enabledItems().indexOf(item)
      this.itemNext.set(item, now + 6 * SECOND + index * 40 * SECOND)
    }
    return this.itemNext.get(item) ?? now
  }

  private shouldStartSearch(now: number): boolean {
    if (this.enabledItems().length === 0) return false
    if (this.runRequested || this.nextSearch) return true
    return now >= this.nextSearchAt && this.enabledItems().some((item) => this.dueAt(item, now) <= now)
  }

  private pickItem(now: number): string | null {
    const items = this.enabledItems()
    if (this.nextSearch && items.includes(this.nextSearch.item)) return this.nextSearch.item
    if (!items.length) return null
    return items.reduce((best, item) => (this.dueAt(item, now) < this.dueAt(best, now) ? item : best))
  }

  private startJob(now: number): void {
    const item = this.pickItem(now)
    this.nextSearch = null
    if (this.runRequested) {
      for (const name of this.enabledItems()) this.itemNext.set(name, Math.min(this.dueAt(name, now), now))
      this.runRequested = null
    }
    if (!item) return
    const entry = this.config.items.get(item)
    if (!entry) return
    const platforms = platformsOf(entry)
    const job: Job = { item, startedAt: now, lanes: [] }
    let offset = 0
    platforms.forEach((marketplace, index) => {
      const block = this.blocked.get(marketplace)
      if (block && block.until > now) {
        this.log('DEBUG', `${marketplace} is being left alone for ${Math.round((block.until - now) / 1000)} more seconds; skipping it for ${item}.`)
        return
      }
      const startsAt = now + (this.parallel() ? index * 700 : offset)
      const lane = this.planLane(item, entry.fields, marketplace, startsAt, this.parallel() && index > 0 ? marketplace : 'main')
      offset = lane.endsAt - now + 600
      job.lanes.push(lane)
      const meta = this.metaOf(item, marketplace)
      meta.last_started_at = iso(startsAt)
    })
    if (!job.lanes.length) {
      this.itemNext.set(item, now + 60 * SECOND)
      return
    }
    if (platforms.length > 1 && this.parallel()) {
      this.log('INFO', `Searching ${job.lanes.map((lane) => lane.marketplace).join(', ')} at the same time.`, {
        kind: 'parallel_pass',
        marketplaces: job.lanes.map((lane) => lane.marketplace),
      })
    }
    this.job = job
  }

  private metaOf(item: string, marketplace: string): SearchMeta {
    const key = metaKey(item, marketplace)
    let meta = this.meta.get(key)
    if (!meta) {
      meta = { last_started_at: null, last_finished_at: null, last_outcome: null, last_found: null }
      this.meta.set(key, meta)
    }
    return meta
  }

  /** One platform of one search: what it will log, and when. */
  private planLane(item: string, fields: Fields, marketplace: string, startsAt: number, laneName: string): Lane {
    const random = this.random
    const phrase = firstPhrase(fields, item)
    const steps: Step[] = []
    let at = startsAt
    const lane: Lane = { lane: laneName, marketplace, startsAt, endsAt: 0, steps, found: 0, failed: false, done: false }
    const step = (delay: number, run: () => void) => {
      at += delay
      steps.push({ at, run })
    }

    step(0, () => {
      if (marketplace === 'facebook') {
        const region = asList(this.config.items.get(item)?.platforms.get('facebook')?.search_region)[0]
        this.log('INFO', `Searching facebook for ${phrase}${region ? ` in region ${region}` : ''} with radius=40`)
        this.log('DEBUG', `Navigating to https://www.facebook.com/marketplace/search?query=${encodeURIComponent(phrase)}`)
      } else if (marketplace === 'mercadolibre') {
        this.log('DEBUG', `Navigating to https://listado.mercadolibre.cl/${phrase.replace(/\s+/g, '-')}_NoIndex_True`)
      } else {
        this.log('INFO', `Searching ${marketplace} for ${phrase}`)
        this.log('DEBUG', `Reading ${marketplace} results from __NEXT_DATA__ (page 1)`)
      }
    })

    if (marketplace === 'mercadolibre' && random.chance(0.12)) {
      step(2500, () => {
        lane.failed = true
        const previous = this.blocked.get(marketplace)
        const strikes = (previous?.strikes ?? 0) + 1
        this.blocked.set(marketplace, { until: Date.now() + BLOCK_SECONDS * SECOND, since: Date.now(), strikes })
        this.log('WARNING', `Mercado Libre redirected to captcha instead of serving the page. Leaving it alone for ${BLOCK_SECONDS / 60} minutes.`, {
          kind: 'marketplace_blocked',
          marketplace,
          reason: 'redirected to captcha',
          seconds: BLOCK_SECONDS,
          strikes,
        })
      })
      lane.endsAt = at + 500
      return lane
    }

    const results = random.int(12, 24)
    step(2200, () => this.log('DEBUG', `${results} result(s) on the search page for ${phrase}`))

    const stored = [...this.records.values()].filter(
      (record) => !record.deleted && record.items.includes(item) && record.marketplace === marketplace,
    ).length
    const crowded = stored > 45
    const fresh = crowded ? (random.chance(0.3) ? 1 : 0) : random.pick([0, 0, 1, 1, 1, 2])
    for (let index = 0; index < fresh; index += 1) {
      const matched = !random.chance(0.15) || productFor(item).rejected.length === 0
      step(random.int(2500, 4500), () => this.discover(item, marketplace, matched, lane))
    }
    step(random.int(1500, 3000), () => {
      const known = [...this.records.values()].find((record) => record.items.includes(item) && record.marketplace === marketplace && !record.deleted)
      if (known) this.log('DEBUG', `${known.title} is already stored; the review keeps it up to date.`)
    })
    step(random.int(1500, 3000), () => {
      this.log('INFO', `${lane.found} new listings for ${item} are found.`, {
        kind: 'search_summary',
        item,
        marketplace,
        new_count: lane.found,
        interrupted: false,
      })
    })
    lane.endsAt = at + 400
    return lane
  }

  private discover(item: string, marketplace: string, matched: boolean, lane: Lane): void {
    const now = Date.now()
    const entry = this.config.items.get(item)
    const ai = asList(entry?.fields.ai).length > 0
    const record = makeListing(this.random, { item, marketplace, at: now, now, matched, ai })
    record.seen_count = 1
    record.notified = {}
    this.log('INFO', `Parsing ${record.title}`)
    if (!matched) {
      const antikeyword = asList(entry?.fields.antikeywords).find((word) => record.title.toLowerCase().includes(word))
      this.log('DEBUG', antikeyword
        ? `Excluding "${record.title}" without notifying: antikeyword "${antikeyword}" in the title.`
        : `Excluding "${record.title}" without notifying: ${record.price} matches an excluded price pattern.`)
    } else {
      this.log('DEBUG', `New item "${record.title}" from ${record.post_url} is sold by "${record.seller}"`)
      if (record.rating) {
        this.log('INFO', `AI claude rates "${record.title}" ${record.rating.score}/5 — ${record.rating.conclusion}.`)
      } else {
        this.log('INFO', `No AI available to evaluate ${record.title}.`)
      }
      const users = asList(entry?.fields.notify)
      if (users.length && this.config.monitor.notify_new !== false) {
        record.notified = Object.fromEntries(users.map((user) => [user, iso(now)]))
        this.log('INFO', `Sent a notification about "${record.title}" to ${users.join(', ')} via telegram.`, { kind: 'notification_sent', reason: 'new' })
      }
      lane.found += 1
    }
    this.store(record)
  }

  private store(record: ListingRecord): void {
    this.revision += 1
    record.rev = this.revision
    this.records.set(record.key, record)
  }

  private advanceJob(now: number): void {
    const job = this.job
    if (!job) return
    for (const lane of job.lanes) {
      if (lane.done) continue
      while (lane.steps.length && lane.steps[0].at <= now) lane.steps.shift()?.run()
      if (now >= lane.endsAt && !lane.steps.length) this.endLane(job, lane, now, 'finished')
    }
    if (job.lanes.every((lane) => lane.done)) this.finishJob(now, 'finished')
  }

  private endLane(job: Job, lane: Lane, now: number, outcome: Outcome): void {
    lane.done = true
    lane.steps = []
    const meta = this.metaOf(job.item, lane.marketplace)
    meta.last_finished_at = iso(now)
    meta.last_outcome = lane.failed && outcome === 'finished' ? 'failed' : outcome
    meta.last_found = lane.found
  }

  private finishJob(now: number, outcome: Outcome): void {
    const job = this.job
    if (!job) return
    for (const lane of job.lanes) if (!lane.done) this.endLane(job, lane, now, outcome)
    const marketplace = job.lanes[0]?.marketplace ?? ''
    this.last = {
      item: job.item,
      marketplace,
      started_at: iso(job.startedAt),
      finished_at: iso(now),
      outcome: outcome === 'finished' ? 'finished' : outcome === 'failed' ? 'failed' : 'cancelled',
    }
    if (outcome !== 'finished') {
      this.log('INFO', `Search for ${job.item} ended early (${outcome}).`, { kind: 'search_ended', item: job.item, outcome })
    }
    this.job = null
    this.stops = this.stops.filter((stop) => stop.item !== job.item)
    const items = Math.max(1, this.enabledItems().length)
    this.itemNext.set(job.item, now + items * 35 * SECOND + this.random.int(0, 20) * SECOND)
    this.nextSearchAt = now + GAP_BETWEEN_SEARCHES
  }

  private applyStops(now: number): void {
    const job = this.job
    if (!job) return
    for (const stop of [...this.stops]) {
      if (now - Date.parse(stop.at) < CHECKPOINT_DELAY) continue
      if (stop.item !== job.item) {
        this.stops = this.stops.filter((entry) => entry !== stop)
        continue
      }
      this.stops = this.stops.filter((entry) => entry !== stop)
      if (stop.marketplace) {
        const lane = job.lanes.find((entry) => entry.marketplace === stop.marketplace && !entry.done)
        if (lane) {
          this.log('INFO', `Stopped ${job.item} on ${stop.marketplace} as asked from the web UI.`, { kind: 'search_stopped', item: job.item, marketplace: stop.marketplace })
          this.endLane(job, lane, now, 'stopped')
        }
        if (job.lanes.every((lane) => lane.done)) this.finishJob(now, 'stopped')
      } else {
        this.log('INFO', `Stopped ${job.item} as asked from the web UI.`, { kind: 'search_stopped', item: job.item })
        this.finishJob(now, 'stopped')
      }
    }
  }

  // ------------------------------------------------------------------ review

  private reviewBatch(): number {
    const value = this.config.monitor.listing_review_batch
    return typeof value === 'number' && value > 0 ? Math.min(value, 25) : 10
  }

  private startReview(now: number): void {
    const queue = [...this.records.values()]
      .filter((record) => !record.deleted && record.matched)
      .sort((a, b) => a.last_seen.localeCompare(b.last_seen))
      .slice(0, this.reviewBatch())
      .map((record) => record.key)
    if (!queue.length) {
      this.review.nextAt = now + REVIEW_EVERY
      return
    }
    Object.assign(this.review, { running: true, queue, done: 0, total: queue.length, updated: 0, startedAt: now, stepAt: now + REVIEW_STEP })
    this.log('INFO', `Reviewing ${queue.length} stored listings that are due for a re-check.`, { kind: 'review_started', total: queue.length })
  }

  private advanceReview(now: number): void {
    const review = this.review
    if (now < review.stepAt) return
    const key = review.queue.shift()
    review.stepAt = now + REVIEW_STEP
    if (key) {
      const record = this.records.get(key)
      if (record && !record.deleted) this.recheck(record, now)
      review.done += 1
    }
    if (!review.queue.length) this.endReview(now)
  }

  private recheck(record: ListingRecord, now: number): void {
    const updated: ListingRecord = { ...record, last_seen: iso(now), seen_count: record.seen_count + 1 }
    this.log('DEBUG', `Navigating to ${record.post_url}`)
    if (this.random.chance(0.25)) {
      const from = record.price
      const value = Number(from.replace(/\D/g, ''))
      const drop = this.random.chance(0.8)
      const step = record.marketplace === 'facebook' ? 5000 : 10
      const market = productFor(record.items[0]).markets[record.marketplace]
      const floor = market ? market.min * 0.85 : step
      const next = Math.max(floor, Math.round((value * (drop ? 1 - this.random.int(4, 12) / 100 : 1 + this.random.int(3, 7) / 100)) / step) * step)
      const to = clp(Math.round(next / step) * step)
      if (to === from) {
        this.store(updated)
        return
      }
      updated.price = to
      updated.price_points = [...record.price_points, { ts: iso(now), price: to }]
      updated.history = [...record.history, { ts: iso(now), changes: { price: { from, to } } }]
      this.log('INFO', `${record.title} changed price: ${from} to ${to}.`, {
        kind: 'listing_price_change',
        listing_id: record.id,
        marketplace: record.marketplace,
        item: record.items[0],
        price_from: from,
        price_to: to,
      })
      if (drop && this.config.monitor.notify_price_drop !== false) {
        const users = Object.keys(record.notified).length ? Object.keys(record.notified) : [DEMO_USER]
        updated.notified = { ...record.notified, ...Object.fromEntries(users.map((user) => [user, iso(now)])) }
        this.log('INFO', `Price drop on "${record.title}" (${from} → ${to}) sent to ${users.join(', ')}.`, { kind: 'notification_sent', reason: 'price_drop' })
      }
      this.review.updated += 1
    }
    this.store(updated)
  }

  private endReview(now: number): void {
    const review = this.review
    const pending = [...this.records.values()].filter((record) => !record.deleted && record.matched).length
    review.last = {
      at: iso(now),
      checked: review.done,
      updated: review.updated,
      removed: 0,
      failed: 0,
      skipped: 0,
      pending: Math.max(0, Math.round(pending / 6) - review.done),
    }
    review.running = false
    review.queue = []
    review.lastRun = now
    review.nextAt = now + REVIEW_EVERY + this.random.int(0, 15) * SECOND
    this.log('INFO', `Review finished: ${review.done} checked, ${review.updated} updated.`, { kind: 'review_finished' })
  }

  private readTracker(name: string, now: number): void {
    const fields = this.config.trackers.get(name)
    if (!fields || typeof fields.url !== 'string') return
    this.log('INFO', `Reading tracked page ${fields.url} once, in a browser of its own.`)
    const record = makeTracked(this.random, name, fields.url, now, now)
    if (this.records.get(record.key)?.deleted) return
    record.seen_count = 1
    record.notified = {}
    this.store(record)
    this.log('INFO', `Tracked page "${record.title}" stored at ${record.price}; the review keeps it up to date from now on.`)
  }

  // ------------------------------------------------------------------ controls

  setPaused(paused: boolean, force: boolean): ReturnType<World['pauseState']> & { run_state: RunState; scraping: ScrapingState } {
    const now = Date.now()
    if (paused) {
      this.runState = force ? 'stopped' : 'paused'
      this.pauseSince = now
      this.pauseForce = force
      if (this.job || this.review.running) this.cancelAt = now + CHECKPOINT_DELAY
      this.log('INFO', force
        ? 'Stopping from the web UI: the search under way is cut off and the browsers are closed.'
        : 'Searching is paused from the web UI. The search under way was stopped; the browsers are left open so resuming does not have to sign in again.', { kind: 'scraping_paused', paused: true, force })
    } else {
      const wasStopped = this.runState === 'stopped'
      this.runState = 'running'
      this.pauseSince = null
      this.pauseForce = false
      this.nextSearchAt = Math.min(this.nextSearchAt, now + 3 * SECOND)
      if (wasStopped) this.log('INFO', 'Successfully launched chromium via patchright (existing profile).', { kind: 'browser_ready' })
      this.log('INFO', 'Resumed — searching again.', { kind: 'scraping_paused', paused: false })
    }
    this.updatePhase(now)
    return { ...this.pauseState(), run_state: this.runState, scraping: this.scraping() }
  }

  forceRun(): RunResult {
    const now = Date.now()
    if (this.job) {
      return { ok: true, accepted: false, status: 'already_running', paused: this.runState !== 'running', scraping: this.scraping() }
    }
    const already = this.runRequested !== null
    this.runRequested = { requested_at: iso(now), reason: 'web UI' }
    this.nextSearchAt = now
    return { ok: true, accepted: !already, status: already ? 'already_requested' : 'requested', paused: this.runState !== 'running', scraping: this.scraping() }
  }

  stopSearch(item: string, marketplace: string | null): { ok: boolean; scraping: ScrapingState } {
    this.stops.push({ item, marketplace, scope: marketplace ? 'platform' : 'search', at: iso(Date.now()) })
    return { ok: true, scraping: this.scraping() }
  }

  setNext(item: string | null): { ok: boolean; scraping: ScrapingState } {
    this.nextSearch = item ? { item, reason: 'web UI', at: iso(Date.now()) } : null
    return { ok: true, scraping: this.scraping() }
  }

  runNow(item: string): RunNowResult {
    const stopped: RunNowResult['stopped'] = []
    if (this.job && this.job.item !== item) {
      stopped.push({ item: this.job.item, marketplace: null })
      this.stopSearch(this.job.item, null)
    }
    this.setNext(item)
    return {
      ok: true,
      next_search: { item },
      stopped,
      paused: this.runState !== 'running',
      scraping: this.scraping(),
    }
  }

  // ------------------------------------------------------------------ reads

  private pauseState() {
    return {
      paused: this.runState !== 'running',
      since: this.pauseSince === null ? null : iso(this.pauseSince),
      force: this.pauseForce,
    }
  }

  private scraping(): ScrapingState {
    const now = Date.now()
    const lanes = (this.job?.lanes ?? [])
      .filter((lane) => !lane.done && lane.startsAt <= now)
      .map((lane) => ({ lane: lane.lane, item: this.job?.item ?? '', marketplace: lane.marketplace, started_at: iso(lane.startsAt) }))
    if (this.review.running) {
      lanes.push({ lane: 'updates', item: '', marketplace: 'updates', started_at: iso(this.review.startedAt) })
    }
    const blocked: ScrapingState['blocked'] = {}
    for (const [marketplace, block] of this.blocked) {
      if (block.until <= now) continue
      blocked[marketplace] = {
        reason: 'redirected to captcha',
        seconds_left: (block.until - now) / 1000,
        seconds: BLOCK_SECONDS,
        strikes: block.strikes,
        until_iso: iso(block.until),
        since: iso(block.since),
      }
    }
    return {
      running: this.job !== null,
      current: lanes.find((lane) => lane.lane === 'main') ?? lanes.find((lane) => lane.lane !== 'updates') ?? null,
      lanes,
      last: this.last,
      run_requested: this.runRequested,
      cancelling: this.cancelAt !== null,
      cancel_mode: this.cancelAt === null ? null : this.pauseForce ? 'stop' : 'pause',
      stops: this.stops,
      next_search: this.nextSearch,
      blocked,
    }
  }

  private configSync() {
    const saved = hashText(this.content)
    const loaded = hashText(this.loadedContent)
    return {
      status: saved === loaded ? ('current' as const) : ('stale' as const),
      saved_version: saved.repeat(8),
      loaded_version: loaded.repeat(8),
      saved_at: this.mtime,
      loaded_at: iso(this.loadedAt),
      applied: this.applied,
    }
  }

  status(): MonitorStatus {
    return {
      config_files: [{ id: 'primary', path: '/data/config.toml', name: 'config.toml', mtime: this.mtime, size: this.content.length }],
      urls: [window.location.origin],
      auth_mode: 'open',
      open: true,
      paused: this.runState !== 'running',
      run_state: this.runState,
      pause: this.pauseState(),
      scraping: this.scraping(),
      phase: this.phase,
      config_sync: this.configSync(),
      vnc_enabled: false,
      version: { value: '0.10.2-demo', source: 'tag' },
    }
  }

  private searches(now: number): ScraperSearch[] {
    const rows: ScraperSearch[] = []
    for (const [item, entry] of this.config.items) {
      const on = new Set(platformsOf(entry))
      const due = this.dueAt(item, now)
      for (const marketplace of ALL_PLATFORMS) {
        const own = entry.platforms.get(marketplace) ?? {}
        const meta = this.metaOf(item, marketplace)
        const running = this.job?.item === item && this.job.lanes.some((lane) => lane.marketplace === marketplace && !lane.done && lane.startsAt <= now)
        rows.push({
          item,
          marketplace,
          market_type: marketplace,
          enabled: on.has(marketplace),
          search_phrases: asList(entry.fields.search_phrases),
          options: { ...this.config.monitor, ...entry.fields, ...own, name: item, marketplace },
          running,
          started_at: running ? meta.last_started_at : null,
          last_started_at: meta.last_started_at,
          last_finished_at: meta.last_finished_at,
          last_outcome: meta.last_outcome,
          last_found: meta.last_found,
          next_run: on.has(marketplace) ? iso(Math.max(due, now)) : null,
          due_now: on.has(marketplace) && due <= now && !running,
        })
      }
    }
    return rows
  }

  private updates(now: number): UpdatesState {
    const review = this.review
    const current = review.running && review.queue.length
      ? this.records.get(review.queue[0])
      : undefined
    return {
      enabled: true,
      parallel: this.config.monitor.parallel_listing_updates !== false,
      interval: 21600,
      running: review.running,
      marketplaces: [...ALL_PLATFORMS],
      pending: review.last?.pending ?? null,
      current: current ? { marketplace: current.marketplace, listing_id: current.id, since: iso(review.stepAt - REVIEW_STEP) } : null,
      last: review.last,
      started_at: review.running ? iso(review.startedAt) : null,
      next_run: review.running ? null : iso(Math.max(review.nextAt, now)),
      last_run: review.lastRun ? iso(review.lastRun) : null,
      batch: this.reviewBatch(),
      schedule: { mode: 'default', interval: REVIEW_EVERY / 1000, max_interval: REVIEW_EVERY / 1000, start_at: [], batch: this.reviewBatch(), default: true },
      lane: 'updates',
      progress: review.running ? { done: review.done, total: review.total } : null,
    }
  }

  private targetCpu(): number {
    return 6 + (this.job ? 22 : 0) + (this.review.running ? 9 : 0)
  }

  private resources(now: number): ResourceState {
    const searching = this.job !== null
    const browsers = this.runState === 'stopped' ? [] : [
      { lane: 'main', tabs: searching ? 2 : 1, profile: 'browser-profile-main', at: iso(this.loadedAt) },
      ...(this.job?.lanes.some((lane) => lane.lane !== 'main') ? [{ lane: 'mercadolibre', tabs: 1, profile: 'browser-profile-mercadolibre', at: iso(this.job.startedAt) }] : []),
      ...(this.review.running ? [{ lane: 'updates', tabs: 1, profile: 'browser-profile-updates', at: iso(this.review.startedAt) }] : []),
    ]
    const total = 8 * 1024 ** 3
    const used = total * (0.46 + browsers.length * 0.045 + Math.sin(now / 9000) * 0.01)
    const disk = 64 * 1024 **3
    const cpu = Math.max(1, Math.min(96, this.cpu))
    return {
      pending: false,
      interval: 5,
      at: now / 1000,
      host: 'demo-monitor',
      platform: 'Linux',
      machine: { kind: 'container', name: 'demo-monitor', platform: 'Linux (simulado en el navegador)' },
      cpu: { available: true, percent: Math.round(cpu * 10) / 10, cores: 4, physical_cores: 2, load_average: [cpu / 25, cpu / 30, cpu / 35] },
      memory: { available: true, percent: Math.round((used / total) * 1000) / 10, total, used, free: total - used, limited_by: null, machine_total: total },
      disk: { available: true, path: '/data', measures: 'data', total: disk, used: disk * 0.41, free: disk * 0.59, percent: 41 },
      gpu: { available: false, reason: 'este equipo no tiene GPU' },
      temperatures: {
        available: true,
        sensors: [
          { component: 'CPU', chip: 'k10temp', label: 'Tctl', celsius: Math.round(42 + cpu * 0.35), high: null, critical: null },
          { component: 'SSD NVMe', chip: 'nvme', label: 'Composite', celsius: 38 + Math.round(cpu / 20), high: 81.85, critical: 84.85 },
        ],
      },
      disk_health: { available: false, reason: 'no hay acceso SMART a los discos' },
      process: { available: true, cpu_percent: Math.round(cpu * 0.6 * 10) / 10, memory: 180 * 1024 ** 2 + browsers.length * 90 * 1024 ** 2, threads: 12 + browsers.length * 3, pid: 1 },
      browsers: { count: browsers.length, tabs: browsers.reduce((sum, row) => sum + row.tabs, 0), detail: browsers },
    }
  }

  scraperState(): ScraperState {
    const now = Date.now()
    const items = this.enabledItems()
    const sync = this.configSync()
    const config = this.config
    return {
      phase: this.phase,
      phases: ['starting', 'waiting_for_config', 'waiting_for_credentials', 'idle', 'searching', 'updating', 'pausing', 'paused', 'error'],
      pause: this.pauseState(),
      run_state: this.runState,
      scraping: this.scraping(),
      config: {
        ...sync,
        files: ['/data/config.toml'],
        error: null,
        effective: {
          monitor: config.monitor,
          marketplaces: Object.fromEntries(ALL_PLATFORMS.map((name) => [name, { name, market_type: name }])),
          items: [...config.items.keys()],
          users: [...config.users],
          ai: [...config.ai],
          notifications: [],
          regions: [...config.regions],
          price_patterns: [...config.pricePatterns],
        },
      },
      searches: this.searches(now),
      search_count: items.length,
      active_count: this.job ? 1 : 0,
      updates: this.updates(now),
      resources: this.resources(now),
    }
  }

  // ------------------------------------------------------------------ listings

  listings(since: number, limit: number): SyncResponse {
    const changed = [...this.records.values()].filter((record) => record.rev > since).sort((a, b) => a.rev - b.rev)
    const page = changed.slice(0, limit)
    const more = changed.length > page.length
    return {
      epoch: this.epoch,
      revision: this.revision,
      cursor: more ? page[page.length - 1].rev : this.revision,
      more,
      count: page.length,
      records: page,
    }
  }

  deleteListings(keys: string[]): DeleteResponse {
    let deleted = 0
    for (const key of keys) {
      const record = this.records.get(key)
      if (!record || record.deleted) continue
      this.revision += 1
      // A tombstone carries nothing but its identity.
      this.records.set(key, { key, marketplace: record.marketplace, id: record.id, rev: this.revision, deleted: true } as ListingRecord)
      deleted += 1
    }
    return { deleted, requested: keys.length, skipped: keys.length - deleted, revision: this.revision }
  }

  csv(item: string): string {
    const rows = [...this.records.values()].filter((record) => !record.deleted && record.items.includes(item))
    const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
    const head = ['marketplace', 'id', 'title', 'price', 'location', 'condition', 'matched', 'first_seen', 'last_seen', 'post_url']
    return [head.join(','), ...rows.map((record) => head.map((key) => cell(record[key as keyof ListingRecord])).join(','))].join('\n')
  }

  // ------------------------------------------------------------------ log reads

  logSnapshot(limit: number, level: string): { records: LogRecord[]; capacity: number } {
    const floor = LEVELS[level.toUpperCase()] ?? 0
    return { records: this.logs.filter((record) => record.levelno >= floor).slice(-limit), capacity: LOG_CAPACITY }
  }

  private fileLines(name: string): string[] {
    if (name === 'ai-marketplace-monitor.log') {
      return this.logs.map((record) => `${stamp(record.time * 1000)} ${record.level.padEnd(8)} ${record.message.trim()}`)
    }
    const rotation = Number(name.split('.').pop())
    const size = Math.ceil(this.fileHistory.length / 2)
    return rotation === 1 ? this.fileHistory.slice(size) : this.fileHistory.slice(0, size)
  }

  logFiles(): LogFileList {
    const now = Date.now()
    const info = (name: string, rotation: number, modified: number): LogFileInfo => ({
      name,
      size: this.fileLines(name).join('\n').length,
      modified: modified / 1000,
      current: rotation === 0,
      rotation,
    })
    return {
      directory: '/data',
      current: 'ai-marketplace-monitor.log',
      files: [
        info('ai-marketplace-monitor.log', 0, now),
        info('ai-marketplace-monitor.log.1', 1, now - 70 * 60_000),
        info('ai-marketplace-monitor.log.2', 2, now - 13 * 3600_000),
      ],
    }
  }

  logFile(name: string, limit: number): LogFileContent | null {
    const file = this.logFiles().files.find((entry) => entry.name === name)
    if (!file) return null
    const lines = this.fileLines(name)
    return { file, lines: lines.slice(-limit), truncated: lines.length > limit }
  }

  allLogs(): string {
    return ['ai-marketplace-monitor.log.2', 'ai-marketplace-monitor.log.1', 'ai-marketplace-monitor.log']
      .flatMap((name) => this.fileLines(name))
      .join('\n')
  }

  // ------------------------------------------------------------------ sessions

  private session(saved: boolean, cookies: number, domains: string[]): SessionInfo {
    const now = Date.now()
    return {
      saved,
      credentials: false,
      cookies,
      domains,
      saved_at: saved ? iso(now - 5 * 86400_000) : null,
      expires_at: saved ? iso(now + 300 * 86400_000) : null,
      source: saved ? 'imported' : null,
      pending: false,
    }
  }

  sessionList(): Record<string, SessionInfo> {
    return this.sessions
  }

  importSession(marketplace: string, text: string) {
    const cookies = Math.max(1, (text.match(/=/g) ?? []).length)
    const domain = { facebook: 'facebook.com', mercadolibre: 'mercadolibre.cl', lider: 'lider.cl', sodimac: 'sodimac.cl' }[marketplace] ?? marketplace
    this.sessions[marketplace] = { ...this.session(true, cookies, [domain]), saved_at: iso(Date.now()), pending: true }
    this.log('INFO', `Stored a ${marketplace} session pasted from the web UI (${cookies} cookies); it is loaded between jobs.`)
    window.setTimeout(() => {
      this.sessions[marketplace] = { ...this.sessions[marketplace], pending: false }
    }, 4000)
    return { ok: true, imported: cookies, ignored: 0, dropped: 0, domains: [domain], session: this.sessions[marketplace] }
  }

  clearSession(marketplace: string): SessionInfo {
    this.sessions[marketplace] = this.session(false, 0, [])
    return this.sessions[marketplace]
  }

  reapplySession(marketplace: string): SessionInfo | null {
    const session = this.sessions[marketplace]
    if (!session?.saved) return null
    this.sessions[marketplace] = { ...session, pending: true }
    window.setTimeout(() => {
      this.sessions[marketplace] = { ...this.sessions[marketplace], pending: false }
    }, 3000)
    return this.sessions[marketplace]
  }

  // ------------------------------------------------------------------ trackers

  analyze(url: string, skip: string[]): Analysis {
    if (!/^https?:\/\//i.test(url)) {
      return { url, ok: false, reason: 'La dirección tiene que empezar con http:// o https://.', fields: [], usable: false, price_value: null, strategies: [] }
    }
    const random = seeded(Number.parseInt(hashText(url), 16))
    const known = Object.values(TRACKED_PAGES).find((page) =>
      page.title.toLowerCase().split(' ').some((word) => word.length > 4 && url.toLowerCase().includes(word)),
    )
    const slug = decodeURIComponent(url.replace(/[?#].*$/, '').split('/').filter(Boolean).pop() ?? 'producto')
    const title = known?.title ?? slug.replace(/[-_+]+/g, ' ').replace(/\.html?$/, '').replace(/^./, (char) => char.toUpperCase())
    const price = known?.price ?? random.int(2, 60) * 5000 - 10
    const strategies = ['json-ld', 'opengraph', 'heurística'].filter((strategy) => !skip.includes(strategy))
    const source = strategies[0] ?? 'heurística'
    const fields = [
      { field: 'title', value: title, source },
      { field: 'price', value: clp(price), source },
      { field: 'image', value: placeholderImage(known?.glyph ?? '🏷️', known?.hue ?? random.int(0, 359), random), source: strategies[1] ?? source },
      { field: 'availability', value: 'InStock', source },
    ]
    return { url, ok: true, reason: '', fields, usable: true, price_value: price, strategies, rendered: false, browser_tried: false }
  }
}

let world: World | null = null

/** The one simulated monitor, started on first use. */
export function getWorld(): World {
  if (!world) {
    world = new World()
    world.start()
  }
  return world
}
