// The demo's starting point: a config file and the corpus a monitor would have
// built from it over a few weeks.
//
// Generated rather than stored, and relative to *now*, so the demo never ages:
// a fixture captured once would show "visto hace 4 meses" on every listing a
// year from now. The seed is fixed, so it is the same market on every visit.

import type { ListingRecord, PricePoint, Rating } from '../api/types'
import type { Product } from './catalog'
import { CATALOG, TRACKED_PAGES, clp, placeholderImage, searchUrl } from './catalog'
import type { Random } from './random'
import { hashText, seeded } from './random'

export const DEMO_USER = 'demo'
export const DEMO_AI = 'claude'

export const SEED_CONFIG = `# AI Marketplace Monitor — configuración de la demo
#
# Este archivo vive en la memoria del navegador. Lo que guardes desde la
# interfaz se escribe acá, pasa por la misma validación de referencias que
# haría el monitor real y se pierde al recargar la página.

[monitor]
search_interval = "30m"
max_search_interval = "1h"
notify_new = true
notify_price_drop = true
notify_top_listing = true
max_description_words = 25
listing_review_batch = 10

[region.vina]
full_name = "Gran Valparaíso"
search_city = ["106647439372422"]
city_name = ["Viña del Mar"]
radius = [40]
currency = ["CLP"]

[region.santiago]
full_name = "Santiago"
search_city = ["santiago"]
city_name = ["Santiago"]
radius = [30]
currency = ["CLP"]

[price_patterns.relleno]
description = "Números que nadie escribió como precio"
patterns = ["9*", "1>", "0"]

[ai.claude]
provider = "anthropic"
model = "claude-haiku-5-5"
api_key = "<REDACTED>"

[user.demo]
telegram_token = "<REDACTED>"
telegram_chat_id = "100200300"

[item.ps5]
search_phrases = ["ps5", "playstation 5"]
antikeywords = ["caja", "control", "busco"]
ai = ["claude"]
notify = ["demo"]

[item.ps5.facebook]
search_region = ["vina"]
max_price = 600000
target_price = 380000
excluded_price_pattern_sets = ["relleno"]
language = "es_LA"

[item.ps5.mercadolibre]
max_price = 750000

[item."nintendo switch"]
search_phrases = ["nintendo switch", "switch oled"]
antikeywords = ["funda", "joy-con"]
search_interval = "10m"
max_search_interval = "15m"
notify = ["demo"]

[item."nintendo switch".facebook]
search_region = ["vina"]
target_price = 200000
language = "es_LA"

[item."iphone 13"]
search_phrases = ["iphone 13"]
antikeywords = ["carcasa", "repuesto"]
ai = ["claude"]
notify = ["demo"]

[item."iphone 13".facebook]
search_region = ["vina"]
excluded_price_pattern_sets = ["relleno"]
language = "es_LA"

[item."bicicleta de ruta"]
search_phrases = ["bicicleta de ruta", "bicicleta ruta"]
antikeywords = ["ruedas"]

[item."bicicleta de ruta".facebook]
search_region = ["santiago"]
min_price = 150000
language = "es_LA"

[item."bicicleta de ruta".mercadolibre]
enabled = false

[item."smart tv 55"]
search_phrases = ["smart tv 55"]
antikeywords = ["soporte"]

[item."smart tv 55".facebook]
enabled = false

[item."smart tv 55".mercadolibre]
enabled = false

[item."smart tv 55".lider]
enabled = true

[item."smart tv 55".sodimac]
enabled = true

[track.taladro-bosch-gsb-13]
url = "https://www.sodimac.cl/sodimac-cl/search?Ntt=taladro+bosch+gsb+13"
group = "Herramientas"
min_stock = 3
notify = ["demo"]

[track.atornillador-makita-df333]
url = "https://www.sodimac.cl/sodimac-cl/search?Ntt=makita+df333"
group = "Herramientas"
notify = ["demo"]

[track.freidora-oster-4l]
url = "https://www.lider.cl/search?q=freidora+oster+4+litros"
notify = ["demo"]
`

/** Items that carry an AI verdict in the seed: the ones with `ai = [...]`. */
const AI_ITEMS = new Set(['ps5', 'iphone 13'])

/** A product the catalog does not know: a search a visitor just created. */
export function productFor(item: string): Product {
  const known = CATALOG.find((product) => product.item === item)
  if (known) return known
  const random = seeded(Number.parseInt(hashText(item), 16))
  const base = random.int(3, 40) * 10000
  const name = item.charAt(0).toUpperCase() + item.slice(1)
  const titles = ['', ' usado', ' en buen estado', ' poco uso', ' con caja', ' + accesorios', ' impecable'].map(
    (suffix) => name + suffix,
  )
  const market = (sellers: string[], conditions: string[], spread: number) => ({
    count: 0,
    min: Math.round(base * (1 - spread)),
    max: Math.round(base * (1 + spread)),
    titles,
    conditions,
    sellers,
    locations: [''],
  })
  return {
    item,
    glyph: '📦',
    hue: random.int(0, 359),
    markets: {
      facebook: { ...market(['Camila R.', 'Tomás V.', 'Diego L.'], ['Usado - Buen estado'], 0.4), locations: ['Viña del Mar, VS', 'Valparaíso, VS'] },
      mercadolibre: market(['MegaStore Chile', 'Importadora Andes'], ['Nuevo'], 0.25),
      lider: market(['Lider'], ['Nuevo'], 0.2),
      sodimac: market(['Sodimac'], ['Nuevo'], 0.2),
    },
    rejected: [],
    details: ['Publicación de ejemplo generada por la demo.', 'Se puede coordinar entrega.'],
  }
}

function listingId(marketplace: string, random: Random): string {
  const digits = (length: number) => Array.from({ length }, () => random.int(0, 9)).join('')
  switch (marketplace) {
    case 'facebook':
      return random.int(1, 9) + digits(15)
    case 'mercadolibre':
      return 'MLC' + random.int(1, 9) + digits(9)
    case 'lider':
      return '000' + digits(10)
    default:
      return random.int(1, 9) + digits(6)
  }
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

const CONCLUSIONS = ['', 'No match', 'Poor match', 'Potential match', 'Good match', 'Great deal']

/** What the AI says about a price, relative to where the market sits. */
function verdict(random: Random, price: number, low: number, high: number, at: number): Rating {
  const position = (price - low) / Math.max(1, high - low)
  const score = position < 0.25 ? 5 : position < 0.5 ? 4 : position < 0.8 ? 3 : 2
  const below = Math.round((1 - price / ((low + high) / 2)) * 100)
  const comment =
    below > 0
      ? `Precio ${below}% bajo el centro del rango observado. ${random.pick([
          'Coincide con lo buscado y la descripción no muestra señales de problemas.',
          'Vale la pena preguntar por boleta o garantía.',
          'Buena oportunidad si el estado es el que se describe.',
        ])}`
      : `Precio ${-below}% sobre el centro del rango. ${random.pick([
          'Coincide con lo buscado, pero hay publicaciones similares más baratas.',
          'El precio no se justifica con lo que incluye.',
        ])}`
  return { score, comment, conclusion: CONCLUSIONS[score], name: DEMO_AI, ts: iso(at) }
}

export interface NewListing {
  item: string
  marketplace: string
  /** When the search first saw it, epoch ms. */
  at: number
  /** Up to this moment its price may have moved; the seed fills in a past. */
  now: number
  matched?: boolean
  withHistory?: boolean
  ai?: boolean
}

/** One listing as `serialize_record` would send it, `rev` left at 0. */
export function makeListing(random: Random, options: NewListing): ListingRecord {
  const { item, marketplace, at, now } = options
  const product = productFor(item)
  const market = product.markets[marketplace] ?? Object.values(product.markets)[0]
  const matched = options.matched ?? true
  const junk = matched ? null : random.pick(product.rejected.length ? product.rejected : [{ title: item, price: 999999 }])
  const title = junk ? junk.title : random.pick(market.titles)
  let price = junk ? junk.price : Math.round(random.int(market.min, market.max) / 1000) * 1000 - (marketplace === 'facebook' ? 0 : 10)

  const points: PricePoint[] = [{ ts: iso(at), price: clp(price) }]
  const history: ListingRecord['history'] = []
  if (options.withHistory && matched) {
    const roll = random.next()
    const moves = roll < 0.5 ? 0 : roll < 0.78 ? 1 : roll < 0.93 ? 2 : 3
    let when = at
    for (let move = 0; move < moves; move += 1) {
      when += random.next() * ((now - when) / (moves - move + 0.5))
      if (when >= now) break
      const factor = random.chance(0.82) ? 1 - random.int(4, 13) / 100 : 1 + random.int(3, 8) / 100
      // Never below most of the market's floor: a seller who keeps cutting
      // stops somewhere, and a corpus full of 40%-off listings reads as fake.
      const next = Math.max(
        Math.round((market.min * 0.85) / 1000) * 1000,
        Math.round((price * factor) / 1000) * 1000,
      ) - (marketplace === 'facebook' ? 0 : 10)
      if (next === price) break
      history.push({ ts: iso(when), changes: { price: { from: clp(price), to: clp(next) } } })
      points.push({ ts: iso(when), price: clp(next) })
      price = next
    }
  }

  const id = listingId(marketplace, random)
  const lastSeen = Math.max(at, now - random.next() * 6 * 3600_000)
  const description = [...new Set([random.pick(product.details), random.pick(product.details)])].join(' ')
  return {
    key: `${marketplace}:${id}`,
    marketplace,
    id,
    rev: 0,
    first_seen: iso(at),
    last_seen: iso(lastSeen),
    seen_count: random.int(1, 18),
    matched,
    items: [item],
    history,
    price_points: points,
    rating: options.ai && matched ? verdict(random, price, market.min, market.max, at) : null,
    notified: matched && random.chance(0.45) ? { [DEMO_USER]: iso(at + 60_000) } : {},
    title,
    price: clp(price),
    description,
    location: random.pick(market.locations),
    seller: random.pick(market.sellers),
    condition: random.pick(market.conditions),
    image: placeholderImage(product.glyph, product.hue, random),
    post_url: searchUrl(marketplace, title),
    name: item,
  }
}

/** A page followed by address, as the monitor stores it after its one read. */
export function makeTracked(random: Random, name: string, url: string, at: number, now: number): ListingRecord {
  const page = TRACKED_PAGES[name] ?? {
    title: name.replace(/[-_]+/g, ' ').replace(/^./, (char) => char.toUpperCase()),
    price: random.int(2, 30) * 5000 - 10,
    glyph: '🏷️',
    hue: random.int(0, 359),
  }
  let price = page.price
  const points: PricePoint[] = [{ ts: iso(at), price: clp(price) }]
  const history: ListingRecord['history'] = []
  for (let when = at + 4 * 86400_000; when < now; when += random.int(3, 9) * 86400_000) {
    if (!random.chance(0.6)) continue
    const next = Math.round((price * (random.chance(0.7) ? 0.92 : 1.06)) / 10) * 10
    history.push({ ts: iso(when), changes: { price: { from: clp(price), to: clp(next) } } })
    points.push({ ts: iso(when), price: clp(next) })
    price = next
  }
  const id = hashText(url)
  return {
    key: `tracked:${id}`,
    marketplace: 'tracked',
    id,
    rev: 0,
    first_seen: iso(at),
    last_seen: iso(now - random.int(5, 90) * 60_000),
    seen_count: history.length + random.int(2, 9),
    matched: true,
    items: [name],
    history,
    price_points: points,
    rating: null,
    notified: history.length ? { [DEMO_USER]: points[points.length - 1].ts } : {},
    title: page.title,
    price: clp(price),
    description: 'Ficha de producto seguida por dirección.',
    location: '',
    seller: url.includes('lider') ? 'Lider' : url.includes('sodimac') ? 'Sodimac' : '',
    condition: 'Nuevo',
    image: placeholderImage(page.glyph, page.hue, random),
    post_url: url,
    name,
  }
}

const TRACKER_URLS: Record<string, string> = {
  'taladro-bosch-gsb-13': 'https://www.sodimac.cl/sodimac-cl/search?Ntt=taladro+bosch+gsb+13',
  'atornillador-makita-df333': 'https://www.sodimac.cl/sodimac-cl/search?Ntt=makita+df333',
  'freidora-oster-4l': 'https://www.lider.cl/search?q=freidora+oster+4+litros',
}

/** The corpus at `now`, revisions assigned in the order things were seen. */
export function seedListings(now: number): ListingRecord[] {
  const random = seeded(20261130)
  const day = 86400_000
  const records: ListingRecord[] = []
  for (const product of CATALOG) {
    for (const [marketplace, market] of Object.entries(product.markets)) {
      for (let index = 0; index < market.count; index += 1) {
        const at = now - (0.1 + random.next() ** 1.4 * 40) * day
        records.push(
          makeListing(random, {
            item: product.item,
            marketplace,
            at,
            now,
            withHistory: true,
            ai: AI_ITEMS.has(product.item),
          }),
        )
      }
      // The ones the filters turned away still belong to the group, as the
      // half that `matched` splits off.
      const rejected = marketplace === 'facebook' || marketplace === 'lider' ? product.rejected.length : 0
      for (let index = 0; index < rejected; index += 1) {
        records.push(
          makeListing(random, {
            item: product.item,
            marketplace,
            at: now - random.next() * 30 * day,
            now,
            matched: false,
          }),
        )
      }
    }
  }
  for (const [name, url] of Object.entries(TRACKER_URLS)) {
    records.push(makeTracked(random, name, url, now - random.int(20, 45) * day, now))
  }
  records.sort((a, b) => a.first_seen.localeCompare(b.first_seen))
  records.forEach((record, index) => {
    record.rev = index + 1
  })
  return records
}

export { iso }
