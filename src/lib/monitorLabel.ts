// El estado del monitor en palabras: qué estado es (la píldora) y qué está
// haciendo (la frase de abajo). Vive fuera de `MonitorBar` porque lo leen dos
// lugares —la barra y el riel de navegación— y un componente que exporta
// funciones rompe el refresco en caliente de Vite.

import type { Monitor } from '../hooks/useMonitor'
import { formatRelative } from './format'
import { specOf } from './platforms'
import type { PlatformKind } from './platforms'

const LABELS: Record<Monitor['state'], { text: string; tone: string }> = {
  running: { text: 'Activo', tone: 'ok' },
  paused: { text: 'En pausa', tone: 'warn' },
  down: { text: 'Apagado', tone: 'bad' },
  unknown: { text: 'Comprobando…', tone: 'idle' },
}

/**
 * The pill, which has to tell the two kinds of stop apart.
 *
 * Both are "paused" to the server — there is one switch — but they are not the
 * same thing to the user: one left the running search to finish, the other cut
 * it off and closed the browser. Showing "En pausa" after pressing "Detener"
 * would be the interface disagreeing with the button that produced the state.
 */
export function stateLabel(monitor: Monitor): { text: string; tone: string } {
  if (monitor.state === 'down' || monitor.state === 'unknown') return LABELS[monitor.state]
  if (monitor.runState === 'stopped') return { text: 'Detenido', tone: 'bad' }
  if (monitor.runState === 'paused') return { text: 'En pausa', tone: 'warn' }
  return LABELS.running
}

/** What the monitor is doing, in one line under the pill. */
export function hint(monitor: Monitor): string {
  const { state, scraping } = monitor

  if (state === 'down') {
    return 'No hay nadie respondiendo en el puerto del monitor. Ejecútalo con ai-marketplace-monitor --webui.'
  }
  if (monitor.runState === 'stopped') {
    return 'Detenido: se cortó la búsqueda en curso y se cerraron los navegadores. Vuelve con “Iniciar”. Se mantiene aunque reinicies el monitor.'
  }
  if (monitor.runState === 'paused') {
    return 'En pausa: se cortó la búsqueda en curso y no se inicia ninguna nueva. Los navegadores siguen abiertos. Vuelve con “Reanudar”. Se mantiene aunque reinicies el monitor.'
  }
  if (scraping.cancelling) {
    return scraping.cancel_mode === 'pause'
      ? 'Pausando: cortando la búsqueda en curso sin cerrar los navegadores…'
      : 'Deteniendo la búsqueda en curso y cerrando los navegadores…'
  }
  if (scraping.running) {
    // With platforms running in parallel there is more than one job under way,
    // and naming only the first would describe half of what is happening.
    const lanes = scraping.lanes ?? []
    if (lanes.length > 1) {
      return `${lanes.length} procesos en paralelo: ${lanes.map(laneLabel).join(' · ')}.`
    }
    const { item, marketplace, started_at } = lanes[0] ??
      scraping.current ?? {
        item: '',
        marketplace: '',
        started_at: '',
      }
    // The refresher reports itself under this name rather than as a product.
    if (marketplace === 'updates') {
      return `Revisando publicaciones ya guardadas${since(started_at)}.`
    }
    return item
      ? `Buscando “${item}”${since(started_at)}.`
      : `Búsqueda en curso${since(started_at)}.`
  }
  if (scraping.run_requested) {
    return 'Búsqueda pedida: el monitor la empieza en cuanto termine lo que está haciendo.'
  }
  return 'El monitor busca según el intervalo configurado en Ajustes.'
}

/** One running job in a few words, for the "several at once" line. */
function laneLabel(lane: { item: string; marketplace: string }): string {
  if (lane.marketplace === 'updates') return 'revisión de publicaciones'
  const platform = specOf(lane.marketplace as PlatformKind)?.chip ?? lane.marketplace
  return lane.item ? `${platform}: ${lane.item}` : platform
}

/** " (hace 2 minutos)", or nothing when the timestamp is unusable. */
function since(iso: string): string {
  const relative = formatRelative(Date.parse(iso))
  return relative ? ` (empezó ${relative})` : ''
}

