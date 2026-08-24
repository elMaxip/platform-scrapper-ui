// La opción global de revisión de publicaciones, y cómo se escribe en el archivo.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { readConfig, scheduleContent, updatesContent } from './configModel'
import type { ReviewDraft } from './reviewSchedule'
import { defaultReview } from './reviewSchedule'
import { DEFAULT_RECHECK_INTERVAL, updatesFromFields, updatesToFields, validateUpdates } from './updates'

/**
 * A config file as the server would hand it over.
 *
 * Headers are scanned the way the monitor's own scanner does and the bodies are
 * left for the client parser, which is exactly the path a quoted header takes
 * in production.
 */
function file(content: string): ConfigFile {
  const lines = content.split('\n')
  const starts: number[] = []
  lines.forEach((line, index) => {
    if (/^\s*\[[^\]]+\]\s*$/.test(line)) starts.push(index)
  })
  const sections: ConfigSection[] = starts.map((start, index) => {
    const name = lines[start].trim().slice(1, -1)
    const [prefix, ...rest] = name.split('.')
    return {
      name,
      prefix,
      suffix: rest.join('.'),
      line_start: start,
      line_end: starts[index + 1] ?? lines.length,
      fields: {},
    }
  })
  return { content, mtime: 1, has_masked_secrets: false, mask_token: '<REDACTED>', sections }
}

const BASE = `[monitor]
search_interval = "30m"
max_search_interval = "1h"
proxy_server = "https://proxy.test"

[marketplace.facebook]
username = "someone"

[item.ps5]
search_phrases = ["ps5"]

[user.me]
pushbullet_token = "x"
`

describe('lectura', () => {
  it('lee los valores por defecto cuando el archivo no dice nada', () => {
    const draft = updatesFromFields({})
    expect(draft.parallel).toBe(true)
    expect(draft.recheckInterval).toBe(DEFAULT_RECHECK_INTERVAL)
  })

  it('solo un false explícito apaga la revisión en paralelo', () => {
    // Igual que en el cargador del monitor: una clave que el archivo no
    // menciona es el valor por defecto, y el valor por defecto está activado.
    expect(updatesFromFields({ parallel_listing_updates: false }).parallel).toBe(false)
    expect(updatesFromFields({ parallel_listing_updates: true }).parallel).toBe(true)
  })

  it('lee lo que el archivo sí dice', () => {
    const draft = updatesFromFields({
      parallel_listing_updates: true,
      listing_recheck_interval: '2h',
    })
    expect(draft).toEqual({ parallel: true, recheckInterval: '2h' })
  })
})

// The review schedule is written by the same form and therefore in the same
// call. These tests are about the update settings, so it stays at its default
// throughout and only has to be a valid draft.
const REVIEW: ReviewDraft = defaultReview()

describe('escritura', () => {
  it('escribe el interruptor aunque esté apagado', () => {
    // Ausente ya significa "apagado", pero un ajuste que el usuario decidió
    // debe verse en el archivo que él puede leer.
    expect(updatesToFields({ parallel: false, recheckInterval: '6h' })).toEqual({
      parallel_listing_updates: false,
      listing_recheck_interval: '6h',
    })
  })

  it('guarda un número de segundos como número', () => {
    expect(updatesToFields({ parallel: true, recheckInterval: '3600' }).listing_recheck_interval)
      .toBe(3600)
  })

  it('conserva la programación y lo que ningún formulario conoce', () => {
    const model = readConfig(file(BASE))
    const result = updatesContent(model, { parallel: true, recheckInterval: '2h' }, REVIEW)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('parallel_listing_updates = true')
    expect(result.content).toContain('listing_recheck_interval = "2h"')
    expect(result.content).toContain('search_interval = "30m"')
    expect(result.content).toContain('proxy_server = "https://proxy.test"')
  })

  it('crea [monitor] cuando el archivo no lo tiene', () => {
    const model = readConfig(file(BASE.slice(BASE.indexOf('[marketplace'))))
    const result = updatesContent(model, { parallel: true, recheckInterval: '2h' }, REVIEW)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('[monitor]')
    expect(result.content).toContain('parallel_listing_updates = true')
  })

  it('guardar la programación no borra estos ajustes', () => {
    const withUpdates = updatesContent(
      readConfig(file(BASE)),
      { parallel: true, recheckInterval: '2h' },
      REVIEW,
    )
    expect(withUpdates.ok).toBe(true)
    if (!withUpdates.ok) return

    const model = readConfig(file(withUpdates.content))
    const result = scheduleContent(model, {
      mode: 'fixed',
      interval: '15m',
      maxInterval: '15m',
      start_at: [],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('parallel_listing_updates = true')
    expect(result.content).toContain('listing_recheck_interval = "2h"')
    expect(result.content).toContain('search_interval = "15m"')
  })
})

describe('validación', () => {
  it('acepta segundos y frases', () => {
    expect(validateUpdates({ parallel: false, recheckInterval: '6h' })).toBeNull()
    expect(validateUpdates({ parallel: false, recheckInterval: '3600' })).toBeNull()
  })

  it('rechaza lo que el monitor no entiende', () => {
    expect(validateUpdates({ parallel: false, recheckInterval: 'a ratos' })).toBeTruthy()
    expect(validateUpdates({ parallel: false, recheckInterval: '' })).toBeTruthy()
  })
})
