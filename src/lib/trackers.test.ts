// Seguir una página de producto: la sección, y lo que la pantalla necesita
// saber sobre lo que se encontró en ella.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { readConfig, removeTrackerContent, trackerContent } from './configModel'
import type { Analysis } from './trackers'
import {
  emptyTracker,
  looksLikeUrl,
  savedPagePath,
  sourcesOf,
  suggestName,
  trackerFromSection,
  trackerGroupNames,
  trackerGroups,
  trackerSummary,
  trackerToFields,
  validateTracker,
} from './trackers'

/** El escaneo de secciones que hace el servidor, para lo poco que se usa acá. */
function sectionsOf(content: string): ConfigSection[] {
  const lines = content.split('\n')
  const sections: ConfigSection[] = []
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
      const pair = /^([\w.]+)\s*=\s*(.+?)\s*$/.exec(lines[body])
      if (!pair) continue
      const raw = pair[2]
      fields[pair[1]] =
        raw === 'true'
          ? true
          : raw === 'false'
            ? false
            : /^-?\d+$/.test(raw)
              ? Number(raw)
              : raw.startsWith('[')
                ? raw
                    .slice(1, -1)
                    .split(',')
                    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
                    .filter(Boolean)
                : raw.replace(/^"(.*)"$/, '$1')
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

function file(content: string): ConfigFile {
  return {
    content,
    mtime: 1,
    has_masked_secrets: false,
    mask_token: '<REDACTED>',
    sections: sectionsOf(content),
  }
}

const SEARCH = '[item.ps5]\nsearch_phrases = "ps5"\n'
const TRACKER = '[track.notebook]\nurl = "https://t.cl/p/notebook-x14"\nmin_stock = 2\n'

describe('leer', () => {
  it('una sección se convierte en un seguimiento', () => {
    const model = readConfig(file(SEARCH + '\n' + TRACKER))
    expect(model.trackers).toHaveLength(1)
    expect(model.trackers[0]).toMatchObject({
      name: 'notebook',
      url: 'https://t.cl/p/notebook-x14',
      min_stock: '2',
      enabled: true,
    })
  })

  it('sin min_stock el aviso está apagado', () => {
    const draft = trackerFromSection(sectionsOf('[track.n]\nurl = "https://t.cl/p"\n')[0])
    expect(draft.min_stock).toBe('')
  })

  it('solo un false explícito lo apaga', () => {
    const off = trackerFromSection(
      sectionsOf('[track.n]\nurl = "https://t.cl/p"\nenabled = false\n')[0],
    )
    expect(off.enabled).toBe(false)
  })

  it('conserva las claves que el formulario no maneja', () => {
    const draft = trackerFromSection(
      sectionsOf('[track.n]\nurl = "https://t.cl/p"\nrating = 4\n')[0],
    )
    expect(draft.extras.rating).toBe(4)
  })

  it('un archivo sin seguimientos no tiene ninguno', () => {
    expect(readConfig(file(SEARCH)).trackers).toEqual([])
  })
})

describe('grupo', () => {
  it('se lee de la sección', () => {
    const draft = trackerFromSection(
      sectionsOf('[track.n]\nurl = "https://t.cl/p"\ngroup = "Notebooks"\n')[0],
    )
    expect(draft.group).toBe('Notebooks')
  })

  it('sin la clave, el seguimiento no está en ningún grupo', () => {
    const draft = trackerFromSection(sectionsOf('[track.n]\nurl = "https://t.cl/p"\n')[0])
    expect(draft.group).toBe('')
  })

  it('vaciarlo borra la clave del archivo', () => {
    // Vaciar el campo es quitar el grupo, no crear uno que se llame «».
    const fields = trackerToFields({
      ...emptyTracker('n'),
      url: 'https://t.cl/p',
      group: '   ',
    })
    expect(fields.group).toBeUndefined()
  })

  it('se escribe recortado', () => {
    const fields = trackerToFields({
      ...emptyTracker('n'),
      url: 'https://t.cl/p',
      group: ' Notebooks ',
    })
    expect(fields.group).toBe('Notebooks')
  })

  it('sobrevive la ida y vuelta por el archivo', () => {
    const model = readConfig(file(SEARCH))
    const rewrite = trackerContent(
      model,
      { ...emptyTracker('notebook'), url: 'https://t.cl/p/n', group: 'Notebooks' },
      null,
    )
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(readConfig(file(rewrite.content)).trackers[0].group).toBe('Notebooks')
  })

  it('las sugerencias son los grupos que ya existen, sin repetir', () => {
    const names = trackerGroupNames([
      { ...emptyTracker('a'), group: 'Notebooks' },
      { ...emptyTracker('b'), group: 'Notebooks' },
      { ...emptyTracker('c'), group: 'Zapatillas' },
      { ...emptyTracker('d'), group: '' },
    ])
    expect(names).toEqual(['Notebooks', 'Zapatillas'])
  })

  it('quien no tiene grupo no entra al mapa', () => {
    // No estar en el mapa es ser el propio grupo de uno; una entrada más
    // obligaría a distinguir «sin grupo» de «un grupo que se llama como él».
    const byName = trackerGroups([
      { ...emptyTracker('a'), group: 'Notebooks' },
      { ...emptyTracker('b'), group: '' },
    ])
    expect(byName.get('a')).toBe('Notebooks')
    expect(byName.has('b')).toBe(false)
  })

  it('un grupo con el nombre de una búsqueda se rechaza', () => {
    // Compartirían el registro de la oferta más barata: uno anunciaría las
    // gangas del otro.
    const problem = validateTracker(
      { ...emptyTracker('notebook'), url: 'https://t.cl/p', group: 'ps5' },
      ['ps5'],
    )
    expect(problem).toMatch(/oferta más barata/)
  })

  it('un grupo con el nombre del propio seguimiento se rechaza', () => {
    const problem = validateTracker(
      { ...emptyTracker('notebook'), url: 'https://t.cl/p', group: 'notebook' },
      [],
    )
    expect(problem).toMatch(/no puede llamarse igual/)
  })

  it('un grupo nuevo se acepta', () => {
    const problem = validateTracker(
      { ...emptyTracker('notebook'), url: 'https://t.cl/p', group: 'Notebooks' },
      ['ps5'],
    )
    expect(problem).toBeNull()
  })
})

describe('escribir', () => {
  it('deja el campo vacío fuera del archivo', () => {
    // Dejarlo en blanco es apagar el aviso, no pedir uno cuando queden cero.
    const fields = trackerToFields({ ...emptyTracker('n'), url: 'https://t.cl/p' })
    expect(fields.min_stock).toBeUndefined()
    expect(fields.enabled).toBeUndefined()
  })

  it('escribe el umbral como número', () => {
    const fields = trackerToFields({
      ...emptyTracker('n'),
      url: 'https://t.cl/p',
      min_stock: '3',
    })
    expect(fields.min_stock).toBe(3)
  })

  it('agrega la sección y deja el resto intacto', () => {
    const model = readConfig(file(SEARCH))
    const rewrite = trackerContent(
      model,
      { ...emptyTracker('notebook'), url: 'https://t.cl/p/n', min_stock: '2' },
      null,
    )
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).toContain('[item.ps5]')
    expect(rewrite.content).toContain('[track.notebook]')
    expect(rewrite.content).toContain('min_stock = 2')
  })

  it('lo escrito vuelve a leerse igual', () => {
    const model = readConfig(file(SEARCH))
    const draft = { ...emptyTracker('n'), url: 'https://t.cl/p/n', min_stock: '4' }
    const rewrite = trackerContent(model, draft, null)
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    const reread = readConfig(file(rewrite.content)).trackers[0]
    expect(reread).toMatchObject({ name: 'n', url: 'https://t.cl/p/n', min_stock: '4' })
  })

  it('reemplaza la sección al editar', () => {
    const model = readConfig(file(SEARCH + '\n' + TRACKER))
    const rewrite = trackerContent(
      model,
      { ...emptyTracker('notebook'), url: 'https://t.cl/p/notebook-x14', min_stock: '1' },
      'notebook',
    )
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content.match(/\[track\.notebook\]/g)).toHaveLength(1)
    expect(rewrite.content).toContain('min_stock = 1')
  })

  it('no deja que un seguimiento se llame como una búsqueda', () => {
    // El monitor los rechaza juntos: los dos quedarían etiquetados igual en el
    // log, los contadores y el panel.
    const model = readConfig(file(SEARCH))
    const rewrite = trackerContent(
      model,
      { ...emptyTracker('ps5'), url: 'https://t.cl/p' },
      null,
    )
    expect(rewrite.ok).toBe(false)
  })

  it('dejar de seguir borra la sección y nada más', () => {
    const model = readConfig(file(SEARCH + '\n' + TRACKER))
    const rewrite = removeTrackerContent(model, 'notebook')
    expect(rewrite.ok).toBe(true)
    if (!rewrite.ok) return
    expect(rewrite.content).not.toContain('[track.notebook]')
    expect(rewrite.content).toContain('[item.ps5]')
  })

  it('borrar uno que no existe se dice, no se ignora', () => {
    expect(removeTrackerContent(readConfig(file(SEARCH)), 'nada').ok).toBe(false)
  })
})

describe('validar', () => {
  it('acepta uno completo', () => {
    expect(
      validateTracker({ ...emptyTracker('n'), url: 'https://t.cl/p' }, []),
    ).toBeNull()
  })

  it('pide un nombre y una dirección', () => {
    expect(validateTracker(emptyTracker(''), [])).toContain('nombre')
    expect(validateTracker(emptyTracker('n'), [])).toContain('dirección')
  })

  it('rechaza una dirección que no es http', () => {
    for (const bad of ['tienda.cl/p', 'ftp://t.cl/p', 'no es una url']) {
      expect(validateTracker({ ...emptyTracker('n'), url: bad }, [])).not.toBeNull()
    }
  })

  it('rechaza un nombre ya usado', () => {
    expect(
      validateTracker({ ...emptyTracker('ps5'), url: 'https://t.cl/p' }, ['ps5']),
    ).not.toBeNull()
  })

  it('el umbral tiene que ser un entero', () => {
    expect(
      validateTracker({ ...emptyTracker('n'), url: 'https://t.cl/p', min_stock: 'dos' }, []),
    ).not.toBeNull()
    expect(
      validateTracker({ ...emptyTracker('n'), url: 'https://t.cl/p', min_stock: '0' }, []),
    ).toBeNull()
  })
})

describe('el nombre propuesto', () => {
  it('sale del tramo legible de la dirección', () => {
    expect(suggestName('https://t.cl/producto/notebook-x14/153777946')).toBe('notebook-x14')
  })

  it('quita tildes y deja algo escribible', () => {
    expect(suggestName('https://t.cl/p/Sillón-Ergonómico')).toBe('sillon-ergonomico')
  })

  it('no repite uno que ya existe', () => {
    expect(suggestName('https://t.cl/p/notebook', ['notebook'])).toBe('notebook-2')
  })

  it('una dirección sin nada legible igual da un nombre', () => {
    expect(suggestName('https://t.cl/12345')).toBe('seguimiento')
    expect(suggestName('no es una url')).toBe('seguimiento')
  })
})

describe('lo que se encontró', () => {
  const analysis: Analysis = {
    url: 'https://t.cl/p/n',
    ok: true,
    reason: '',
    usable: true,
    price_value: 899990,
    strategies: ['json-ld', 'heurística'],
    fields: [
      { field: 'title', value: 'Notebook X14', source: 'json-ld' },
      { field: 'price', value: '$899.990', source: 'heurística' },
      { field: 'stock', value: '', source: '' },
    ],
  }

  it('reintentar descarta la estrategia detrás del campo marcado', () => {
    // No vuelve a preguntar lo mismo: descarta lo que produjo el dato malo y
    // deja hablar a la siguiente.
    expect(sourcesOf(analysis.fields, ['price'])).toEqual(['heurística'])
    expect(sourcesOf(analysis.fields, ['title', 'price'])).toEqual(['json-ld', 'heurística'])
  })

  it('un campo que no se encontró no aporta ninguna estrategia', () => {
    expect(sourcesOf(analysis.fields, ['stock'])).toEqual([])
  })

  it('sin nada marcado no hay nada que descartar', () => {
    expect(sourcesOf(analysis.fields, [])).toEqual([])
  })
})

describe('el resumen de la tarjeta', () => {
  it('dice el sitio y lo que avisa', () => {
    expect(
      trackerSummary({
        ...emptyTracker('n'),
        url: 'https://www.tienda.cl/p/n',
        min_stock: '2',
        notify: ['maxi'],
      }),
    ).toBe('tienda.cl · avisa con 2 o menos · avisa a maxi')
  })

  it('sin umbral solo dice el sitio', () => {
    expect(trackerSummary({ ...emptyTracker('n'), url: 'https://tienda.cl/p' })).toBe('tienda.cl')
  })
})

describe('looksLikeUrl', () => {
  it('solo http y https', () => {
    expect(looksLikeUrl('https://t.cl/p')).toBe(true)
    expect(looksLikeUrl('http://t.cl/p')).toBe(true)
    expect(looksLikeUrl('ftp://t.cl/p')).toBe(false)
    expect(looksLikeUrl('t.cl/p')).toBe(false)
    expect(looksLikeUrl('')).toBe(false)
  })

  it('y una página guardada en el disco', () => {
    // Está para probar el seguimiento entero sin esperar a que una tienda
    // cambie algo: se edita el precio en el archivo y la revisión lo nota.
    expect(looksLikeUrl('file:///C:/Users/maxim/Downloads/pagina.html')).toBe(true)
    expect(looksLikeUrl('file:///home/m/pagina.htm')).toBe(true)
  })
})

describe('una página guardada', () => {
  const SAVED = 'file:///C:/Users/maxim/Downloads/JUEGO%20DE%20SABANA%20-%20Zahr.html'

  it('llega con el nombre decodificado', () => {
    expect(savedPagePath(SAVED)).toBe('/C:/Users/maxim/Downloads/JUEGO DE SABANA - Zahr.html')
  })

  it('solo html: el mismo límite que pone el servidor', () => {
    // Sin él, “analizar página” sería una forma de leer cualquier archivo de
    // la máquina, porque la dirección la lee el proceso del monitor.
    expect(savedPagePath('file:///C:/Users/maxim/.ssh/id_rsa')).toBeNull()
    expect(savedPagePath('file:///C:/config.toml')).toBeNull()
    expect(looksLikeUrl('file:///C:/config.toml')).toBe(false)
  })

  it('la máquina de otro no es una página guardada', () => {
    expect(savedPagePath('file://servidor/share/p.html')).toBeNull()
    expect(savedPagePath('file://localhost/C:/p.html')).not.toBeNull()
  })

  it('el nombre propuesto sale del archivo, sin la extensión', () => {
    expect(suggestName(SAVED)).toBe('juego-de-sabana-zahr')
  })

  it('la tarjeta dice el archivo, no la carpeta', () => {
    expect(trackerSummary({ ...emptyTracker('n'), url: SAVED, min_stock: '2' })).toBe(
      'archivo guardado · JUEGO DE SABANA - Zahr.html · avisa con 2 o menos',
    )
  })
})
