// Las plataformas son del programa, no de la configuración.
//
// Adding a platform used to be a step: `[marketplace.mercadolibre]` had to be
// written from Ajustes before any search could offer it. The step had exactly
// one possible failure — forgetting it — and forgetting it produced a search
// that looked finished and ran nowhere. So there is no step: every platform the
// monitor can search is on offer in every search, and a `[marketplace.*]`
// section now only says how to sign in to one.
//
// These pin the consequences: what the model reports with no sections at all,
// what a saved search writes, and that Facebook's language is written per
// search rather than per platform.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import {
  draftFor,
  itemContent,
  migrationContent,
  platformsInUse,
  readConfig,
} from './configModel'
import { DEFAULT_FACEBOOK_LANGUAGE } from './platforms'

/** A config file as the server hands it over, sections scanned. */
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

describe('plataformas disponibles', () => {
  it('están todas aunque el archivo no mencione ninguna', () => {
    const model = readConfig(file('# nada todavía\n'))
    expect(model.marketplaces.map((marketplace) => marketplace.name)).toEqual([
      'facebook',
      'mercadolibre',
      'lider',
      'sodimac',
    ])
  })

  it('no se duplican cuando el archivo sí las menciona', () => {
    const model = readConfig(
      file('[marketplace.facebook]\nusername = "yo"\n\n[marketplace.mercadolibre]\n'),
    )
    expect(model.marketplaces.map((marketplace) => marketplace.name)).toEqual([
      'facebook',
      'mercadolibre',
      'lider',
      'sodimac',
    ])
  })

  it('una sección con otro nombre agrega una plataforma más', () => {
    // `[marketplace.houston]` es un Facebook aparte: dos cuentas, o dos
    // ciudades tratadas como plataformas distintas. Sigue funcionando.
    const model = readConfig(file('[marketplace.houston]\nmarket_type = "facebook"\n'))
    expect(model.marketplaces.map((marketplace) => marketplace.name)).toEqual([
      'facebook',
      'mercadolibre',
      'lider',
      'sodimac',
      'houston',
    ])
  })

  it('una búsqueda nueva las ofrece todas', () => {
    const model = readConfig(file('# vacío\n'))
    const draft = draftFor(model, null)
    expect(Object.keys(draft.platforms).sort()).toEqual([
      'facebook',
      'lider',
      'mercadolibre',
      'sodimac',
    ])
    // Facebook viene marcada; el resto se elige.
    expect(draft.platforms.facebook.enabled).toBe(true)
    expect(draft.platforms.mercadolibre.enabled).toBe(false)
    expect(draft.platforms.lider.enabled).toBe(false)
  })

  it('una tienda sin sección propia está apagada, sea la búsqueda nueva o vieja', () => {
    // Un marketplace sin sección corre igual — así lo leyó siempre el monitor.
    // Una tienda no: el backend solo la corre si existe `[item.<x>.<tienda>]`,
    // así que mostrarla encendida sería mostrar algo que no pasa.
    const model = readConfig(
      file('[item.ps5]\nsearch_phrases = ["ps5"]\n\n[item.ps5.facebook]\nsearch_city = ["stgo"]\n'),
    )
    const draft = draftFor(model, 'ps5')
    expect(draft.platforms.mercadolibre.enabled).toBe(true)
    expect(draft.platforms.lider.enabled).toBe(false)
    expect(draft.platforms.sodimac.enabled).toBe(false)
  })

  it('una tienda encendida se escribe con enabled = true', () => {
    // Sin eso la sección quedaría vacía, se descartaría al guardar, y el
    // interruptor diría "encendido" con un monitor que no busca ahí.
    const model = readConfig(file('[item.ps5]\nsearch_phrases = ["ps5"]\n'))
    const draft = draftFor(model, 'ps5')
    draft.platforms.lider.enabled = true
    const rewrite = itemContent(model, draft, 'ps5')
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).toContain('[item.ps5.lider]')
    expect(rewrite.content).toContain('enabled = true')
  })

  it('sabe en cuáles corre al menos una búsqueda', () => {
    const model = readConfig(
      file(
        '[item.ps5]\nsearch_phrases = ["ps5"]\n\n' +
          '[item.ps5.facebook]\nsearch_city = ["santiago"]\n\n' +
          '[item.ps5.mercadolibre]\nenabled = false\n',
      ),
    )
    expect(platformsInUse(model).map((marketplace) => marketplace.name)).toEqual(['facebook'])
  })
})

describe('idioma de Facebook', () => {
  it('es de la búsqueda y se escribe con su valor por defecto', () => {
    const model = readConfig(file('# vacío\n'))
    const draft = draftFor(model, null)
    const rewrite = itemContent(
      model,
      { ...draft, name: 'ps5', search_phrases: ['ps5'] },
      null,
    )
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).toContain('[item.ps5.facebook]')
    expect(rewrite.content).toContain(`language = "${DEFAULT_FACEBOOK_LANGUAGE}"`)
  })

  it('dos búsquedas pueden tener idiomas distintos', () => {
    const model = readConfig(file('# vacío\n'))
    const base = draftFor(model, null)

    const first = itemContent(
      model,
      {
        ...base,
        name: 'ps5',
        search_phrases: ['ps5'],
        platforms: {
          ...base.platforms,
          facebook: { ...base.platforms.facebook, language: 'es_LA' },
        },
      },
      null,
    )
    if (!first.ok) throw new Error(first.error)

    const withOne = readConfig(file(first.content))
    const second = itemContent(
      withOne,
      {
        ...draftFor(withOne, null),
        name: 'tele',
        search_phrases: ['televisor'],
        platforms: {
          ...draftFor(withOne, null).platforms,
          facebook: { ...draftFor(withOne, null).platforms.facebook, language: 'en_US' },
        },
      },
      null,
    )
    if (!second.ok) throw new Error(second.error)

    const both = readConfig(file(second.content))
    expect(draftFor(both, 'ps5').platforms.facebook.language).toBe('es_LA')
    expect(draftFor(both, 'tele').platforms.facebook.language).toBe('en_US')
  })

  it('el de la plataforma se hereda mientras siga escrito ahí', () => {
    // Una configuración anterior tenía el idioma en `[marketplace.facebook]`.
    // Se sigue leyendo, para que la búsqueda muestre lo que realmente usa.
    const model = readConfig(
      file(
        '[marketplace.facebook]\nlanguage = "en_US"\n\n' +
          '[item.ps5]\nsearch_phrases = ["ps5"]\n\n' +
          '[item.ps5.facebook]\nsearch_city = ["houston"]\n',
      ),
    )
    expect(draftFor(model, 'ps5').platforms.facebook.language).toBe('en_US')
  })
})

describe('configuración antigua por plataforma', () => {
  const LEGACY = `[marketplace.facebook]
username = "me@example.com"
password = "secret"
language = "en_US"
search_city = ["houston"]
max_price = "500"

[marketplace.mercadolibre]
require_login = true

[item.ps5]
search_phrases = ["ps5"]
`

  it('se detecta mientras el mismo dato viva en dos lugares', () => {
    const model = readConfig(file(LEGACY))
    expect(model.legacy.needed).toBe(true)
    expect(model.legacy.marketplaces).toEqual(['facebook', 'mercadolibre'])
  })

  it('la migración baja los ajustes a la búsqueda y limpia la plataforma', () => {
    const model = readConfig(file(LEGACY))
    const rewrite = migrationContent(model)
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return

    const migrated = readConfig(file(rewrite.content))
    // Nada quedó pendiente…
    expect(migrated.legacy.needed).toBe(false)
    // …las credenciales siguen donde tienen que estar…
    expect(rewrite.content).toContain('[marketplace.facebook]')
    expect(rewrite.content).toContain('me@example.com')
    // …la opción retirada ya no está en ninguna parte…
    expect(rewrite.content).not.toContain('require_login')
    // …y la sección que solo existía para declarar la plataforma desapareció.
    expect(rewrite.content).not.toContain('[marketplace.mercadolibre]')
    // Lo que la búsqueda heredaba ahora es suyo.
    const draft = draftFor(migrated, 'ps5')
    expect(draft.platforms.facebook.max_price).toBe('500')
    expect(draft.platforms.facebook.language).toBe('en_US')
  })

  it('una configuración recién creada no tiene nada que migrar', () => {
    const model = readConfig(file('# nada todavía\n'))
    expect(model.legacy.needed).toBe(false)
  })
})
