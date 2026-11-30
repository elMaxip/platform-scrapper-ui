// Seguir una página de producto, en un sitio para el que nadie escribió scraper.
//
// Una búsqueda pregunta "¿qué hay a la venta?". Un seguimiento pregunta "¿qué
// está haciendo *esto*?": una dirección, pegada por quien la quiere mirar, y
// releída en la misma revisión periódica que todo lo demás.
//
// Es una sección hermana de `[item.*]`, no una variante de ella, y por eso vive
// en su propio módulo: una búsqueda tiene frases y filtros por plataforma, un
// seguimiento tiene una URL. Compartir el formulario habría significado un
// formulario donde la mitad de los campos no aplica nunca.
//
//   [track.mi-notebook]
//   url = "https://tienda.cl/producto/notebook-x"
//   min_stock = 2
//   notify = "maxi"
//
// La dirección puede ser también una página **guardada en el disco**
// (`file:///C:/…/producto.html`). Está permitido a propósito y para una sola
// cosa: probar el seguimiento entero sin esperar a que una tienda se mueva —
// se guarda la página, se crea el seguimiento, se edita el precio en el
// archivo y la revisión siguiente tiene que notar la baja y avisarla. Solo
// `.html`/`.htm`, que es el mismo límite que pone el servidor: la dirección
// viaja hasta él y la lee su proceso, así que sin ese límite "analizar página"
// sería una forma de leer cualquier archivo de la máquina.
//
// Lo único que un seguimiento tiene y una búsqueda no es **stock mínimo**: un
// aviso cuando el contador de la tienda llega a ese número o menos. Está acá y
// no en las búsquedas porque solo tiene sentido para una página que se está
// mirando a propósito — "avísame cuando queden dos" es una frase sobre una cosa
// concreta, y una búsqueda que calzó con cuarenta productos la dispararía
// cuarenta veces.

import type { ConfigSection } from '../api/config'
import type { TomlValue } from './toml'

/** El nombre de plataforma que llevan las publicaciones de un seguimiento. */
export const TRACKED_PLATFORM = 'tracked'

export interface TrackerDraft {
  /** El nombre de la sección `[track.<name>]`. */
  name: string
  /** La página de producto a mirar. */
  url: string
  /**
   * Avisar cuando queden estas unidades o menos.
   *
   * Cadena vacía es "apagado", que es el valor por defecto: la mayoría de las
   * páginas no publica stock, y un umbral sobre un número que nunca está sería
   * un ajuste que en silencio no hace nada.
   */
  min_stock: string
  /**
   * El grupo al que pertenece, o cadena vacía si no pertenece a ninguno.
   *
   * Opcional, y un seguimiento sin grupo no es uno a medias: es su propio
   * grupo de uno. Lo que compra el nombre son las dos cosas que un seguimiento
   * solo no puede tener — una tarjeta en vez de varias en Resultados, y un
   * “top 1” que signifique algo, porque cuál es la oferta más barata solo es
   * una pregunta cuando hay más de una oferta.
   *
   * Comparte espacio de nombres con las búsquedas y los seguimientos, y tiene
   * que hacerlo: el registro del top 1 se guarda bajo ese nombre. El servidor
   * rechaza la colisión con su propio mensaje; `validateTracker` la ataja antes.
   */
  group: string
  /** Nombres de `[user.*]` a avisar. Vacío: se avisa a todos. */
  notify: string[]
  /** Si se sigue mirando. */
  enabled: boolean
  /** Claves que este formulario no maneja, conservadas al guardar. */
  extras: Record<string, TomlValue>
}

const MANAGED_KEYS = new Set(['url', 'min_stock', 'group', 'notify', 'enabled'])

/** Lo que se dice cuando la dirección no sirve. Lo usa también el formulario. */
export const URL_HINT =
  'Pega la dirección completa de la página del producto, empezando con http:// o https://, ' +
  'o el archivo guardado en tu pc (file:///C:/…/pagina.html).'

export function emptyTracker(name = ''): TrackerDraft {
  return { name, url: '', min_stock: '', group: '', notify: [], enabled: true, extras: {} }
}

function asStringList(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry))
  return [String(value)]
}

export function trackerFromSection(section: ConfigSection): TrackerDraft {
  const fields = section.fields ?? {}
  const draft = emptyTracker(section.suffix || section.name)

  draft.url = fields.url === undefined || fields.url === null ? '' : String(fields.url)
  draft.min_stock =
    typeof fields.min_stock === 'number' ? String(fields.min_stock) : ''
  draft.group = typeof fields.group === 'string' ? fields.group.trim() : ''
  draft.notify = asStringList(fields.notify)
  draft.enabled = fields.enabled !== false

  for (const [key, value] of Object.entries(fields)) {
    if (MANAGED_KEYS.has(key)) continue
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      Array.isArray(value)
    ) {
      draft.extras[key] = value as TomlValue
    }
  }
  return draft
}

export function trackerToFields(draft: TrackerDraft): Record<string, TomlValue | undefined> {
  const minimum = draft.min_stock.trim()
  return {
    ...draft.extras,
    url: draft.url.trim(),
    // `undefined` borra la clave: dejar el campo en blanco es apagar el aviso,
    // no pedir uno cuando queden cero.
    min_stock: minimum ? Number(minimum) : undefined,
    // Igual que arriba: vaciar el campo es quitar el grupo, no crear uno que se
    // llame «».
    group: draft.group.trim() || undefined,
    notify: draft.notify.length ? draft.notify : undefined,
    // Solo se escribe cuando está apagado: la clave ausente ya significa
    // encendido, igual que en una búsqueda.
    enabled: draft.enabled ? undefined : false,
  }
}

/** Las extensiones que puede tener una página guardada. */
const SAVED_SUFFIXES = ['.html', '.htm']

/**
 * La ruta de una página guardada en el disco, o `null` si no es una.
 *
 * Espejo de `local_page()` en `tracking.py`, incluido el límite a `.html`: el
 * servidor rechaza el resto con su propio mensaje, pero eso llega recién al
 * apretar el botón, y acá se puede decir antes.
 */
export function savedPagePath(value: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(value.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'file:') return null
  // Un host es la máquina de otro (`file://servidor/share`), que no es lo que
  // significa "guardada en mi pc".
  if (parsed.hostname && parsed.hostname !== 'localhost') return null
  // Decodificado: el explorador de archivos guarda con espacios, y el nombre
  // llega acá como "JUEGO%20DE%20SABANA…".
  const path = decodeURIComponent(parsed.pathname)
  const name = path.split('/').filter(Boolean).pop() ?? ''
  if (!SAVED_SUFFIXES.some((suffix) => name.toLowerCase().endsWith(suffix))) return null
  return path
}

/** El nombre del archivo de una página guardada. */
export function savedPageName(value: string): string {
  const path = savedPagePath(value)
  return path ? (path.split('/').filter(Boolean).pop() ?? '') : ''
}

/** Una URL http(s) completa, o una página guardada: lo que el monitor acepta. */
export function looksLikeUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    if (parsed.protocol === 'file:') return savedPagePath(value) !== null
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Un nombre propuesto a partir de la dirección.
 *
 * Del último tramo del camino, que en casi todas las tiendas es el slug del
 * producto. Sirve para no obligar a inventar un nombre antes de haber visto lo
 * que la página dice — y es editable, porque un slug con el sku pegado al final
 * es un nombre que nadie eligió.
 */
export function suggestName(url: string, taken: string[] = []): string {
  let base: string
  try {
    // Decodificado primero: `URL` deja el camino percent-encoded, así que una
    // "ó" llega como "%C3%B3" y el slug saldría con la codificación pegada
    // dentro ("sill-c3-b3n"). Es el caso normal en un catálogo en español, no
    // un borde raro.
    const path = decodeURIComponent(new URL(url.trim()).pathname)
    const parts = path.split('/').filter(Boolean)
    // El último tramo suele ser un id; el anterior, el slug legible.
    const slug = [...parts].reverse().find((part) => /[a-z]{3}/i.test(part)) ?? ''
    base = slug
      // Sin la extensión: en una página guardada el último tramo es el nombre
      // del archivo, y "…-textiles-zahr-html" no es un nombre que alguien haya
      // elegido.
      .replace(/\.html?$/i, '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
  } catch {
    // Una dirección que ni siquiera parsea: el nombre genérico de abajo, y el
    // formulario la va a rechazar de todas formas.
    base = ''
  }
  if (!base) base = 'seguimiento'
  if (!taken.includes(base)) return base
  for (let index = 2; index < 100; index += 1) {
    if (!taken.includes(`${base}-${index}`)) return `${base}-${index}`
  }
  return base
}

export function validateTracker(draft: TrackerDraft, existingNames: string[]): string | null {
  const name = draft.name.trim()
  if (!name) return 'Ponle un nombre al seguimiento.'
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
    return 'El nombre solo puede tener letras, números, puntos, guiones y guiones bajos.'
  }
  if (existingNames.includes(name)) {
    return `Ya existe una búsqueda o un seguimiento llamado “${name}”.`
  }
  if (!looksLikeUrl(draft.url)) {
    return URL_HINT
  }
  const minimum = draft.min_stock.trim()
  if (minimum && (!/^\d+$/.test(minimum) || Number(minimum) < 0)) {
    return 'El stock mínimo tiene que ser un número entero de 0 o más.'
  }
  const group = draft.group.trim()
  if (group && existingNames.includes(group) && group !== name) {
    return `“${group}” ya es el nombre de una búsqueda o de un seguimiento, así que un grupo no puede llamarse igual: compartirían el registro de la oferta más barata.`
  }
  if (group && group === name) {
    return 'El grupo no puede llamarse igual que el seguimiento.'
  }
  return null
}

/** Los grupos que ya existen, en orden alfabético y sin repetir. */
export function trackerGroupNames(trackers: TrackerDraft[]): string[] {
  const names = new Set<string>()
  for (const tracker of trackers) {
    const group = tracker.group.trim()
    if (group) names.add(group)
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'es'))
}

/**
 * De qué grupo es cada seguimiento, para agrupar sus publicaciones.
 *
 * Solo los que tienen grupo: quien no está en el mapa es su propio grupo de
 * uno, y decirlo con una entrada más sería obligar a distinguir “sin grupo” de
 * “grupo que se llama como él”.
 */
export function trackerGroups(trackers: TrackerDraft[]): Map<string, string> {
  const byName = new Map<string, string>()
  for (const tracker of trackers) {
    const group = tracker.group.trim()
    if (group) byName.set(tracker.name, group)
  }
  return byName
}

/** Lo que dice un seguimiento en una línea, para su tarjeta. */
export function trackerSummary(draft: TrackerDraft): string {
  const parts: string[] = []
  const saved = savedPageName(draft.url)
  if (saved) {
    // El nombre del archivo y no la ruta: la carpeta no dice nada, y el nombre
    // es lo que quien la guardó reconoce.
    parts.push(`archivo guardado · ${saved}`)
  } else {
    try {
      parts.push(new URL(draft.url).hostname.replace(/^www\./, ''))
    } catch {
      if (draft.url) parts.push(draft.url)
    }
  }
  if (draft.group.trim()) parts.push(`grupo ${draft.group.trim()}`)
  if (draft.min_stock.trim()) parts.push(`avisa con ${draft.min_stock.trim()} o menos`)
  if (draft.notify.length) parts.push(`avisa a ${draft.notify.join(', ')}`)
  return parts.join(' · ')
}

/** Los campos que devuelve “analizar página”, en el orden en que se muestran. */
export interface AnalyzedField {
  field: string
  value: string
  source: string
}

export interface Analysis {
  url: string
  ok: boolean
  reason: string
  fields: AnalyzedField[]
  usable: boolean
  price_value: number | null
  strategies: string[]
  /**
   * Si lo que se ve salió del navegador que el monitor abre cuando la petición
   * simple no alcanza (una página armada con JavaScript, una tienda que rechaza
   * lo que no es un navegador). Opcionales: una imagen del monitor anterior a
   * esto no los manda, y ausente se lee como "no".
   */
  rendered?: boolean
  /** Si se llegó a intentar con el navegador, aunque no haya servido. */
  browser_tried?: boolean
}

/** Cómo se llama en pantalla cada cosa que el extractor busca. */
export const FIELD_LABELS: Record<string, string> = {
  title: 'Título',
  price: 'Precio',
  image: 'Imagen',
  stock: 'Stock',
  availability: 'Disponibilidad',
  description: 'Descripción',
}

/**
 * Cómo se llama en pantalla cada estrategia, y qué tan en serio tomarla.
 *
 * La diferencia importa y es la razón de que exista el botón de reintentar: un
 * título publicado como JSON-LD es la tienda diciéndolo, y uno sacado del `<h1>`
 * es una adivinanza que suele acertar. Quien está por crear un seguimiento
 * merece saber cuál de los dos está mirando.
 */
export const SOURCE_LABELS: Record<string, { label: string; trust: 'alta' | 'media' | 'baja' }> = {
  'json-ld': { label: 'JSON-LD', trust: 'alta' },
  microdata: { label: 'Microdatos', trust: 'alta' },
  opengraph: { label: 'OpenGraph', trust: 'media' },
  'next-data': { label: 'Datos de la página', trust: 'media' },
  heurística: { label: 'Heurística', trust: 'baja' },
  ia: { label: 'IA', trust: 'baja' },
}

/** Las estrategias que produjeron los campos marcados como incorrectos. */
export function sourcesOf(fields: AnalyzedField[], wrong: string[]): string[] {
  const sources = new Set<string>()
  for (const row of fields) {
    if (wrong.includes(row.field) && row.source) sources.add(row.source)
  }
  return [...sources]
}

/** Un análisis como el borrador que se va a guardar. */
export function trackerFromAnalysis(
  analysis: Analysis,
  taken: string[] = [],
): TrackerDraft {
  return {
    ...emptyTracker(suggestName(analysis.url, taken)),
    url: analysis.url,
  }
}
