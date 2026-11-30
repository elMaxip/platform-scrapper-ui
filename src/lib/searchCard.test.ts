// La tarjeta de una búsqueda dice lo que el archivo dice, plataforma por plataforma.

import { describe, expect, it } from 'vitest'
import { BUILTIN_MARKETPLACES, emptyPlatformDraft } from './platforms'
import { emptyDraft } from './searchConfig'
import {
  aiText,
  exclusionChips,
  formatAmount,
  platformRows,
  previewList,
  priceRange,
  scheduleLine,
} from './searchCard'

function draftWith(platforms: Record<string, ReturnType<typeof emptyPlatformDraft>>) {
  return { ...emptyDraft('ps5'), platforms }
}

describe('el rango de precio', () => {
  it('no inventa una moneda que el archivo no nombra', () => {
    expect(priceRange('300000', '500000')).toBe('300.000 a 500.000')
    expect(priceRange('', '260000')).toBe('Hasta 260.000')
    expect(priceRange('1000', '')).toBe('Desde 1.000')
    expect(priceRange('', '')).toBe('Cualquiera')
  })

  it('un mínimo de cero es cero, no "gratis"', () => {
    expect(formatAmount('0')).toBe('0')
  })

  it('un valor que no es número se muestra tal cual', () => {
    expect(formatAmount('300 USD')).toBe('300 USD')
  })
})

describe('las filas por plataforma', () => {
  it('solo las plataformas encendidas, en el orden del archivo', () => {
    const facebook = emptyPlatformDraft(true)
    facebook.cities = [{ search_city: 'santiago', city_name: 'Santiago', radius: '40', currency: '' }]
    facebook.condition = ['used_good']
    const lider = emptyPlatformDraft(true)
    lider.max_price = '250000'
    const draft = draftWith({
      facebook,
      mercadolibre: emptyPlatformDraft(false),
      lider,
    })
    const rows = platformRows(draft, BUILTIN_MARKETPLACES)
    expect(rows.map((row) => row.name)).toEqual(['facebook', 'lider'])
    expect(rows[0].where).toBe('Santiago, radio 40')
    expect(rows[0].condition).toBe('Usado - Buen estado')
    expect(rows[1]).toMatchObject({ price: 'Hasta 250.000', condition: 'Nuevo', where: 'Todo el catálogo' })
  })

  it('Mercado Libre dice el país de su sitio', () => {
    const ml = emptyPlatformDraft(true)
    ml.site = 'MLA'
    ml.free_shipping = 'true'
    const [row] = platformRows(draftWith({ mercadolibre: ml }), BUILTIN_MARKETPLACES)
    expect(row.where).toBe('Argentina · envío gratis')
    expect(row.condition).toBe('Cualquiera')
  })

  it('el objetivo y los precios excluidos van como notas del precio', () => {
    const facebook = emptyPlatformDraft(true)
    facebook.target_price = '350000'
    facebook.excluded_price_patterns = ['999999']
    facebook.excluded_price_pattern_sets = ['basura']
    const [row] = platformRows(draftWith({ facebook }), BUILTIN_MARKETPLACES)
    expect(row.priceNotes).toEqual(['objetivo 350.000', '1 precio excluido', 'basura'])
  })
})

describe('cuándo corre', () => {
  it('sin claves propias, nombra la general', () => {
    expect(scheduleLine(emptyDraft('x'), 'cada 30 min')).toEqual({
      own: false,
      text: 'General, cada 30 min',
    })
  })

  it('con una propia, dice que es propia', () => {
    const draft = emptyDraft('x')
    draft.schedule = { ...draft.schedule, mode: 'fixed', interval: '2h' }
    const line = scheduleLine(draft, 'cada 30 min')
    expect(line.own).toBe(true)
    expect(line.text.startsWith('Propia, cada')).toBe(true)
  })
})

describe('el resto de la tarjeta', () => {
  it('el filtro con IA con su nota mínima', () => {
    const draft = { ...emptyDraft('x'), ai: ['claude'], rating: ['3'] }
    expect(aiText(draft)).toBe('claude, nota 3 o más')
    expect(aiText(emptyDraft('x'))).toBeNull()
  })

  it('las palabras descartadas de las tres claves, con dónde miran', () => {
    const draft = {
      ...emptyDraft('x'),
      antikeywords: ['repuesto'],
      antikeywords_title: ['funda', 'funda'],
    }
    expect(exclusionChips(draft)).toEqual([
      { word: 'repuesto', scope: 'Título y descripción' },
      { word: 'funda', scope: 'Solo el título' },
    ])
  })

  it('"+N más" solo cuando esconde más de una', () => {
    expect(previewList([1, 2, 3, 4], false)).toEqual({ shown: [1, 2, 3, 4], hidden: 0 })
    expect(previewList([1, 2, 3, 4, 5, 6], false)).toEqual({ shown: [1, 2, 3], hidden: 3 })
    expect(previewList([1, 2, 3, 4, 5, 6], true).hidden).toBe(0)
  })
})
