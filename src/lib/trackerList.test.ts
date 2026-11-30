// La pantalla Seguimientos agrupa por el config y describe con la publicación.

import { describe, expect, it } from 'vitest'
import type { ListingRecord } from '../api/types'
import { buildListing } from './normalize'
import {
  availabilityText,
  priceChange,
  sectionOverline,
  stockAlertText,
  trackerGroupId,
  trackerSections,
  trackerSite,
} from './trackerList'
import { emptyTracker } from './trackers'

function tracked(id: string, name: string, lastSeen = '2026-01-05T00:00:00+00:00'): ListingRecord {
  return {
    key: `tracked:${id}`,
    marketplace: 'tracked',
    id,
    rev: 1,
    first_seen: '2026-01-01T00:00:00+00:00',
    last_seen: lastSeen,
    seen_count: 1,
    matched: true,
    items: [name],
    history: [],
    price_points: [],
    rating: null,
    notified: {},
    title: `Página ${id}`,
    price: '$10.000',
    description: '',
    location: '',
    seller: '',
    condition: '',
    image: '',
    post_url: '',
    name,
  }
}

const tracker = (name: string, group = '') => ({
  ...emptyTracker(name),
  url: `https://www.tienda.cl/${name}`,
  group,
})

describe('las secciones', () => {
  it('primero los grupos por nombre, al final las páginas sueltas', () => {
    const sections = trackerSections(
      [tracker('suelta'), tracker('b1', 'iPhone'), tracker('a1', 'Bosch'), tracker('b2', 'iPhone')],
      [],
    )
    expect(sections.map((section) => section.group)).toEqual(['Bosch', 'iPhone', null])
    expect(sections[1].rows.map((row) => row.tracker.name)).toEqual(['b1', 'b2'])
    expect(sectionOverline(sections[1])).toBe('Grupo, 2 páginas')
    expect(sectionOverline(sections[2])).toBe('Sin grupo, 1 página')
  })

  it('cada fila lleva la última publicación de ese seguimiento, o ninguna', () => {
    const listings = [
      tracked('viejo', 'uno', '2026-01-01T00:00:00+00:00'),
      tracked('nuevo', 'uno', '2026-01-09T00:00:00+00:00'),
    ].map(buildListing)
    const [section] = trackerSections([tracker('uno'), tracker('dos')], listings)
    expect(section.rows[0].listing?.id).toBe('nuevo')
    expect(section.rows[1].listing).toBeNull()
  })

  it('una publicación de búsqueda con el mismo nombre no es del seguimiento', () => {
    const search = { ...tracked('x', 'uno'), marketplace: 'facebook', key: 'facebook:x' }
    const [section] = trackerSections([tracker('uno')], [buildListing(search)])
    expect(section.rows[0].listing).toBeNull()
  })

  it('el grupo de Resultados es el del grupo, si tiene', () => {
    expect(trackerGroupId(tracker('uno', 'iPhone 13'))).toBe(trackerGroupId(tracker('dos', 'iphone 13')))
  })
})

describe('lo que dice cada fila', () => {
  it('el sitio sin www, o el archivo guardado', () => {
    expect(trackerSite('https://www.lider.cl/producto/1')).toBe('lider.cl')
    expect(trackerSite('file:///C:/paginas/sabana.html')).toBe('archivo guardado · sabana.html')
  })

  it('el aviso de stock es el del config', () => {
    expect(stockAlertText('')).toBe('Sin aviso de stock')
    expect(stockAlertText('1')).toBe('Avisa con 1 unidad o menos')
    expect(stockAlertText('5')).toBe('Avisa con 5 unidades o menos')
  })

  it('el cambio de precio, en la dirección en que fue', () => {
    const listing = buildListing(tracked('a', 'uno'))
    const fmt = (value: number) => String(value)
    expect(priceChange(listing, fmt)).toEqual({ tone: 'flat', text: 'sin cambios' })
    expect(priceChange({ ...listing, priceDropValue: 500 }, fmt)).toEqual({ tone: 'down', text: 'bajó 500' })
    expect(priceChange({ ...listing, priceRiseValue: 200 }, fmt)).toEqual({ tone: 'up', text: 'subió 200' })
  })

  it('la disponibilidad normalizada, en palabras', () => {
    expect(availabilityText('in_stock')).toBe('Se puede comprar')
    expect(availabilityText('https://schema.org/OutOfStock')).toBe('Agotado')
    expect(availabilityText('Preventa')).toBe('Preventa')
  })
})
