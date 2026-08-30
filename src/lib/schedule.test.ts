// Cuándo corre cada búsqueda, y qué significa no decirlo.
//
// La regla que ordena todo el archivo es una sola: **todas las casillas
// apagadas no es una programación vacía, es la ausencia de una**, y entonces
// vale la global. De ahí salen las dos cosas que hay que sostener y que son
// fáciles de romper sin darse cuenta: guardar la programación global no puede
// tocar las propias, y apagar las casillas de una búsqueda tiene que *borrar*
// sus tres claves en vez de copiarle los valores globales.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import type { Rewrite } from './configModel'
import { itemContent, readConfig, scheduleContent } from './configModel'
import {
  emptySchedule,
  hasSchedule,
  scheduleFromFields,
  scheduleToFields,
  validateOwnSchedule,
  validateSchedule,
} from './schedule'
import { draftFromSection, toSectionFields } from './searchConfig'

// --------------------------------------------------------- propia o heredada

describe('cuándo una búsqueda tiene programación propia', () => {
  it('no la tiene si no dice ninguna de las tres claves', () => {
    expect(hasSchedule(emptySchedule())).toBe(false)
    expect(scheduleFromFields({})).toBeNull()
  })

  it('la tiene con solo el intervalo fijo', () => {
    const draft = scheduleFromFields({ search_interval: '30m' })
    expect(draft).toEqual({ mode: 'fixed', interval: '30m', maxInterval: '30m', start_at: [] })
    expect(hasSchedule(draft!)).toBe(true)
  })

  it('la tiene con solo el rango aleatorio', () => {
    const draft = scheduleFromFields({ search_interval: '20m', max_search_interval: '60m' })
    expect(draft?.mode).toBe('random')
    expect(hasSchedule(draft!)).toBe(true)
  })

  it('la tiene con solo horarios fijos', () => {
    const draft = scheduleFromFields({ start_at: ['09:30'] })
    expect(draft).toEqual({ mode: 'off', interval: '', maxInterval: '', start_at: ['09:30'] })
    expect(hasSchedule(draft!)).toBe(true)
  })

  it('un horario en blanco no la enciende', () => {
    expect(hasSchedule({ ...emptySchedule(), start_at: ['   '] })).toBe(false)
  })
})

// -------------------------------------------------------------- validaciones

describe('las validaciones son las mismas que las de la global', () => {
  it('acepta que una búsqueda no diga nada, y la global no', () => {
    expect(validateOwnSchedule(emptySchedule())).toBeNull()
    expect(validateSchedule(emptySchedule())).toMatch(/al menos una modalidad/)
  })

  it('rechaza un intervalo que no se entiende, igual que arriba', () => {
    const draft = { ...emptySchedule(), mode: 'fixed' as const, interval: 'cuando sea' }
    expect(validateOwnSchedule(draft)).toBe(validateSchedule(draft))
    expect(validateOwnSchedule(draft)).toMatch(/no se entiende/)
  })

  it('rechaza un rango al revés, igual que arriba', () => {
    const draft = { mode: 'random' as const, interval: '2h', maxInterval: '20m', start_at: [] }
    expect(validateOwnSchedule(draft)).toMatch(/máximo tiene que ser mayor/)
  })

  it('rechaza un horario mal escrito aunque sea lo único encendido', () => {
    expect(validateOwnSchedule({ ...emptySchedule(), start_at: ['9:30am'] })).toMatch(
      /no es válido/,
    )
  })
})

describe('las dos modalidades de intervalo se excluyen', () => {
  it('el modo fijo escribe una sola clave, así que no hay rango que sortear', () => {
    expect(
      scheduleToFields({ mode: 'fixed', interval: '30m', maxInterval: '1h', start_at: [] }),
    ).toEqual({ search_interval: '30m', max_search_interval: undefined, start_at: undefined })
  })

  it('el modo aleatorio escribe las dos', () => {
    expect(
      scheduleToFields({ mode: 'random', interval: '20m', maxInterval: '1h', start_at: [] }),
    ).toEqual({ search_interval: '20m', max_search_interval: '1h', start_at: undefined })
  })

  it('apagado no escribe ninguna, aunque queden valores tecleados', () => {
    expect(
      scheduleToFields({ mode: 'off', interval: '20m', maxInterval: '1h', start_at: [] }),
    ).toEqual({ search_interval: undefined, max_search_interval: undefined, start_at: undefined })
  })
})

// ---------------------------------------------------- ida y vuelta en el ítem

function itemSection(fields: Record<string, unknown>): ConfigSection {
  return {
    name: 'item.ps5',
    prefix: 'item',
    suffix: 'ps5',
    line_start: 0,
    line_end: 10,
    fields,
  } as ConfigSection
}

describe('la sección de la búsqueda', () => {
  it('lee su programación propia y la devuelve igual', () => {
    const draft = draftFromSection(
      itemSection({ search_phrases: ['ps5'], search_interval: 1200, max_search_interval: 3600 }),
    )
    expect(draft.schedule.mode).toBe('random')
    const fields = toSectionFields(draft)
    expect(fields.search_interval).toBe(1200)
    expect(fields.max_search_interval).toBe(3600)
  })

  it('una búsqueda sin programación no gana tres claves al guardarla', () => {
    const draft = draftFromSection(itemSection({ search_phrases: ['ps5'] }))
    expect(draft.schedule).toEqual(emptySchedule())
    const fields = toSectionFields(draft)
    expect(fields.search_interval).toBeUndefined()
    expect(fields.max_search_interval).toBeUndefined()
    expect(fields.start_at).toBeUndefined()
  })

  it('las tres claves no caen en `extras`, que las escribiría dos veces', () => {
    const draft = draftFromSection(itemSection({ start_at: ['09:00'] }))
    expect(draft.extras).toEqual({})
  })
})

// ------------------------------------------------------ el archivo resultante

/**
 * Un `ConfigFile` como el que sirve el servidor: texto y rangos de línea.
 *
 * `line_end` es **exclusivo** y apunta al encabezado siguiente, igual que en
 * `config_api.py`: la línea en blanco que separa las secciones es parte de la
 * de arriba, y una sección escrita como si `line_end` fuera la última línea
 * deja esa última clave fuera del reemplazo.
 */
function fileOf(blocks: { header: string; fields: Record<string, unknown> }[]): ConfigFile {
  const lines: string[] = []
  const sections: ConfigSection[] = []
  for (const block of blocks) {
    const start = lines.length
    lines.push(`[${block.header}]`)
    for (const [key, value] of Object.entries(block.fields)) {
      lines.push(`${key} = ${JSON.stringify(value)}`)
    }
    lines.push('')
    const [prefix, ...rest] = block.header.split('.')
    sections.push({
      name: block.header,
      prefix,
      suffix: rest.join('.'),
      line_start: start,
      line_end: lines.length,
      fields: block.fields,
    } as ConfigSection)
  }
  return {
    content: lines.join('\n'),
    mtime: 1,
    has_masked_secrets: false,
    mask_token: '<REDACTED>',
    sections,
  }
}

const FILE = fileOf([
  { header: 'monitor', fields: { search_interval: '1h' } },
  { header: 'item.ps5', fields: { search_phrases: ['ps5'], search_interval: '30m' } },
  { header: 'item.bici', fields: { search_phrases: ['bicicleta'] } },
])

function textOf(result: Rewrite): string {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  return result.content
}

describe('guardar la programación global', () => {
  it('no toca la programación propia de una búsqueda', () => {
    const content = textOf(
      scheduleContent(readConfig(FILE), {
        mode: 'fixed',
        interval: '2h',
        maxInterval: '',
        start_at: [],
      }),
    )
    // La global cambió...
    expect(content).toMatch(/\[monitor][\s\S]*search_interval = "2h"/)
    // ...y la de la búsqueda sigue donde estaba.
    expect(content).toMatch(/\[item\.ps5][\s\S]*search_interval = "30m"/)
  })

  it('sí borra la de una sección de plataforma, que no es de nadie', () => {
    const model = readConfig(
      fileOf([
        { header: 'monitor', fields: {} },
        { header: 'marketplace.facebook', fields: { search_interval: '15m' } },
        { header: 'item.ps5', fields: { search_phrases: ['ps5'] } },
      ]),
    )
    const content = textOf(
      scheduleContent(model, { mode: 'fixed', interval: '2h', maxInterval: '', start_at: [] }),
    )
    expect(content).not.toMatch(/"15m"/)
  })
})

describe('guardar una búsqueda', () => {
  it('escribe su programación sin tocar la global ni la de las demás', () => {
    const model = readConfig(FILE)
    const content = textOf(
      itemContent(
        model,
        {
          ...draftFromSection(itemSection({ search_phrases: ['bicicleta'] })),
          name: 'bici',
          schedule: { mode: 'random', interval: '10m', maxInterval: '20m', start_at: [] },
        },
        'bici',
      ),
    )
    expect(content).toMatch(/\[item\.bici][\s\S]*search_interval = "10m"/)
    expect(content).toMatch(/\[item\.bici][\s\S]*max_search_interval = "20m"/)
    expect(content).toMatch(/\[monitor][\s\S]*search_interval = "1h"/)
    expect(content).toMatch(/\[item\.ps5][\s\S]*search_interval = "30m"/)
  })

  it('apagar todas las casillas borra sus claves en vez de copiar las globales', () => {
    const model = readConfig(FILE)
    const content = textOf(
      itemContent(
        model,
        {
          ...draftFromSection(itemSection({ search_phrases: ['ps5'], search_interval: '30m' })),
          name: 'ps5',
          schedule: emptySchedule(),
        },
        'ps5',
      ),
    )
    const item = content.slice(content.indexOf('[item.ps5]'), content.indexOf('[item.bici]'))
    expect(item).not.toMatch(/search_interval/)
    expect(item).not.toMatch(/start_at/)
    // Y la global, intacta: es a la que vuelve.
    expect(content).toMatch(/\[monitor][\s\S]*search_interval = "1h"/)
  })
})
