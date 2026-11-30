// Cómo se movió el precio de una publicación, en miniatura.
//
// The data is already here: every record the feed sends carries its whole
// `price_points` series (the monitor only appends to it when the price actually
// changes, so it is short), which is why a card can draw this without a request
// of its own and a hundred cards cost a hundred loops rather than a hundred
// fetches.
//
// It is the "Gráfico de precio" of `design/scrapper.pen`: a step line — each
// price held flat until the next one replaced it, which is what a price series
// *is*; a slope between two sightings would claim it drifted — with the first
// price under the left end and the current one under the right, coloured by
// where the series ended up. Hovering names the price under the cursor, in a
// tooltip that sits at the step where that price took effect.
//
// Drawn by hand rather than with a charting library on purpose. The project has
// no runtime dependencies, and what is needed here is one path, one dot and one
// box: no axes, no ticks, no layout engine. The arithmetic is in
// `lib/priceChart.ts`, where it is tested; this file only measures its box,
// renders the SVG and follows the pointer.

import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, RefObject } from 'react'
import type { PricePoint } from '../api/types'
import { formatDateTime, formatDay, formatPrice } from '../lib/format'
import { layoutSeries, stepAt, toSeries, toneOf } from '../lib/priceChart'
import type { Step } from '../lib/priceChart'

interface Size {
  height: number
  /** What to draw at until the box has been measured. */
  fallbackWidth: number
}

const SIZES: Record<'card' | 'detail', Size> = {
  card: { height: 32, fallbackWidth: 248 },
  // The detail chart is the lit panel's whole body in the design, so it gets
  // the height to show a small move as a step and not as a ripple.
  detail: { height: 180, fallbackWidth: 755 },
}

/**
 * The width of an element, kept current.
 *
 * The chart fills whatever it is put in — a 248px card body or a 755px panel —
 * and a step line has to be drawn in real pixels: stretching a fixed viewBox
 * would turn the 2px stroke into something different on every card.
 */
function useWidth(fallback: number): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(fallback)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      const next = Math.round(element.getBoundingClientRect().width)
      if (next > 0) setWidth(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return [ref, width]
}

interface SparklineProps {
  points: PricePoint[]
  /** Currency label for the prices shown. */
  currency?: string
  variant?: 'card' | 'detail'
  /**
   * When the listing was last seen, in ms. With it the x axis runs up to that
   * moment, so the chart says how long the current price has held.
   */
  until?: number
}

export function Sparkline({ points, currency = '', variant = 'card', until }: SparklineProps) {
  const size = SIZES[variant]
  const [boxRef, width] = useWidth(size.fallbackWidth)
  const [hover, setHover] = useState<Step | null>(null)

  const series = toSeries(points)
  const { samples, timed } = series

  // One reading is not a trend. Say so instead of drawing a flat line that
  // would read as "the price has been stable", which is a different claim.
  if (samples.length < 2) {
    return (
      <p className={`sparkline__none sparkline__none--${variant}`}>
        {samples.length === 1 ? 'Un solo precio registrado' : 'Sin historial de precios'}
      </p>
    )
  }

  const tone = toneOf(samples)
  const layout = layoutSeries(series, width, size.height, timed ? until : undefined)
  const first = samples[0]
  const last = samples[samples.length - 1]

  // The date is only named when the series really carried timestamps; without
  // them the x axis is just position and quoting a date would invent one.
  const from = timed ? ` (desde ${formatDateTime(new Date(first.at).toISOString())})` : ''
  const description =
    `Evolución del precio: ${samples.length} registros${from}, ` +
    `de ${formatPrice(first.value, currency)} a ${formatPrice(last.value, currency)}.`

  const locate = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    setHover(stepAt(layout, event.clientX - rect.left))
  }

  // The tooltip sits beside its step: to the right and above by default, and
  // it flips to the left near the edge, or below when the step is high up, so
  // it never leaves the chart.
  const flip = hover !== null && hover.x > width * 0.6
  const below = hover !== null && variant === 'detail' && hover.y < size.height / 2

  return (
    <div className={`sparkline sparkline--${variant} sparkline--${tone}`}>
      <div
        className="sparkline__box"
        ref={boxRef}
        style={{ height: size.height }}
        onPointerMove={locate}
        onPointerEnter={locate}
        onPointerLeave={() => setHover(null)}
      >
        <svg
          className="sparkline__svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label={description}
        >
          <path className="sparkline__line" d={layout.path} />
        </svg>

        {hover && (
          <>
            <span className="sparkline__guide" style={{ left: hover.x }} aria-hidden="true" />
            <span
              className="sparkline__dot"
              style={{ left: hover.x, top: hover.y }}
              aria-hidden="true"
            />
            <div
              className={`sparkline__tip${flip ? ' sparkline__tip--left' : ''}${
                below ? ' sparkline__tip--below' : ''
              }`}
              style={{ left: hover.x, top: hover.y }}
              aria-hidden="true"
            >
              <span className="sparkline__tip-price num">
                {formatPrice(hover.sample.value, currency)}
              </span>
              {timed && (
                <span className="sparkline__tip-when">
                  {/* The step's date is when that price took effect, hence
                      "desde": it held from then until the next step. */}
                  {`desde el ${formatDateTime(new Date(hover.sample.at).toISOString())}`}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Antes a la izquierda, ahora a la derecha: los dos extremos de la línea,
          con su fecha cuando hay espacio para decirla. */}
      <div className="sparkline__legend">
        <span className="sparkline__before">
          {formatPrice(first.value, currency)}
          {variant === 'detail' && timed && ` · ${formatDay(first.at)}`}
        </span>
        <span className="sparkline__now">
          {formatPrice(last.value, currency)}
          {variant === 'detail' && timed && ` · ${formatDay(last.at)}`}
        </span>
      </div>
    </div>
  )
}
