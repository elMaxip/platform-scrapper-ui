// La geometría del gráfico de precios, sin dibujar nada.
//
// The chart on a card and the one in the listing detail are the same drawing
// at two sizes: a step line — each price held flat until the next one took its
// place — with the first price on the left of the legend and the current one
// on the right, coloured by where the series ended up relative to where it
// started. Everything that decides *where* a point lands and *which* point the
// cursor is over lives here, as plain arithmetic over a width and a height, so
// it can be tested against real series without a browser. `Sparkline.tsx` only
// turns the result into SVG and handles the pointer.

import type { PricePoint } from '../api/types'
import { parsePrice, toMillis } from './normalize'

export interface Sample {
  value: number
  at: number
}

export interface Series {
  samples: Sample[]
  /** Whether `at` is a real timestamp (true) or just the point's position. */
  timed: boolean
}

/**
 * The usable points, in order.
 *
 * A point whose price the parser cannot read is dropped rather than plotted as
 * zero, which would draw a cliff that never happened. The x axis is time, not
 * position, so a price that sat still for a month and then moved twice in a day
 * looks like that; when the record carries no usable timestamps at all, the
 * points fall back to being evenly spaced.
 */
export function toSeries(points: PricePoint[] | undefined): Series {
  const samples = (points ?? [])
    .map((point) => ({ value: parsePrice(point.price).value, at: toMillis(point.ts) }))
    .filter((sample): sample is Sample => sample.value !== null)
    .sort((a, b) => a.at - b.at)

  const timed = samples.length > 1 && samples[samples.length - 1].at > samples[0].at
  return {
    samples: timed ? samples : samples.map((sample, index) => ({ ...sample, at: index })),
    timed,
  }
}

export type Tone = 'down' | 'up' | 'flat'

/**
 * Where the series ended up against where it started.
 *
 * It is the whole series that is judged, not the last move: a price that went
 * up twice and then came down a little is still dearer than when it was first
 * seen, and painting that green would tell the buyer the opposite of the truth.
 * Cheaper is the good direction and gets the same green as the "Bajó" badge;
 * dearer gets the badge's coral; unchanged gets neither.
 */
export function toneOf(samples: Sample[]): Tone {
  if (samples.length < 2) return 'flat'
  const first = samples[0].value
  const last = samples[samples.length - 1].value
  return last < first ? 'down' : last > first ? 'up' : 'flat'
}

export interface Step {
  /** Where the price took effect. */
  x: number
  y: number
  sample: Sample
}

export interface Layout {
  steps: Step[]
  /** The step line, as an SVG path: flat until the next price, then straight to it. */
  path: string
  width: number
  height: number
}

/** How far in from each edge the line starts and ends, so a 2px stroke is never clipped. */
export const INSET = 2

/**
 * The share of the width the last price holds when nothing says how long it has
 * held: a step needs a landing, and a line that ends in a vertical drop at the
 * right edge reads as "the price fell off a cliff" rather than "it changed".
 */
const TAIL = 0.15

/**
 * The step line for a series drawn `width` by `height`.
 *
 * `until` is when the series was last known to be current (the listing's last
 * sighting); with it the x axis runs from the first price to that moment, so a
 * change made yesterday sits near the right edge and one made a month ago near
 * the left. Without it, or when it is older than the last change, the last
 * price is given a fixed tail instead.
 *
 * A series that never moved has no range to scale into: it is drawn down the
 * middle rather than dividing by zero.
 */
export function layoutSeries(
  series: Series,
  width: number,
  height: number,
  until?: number,
): Layout {
  const { samples, timed } = series
  const usableWidth = Math.max(0, width - INSET * 2)
  const usableHeight = Math.max(0, height - INSET * 2)
  if (samples.length === 0) return { steps: [], path: '', width, height }

  const values = samples.map((sample) => sample.value)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const spanY = high - low

  const start = samples[0].at
  const lastAt = samples[samples.length - 1].at
  const end = timed && until !== undefined && until > lastAt ? until : lastAt
  // With no landing given, the data spans the width minus the tail; a single
  // sample simply holds across the whole width.
  const spanX = end - start
  const dataWidth = spanX > 0 && end > lastAt ? usableWidth : usableWidth * (1 - TAIL)

  const steps = samples.map((sample) => {
    const x = INSET + (spanX > 0 ? ((sample.at - start) / spanX) * dataWidth : 0)
    const y = spanY
      ? INSET + (1 - (sample.value - low) / spanY) * usableHeight
      : INSET + usableHeight / 2
    return { x: round(x), y: round(y), sample }
  })

  const parts = steps.map((step, index) =>
    index === 0 ? `M${step.x} ${step.y}` : `H${step.x} V${step.y}`,
  )
  parts.push(`H${round(width - INSET)}`)

  return { steps, path: parts.join(' '), width, height }
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * The step under an x position: the last price that had taken effect there.
 *
 * Left of the first step there is nothing yet, but the cursor is still on the
 * chart, so the first price is what it gets — the alternative is a tooltip
 * that blinks off two pixels from the edge.
 */
export function stepAt(layout: Layout, x: number): Step | null {
  let found: Step | null = null
  for (const step of layout.steps) {
    if (step.x <= x) found = step
    else break
  }
  return found ?? layout.steps[0] ?? null
}
