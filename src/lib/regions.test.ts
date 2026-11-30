// Regiones guardadas: leerlas, escribirlas, renombrarlas sin romper nada.
//
// The rename is what most of this is about. A search refers to a region by
// name, and the monitor refuses to load a configuration whose search names a
// region that is not there — so a rename that did not carry through to the
// searches would be a save that succeeds and a scraper that stops.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { readConfig, regionContent, regionUsage, removeSectionContent } from './configModel'
import { regionFromSection, regionSummary, regionToFields, validateRegion } from './regions'

const BASE = `[marketplace.facebook]
username = "me@example.com"
password = "secret"

[user.me]
pushbullet_token = "xxxx"

[region.centro]
full_name = "Zona centro"
search_city = ["106647439372422", "112233445566778"]
city_name = ["viña del mar", "valparaíso"]
radius = [40, 40]

[item.ps5]
search_phrases = ["ps5"]

[item.ps5.facebook]
search_region = ["centro"]
`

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
      // Left empty on purpose: `readConfig` parses the body from the text when
      // the server sent nothing, which is the path a quoted header takes.
      fields: {},
    }
  })
  return {
    content,
    mtime: 1,
    has_masked_secrets: false,
    mask_token: '<REDACTED>',
    sections,
  }
}

describe('lectura', () => {
  it('lee las ciudades como filas paralelas', () => {
    const model = readConfig(file(BASE))
    expect(model.regions).toHaveLength(1)
    const region = model.regions[0]
    expect(region.name).toBe('centro')
    expect(region.full_name).toBe('Zona centro')
    expect(region.cities).toEqual([
      { search_city: '106647439372422', city_name: 'viña del mar', radius: '40', currency: '' },
      { search_city: '112233445566778', city_name: 'valparaíso', radius: '40', currency: '' },
    ])
  })

  it('reparte un radio único entre todas las ciudades', () => {
    // El monitor acepta un solo valor que vale para todas; mostrarlo en una
    // fila y dejar las otras en blanco sería mentir sobre lo que está en uso.
    const section: ConfigSection = {
      name: 'region.x',
      prefix: 'region',
      suffix: 'x',
      line_start: 0,
      line_end: 1,
      fields: { search_city: ['a', 'b'], radius: 500, currency: 'USD' },
    }
    const region = regionFromSection(section)
    expect(region.cities.map((row) => row.radius)).toEqual(['500', '500'])
    expect(region.cities.map((row) => row.currency)).toEqual(['USD', 'USD'])
  })

  it('un archivo sin regiones da una lista vacía, no un error', () => {
    expect(readConfig(file('[marketplace.facebook]\n')).regions).toEqual([])
  })
})

describe('escritura', () => {
  it('no escribe una columna a medio llenar', () => {
    // El cargador exige que city_name, radius y currency midan lo mismo que
    // search_city o no estén: una lista corta rompe la configuración.
    const fields = regionToFields({
      name: 'x',
      full_name: '',
      cities: [
        { search_city: 'a', city_name: 'A', radius: '10', currency: '' },
        { search_city: 'b', city_name: '', radius: '', currency: '' },
      ],
    })
    expect(fields.search_city).toEqual(['a', 'b'])
    expect(fields.city_name).toBeUndefined()
    expect(fields.radius).toBeUndefined()
    expect(fields.currency).toBeUndefined()
  })

  it('descarta las filas sin ciudad', () => {
    const fields = regionToFields({
      name: 'x',
      full_name: '',
      cities: [
        { search_city: 'a', city_name: '', radius: '', currency: '' },
        { search_city: '  ', city_name: '', radius: '', currency: '' },
      ],
    })
    expect(fields.search_city).toEqual(['a'])
  })

  it('crea la sección cuando no existe', () => {
    const model = readConfig(file(BASE))
    const result = regionContent(
      model,
      {
        name: 'norte',
        full_name: '',
        cities: [{ search_city: 'lasserena', city_name: '', radius: '', currency: '' }],
      },
      null,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('[region.norte]')
    expect(result.content).toContain('search_city = ["lasserena"]')
    // Y la que ya estaba sigue ahí.
    expect(result.content).toContain('[region.centro]')
  })

  it('rechaza un nombre que ya existe', () => {
    const model = readConfig(file(BASE))
    const result = regionContent(
      model,
      {
        name: 'centro',
        full_name: '',
        cities: [{ search_city: 'x', city_name: '', radius: '', currency: '' }],
      },
      null,
    )
    expect(result.ok).toBe(false)
  })
})

describe('renombrar', () => {
  it('arrastra el nombre nuevo a las búsquedas que la usaban', () => {
    const model = readConfig(file(BASE))
    const result = regionContent(
      model,
      {
        name: 'litoral',
        full_name: 'Zona centro',
        cities: model.regions[0].cities,
      },
      'centro',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('[region.litoral]')
    expect(result.content).not.toContain('[region.centro]')
    // Lo que importa: la búsqueda apunta al nombre nuevo. Si no, el monitor
    // deja de cargar la configuración entera.
    expect(result.content).toContain('search_region = ["litoral"]')
    expect(result.content).not.toContain('search_region = ["centro"]')
  })

  it('el resultado vuelve a leerse sin regiones huérfanas', () => {
    const model = readConfig(file(BASE))
    const renamed = regionContent(model, { ...model.regions[0], name: 'litoral' }, 'centro')
    expect(renamed.ok).toBe(true)
    if (!renamed.ok) return
    const next = readConfig(file(renamed.content))
    expect(next.regions.map((region) => region.name)).toEqual(['litoral'])
    expect(regionUsage(next, 'litoral')).toEqual(['ps5'])
    expect(regionUsage(next, 'centro')).toEqual([])
  })

  it('guardar sin renombrar no toca las búsquedas', () => {
    const model = readConfig(file(BASE))
    const result = regionContent(
      model,
      { ...model.regions[0], full_name: 'Otro nombre largo' },
      'centro',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('full_name = "Otro nombre largo"')
    expect(result.content).toContain('search_region = ["centro"]')
  })
})

describe('uso y borrado', () => {
  it('sabe qué búsquedas usan una región', () => {
    expect(regionUsage(readConfig(file(BASE)), 'centro')).toEqual(['ps5'])
  })

  it('una región sin usar no aparece usada por nadie', () => {
    expect(regionUsage(readConfig(file(BASE)), 'inexistente')).toEqual([])
  })

  it('eliminar quita solo su sección', () => {
    const model = readConfig(file(BASE))
    const result = removeSectionContent(model, 'region', 'centro')
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).not.toContain('[region.centro]')
    expect(result.content).toContain('[item.ps5]')
    expect(result.content).toContain('[marketplace.facebook]')
  })
})

describe('validación', () => {
  const cities = [{ search_city: '106647439372422', city_name: '', radius: '', currency: '' }]

  it('exige nombre y al menos una ciudad', () => {
    expect(validateRegion({ name: '', full_name: '', cities })).toBeTruthy()
    expect(validateRegion({ name: 'x', full_name: '', cities: [] })).toBeTruthy()
    expect(validateRegion({ name: 'x', full_name: '', cities })).toBeNull()
  })

  it('rechaza un id de ciudad con formato imposible', () => {
    expect(
      validateRegion({
        name: 'x',
        full_name: '',
        cities: [{ search_city: 'Viña del Mar', city_name: '', radius: '', currency: '' }],
      }),
    ).toBeTruthy()
  })

  it('rechaza una columna a medio llenar antes de que la rechace el monitor', () => {
    const half = [
      { search_city: 'a', city_name: '', radius: '10', currency: '' },
      { search_city: 'b', city_name: '', radius: '', currency: '' },
    ]
    expect(validateRegion({ name: 'x', full_name: '', cities: half })).toBeTruthy()
  })

  it('rechaza un radio que no es número', () => {
    expect(
      validateRegion({
        name: 'x',
        full_name: '',
        cities: [{ search_city: 'a', city_name: '', radius: '40 km', currency: '' }],
      }),
    ).toBeTruthy()
  })
})

describe('resumen', () => {
  it('nombra las ciudades y corta las que sobran', () => {
    const region = {
      name: 'x',
      full_name: '',
      cities: 'abcdef'.split('').map((letter) => ({
        search_city: letter,
        city_name: letter.toUpperCase(),
        radius: '',
        currency: '',
      })),
    }
    expect(regionSummary(region)).toBe('A, B, C, D y 2 más')
  })

  it('dice algo aunque no haya ciudades', () => {
    expect(regionSummary({ name: 'x', full_name: '', cities: [] })).toBe('sin ciudades')
  })
})
