// La pantalla Seguimientos, en datos: qué grupos hay, qué página va en cada uno
// y qué se puede decir de ella.
//
// La agrupación es la del config (`[track.<x>] group`), no la de las
// publicaciones, por la misma razón que en `groups.ts`: que dos seguimientos
// sean el mismo producto lo decidió el usuario en el archivo. Lo que cada fila
// cuenta de la página —título, foto, precio, cuándo se leyó— sale en cambio de
// la publicación que el scraper guardó para ese seguimiento, y si todavía no
// hay ninguna la fila lo dice en vez de rellenar con nada.

import type { Listing } from './normalize'
import { foldText } from './normalize'
import type { TrackerDraft } from './trackers'
import { TRACKED_PLATFORM, savedPageName } from './trackers'

export interface TrackerRow {
  tracker: TrackerDraft
  /** Lo último que el scraper guardó de esa página, o null si aún no la lee. */
  listing: Listing | null
}

export interface TrackerSection {
  /** El nombre del grupo, o null para los que no tienen. */
  group: string | null
  rows: TrackerRow[]
}

/** El nombre bajo el que Resultados guarda lo de un seguimiento. */
export function trackerBucket(tracker: TrackerDraft): string {
  return tracker.group.trim() || tracker.name
}

/** El id de ruta del grupo de Resultados que tiene a ese seguimiento. */
export function trackerGroupId(tracker: TrackerDraft): string {
  return foldText(trackerBucket(tracker))
}

/**
 * Los seguimientos por grupo: primero los grupos, por nombre, y al final los
 * que no tienen ninguno. Dentro de cada uno, en el orden del archivo.
 */
export function trackerSections(trackers: TrackerDraft[], listings: Listing[]): TrackerSection[] {
  const latest = new Map<string, Listing>()
  for (const listing of listings) {
    if (listing.source.id !== TRACKED_PLATFORM) continue
    const current = latest.get(listing.item)
    // Una página seguida es una sola publicación; si hubiera dos (una dirección
    // que cambió de id), la que se vio último es la que describe la página hoy.
    if (!current || listing.lastSeenMs > current.lastSeenMs) latest.set(listing.item, listing)
  }

  const groups = new Map<string, TrackerRow[]>()
  const loose: TrackerRow[] = []
  for (const tracker of trackers) {
    const row = { tracker, listing: latest.get(tracker.name) ?? null }
    const group = tracker.group.trim()
    if (!group) {
      loose.push(row)
      continue
    }
    const rows = groups.get(group)
    if (rows) rows.push(row)
    else groups.set(group, [row])
  }

  const sections: TrackerSection[] = [...groups]
    .sort(([a], [b]) => a.localeCompare(b, 'es'))
    .map(([group, rows]) => ({ group, rows }))
  if (loose.length) sections.push({ group: null, rows: loose })
  return sections
}

/** "Grupo, 3 páginas" / "Sin grupo, 1 página". */
export function sectionOverline(section: TrackerSection): string {
  const count = section.rows.length
  const pages = `${count} ${count === 1 ? 'página' : 'páginas'}`
  return section.group ? `Grupo, ${pages}` : `Sin grupo, ${pages}`
}

/** De dónde es la página: el sitio, o el nombre del archivo guardado. */
export function trackerSite(url: string): string {
  const saved = savedPageName(url)
  if (saved) return `archivo guardado · ${saved}`
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** El aviso de stock que tiene puesto, que es lo único del stock que es del config. */
export function stockAlertText(minStock: string): string {
  const minimum = minStock.trim()
  if (!minimum) return 'Sin aviso de stock'
  return `Avisa con ${minimum} ${minimum === '1' ? 'unidad' : 'unidades'} o menos`
}

/** La última vez que el precio se movió, como lo cuenta la publicación. */
export function priceChange(
  listing: Listing,
  format: (value: number) => string,
): { tone: 'down' | 'up' | 'flat'; text: string } {
  if (listing.priceDropValue !== null) {
    return { tone: 'down', text: `bajó ${format(listing.priceDropValue)}` }
  }
  if (listing.priceRiseValue !== null) {
    return { tone: 'up', text: `subió ${format(listing.priceRiseValue)}` }
  }
  return { tone: 'flat', text: 'sin cambios' }
}

/**
 * La disponibilidad que devuelve "analizar página", en palabras.
 *
 * Los dos valores que el extractor normaliza (`in_stock`, `out_of_stock`)
 * se traducen; cualquier otro se muestra como llegó, porque es lo que la página
 * dijo y no hay con qué corregirlo.
 */
export function availabilityText(raw: string): string {
  const value = raw.trim().toLowerCase().replace(/^https?:\/\/schema\.org\//, '')
  if (value === 'in_stock' || value === 'instock') return 'Se puede comprar'
  if (value === 'out_of_stock' || value === 'outofstock' || value === 'soldout') return 'Agotado'
  return raw.trim()
}
