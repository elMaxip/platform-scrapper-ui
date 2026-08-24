// El precio objetivo por plataforma, frente al mercado.

import { describe, expect, it } from 'vitest'
import type { ListingRecord } from '../api/types'
import { buildGroups } from './groups'
import { buildListing } from './normalize'
import type { TargetMap } from './targets'
import { headlineReading, readingsFor } from './targets'

function record(
  id: string,
  marketplace: string,
  price: string,
  matched = true,
): ListingRecord {
  return {
    key: `${marketplace}:${id}`,
    marketplace,
    id,
    rev: 1,
    first_seen: '2026-01-01T00:00:00+00:00',
    last_seen: '2026-01-05T00:00:00+00:00',
    seen_count: 1,
    matched,
    items: ['ps5'],
    history: [],
    price_points: [],
    rating: null,
    notified: {},
    title: `PS5 ${id}`,
    price,
    description: '',
    location: 'Ñuñoa, RM',
    seller: 'Ana',
    condition: '',
    image: '',
    post_url: `https://example.test/${id}`,
    name: 'ps5',
  }
}

function group(records: ListingRecord[]) {
  return buildGroups(records.map(buildListing))[0]
}

const targets: TargetMap = { ps5: { facebook: 350000, mercadolibre: 400000 } }

describe('lecturas del precio objetivo', () => {
  it('mide cada plataforma contra su propio objetivo', () => {
    const readings = readingsFor(
      group([record('1', 'facebook', '$320.000'), record('2', 'mercadolibre', '$430.000')]),
      targets,
    )
    const byName = Object.fromEntries(readings.map((r) => [r.marketplace, r.difference]))
    expect(byName).toEqual({ facebook: -30000, mercadolibre: 30000 })
  })

  it('no cruza plataformas: una ganga en Facebook no cumple el objetivo de ML', () => {
    const readings = readingsFor(
      group([record('1', 'facebook', '$100.000'), record('2', 'mercadolibre', '$430.000')]),
      targets,
    )
    const ml = readings.find((reading) => reading.marketplace === 'mercadolibre')
    expect(ml?.best).toBe(430000)
    expect(ml?.difference).toBe(30000)
  })

  it('solo cuenta publicaciones válidas', () => {
    // La más barata fue descartada por los filtros del monitor: se ve en el
    // grupo, pero no puede sostener un "$X por debajo del objetivo".
    const readings = readingsFor(
      group([
        record('1', 'facebook', '$120.000', false),
        record('2', 'facebook', '$320.000'),
      ]),
      targets,
    )
    expect(readings[0].best).toBe(320000)
  })

  it('deja la diferencia en null cuando no hay nada válido en esa plataforma', () => {
    const readings = readingsFor(group([record('1', 'facebook', '$320.000')]), targets)
    const ml = readings.find((reading) => reading.marketplace === 'mercadolibre')
    expect(ml?.best).toBeNull()
    expect(ml?.difference).toBeNull()
  })

  it('no dice nada de un grupo sin objetivo configurado', () => {
    expect(readingsFor(group([record('1', 'facebook', '$320.000')]), {})).toEqual([])
  })

  it('el titular es la mejor oferta respecto de su objetivo', () => {
    const readings = readingsFor(
      group([record('1', 'facebook', '$349.000'), record('2', 'mercadolibre', '$300.000')]),
      targets,
    )
    expect(headlineReading(readings)?.marketplace).toBe('mercadolibre')
  })

  it('el titular ignora plataformas sin publicaciones', () => {
    const readings = readingsFor(group([record('1', 'facebook', '$360.000')]), targets)
    expect(headlineReading(readings)?.marketplace).toBe('facebook')
  })

  it('no hay titular cuando ninguna plataforma tiene precios', () => {
    const readings = readingsFor(group([record('1', 'facebook', 'Sin precio')]), targets)
    expect(headlineReading(readings)).toBeNull()
  })
})
