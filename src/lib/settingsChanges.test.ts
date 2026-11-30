// La barra de guardado de Ajustes: qué cuenta como cambio, qué dice cada chip y
// en qué orden se escriben las partes, contra un archivo de verdad.

import { describe, expect, it } from 'vitest'
import type { ConfigFile, ConfigSection } from '../api/config'
import { readConfig } from './configModel'
import {
  changedParts,
  settingsChangeIndex,
  settingsChanges,
  settingsFromModel,
  settingsSteps,
  validateSettings,
} from './settingsChanges'
import { parseSectionBody } from './tomlParse'

/** Lo que el servidor informa: secciones con sus rangos reales y sus campos. */
function fileOf(content: string): ConfigFile {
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
      fields: parseSectionBody(content, current.line_start, end),
    })
  }
  lines.forEach((line, index) => {
    const header = /^\[([^\]]+)\]/.exec(line.trim())
    if (!header) return
    flush(index)
    const [prefix, ...rest] = header[1].split('.')
    current = { prefix, suffix: rest.join('.'), line_start: index }
  })
  flush(lines.length)
  return { content, mtime: 1, has_masked_secrets: false, mask_token: '', sections }
}

const CONFIG = `[monitor]
search_interval = "30m"
max_search_interval = "1h"
notify_new = true

[item.ps5]
search_phrases = ["ps5"]
`

const base = () => settingsFromModel(readConfig(fileOf(CONFIG)))

describe('settingsChanges', () => {
  it('lo que dice el archivo no es un cambio', () => {
    expect(settingsChanges(base(), base())).toEqual([])
  })

  it('nombra cada cambio con su antes y después, y su pestaña', () => {
    const before = base()
    const after = {
      ...before,
      schedule: { ...before.schedule, interval: '20m' },
      alerts: { ...before.alerts, notifyTopListing: true },
    }
    const changes = settingsChanges(before, after)
    expect(changes.map((entry) => entry.summary)).toEqual([
      'Programación: cada 30m → 20m',
      'Avisos: nuevo más barato encendido',
    ])
    expect(changes.map((entry) => entry.tab)).toEqual(['schedule', 'alerts'])
    expect(settingsChangeIndex(changes).get('schedule.interval')?.note).toBe('Antes: 30m')
  })

  it('el máximo escondido de un intervalo fijo no cuenta', () => {
    const before = base()
    const fixed = { ...before, schedule: { ...before.schedule, mode: 'fixed' as const } }
    const leftover = { ...fixed, schedule: { ...fixed.schedule, maxInterval: '2h' } }
    expect(settingsChanges(fixed, leftover)).toEqual([])
  })

  it('las partes salen en el orden en que se escriben, sin repetir', () => {
    const before = base()
    const after = {
      ...before,
      alerts: { ...before.alerts, immediate: true, notifyNew: false },
      parallelMarketplaces: !before.parallelMarketplaces,
      schedule: { ...before.schedule, start_at: ['08:00'] },
    }
    expect(changedParts(settingsChanges(before, after))).toEqual([
      'schedule',
      'parallelMarketplaces',
      'alerts',
    ])
  })
})

describe('validateSettings', () => {
  it('solo valida lo que cambió', () => {
    const draft = base()
    const broken = { ...draft, review: { ...draft.review, batch: 'muchas' } }
    expect(validateSettings(broken, ['alerts'])).toBeNull()
    expect(validateSettings(broken, ['updates'])).toMatch(/número entero/)
  })
})

describe('settingsSteps', () => {
  it('cada paso se calcula sobre el archivo que dejó el anterior', () => {
    const before = base()
    const after = {
      ...before,
      schedule: { ...before.schedule, interval: '20m' },
      alerts: { ...before.alerts, notifyTopListing: true },
    }
    let file = fileOf(CONFIG)
    for (const step of settingsSteps(after, changedParts(settingsChanges(before, after)))) {
      const rewrite = step(readConfig(file))
      if (!rewrite.ok) throw new Error(rewrite.error)
      file = fileOf(rewrite.content)
    }
    const saved = readConfig(file)
    expect(saved.schedule?.interval).toBe('20m')
    expect(saved.alerts.notifyTopListing).toBe(true)
    // Lo de fuera de [monitor] no se toca.
    expect(file.content).toContain('[item.ps5]\nsearch_phrases = ["ps5"]')
    expect(settingsChanges(settingsFromModel(saved), after)).toEqual([])
  })
})
