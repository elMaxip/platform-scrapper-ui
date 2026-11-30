// Lecturas puras de la pantalla Estado que no son del estado del scraper en sí
// sino de cómo se dibuja: la geometría de un anillo, la frase de la última
// pasada de una búsqueda, la barra de la revisión y las cifras cortas de
// Equipo. Viven acá para poder testearlas sin navegador.

import type {
  MachineInfo,
  ResourceState,
  ScraperSearch,
  TemperatureReading,
  UpdatesState,
} from '../api/scraper'
import type { SessionInfo } from '../api/config'
import type { PlatformKind } from './platforms'
import { specOf } from './platforms'
import { formatBytes, formatPercent, temperatureRows } from './resources'

/** El trazo de un anillo de porcentaje: cuánto de la circunferencia va lleno. */
export interface RingGeometry {
  circumference: number
  /** Longitud del tramo lleno; 0 cuando no hay nada que dibujar. */
  filled: number
}

/**
 * Cuánto de un anillo pintar para un porcentaje.
 *
 * Un porcentaje ausente no es cero: devuelve `null` para que el anillo quede
 * solo con su pista, en vez de dibujar un 0% que se leería como "ocioso". Se
 * acota a 0–100 porque una muestra de CPU puede pasarse un poco de 100 en el
 * borde de una ventana, y un trazo más largo que la circunferencia se pisa a sí
 * mismo.
 */
export function ringGeometry(percent: number | null | undefined, radius: number): RingGeometry | null {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return null
  const circumference = 2 * Math.PI * radius
  const clamped = Math.min(100, Math.max(0, percent))
  return { circumference, filled: (clamped / 100) * circumference }
}

/** "sin nuevas", "1 nueva", "4 nuevas". */
export function newCount(count: number): string {
  if (count <= 0) return 'sin nuevas'
  return count === 1 ? '1 nueva' : `${count} nuevas`
}

/**
 * La última pasada de una búsqueda, a partir de sus plataformas.
 *
 * Cada plataforma informa su propia última ejecución, y una búsqueda corre en
 * varias. Se toma la más reciente como "cuándo", y se suman las nuevas que
 * informó cada plataforma en su última pasada: es lo que el usuario quiere
 * saber de la fila — "¿esta búsqueda encontró algo?" — sin abrir el detalle de
 * cada chip. Una plataforma que nunca informó `last_found` no suma un cero
 * inventado; si ninguna lo informó, no hay número.
 */
export function lastRunOf(rows: ScraperSearch[]): { at: string | null; found: number | null } {
  let at: string | null = null
  let atMs = -Infinity
  let found: number | null = null
  for (const row of rows) {
    if (row.last_finished_at) {
      const ms = Date.parse(row.last_finished_at)
      if (Number.isFinite(ms) && ms > atMs) {
        atMs = ms
        at = row.last_finished_at
      }
    }
    if (typeof row.last_found === 'number') found = (found ?? 0) + row.last_found
  }
  return { at, found }
}

/** La barra de la revisión: cuánto va lleno y qué dice debajo. */
export interface ReviewProgress {
  /** 0–100, para el ancho del relleno. */
  percent: number
  done: number
  total: number
}

/**
 * El avance de la ronda de revisión en curso, o `null` si no hay nada que
 * dibujar.
 *
 * Solo con una ronda corriendo y un total informado: un `progress` que quedó
 * de la ronda anterior no es avance de nada, y un total en cero dividiría por
 * cero o pintaría una barra llena sobre una cola vacía. Se acota porque el
 * monitor puede contar una ficha de más en el borde de una tanda, y un relleno
 * más ancho que la pista se sale de la píldora.
 */
export function reviewProgress(updates: Pick<UpdatesState, 'running' | 'progress'>): ReviewProgress | null {
  const progress = updates.progress
  if (!updates.running || !progress) return null
  const { done, total } = progress
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(done)) return null
  const clamped = Math.min(total, Math.max(0, done))
  return { percent: (clamped / total) * 100, done: clamped, total }
}

/**
 * La etiqueta del panel "ahora": qué está haciendo el scraper, en una palabra.
 *
 * Verde solo cuando de verdad corre algo (una fila `running` o una revisión en
 * curso), y entonces dice qué. Si no, manda lo que informa el monitor
 * (`run_state`): una pausa y un corte son cosas distintas — de una se vuelve
 * reanudando, del otro iniciando — y nunca se deducen de que no haya nada
 * corriendo.
 */
export function nowChip(state: {
  searching: boolean
  reviewing: boolean
  runState?: string
  phase: string
}): { text: string; tone: 'live' | 'warn' | 'bad' | 'idle' } {
  if (state.searching) return { text: 'Buscando', tone: 'live' }
  if (state.reviewing) return { text: 'Revisando', tone: 'live' }
  if (state.runState === 'paused') return { text: 'En pausa', tone: 'warn' }
  if (state.runState === 'stopped') return { text: 'Detenido', tone: 'bad' }
  if (state.phase === 'error') return { text: 'Error', tone: 'bad' }
  return { text: 'Esperando', tone: 'idle' }
}

/**
 * De qué máquina son las lecturas, en una frase corta para la línea de arriba.
 *
 * La versión larga (`machineSentence`) explica el porqué; acá solo cabe el
 * qué. Una máquina sin contenedor no dice nada: es el caso que nadie confunde.
 */
export function machineShort(machine: MachineInfo | undefined): string {
  if (machine?.kind === 'vm') return 'Docker Desktop: la máquina virtual, no Windows'
  if (machine?.kind === 'container') return 'Docker en Linux: RAM y núcleos del anfitrión'
  return ''
}

/** Una lectura de anillo de la pestaña Equipo: porcentaje, cifra y una línea corta. */
export interface Ring {
  label: string
  percent: number | null
  value: string
  hint: string
  available: boolean
}

function unavailable(label: string, reason: string | undefined): Ring {
  return {
    label,
    percent: null,
    value: 'No disponible',
    hint: reason ?? 'todavía no se ha tomado ninguna muestra',
    available: false,
  }
}

/** "1,9": la carga como la escribe alguien que habla español. */
function decimal(value: number): string {
  return value.toFixed(1).replace('.', ',')
}

/**
 * Los tres anillos de Equipo — procesador, memoria y disco — con la cifra que
 * importa de cada uno y nada más.
 *
 * Una lectura que no se pudo tomar dice "No disponible" con su motivo y deja el
 * anillo vacío: un 0% se leería como una máquina ociosa. El tope de cgroup se
 * nombra porque es el número que decide si el proceso vive, y `/proc/meminfo`
 * no lo ve.
 */
export function ringsOf(resources: ResourceState | undefined): Ring[] {
  const cpu = resources?.cpu
  const memory = resources?.memory
  const disk = resources?.disk
  return [
    cpu?.available
      ? {
          label: 'Procesador',
          percent: cpu.percent ?? null,
          value: cpu.cores ? `${cpu.cores} núcleos` : formatPercent(cpu.percent),
          hint: cpu.load_average?.length ? `Carga ${decimal(cpu.load_average[0])}` : '',
          available: true,
        }
      : unavailable('Procesador', cpu?.reason),
    memory?.available
      ? {
          label: 'Memoria',
          percent: memory.percent ?? null,
          value: `${formatBytes(memory.used)} de ${formatBytes(memory.total)}`,
          hint: memory.limited_by === 'cgroup' ? 'Tope del contenedor' : '',
          available: true,
        }
      : unavailable('Memoria', memory?.reason),
    disk?.available
      ? {
          label: 'Disco',
          percent: disk.percent ?? null,
          value: `${formatBytes(disk.used)} de ${formatBytes(disk.total)}`,
          hint: disk.measures === 'host' ? 'Disco del anfitrión' : (disk.path ?? ''),
          available: true,
        }
      : unavailable('Disco', disk?.reason),
  ]
}

/** La temperatura más alta del procesador, o `null` si el hardware no la informa. */
export function cpuTemperature(reading: TemperatureReading | undefined): number | null {
  const row = temperatureRows(reading).find((entry) => entry.component === 'CPU')
  return row ? row.hottest : null
}

/**
 * La sesión de una plataforma, en dos palabras para la columna de Equipo.
 *
 * Una tienda publica su catálogo a cualquiera, así que "Sin sesión" ahí sería
 * una alarma falsa: dice que no la necesita. Una sesión vencida no es una
 * sesión, aunque el archivo siga ahí.
 */
export function sessionLabel(
  kind: PlatformKind,
  info: SessionInfo | undefined,
  now: number,
): { text: string; tone: 'ok' | 'warn' | 'dim' } {
  if (!specOf(kind).needsSession) return { text: 'No la necesita', tone: 'dim' }
  if (!info?.saved) return { text: 'Sin sesión', tone: 'dim' }
  const expiry = info.expires_at ? Date.parse(info.expires_at) : 0
  if (expiry > 0 && expiry < now) return { text: 'Vencida', tone: 'warn' }
  return { text: 'Con sesión', tone: 'ok' }
}
