// Lo que el panel «Historial de precios» dice con palabras, encima del gráfico.
//
// The chart already shows the series; these are the two sentences the design
// puts above it — how long the series covers and how far the price is from
// where it started — plus the split of a formatted price into its symbol and
// its digits, so the big figure can set the symbol small. All of it is read off
// the same `Series` the chart draws, so the words and the line can never
// disagree.

import type { Series } from './priceChart'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Whole days from the first price to the last moment the series is known to be
 * current (`until`, the last sighting, when it is later than the last change).
 *
 * `null` when the series carries no timestamps: its x axis is only position,
 * and naming a span would invent one.
 */
export function spanDays(series: Series, until?: number): number | null {
  const { samples, timed } = series
  if (!timed || samples.length < 2) return null
  const start = samples[0].at
  const lastAt = samples[samples.length - 1].at
  const end = until !== undefined && until > lastAt ? until : lastAt
  return Math.max(0, Math.round((end - start) / DAY_MS))
}

/** «Últimos 24 días», «Último día», «Hoy»; nothing when the span is unknown. */
export function spanLabel(days: number | null): string | null {
  if (days === null) return null
  if (days === 0) return 'Hoy'
  if (days === 1) return 'Último día'
  return `Últimos ${days} días`
}

/** Last price minus first: negative when it got cheaper. Zero with fewer than two. */
export function changeSinceFirst(series: Series): number {
  const { samples } = series
  if (samples.length < 2) return 0
  return samples[samples.length - 1].value - samples[0].value
}

export interface SplitPrice {
  /** The currency symbol in front of the digits, when there is one. */
  symbol: string
  amount: string
}

/**
 * "$429.990" → { symbol: "$", amount: "429.990" }.
 *
 * Only a short symbol *in front* is split off; a label behind ("429.990 CLP")
 * or a text with no digits ("Sin precio", "Gratis") comes back whole, so the
 * big figure never drops part of what `formatPrice` said.
 */
export function splitPrice(text: string): SplitPrice {
  const match = /^([^\d\s-]{1,4})\s?(\d.*)$/u.exec(text)
  if (!match) return { symbol: '', amount: text }
  return { symbol: match[1], amount: match[2] }
}
