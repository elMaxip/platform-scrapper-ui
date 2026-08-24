// Lo que la interfaz deriva de la serie de precios que guarda el scraper.

import { describe, expect, it } from 'vitest'
import type { ListingRecord, PricePoint } from '../api/types'
import { buildListing } from './normalize'

function record(points: PricePoint[], price: string): ListingRecord {
  return {
    key: 'facebook:1',
    marketplace: 'facebook',
    id: '1',
    rev: 1,
    first_seen: '2026-01-01T00:00:00+00:00',
    last_seen: '2026-01-05T00:00:00+00:00',
    seen_count: points.length,
    matched: true,
    items: ['ps5'],
    history: [],
    price_points: points,
    rating: null,
    notified: {},
    title: 'PS5',
    price,
    description: '',
    location: 'Ñuñoa, RM',
    seller: 'Ana',
    condition: 'used_good',
    image: '',
    post_url: 'https://www.facebook.com/marketplace/item/1/',
    name: 'ps5',
  }
}

const at = (n: number) => `2026-01-0${n}T00:00:00+00:00`

describe('cambios de precio', () => {
  it('reporta una bajada y no una subida', () => {
    const listing = buildListing(
      record([{ ts: at(1), price: '$100.000' }, { ts: at(2), price: '$80.000' }], '$80.000'),
    )
    expect(listing.priceDropValue).toBe(20000)
    expect(listing.priceRiseValue).toBeNull()
    expect(listing.previousPriceValue).toBe(100000)
  })

  it('reporta una subida y no una bajada', () => {
    const listing = buildListing(
      record([{ ts: at(1), price: '$80.000' }, { ts: at(2), price: '$95.000' }], '$95.000'),
    )
    expect(listing.priceRiseValue).toBe(15000)
    expect(listing.priceDropValue).toBeNull()
  })

  it('no reporta nada con un solo precio registrado', () => {
    const listing = buildListing(record([{ ts: at(1), price: '$80.000' }], '$80.000'))
    expect(listing.priceDropValue).toBeNull()
    expect(listing.priceRiseValue).toBeNull()
  })

  it('no reporta nada sin historial', () => {
    const listing = buildListing(record([], '$80.000'))
    expect(listing.priceDropValue).toBeNull()
    expect(listing.priceRiseValue).toBeNull()
  })

  it('no inventa un cambio cuando el precio no se movió', () => {
    // El monitor solo agrega un punto cuando el precio cambia, pero un texto
    // distinto para el mismo monto ("$80.000" y "80 000") sí agrega uno.
    const listing = buildListing(
      record([{ ts: at(1), price: '$80.000' }, { ts: at(2), price: '80 000' }], '80 000'),
    )
    expect(listing.priceDropValue).toBeNull()
    expect(listing.priceRiseValue).toBeNull()
  })

  it('compara con el punto anterior, no con el mínimo histórico', () => {
    const listing = buildListing(
      record(
        [
          { ts: at(1), price: '$100.000' },
          { ts: at(2), price: '$60.000' },
          { ts: at(3), price: '$70.000' },
        ],
        '$70.000',
      ),
    )
    expect(listing.priceRiseValue).toBe(10000)
    expect(listing.priceLowestEver).toBe(60000)
  })
})
