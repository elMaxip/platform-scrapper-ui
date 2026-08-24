// El precio objetivo: lo que esperas pagar, frente a lo mejor que hay hoy.
//
// The target is a *platform* setting (`target_price` inside
// `[item.<name>.<marketplace>]`), not a property of the search, because the same
// product is worth a different price on each one — Facebook is second-hand from
// a neighbour, Mercado Libre often a shop with a warranty. So a group can carry
// one reading per platform, and each is measured against that platform's own
// cheapest offer rather than against the group minimum.
//
// Only *valid* listings count: a listing the monitor's own filters rejected
// must not be what a "$30.000 below target" claim rests on. That is now true by
// construction — `group.listings` holds only what passed — and the check below
// stays as a guard, because this claim is the one it would be worst to get
// wrong.

import type { ConfigModel } from './configModel'
import { draftFor } from './configModel'
import type { Group } from './groups'
import type { Listing } from './normalize'
import { foldText, parsePrice } from './normalize'
import { specOf } from './platforms'

/** Targets by folded search name (a group's id), then by marketplace name. */
export type TargetMap = Record<string, Record<string, number>>

/**
 * Every target configured in the file, as the monitor would resolve it.
 *
 * Read through `draftFor` rather than off the raw sections so a value that a
 * search still inherits from somewhere else is seen here too — the same view
 * the search editor shows.
 */
export function readTargets(model: ConfigModel): TargetMap {
  const targets: TargetMap = {}
  for (const group of model.items) {
    const draft = draftFor(model, group.name)
    const byPlatform: Record<string, number> = {}
    for (const [marketplace, platform] of Object.entries(draft.platforms)) {
      if (!platform.enabled) continue
      const { value } = parsePrice(platform.target_price)
      if (value !== null && value > 0) byPlatform[marketplace] = value
    }
    if (Object.keys(byPlatform).length) targets[foldText(group.name)] = byPlatform
  }
  return targets
}

/** One platform's target, and how the market compares to it. */
export interface TargetReading {
  /** The `[marketplace.*]` section name. */
  marketplace: string
  /** The platform's full name, for the row. */
  label: string
  /** Feeds the source chip class, so the colour matches the rest of the UI. */
  sourceId: string
  target: number
  /** Cheapest valid listing on that platform, or null when there is none. */
  best: number | null
  /**
   * `best - target`. Negative is good: that much *below* the target. Null when
   * nothing valid has been found there yet.
   */
  difference: number | null
}

/** Whether a listing may back a claim about the market. */
function counts(listing: Listing, marketplace: string): boolean {
  return (
    listing.matched &&
    listing.priceValue !== null &&
    listing.marketplace.toLowerCase() === marketplace.toLowerCase()
  )
}

/** The readings for one group, in the order the platforms are configured. */
export function readingsFor(group: Group, targets: TargetMap): TargetReading[] {
  const byPlatform = targets[group.id]
  if (!byPlatform) return []

  return Object.entries(byPlatform).map(([marketplace, target]) => {
    const prices = group.listings
      .filter((listing) => counts(listing, marketplace))
      .map((listing) => listing.priceValue as number)
    const best = prices.length ? Math.min(...prices) : null
    return {
      marketplace,
      label: specOf(marketplace === 'mercadolibre' ? 'mercadolibre' : 'facebook').label,
      sourceId: marketplace.toLowerCase(),
      target,
      best,
      difference: best === null ? null : best - target,
    }
  })
}

/**
 * The single reading worth putting on a group card.
 *
 * The best deal relative to its own target — the one the user would want to
 * know about first — and never a platform where nothing has been found.
 */
export function headlineReading(readings: TargetReading[]): TargetReading | null {
  const usable = readings.filter((reading) => reading.difference !== null)
  if (!usable.length) return null
  return usable.reduce((best, reading) =>
    (reading.difference as number) < (best.difference as number) ? reading : best,
  )
}
