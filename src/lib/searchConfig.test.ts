// Lo que una búsqueda escribe y lee de su propia sección.
//
// Casi todo esto ya estaba probado indirectamente; lo que trae este archivo son
// las cuatro reglas de palabras nuevas, y lo que hay que sostener sobre ellas es
// la compatibilidad: una búsqueda escrita antes de que existieran tiene que
// guardarse exactamente igual que antes. Un archivo que gana cuatro claves
// vacías al abrir y cerrar un formulario no es un archivo que alguien pueda
// seguir editando a mano.

import { describe, expect, it } from 'vitest'
import type { ConfigSection } from '../api/config'
import { draftFromSection, emptyDraft, toSectionFields } from './searchConfig'

function sectionOf(fields: Record<string, unknown>): ConfigSection {
  return {
    name: 'item.ps5',
    prefix: 'item',
    suffix: 'ps5',
    line_start: 0,
    line_end: 10,
    fields,
  } as ConfigSection
}

describe('las reglas de palabras', () => {
  it('lee las seis claves', () => {
    const draft = draftFromSection(
      sectionOf({
        search_phrases: ['ps5'],
        keywords: ['consola'],
        antikeywords: ['repuesto'],
        keywords_title: ['ps5'],
        keywords_description: ['sellado'],
        antikeywords_title: ['funda'],
        antikeywords_description: ['no enciende'],
      }),
    )
    expect(draft.keywords).toEqual(['consola'])
    expect(draft.antikeywords).toEqual(['repuesto'])
    expect(draft.keywords_title).toEqual(['ps5'])
    expect(draft.keywords_description).toEqual(['sellado'])
    expect(draft.antikeywords_title).toEqual(['funda'])
    expect(draft.antikeywords_description).toEqual(['no enciende'])
  })

  it('acepta una palabra suelta, como la acepta el monitor', () => {
    const draft = draftFromSection(
      sectionOf({ search_phrases: 'ps5', antikeywords_title: 'funda' }),
    )
    expect(draft.antikeywords_title).toEqual(['funda'])
  })

  it('una búsqueda vieja no gana claves nuevas al guardarse', () => {
    // La compatibilidad, en su forma más concreta: abrir y cerrar el formulario
    // de una búsqueda escrita antes de esto deja el archivo como estaba.
    const draft = draftFromSection(
      sectionOf({ search_phrases: ['ps5'], keywords: ['consola'], antikeywords: ['repuesto'] }),
    )
    const fields = toSectionFields(draft)
    expect(fields.keywords).toEqual(['consola'])
    expect(fields.antikeywords).toEqual(['repuesto'])
    expect(fields.keywords_title).toBeUndefined()
    expect(fields.keywords_description).toBeUndefined()
    expect(fields.antikeywords_title).toBeUndefined()
    expect(fields.antikeywords_description).toBeUndefined()
  })

  it('escribe solo las que tienen algo', () => {
    const draft = emptyDraft('ps5')
    draft.search_phrases = ['ps5']
    draft.antikeywords_title = ['funda', 'carcasa']
    const fields = toSectionFields(draft)
    expect(fields.antikeywords_title).toEqual(['funda', 'carcasa'])
    expect(fields.keywords).toBeUndefined()
    expect(fields.antikeywords).toBeUndefined()
  })

  it('las seis sobreviven una vuelta completa', () => {
    const draft = emptyDraft('ps5')
    draft.search_phrases = ['ps5']
    draft.keywords = ['consola']
    draft.antikeywords = ['repuesto']
    draft.keywords_title = ['ps5']
    draft.keywords_description = ['sellado']
    draft.antikeywords_title = ['funda']
    draft.antikeywords_description = ['no enciende']

    const again = draftFromSection(sectionOf(toSectionFields(draft) as Record<string, unknown>))
    expect(again.keywords_title).toEqual(['ps5'])
    expect(again.keywords_description).toEqual(['sellado'])
    expect(again.antikeywords_title).toEqual(['funda'])
    expect(again.antikeywords_description).toEqual(['no enciende'])
  })

  it('no quedan como claves desconocidas que se arrastren aparte', () => {
    // `extras` es lo que el formulario no maneja y devuelve intacto. Si una de
    // las claves nuevas cayera ahí se escribiría dos veces.
    const draft = draftFromSection(
      sectionOf({ search_phrases: ['ps5'], keywords_title: ['ps5'] }),
    )
    expect(draft.extras.keywords_title).toBeUndefined()
  })
})
