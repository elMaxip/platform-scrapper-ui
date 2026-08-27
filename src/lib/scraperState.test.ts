// Cómo se lee el estado que informa el scraper.

import { describe, expect, it } from 'vitest'
import type { AppliedChange, ConfigChange, LogRecord, ScraperSearch } from '../api/scraper'
import {
  appliedSentence,
  groupByItem,
  levelTone,
  mergeRecords,
  phaseLabel,
  phaseSentence,
  priceBandOf,
  queryOf,
} from './scraperState'

function record(id: number, levelno = 20): LogRecord {
  return {
    id,
    time: 1_700_000_000 + id,
    iso_time: '12:00:00',
    level: levelno >= 40 ? 'ERROR' : 'INFO',
    levelno,
    logger: 'monitor',
    message: `line ${id}`,
    location: 'monitor:1',
  }
}

function search(overrides: Partial<ScraperSearch> = {}): ScraperSearch {
  return {
    item: 'ps5',
    marketplace: 'facebook',
    market_type: 'facebook',
    enabled: true,
    search_phrases: ['playstation 5'],
    options: {},
    running: false,
    ...overrides,
  }
}

describe('mergeRecords', () => {
  it('keeps the records in the server’s order', () => {
    const merged = mergeRecords([record(1)], [record(3), record(2)])
    expect(merged.map((entry) => entry.id)).toEqual([1, 2, 3])
  })

  it('drops a record that arrived on the socket and again in the snapshot', () => {
    // The overlap that actually happens: the socket delivers a line while the
    // snapshot request that also contains it is still in flight.
    const merged = mergeRecords([record(1), record(2)], [record(2), record(3)])
    expect(merged.map((entry) => entry.id)).toEqual([1, 2, 3])
  })

  it('returns the same array when there is nothing new', () => {
    const existing = [record(1)]
    expect(mergeRecords(existing, [])).toBe(existing)
    expect(mergeRecords(existing, [record(1)])).toBe(existing)
  })

  it('drops the oldest once the buffer is full', () => {
    const merged = mergeRecords([record(1), record(2), record(3)], [record(4)], 3)
    expect(merged.map((entry) => entry.id)).toEqual([2, 3, 4])
  })
})

describe('levelTone', () => {
  it('separates the levels the console colours differently', () => {
    expect(levelTone(record(1, 10))).toBe('debug')
    expect(levelTone(record(1, 20))).toBe('info')
    expect(levelTone(record(1, 30))).toBe('warn')
    expect(levelTone(record(1, 40))).toBe('error')
    expect(levelTone(record(1, 50))).toBe('error')
  })
})

describe('groupByItem', () => {
  it('gathers a product’s platforms under it', () => {
    const groups = groupByItem([
      search({ marketplace: 'facebook' }),
      search({ marketplace: 'mercadolibre' }),
      search({ item: 'bici', marketplace: 'facebook' }),
    ])
    expect(groups.map((group) => group.item)).toEqual(['ps5', 'bici'])
    expect(groups[0].rows).toHaveLength(2)
  })

  it('is running when any one of its platforms is', () => {
    const groups = groupByItem([
      search({ marketplace: 'facebook', running: true }),
      search({ marketplace: 'mercadolibre' }),
    ])
    expect(groups[0].running).toBe(true)
    expect(groups[0].active).toBe(true)
  })

  it('is inactive only when every platform is switched off', () => {
    const groups = groupByItem([
      search({ marketplace: 'facebook', enabled: false }),
      search({ marketplace: 'mercadolibre', enabled: false }),
    ])
    expect(groups[0].active).toBe(false)
  })

  it('shows only the platforms the search actually runs on', () => {
    // The card used to list all four the monitor knows, three of them greyed
    // out -- a description of the menu rather than of this search.
    const groups = groupByItem([
      search({ marketplace: 'lider' }),
      search({ marketplace: 'sodimac' }),
      search({ marketplace: 'facebook', enabled: false }),
      search({ marketplace: 'mercadolibre', enabled: false }),
    ])
    expect(groups[0].rows.map((row) => row.marketplace)).toEqual(['lider', 'sodimac'])
    expect(groups[0].allRows).toHaveLength(4)
  })

  it('still shows a switched-off platform that is running anyway', () => {
    // A search deleted or switched off while a pass was under way. Hiding it
    // would claim the scraper had stopped doing something it is still doing.
    const groups = groupByItem([
      search({ marketplace: 'lider' }),
      search({ marketplace: 'facebook', enabled: false, running: true, removed: true }),
    ])
    expect(groups[0].rows.map((row) => row.marketplace)).toEqual(['lider', 'facebook'])
  })

  it('keeps a search whose platforms are all off, with nothing to list', () => {
    // It stays on screen saying "Desactivada": a card that vanished would look
    // like the search had been deleted.
    const groups = groupByItem([
      search({ marketplace: 'facebook', enabled: false }),
      search({ marketplace: 'mercadolibre', enabled: false }),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].rows).toEqual([])
    expect(groups[0].active).toBe(false)
  })

  it('has nothing to show when the scraper holds no searches', () => {
    expect(groupByItem([])).toEqual([])
  })
})

describe('queryOf', () => {
  it('lists the phrases the platform is actually asked', () => {
    expect(queryOf(search({ search_phrases: ['ps5', 'playstation'] }))).toBe('ps5, playstation')
  })

  it('falls back to the product name when the row carries no phrases', () => {
    // A search deleted mid-run is reported with no phrases; its name is still
    // the honest answer to "what is it searching for".
    expect(queryOf(search({ search_phrases: [], removed: true }))).toBe('ps5')
  })
})

describe('priceBandOf', () => {
  it('has nothing to say when the search filters no price', () => {
    expect(priceBandOf(search())).toBeNull()
  })

  it('shows both ends when both are set', () => {
    expect(priceBandOf(search({ options: { min_price: '100', max_price: '500' } }))).toBe(
      '100 – 500',
    )
  })

  it('shows the one end that is set', () => {
    expect(priceBandOf(search({ options: { max_price: '400000' } }))).toBe('hasta 400000')
    expect(priceBandOf(search({ options: { min_price: '50' } }))).toBe('desde 50')
  })

  it('passes a price with a currency through untouched', () => {
    // The loader keeps a price as a string precisely because it may carry one.
    expect(priceBandOf(search({ options: { max_price: '300 USD' } }))).toBe('hasta 300 USD')
  })
})

describe('phaseLabel', () => {
  it('names every phase the scraper reports', () => {
    expect(phaseLabel('waiting_for_config').text).toBe('Esperando configuración')
    expect(phaseLabel('searching').tone).toBe('ok')
    expect(phaseLabel('error').tone).toBe('bad')
  })

  it('still renders a phase this build has never heard of', () => {
    // The monitor can gain a phase without the interface being rebuilt; showing
    // its name is better than showing nothing.
    expect(phaseLabel('hibernating').text).toBe('hibernating')
  })
})

describe('phaseSentence', () => {
  it('tells the two ways of waiting for configuration apart', () => {
    // Both report the same phase; only the searches the scraper holds say
    // which one it is, and neither is a fault.
    const waiting = { name: 'waiting_for_config', detail: 'anything at all' }
    expect(phaseSentence(waiting, [])).toContain('No hay ninguna búsqueda configurada')
    expect(phaseSentence(waiting, [search({ enabled: false })])).toContain('desactivadas')
  })

  it('names what is being searched', () => {
    expect(phaseSentence({ name: 'searching', detail: 'ps5' })).toBe('Buscando “ps5”.')
  })

  it('still says something when the monitor sent no detail', () => {
    expect(phaseSentence({ name: 'searching', detail: '' })).toBe('Buscando.')
    expect(phaseSentence({ name: 'updating', detail: '' })).toBe(
      'Revisando publicaciones ya guardadas.',
    )
  })

  it('passes the loader’s own complaint through', () => {
    // The one detail this app could not have written itself, and the only
    // reason the error state is worth showing at all.
    const message = 'Config file contains an invalid section foo.'
    expect(phaseSentence({ name: 'error', detail: message })).toBe(message)
  })
})

// --------------------------------------------------------------------------
// "Tu cambio ya está en uso"
// --------------------------------------------------------------------------
//
// El monitor informa el cambio por partes y escribe su propio registro en
// inglés. La frase que ve el usuario se arma acá, y tiene que decir dos cosas
// sin ambigüedad: que el cambio *ya está corriendo* (no sólo guardado) y, si
// costó una búsqueda en curso, que esa búsqueda se detuvo a propósito.

function change(overrides: Partial<ConfigChange> = {}): ConfigChange {
  return {
    added: [],
    removed: [],
    enabled: [],
    disabled: [],
    modified: [],
    marketplaces: [],
    schedule: false,
    general: false,
    ...overrides,
  }
}

function applied(overrides: Partial<AppliedChange> = {}): AppliedChange {
  return {
    seq: 1,
    at: '2026-08-21T12:00:00+00:00',
    version: 'abc123',
    change: change(),
    interrupted: null,
    live: null,
    ...overrides,
  }
}

describe('appliedSentence', () => {
  it('siempre dice que el scraper ya está usando la configuración', () => {
    const text = appliedSentence(applied({ change: change({ general: true }) }))
    expect(text).toContain('ya la está usando')
  })

  it('nombra la búsqueda agregada', () => {
    const text = appliedSentence(
      applied({ change: change({ added: [{ item: 'bici', marketplace: 'facebook' }] }) }),
    )
    expect(text).toContain('se agregó la búsqueda “bici”')
  })

  it('usa el plural y la lista en español cuando hay varias', () => {
    const text = appliedSentence(
      applied({
        change: change({
          added: [
            { item: 'bici', marketplace: 'facebook' },
            { item: 'tele', marketplace: 'facebook' },
            { item: 'ps5', marketplace: 'facebook' },
          ],
        }),
      }),
    )
    expect(text).toContain('se agregaron las búsquedas “bici”, “tele” y “ps5”')
  })

  it('no repite un producto que está en varias plataformas', () => {
    // Una búsqueda en dos plataformas son dos pares, pero un solo producto:
    // el usuario editó una cosa y tiene que leer una cosa.
    const text = appliedSentence(
      applied({
        change: change({
          modified: [
            { item: 'ps5', marketplace: 'facebook' },
            { item: 'ps5', marketplace: 'mercadolibre' },
          ],
        }),
      }),
    )
    expect(text).toContain('se modificó la búsqueda “ps5”')
    expect(text).not.toContain('“ps5”, “ps5”')
  })

  it('combina varios tipos de cambio en una sola frase', () => {
    const text = appliedSentence(
      applied({
        change: change({
          added: [{ item: 'tele', marketplace: 'facebook' }],
          removed: [{ item: 'bici', marketplace: 'facebook' }],
          schedule: true,
        }),
      }),
    )
    expect(text).toContain('se agregó la búsqueda “tele”')
    expect(text).toContain('se eliminó la búsqueda “bici”')
    expect(text).toContain('cambió la frecuencia de búsqueda')
  })

  it('dice que se detuvo la búsqueda en curso y por qué', () => {
    const text = appliedSentence(
      applied({
        change: change({ removed: [{ item: 'ps5', marketplace: 'facebook' }] }),
        interrupted: { item: 'ps5', marketplace: 'facebook', reason: 'removed' },
      }),
    )
    expect(text).toContain('Se detuvo la búsqueda de “ps5”')
    expect(text).toContain('la eliminaste')
    expect(text).toContain('se pasa a la siguiente')
  })

  it('no inventa una interrupción cuando no la hubo', () => {
    const text = appliedSentence(
      applied({ change: change({ added: [{ item: 'tele', marketplace: 'facebook' }] }) }),
    )
    expect(text).not.toContain('Se detuvo')
  })

  it('sobrevive a un motivo que esta versión no conoce', () => {
    // El servidor puede agregar motivos; la frase tiene que seguir siendo una
    // frase, no un "undefined" en medio del paréntesis.
    const text = appliedSentence(
      applied({ interrupted: { item: 'ps5', marketplace: 'facebook', reason: 'vaya-usted-a-saber' } }),
    )
    expect(text).not.toContain('undefined')
    expect(text).toContain('Se detuvo la búsqueda de “ps5”')
  })

  it('dice algo útil cuando el cambio no se puede detallar', () => {
    // Un token cambiado no se ve en el resumen del scraper. "Se aplicó algo"
    // sigue siendo mejor que una frase vacía.
    const text = appliedSentence(applied({ change: change({ general: true }) }))
    expect(text).toContain('ajustes generales')
  })

  it('no menciona los ajustes generales cuando hay algo concreto que nombrar', () => {
    const text = appliedSentence(
      applied({
        change: change({ general: true, added: [{ item: 'tele', marketplace: 'facebook' }] }),
      }),
    )
    expect(text).not.toContain('ajustes generales')
  })

  it('nombra la plataforma cuando lo que cambió son sus ajustes', () => {
    const text = appliedSentence(applied({ change: change({ marketplaces: ['facebook'] }) }))
    expect(text).toContain('cambiaron los ajustes de facebook')
  })
})
