// Lo que dice la tarjeta de una búsqueda, en palabras.
//
// La tarjeta pone una fila por plataforma (precio, estado, dónde) en vez de una
// línea corrida por plataforma: el mismo producto se pide distinto en Facebook y
// en una tienda, y una tabla deja ver esa diferencia de un vistazo, columna por
// columna. Todo sale del borrador que ya arma `searchConfig`, así que lo que la
// tarjeta afirma es lo que el archivo dice — nada se deduce de los resultados.

import type { MarketplaceInfo, PlatformDraft, PlatformKind } from './platforms'
import { FB_CONDITIONS, ML_CONDITIONS, ML_SITES, specOf } from './platforms'
import { formatPrice } from './format'
import { hasSchedule, scheduleSummary } from './schedule'
import type { SearchDraft } from './searchConfig'

/** Una fila de la tabla de plataformas. */
export interface PlatformRow {
  /** El nombre de la sección `[marketplace.<name>]`, para la key. */
  name: string
  label: string
  price: string
  /** Lo que la plataforma tiene sobre el precio además del rango. */
  priceNotes: string[]
  condition: string
  where: string
}

const NUMERIC = /^\d+(?:[.,]\d+)?$/

/**
 * Un monto del config, con separador de miles.
 *
 * La moneda solo si el archivo la nombra: los mínimos y máximos son números a
 * secas, y anteponerles un "$" sería inventar en qué se precia una búsqueda que
 * puede estar mirando Argentina. Un valor que no es un número se muestra tal
 * cual, porque es lo que el monitor va a leer.
 */
export function formatAmount(raw: string, currency = ''): string {
  const value = raw.trim()
  if (!NUMERIC.test(value)) return value
  const amount = Number(value.replace(',', '.'))
  // `formatPrice` dice "Gratis" para un 0, que es cierto de una publicación y
  // falso de un mínimo.
  if (amount === 0) return '0'
  return formatPrice(amount, currency)
}

/** "300.000 a 500.000", "Hasta 260.000", "Desde 1.000" o "Cualquiera". */
export function priceRange(min: string, max: string, currency = ''): string {
  const low = min.trim()
  const high = max.trim()
  if (low && high) return `${formatAmount(low, currency)} a ${formatAmount(high, currency)}`
  if (high) return `Hasta ${formatAmount(high, currency)}`
  if (low) return `Desde ${formatAmount(low, currency)}`
  return 'Cualquiera'
}

/** El estado que se pide, con el vocabulario de cada plataforma. */
export function conditionText(platform: PlatformDraft, kind: PlatformKind): string {
  // Una tienda solo vende nuevo: no tiene filtro de estado porque no hay otro.
  if (specOf(kind).optIn) return 'Nuevo'
  if (!platform.condition.length) return 'Cualquiera'
  const choices = kind === 'mercadolibre' ? ML_CONDITIONS : FB_CONDITIONS
  return platform.condition
    .map((value) => choices.find((choice) => choice.value === value)?.label ?? value)
    .join(', ')
}

/** Dónde busca: las ciudades o regiones de Facebook, el país de Mercado Libre. */
export function whereText(platform: PlatformDraft, kind: PlatformKind): string {
  if (kind === 'facebook') {
    if (platform.search_region.length) return platform.search_region.join(', ')
    if (platform.cities.length) {
      // El radio sin unidad: Facebook lo lee en km o en millas según el país de
      // la cuenta, y el archivo no dice cuál.
      return platform.cities
        .map((row) => {
          const city = row.city_name || row.search_city
          return row.radius ? `${city}, radio ${row.radius}` : city
        })
        .join(' · ')
    }
    return 'Sin ciudad propia'
  }
  if (kind === 'mercadolibre') {
    const site = ML_SITES.find((choice) => choice.value === platform.site)
    const country = site ? site.label.split('— ').pop() ?? site.value : platform.site
    const base = country || 'Todo el país'
    return platform.free_shipping === 'true' ? `${base} · envío gratis` : base
  }
  return 'Todo el catálogo'
}

function priceNotes(platform: PlatformDraft, currency: string): string[] {
  const notes: string[] = []
  if (platform.target_price.trim()) {
    notes.push(`objetivo ${formatAmount(platform.target_price, currency)}`)
  }
  const count = platform.excluded_price_patterns.length
  if (count) notes.push(`${count} ${count === 1 ? 'precio excluido' : 'precios excluidos'}`)
  // Por nombre, como en el resumen de siempre: cuántos patrones trae una lista
  // es de la lista, y el nombre dice dónde ir a mirarla.
  if (platform.excluded_price_pattern_sets.length) {
    notes.push(platform.excluded_price_pattern_sets.join(' + '))
  }
  return notes
}

/** Una fila por plataforma en la que la búsqueda corre, en el orden del archivo. */
export function platformRows(draft: SearchDraft, marketplaces: MarketplaceInfo[]): PlatformRow[] {
  return marketplaces
    .filter((marketplace) => draft.platforms[marketplace.name]?.enabled)
    .map((marketplace) => {
      const platform = draft.platforms[marketplace.name]
      const currency = marketplace.kind === 'facebook' ? (platform.cities[0]?.currency ?? '') : ''
      return {
        name: marketplace.name,
        label: specOf(marketplace.kind).chip,
        price: priceRange(platform.min_price, platform.max_price, currency),
        priceNotes: priceNotes(platform, currency),
        condition: conditionText(platform, marketplace.kind),
        where: whereText(platform, marketplace.kind),
      }
    })
}

/**
 * Cuándo corre, diciendo de quién es la programación.
 *
 * "General" nombra igual lo que dice la global: una búsqueda que la sigue no
 * tiene un horario distinto, tiene el mismo, y la tarjeta tiene que poder
 * contestar "¿cada cuánto?" sin mandar a Ajustes.
 */
export function scheduleLine(
  draft: SearchDraft,
  globalSummary: string,
): { own: boolean; text: string } {
  if (hasSchedule(draft.schedule)) {
    return { own: true, text: `Propia, ${scheduleSummary(draft.schedule)}` }
  }
  return { own: false, text: `General, ${globalSummary}` }
}

/** El filtro con IA en una línea, o null si la búsqueda no usa ninguno. */
export function aiText(draft: SearchDraft): string | null {
  if (!draft.ai.length) return null
  const rating = draft.rating[0]
  return rating ? `${draft.ai.join(', ')}, nota ${rating} o más` : draft.ai.join(', ')
}

/** Las palabras que descartan, de las tres claves, sin repetir y con dónde miran. */
export function exclusionChips(draft: SearchDraft): { word: string; scope: string }[] {
  const seen = new Set<string>()
  const chips: { word: string; scope: string }[] = []
  const add = (words: string[], scope: string) => {
    for (const word of words) {
      const key = `${scope}:${word}`
      if (seen.has(key)) continue
      seen.add(key)
      chips.push({ word, scope })
    }
  }
  add(draft.antikeywords, 'Título y descripción')
  add(draft.antikeywords_title, 'Solo el título')
  add(draft.antikeywords_description, 'Solo la descripción')
  return chips
}

/** Cuántas fichas se muestran antes de "+N más". */
export const CHIP_PREVIEW = 3

/** Las primeras `limit` y cuántas quedan escondidas. */
export function previewList<T>(values: T[], expanded: boolean, limit = CHIP_PREVIEW): {
  shown: T[]
  hidden: number
} {
  // Esconder una sola no ahorra nada: el botón "+1 más" ocupa lo mismo que ella.
  if (expanded || values.length <= limit + 1) return { shown: values, hidden: 0 }
  return { shown: values.slice(0, limit), hidden: values.length - limit }
}
