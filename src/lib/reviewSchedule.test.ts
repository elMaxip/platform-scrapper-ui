// La programación de la revisión: leerla, escribirla y validarla.
//
// Deliberately the same three modes as the search schedule, and deliberately a
// separate set of keys: `review.py` reads these and nothing else, and a shared
// set with a flag saying which schedule it meant is exactly how the wrong one
// ends up being changed.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { readConfig, updatesContent } from './configModel'
import {
  DEFAULT_REVIEW_BATCH,
  defaultReview,
  reviewFromFields,
  reviewSummary,
  reviewToFields,
  validateReview,
} from './reviewSchedule'

const BASE = `[monitor]
search_interval = "30m"
proxy_server = "https://proxy.test"

[marketplace.facebook]
username = "me@example.com"

[user.me]
pushbullet_token = "xxxx"
`

function file(content: string): ConfigFile {
  const lines = content.split('\n')
  const headers: { name: string; line: number }[] = []
  lines.forEach((line, index) => {
    const match = /^\[([^\]]+)\]/.exec(line)
    if (match) headers.push({ name: match[1], line: index })
  })
  const sections: ConfigSection[] = headers.map((header, index) => {
    const [prefix, ...rest] = header.name.split('.')
    return {
      name: header.name,
      prefix,
      suffix: rest.join('.'),
      line_start: header.line,
      line_end: headers[index + 1]?.line ?? lines.length,
      fields: {},
    }
  })
  return { content, mtime: 1, has_masked_secrets: false, mask_token: '<REDACTED>', sections }
}

describe('lectura', () => {
  it('un archivo que no dice nada deja al monitor con sus valores', () => {
    // `null`, no un borrador con los defaults: "no configurado" y "configurado
    // igual que el default" son estados distintos, y el formulario lo dice.
    expect(reviewFromFields({})).toBeNull()
    expect(readConfig(file(BASE)).review).toBeNull()
  })

  it('dos intervalos distintos son un rango al azar', () => {
    const draft = reviewFromFields({
      listing_review_interval: '30m',
      listing_review_max_interval: '90m',
    })
    expect(draft?.mode).toBe('random')
    expect(draft?.interval).toBe('30m')
    expect(draft?.maxInterval).toBe('90m')
  })

  it('un solo intervalo es fijo', () => {
    expect(reviewFromFields({ listing_review_interval: '2h' })?.mode).toBe('fixed')
  })

  it('dos intervalos iguales también son fijo', () => {
    expect(
      reviewFromFields({
        listing_review_interval: '2h',
        listing_review_max_interval: '2h',
      })?.mode,
    ).toBe('fixed')
  })

  it('solo horarios fijos no es ningún intervalo', () => {
    const draft = reviewFromFields({ listing_review_start_at: ['09:00', '21:00'] })
    expect(draft?.mode).toBe('off')
    expect(draft?.start_at).toEqual(['09:00', '21:00'])
  })

  it('la cantidad por revisión sola ya cuenta como configuración', () => {
    expect(reviewFromFields({ listing_review_batch: 50 })?.batch).toBe('50')
  })
})

describe('escritura', () => {
  it('un intervalo fijo no escribe el máximo', () => {
    // Un máximo ausente es exactamente lo que "fijo" significa para el monitor.
    const fields = reviewToFields({ ...defaultReview(), mode: 'fixed', interval: '2h' })
    expect(fields.listing_review_interval).toBe('2h')
    expect(fields.listing_review_max_interval).toBeUndefined()
  })

  it('un rango escribe los dos extremos', () => {
    const fields = reviewToFields({
      ...defaultReview(),
      mode: 'random',
      interval: '30m',
      maxInterval: '90m',
    })
    expect(fields.listing_review_interval).toBe('30m')
    expect(fields.listing_review_max_interval).toBe('90m')
  })

  it('los segundos van como número y el texto como texto', () => {
    expect(
      reviewToFields({ ...defaultReview(), mode: 'fixed', interval: '3600' })
        .listing_review_interval,
    ).toBe(3600)
  })

  it('sin intervalo, solo quedan los horarios', () => {
    const fields = reviewToFields({
      ...defaultReview(),
      mode: 'off',
      start_at: ['09:00', '15:00', '21:00'],
    })
    expect(fields.listing_review_interval).toBeUndefined()
    expect(fields.listing_review_start_at).toEqual(['09:00', '15:00', '21:00'])
  })

  it('se guarda junto con el resto de la revisión y sin pisar [monitor]', () => {
    const model = readConfig(file(BASE))
    const result = updatesContent(
      model,
      { parallel: true, recheckInterval: '6h' },
      { ...defaultReview(), mode: 'random', interval: '30m', maxInterval: '90m', batch: '50' },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('listing_review_interval = "30m"')
    expect(result.content).toContain('listing_review_max_interval = "90m"')
    expect(result.content).toContain('listing_review_batch = 50')
    expect(result.content).toContain('parallel_listing_updates = true')
    // Lo que ningún formulario conoce sigue ahí.
    expect(result.content).toContain('search_interval = "30m"')
    expect(result.content).toContain('proxy_server = "https://proxy.test"')
  })

  it('vuelve a leerse como se guardó', () => {
    const written = updatesContent(
      readConfig(file(BASE)),
      { parallel: false, recheckInterval: '6h' },
      { ...defaultReview(), mode: 'fixed', interval: '2h', batch: '25' },
    )
    expect(written.ok).toBe(true)
    if (!written.ok) return
    const review = readConfig(file(written.content)).review
    expect(review?.mode).toBe('fixed')
    expect(review?.interval).toBe('2h')
    expect(review?.batch).toBe('25')
  })
})

describe('validación', () => {
  it('acepta las tres modalidades', () => {
    expect(validateReview({ ...defaultReview(), mode: 'fixed', interval: '30m' })).toBeNull()
    expect(
      validateReview({ ...defaultReview(), mode: 'random', interval: '30m', maxInterval: '90m' }),
    ).toBeNull()
    expect(
      validateReview({ ...defaultReview(), mode: 'off', start_at: ['09:00', '21:00'] }),
    ).toBeNull()
  })

  it('exige elegir alguna', () => {
    expect(validateReview({ ...defaultReview(), mode: 'off', start_at: [] })).toBeTruthy()
  })

  it('rechaza un rango al revés', () => {
    expect(
      validateReview({ ...defaultReview(), mode: 'random', interval: '90m', maxInterval: '30m' }),
    ).toBeTruthy()
  })

  it('rechaza un horario con formato imposible', () => {
    expect(validateReview({ ...defaultReview(), mode: 'off', start_at: ['9'] })).toBeTruthy()
    expect(validateReview({ ...defaultReview(), mode: 'off', start_at: ['9:00'] })).toBeTruthy()
  })

  it('acepta las formas por hora y por minuto', () => {
    expect(validateReview({ ...defaultReview(), mode: 'off', start_at: ['*:30'] })).toBeNull()
    expect(validateReview({ ...defaultReview(), mode: 'off', start_at: ['*:*:15'] })).toBeNull()
  })

  it('exige una cantidad de al menos una publicación', () => {
    expect(validateReview({ ...defaultReview(), batch: '0' })).toBeTruthy()
    expect(validateReview({ ...defaultReview(), batch: '' })).toBeTruthy()
    expect(validateReview({ ...defaultReview(), batch: 'muchas' })).toBeTruthy()
    expect(validateReview({ ...defaultReview(), batch: '100' })).toBeNull()
  })
})

describe('resumen', () => {
  it('dice cuántas y cada cuánto', () => {
    // "2h" se muestra tal como se escribió; solo los segundos se deletrean.
    expect(
      reviewSummary({ ...defaultReview(), mode: 'fixed', interval: '2h', batch: '50' }),
    ).toBe('50 publicaciones por vez · cada 2h')
    expect(
      reviewSummary({ ...defaultReview(), mode: 'fixed', interval: '7200', batch: '50' }),
    ).toBe('50 publicaciones por vez · cada 2 h')
  })

  it('marca cuando son los valores por defecto del monitor', () => {
    expect(reviewSummary(null)).toContain('por defecto')
    expect(reviewSummary(null)).toContain(String(DEFAULT_REVIEW_BATCH))
  })

  it('nombra los horarios fijos', () => {
    expect(
      reviewSummary({ ...defaultReview(), mode: 'off', start_at: ['09:00', '21:00'] }),
    ).toContain('a las 09:00, 21:00')
  })
})
