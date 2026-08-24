// Derive the values the UI sorts, aggregates and displays from the raw strings
// the scraper stores.
//
// The scraper keeps prices as display strings ("450 000", "$180.000 | $200.000",
// "MX$1,200") and location as one free-text line ("Vina del Mar, VS"), so
// numeric price, currency and comuna/city are derived here rather than served.
// This is a TypeScript port of the monitor dashboard's own
// `webui/static/dashboard/db/normalize.js`, kept deliberately close to it so
// both surfaces read the same cache the same way.

import type { ListingRecord } from '../api/types'
import type { Source } from './sources'
import { sourceOf } from './sources'

/** Price strings the marketplace uses for "no price given". */
const UNPRICED = new Set(['', '**unspecified**', '-', '--'])

/** Words that mean zero, across the languages the scraper supports. */
const FREE_WORDS = /^(free|gratis|gratuito|grátis|kostenlos|gratuit|regalo)$/i

/** Dropped from the tail of a location so "Ñuñoa, Chile" groups as "Ñuñoa". */
const COUNTRY_SUFFIXES = new Set([
  'chile', 'argentina', 'mexico', 'méxico', 'peru', 'perú', 'colombia',
  'espana', 'españa', 'spain', 'united states', 'usa', 'canada', 'canadá',
])

/** Symbol -> ISO code, for the unambiguous ones only. */
const CURRENCY_CODES: Record<string, string> = {
  '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR', '₩': 'KRW', '₪': 'ILS',
  '₺': 'TRY', 'R$': 'BRL', 'MX$': 'MXN', 'CA$': 'CAD', 'A$': 'AUD',
  CLP: 'CLP', 'US$': 'USD',
}

/** Lowercase, strip accents and collapse whitespace — for grouping keys. */
export function foldText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * A single price the scraper split at its thousands separator: Facebook renders
 * CLP as "100 000" and an older `extract_price` stored that as "100 | 000".
 *
 * " | " normally separates two real prices (current and struck-through
 * original), so this stays narrow: every piece after the first must be exactly
 * three bare digits. A genuine pair looks like "$80.000 | $90.000" and does not
 * match.
 */
const SPLIT_THOUSANDS = /^([^\d|]*?)\s*(\d{1,3})((?:\s*\|\s*\d{3})+)$/

function healSplitThousands(text: string): string {
  const match = SPLIT_THOUSANDS.exec(text)
  if (!match) return text
  const groups = match[3].split('|').map((part) => part.trim()).filter(Boolean)
  return `${match[1]}${match[2]}.${groups.join('.')}`
}

/**
 * Whether a scrap of text next to the amount is plausibly a currency label.
 *
 * The cache holds titles bleeding into the price ("atis500 000" — the tail of
 * "gratis" glued to the amount), and the dashboard's version takes any
 * digit-free neighbour as the currency, which renders that as "atis 500.000".
 * A known code passes; otherwise only a short symbol run does.
 */
function currencyLabel(candidate: string): string {
  if (!candidate || /\d/.test(candidate)) return ''
  const known = CURRENCY_CODES[candidate] ?? CURRENCY_CODES[candidate.toUpperCase()]
  if (known) return known
  return candidate.length <= 3 && !/[\p{L}]/u.test(candidate) ? candidate : ''
}

export interface ParsedPrice {
  /** The amount, or null when the listing carries no usable price. */
  value: number | null
  /** ISO code or symbol, empty when the marketplace printed none. */
  currency: string
}

/**
 * Split a price string into a number and its currency label.
 *
 * The hard part is the separator: "$100.000" is a hundred thousand Chilean
 * pesos while "$100.00" is a hundred dollars. When both separators appear the
 * last one is the decimal point; when only one appears it is a decimal point
 * only if exactly one or two digits follow it, and grouping otherwise.
 */
export function parsePrice(raw: unknown): ParsedPrice {
  const text = healSplitThousands(String(raw ?? '').trim())
  if (UNPRICED.has(text.toLowerCase())) return { value: null, currency: '' }
  if (FREE_WORDS.test(text)) return { value: 0, currency: '' }

  const match = text.match(/\d[\d., \s\u00a0\u202f]*/)
  if (!match || match.index === undefined) return { value: null, currency: '' }

  // A leading symbol, or a trailing one on a bare number — but never anything
  // holding digits. On a two-price string the tail is the *other* price.
  const before = text.slice(0, match.index).trim()
  const after = text.slice(match.index + match[0].length).trim()
  const currency = currencyLabel(before) || currencyLabel(after)

  let digits = match[0].replace(/[\s\u00a0\u202f]/g, '')
  const lastDot = digits.lastIndexOf('.')
  const lastComma = digits.lastIndexOf(',')
  let decimalAt = -1
  if (lastDot >= 0 && lastComma >= 0) {
    decimalAt = Math.max(lastDot, lastComma)
  } else if (lastDot >= 0 || lastComma >= 0) {
    const only = Math.max(lastDot, lastComma)
    const trailing = digits.length - only - 1
    // A single separator with 1-2 trailing digits is a decimal point; with 3
    // it is grouping.
    if (trailing === 1 || trailing === 2) decimalAt = only
  }

  digits = decimalAt >= 0
    ? digits.slice(0, decimalAt).replace(/[.,]/g, '') + '.' + digits.slice(decimalAt + 1)
    : digits.replace(/[.,]/g, '')

  const value = Number.parseFloat(digits)
  return { value: Number.isFinite(value) ? value : null, currency }
}

/**
 * Split the free-text location into comuna and city.
 *
 * Facebook renders locality first ("Vina del Mar, VS"), so the head is the
 * comuna and the tail, once any country name is dropped, is the wider city or
 * region. A single-part location is treated as both.
 */
export function parseLocation(raw: unknown): { comuna: string; city: string } {
  const parts = String(raw ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !COUNTRY_SUFFIXES.has(foldText(part)))

  if (parts.length === 0) return { comuna: '', city: '' }
  if (parts.length === 1) return { comuna: parts[0], city: parts[0] }
  return { comuna: parts[0], city: parts[parts.length - 1] }
}

/** Epoch millis from an ISO timestamp, or 0 when unparseable. */
export function toMillis(iso: string | undefined): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

/**
 * The listing's previous price, from the recorded series.
 *
 * `price_points` only grows when the price actually changes, so the last point
 * is what it costs now and the one before it is what it cost before — which is
 * exactly what "this got cheaper" means here.
 */
function previousPrice(record: ListingRecord): number | null {
  const points = record.price_points ?? []
  if (points.length < 2) return null
  return parsePrice(points[points.length - 2].price).value
}

/** Lowest price this listing was ever seen at, from its recorded series. */
function historicalLow(record: ListingRecord, current: number | null): number | null {
  let low = current
  for (const point of record.price_points ?? []) {
    const { value } = parsePrice(point.price)
    if (value !== null && (low === null || value < low)) low = value
  }
  return low
}

/** A record with everything the UI needs precomputed. */
export interface Listing extends ListingRecord {
  priceValue: number | null
  priceCurrency: string
  /** Lowest price ever recorded for this listing, across its price series. */
  priceLowestEver: number | null
  /** Which marketplace produced this listing, named for display. */
  source: Source
  /** The price this listing carried before its most recent change. */
  previousPriceValue: number | null
  /** How much the price fell in that change, when it fell. */
  priceDropValue: number | null
  /** How much it rose in that change, when it rose. */
  priceRiseValue: number | null
  /** When that change was recorded, whichever way it went. */
  priceDroppedAt: number
  comuna: string
  city: string
  /** The search item this listing turned up under — the group it belongs to. */
  item: string
  firstSeenMs: number
  lastSeenMs: number
  /** How many times the price changed between sightings. */
  priceChanges: number
  searchText: string
}

export function buildListing(record: ListingRecord): Listing {
  const { value, currency } = parsePrice(record.price)
  const { comuna, city } = parseLocation(record.location)
  const previous = previousPrice(record)
  const points = record.price_points ?? []
  // One change, two directions. Both are worth showing — a listing that went up
  // is as much a fact about the market as one that came down — and only one of
  // the two can ever be set.
  const moved = previous !== null && value !== null && value !== previous
  const dropped = moved && (value as number) < (previous as number)

  return {
    ...record,
    priceValue: value,
    priceCurrency: currency,
    priceLowestEver: historicalLow(record, value),
    source: sourceOf(record.marketplace),
    previousPriceValue: previous,
    priceDropValue: dropped ? (previous as number) - (value as number) : null,
    priceRiseValue: moved && !dropped ? (value as number) - (previous as number) : null,
    priceDroppedAt: moved ? toMillis(points[points.length - 1]?.ts) : 0,
    comuna,
    city,
    // `items` is what the observation accumulated across sightings; `name` is
    // the search item stamped on the snapshot. Either way it is the scraper's
    // own notion of "which product is this", and the only relation it records
    // between separate listings.
    item: record.items?.[0] || record.name || '',
    firstSeenMs: toMillis(record.first_seen),
    lastSeenMs: toMillis(record.last_seen),
    priceChanges: (record.history ?? []).filter((entry) => entry.changes?.price).length,
    searchText: foldText(`${record.title} ${record.seller} ${record.location}`),
  }
}
