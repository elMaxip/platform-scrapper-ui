// What each marketplace is asked, and nothing else.
//
// A search is one product; the platforms look for it differently. Facebook
// anchors results to a city and a radius and filters by category, delivery and
// listing date; Mercado Libre searches a whole country and thinks in shipping.
// Even the price is a platform question, because Facebook takes it as a search
// filter and Mercado Libre bakes it into the URL in that site's currency.
//
// So everything a single platform understands lives in that platform's own
// section of the item — `[item.<name>.<marketplace>]` — and nothing here is
// repeated at the item level. What every platform shares (the product, the
// notifications) is in `searchConfig.ts`, and when to search is in
// `schedule.ts`.
//
// Every value mirrors the backend: `FacebookMarketItemCommonConfig` and the
// enums in facebook.py, `MercadoLibreItemCommonConfig` with its CONDITION_IDS,
// SHIPPING_ORIGINS and SEARCH_HOSTS in mercadolibre.py.

import { validatePatterns as validatePricePatterns } from './pricePatterns'
import { CONVERTIBLE_CURRENCIES } from './currencies'
import type { Choice, CityRow } from './searchConfig'
import type { TomlValue } from './toml'

/** The implementations the backend ships. */
export type PlatformKind = 'facebook' | 'mercadolibre' | 'lider' | 'sodimac'

export interface MarketplaceInfo {
  /** The `[marketplace.<name>]` section name. */
  name: string
  kind: PlatformKind
}

/** `Condition` in facebook.py. Sent to Facebook as `itemCondition`. */
export const FB_CONDITIONS: Choice[] = [
  { value: 'new', label: 'Nuevo' },
  { value: 'used_like_new', label: 'Usado - Como nuevo' },
  { value: 'used_good', label: 'Usado - Buen estado' },
  { value: 'used_fair', label: 'Usado - Aceptable' },
]

/** `DateListed`, in days. `daysSinceListed` in the search URL. */
export const DATE_LISTED: Choice[] = [
  { value: '0', label: 'Cualquier fecha' },
  { value: '1', label: 'Últimas 24 horas' },
  { value: '7', label: 'Última semana' },
  { value: '30', label: 'Último mes' },
]

/** `DeliveryMethod`. */
export const DELIVERY_METHODS: Choice[] = [
  { value: 'all', label: 'Cualquiera' },
  { value: 'local_pick_up', label: 'Retiro en persona' },
  { value: 'shipping', label: 'Envío' },
]

/** `Availability`. */
export const AVAILABILITY: Choice[] = [
  { value: 'all', label: 'Todas' },
  { value: 'in', label: 'Disponibles' },
  { value: 'out', label: 'Vendidas' },
]

/** `Category`. */
export const CATEGORIES: Choice[] = [
  { value: '', label: 'Todas las categorías' },
  { value: 'vehicles', label: 'Vehículos' },
  { value: 'propertyrentals', label: 'Arriendos' },
  { value: 'apparel', label: 'Ropa' },
  { value: 'electronics', label: 'Electrónica' },
  { value: 'entertainment', label: 'Entretenimiento' },
  { value: 'family', label: 'Familia' },
  { value: 'freestuff', label: 'Gratis' },
  { value: 'free', label: 'Gratis (alias)' },
  { value: 'garden', label: 'Jardín' },
  { value: 'hobbies', label: 'Pasatiempos' },
  { value: 'homegoods', label: 'Artículos para el hogar' },
  { value: 'homeimprovement', label: 'Mejoras del hogar' },
  { value: 'homesales', label: 'Venta de propiedades' },
  { value: 'musicalinstruments', label: 'Instrumentos musicales' },
  { value: 'officesupplies', label: 'Artículos de oficina' },
  { value: 'petsupplies', label: 'Mascotas' },
  { value: 'sportinggoods', label: 'Deportes' },
  { value: 'tickets', label: 'Entradas' },
  { value: 'toys', label: 'Juguetes' },
  { value: 'videogames', label: 'Videojuegos' },
]

/** `SortBy`. `suggested` is Facebook's default and sends no parameter. */
export const SORT_BY: Choice[] = [
  { value: '', label: 'Sugerido (por defecto)' },
  { value: 'new', label: 'Más recientes' },
  { value: 'price_ascend', label: 'Precio: menor a mayor' },
  { value: 'price_descend', label: 'Precio: mayor a menor' },
  { value: 'distance_ascend', label: 'Distancia: más cerca' },
]

// Regions used to be shipped inside the package (a dozen `[region.*]` blocks in
// `ai_marketplace_monitor/config.toml`) and listed here so the picker could name
// them. Both are gone. A built-in region is only useful to somebody living in a
// country whoever wrote it thought of — there was never a Chilean one — and
// meanwhile every one of them filled the picker for every user. Regions are now
// only what the user saves for themselves; see `lib/regions.ts`.

export const ML_CONDITIONS: Choice[] = [
  { value: 'new', label: 'Nuevo' },
  { value: 'used', label: 'Usado' },
  { value: 'refurbished', label: 'Reacondicionado' },
  { value: 'open_box', label: 'Caja abierta' },
]

export const ML_SHIPPING_ORIGINS: Choice[] = [
  { value: '', label: 'Cualquiera' },
  { value: 'local', label: 'Local' },
  { value: 'international', label: 'Internacional' },
]

/** `SEARCH_HOSTS` in mercadolibre.py: the sites whose pages it can read. */
export const ML_SITES: Choice[] = [
  { value: 'MLC', label: 'MLC — Chile' },
  { value: 'MLA', label: 'MLA — Argentina' },
  { value: 'MLM', label: 'MLM — México' },
  { value: 'MLU', label: 'MLU — Uruguay' },
  { value: 'MCO', label: 'MCO — Colombia' },
  { value: 'MPE', label: 'MPE — Perú' },
  { value: 'MLB', label: 'MLB — Brasil' },
]

/**
 * The editable state of one `[item.<name>.<marketplace>]` section.
 *
 * One shape for every platform, with the fields each one uses declared in
 * `PLATFORM_SPECS` below: adding a marketplace is a new entry there plus its
 * fieldset in the form, not a new draft type threaded through the app.
 */
export interface PlatformDraft {
  /** Whether the search runs on this platform at all. */
  enabled: boolean
  /** Tiendas: páginas de resultados a recorrer por frase. */
  max_pages_retail: string
  /** Tiendas: saltar lo que la tienda no puede vender ahora mismo. */
  in_stock_only: boolean
  min_price: string
  max_price: string
  /**
   * What you hope to pay on this platform.
   *
   * Not a search filter — nothing is ever sent to the marketplace with it. It
   * is the number the results screen measures the best price found against, and
   * it belongs to the platform rather than to the search because the same
   * product is worth a different price on Facebook and on Mercado Libre.
   */
  target_price: string
  /**
   * Precios que no son precios: 999999, 123456, 0, "gratis".
   *
   * Va por plataforma porque el ruido lo es: el relleno favorito en Facebook es
   * una fila de nueves tecleada para pasar un campo obligatorio, y en Mercado
   * Libre el 1 que significa "escríbeme". Se aplica antes que el mínimo, el
   * máximo y el objetivo — un precio basura no es una publicación barata ni una
   * cara, es una publicación cuyo precio no se sabe. Sintaxis en
   * `lib/pricePatterns.ts`, que refleja `price_patterns.py`.
   */
  excluded_price_patterns: string[]
  /**
   * Listas de patrones guardadas que esta plataforma usa, por nombre.
   *
   * Una referencia, no una copia — igual que `search_region`. El monitor las
   * resuelve a los patrones reales antes de buscar (`expand_price_patterns`),
   * así que abajo no cambia nada: el filtro sigue leyendo una sola lista plana.
   * Ver `lib/pricePatternSets.ts`.
   */
  excluded_price_pattern_sets: string[]
  /** Facebook: the cities to search, as parallel config arrays. */
  cities: CityRow[]
  search_region: string[]
  seller_locations: string[]
  /** The platform's own vocabulary — Facebook's and Mercado Libre's differ. */
  condition: string[]
  /** 1 or 2 values: the first search, then every search after it. */
  date_listed: string[]
  delivery_method: string[]
  availability: string[]
  category: string
  sort_by: string
  /** Mercado Libre: which country's site to search. */
  site: string
  /**
   * Facebook: the interface language its pages are served in, for this search.
   *
   * Not a preference. The scraper finds the seller, the condition and the sold
   * badge by their labels, and a label it cannot match parses into a listing
   * with those fields empty — a search that runs perfectly and returns nothing
   * useful. Empty means the monitor's own default (`es_LA`).
   */
  language: string
  /** Tri-state: unset, "true" or "false". */
  free_shipping: string
  shipping_origin: string
  max_pages: string
  /** Keys this form does not manage, carried through untouched on save. */
  extras: Record<string, TomlValue>
}

/** What one platform is: its name, and which questions it answers. */
export interface PlatformSpec {
  /** The platform's full name, for headings and rows. */
  label: string
  /** Compact name, for badges on a listing. */
  chip: string
  /** Shortest form, for a tight chip. */
  short: string
  /** What it searches, in a few words — shown under its row. */
  scope: string
  /** Config keys this platform understands, beyond `enabled`. */
  keys: string[]
  /** Whether it takes a location (city, radius, region, seller location). */
  hasLocation: boolean
  /**
   * Si hay que pedirla explícitamente para que una búsqueda corra ahí.
   *
   * Las tiendas sí. No es una preferencia estética: quien vigila una PS5 usada
   * en Facebook no quiere una página de cajas nuevas a precio de lista, y
   * encender dos plataformas nuevas en todas las búsquedas existentes al
   * actualizar es un cambio que nadie pidió — y que llega en forma de
   * notificaciones. Espeja `Marketplace.opt_in` del backend, donde una búsqueda
   * corre en una tienda solo si tiene su sección `[item.<x>.<tienda>]`.
   */
  optIn?: boolean
  /**
   * Si vale la pena avisar cuando no hay sesión guardada para esta plataforma.
   *
   * Los marketplaces sí: Facebook le esconde partes de una publicación a quien
   * no conoce y Mercado Libre empieza a pedir cuenta después de unas páginas, y
   * nada de eso se nota en los resultados — la búsqueda corre, encuentra poco y
   * se ve bien. Las tiendas no: publican su catálogo entero a cualquiera, y
   * empujar a alguien a iniciar sesión donde no hace falta es ruido que además
   * enseña a ignorar el aviso cuando sí importa.
   */
  needsSession?: boolean
  /**
   * Qué es el número de stock que publica esta tienda, en pocas palabras.
   *
   * No son lo mismo y la diferencia importa: Sodimac publica cuántas unidades
   * deja poner en el carro, y Lider publica cuántas deja pedir de una vez —
   * doce para una consola tenga la bodega doce o mil doscientas. Vacío cuando
   * la plataforma no publica ninguno.
   */
  stock?: string
}

const COMMON_KEYS = [
  'min_price',
  'max_price',
  'target_price',
  'excluded_price_patterns',
  'excluded_price_pattern_sets',
]

export const PLATFORM_SPECS: Record<PlatformKind, PlatformSpec> = {
  facebook: {
    label: 'Facebook Marketplace',
    chip: 'Facebook',
    short: 'FB',
    scope: 'Busca alrededor de una ciudad, dentro de un radio.',
    keys: [
      ...COMMON_KEYS,
      'search_city',
      'city_name',
      'radius',
      'currency',
      'search_region',
      'seller_locations',
      'condition',
      'date_listed',
      'delivery_method',
      'availability',
      'category',
      'sort_by',
      // The language the pages of *this* search are read in. It used to be one
      // setting for the platform, which made it impossible to watch Chile in
      // Spanish and the United States in English from the same monitor.
      'language',
    ],
    hasLocation: true,
    needsSession: true,
  },
  mercadolibre: {
    label: 'Mercado Libre',
    chip: 'Mercado Libre',
    short: 'ML',
    scope: 'Busca en todo un país: no tiene filtro de ubicación.',
    keys: [...COMMON_KEYS, 'condition', 'free_shipping', 'shipping_origin', 'max_pages', 'site'],
    hasLocation: false,
    needsSession: true,
  },
  // Las dos tiendas. Son una clase distinta de resultado, no más de lo mismo:
  // una publicación de tienda existe compre alguien o no, tiene stock, no tiene
  // ubicación y siempre es nueva. Por eso vienen apagadas — ver `optIn`.
  lider: {
    label: 'Lider',
    chip: 'Lider',
    short: 'LD',
    scope: 'Tienda: busca en todo el catálogo, productos nuevos.',
    keys: [...COMMON_KEYS, 'max_pages_retail', 'in_stock_only'],
    hasLocation: false,
    optIn: true,
    stock: 'límite por pedido',
  },
  sodimac: {
    label: 'Sodimac',
    chip: 'Sodimac',
    short: 'SD',
    scope: 'Tienda: busca en todo el catálogo, productos nuevos.',
    keys: [...COMMON_KEYS, 'in_stock_only'],
    hasLocation: false,
    optIn: true,
    stock: 'unidades disponibles',
  },
}

/** Every key any platform owns — what must never stay at the item level. */
export const PLATFORM_KEYS: string[] = [
  'enabled',
  ...new Set(Object.values(PLATFORM_SPECS).flatMap((spec) => spec.keys)),
]

/**
 * The interface language assumed for Facebook when the config names none.
 *
 * Facebook serves Marketplace in whatever language the account is set to, and
 * every label the scraper looks for -- the sold badge, the seller row, the
 * condition -- is in that language. An unset field used to mean English, which
 * on a Spanish account fails quietly: the page parses into a listing with no
 * seller and no condition. Mirrors `FacebookMarketplaceConfig.DEFAULT_LANGUAGE`
 * in facebook.py, which applies the same fallback on the scraper's side.
 */
export const DEFAULT_FACEBOOK_LANGUAGE = 'es_LA'

/**
 * Every platform the monitor can search. Not a setting.
 *
 * A platform is a capability of the program, so there is nothing to add and
 * nothing to remove: a new search offers all of them and picks which ones it
 * runs on. This used to be read out of the `[marketplace.*]` sections, which
 * meant the platform had to be "added" in Ajustes before any search could use
 * it — a step whose only possible outcome, if forgotten, was a search that
 * looked complete and ran nowhere.
 *
 * The order is the order they are offered in.
 */
export const BUILTIN_MARKETPLACES: MarketplaceInfo[] = (
  Object.keys(PLATFORM_SPECS) as PlatformKind[]
).map((kind) => ({ name: kind, kind }))

export function specOf(kind: PlatformKind): PlatformSpec {
  return PLATFORM_SPECS[kind] ?? PLATFORM_SPECS.facebook
}

export function emptyPlatformDraft(enabled = true): PlatformDraft {
  return {
    enabled,
    min_price: '',
    max_price: '',
    target_price: '',
    excluded_price_patterns: [],
    excluded_price_pattern_sets: [],
    cities: [],
    search_region: [],
    seller_locations: [],
    condition: [],
    date_listed: [],
    delivery_method: [],
    availability: [],
    category: '',
    sort_by: '',
    site: '',
    max_pages_retail: '',
    in_stock_only: false,
    language: '',
    free_shipping: '',
    shipping_origin: '',
    max_pages: '',
    extras: {},
  }
}

function asStringList(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry))
  return [String(value)]
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value)
}

/**
 * Read one platform's options.
 *
 * `fields` is the platform's section merged over whatever it inherits (the
 * marketplace defaults and, in a config written before this split, the item's
 * own copy of the same keys) — the merge is done by the caller, because only it
 * knows the precedence the monitor applies.
 */
export function platformDraftFromFields(
  fields: Record<string, unknown>,
  kind: PlatformKind,
): PlatformDraft {
  const spec = specOf(kind)
  const owns = new Set(spec.keys)
  const draft = emptyPlatformDraft(fields.enabled !== false)

  if (owns.has('min_price')) draft.min_price = asText(fields.min_price)
  if (owns.has('max_price')) draft.max_price = asText(fields.max_price)
  if (owns.has('target_price')) draft.target_price = asText(fields.target_price)
  if (owns.has('excluded_price_patterns')) {
    draft.excluded_price_patterns = asStringList(fields.excluded_price_patterns)
  }
  if (owns.has('excluded_price_pattern_sets')) {
    draft.excluded_price_pattern_sets = asStringList(fields.excluded_price_pattern_sets)
  }
  if (owns.has('condition')) draft.condition = asStringList(fields.condition)
  if (owns.has('search_region')) draft.search_region = asStringList(fields.search_region)
  if (owns.has('seller_locations')) draft.seller_locations = asStringList(fields.seller_locations)
  if (owns.has('date_listed')) draft.date_listed = asStringList(fields.date_listed)
  if (owns.has('delivery_method')) draft.delivery_method = asStringList(fields.delivery_method)
  if (owns.has('availability')) draft.availability = asStringList(fields.availability)
  if (owns.has('category')) draft.category = asText(fields.category)
  if (owns.has('sort_by')) draft.sort_by = asText(fields.sort_by)
  if (owns.has('site')) draft.site = asText(fields.site)
  if (owns.has('language')) draft.language = asText(fields.language)
  if (owns.has('free_shipping')) {
    draft.free_shipping =
      typeof fields.free_shipping === 'boolean' ? String(fields.free_shipping) : ''
  }
  if (owns.has('shipping_origin')) draft.shipping_origin = asText(fields.shipping_origin)
  if (owns.has('max_pages')) draft.max_pages = asText(fields.max_pages)
  if (owns.has('max_pages_retail')) draft.max_pages_retail = asText(fields.max_pages)
  if (owns.has('in_stock_only')) draft.in_stock_only = fields.in_stock_only === true

  if (spec.hasLocation) {
    // search_city / city_name / radius / currency are parallel arrays in the
    // config and the loader insists they line up, so the form edits them as
    // rows and splits them back into columns on save.
    const cities = asStringList(fields.search_city)
    const names = asStringList(fields.city_name)
    const radii = asStringList(fields.radius)
    const currencies = asStringList(fields.currency)
    draft.cities = cities.map((city, index) => ({
      search_city: city,
      city_name: names[index] ?? '',
      radius: radii[index] ?? '',
      currency: currencies[index] ?? '',
    }))
  }

  const managed = new Set([...spec.keys, 'enabled'])
  for (const [key, value] of Object.entries(fields)) {
    if (managed.has(key)) continue
    // A key another platform owns is not this one's business: the monitor
    // ignores it here, and carrying it over would write it back.
    if (PLATFORM_KEYS.includes(key)) continue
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

const NUMERIC = /^\d+$/
/** A locale as the monitor writes them: `es`, `es_LA`, `en_US`. */
const LOCALE = /^[a-z]{2}(_[A-Za-z]{2,4})?$/

function textOrUndefined(raw: string): string | undefined {
  const text = raw.trim()
  return text ? text : undefined
}

function listOrUndefined(values: string[]): string[] | undefined {
  const cleaned = values.map((entry) => entry.trim()).filter(Boolean)
  return cleaned.length ? cleaned : undefined
}

function numberListOrUndefined(values: string[]): number[] | undefined {
  const cleaned = values.map((entry) => entry.trim()).filter(Boolean).map(Number)
  return cleaned.length && cleaned.every(Number.isFinite) ? cleaned : undefined
}

/** The section's key/value pairs — only the ones this platform understands. */
export function platformToFields(
  draft: PlatformDraft,
  kind: PlatformKind,
): Record<string, TomlValue | undefined> {
  const spec = specOf(kind)
  const owns = new Set(spec.keys)
  const fields: Record<string, TomlValue | undefined> = { ...draft.extras }

  // Para las plataformas de siempre solo se escribe cuando está apagada: una
  // clave `enabled` ausente ya significa "encendida".
  //
  // Para una tienda es al revés, y es la diferencia que hace que el interruptor
  // funcione. El monitor corre una búsqueda en una tienda **solo si existe la
  // sección** `[item.<x>.<tienda>]` (ver `Marketplace.opt_in`), así que una
  // tienda encendida sin ninguna opción propia escribiría una sección vacía,
  // que se descarta al guardar — y quedaría un interruptor encendido en la
  // pantalla con un monitor que no busca ahí. `enabled = true` explícito le da
  // a la sección algo que decir.
  fields.enabled = draft.enabled ? (spec.optIn ? true : undefined) : false

  if (owns.has('min_price')) fields.min_price = textOrUndefined(draft.min_price)
  if (owns.has('max_price')) fields.max_price = textOrUndefined(draft.max_price)
  if (owns.has('target_price')) fields.target_price = textOrUndefined(draft.target_price)
  if (owns.has('excluded_price_patterns')) {
    fields.excluded_price_patterns = listOrUndefined(draft.excluded_price_patterns)
  }
  if (owns.has('excluded_price_pattern_sets')) {
    fields.excluded_price_pattern_sets = listOrUndefined(draft.excluded_price_pattern_sets)
  }
  if (owns.has('condition')) fields.condition = listOrUndefined(draft.condition)
  if (owns.has('search_region')) fields.search_region = listOrUndefined(draft.search_region)
  if (owns.has('seller_locations')) {
    fields.seller_locations = listOrUndefined(draft.seller_locations)
  }
  if (owns.has('date_listed')) fields.date_listed = numberListOrUndefined(draft.date_listed)
  if (owns.has('delivery_method')) fields.delivery_method = listOrUndefined(draft.delivery_method)
  if (owns.has('availability')) fields.availability = listOrUndefined(draft.availability)
  if (owns.has('category')) fields.category = textOrUndefined(draft.category)
  if (owns.has('sort_by')) fields.sort_by = textOrUndefined(draft.sort_by)
  if (owns.has('site')) fields.site = textOrUndefined(draft.site)
  // Always written when the platform has one, default included: an unset
  // language used to mean English, and a search reading a Spanish page with an
  // English vocabulary fails silently rather than loudly.
  if (owns.has('language')) {
    fields.language = draft.language.trim() || DEFAULT_FACEBOOK_LANGUAGE
  }
  if (owns.has('free_shipping')) {
    fields.free_shipping = draft.free_shipping === '' ? undefined : draft.free_shipping === 'true'
  }
  if (owns.has('shipping_origin')) fields.shipping_origin = textOrUndefined(draft.shipping_origin)
  if (owns.has('max_pages')) {
    const pages = draft.max_pages.trim()
    fields.max_pages = pages ? Number(pages) : undefined
  }
  if (owns.has('max_pages_retail')) {
    // La misma clave TOML que Mercado Libre (`max_pages`); el nombre del campo
    // en el draft es distinto solo para que las dos formas no se pisen cuando
    // una búsqueda corre en ambos tipos de plataforma a la vez.
    const pages = draft.max_pages_retail.trim()
    fields.max_pages = pages ? Number(pages) : undefined
  }
  if (owns.has('in_stock_only')) {
    // Solo se escribe cuando está encendido: la clave ausente ya significa
    // apagado, y es el valor por defecto del monitor.
    fields.in_stock_only = draft.in_stock_only ? true : undefined
  }

  if (spec.hasLocation) {
    const cities = draft.cities.filter((row) => row.search_city.trim())
    const names = cities.map((row) => row.city_name.trim())
    const radii = cities.map((row) => row.radius.trim())
    const currencies = cities.map((row) => row.currency.trim())
    fields.search_city = cities.length ? cities.map((row) => row.search_city.trim()) : undefined
    // These three must either be absent or match search_city one for one, so a
    // partially filled column is dropped rather than sent half-length.
    fields.city_name = names.length && names.every(Boolean) ? names : undefined
    fields.radius = radii.length && radii.every(Boolean) ? radii.map(Number) : undefined
    fields.currency = currencies.length && currencies.every(Boolean) ? currencies : undefined
  }

  return fields
}

/** Whether a platform section has anything worth writing. */
export function platformIsEmpty(fields: Record<string, TomlValue | undefined>): boolean {
  return Object.values(fields).every(
    (value) => value === undefined || (Array.isArray(value) && value.length === 0),
  )
}

/** Client-side checks, so the obvious mistakes never reach the server. */
export function validatePlatformDraft(
  draft: PlatformDraft,
  kind: PlatformKind,
  currencies: string[],
): string | null {
  const spec = specOf(kind)
  if (!draft.enabled) return null

  // Las monedas que las ciudades de esta plataforma declaran. Solo importan
  // para el mínimo y el máximo: son los únicos que el monitor convierte.
  const cityCurrencies = new Set(
    draft.cities.map((row) => row.currency.trim().toUpperCase()).filter(Boolean),
  )

  // `target_price` va en la lista para que se valide su forma y **no** su
  // conversión: nunca se envía a ningún marketplace ni se convierte a nada —
  // es el número contra el que la pantalla de resultados mide la publicación
  // más barata. Rechazar un “350000 CLP” ahí sería rechazar exactamente lo que
  // un usuario chileno tiene que escribir.
  const bounds: [string, boolean][] = [
    [draft.min_price, true],
    [draft.max_price, true],
    [draft.target_price, false],
  ]

  for (const [price, converted] of bounds) {
    const text = price.trim()
    if (!text) continue
    if (text.includes(' ')) {
      const [amount, currency] = text.split(' ')
      if (!NUMERIC.test(amount)) {
        return `${spec.label}: el precio debe ser un número, opcionalmente seguido de la moneda ("100 USD").`
      }
      const code = currency.toUpperCase()
      if (!currencies.includes(code)) {
        return `${spec.label}: el monitor no conoce la moneda "${currency}".`
      }
      // Se avisa solo cuando la conversión **va a pasar de verdad**: hay una
      // ciudad que precia en otra moneda y no hay tipo de cambio entre las dos.
      // Un monto en la misma moneda que la ciudad no se convierte —así que un
      // “500000 CLP” sobre una ciudad chilena es correcto y no se toca— y una
      // ciudad sin moneda declarada tampoco convierte nada.
      const needsRate = [...cityCurrencies].filter((city) => city !== code)
      if (
        converted &&
        needsRate.length > 0 &&
        (!CONVERTIBLE_CURRENCIES.has(code) ||
          needsRate.some((city) => !CONVERTIBLE_CURRENCIES.has(city)))
      ) {
        // Guardar no falla: el monitor manda el número tal cual y deja un aviso
        // en el log. Pero un filtro que dice "500 USD" y busca 500 pesos es
        // peor que uno que se rechaza acá, donde todavía se puede corregir.
        return `${spec.label}: no hay tipo de cambio entre ${code} y ${needsRate.join(', ')}, así que “${text}” se enviaría como el número ${amount} a secas. Escribe el monto en la moneda de la ciudad.`
      }
    } else if (!NUMERIC.test(text)) {
      return `${spec.label}: el precio debe ser un número entero, sin puntos ni símbolos.`
    }
  }

  if (spec.hasLocation) {
    const cities = draft.cities.filter((row) => row.search_city.trim())
    if (!cities.length && !draft.search_region.length) {
      return `${spec.label} busca desde una ciudad: agrega una ciudad o elige una región.`
    }
    for (const row of cities) {
      if (!/^[a-z0-9_-]+$/.test(row.search_city.trim())) {
        return `${spec.label}: la ciudad "${row.search_city}" no tiene el formato correcto: solo minúsculas, números, guiones y guiones bajos (por ejemplo "sanfrancisco" o el id numérico que aparece en la URL de Marketplace).`
      }
      if (row.radius.trim() && !NUMERIC.test(row.radius.trim())) {
        return `${spec.label}: el radio debe ser un número entero.`
      }
    }
    const radii = cities.map((row) => row.radius.trim())
    if (radii.some(Boolean) && !radii.every(Boolean)) {
      return `${spec.label}: si defines un radio, tiene que estar en todas las ciudades: el monitor exige una lista del mismo largo.`
    }
    const moneys = cities.map((row) => row.currency.trim())
    if (moneys.some(Boolean) && !moneys.every(Boolean)) {
      return `${spec.label}: si defines una moneda, tiene que estar en todas las ciudades.`
    }
  }

  if (spec.keys.includes('excluded_price_patterns')) {
    // El primero y no todos: el campo ya marca cada línea mala mientras se
    // escribe, y esto es el último portón antes de guardar.
    const [problem] = validatePricePatterns(draft.excluded_price_patterns)
    if (problem) return `${spec.label}: ${problem}`
  }

  const pages = draft.max_pages.trim()
  if (spec.keys.includes('max_pages') && pages && (!NUMERIC.test(pages) || Number(pages) < 1)) {
    return `${spec.label}: las páginas de resultados deben ser un número entero de 1 o más.`
  }

  const language = draft.language.trim()
  if (spec.keys.includes('language') && language && !LOCALE.test(language)) {
    return `${spec.label}: el idioma se escribe como “es_LA”, “es” o “en_US”. Déjalo en blanco para usar ${DEFAULT_FACEBOOK_LANGUAGE}.`
  }

  return null
}

/** What a platform was told, in a few words, for the search card. */
export function platformSummary(draft: PlatformDraft, kind: PlatformKind): string {
  const spec = specOf(kind)
  const parts: string[] = []

  if (draft.min_price && draft.max_price) parts.push(`${draft.min_price}–${draft.max_price}`)
  else if (draft.min_price) parts.push(`desde ${draft.min_price}`)
  else if (draft.max_price) parts.push(`hasta ${draft.max_price}`)
  if (draft.target_price) parts.push(`objetivo ${draft.target_price}`)
  if (draft.excluded_price_patterns.length) {
    const count = draft.excluded_price_patterns.length
    parts.push(`${count} ${count === 1 ? 'precio excluido' : 'precios excluidos'}`)
  }
  if (draft.excluded_price_pattern_sets.length) {
    // Por nombre y no sumados al número de arriba: cuántos patrones aporta una
    // lista es una propiedad de la lista, no de esta búsqueda, y un total que
    // cambia solo porque alguien editó “basura” en Ajustes sería un resumen
    // imposible de leer. El nombre además es lo accionable — dice dónde ir.
    parts.push(draft.excluded_price_pattern_sets.join(' + '))
  }

  if (spec.hasLocation) {
    if (draft.search_region.length) parts.push(draft.search_region.join(', '))
    else if (draft.cities.length) {
      parts.push(draft.cities.map((row) => row.city_name || row.search_city).join(' · '))
    }
  }
  if (kind === 'mercadolibre') {
    if (draft.site) parts.push(draft.site)
    if (draft.free_shipping === 'true') parts.push('envío gratis')
  }
  if (draft.condition.length) {
    const choices = kind === 'mercadolibre' ? ML_CONDITIONS : FB_CONDITIONS
    parts.push(
      draft.condition
        .map((value) => choices.find((choice) => choice.value === value)?.label ?? value)
        .join(', '),
    )
  }
  return parts.join(' · ')
}
