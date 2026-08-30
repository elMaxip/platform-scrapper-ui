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
  DriveHealth,
  GpuReading,
  MachineInfo,
  MemoryReading,
  ProcessReading,
  ResourceState,
  TemperatureReading,
  TemperatureSensor,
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
  // Un tope de cgroup por debajo de la RAM de la máquina es el número que de
  // verdad decide si el proceso vive, así que se dice cuál es y de dónde sale.
  // "8 GB" queriendo decir "la máquina tiene 64 y podemos usar 8" es una frase
  // distinta de "la máquina tiene 8".
  const capped = reading.limited_by === 'cgroup'
  const hint = `${formatBytes(reading.used)} de ${formatBytes(reading.total)} · quedan ${formatBytes(reading.free)}`
  return {
    label: 'RAM',
    value: formatPercent(reading.percent),
    hint: capped
      ? `${hint} · límite del contenedor, la máquina tiene ${formatBytes(reading.machine_total)}`
      : hint,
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
  // Qué volumen es la mitad de la respuesta. Dentro de un contenedor sin el
  // disco del host montado, `data` es su propio filesystem — en Docker Desktop
  // un disco virtual disperso que anuncia un terabyte que no tiene y dice que
  // sobra espacio hasta que el disco real se llena.
  const scope =
    reading.measures === 'host' ? 'disco del equipo' : `en ${reading.path ?? '—'}`
  return {
    label: 'Disco',
    value: formatPercent(reading.percent),
    hint: `quedan ${formatBytes(reading.free)} de ${formatBytes(reading.total)} · ${scope}`,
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


/**
 * De qué máquina hablan las lecturas, en una frase.
 *
 * Existe porque "la máquina donde corre el scraper" deja de ser inequívoco en
 * cuanto hay un contenedor: puede ser el host, su porción de él, o una máquina
 * virtual entre ambos y el hardware. Un número sin decir de cuál de las tres
 * salió es cómo alguien lee 7,7 GB en un equipo de 16 y concluye que la métrica
 * está rota.
 */
export function machineSentence(machine: MachineInfo | undefined): string {
  if (!machine) return ''
  if (machine.kind === 'vm') {
    // Docker Desktop en Windows. El kernel es el de la VM de WSL2 y Windows
    // está del otro lado de un hipervisor: no hay `/proc` que leer, así que
    // esto no es una limitación que se pueda arreglar montando algo.
    return 'medido dentro de la máquina virtual de Docker — no son los recursos de Windows'
  }
  if (machine.kind === 'container') {
    // En Linux `/proc` no está namespaced, así que estos SÍ son los del host.
    return 'medido dentro del contenedor · CPU y RAM son las del equipo anfitrión'
  }
  return ''
}

/** Las temperaturas, agrupadas por componente y ordenadas de más caliente a menos. */
export function temperatureRows(
  reading: TemperatureReading | undefined,
): { component: string; sensors: TemperatureSensor[]; hottest: number }[] {
  if (!reading?.available || !reading.sensors?.length) return []
  const groups = new Map<string, TemperatureSensor[]>()
  for (const sensor of reading.sensors) {
    const bucket = groups.get(sensor.component) ?? []
    bucket.push(sensor)
    groups.set(sensor.component, bucket)
  }
  return [...groups.entries()]
    .map(([component, sensors]) => ({
      component,
      sensors: [...sensors].sort((a, b) => b.celsius - a.celsius),
      hottest: Math.max(...sensors.map((sensor) => sensor.celsius)),
    }))
    .sort((a, b) => b.hottest - a.hottest)
}

/**
 * Si una temperatura es normal, alta o crítica.
 *
 * Contra los umbrales que informó el **driver**, nunca contra números
 * inventados acá: qué es "caliente" es una propiedad de la pieza — 85 °C es
 * rutina en una GPU y una emergencia en un SSD. Sin umbral, no hay color: es
 * más honesto que pintar de rojo algo que quizá está perfecto.
 */
export function temperatureLevel(sensor: TemperatureSensor): Level {
  if (sensor.critical !== null && sensor.celsius >= sensor.critical) return 'alert'
  if (sensor.high !== null && sensor.celsius >= sensor.high) return 'warn'
  return 'ok'
}

export function formatCelsius(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${Math.round(value)} °C`
}

/**
 * Las horas encendido, en la unidad en que se entienden.
 *
 * Un disco de servidor llega a 40.000 horas y "40000 h" no le dice nada a
 * nadie; "4,6 años" sí.
 */
export function formatPowerOnHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return '—'
  if (hours < 48) return `${Math.round(hours)} h`
  const days = hours / 24
  if (days < 365) return `${Math.round(days)} días`
  return `${(days / 365).toFixed(1)} años`
}

/** Lo que le queda de vida a un disco, en palabras. */
export function driveLifeSentence(drive: DriveHealth): string {
  if (drive.life_used === null) {
    // Un disco mecánico no publica desgaste y no por eso está enfermo. Decir
    // "0%" ahí sería inventar; decir "sin dato" es lo que pasa de verdad.
    return 'sin dato de desgaste'
  }
  const left = Math.max(0, 100 - drive.life_used)
  return `${Math.round(left)}% de vida restante`
}

/**
 * El nivel de un disco: la peor de las dos cosas que informa.
 *
 * El veredicto propio del disco manda — un SMART en FAILED es una alarma por
 * mucho que le quede desgaste nominal — y por debajo va el desgaste.
 */
export function driveLevel(drive: DriveHealth): Level {
  if (drive.passed === false) return 'alert'
  if (drive.life_used === null) return 'ok'
  if (drive.life_used >= 90) return 'alert'
  if (drive.life_used >= 75) return 'warn'
  return 'ok'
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
