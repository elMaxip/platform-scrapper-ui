// Turn the flat listing feed into the product groups the main view shows.
//
// The scraper records no relation between listings other than the search item
// they turned up under (`items[]` on the observation, `name` on the snapshot),
// so that item *is* the group: one card per item configured in config.toml,
// holding every listing that search found.
//
// The monitor stores the whole market, hits and misses alike: a listing its own
// filters threw out (`matched === false` — an excluded keyword, a banned
// seller, the wrong location) is recorded exactly like one that passed, because
// the monitor's own analytics dashboard reports on the market rather than on the
// results. This app is the other thing: it is read by the person who wrote those
// filters, and "excluir: juego, mando" means don't show me those.
//
// So a group is split. `listings` are the ones that passed, and every number a
// group reports — cheapest, average, how many — is computed over those alone.
// `rejected` are the ones the filters removed: kept, counted separately, and
// shown only when asked for. Nothing is hidden without saying so, and no
// statistic is quietly averaging in listings the user already said no to.

import type { Listing } from './normalize'
import { foldText } from './normalize'
import type { Source } from './sources'
import { TRACKED_PLATFORM } from './trackers'

/** Bucket for listings whose record carries no search item at all. */
export const UNGROUPED_ID = '__sin-item__'
const UNGROUPED_NAME = 'Sin ítem de búsqueda'

/**
 * Qué representa una tarjeta, que es lo que decide qué pasa al abrirla.
 *
 * - `search`: las publicaciones que encontró una búsqueda. Abrirla muestra el
 *   grupo, que es de lo que trata: son muchas y compiten entre ellas.
 * - `trackerGroup`: varios seguimientos que el usuario juntó bajo un nombre.
 *   También es un grupo, y por el mismo motivo.
 * - `tracker`: un seguimiento solo. **No es un grupo de uno**: es una
 *   publicación concreta que alguien decidió mirar, y abrirla tiene que llevar
 *   a esa publicación. Tratarla como grupo obligaba a un click de más para
 *   llegar a la única cosa que había dentro.
 */
export type GroupKind = 'search' | 'trackerGroup' | 'tracker'

export interface Group {
  /** Stable id used in the URL. */
  id: string
  /** The search item as configured, shown as the product name. */
  name: string
  /** Qué representa la tarjeta. Ver `GroupKind`. */
  kind: GroupKind
  /** Listings that passed the search's own filters. Every number below is these. */
  listings: Listing[]
  /**
   * Listings the search's filters threw out.
   *
   * Kept rather than dropped: the monitor recorded them, deleting them is the
   * user's call, and a filter that turns out to be too broad is much easier to
   * see when its casualties are one click away.
   */
  rejected: Listing[]
  /** Listings that passed, priced or not. */
  count: number
  /** How many the filters removed. */
  rejectedCount: number
  /** How many of them carry a usable price (the basis of min/avg). */
  pricedCount: number
  minPrice: number | null
  avgPrice: number | null
  maxPrice: number | null
  /** Currency shared by the group's prices, empty when none was printed. */
  currency: string
  /** Cheapest listing that has an image — the card's cover. */
  cover: Listing | null
  /** How many listings each marketplace contributed, biggest first. */
  sources: { source: Source; count: number }[]
  /** Listings that are cheaper now than the last time they were seen. */
  dropCount: number
  /** Listings that are more expensive now than the last time they were seen. */
  riseCount: number
  /** Most recent sighting anywhere in the group. */
  lastSeenMs: number
}

/** Who contributed what, so a group can show it came from both platforms. */
function sourceBreakdown(listings: Listing[]): { source: Source; count: number }[] {
  const tally = new Map<string, { source: Source; count: number }>()
  for (const listing of listings) {
    const entry = tally.get(listing.source.id)
    if (entry) entry.count += 1
    else tally.set(listing.source.id, { source: listing.source, count: 1 })
  }
  return [...tally.values()].sort((a, b) => b.count - a.count)
}

/** The currency printed most often in the group; ties go to the first seen. */
function dominantCurrency(listings: Listing[]): string {
  const tally = new Map<string, number>()
  for (const listing of listings) {
    if (!listing.priceCurrency) continue
    tally.set(listing.priceCurrency, (tally.get(listing.priceCurrency) ?? 0) + 1)
  }
  let best = ''
  let bestCount = 0
  for (const [currency, count] of tally) {
    if (count > bestCount) {
      best = currency
      bestCount = count
    }
  }
  return best
}

/** Cheapest first, then most recently seen — the order both views use. */
export function byPriceThenRecency(a: Listing, b: Listing): number {
  const left = a.priceValue
  const right = b.priceValue
  // Unpriced listings sink to the bottom rather than sorting as zero.
  if (left === null && right === null) return b.lastSeenMs - a.lastSeenMs
  if (left === null) return 1
  if (right === null) return -1
  if (left !== right) return left - right
  return b.lastSeenMs - a.lastSeenMs
}

function summarize(id: string, name: string, kind: GroupKind, everything: Listing[]): Group {
  const ordered = [...everything].sort(byPriceThenRecency)
  // The split that the rest of this function depends on: a rejected listing
  // contributes to no total, no average and no minimum.
  const kept = ordered.filter((listing) => listing.matched)
  const rejected = ordered.filter((listing) => !listing.matched)
  const priced = kept.filter((listing) => listing.priceValue !== null)
  const values = priced.map((listing) => listing.priceValue as number)

  const total = values.reduce((sum, value) => sum + value, 0)
  // An average over whole-unit prices is shown as a whole unit: the marketplace
  // prints CLP without decimals, so "436.086,52" would suggest a precision the
  // listings never had. Currencies that do carry cents keep them.
  const average = values.length ? total / values.length : null
  const wholeUnits = values.every((value) => Number.isInteger(value))

  return {
    id,
    name,
    kind,
    listings: kept,
    rejected,
    count: kept.length,
    rejectedCount: rejected.length,
    pricedCount: priced.length,
    minPrice: values.length ? Math.min(...values) : null,
    maxPrice: values.length ? Math.max(...values) : null,
    avgPrice: average !== null && wholeUnits ? Math.round(average) : average,
    currency: dominantCurrency(ordered),
    // The cover is the cheapest listing that actually has an image; a listing
    // whose image the scraper never captured would otherwise leave the card
    // blank while a usable photo sits one row below. A group whose listings the
    // filters all rejected falls back to one of those, so the card still shows
    // the product rather than an empty frame -- the chip next to it says how
    // many were rejected.
    cover:
      kept.find((listing) => listing.image) ??
      kept[0] ??
      rejected.find((listing) => listing.image) ??
      rejected[0] ??
      null,
    sources: sourceBreakdown(kept),
    dropCount: kept.filter((listing) => listing.priceDropValue !== null).length,
    riseCount: kept.filter((listing) => listing.priceRiseValue !== null).length,
    lastSeenMs: kept.reduce((latest, listing) => Math.max(latest, listing.lastSeenMs), 0),
  }
}

/** Everything in a group, filters or no filters -- for deleting and for routing. */
export function allListings(group: Group): Listing[] {
  return [...group.listings, ...group.rejected]
}

/**
 * Group the feed by search item, biggest group first.
 *
 * `trackerGroups` says which group each tracker was put in, and is the only
 * thing here that the listings themselves cannot answer: the scraper stamps a
 * tracked listing with the tracker's own name, because as far as it is
 * concerned that *is* the search behind it. The grouping is a decision the user
 * made in the config, so it arrives from the config.
 *
 * A tracker that is in no group keeps its own name as the bucket, exactly as
 * before — what changes is the `kind`, and so what opening the card does.
 */
export function buildGroups(
  listings: Listing[],
  trackerGroups: Map<string, string> = new Map(),
): Group[] {
  const buckets = new Map<string, { name: string; kind: GroupKind; listings: Listing[] }>()

  for (const listing of listings) {
    const tracked = listing.source.id === TRACKED_PLATFORM
    const group = tracked ? trackerGroups.get(listing.item) : undefined
    const name = group || listing.item
    const kind: GroupKind = !tracked ? 'search' : group ? 'trackerGroup' : 'tracker'
    const id = foldText(name) || UNGROUPED_ID
    const bucket = buckets.get(id)
    if (bucket) {
      bucket.listings.push(listing)
      // Dos cosas distintas bajo un mismo nombre no deberían existir — el
      // backend lo rechaza al guardar — pero si un archivo viejo las tiene, la
      // tarjeta se comporta como grupo: es lo único que puede mostrar las dos.
      if (bucket.kind !== kind) bucket.kind = tracked ? 'trackerGroup' : 'search'
    } else {
      buckets.set(id, { name: name || UNGROUPED_NAME, kind, listings: [listing] })
    }
  }

  return [...buckets]
    .map(([id, bucket]) => summarize(id, bucket.name, bucket.kind, bucket.listings))
    // A group whose listings were all rejected still exists and still shows: a
    // filter written too broadly must be visible, not silently empty the screen.
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.rejectedCount - a.rejectedCount ||
        a.name.localeCompare(b.name, 'es'),
    )
}
