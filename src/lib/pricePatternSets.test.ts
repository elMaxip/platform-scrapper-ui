// Listas de patrones guardadas: leer, escribir, resolver y no romper nada.
//
// Lo que se prueba acá es lo que el formulario necesita saber sin abrir el
// navegador: qué patrones aporta de verdad una selección de listas, cuáles
// están duplicados con los propios de la búsqueda, y qué texto sale del archivo
// al guardar una — incluido el renombre, que es la operación que puede dejar una
// referencia rota y detener el scraper.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { pricePatternSetContent, pricePatternSetUsage, readConfig } from './configModel'
import {
  duplicatedPatterns,
  emptyPricePatternSet,
  pricePatternSetFromSection,
  pricePatternSetSummary,
  pricePatternSetToFields,
  resolvePatterns,
  validatePricePatternSet,
} from './pricePatternSets'

const SETS = [
  { name: 'basura', description: 'Rellenos', patterns: ['9*', '0', '123456'] },
  { name: 'regalos', description: '', patterns: ['gratis', '1'] },
]

// --------------------------------------------------------------------- lectura

describe('leer una sección', () => {
  it('toma el nombre de la sección y los patrones de la clave', () => {
    const draft = pricePatternSetFromSection({
      name: 'price_patterns.basura',
      prefix: 'price_patterns',
      suffix: 'basura',
      line_start: 0,
      line_end: 3,
      fields: { description: 'Rellenos', patterns: ['9*', '0'] },
    })
    expect(draft).toEqual({ name: 'basura', description: 'Rellenos', patterns: ['9*', '0'] })
  })

  it('acepta un patrón suelto, como lo acepta el monitor', () => {
    const draft = pricePatternSetFromSection({
      name: 'price_patterns.uno',
      prefix: 'price_patterns',
      suffix: 'uno',
      line_start: 0,
      line_end: 1,
      fields: { patterns: '9*' },
    })
    expect(draft.patterns).toEqual(['9*'])
    expect(draft.description).toBe('')
  })
})

describe('escribir una sección', () => {
  it('omite una descripción vacía en vez de escribir una clave vacía', () => {
    expect(pricePatternSetToFields({ name: 'x', description: '  ', patterns: ['9*'] })).toEqual({
      description: undefined,
      patterns: ['9*'],
    })
  })

  it('limpia los patrones en blanco', () => {
    expect(
      pricePatternSetToFields({ name: 'x', description: '', patterns: [' 9* ', '', '  '] }),
    ).toEqual({ description: undefined, patterns: ['9*'] })
  })
})

// ------------------------------------------------------------------ validación

describe('validar', () => {
  it('exige un nombre', () => {
    expect(validatePricePatternSet(emptyPricePatternSet())).toMatch(/nombre/i)
  })

  it('rechaza un nombre con caracteres que obligarían a comillas en el TOML', () => {
    expect(
      validatePricePatternSet({ name: 'precios.raros', description: '', patterns: ['9*'] }),
    ).toMatch(/letras/i)
  })

  it('rechaza una lista sin patrones: sería un nombre que no hace nada', () => {
    expect(validatePricePatternSet({ name: 'vacia', description: '', patterns: [] })).toMatch(
      /al menos un patrón/i,
    )
  })

  it('rechaza un patrón que el backend no podría compilar', () => {
    expect(
      validatePricePatternSet({ name: 'mala', description: '', patterns: ['99*'] }),
    ).toMatch(/99\*/)
  })

  it('acepta una lista correcta', () => {
    expect(validatePricePatternSet(SETS[0])).toBeNull()
  })
})

// -------------------------------------------------------------------- resolver

describe('resolver los patrones elegidos', () => {
  it('junta los de todas las listas, en orden', () => {
    expect(resolvePatterns(SETS, ['basura', 'regalos'])).toEqual([
      '9*',
      '0',
      '123456',
      'gratis',
      '1',
    ])
  })

  it('agrega los propios de la búsqueda después', () => {
    expect(resolvePatterns(SETS, ['regalos'], ['777'])).toEqual(['gratis', '1', '777'])
  })

  it('no repite un patrón que está en los dos lados', () => {
    // Es la inconsistencia que las listas existen para quitar; el backend
    // deduplica igual, así que esto es lo que el formulario tiene que mostrar.
    expect(resolvePatterns(SETS, ['basura'], ['9*', '777'])).toEqual([
      '9*',
      '0',
      '123456',
      '777',
    ])
  })

  it('ignora un nombre que ya no corresponde a ninguna lista', () => {
    // Una lista renombrada o borrada fuera del formulario. El monitor lo
    // rechaza al cargar; acá lo único que se puede hacer es no inventar
    // patrones que no existen.
    expect(resolvePatterns(SETS, ['fantasma', 'regalos'])).toEqual(['gratis', '1'])
  })
})

describe('avisar de los duplicados', () => {
  it('nombra los patrones propios que ya aporta una lista', () => {
    expect(duplicatedPatterns(SETS, ['basura'], ['9*', '777'])).toEqual(['9*'])
  })

  it('no dice nada cuando no se repite ninguno', () => {
    expect(duplicatedPatterns(SETS, ['basura'], ['777'])).toEqual([])
  })

  it('no dice nada cuando no hay lista elegida', () => {
    expect(duplicatedPatterns(SETS, [], ['9*'])).toEqual([])
  })
})

describe('resumen de una fila', () => {
  it('muestra los primeros y cuenta el resto', () => {
    expect(pricePatternSetSummary(SETS[0])).toBe('9*, 0, 123456')
    expect(
      pricePatternSetSummary({
        name: 'x',
        description: '',
        patterns: ['1', '2', '3', '4', '5', '6'],
      }),
    ).toBe('1, 2, 3, 4 y 2 más')
  })
})

// ------------------------------------------------------- el archivo, de verdad

function fileOf(content: string): ConfigFile {
  // Las secciones que el servidor informa, con los rangos de línea reales.
  const lines = content.split('\n')
  const sections: ConfigSection[] = []
  let current: { prefix: string; suffix: string; line_start: number } | null = null
  const flush = (end: number) => {
    if (!current) return
    sections.push({
      name: current.suffix ? `${current.prefix}.${current.suffix}` : current.prefix,
      prefix: current.prefix,
      suffix: current.suffix,
      line_start: current.line_start,
      line_end: end,
      fields: {} as Record<string, unknown>,
    })
  }
  lines.forEach((line, index) => {
    const header = /^\[([^\]]+)\]/.exec(line.trim())
    if (!header) return
    flush(index - 1)
    const [prefix, ...rest] = header[1].split('.')
    current = { prefix, suffix: rest.join('.'), line_start: index }
  })
  flush(lines.length - 1)
  return { content, mtime: 1, path: 'config.toml', sections } as unknown as ConfigFile
}

const CONFIG = `[price_patterns.basura]
patterns = ["9*", "0"]

[item.ps5]
search_phrases = ["ps5"]

[item.ps5.facebook]
search_city = ["santiago"]
excluded_price_pattern_sets = ["basura"]
`

describe('guardar en el archivo', () => {
  it('dice qué búsquedas usan una lista', () => {
    const model = readConfig(fileOf(CONFIG))
    expect(pricePatternSetUsage(model, 'basura')).toEqual(['ps5'])
    expect(pricePatternSetUsage(model, 'otra')).toEqual([])
  })

  it('arrastra el renombre a las búsquedas que la nombran', () => {
    // Sin esto sería un guardado que funciona y un scraper que se detiene: el
    // monitor rechaza un archivo cuya búsqueda apunta a una lista que no está.
    const model = readConfig(fileOf(CONFIG))
    const result = pricePatternSetContent(
      model,
      { name: 'relleno', description: '', patterns: ['9*', '0'] },
      'basura',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('[price_patterns.relleno]')
    expect(result.content).toContain('excluded_price_pattern_sets = ["relleno"]')
    expect(result.content).not.toContain('"basura"')
  })

  it('agrega una lista nueva sin tocar lo demás', () => {
    const model = readConfig(fileOf(CONFIG))
    const result = pricePatternSetContent(
      model,
      { name: 'regalos', description: 'Avisos', patterns: ['gratis'] },
      null,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('[price_patterns.regalos]')
    expect(result.content).toContain('[price_patterns.basura]')
    expect(result.content).toContain('excluded_price_pattern_sets = ["basura"]')
  })

  it('se niega a crear una que ya existe en vez de sobrescribirla', () => {
    const model = readConfig(fileOf(CONFIG))
    const result = pricePatternSetContent(
      model,
      { name: 'basura', description: '', patterns: ['1'] },
      null,
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/Ya existe/)
  })

  it('editar una lista sin renombrarla no toca las búsquedas', () => {
    const model = readConfig(fileOf(CONFIG))
    const result = pricePatternSetContent(
      model,
      { name: 'basura', description: '', patterns: ['9*', '0', '123456'] },
      'basura',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.content).toContain('excluded_price_pattern_sets = ["basura"]')
    expect(result.content).toContain('"123456"')
  })
})
