import { describe, expect, it } from 'vitest'
import type { Series } from './priceChart'
import { changeSinceFirst, spanDays, spanLabel, splitPrice } from './priceHistory'

const DAY = 24 * 60 * 60 * 1000

const timed: Series = {
  samples: [
    { value: 489990, at: 0 },
    { value: 449990, at: 10 * DAY },
    { value: 429990, at: 19 * DAY },
  ],
  timed: true,
}

describe('spanDays', () => {
  it('runs to the last sighting when it is later than the last change', () => {
    expect(spanDays(timed, 24 * DAY)).toBe(24)
  })
  it('ignores a sighting older than the last change', () => {
    expect(spanDays(timed, 5 * DAY)).toBe(19)
  })
  it('names no span for a series without timestamps', () => {
    expect(spanDays({ ...timed, timed: false })).toBeNull()
  })
})

describe('spanLabel', () => {
  it('reads in Spanish', () => {
    expect(spanLabel(24)).toBe('Últimos 24 días')
    expect(spanLabel(1)).toBe('Último día')
    expect(spanLabel(0)).toBe('Hoy')
    expect(spanLabel(null)).toBeNull()
  })
})

describe('changeSinceFirst', () => {
  it('is negative when the price went down', () => {
    expect(changeSinceFirst(timed)).toBe(-60000)
  })
  it('is zero for a single price', () => {
    expect(changeSinceFirst({ samples: [{ value: 1, at: 0 }], timed: false })).toBe(0)
  })
})

describe('splitPrice', () => {
  it('splits a leading symbol off', () => {
    expect(splitPrice('$429.990')).toEqual({ symbol: '$', amount: '429.990' })
    expect(splitPrice('US$ 12,50')).toEqual({ symbol: 'US$', amount: '12,50' })
  })
  it('leaves everything else whole', () => {
    expect(splitPrice('429.990')).toEqual({ symbol: '', amount: '429.990' })
    expect(splitPrice('429.990 CLP')).toEqual({ symbol: '', amount: '429.990 CLP' })
    expect(splitPrice('Sin precio')).toEqual({ symbol: '', amount: 'Sin precio' })
    expect(splitPrice('Gratis')).toEqual({ symbol: '', amount: 'Gratis' })
  })
})
