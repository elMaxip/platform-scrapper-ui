// Lo de arriba de Resultados: la mejor oportunidad del momento, la actividad de
// la semana y los filtros que no son de tipo.
//
// Todo sale de lo que ya está en memoria (los grupos y los precios objetivo del
// config): nada de esto pide un endpoint propio ni guarda nada. Y todo mira solo
// lo que pasó los filtros de la búsqueda — una descartada no puede ser "la mejor
// oportunidad", por la misma razón por la que no entra en el mínimo del grupo.

import type { Group, GroupKind } from './groups'
import type { Listing } from './normalize'
import type { Sample } from './priceChart'
import { toSeries } from './priceChart'
import type { TargetMap, TargetReading } from './targets'
import { headlineReading, readingsFor } from './targets'

/**
 * La tarjeta grande: la publicación más barata frente a algo, y ese algo.
 *
 * Dos varas, en orden: el precio objetivo, que es lo que el usuario dijo que
 * pagaría, y si ninguna búsqueda tiene uno (o todo está por encima de él), el
 * promedio del propio grupo, que es lo que el mercado pide por lo mismo. Sin la
 * segunda la tarjeta no salía nunca en un archivo sin objetivos, que es el caso
 * común, y la pantalla perdía la mitad de su cabecera.
 */
export type Opportunity =
  | {
      basis: 'target'
      group: Group
      listing: Listing
      price: number
      reading: TargetReading
      /** `price - reference`: negativo es cuánto queda por debajo. */
      difference: number
    }
  | {
      basis: 'average'
      group: Group
      listing: Listing
      price: number
      reading: null
      difference: number
    }

/**
 * La mejor oportunidad, o `null` si no hay ninguna.
 *
 * Contra el objetivo, "oportunidad" quiere decir *en o bajo* él: un grupo que
 * está todo por encima de lo que dijiste que pagarías no es una oportunidad
 * aunque sea el que menos se pasa. Entre varios gana el que más baja en plata,
 * que es lo que se ahorra.
 *
 * Contra el promedio gana la que más baja *en proporción*: $20.000 menos es
 * una ganga en un juego y nada en una consola, y comparar grupos distintos en
 * plata siempre premiaría al más caro. Un grupo de una sola publicación no
 * tiene contra qué compararse y no entra.
 */
export function bestOpportunity(groups: Group[], targets: TargetMap): Opportunity | null {
  let best: Opportunity | null = null
  for (const group of groups) {
    const reading = headlineReading(readingsFor(group, targets))
    if (!reading || reading.difference === null || reading.difference > 0) continue
    if (best && best.difference <= reading.difference) continue
    const listing = group.listings.find(
      (candidate) =>
        candidate.matched &&
        candidate.priceValue === reading.best &&
        candidate.marketplace.toLowerCase() === reading.marketplace.toLowerCase(),
    )
    if (listing) {
      best = {
        basis: 'target',
        group,
        listing,
        price: reading.best as number,
        reading,
        difference: reading.difference,
      }
    }
  }
  if (best) return best

  let ratio = 0
  for (const group of groups) {
    if (group.avgPrice === null || group.avgPrice <= 0 || group.pricedCount < 2) continue
    const listing = cheapest(group)
    if (!listing) continue
    const price = listing.priceValue as number
    const below = (group.avgPrice - price) / group.avgPrice
    if (below <= ratio) continue
    ratio = below
    best = {
      basis: 'average',
      group,
      listing,
      price,
      reading: null,
      difference: Math.round(price - group.avgPrice),
    }
  }
  return best
}

/** La más barata que pasó los filtros y tiene precio. */
function cheapest(group: Group): Listing | null {
  let found: Listing | null = null
  for (const listing of group.listings) {
    if (!listing.matched || listing.priceValue === null) continue
    if (!found || listing.priceValue < (found.priceValue as number)) found = listing
  }
  return found
}

/**
 * El precio más barato del grupo a lo largo de los últimos `days` días.
 *
 * No es la serie de una publicación sino la del mínimo: en cada momento, lo
 * más barato que había entre las publicaciones que el monitor ya conocía, cada
 * una con el último precio que tenía hasta entonces. Es lo que contesta "¿está
 * más barato que de costumbre?", que es la pregunta de la tarjeta.
 *
 * Empieza con el mínimo vigente al abrirse la ventana (si ya había algo) y
 * después agrega un punto solo cuando el mínimo cambia. Una publicación sin
 * serie de precios cuenta con su precio de ahora desde que apareció.
 */
export function groupLowSeries(group: Group, now: number, days = 30): Sample[] {
  const from = now - days * DAY_MS
  const events: { at: number; key: string; value: number }[] = []
  for (const listing of group.listings) {
    if (!listing.matched) continue
    const series = toSeries(listing.price_points)
    if (series.timed || (series.samples.length === 1 && listing.price_points.length === 1)) {
      const samples = series.timed
        ? series.samples
        : [{ value: series.samples[0].value, at: pointTime(listing) }]
      for (const sample of samples) events.push({ at: sample.at, key: listing.key, value: sample.value })
    } else if (listing.priceValue !== null) {
      events.push({ at: listing.firstSeenMs, key: listing.key, value: listing.priceValue })
    }
  }
  events.sort((a, b) => a.at - b.at)

  const current = new Map<string, number>()
  const low = () => (current.size ? Math.min(...current.values()) : null)
  const samples: Sample[] = []
  let index = 0
  for (; index < events.length && events[index].at <= from; index++) {
    current.set(events[index].key, events[index].value)
  }
  const opening = low()
  if (opening !== null) samples.push({ value: opening, at: from })
  for (; index < events.length && events[index].at <= now; index++) {
    current.set(events[index].key, events[index].value)
    const value = low() as number
    if (!samples.length || samples[samples.length - 1].value !== value) {
      samples.push({ value, at: events[index].at })
    }
  }
  return samples
}

/** Cuándo tomó su precio una publicación de un solo punto. */
function pointTime(listing: Listing): number {
  const at = Date.parse(listing.price_points[0]?.ts ?? '')
  return Number.isFinite(at) ? at : listing.firstSeenMs
}

/**
 * Si `price` es lo más barato que se vio en la serie del mínimo.
 *
 * Con un solo punto no hay "lo más bajo en 30 días" que decir: sería verdad
 * pero no informaría nada, y la frase promete una comparación.
 */
export function isLowestOf(series: Sample[], price: number): boolean {
  if (series.length < 2) return false
  return series.every((sample) => price <= sample.value)
}


const DAY_MS = 24 * 60 * 60 * 1000

/** Un día de la semana: cuántas publicaciones nuevas aparecieron. */
export interface DayCount {
  /** Medianoche local del día, en ms. */
  start: number
  /** "Lun", "Mar"… */
  label: string
  count: number
}

export interface WeekActivity {
  /** De más viejo a hoy, siempre siete. */
  days: DayCount[]
  /** Nuevas en los siete días. */
  total: number
  /** Las que bajaron de precio en los siete días. */
  drops: number
}

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

function startOfDay(ms: number): number {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/**
 * Las publicaciones nuevas de los últimos siete días, día por día.
 *
 * Por día *calendario* local y no por ventanas de 24 h desde ahora: la barra
 * dice "Jue", y una ventana que empieza a las 15:00 del jueves no es el jueves.
 * Una publicación nueva es una que el monitor vio por primera vez ese día
 * (`first_seen`); una bajada cuenta por el día en que se registró el cambio.
 */
export function weekActivity(listings: Listing[], now: number): WeekActivity {
  const today = startOfDay(now)
  const days: DayCount[] = []
  for (let back = 6; back >= 0; back--) {
    // Por fecha y no restando 24 h: un cambio de horario dejaría un día de 23
    // o 25 horas y la barra quedaría corrida una hora.
    const date = new Date(today)
    date.setDate(date.getDate() - back)
    days.push({ start: date.getTime(), label: WEEKDAYS[date.getDay()], count: 0 })
  }
  const from = days[0].start
  const until = today + DAY_MS
  let total = 0
  let drops = 0
  for (const listing of listings) {
    if (!listing.matched) continue
    const seen = listing.firstSeenMs
    if (seen >= from && seen < until) {
      const day = startOfDay(seen)
      const slot = days.find((candidate) => candidate.start === day)
      if (slot) {
        slot.count += 1
        total += 1
      }
    }
    const dropped = listing.priceDroppedAt
    if ((listing.priceDropValue ?? 0) > 0 && dropped >= from && dropped < until) drops += 1
  }
  return { days, total, drops }
}

/**
 * Qué tarjetas se muestran. `null` es todas.
 *
 * Dos filtros que miran el precio y tres que miran qué es la tarjeta. Los de
 * tipo son tres y no dos porque son tres cosas distintas: las publicaciones que
 * encontró una búsqueda, los seguimientos que el usuario juntó a mano, y el
 * seguimiento suelto, que es una publicación y no un conjunto de nada.
 */
export type GroupFilter = 'under' | 'drops' | GroupKind | null

/** Si un grupo pasa un filtro. */
export function matchesFilter(group: Group, filter: GroupFilter, targets: TargetMap): boolean {
  if (filter === null) return true
  if (filter === 'drops') return group.dropCount > 0
  if (filter === 'under') {
    const reading = headlineReading(readingsFor(group, targets))
    return reading !== null && (reading.difference as number) <= 0
  }
  return group.kind === filter
}
