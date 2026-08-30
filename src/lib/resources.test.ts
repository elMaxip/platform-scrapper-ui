// Las lecturas de recursos: nunca inventar un número.
//
// La regla que este módulo tiene que sostener es una sola y es fácil de romper
// sin darse cuenta: un cero y un “no sé” no son lo mismo. Una GPU al 0% en una
// máquina que no tiene GPU se lee como una GPU ociosa, y una barra al 0% se ve
// exactamente igual de tranquilizadora que una medición real de 0.

import { describe, expect, it } from 'vitest'
import type { ResourceState } from '../api/scraper'
import {
  ALERT_AT,
  WARN_AT,
  browsersMetric,
  cpuMetric,
  diskMetric,
  formatBytes,
  formatPercent,
  gpuMetric,
  levelOf,
  metricsOf,
  processMetric,
  sampleAgeSentence,
} from './resources'

describe('formatear bytes', () => {
  it('usa base 1024, como el explorador de archivos y df', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1024 * 1024 * 1536)).toBe('1.5 GB')
    expect(formatBytes(499134754816)).toBe('465 GB')
  })

  it('no inventa un cero cuando no hay número', () => {
    expect(formatBytes(undefined)).toBe('—')
    expect(formatBytes(null)).toBe('—')
  })
})

describe('formatear porcentajes', () => {
  it('redondea', () => {
    expect(formatPercent(61.9)).toBe('62%')
    expect(formatPercent(0)).toBe('0%')
  })

  it('distingue “cero” de “no sé”', () => {
    expect(formatPercent(null)).toBe('—')
    expect(formatPercent(undefined)).toBe('—')
  })
})

describe('el nivel de un porcentaje', () => {
  it('sube de tramo en los umbrales', () => {
    expect(levelOf(10)).toBe('ok')
    expect(levelOf(WARN_AT - 1)).toBe('ok')
    expect(levelOf(WARN_AT)).toBe('warn')
    expect(levelOf(ALERT_AT)).toBe('alert')
    expect(levelOf(100)).toBe('alert')
  })

  it('una lectura ausente no es una alarma', () => {
    expect(levelOf(null)).toBe('ok')
    expect(levelOf(undefined)).toBe('ok')
  })
})

// --------------------------------------------------------- lecturas ausentes

describe('una lectura que no se pudo tomar', () => {
  it('dice “No disponible” y el motivo, no un cero', () => {
    const metric = cpuMetric({ available: false, reason: 'psutil no está instalado' })
    expect(metric.value).toBe('No disponible')
    expect(metric.hint).toBe('psutil no está instalado')
    expect(metric.percent).toBeNull()
    expect(metric.available).toBe(false)
  })

  it('vale para todas por igual', () => {
    const off = { available: false, reason: 'no se pudo' }
    for (const metric of [cpuMetric(off), diskMetric(off), gpuMetric(off), processMetric(off)]) {
      expect(metric.value).toBe('No disponible')
      expect(metric.percent).toBeNull()
    }
  })

  it('una GPU inexistente no se dibuja como una GPU ociosa', () => {
    const metric = gpuMetric({ available: false, reason: 'no se detectó una GPU' })
    expect(metric.value).not.toBe('0%')
    expect(metric.percent).toBeNull()
  })

  it('una GPU presente que no publica utilización tampoco', () => {
    // La tarjeta está y responde; ese dato en particular no lo expone. Un 0%
    // ahí sería tan falso como en el caso de arriba.
    const metric = gpuMetric({
      available: true,
      cards: [
        {
          name: 'Tarjeta',
          percent: null,
          memory_used: 1024,
          memory_total: 2048,
          temperature: null,
        },
      ],
    })
    expect(metric.available).toBe(true)
    expect(metric.value).toBe('—')
    expect(metric.percent).toBeNull()
  })
})

// ------------------------------------------------------------ lecturas reales

describe('una lectura real', () => {
  it('la CPU dice que es de todo el equipo, no del proceso', () => {
    // Los navegadores son procesos aparte y son la mayor parte del gasto: una
    // cifra del proceso sola mostraría una máquina ocupada como si estuviera
    // libre, así que el matiz tiene que estar escrito.
    const metric = cpuMetric({ available: true, percent: 4.7, cores: 12 })
    expect(metric.value).toBe('5%')
    expect(metric.hint).toContain('de todo el equipo')
    expect(metric.hint).toContain('12 núcleos')
  })

  it('el disco nombra el volumen que midió', () => {
    const metric = diskMetric({
      available: true,
      path: '/home/aimm/.ai-marketplace-monitor',
      total: 1024 ** 3 * 100,
      used: 1024 ** 3 * 92,
      free: 1024 ** 3 * 8,
      percent: 92,
    })
    expect(metric.value).toBe('92%')
    expect(metric.hint).toContain('/home/aimm/.ai-marketplace-monitor')
    expect(levelOf(metric.percent)).toBe('alert')
  })

  it('la GPU cuenta las tarjetas de más', () => {
    const card = {
      name: 'GTX 1660',
      percent: 12,
      memory_used: 1024 ** 3,
      memory_total: 1024 ** 3 * 6,
      temperature: 45,
    }
    const metric = gpuMetric({ available: true, cards: [card, { ...card, name: 'Otra' }] })
    expect(metric.hint).toContain('GTX 1660 +1')
    expect(metric.hint).toContain('45 °C')
  })
})

// ---------------------------------------------------------------- navegadores

describe('los navegadores del scraper', () => {
  it('cero es un número, no una lectura ausente', () => {
    // Es la diferencia con las demás: "ningún navegador abierto" es un hecho
    // que el scraper conoce con certeza, no algo que no se pudo medir.
    const metric = browsersMetric({ count: 0, tabs: 0, detail: [] })
    expect(metric.available).toBe(true)
    expect(metric.value).toBe('0')
    expect(metric.hint).toMatch(/ninguno/i)
  })

  it('detalla qué carril tiene cuántas pestañas', () => {
    const metric = browsersMetric({
      count: 2,
      tabs: 3,
      detail: [
        { lane: 'main', tabs: 2, profile: 'browser-profile-main', at: '' },
        { lane: 'mercadolibre', tabs: 1, profile: null, at: '' },
      ],
    })
    expect(metric.value).toBe('2')
    expect(metric.hint).toContain('3 pestañas')
    expect(metric.hint).toContain('main (2)')
    expect(metric.hint).toContain('mercadolibre (1)')
  })

  it('una sola pestaña se dice en singular', () => {
    const metric = browsersMetric({
      count: 1,
      tabs: 1,
      detail: [{ lane: 'main', tabs: 1, profile: null, at: '' }],
    })
    expect(metric.hint).toContain('1 pestaña ')
  })
})

// ------------------------------------------------------------------ el conjunto

describe('el panel entero', () => {
  it('sin datos muestra las seis lecturas como no disponibles', () => {
    const metrics = metricsOf(undefined)
    expect(metrics).toHaveLength(6)
    // Los navegadores son la excepción: cero es una respuesta.
    const browsers = metrics.find((metric) => metric.label.includes('Navegadores'))
    expect(browsers?.available).toBe(true)
    for (const metric of metrics.filter((entry) => entry !== browsers)) {
      expect(metric.available).toBe(false)
    }
  })
})

describe('la antigüedad de la muestra', () => {
  const base: ResourceState = {
    pending: false,
    interval: 5,
    browsers: { count: 0, tabs: 0, detail: [] },
  }

  it('sin muestra dice que se está tomando la primera', () => {
    expect(sampleAgeSentence({ ...base, pending: true })).toMatch(/primera muestra/i)
  })

  it('una muestra reciente se dice como reciente', () => {
    expect(sampleAgeSentence({ ...base, at: Date.now() / 1000 })).toMatch(/segundos/)
  })

  it('una muestra vieja avisa de que el muestreo puede estar detenido', () => {
    // Un panel congelado es el modo de falla, y el único síntoma es que los
    // números dejan de moverse — indistinguible de una máquina tranquila.
    expect(sampleAgeSentence({ ...base, at: Date.now() / 1000 - 600 })).toMatch(/detenido/)
  })
})
