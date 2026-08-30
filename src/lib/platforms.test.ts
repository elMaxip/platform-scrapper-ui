// El precio objetivo vive dentro de la plataforma, no de la búsqueda.

import { describe, expect, it } from 'vitest'
import type { PlatformDraft } from './platforms'
import {
  emptyPlatformDraft,
  platformDraftFromFields,
  platformSummary,
  platformToFields,
  validatePlatformDraft,
} from './platforms'
import { CURRENCIES } from './searchConfig'

describe('precio objetivo por plataforma', () => {
  it('se lee de la subtabla de la plataforma', () => {
    const draft = platformDraftFromFields({ target_price: '350000' }, 'facebook')
    expect(draft.target_price).toBe('350000')
  })

  it('lo entienden las dos plataformas, con valores distintos', () => {
    const facebook = platformToFields(
      { ...emptyPlatformDraft(), target_price: '350000' },
      'facebook',
    )
    const mercadolibre = platformToFields(
      { ...emptyPlatformDraft(), target_price: '400000' },
      'mercadolibre',
    )
    expect(facebook.target_price).toBe('350000')
    expect(mercadolibre.target_price).toBe('400000')
  })

  it('en blanco no se escribe', () => {
    const fields = platformToFields(emptyPlatformDraft(), 'facebook')
    expect(fields.target_price).toBeUndefined()
  })

  it('sobrevive una vuelta completa', () => {
    const fields = platformToFields(
      { ...emptyPlatformDraft(), target_price: '350000' },
      'facebook',
    )
    const back = platformDraftFromFields(fields as Record<string, unknown>, 'facebook')
    expect(back.target_price).toBe('350000')
  })

  it('se valida como los demás precios', () => {
    const bad = { ...emptyPlatformDraft(), target_price: '$350.000', cities: [] }
    expect(validatePlatformDraft(bad, 'mercadolibre', CURRENCIES)).toBeTruthy()
    const good = { ...emptyPlatformDraft(), target_price: '350000' }
    expect(validatePlatformDraft(good, 'mercadolibre', CURRENCIES)).toBeNull()
  })

  it('aparece en el resumen de la búsqueda', () => {
    const draft = { ...emptyPlatformDraft(), target_price: '350000' }
    expect(platformSummary(draft, 'mercadolibre')).toContain('objetivo 350000')
  })
})

// --------------------------------------------------------------- monedas

describe('el precio y su moneda', () => {
  function draftWith(patch: Partial<PlatformDraft>): PlatformDraft {
    return { ...emptyPlatformDraft(true), cities: [], ...patch }
  }

  const santiago = { search_city: 'santiago', city_name: '', radius: '', currency: 'CLP' }
  const houston = { search_city: 'houston', city_name: '', radius: '', currency: 'USD' }

  it('acepta un número a secas', () => {
    const draft = draftWith({ min_price: '200000', cities: [santiago] })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toBeNull()
  })

  it('acepta un monto en la misma moneda que la ciudad', () => {
    // No hay conversión que hacer, así que la falta de tipo de cambio para CLP
    // no importa — y esto es exactamente lo que un usuario chileno escribe.
    const draft = draftWith({ max_price: '600000 CLP', cities: [santiago] })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toBeNull()
  })

  it('acepta un precio objetivo en una moneda sin tipo de cambio', () => {
    // Nunca se envía a ningún marketplace ni se convierte: es el número contra
    // el que la pantalla de resultados mide la publicación más barata.
    const draft = draftWith({ target_price: '350000 CLP', cities: [houston] })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toBeNull()
  })

  it('rechaza un monto que habría que convertir y no se puede', () => {
    const draft = draftWith({ max_price: '500 USD', cities: [santiago] })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toMatch(/tipo de cambio/)
  })

  it('acepta un monto que sí se puede convertir', () => {
    const draft = draftWith({ max_price: '500 USD', cities: [houston] })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toBeNull()
  })

  it('no dice nada cuando la ciudad no declara moneda', () => {
    // Sin moneda en la ciudad no hay conversión: el número se envía como está,
    // que es el comportamiento por defecto y el seguro.
    const draft = draftWith({
      max_price: '500 USD',
      cities: [{ search_city: 'santiago', city_name: '', radius: '', currency: '' }],
    })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toBeNull()
  })

  it('rechaza una moneda que el monitor no conoce', () => {
    const draft = draftWith({ max_price: '500 GALLEONS', cities: [santiago] })
    expect(validatePlatformDraft(draft, 'facebook', CURRENCIES)).toMatch(/no conoce/)
  })
})
