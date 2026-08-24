// Where a listing came from.
//
// The scraper stamps every listing with the marketplace that produced it, and
// one search now runs on several of them, so the origin has to be visible in
// the UI rather than implied. The names are the ones the platform registry
// already carries (`platforms.ts`), so a marketplace is named once.

import { PLATFORM_SPECS } from './platforms'
import type { PlatformKind } from './platforms'

export interface Source {
  id: string
  label: string
  /** Short form, for places where the full name does not fit. */
  short: string
}

/** The source of a listing, named. An unknown marketplace keeps its own id. */
export function sourceOf(marketplace: string): Source {
  const id = (marketplace || '').toLowerCase()
  const spec = PLATFORM_SPECS[id as PlatformKind]
  if (spec) return { id, label: spec.chip, short: spec.short }
  const label = marketplace ? marketplace[0].toUpperCase() + marketplace.slice(1) : 'Desconocido'
  return { id: id || 'unknown', label, short: label.slice(0, 2).toUpperCase() }
}
