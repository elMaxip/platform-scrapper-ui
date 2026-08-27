// Lo que los filtros de la búsqueda descartaron no cuenta para nada.

import { describe, expect, it } from 'vitest'
import type { ListingRecord } from '../api/types'
import { allListings, buildGroups } from './groups'
import { buildListing } from './normalize'

function record(id: string, price: string, matched: boolean, item = 'ps5'): ListingRecord {
  return {
    key: `facebook:${id}`,
    marketplace: 'facebook',
    id,
    rev: 1,
    first_seen: '2026-01-01T00:00:00+00:00',
    last_seen: '2026-01-05T00:00:00+00:00',
    seen_count: 1,
    matched,
    items: [item],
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
    image: `http://img/${id}.jpg`,
    post_url: `https://example.test/${id}`,
    name: item,
  }
}

const group = (records: ListingRecord[]) => buildGroups(records.map(buildListing))[0]

function tracked(id: string, price: string, name: string): ListingRecord {
  return {
    ...record(id, price, true, name),
    key: `tracked:${id}`,
    marketplace: 'tracked',
  }
}

describe('de qué es cada tarjeta', () => {
  it('las publicaciones de una búsqueda son un grupo de búsqueda', () => {
    const [result] = buildGroups([record('1', '$100.000', true)].map(buildListing))
    expect(result.kind).toBe('search')
    expect(result.name).toBe('ps5')
  })

  it('un seguimiento sin grupo es una tarjeta suelta, no un grupo de uno', () => {
    // Abrirla lleva a la ficha de esa publicación: es lo único que hay dentro,
    // y tratarla como grupo costaba un click para llegar a ella.
    const [result] = buildGroups([tracked('a', '$9.000', 'sabana-negra')].map(buildListing))
    expect(result.kind).toBe('tracker')
    expect(result.name).toBe('sabana-negra')
  })

  it('dos seguimientos del mismo grupo son una sola tarjeta', () => {
    const groups = buildGroups(
      [tracked('a', '$9.000', 'sabana-falabella'), tracked('b', '$7.000', 'sabana-paris')].map(
        buildListing,
      ),
      new Map([
        ['sabana-falabella', 'Sábanas'],
        ['sabana-paris', 'Sábanas'],
      ]),
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].kind).toBe('trackerGroup')
    expect(groups[0].name).toBe('Sábanas')
    expect(groups[0].count).toBe(2)
    expect(groups[0].minPrice).toBe(7000)
  })

  it('un seguimiento sin grupo no se mezcla con los que sí lo tienen', () => {
    const groups = buildGroups(
      [tracked('a', '$9.000', 'sabana-falabella'), tracked('b', '$7.000', 'notebook')].map(
        buildListing,
      ),
      new Map([['sabana-falabella', 'Sábanas']]),
    )
    expect(groups.map((entry) => [entry.name, entry.kind]).sort()).toEqual([
      ['Sábanas', 'trackerGroup'],
      ['notebook', 'tracker'],
    ])
  })

  it('una búsqueda no se mezcla con un grupo de seguimientos', () => {
    // El backend prohíbe que se llamen igual; acá se comprueba que la
    // agrupación no los junte por su cuenta cuando no se llaman igual.
    const groups = buildGroups(
      [record('1', '$100.000', true), tracked('a', '$9.000', 'sabana-falabella')].map(
        buildListing,
      ),
      new Map([['sabana-falabella', 'Sábanas']]),
    )
    expect(groups).toHaveLength(2)
  })

  it('sin el mapa, un seguimiento sigue siendo su propia tarjeta', () => {
    // El mapa llega del config, que puede no haber cargado todavía.
    const [result] = buildGroups([tracked('a', '$9.000', 'sabana-negra')].map(buildListing))
    expect(result.kind).toBe('tracker')
  })
})

describe('publicaciones descartadas por los filtros', () => {
  it('las separa de las que pasaron', () => {
    const result = group([
      record('1', '$100.000', true),
      record('2', '$50.000', false),
      record('3', '$200.000', true),
    ])
    expect(result.listings.map((l) => l.id)).toEqual(['1', '3'])
    expect(result.rejected.map((l) => l.id)).toEqual(['2'])
    expect(result.count).toBe(2)
    expect(result.rejectedCount).toBe(1)
  })

  it('no entran en el precio mínimo, aunque sean las más baratas', () => {
    // El caso que motivó esto: una publicación excluida por palabra clave
    // rebajaba el "precio mínimo" del grupo a un precio que el usuario ya dijo
    // que no le interesa.
    const result = group([record('1', '$100.000', true), record('2', '$50.000', false)])
    expect(result.minPrice).toBe(100000)
  })

  it('no entran en el promedio ni en el máximo', () => {
    const result = group([
      record('1', '$100.000', true),
      record('2', '$300.000', true),
      record('3', '$900.000', false),
    ])
    expect(result.avgPrice).toBe(200000)
    expect(result.maxPrice).toBe(300000)
  })

  it('no cuentan como publicaciones del grupo', () => {
    const result = group([record('1', '$100.000', true), record('2', '$50.000', false)])
    expect(result.count).toBe(1)
    expect(result.pricedCount).toBe(1)
  })

  it('no aportan a la marca de "más barata"', () => {
    const result = group([record('1', '$100.000', true), record('2', '$50.000', false)])
    expect(result.listings[0].id).toBe('1')
  })

  it('no eligen la portada mientras haya una que pasó', () => {
    const result = group([record('1', '$100.000', true), record('2', '$50.000', false)])
    expect(result.cover?.id).toBe('1')
  })

  it('sí eligen la portada cuando todas fueron descartadas', () => {
    // Una tarjeta en blanco no explica nada; el chip de al lado sí.
    const result = group([record('1', '$100.000', false)])
    expect(result.cover?.id).toBe('1')
    expect(result.count).toBe(0)
    expect(result.rejectedCount).toBe(1)
  })

  it('el grupo sigue existiendo aunque no pase ninguna', () => {
    // Un filtro demasiado amplio tiene que verse, no vaciar la pantalla en
    // silencio.
    const groups = buildGroups([record('1', '$100.000', false)].map(buildListing))
    expect(groups).toHaveLength(1)
    expect(groups[0].minPrice).toBeNull()
  })

  it('allListings devuelve todo, para borrar y para las rutas', () => {
    const result = group([record('1', '$100.000', true), record('2', '$50.000', false)])
    expect(allListings(result).map((l) => l.id).sort()).toEqual(['1', '2'])
  })

  it('no aportan al desglose por plataforma', () => {
    const result = group([record('1', '$100.000', true), record('2', '$50.000', false)])
    expect(result.sources).toEqual([
      { source: expect.objectContaining({ id: 'facebook' }), count: 1 },
    ])
  })
})
