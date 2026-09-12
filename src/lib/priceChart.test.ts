// El gráfico de precios: escalones, color y qué punto hay bajo el cursor.

import { describe, expect, it } from 'vitest'
import { INSET, layoutSeries, stepAt, toSeries, toneOf } from './priceChart'

const DAY = 24 * 60 * 60 * 1000
const T0 = Date.parse('2026-08-18T10:12:00+00:00')

function at(days: number): string {
  return new Date(T0 + days * DAY).toISOString()
}

describe('toSeries', () => {
  it('ordena por fecha y descarta lo que no es un precio', () => {
    const series = toSeries([
      { ts: at(3), price: '$430.000' },
      { ts: at(0), price: '$450.000' },
      { ts: at(1), price: 'Gratis' },
      { ts: at(2), price: 'Sin precio' },
    ])
    expect(series.timed).toBe(true)
    expect(series.samples.map((s) => s.value)).toEqual([450000, 0, 430000])
  })

  it('sin fechas legibles, la posición hace de eje', () => {
    const series = toSeries([
      { ts: '', price: '1000' },
      { ts: '', price: '900' },
    ])
    expect(series.timed).toBe(false)
    expect(series.samples.map((s) => s.at)).toEqual([0, 1])
  })
})

describe('toneOf', () => {
  it('juzga la serie entera, no el último tramo', () => {
    // Subió dos veces y bajó un poco: sigue más cara que al principio.
    const series = toSeries([
      { ts: at(0), price: '400' },
      { ts: at(1), price: '450' },
      { ts: at(2), price: '480' },
      { ts: at(3), price: '460' },
    ])
    expect(toneOf(series.samples)).toBe('up')
  })

  it('bajó, subió y sin cambio', () => {
    const of = (...prices: string[]) =>
      toneOf(toSeries(prices.map((price, i) => ({ ts: at(i), price }))).samples)
    expect(of('450', '420')).toBe('down')
    expect(of('420', '450')).toBe('up')
    expect(of('450', '450')).toBe('flat')
    expect(of('450')).toBe('flat')
  })
})

describe('layoutSeries', () => {
  const series = toSeries([
    { ts: at(0), price: '450.000' },
    { ts: at(10), price: '430.000' },
    { ts: at(20), price: '399.990' },
  ])

  it('dibuja escalones: plano hasta el cambio y recto hasta el nuevo precio', () => {
    const layout = layoutSeries(series, 248, 32)
    expect(layout.path).toMatch(/^M[\d.]+ [\d.]+( H[\d.]+ V[\d.]+){2} H246$/)
    // El más caro arriba, el más barato abajo.
    expect(layout.steps[0].y).toBe(INSET)
    expect(layout.steps[2].y).toBe(32 - INSET)
  })

  it('sin saber hasta cuándo rige, el último precio se queda con una cola', () => {
    const layout = layoutSeries(series, 248, 32)
    const last = layout.steps[2].x
    expect(last).toBeLessThan(248 - INSET)
    expect(last).toBeGreaterThan(200)
  })

  it('con la última vez vista, el eje llega hasta ese momento', () => {
    const layout = layoutSeries(series, 248, 32, T0 + 40 * DAY)
    // El último cambio fue a mitad del eje.
    expect(layout.steps[2].x).toBeCloseTo(INSET + (248 - INSET * 2) / 2, 1)
  })

  it('una serie que nunca se movió va por el medio', () => {
    const flat = toSeries([
      { ts: at(0), price: '100' },
      { ts: at(1), price: '100' },
    ])
    const layout = layoutSeries(flat, 100, 32)
    expect(layout.steps.every((step) => step.y === 16)).toBe(true)
  })

  it('una serie vacía no dibuja nada', () => {
    expect(layoutSeries(toSeries([]), 100, 32).path).toBe('')
  })
})

describe('stepAt', () => {
  const layout = layoutSeries(
    toSeries([
      { ts: at(0), price: '450' },
      { ts: at(10), price: '430' },
      { ts: at(20), price: '400' },
    ]),
    248,
    32,
    T0 + 20 * DAY,
  )

  it('devuelve el precio vigente en esa posición', () => {
    expect(stepAt(layout, 0)?.sample.value).toBe(450)
    expect(stepAt(layout, 60)?.sample.value).toBe(450)
    expect(stepAt(layout, 130)?.sample.value).toBe(430)
    expect(stepAt(layout, 247)?.sample.value).toBe(400)
  })

  it('sin escalones no hay punto', () => {
    expect(stepAt(layoutSeries(toSeries([]), 100, 32), 10)).toBeNull()
  })
})
