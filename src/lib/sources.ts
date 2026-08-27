// Where a listing came from.
//
// The scraper stamps every listing with the marketplace that produced it, and
// one search now runs on several of them, so the origin has to be visible in
// the UI rather than implied. The names are the ones the platform registry
// already carries (`platforms.ts`), so a marketplace is named once.

import { PLATFORM_SPECS } from './platforms'
import type { PlatformKind } from './platforms'
import { TRACKED_PLATFORM } from './trackers'

export interface Source {
  id: string
  label: string
  /** Short form, for places where the full name does not fit. */
  short: string
}

/** The source of a listing, named. An unknown marketplace keeps its own id. */
export function sourceOf(marketplace: string): Source {
  const id = (marketplace || '').toLowerCase()
  // Un seguimiento no es una plataforma incorporada y no debe serlo (no se
  // busca en él), pero sí es de donde viene la publicación, y decir «Tracked»
  // en una interfaz en español era el único lugar donde asomaba el nombre
  // interno.
  if (id === TRACKED_PLATFORM) return { id, label: 'Seguimiento', short: 'SG' }
  const spec = PLATFORM_SPECS[id as PlatformKind]
  if (spec) return { id, label: spec.chip, short: spec.short }
  const label = marketplace ? marketplace[0].toUpperCase() + marketplace.slice(1) : 'Desconocido'
  return { id: id || 'unknown', label, short: label.slice(0, 2).toUpperCase() }
}
