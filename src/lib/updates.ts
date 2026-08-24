// Cómo se revisan las publicaciones ya guardadas — para todo el sistema.
//
// The scraper does two kinds of work with the browser: looking for new listings
// and re-reading the ones already stored (which is how a price change, a sold
// item or a dead link is ever noticed). This module is the second one's
// settings, and like the schedule they live in `[monitor]`, because they are a
// property of the program rather than of a product or a platform.
//
// Two keys:
//
//   parallel_listing_updates   whether re-checking gets a browser tab of its
//                              own instead of taking turns on the search's tab
//   listing_recheck_interval   how stale a listing has to be before it is
//                              worth opening its page again

import type { TomlValue } from './toml'
import { intervalProblem, intervalText, intervalValue } from './schedule'

/** The keys this module owns inside `[monitor]`. */
export const UPDATE_KEYS = ['parallel_listing_updates', 'listing_recheck_interval'] as const

/** Whether the platforms search at the same time instead of one after another. */
export const PARALLEL_MARKETPLACES_KEY = 'parallel_marketplaces'

/** What the monitor does when `[monitor]` says nothing (see `refresh.py`). */
export const DEFAULT_RECHECK_INTERVAL = '6h'

export interface UpdatesDraft {
  /**
   * Whether reviewing gets a browser and a thread of its own, so it happens at
   * the same time as searching rather than in the gaps between searches.
   *
   * Off by default, and deliberately so: it is a second Chromium (a profile is
   * held exclusively by one process, so it cannot be a second tab of the first
   * one), which is twice the memory and more traffic from one account than a
   * marketplace expects. The switch exists so the behaviour can be turned on
   * once and watched.
   */
  parallel: boolean
  /** How old a listing's last check has to be. Seconds, or "6h". */
  recheckInterval: string
}

export function defaultUpdates(): UpdatesDraft {
  return { parallel: true, recheckInterval: DEFAULT_RECHECK_INTERVAL }
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return ''
  return String(value)
}

/** Read the settings out of `[monitor]`, falling back to the monitor's own. */
export function updatesFromFields(fields: Record<string, unknown>): UpdatesDraft {
  return {
    // Only an explicit `false` turns it off, which is what the monitor's own
    // loader does with it: a key the file does not mention is the default, and
    // the default is now on.
    parallel: fields.parallel_listing_updates !== false,
    recheckInterval: asText(fields.listing_recheck_interval) || DEFAULT_RECHECK_INTERVAL,
  }
}

/**
 * The `[monitor]` key/value pairs for these settings.
 *
 * `false` is written out rather than left absent: absent already means false,
 * but a switch the user deliberately turned off should be visible in the file
 * they can read.
 */
export function updatesToFields(draft: UpdatesDraft): Record<string, TomlValue | undefined> {
  return {
    parallel_listing_updates: draft.parallel,
    listing_recheck_interval: intervalValue(draft.recheckInterval),
  }
}

export function validateUpdates(draft: UpdatesDraft): string | null {
  return intervalProblem(draft.recheckInterval, 'el tiempo entre revisiones')
}

/** The settings in one line, for the summary row. */
export function updatesSummary(draft: UpdatesDraft): string {
  return (
    `no repite una publicación antes de ${intervalText(draft.recheckInterval)} · ` +
    (draft.parallel ? 'en paralelo con la búsqueda' : 'por turnos con la búsqueda')
  )
}
