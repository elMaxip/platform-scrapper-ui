// Qué marca el editor como cambiado. Lo que hay que sostener es que una
// búsqueda abierta y no tocada no tiene ningún cambio — un punto naranja en un
// campo que nadie editó es peor que no marcar nada — y que lo que no significa
// nada para el monitor (los restos de un intervalo fijo) no cuente.

import { describe, expect, it } from 'vitest'
import { emptyPlatformDraft } from './platforms'
import { changeIndex, searchChanges } from './searchChanges'
import type { SearchDraft } from './searchConfig'
import { emptyDraft } from './searchConfig'

function base(): SearchDraft {
  const draft = emptyDraft()
  return {
    ...draft,
    name: 'ps5',
    search_phrases: ['ps5 slim'],
    antikeywords: ['repuesto'],
    platforms: {
      facebook: { ...emptyPlatformDraft(true), max_price: '500000' },
      lider: emptyPlatformDraft(false),
    },
  }
}

const LABELS = { facebook: 'Facebook', lider: 'Lider' }

describe('searchChanges', () => {
  it('no ve cambios en una búsqueda sin tocar', () => {
    expect(searchChanges(base(), base(), LABELS)).toEqual([])
  })

  it('nombra la plataforma y el valor de antes', () => {
    const after = base()
    after.platforms = {
      ...after.platforms,
      facebook: { ...after.platforms.facebook, max_price: '480000' },
    }
    const [change] = searchChanges(base(), after, LABELS)
    expect(change.key).toBe('platforms.facebook.max_price')
    expect(change.summary).toBe('Facebook: precio máximo: 500000 → 480000')
    expect(change.note).toBe('Antes: 500000')
  })

  it('dice qué palabras entraron y cuáles salieron', () => {
    const after = { ...base(), antikeywords: ['pantalla rota'] }
    const change = changeIndex(searchChanges(base(), after, LABELS)).get('antikeywords')
    expect(change?.summary).toBe('Palabras excluidas: +“pantalla rota” −“repuesto”')
    expect(change?.note).toBe('Nueva: pantalla rota · Quitada: repuesto')
  })

  it('cuenta el orden de una lista, que en las de dos fases importa', () => {
    const before = { ...base(), rating: ['3', '4'] }
    const after = { ...base(), rating: ['4', '3'] }
    expect(searchChanges(before, after, LABELS)[0].summary).toBe('Puntaje mínimo: otro orden')
  })

  it('encender una tienda es un cambio, y sus campos ocultos no', () => {
    const after = base()
    after.platforms = { ...after.platforms, lider: { ...emptyPlatformDraft(true) } }
    expect(searchChanges(base(), after, LABELS).map((change) => change.summary)).toEqual([
      'Lider: encendida',
    ])
  })

  it('no cita los textos largos', () => {
    const after = { ...base(), description: 'Una PS5 con lector y dos controles.' }
    const [change] = searchChanges(base(), after, LABELS)
    expect(change.summary).toBe('Descripción para la IA: cambió')
    expect(change.note).toBe('Antes: vacío')
  })

  it('compara la programación por lo que significa', () => {
    const before = {
      ...base(),
      schedule: { mode: 'fixed' as const, interval: '2h', maxInterval: '9h', start_at: [] },
    }
    const after = { ...before, schedule: { ...before.schedule, maxInterval: '2h' } }
    expect(searchChanges(before, after, LABELS)).toEqual([])
  })

  it('dice cuando una búsqueda deja de seguir la general', () => {
    const after = {
      ...base(),
      schedule: { mode: 'fixed' as const, interval: '2h', maxInterval: '', start_at: [] },
    }
    const [change] = searchChanges(base(), after, LABELS)
    expect(change.key).toBe('schedule')
    expect(change.note).toBe('Antes: seguía la general')
    expect(searchChanges(after, base(), LABELS)[0].summary).toBe(
      'Programación: vuelve a la general',
    )
  })
})
