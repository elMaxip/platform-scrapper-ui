import { describe, expect, it } from 'vitest'
import type { Group } from './groups'
import type { Listing } from './normalize'
import { bestOpportunity, groupLowSeries, isLowestOf, matchesFilter, weekActivity } from './overview'

function listing(over: Partial<Listing>): Listing {
  return {
    key: 'facebook:1',
    marketplace: 'facebook',
    matched: true,
    priceValue: 100,
    priceDropValue: null,
    priceDroppedAt: 0,
    firstSeenMs: 0,
    price_points: [],
    ...over,
  } as Listing
}

function group(id: string, listings: Listing[], over: Partial<Group> = {}): Group {
  return { id, name: id, kind: 'search', listings, rejected: [], dropCount: 0, ...over } as Group
}

describe('bestOpportunity', () => {
  it('elige el grupo que más baja de su objetivo', () => {
    const a = group('a', [listing({ key: 'facebook:a', priceValue: 90 })])
    const b = group('b', [listing({ key: 'facebook:b', priceValue: 60 })])
    const best = bestOpportunity([a, b], { a: { facebook: 100 }, b: { facebook: 100 } })
    expect(best?.group.id).toBe('b')
    expect(best?.listing.key).toBe('facebook:b')
    expect(best?.difference).toBe(-40)
  })

  it('sobre el objetivo no es oportunidad contra el objetivo: cae al promedio', () => {
    const a = group('a', [listing({ priceValue: 120 })], { avgPrice: 120, pricedCount: 1 })
    expect(bestOpportunity([a], { a: { facebook: 100 } })).toBeNull()
  })

  it('justo en el objetivo sí cuenta', () => {
    const a = group('a', [listing({ priceValue: 100 })])
    expect(bestOpportunity([a], { a: { facebook: 100 } })?.difference).toBe(0)
  })

  it('sin objetivos compara contra el promedio del grupo, en proporción', () => {
    const cheapPhone = group(
      'a',
      [listing({ key: 'facebook:a1', priceValue: 900 }), listing({ key: 'facebook:a2', priceValue: 1100 })],
      { avgPrice: 1000, pricedCount: 2 },
    )
    const cheapGame = group(
      'b',
      [listing({ key: 'facebook:b1', priceValue: 50 }), listing({ key: 'facebook:b2', priceValue: 150 })],
      { avgPrice: 100, pricedCount: 2 },
    )
    const best = bestOpportunity([cheapPhone, cheapGame], {})
    expect(best?.basis).toBe('average')
    expect(best?.group.id).toBe('b')
    expect(best?.listing.key).toBe('facebook:b1')
    expect(best?.difference).toBe(-50)
  })

  it('un grupo de una sola publicación no tiene contra qué compararse', () => {
    const a = group('a', [listing({})], { avgPrice: 100, pricedCount: 1 })
    expect(bestOpportunity([a], {})).toBeNull()
  })

  it('el objetivo gana sobre el promedio', () => {
    const a = group('a', [listing({ priceValue: 90 }), listing({ key: 'facebook:2', priceValue: 300 })], {
      avgPrice: 195,
      pricedCount: 2,
    })
    expect(bestOpportunity([a], { a: { facebook: 100 } })?.basis).toBe('target')
  })
})

describe('weekActivity', () => {
  const now = new Date(2026, 10, 29, 15, 0).getTime()
  const at = (day: number, hour = 10) => new Date(2026, 10, day, hour).getTime()

  it('cuenta por día calendario, de más viejo a hoy', () => {
    const week = weekActivity(
      [
        listing({ firstSeenMs: at(29, 1) }),
        listing({ firstSeenMs: at(29, 14) }),
        listing({ firstSeenMs: at(23) }),
        // Fuera de la semana.
        listing({ firstSeenMs: at(22) }),
      ],
      now,
    )
    expect(week.days).toHaveLength(7)
    expect(week.days.map((day) => day.count)).toEqual([1, 0, 0, 0, 0, 0, 2])
    expect(week.days[6].label).toBe('Dom')
    expect(week.total).toBe(3)
  })

  it('no cuenta las descartadas', () => {
    const week = weekActivity([listing({ firstSeenMs: at(28), matched: false })], now)
    expect(week.total).toBe(0)
  })

  it('las bajadas cuentan por cuándo se registró el cambio', () => {
    const week = weekActivity(
      [
        listing({ priceDropValue: 5, priceDroppedAt: at(27) }),
        listing({ priceDropValue: 5, priceDroppedAt: at(10) }),
        listing({ priceDropValue: null, priceDroppedAt: at(27) }),
      ],
      now,
    )
    expect(week.drops).toBe(1)
  })
})

describe('matchesFilter', () => {
  const targets = { a: { facebook: 100 } }
  it('bajo el objetivo mira el mejor precio contra el objetivo', () => {
    expect(matchesFilter(group('a', [listing({ priceValue: 80 })]), 'under', targets)).toBe(true)
    expect(matchesFilter(group('a', [listing({ priceValue: 180 })]), 'under', targets)).toBe(false)
    expect(matchesFilter(group('b', [listing({ priceValue: 80 })]), 'under', targets)).toBe(false)
  })

  it('con bajadas y por tipo', () => {
    expect(matchesFilter(group('a', [], { dropCount: 2 }), 'drops', targets)).toBe(true)
    expect(matchesFilter(group('a', []), 'drops', targets)).toBe(false)
    expect(matchesFilter(group('a', [], { kind: 'tracker' }), 'tracker', targets)).toBe(true)
    expect(matchesFilter(group('a', []), null, targets)).toBe(true)
  })
})

describe('groupLowSeries', () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.UTC(2026, 10, 29)
  const iso = (ms: number) => new Date(ms).toISOString()

  it('sigue el mínimo del grupo y abre con el vigente al empezar la ventana', () => {
    const a = listing({
      key: 'facebook:a',
      price_points: [
        { ts: iso(now - 40 * day), price: '500' },
        { ts: iso(now - 10 * day), price: '300' },
      ],
    })
    const b = listing({
      key: 'facebook:b',
      price_points: [
        { ts: iso(now - 20 * day), price: '400' },
        { ts: iso(now - 5 * day), price: '450' },
      ],
    })
    const series = groupLowSeries(group('g', [a, b]), now)
    expect(series.map((sample) => sample.value)).toEqual([500, 400, 300])
    expect(series[0].at).toBe(now - 30 * day)
    expect(isLowestOf(series, 300)).toBe(true)
    expect(isLowestOf(series, 350)).toBe(false)
  })

  it('una publicación sin serie cuenta desde que apareció', () => {
    const a = listing({ price_points: [], priceValue: 70, firstSeenMs: now - 2 * day })
    expect(groupLowSeries(group('g', [a]), now)).toEqual([{ value: 70, at: now - 2 * day }])
  })

  it('no cuenta las descartadas', () => {
    const a = listing({ matched: false, price_points: [{ ts: iso(now - day), price: '10' }] })
    expect(groupLowSeries(group('g', [a]), now)).toEqual([])
  })
})
