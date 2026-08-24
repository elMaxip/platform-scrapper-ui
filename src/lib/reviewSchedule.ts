// Cuándo se revisan las publicaciones ya guardadas.
//
// The scraper does two kinds of work: it looks for new listings, and it
// re-reads the ones already stored — which is the only way a price change, a
// sold item or a dead link is ever noticed. Searching has had a schedule the
// user could see and set for a long time. Reviewing did not: it simply happened
// whenever the loop passed a gap between two searches, which is a defensible
// thing to do and an indefensible thing to show somebody. "En algún momento" is
// not an answer to "¿cuándo es la próxima revisión?".
//
// So the review gets the same three ways of saying *when* that the search
// schedule already has, and one more that only makes sense here:
//
//   listing_review_interval       fixed interval, or the floor of a range
//   listing_review_max_interval   the ceiling of that range
//   listing_review_start_at       fixed times of day, on top of either
//   listing_review_batch          how many listings one round re-checks
//
// The shape mirrors `lib/schedule.ts` deliberately — the same three modes, the
// same validation, the same words on screen — and the two are kept as separate
// modules just as deliberately: they answer the same question about different
// work, and folding them together would mean one set of keys with a flag saying
// which schedule it meant. `review.py` is the other half of this.

import type { TomlValue } from './toml'
import type { IntervalMode } from './schedule'
import { intervalProblem, intervalText, intervalValue } from './schedule'

/** The keys this module owns inside `[monitor]`. */
export const REVIEW_KEYS = [
  'listing_review_interval',
  'listing_review_max_interval',
  'listing_review_start_at',
  'listing_review_batch',
] as const

/** What the monitor does when `[monitor]` says nothing — see `review.py`. */
export const DEFAULT_REVIEW_INTERVAL = '60'
export const DEFAULT_REVIEW_MAX_INTERVAL = '5m'
export const DEFAULT_REVIEW_BATCH = 10

export interface ReviewDraft {
  mode: IntervalMode
  /** The fixed interval, or the low end of the random range. */
  interval: string
  /** The high end of the random range. */
  maxInterval: string
  /** Times of day, on top of the interval. Empty means none. */
  start_at: string[]
  /** How many listings one round re-checks. */
  batch: string
}

export function defaultReview(): ReviewDraft {
  return {
    mode: 'fixed',
    interval: DEFAULT_REVIEW_INTERVAL,
    maxInterval: DEFAULT_REVIEW_MAX_INTERVAL,
    start_at: [],
    batch: String(DEFAULT_REVIEW_BATCH),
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

/**
 * Read the review schedule out of `[monitor]`.
 *
 * `null` when the file says nothing about it, which the form shows as "on the
 * monitor's own defaults" rather than as a schedule the user chose — the same
 * distinction `scheduleFromFields` makes for searching, and for the same
 * reason: a default presented as a setting is a setting nobody remembers
 * making.
 */
export function reviewFromFields(fields: Record<string, unknown>): ReviewDraft | null {
  const interval = asText(fields.listing_review_interval)
  const maxInterval = asText(fields.listing_review_max_interval)
  const startAt = asStringList(fields.listing_review_start_at)
  const batch = asText(fields.listing_review_batch)
  if (!interval && !maxInterval && !startAt.length && !batch) return null

  const mode: IntervalMode =
    !interval && !maxInterval
      ? 'off'
      : interval && maxInterval && interval !== maxInterval
        ? 'random'
        : 'fixed'

  return {
    mode,
    interval: interval || maxInterval || DEFAULT_REVIEW_INTERVAL,
    maxInterval: maxInterval || interval || DEFAULT_REVIEW_MAX_INTERVAL,
    start_at: startAt,
    batch: batch || String(DEFAULT_REVIEW_BATCH),
  }
}

/** The `[monitor]` key/value pairs for this schedule. */
export function reviewToFields(draft: ReviewDraft): Record<string, TomlValue | undefined> {
  const fields: Record<string, TomlValue | undefined> = {
    listing_review_interval: undefined,
    listing_review_max_interval: undefined,
    listing_review_start_at: undefined,
    listing_review_batch: undefined,
  }

  if (draft.mode === 'fixed') {
    fields.listing_review_interval = intervalValue(draft.interval)
  } else if (draft.mode === 'random') {
    fields.listing_review_interval = intervalValue(draft.interval)
    fields.listing_review_max_interval = intervalValue(draft.maxInterval)
  }

  const times = draft.start_at.map((entry) => entry.trim()).filter(Boolean)
  if (times.length) fields.listing_review_start_at = times

  const batch = draft.batch.trim()
  if (batch) fields.listing_review_batch = Number(batch)

  return fields
}

const NUMERIC = /^\d+$/

export function validateReview(draft: ReviewDraft): string | null {
  const times = draft.start_at.map((entry) => entry.trim()).filter(Boolean)

  if (draft.mode === 'off' && times.length === 0) {
    return 'Elige al menos una modalidad: intervalo fijo, intervalo aleatorio u horario fijo.'
  }

  if (draft.mode === 'fixed') {
    const problem = intervalProblem(draft.interval, 'el intervalo entre revisiones')
    if (problem) return problem
  }

  if (draft.mode === 'random') {
    const low = intervalProblem(draft.interval, 'el tiempo mínimo')
    if (low) return low
    const high = intervalProblem(draft.maxInterval, 'el tiempo máximo')
    if (high) return high
    const min = seconds(draft.interval)
    const max = seconds(draft.maxInterval)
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

  const batch = draft.batch.trim()
  if (!batch) return 'Falta cuántas publicaciones se revisan por vez.'
  if (!NUMERIC.test(batch) || Number(batch) < 1) {
    return 'La cantidad de publicaciones por revisión debe ser un número entero de 1 o más.'
  }

  return null
}

/** Seconds for an interval written either way, for comparing the two ends. */
function seconds(raw: string): number | null {
  const text = raw.trim()
  if (NUMERIC.test(text)) return Number(text)
  const match = /^(\d+)\s*([a-z]+)$/i.exec(text)
  if (!match) return null
  const unit = match[2].toLowerCase()[0]
  const factor = unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : unit === 'd' ? 86400 : null
  return factor === null ? null : Number(match[1]) * factor
}

/** The review schedule in one line, for the summary row. */
export function reviewSummary(draft: ReviewDraft | null): string {
  const value = draft ?? defaultReview()
  const parts: string[] = [`${value.batch} publicaciones por vez`]
  if (value.mode === 'fixed') parts.push(`cada ${intervalText(value.interval)}`)
  if (value.mode === 'random') {
    parts.push(`cada ${intervalText(value.interval)} – ${intervalText(value.maxInterval)} (al azar)`)
  }
  if (value.start_at.length) parts.push(`a las ${value.start_at.join(', ')}`)
  return parts.join(' · ') + (draft ? '' : ' (por defecto)')
}
