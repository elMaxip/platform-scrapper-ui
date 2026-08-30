// Las lecturas de recursos: nunca inventar un número.
//
// La regla que este módulo tiene que sostener es una sola y es fácil de romper
// sin darse cuenta: un cero y un “no sé” no son lo mismo. Una GPU al 0% en una
// máquina que no tiene GPU se lee como una GPU ociosa, y una barra al 0% se ve
// exactamente igual de tranquilizadora que una medición real de 0.

import { describe, expect, it } from 'vitest'
import type { DriveHealth, ResourceState, TemperatureSensor } from '../api/scraper'
import {
  ALERT_AT,
  WARN_AT,
  browsersMetric,
  cpuMetric,
  driveLevel,
  driveLifeSentence,
  formatCelsius,
  formatPowerOnHours,
  machineSentence,
  memoryMetric,
  temperatureLevel,
  temperatureRows,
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

// ------------------------------------------------- de qué máquina son los números

describe('de qué máquina hablan las lecturas', () => {
  it('no dice nada cuando es la máquina de verdad', () => {
    // Sin contenedor no hay ambigüedad que aclarar, y una nota permanente que
    // no aporta nada es una nota que la gente deja de leer.
    expect(machineSentence({ kind: 'host', name: 'x', platform: 'Linux' })).toBe('')
  })

  it('en un contenedor Linux aclara que CPU y RAM sí son del anfitrión', () => {
    const text = machineSentence({ kind: 'container', name: 'x', platform: 'Linux' })
    expect(text).toMatch(/contenedor/)
    expect(text).toMatch(/anfitri/)
  })

  it('en la VM de Docker Desktop avisa que no son los de Windows', () => {
    // El caso que originó todo esto: 7,7 GB en un equipo de 16.
    const text = machineSentence({ kind: 'vm', name: 'x', platform: 'Linux' })
    expect(text).toMatch(/virtual/)
    expect(text).toMatch(/Windows/)
  })

  it('sin dato no inventa una frase', () => {
    expect(machineSentence(undefined)).toBe('')
  })
})

describe('el límite del contenedor en la RAM', () => {
  it('lo nombra y dice cuánto tiene la máquina', () => {
    const metric = memoryMetric({
      available: true,
      percent: 50,
      total: 4 * 1024 ** 3,
      used: 2 * 1024 ** 3,
      free: 2 * 1024 ** 3,
      limited_by: 'cgroup',
      machine_total: 64 * 1024 ** 3,
    })
    expect(metric.hint).toMatch(/límite del contenedor/)
    expect(metric.hint).toContain('64 GB')
  })

  it('sin límite no agrega ruido', () => {
    const metric = memoryMetric({
      available: true,
      percent: 50,
      total: 16 * 1024 ** 3,
      used: 8 * 1024 ** 3,
      free: 8 * 1024 ** 3,
      limited_by: null,
      machine_total: 16 * 1024 ** 3,
    })
    expect(metric.hint).not.toMatch(/límite/)
  })
})

describe('qué disco se midió', () => {
  it('lo dice cuando es el del equipo', () => {
    const metric = diskMetric({
      available: true,
      path: '/host/root',
      measures: 'host',
      total: 1000,
      used: 500,
      free: 500,
      percent: 50,
    })
    expect(metric.hint).toMatch(/disco del equipo/)
  })

  it('nombra la ruta cuando es el de los datos', () => {
    const metric = diskMetric({
      available: true,
      path: '/home/aimm/.ai-marketplace-monitor',
      measures: 'data',
      total: 1000,
      used: 500,
      free: 500,
      percent: 50,
    })
    expect(metric.hint).toContain('/home/aimm/.ai-marketplace-monitor')
  })
})

// ---------------------------------------------------------------- temperaturas

describe('temperaturas', () => {
  const sensor = (over: Partial<TemperatureSensor> = {}): TemperatureSensor => ({
    component: 'CPU',
    chip: 'k10temp',
    label: 'Tctl',
    celsius: 61,
    high: 85,
    critical: 95,
    ...over,
  })

  it('agrupa por componente y ordena por la más caliente', () => {
    const rows = temperatureRows({
      available: true,
      sensors: [
        sensor({ component: 'SSD NVMe', chip: 'nvme', label: 'Composite', celsius: 44 }),
        sensor({ celsius: 61 }),
        sensor({ label: 'Tccd1', celsius: 70 }),
      ],
    })
    expect(rows.map((row) => row.component)).toEqual(['CPU', 'SSD NVMe'])
    expect(rows[0].hottest).toBe(70)
    expect(rows[0].sensors[0].celsius).toBe(70)
  })

  it('sin sensores no devuelve filas', () => {
    expect(temperatureRows({ available: false, reason: 'sin módulos' })).toEqual([])
    expect(temperatureRows(undefined)).toEqual([])
  })

  it('el nivel sale de los umbrales del driver', () => {
    expect(temperatureLevel(sensor({ celsius: 61 }))).toBe('ok')
    expect(temperatureLevel(sensor({ celsius: 86 }))).toBe('warn')
    expect(temperatureLevel(sensor({ celsius: 96 }))).toBe('alert')
  })

  it('sin umbral no hay color', () => {
    // 85 °C es rutina en una GPU y una emergencia en un SSD: un umbral
    // inventado acá pintaría de rojo algo que puede estar perfecto.
    expect(temperatureLevel(sensor({ celsius: 95, high: null, critical: null }))).toBe('ok')
  })

  it('formatea en grados enteros', () => {
    expect(formatCelsius(61.4)).toBe('61 °C')
    expect(formatCelsius(null)).toBe('—')
  })
})

// ------------------------------------------------------------- vida del disco

describe('vida útil del almacenamiento', () => {
  const drive = (over: Partial<DriveHealth> = {}): DriveHealth => ({
    device: '/dev/nvme0',
    model: 'Samsung 980',
    passed: true,
    life_used: 7,
    spare_available: 100,
    power_on_hours: 9000,
    celsius: 41,
    ...over,
  })

  it('dice cuánta vida queda, no cuánta se gastó', () => {
    expect(driveLifeSentence(drive({ life_used: 7 }))).toBe('93% de vida restante')
  })

  it('un disco mecánico no tiene desgaste y no por eso está enfermo', () => {
    expect(driveLifeSentence(drive({ life_used: null }))).toMatch(/sin dato/)
    expect(driveLevel(drive({ life_used: null }))).toBe('ok')
  })

  it('el veredicto del disco manda sobre el desgaste', () => {
    // Un SMART en FAILED es una alarma por mucho que le quede vida nominal.
    expect(driveLevel(drive({ passed: false, life_used: 2 }))).toBe('alert')
  })

  it('el desgaste alto avisa', () => {
    expect(driveLevel(drive({ life_used: 50 }))).toBe('ok')
    expect(driveLevel(drive({ life_used: 80 }))).toBe('warn')
    expect(driveLevel(drive({ life_used: 95 }))).toBe('alert')
  })

  it('las horas encendido se dicen en la unidad que se entiende', () => {
    // "40000 h" no le dice nada a nadie; "4,6 años" sí.
    expect(formatPowerOnHours(20)).toBe('20 h')
    expect(formatPowerOnHours(24 * 40)).toBe('40 días')
    expect(formatPowerOnHours(40000)).toBe('4.6 años')
    expect(formatPowerOnHours(null)).toBe('—')
  })
})
