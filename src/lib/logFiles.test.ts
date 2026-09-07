// Leer los archivos de registro: cuál, de cuándo y de qué tamaño.
//
// The thing worth testing here is not the formatting but the *naming*: the
// console now has two kinds of source, and a reader who cannot tell an hour-old
// rotated file from the live stream will read it and conclude the scraper has
// stopped. Everything below is about that difference being impossible to miss.

import { describe, expect, it } from 'vitest'
import type { LogFileInfo } from '../api/scraper'
import {
  LIVE,
  fileLabel,
  formatSize,
  lineTone,
  modifiedMs,
  orderFiles,
  sourceFromValue,
  sourceValue,
  stripMarkup,
  totalSize,
} from './logFiles'

function file(rotation: number, extra: Partial<LogFileInfo> = {}): LogFileInfo {
  return {
    name: rotation === 0 ? 'ai-marketplace-monitor.log' : `ai-marketplace-monitor.log.${rotation}`,
    size: 1024,
    modified: 1_700_000_000,
    current: rotation === 0,
    rotation,
    ...extra,
  }
}

describe('cuál es la fuente', () => {
  it('el vivo no tiene nombre de archivo, y esa es la diferencia', () => {
    expect(sourceValue(LIVE)).toBe('')
    expect(sourceFromValue('')).toEqual(LIVE)
  })

  it('un archivo va y vuelve por su nombre', () => {
    const source = sourceFromValue('ai-marketplace-monitor.log.3')
    expect(source).toEqual({ kind: 'file', name: 'ai-marketplace-monitor.log.3' })
    expect(sourceValue(source)).toBe('ai-marketplace-monitor.log.3')
  })
})

describe('cómo se llama cada archivo', () => {
  it('el que se está escribiendo dice que es el actual', () => {
    expect(fileLabel(file(0))).toBe('Actual · ai-marketplace-monitor.log')
  })

  it('el inmediatamente anterior se dice con palabras, no con .1', () => {
    expect(fileLabel(file(1))).toBe('Anterior · ai-marketplace-monitor.log.1')
  })

  it('los más viejos dicen cuántas rotaciones atrás están', () => {
    expect(fileLabel(file(4))).toBe('4 rotaciones atrás · ai-marketplace-monitor.log.4')
  })

  it('el nombre del archivo sigue estando: es lo que trae la descarga', () => {
    for (const rotation of [0, 1, 5]) {
      expect(fileLabel(file(rotation))).toContain(file(rotation).name)
    }
  })
})

describe('el orden es el de la rotación', () => {
  // Ordenar por fecha de modificación acierta solo por casualidad: la fecha de
  // un archivo cambia cuando *lo rotan encima*, y un directorio copiado pierde
  // hasta esa casualidad.
  it('pone el actual primero aunque su fecha sea la más vieja', () => {
    const files = [
      file(2, { modified: 3_000 }),
      file(0, { modified: 1_000 }),
      file(1, { modified: 2_000 }),
    ]
    expect(orderFiles(files).map((entry) => entry.rotation)).toEqual([0, 1, 2])
  })

  it('no toca la lista original', () => {
    const files = [file(2), file(0)]
    orderFiles(files)
    expect(files.map((entry) => entry.rotation)).toEqual([2, 0])
  })

  it('.10 va después de .2, no antes', () => {
    const files = [file(10), file(2), file(1)]
    expect(orderFiles(files).map((entry) => entry.rotation)).toEqual([1, 2, 10])
  })
})

describe('tamaños', () => {
  it('cuenta bytes mientras son pocos', () => {
    expect(formatSize(0)).toBe('0 B')
    expect(formatSize(999)).toBe('999 B')
  })

  it('sube de unidad con la misma base que usa la rotación', () => {
    // El handler corta en 1 MiB. Decir "1.0 MB" de un archivo de 1 MiB es el
    // único lugar donde las dos convenciones se contradicen a la vista.
    expect(formatSize(1024)).toBe('1.0 KB')
    expect(formatSize(1024 * 1024)).toBe('1.0 MB')
    expect(formatSize(1024 * 1024 * 1024)).toBe('1.0 GB')
  })

  it('no inventa decimales cuando el número ya es grande', () => {
    expect(formatSize(1024 * 15)).toBe('15 KB')
  })

  it('un tamaño que no es un número se dice como tal', () => {
    expect(formatSize(Number.NaN)).toBe('—')
    expect(formatSize(-1)).toBe('—')
  })

  it('el total es lo que pesa la descarga', () => {
    expect(totalSize([file(0, { size: 100 }), file(1, { size: 200 })])).toBe(300)
    expect(totalSize([])).toBe(0)
    expect(totalSize([file(0, { size: Number.NaN })])).toBe(0)
  })
})

describe('la fecha', () => {
  // El servidor manda segundos; el resto de la app habla milisegundos. Leer
  // unos por otros no da error: da enero de 1970, que se lee como "hace 56
  // años" y parece un reloj roto en vez de una confusión de unidades.
  it('pasa los segundos del servidor a milisegundos', () => {
    expect(modifiedMs(file(0, { modified: 1_700_000_000 }))).toBe(1_700_000_000_000)
  })

  it('redondea un timestamp con fracción de segundo', () => {
    expect(modifiedMs(file(0, { modified: 1_700_000_000.5 }))).toBe(1_700_000_000_500)
  })
})

describe('el nivel de una línea de archivo', () => {
  it('lo lee de la columna que escribe el formateador del monitor', () => {
    expect(lineTone('2026-09-06 12:00:00 ERROR    algo falló')).toBe('error')
    expect(lineTone('2026-09-06 12:00:00 WARNING  ojo con esto')).toBe('warn')
    expect(lineTone('2026-09-06 12:00:00 INFO     buscando')).toBe('info')
    expect(lineTone('2026-09-06 12:00:00 DEBUG    detalle')).toBe('debug')
    expect(lineTone('2026-09-06 12:00:00 CRITICAL se cayó')).toBe('error')
  })

  it('no adivina cuando la línea no lo dice', () => {
    // La continuación de un traceback, o un archivo escrito antes de que el
    // formateador existiera. Heredar el nivel de la línea anterior sería
    // inventarse algo que el archivo no dice.
    expect(lineTone('  File "monitor.py", line 12, in search')).toBeNull()
    expect(lineTone('[Search] una línea del formato viejo')).toBeNull()
    expect(lineTone('')).toBeNull()
  })
})

describe('la marca de color de los archivos viejos', () => {
  // El servidor ya la quita al servir. Esto es para los archivos escritos
  // *antes* de que lo hiciera: cinco rotaciones sobreviven a un despliegue.
  it('saca las etiquetas de rich sin tocar el texto', () => {
    expect(stripMarkup('[blue][Pause][/blue] pausado')).toBe('[Pause] pausado')
    expect(stripMarkup('[green][Search][/green] buscando [cyan]ps5[/cyan]')).toBe(
      '[Search] buscando ps5',
    )
  })

  it('deja en paz los corchetes que no son etiquetas', () => {
    expect(stripMarkup('[Search] encontré 3 [de 10]')).toBe('[Search] encontré 3 [de 10]')
    expect(stripMarkup('precio [999999] descartado')).toBe('precio [999999] descartado')
  })

  it('una línea sin etiquetas queda idéntica', () => {
    const line = '2026-09-06 12:00:00 INFO     [Search] buscando ps5'
    expect(stripMarkup(line)).toBe(line)
  })
})
