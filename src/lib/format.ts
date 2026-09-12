// Display formatting. Spanish locale throughout, to match the scraped data.

const LOCALE = 'es-CL'

const decimalFormatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 })
const decimalWithCents = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const currencyFormatters = new Map<string, Intl.NumberFormat>()

/** A three-letter ISO code Intl can format as a currency. */
const ISO_CODE = /^[A-Z]{3}$/

function currencyFormatter(code: string): Intl.NumberFormat | null {
  const cached = currencyFormatters.get(code)
  if (cached) return cached
  try {
    const formatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: code })
    currencyFormatters.set(code, formatter)
    return formatter
  } catch {
    // Not a currency Intl knows; fall back to the plain number below.
    return null
  }
}

/**
 * Format a parsed amount.
 *
 * The currency is whatever the marketplace actually printed, which is often
 * nothing at all (Facebook renders Chilean prices as a bare "450 000"). No
 * symbol is invented in that case — the number is shown on its own.
 */
export function formatPrice(value: number | null | undefined, currency = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Sin precio'
  if (value === 0) return 'Gratis'

  // Cents only matter for amounts that have them; "450.000,00" is noise.
  const hasCents = Math.abs(value % 1) > 0.005
  const code = currency.toUpperCase()

  if (ISO_CODE.test(code)) {
    const formatter = currencyFormatter(code)
    if (formatter) return formatter.format(value)
  }

  const number = hasCents ? decimalWithCents.format(value) : decimalFormatter.format(value)
  if (!currency) return number
  // A bare symbol goes in front, a word-like label behind: "$450.000", "450.000 CLP".
  return /[\p{L}]/u.test(currency) ? `${number} ${currency}` : `${currency}${number}`
}

/** "23 publicaciones" / "1 publicación". */
export function formatListingCount(count: number): string {
  return `${decimalFormatter.format(count)} ${count === 1 ? 'publicación' : 'publicaciones'}`
}

const dateFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

/** Absolute timestamp, or an em dash when the record has none. */
export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return dateFormatter.format(new Date(ms))
}

const dayFormatter = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' })

/**
 * Just the day: "18 ago". For the ends of a price chart, where the year is
 * the same at both ends nearly always and the time of day is never the point.
 */
export function formatDay(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return ''
  return dayFormatter.format(new Date(ms)).replace(/\.$/, '')
}

const relativeFormatter = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })

const RELATIVE_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 30],
  ['month', 12],
  ['year', Number.POSITIVE_INFINITY],
]

/**
 * "hace 3 horas" / "en 3 horas". Empty string when the timestamp is missing.
 *
 * `Intl` renders the future as "dentro de 3 horas" in this locale, which is
 * correct Spanish and three words where one will do. These strings sit in a
 * dense column of facts opposite "hace 3 horas", and the pair reads far better
 * when the two halves are the same length. Only the prefix is touched — the
 * unit, the number and the special cases ("mañana", "ayer") are `Intl`'s.
 */
export function formatRelative(ms: number): string {
  if (!ms) return ''
  let delta = (ms - Date.now()) / 1000
  for (const [unit, step] of RELATIVE_STEPS) {
    if (Math.abs(delta) < step) {
      return relativeFormatter.format(Math.round(delta), unit).replace(/^dentro de /, 'en ')
    }
    delta /= step
  }
  return ''
}

// Relative time, said in the direction the label promises.
//
// `formatRelative` renders whichever side of "now" the timestamp falls on, and
// that is right for a bare timestamp and wrong under a label that has already
// committed. "Última ejecución: en 8 minutos" and "Próxima ejecución: hace 8
// minutos" are both impossible sentences, and both of them were reachable: a
// scheduled slot sits in the past for as long as something else is running,
// and a clock that is a few seconds out puts a moment that has just happened
// slightly in the future.
//
// Two things follow, and they are different. The *cause* is the monitor's
// business — it now publishes offsets rather than bare local times, and says
// `due_now` for a slot whose moment has passed. What is left here is the last
// line of defence: a label that says "última" never renders a future, and one
// that says "próxima" never renders a past. When the timestamp contradicts its
// label the answer is the boundary itself ("recién", "en cualquier momento"),
// which is both true and useful, rather than a sentence that cannot be.

/**
 * A moment that has already happened.
 *
 * A timestamp in the future under a past label is clock skew, not news, so it
 * reads as "recién" rather than as a contradiction.
 */
export function formatPast(iso: string | number | null | undefined): string {
  const ms = toMs(iso)
  if (ms === null) return '—'
  return ms > Date.now() ? 'recién' : formatRelative(ms) || formatDateTime(isoOf(iso))
}

/**
 * A moment still to come.
 *
 * A slot already past means the thing is due and waiting its turn behind
 * whatever is running — "en cualquier momento", not "hace ocho minutos".
 *
 * The comparison is against now exactly, with no tolerance either side. A
 * window of a few seconds looks like kindness and is not: it is precisely the
 * band in which a moment that has *just* passed still renders as "hace 20
 * segundos" under a label reading "Próxima revisión", which is the sentence
 * this function exists to make impossible.
 */
export function formatFuture(iso: string | number | null | undefined): string {
  const ms = toMs(iso)
  if (ms === null) return '—'
  return ms <= Date.now()
    ? 'en cualquier momento'
    : formatRelative(ms) || formatDateTime(isoOf(iso))
}

function toMs(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const ms = typeof value === 'number' ? value : Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

function isoOf(value: string | number | null | undefined): string | undefined {
  if (typeof value === 'number') return new Date(value).toISOString()
  return value ?? undefined
}

/** The scraper's placeholder for a field the marketplace never showed. */
const UNSPECIFIED = '**unspecified**'

/** A scraped field, or null when it holds nothing worth showing. */
export function cleanField(value: string | undefined | null): string | null {
  const text = (value ?? '').trim()
  if (!text || text === UNSPECIFIED) return null
  return text
}
