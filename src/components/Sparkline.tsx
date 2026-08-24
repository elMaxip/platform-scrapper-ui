// Cómo se movió el precio de una publicación, en miniatura.
//
// The data is already here: every record the feed sends carries its whole
// `price_points` series (the monitor only appends to it when the price actually
// changes, so it is short), which is why a card can draw this without a request
// of its own and a hundred cards cost a hundred loops rather than a hundred
// fetches.
//
// Drawn by hand rather than with a charting library on purpose. The project has
// no runtime dependencies, and what is needed here is one polyline: no axes, no
// ticks, no legend, no tooltip, no layout engine. A chart library would be
// several hundred kilobytes to draw a line thirty pixels tall. Anything that
// grows beyond "a trend at a glance" — a real price chart with axes and
// hover — should pull in a proper library instead of extending this.

import { useMemo } from 'react'
import type { PricePoint } from '../api/types'
import { formatDateTime, formatPrice } from '../lib/format'
import { parsePrice, toMillis } from '../lib/normalize'

interface Size {
  width: number
  height: number
  /** Room for the stroke and the end dot, so neither is clipped. */
  pad: number
  dot: number
}

const SIZES: Record<'card' | 'detail', Size> = {
  card: { width: 96, height: 28, pad: 3, dot: 2.2 },
  detail: { width: 260, height: 64, pad: 5, dot: 3.2 },
}

interface Sample {
  value: number
  at: number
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
function toSamples(points: PricePoint[]): { samples: Sample[]; timed: boolean } {
  const samples = points
    .map((point) => ({ value: parsePrice(point.price).value, at: toMillis(point.ts) }))
    .filter((sample): sample is Sample => sample.value !== null)
    .sort((a, b) => a.at - b.at)

  const timed = samples.length > 1 && samples[samples.length - 1].at > samples[0].at
  return {
    samples: timed ? samples : samples.map((sample, index) => ({ ...sample, at: index })),
    timed,
  }
}

interface SparklineProps {
  points: PricePoint[]
  /** Currency label for the accessible description. */
  currency?: string
  variant?: 'card' | 'detail'
}

export function Sparkline({ points, currency = '', variant = 'card' }: SparklineProps) {
  const size = SIZES[variant]
  const { samples, timed } = useMemo(() => toSamples(points ?? []), [points])

  // One reading is not a trend. Say so instead of drawing a flat line that
  // would read as "the price has been stable", which is a different claim.
  if (samples.length < 2) {
    return (
      <p className={`sparkline__none sparkline__none--${variant}`}>
        {samples.length === 1 ? 'Un solo precio registrado' : 'Sin historial de precios'}
      </p>
    )
  }

  const values = samples.map((sample) => sample.value)
  const low = Math.min(...values)
  const high = Math.max(...values)
  const first = values[0]
  const last = values[values.length - 1]
  // Cheaper than it was is the good direction, and gets the same green the
  // "Bajó" badge uses; more expensive gets the same red.
  const tone = last < first ? 'down' : last > first ? 'up' : 'flat'

  const spanX = samples[samples.length - 1].at - samples[0].at || 1
  const spanY = high - low
  const usableWidth = size.width - size.pad * 2
  const usableHeight = size.height - size.pad * 2

  const coordinates = samples.map((sample) => {
    const x = size.pad + ((sample.at - samples[0].at) / spanX) * usableWidth
    // A series that never moved has no range to scale into: draw it down the
    // middle rather than dividing by zero.
    const y = spanY
      ? size.pad + (1 - (sample.value - low) / spanY) * usableHeight
      : size.pad + usableHeight / 2
    return { x, y }
  })

  const line = coordinates.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
  const area = `${size.pad},${size.height - size.pad} ${line} ${(size.width - size.pad).toFixed(2)},${size.height - size.pad}`
  const end = coordinates[coordinates.length - 1]

  // The date is only named when the series really carried timestamps; without
  // them the x axis is just position and quoting a date would invent one.
  const from = timed ? ` (desde ${formatDateTime(new Date(samples[0].at).toISOString())})` : ''
  const description =
    `Evolución del precio: ${samples.length} registros${from}, ` +
    `de ${formatPrice(first, currency)} a ${formatPrice(last, currency)}.`

  return (
    <svg
      className={`sparkline sparkline--${variant} sparkline--${tone}`}
      viewBox={`0 0 ${size.width} ${size.height}`}
      width={size.width}
      height={size.height}
      role="img"
      aria-label={description}
    >
      <polygon className="sparkline__area" points={area} />
      <polyline className="sparkline__line" points={line} />
      <circle className="sparkline__end" cx={end.x} cy={end.y} r={size.dot} />
    </svg>
  )
}
