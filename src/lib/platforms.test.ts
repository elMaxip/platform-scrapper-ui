// El precio objetivo vive dentro de la plataforma, no de la búsqueda.

import { describe, expect, it } from 'vitest'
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
