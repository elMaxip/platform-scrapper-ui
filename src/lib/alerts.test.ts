// Los ajustes de aviso: qué se avisa, cuándo sale y cuánto lleva.
//
// Pure reading and writing of a handful of `[monitor]` keys, which is the whole
// of what this module does — the behaviour they describe belongs to the monitor
// and is tested there. What matters here is that a file that says nothing reads
// as the monitor's own defaults, that "sin límite" survives a round trip, and
// that the write leaves the rest of the file alone.

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DESCRIPTION_WORDS,
  MAX_DESCRIPTION_WORDS_KEY,
  NOTIFY_IMMEDIATELY_KEY,
  NOTIFY_NEW_KEY,
  NOTIFY_PRICE_DROP_KEY,
  NOTIFY_TOP_LISTING_KEY,
  alertsFromFields,
  alertsSummary,
  RETIRED_DESCRIPTION_LINES_KEY,
  alertsToFields,
  defaultAlerts,
} from './alerts'
import { alertsContent, readConfig } from './configModel'
import type { ConfigFile } from '../api/config'

describe('leer', () => {
  it('un archivo que no dice nada usa lo que hace el monitor', () => {
    expect(alertsFromFields({})).toEqual({
      immediate: false,
      descriptionWords: DEFAULT_DESCRIPTION_WORDS,
      // Los dos motivos que el monitor ya tenía siguen encendidos; el nuevo no.
      notifyNew: true,
      notifyPriceDrop: true,
      notifyTopListing: false,
    })
    expect(alertsFromFields({})).toEqual(defaultAlerts())
  })

  it('una clave ausente es el valor por defecto, no false', () => {
    // El error que dejaría mudo a un monitor cuyo archivo es anterior al ajuste.
    expect(alertsFromFields({ [NOTIFY_PRICE_DROP_KEY]: false }).notifyNew).toBe(true)
    expect(alertsFromFields({}).notifyNew).toBe(true)
  })

  it('los tres motivos se leen del archivo', () => {
    const draft = alertsFromFields({
      [NOTIFY_NEW_KEY]: false,
      [NOTIFY_PRICE_DROP_KEY]: false,
      [NOTIFY_TOP_LISTING_KEY]: true,
    })
    expect(draft.notifyNew).toBe(false)
    expect(draft.notifyPriceDrop).toBe(false)
    expect(draft.notifyTopListing).toBe(true)
  })

  it('un valor que no es booleano no es una orden', () => {
    expect(alertsFromFields({ [NOTIFY_NEW_KEY]: 'no' }).notifyNew).toBe(true)
    expect(alertsFromFields({ [NOTIFY_TOP_LISTING_KEY]: 1 }).notifyTopListing).toBe(false)
  })

  it('solo un true explícito activa las notificaciones inmediatas', () => {
    expect(alertsFromFields({ [NOTIFY_IMMEDIATELY_KEY]: true }).immediate).toBe(true)
    expect(alertsFromFields({ [NOTIFY_IMMEDIATELY_KEY]: false }).immediate).toBe(false)
    // Un valor que no es booleano no es una orden: es un archivo mal escrito,
    // y el monitor lo lee como el valor por defecto.
    expect(alertsFromFields({ [NOTIFY_IMMEDIATELY_KEY]: 'sí' }).immediate).toBe(false)
  })

  it('lee el límite de palabras que tenga el archivo', () => {
    expect(alertsFromFields({ [MAX_DESCRIPTION_WORDS_KEY]: 12 }).descriptionWords).toBe(12)
    expect(alertsFromFields({ [MAX_DESCRIPTION_WORDS_KEY]: 1 }).descriptionWords).toBe(1)
  })

  it('cero y false son las dos formas de decir "sin límite"', () => {
    expect(alertsFromFields({ [MAX_DESCRIPTION_WORDS_KEY]: 0 }).descriptionWords).toBeNull()
    expect(alertsFromFields({ [MAX_DESCRIPTION_WORDS_KEY]: false }).descriptionWords).toBeNull()
    expect(alertsFromFields({ [MAX_DESCRIPTION_WORDS_KEY]: -3 }).descriptionWords).toBeNull()
  })

  it('un valor que no es número deja el valor por defecto', () => {
    expect(alertsFromFields({ [MAX_DESCRIPTION_WORDS_KEY]: 'cinco' }).descriptionWords).toBe(25)
  })
})

describe('escribir', () => {
  it('escribe todas las claves siempre, valores por defecto incluidos', () => {
    // Cambian lo que le llega al teléfono a alguien: un archivo que las dice
    // es un archivo cuyo comportamiento se puede leer en el archivo.
    expect(alertsToFields(defaultAlerts())).toEqual({
      [NOTIFY_IMMEDIATELY_KEY]: false,
      [MAX_DESCRIPTION_WORDS_KEY]: 25,
      [NOTIFY_NEW_KEY]: true,
      [NOTIFY_PRICE_DROP_KEY]: true,
      [NOTIFY_TOP_LISTING_KEY]: false,
      [RETIRED_DESCRIPTION_LINES_KEY]: undefined,
    })
  })

  it('"sin límite" se escribe como 0', () => {
    expect(
      alertsToFields({ ...defaultAlerts(), immediate: true, descriptionWords: null }),
    ).toEqual({
      [NOTIFY_IMMEDIATELY_KEY]: true,
      [MAX_DESCRIPTION_WORDS_KEY]: 0,
      [NOTIFY_NEW_KEY]: true,
      [NOTIFY_PRICE_DROP_KEY]: true,
      [NOTIFY_TOP_LISTING_KEY]: false,
      [RETIRED_DESCRIPTION_LINES_KEY]: undefined,
    })
  })

  it('lo escrito vuelve a leerse igual', () => {
    for (const draft of [
      defaultAlerts(),
      { ...defaultAlerts(), immediate: true, descriptionWords: 1 },
      { ...defaultAlerts(), immediate: true, descriptionWords: null },
      { ...defaultAlerts(), notifyNew: false, notifyTopListing: true },
      { ...defaultAlerts(), notifyNew: false, notifyPriceDrop: false, notifyTopListing: false },
    ]) {
      expect(alertsFromFields(alertsToFields(draft) as Record<string, unknown>)).toEqual(draft)
    }
  })
})

describe('el resumen', () => {
  it('dice qué, cuándo y cuánto', () => {
    expect(alertsSummary(defaultAlerts())).toBe(
      'nuevas, bajadas de precio — un aviso al terminar cada búsqueda, con 25 palabras de descripción',
    )
    expect(alertsSummary({ ...defaultAlerts(), immediate: true, descriptionWords: 1 })).toBe(
      'nuevas, bajadas de precio — aviso apenas aparece cada publicación, con 1 palabra de descripción',
    )
    expect(alertsSummary({ ...defaultAlerts(), descriptionWords: null })).toBe(
      'nuevas, bajadas de precio — un aviso al terminar cada búsqueda, con la descripción completa',
    )
  })

  it('nombra los motivos encendidos', () => {
    expect(alertsSummary({ ...defaultAlerts(), notifyTopListing: true })).toContain(
      'nuevas, bajadas de precio, top 1',
    )
    expect(alertsSummary({ ...defaultAlerts(), notifyNew: false })).toContain(
      'bajadas de precio —',
    )
  })

  it('sin ningún motivo no describe un mensaje que no va a salir', () => {
    expect(
      alertsSummary({
        ...defaultAlerts(),
        notifyNew: false,
        notifyPriceDrop: false,
        notifyTopListing: false,
      }),
    ).toBe('no se envía ningún aviso')
  })
})

// --------------------------------------------------------------------------- //
// Sobre el archivo entero
// --------------------------------------------------------------------------- //

function fileOf(content: string): ConfigFile {
  return {
    content,
    mtime: 1,
    has_masked_secrets: false,
    mask_token: '<REDACTED>',
    sections: sectionsOf(content),
  }
}

/** El escaneo de secciones que hace el servidor, para lo poco que se usa acá. */
function sectionsOf(content: string) {
  const lines = content.split('\n')
  const sections = []
  for (let index = 0; index < lines.length; index += 1) {
    const header = /^\[([^\]]+)\]\s*$/.exec(lines[index])
    if (!header) continue
    const name = header[1]
    let end = lines.length - 1
    for (let next = index + 1; next < lines.length; next += 1) {
      if (/^\[/.test(lines[next])) {
        end = next - 1
        break
      }
    }
    const fields: Record<string, unknown> = {}
    for (let body = index + 1; body <= end && body < lines.length; body += 1) {
      const pair = /^(\w+)\s*=\s*(.+?)\s*$/.exec(lines[body])
      if (!pair) continue
      const raw = pair[2]
      fields[pair[1]] =
        raw === 'true'
          ? true
          : raw === 'false'
            ? false
            : /^-?\d+$/.test(raw)
              ? Number(raw)
              : // The server hands strings over unquoted; keeping the quotes
                // here would make the rewrite double them.
                raw.replace(/^"(.*)"$/, '$1')
    }
    const [prefix, ...rest] = name.split('.')
    sections.push({
      name,
      prefix,
      suffix: rest.join('.'),
      line_start: index,
      line_end: end,
      fields,
    })
  }
  return sections
}

describe('el archivo', () => {
  it('agrega [monitor] cuando no existe y deja el resto intacto', () => {
    const file = fileOf('[item.ps5]\nsearch_phrases = "ps5"\n')
    const model = readConfig(file)
    const rewrite = alertsContent(model, {
      ...defaultAlerts(),
      immediate: true,
      descriptionWords: 3,
    })

    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).toContain('[item.ps5]')
    expect(rewrite.content).toContain('search_phrases = "ps5"')
    expect(rewrite.content).toContain('notify_immediately = true')
    expect(rewrite.content).toContain('max_description_words = 3')
  })

  it('conserva las otras claves de [monitor]', () => {
    // La sección se reescribe entera, así que lo que el formulario no conoce
    // tiene que sobrevivir igual: la programación vive ahí mismo.
    const file = fileOf(
      '[monitor]\nsearch_interval = "30m"\nparallel_marketplaces = true\n\n[item.ps5]\nsearch_phrases = "ps5"\n',
    )
    const model = readConfig(file)
    const rewrite = alertsContent(model, {
      ...defaultAlerts(),
      immediate: true,
      descriptionWords: null,
    })

    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).toContain('search_interval = "30m"')
    expect(rewrite.content).toContain('parallel_marketplaces = true')
    expect(rewrite.content).toContain('notify_immediately = true')
    expect(rewrite.content).toContain('max_description_words = 0')
  })

  it('el modelo lee los avisos desde [monitor]', () => {
    const model = readConfig(
      fileOf('[monitor]\nnotify_immediately = true\nmax_description_words = 2\n'),
    )
    expect(model.alerts).toEqual({
      ...defaultAlerts(),
      immediate: true,
      descriptionWords: 2,
    })
  })

  it('la clave vieja de líneas se borra del archivo al guardar', () => {
    // El monitor la acepta y la ignora, así que dejarla sería inofensivo y
    // confuso: un archivo que dice 5 líneas mientras el aviso lleva 25
    // palabras. Al guardar los avisos, desaparece.
    const file = fileOf('[monitor]\nsearch_interval = "30m"\nmax_description_lines = 5\n')
    const model = readConfig(file)
    // Y mientras esté ahí, no se lee como si fueran palabras: "5 líneas" y
    // "5 palabras" no son la misma petición.
    expect(model.alerts.descriptionWords).toBe(25)

    const rewrite = alertsContent(model, { ...defaultAlerts(), descriptionWords: 25 })
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).not.toContain('max_description_lines')
    expect(rewrite.content).toContain('max_description_words = 25')
    expect(rewrite.content).toContain('search_interval = "30m"')
  })
})
