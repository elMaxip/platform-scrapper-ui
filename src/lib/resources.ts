// Las lecturas de recursos, en palabras.
//
// El backend manda números o un “no disponible” con su motivo, y nunca un cero
// que signifique “no sé” — esa es la regla que hace que estas funciones sean
// puras y cortas: no hay ningún caso en el que haya que adivinar si un 0 es un
// 0 de verdad. Lo único que se hace acá es formatear y decidir el color.
//
// El color no es decoración: un disco al 92% y un disco al 40% se leen igual en
// gris, y el primero es la razón por la que un día el scraper deja de poder
// guardar nada.

import type {
  BrowserInventory,
  CpuReading,
  DiskReading,
  GpuReading,
  MemoryReading,
  ProcessReading,
  ResourceState,
} from '../api/scraper'

/** Cuándo un porcentaje deja de ser normal, y cuándo es un problema. */
export const WARN_AT = 80
export const ALERT_AT = 92

export type Level = 'ok' | 'warn' | 'alert'

export function levelOf(percent: number | null | undefined): Level {
  if (percent === null || percent === undefined) return 'ok'
  if (percent >= ALERT_AT) return 'alert'
  if (percent >= WARN_AT) return 'warn'
  return 'ok'
}

/**
 * Bytes en la unidad que los hace legibles.
 *
 * Base 1024 y sufijos cortos, que es lo que usan el explorador de archivos y
 * `df`: un usuario que compara este número con el de su sistema tiene que ver
 * el mismo número.
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  // Un decimal desde 10 para abajo y ninguno arriba: "1,4 GB" dice algo,
  // "421,7 GB" solo agrega ruido a un número que ya se entiende.
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export function formatPercent(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return '—'
  return `${Math.round(percent)}%`
}

/** El valor y el detalle de una lectura, o el motivo por el que no está. */
export interface Metric {
  label: string
  value: string
  hint: string
  percent: number | null
  available: boolean
}

export function cpuMetric(reading: CpuReading | undefined): Metric {
  if (!reading?.available) {
    return {
      label: 'CPU',
      value: 'No disponible',
      hint: reading?.reason ?? 'todavía no se ha tomado ninguna muestra',
      percent: null,
      available: false,
    }
  }
  const cores = reading.cores ? `${reading.cores} núcleos lógicos` : ''
  const load = reading.load_average?.length
    ? `carga ${reading.load_average.map((value) => value.toFixed(2)).join(' / ')}`
    : ''
  return {
    label: 'CPU',
    value: formatPercent(reading.percent),
    // "De todo el equipo" es la mitad del dato: los navegadores son procesos
    // aparte y son la mayor parte del gasto, así que una cifra del proceso
    // sola mostraría una máquina ocupada como si estuviera libre.
    hint: [`de todo el equipo`, cores, load].filter(Boolean).join(' · '),
    percent: reading.percent ?? null,
    available: true,
  }
}

export function memoryMetric(reading: MemoryReading | undefined): Metric {
  if (!reading?.available) {
    return {
      label: 'RAM',
      value: 'No disponible',
      hint: reading?.reason ?? 'todavía no se ha tomado ninguna muestra',
      percent: null,
      available: false,
    }
  }
  return {
    label: 'RAM',
    value: formatPercent(reading.percent),
    hint: `${formatBytes(reading.used)} de ${formatBytes(reading.total)} · quedan ${formatBytes(reading.free)}`,
    percent: reading.percent ?? null,
    available: true,
  }
}

export function diskMetric(reading: DiskReading | undefined): Metric {
  if (!reading?.available) {
    return {
      label: 'Disco',
      value: 'No disponible',
      hint: reading?.reason ?? 'todavía no se ha tomado ninguna muestra',
      percent: null,
      available: false,
    }
  }
  return {
    label: 'Disco',
    value: formatPercent(reading.percent),
    // Qué volumen es la mitad de la respuesta: es el que guarda el caché de
    // publicaciones, los perfiles del navegador y el propio config.
    hint: `quedan ${formatBytes(reading.free)} de ${formatBytes(reading.total)} en ${reading.path ?? '—'}`,
    percent: reading.percent ?? null,
    available: true,
  }
}

export function gpuMetric(reading: GpuReading | undefined): Metric {
  if (!reading?.available || !reading.cards?.length) {
    return {
      label: 'GPU',
      value: 'No disponible',
      hint: reading?.reason ?? 'todavía no se ha tomado ninguna muestra',
      percent: null,
      available: false,
    }
  }
  const card = reading.cards[0]
  const extra = reading.cards.length > 1 ? ` +${reading.cards.length - 1}` : ''
  const memory =
    card.memory_used !== null && card.memory_total !== null
      ? `${formatBytes(card.memory_used)} de ${formatBytes(card.memory_total)}`
      : ''
  const temperature = card.temperature !== null ? `${Math.round(card.temperature)} °C` : ''
  return {
    label: 'GPU',
    // `percent` puede ser null aun con la tarjeta disponible: hay modelos que
    // no publican utilización. Un "—" ahí es correcto y un 0% sería mentira.
    value: formatPercent(card.percent),
    hint: [`${card.name}${extra}`, memory, temperature].filter(Boolean).join(' · '),
    percent: card.percent,
    available: true,
  }
}

export function browsersMetric(inventory: BrowserInventory | undefined): Metric {
  const count = inventory?.count ?? 0
  const tabs = inventory?.tabs ?? 0
  return {
    label: 'Navegadores del scraper',
    value: String(count),
    hint:
      count === 0
        ? 'ninguno abierto ahora mismo'
        : `${tabs} ${tabs === 1 ? 'pestaña' : 'pestañas'} · ${(inventory?.detail ?? [])
            .map((row) => `${row.lane} (${row.tabs})`)
            .join(', ')}`,
    percent: null,
    available: true,
  }
}

export function processMetric(reading: ProcessReading | undefined): Metric {
  if (!reading?.available) {
    return {
      label: 'Proceso del monitor',
      value: 'No disponible',
      hint: reading?.reason ?? 'todavía no se ha tomado ninguna muestra',
      percent: null,
      available: false,
    }
  }
  return {
    label: 'Proceso del monitor',
    value: formatBytes(reading.memory),
    // Los navegadores no cuentan acá y sí en los totales de arriba: esto
    // responde “¿el que está creciendo es el programa?”, no “¿cuánto gasta
    // todo esto?”.
    hint: `${formatPercent(reading.cpu_percent)} de CPU · ${reading.threads ?? '—'} hilos · sin contar los navegadores`,
    percent: null,
    available: true,
  }
}

/** Las seis lecturas, en el orden en que se muestran. */
export function metricsOf(resources: ResourceState | undefined): Metric[] {
  return [
    cpuMetric(resources?.cpu),
    memoryMetric(resources?.memory),
    diskMetric(resources?.disk),
    gpuMetric(resources?.gpu),
    browsersMetric(resources?.browsers),
    processMetric(resources?.process),
  ]
}

/**
 * Hace cuánto es la muestra, para poder ver un panel congelado.
 *
 * Un panel que se queda quieto es el modo de falla de esto, y el único síntoma
 * es justamente que los números dejan de moverse — que es indistinguible de una
 * máquina tranquila. La antigüedad de la muestra sí lo distingue.
 */
export function sampleAge(resources: ResourceState | undefined): number | null {
  if (!resources?.at) return null
  return Math.max(0, Date.now() / 1000 - resources.at)
}

export function sampleAgeSentence(resources: ResourceState | undefined): string {
  const age = sampleAge(resources)
  if (age === null) return 'tomando la primera muestra…'
  if (age < 15) return `medido hace unos segundos, cada ${Math.round(resources?.interval ?? 5)} s`
  if (age < 90) return `medido hace ${Math.round(age)} s`
  return `última medición hace ${Math.round(age / 60)} min — el muestreo puede estar detenido`
}
