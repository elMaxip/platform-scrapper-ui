// When the scraper runs — asked once for everything, and again per search when
// one search wants something else.
//
// The three keys are `search_interval`, `max_search_interval` and `start_at`,
// and the monitor reads them as: an interval (fixed when only `search_interval`
// is set, random between the two when both are) and, independently, a list of
// times of day. Both can be on at once — a fixed schedule does not replace the
// interval.
//
// They live in `[monitor]`, which is the answer for the whole system, and a
// search may write the same three on its own `[item.*]` to answer differently.
// **A search either has all of its schedule or none of it**: naming any one of
// the three keys is what makes it its own, and naming none is what makes it
// inherit. That is why turning every checkbox off erases the three keys instead
// of copying the global values down — a copy would be a search that stopped
// following `[monitor]` while looking exactly like one that still does, and the
// next change to the global schedule would silently skip it.
//
// One platform section (`[marketplace.*]`) could carry them too, and still can
// be read that way, but nothing writes there any more: it made the same
// question have as many answers as the file had sections, with no way to tell
// which one won.

import type { ConfigSection } from '../api/config'
import type { TomlValue } from './toml'

/** Which of the two mutually exclusive interval modes is on. */
export type IntervalMode = 'off' | 'fixed' | 'random'

export interface ScheduleDraft {
  mode: IntervalMode
  /** The fixed interval, or the low end of the random range. */
  interval: string
  /** The high end of the random range. */
  maxInterval: string
  /** Times of day, on top of the interval. Empty means none. */
  start_at: string[]
}

/** What the monitor does when `[monitor]` says nothing about the schedule. */
export const DEFAULT_INTERVAL = '30m'
export const DEFAULT_MAX_INTERVAL = '1h'

/** The keys this module owns, wherever they appear in the file. */
export const SCHEDULE_KEYS = ['search_interval', 'max_search_interval', 'start_at'] as const

/** No schedule of its own: what a search says to inherit the global one. */
export function emptySchedule(): ScheduleDraft {
  return { mode: 'off', interval: '', maxInterval: '', start_at: [] }
}

/**
 * Whether this draft says anything at all.
 *
 * The one rule that resolves every ambiguity about what "propia" means: every
 * checkbox off is not a schedule, it is the absence of one.
 */
export function hasSchedule(draft: ScheduleDraft): boolean {
  return draft.mode !== 'off' || draft.start_at.some((entry) => entry.trim())
}

export function defaultSchedule(): ScheduleDraft {
  return {
    mode: 'random',
    interval: DEFAULT_INTERVAL,
    maxInterval: DEFAULT_MAX_INTERVAL,
    start_at: [],
  }
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value)
}

function asStringList(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry))
  return [String(value)]
}

/** Read a schedule out of any section that carries the three keys. */
export function scheduleFromFields(fields: Record<string, unknown>): ScheduleDraft | null {
  const interval = asText(fields.search_interval)
  const maxInterval = asText(fields.max_search_interval)
  const startAt = asStringList(fields.start_at)
  if (!interval && !maxInterval && !startAt.length) return null

  // Two intervals that differ is the random range; anything else is fixed.
  const mode: IntervalMode =
    !interval && !maxInterval
      ? 'off'
      : interval && maxInterval && interval !== maxInterval
        ? 'random'
        : 'fixed'

  return {
    mode,
    interval: interval || maxInterval,
    maxInterval: maxInterval || interval,
    start_at: startAt,
  }
}

/** The schedule in force, or `null` when the file leaves it to the defaults. */
export function scheduleFromSection(section: ConfigSection | undefined): ScheduleDraft | null {
  if (!section) return null
  return scheduleFromFields(section.fields ?? {})
}

const NUMERIC = /^\d+$/

/** Seconds when written as a bare number, otherwise text like "30m". */
export function intervalValue(raw: string): TomlValue | undefined {
  const text = raw.trim()
  if (!text) return undefined
  return NUMERIC.test(text) ? Number(text) : text
}

/**
 * The `[monitor]` key/value pairs for this schedule.
 *
 * A fixed interval writes only `search_interval`: the monitor reads a missing
 * `max_search_interval` as "no range", which is exactly what fixed means.
 */
export function scheduleToFields(draft: ScheduleDraft): Record<string, TomlValue | undefined> {
  const fields: Record<string, TomlValue | undefined> = {
    search_interval: undefined,
    max_search_interval: undefined,
    start_at: undefined,
  }

  if (draft.mode === 'fixed') {
    fields.search_interval = intervalValue(draft.interval)
  } else if (draft.mode === 'random') {
    fields.search_interval = intervalValue(draft.interval)
    fields.max_search_interval = intervalValue(draft.maxInterval)
  }

  const times = draft.start_at.map((entry) => entry.trim()).filter(Boolean)
  if (times.length) fields.start_at = times

  return fields
}

/** Accepted by the monitor: seconds, or a phrase its calendar parser reads. */
const INTERVAL_TEXT = /^\d+\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i

export function intervalProblem(raw: string, label: string): string | null {
  const text = raw.trim()
  if (!text) return `Falta ${label}.`
  if (NUMERIC.test(text)) return Number(text) >= 1 ? null : `${label} debe ser de al menos 1 segundo.`
  if (INTERVAL_TEXT.test(text)) return null
  return `${label} no se entiende. Usa un número de segundos o algo como “30m”, “2h” o “1d”.`
}

/** Seconds for an interval written either way, for comparing the two ends. */
function intervalSeconds(raw: string): number | null {
  const text = raw.trim()
  if (NUMERIC.test(text)) return Number(text)
  const match = /^(\d+)\s*([a-z]+)$/i.exec(text)
  if (!match) return null
  const amount = Number(match[1])
  const unit = match[2].toLowerCase()[0]
  const factor = unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : unit === 'd' ? 86400 : null
  return factor === null ? null : amount * factor
}

/**
 * The same checks, for a schedule that is allowed not to exist.
 *
 * A search with nothing turned on is valid and means the global schedule; with
 * anything turned on it has to be as complete and as consistent as the global
 * one, so the rest is `validateSchedule` itself rather than a second copy of
 * its rules.
 */
export function validateOwnSchedule(draft: ScheduleDraft): string | null {
  return hasSchedule(draft) ? validateSchedule(draft) : null
}

export function validateSchedule(draft: ScheduleDraft): string | null {
  const times = draft.start_at.map((entry) => entry.trim()).filter(Boolean)

  if (draft.mode === 'off' && times.length === 0) {
    return 'Elige al menos una modalidad: intervalo fijo, intervalo aleatorio u horario fijo.'
  }

  if (draft.mode === 'fixed') {
    const problem = intervalProblem(draft.interval, 'el intervalo')
    if (problem) return problem
  }

  if (draft.mode === 'random') {
    const low = intervalProblem(draft.interval, 'el tiempo mínimo')
    if (low) return low
    const high = intervalProblem(draft.maxInterval, 'el tiempo máximo')
    if (high) return high
    const min = intervalSeconds(draft.interval)
    const max = intervalSeconds(draft.maxInterval)
    if (min !== null && max !== null && max < min) {
      return 'El tiempo máximo tiene que ser mayor que el mínimo.'
    }
  }

  for (const value of times) {
    const colons = (value.match(/:/g) ?? []).length
    if (colons < 1 || colons > 2) {
      return `El horario “${value}” no es válido. Usa HH:MM, HH:MM:SS, *:MM (cada hora) o *:*:SS (cada minuto).`
    }
    if (!value.split(':').every((part) => part === '*' || /^\d{2}$/.test(part))) {
      return `El horario “${value}” no es válido: cada parte debe ser de dos dígitos o “*”.`
    }
  }

  return null
}

/** "30m" stays as written; a bare number of seconds is spelled out. */
export function intervalText(raw: string): string {
  if (!raw) return ''
  if (!NUMERIC.test(raw)) return raw
  const seconds = Number(raw)
  if (seconds % 3600 === 0) return `${seconds / 3600} h`
  if (seconds % 60 === 0) return `${seconds / 60} min`
  return `${seconds} s`
}

/** The schedule in one line, for the summary rows. */
export function scheduleSummary(draft: ScheduleDraft): string {
  const parts: string[] = []
  if (draft.mode === 'fixed') parts.push(`cada ${intervalText(draft.interval)}`)
  if (draft.mode === 'random') {
    parts.push(`cada ${intervalText(draft.interval)} – ${intervalText(draft.maxInterval)} (al azar)`)
  }
  if (draft.start_at.length) parts.push(`a las ${draft.start_at.join(', ')}`)
  return parts.join(' · ')
}
