// What a search is: one product, and what to do when it shows up.
//
// A search has exactly two global parts — the product itself and the
// notifications/AI that judge what was found — and then one block per platform
// it runs on (`platforms.ts`). Nothing is asked twice: a filter only one
// marketplace understands is not here, and when the scraper runs is not here
// either (that is the system's schedule, `schedule.ts`).
//
// Every option maps to the monitor's own config schema — `ItemConfig` and
// `MarketItemCommonConfig` in marketplace.py — and an option this file does not
// know about is still preserved on save (`extras`), it just has no control.

import type { ConfigSection } from '../api/config'
import type { PlatformDraft } from './platforms'
import { PLATFORM_KEYS } from './platforms'
import { SCHEDULE_KEYS } from './schedule'
import type { TomlValue } from './toml'

export interface Choice {
  value: string
  label: string
}

/** One city to search: the three arrays the config keeps in parallel. */
export interface CityRow {
  /** Facebook city id or slug, e.g. `106647439372422` or `sanfrancisco`. */
  search_city: string
  /** Label for logs only. */
  city_name: string
  /** Search radius. Facebook reads it in km or miles by account country. */
  radius: string
  currency: string
}

/**
 * `Currency` in utils.py, in full.
 *
 * CLP is **not** in that enum, so a Chilean search must leave the currency
 * empty; it is only used to convert a price written as "100 USD" into the
 * marketplace's own currency.
 */
export const CURRENCIES: string[] = [
  'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'HKD', 'IDR',
  'ILS', 'INR', 'KRW', 'MXN', 'MYR', 'NZD', 'PHP', 'SGD', 'THB', 'ZAR', 'ARS',
  'BGN', 'CYP', 'CZK', 'DKK', 'EEK', 'HRK', 'HUF', 'ISK', 'LTL', 'LVL', 'MTL',
  'NOK', 'PLN', 'ROL', 'RON', 'RUB', 'SEK', 'SIT', 'SKK', 'TRL', 'TRY',
]

/** The minimum AI score that still gets notified. */
export const RATINGS: Choice[] = [1, 2, 3, 4, 5].map((score) => ({
  value: String(score),
  label: `${score} o más`,
}))

/** The editable state of one search (an `[item.*]` section). */
export interface SearchDraft {
  name: string
  search_phrases: string[]
  keywords: string[]
  antikeywords: string[]
  description: string
  /**
   * Sellers whose listings are dropped. A filter on the results, applied by
   * every platform after the search — not an AI setting.
   */
  exclude_sellers: string[]
  notify: string[]
  ai: string[]
  rating: string[]
  prompt: string
  extra_prompt: string
  rating_prompt: string
  /**
   * One entry per configured marketplace, keyed by its section name — what
   * ends up in `[item.<name>.<marketplace>]`, including whether the search
   * runs there at all.
   */
  platforms: Record<string, PlatformDraft>
  /** Keys this form does not manage, carried through untouched on save. */
  extras: Record<string, TomlValue>
}

/** Keys the search owns at its own level. */
export const GLOBAL_KEYS = [
  'search_phrases',
  'keywords',
  'antikeywords',
  'description',
  'exclude_sellers',
  'notify',
  'ai',
  'rating',
  'prompt',
  'extra_prompt',
  'rating_prompt',
]

/**
 * Keys that used to be written on the item and now belong somewhere else.
 *
 * They are read (so an existing search keeps its settings and shows them where
 * they now live) and never written back at this level: the platform ones move
 * into each platform's section — `language` among them, since a search's
 * Facebook language is per platform now — the schedule ones into `[monitor]`,
 * and `marketplace` is replaced by the per-platform switch.
 */
export const MOVED_KEYS = [...PLATFORM_KEYS, ...SCHEDULE_KEYS, 'marketplace']

export function emptyDraft(name = ''): SearchDraft {
  return {
    name,
    search_phrases: [],
    keywords: [],
    antikeywords: [],
    description: '',
    exclude_sellers: [],
    notify: [],
    ai: [],
    rating: [],
    prompt: '',
    extra_prompt: '',
    rating_prompt: '',
    platforms: {},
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

/** Read the global half of one config section into the form's state. */
export function draftFromSection(section: ConfigSection): SearchDraft {
  const fields = section.fields ?? {}
  const draft = emptyDraft(section.suffix || section.name)

  draft.search_phrases = asStringList(fields.search_phrases)
  draft.keywords = asStringList(fields.keywords)
  draft.antikeywords = asStringList(fields.antikeywords)
  draft.description = asText(fields.description)
  draft.exclude_sellers = asStringList(fields.exclude_sellers)
  draft.notify = asStringList(fields.notify)
  draft.ai = asStringList(fields.ai)
  draft.rating = asStringList(fields.rating)
  draft.prompt = asText(fields.prompt)
  draft.extra_prompt = asText(fields.extra_prompt)
  draft.rating_prompt = asText(fields.rating_prompt)

  // `enabled` is the exception among the moved keys: on an item it disables
  // the whole search, which this form has no control for, so it stays an extra
  // and is written back untouched rather than being pushed into a platform.
  const known = new Set([...GLOBAL_KEYS, ...MOVED_KEYS, 'name'])
  known.delete('enabled')
  for (const [key, value] of Object.entries(fields)) {
    if (known.has(key)) continue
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

/**
 * The keys of a section that belong to a platform rather than to the section
 * itself — what has to be pushed down into each platform's own block.
 *
 * Used for two sources of the same problem: an item written before the split
 * (its filters sat next to the product) and a `[marketplace.*]` section used as
 * a bag of defaults for every search.
 */
export function platformOwnedFields(
  fields: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const owned: Record<string, unknown> = {}
  for (const key of PLATFORM_KEYS) {
    // `enabled` on a marketplace section means the platform is off, not that a
    // search is: it must not be inherited by anything.
    if (key === 'enabled') continue
    if (fields && fields[key] !== undefined) owned[key] = fields[key]
  }
  return owned
}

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

/** Turn the global half of the form back into the item's key/value pairs. */
export function toSectionFields(draft: SearchDraft): Record<string, TomlValue | undefined> {
  const fields: Record<string, TomlValue | undefined> = {
    // Unknown keys first so a managed key always wins if both exist.
    ...draft.extras,
  }

  fields.search_phrases = listOrUndefined(draft.search_phrases)
  fields.keywords = listOrUndefined(draft.keywords)
  fields.antikeywords = listOrUndefined(draft.antikeywords)
  fields.description = textOrUndefined(draft.description)
  fields.exclude_sellers = listOrUndefined(draft.exclude_sellers)
  fields.notify = listOrUndefined(draft.notify)
  fields.ai = listOrUndefined(draft.ai)
  fields.rating = numberListOrUndefined(draft.rating)
  fields.prompt = textOrUndefined(draft.prompt)
  fields.extra_prompt = textOrUndefined(draft.extra_prompt)
  fields.rating_prompt = textOrUndefined(draft.rating_prompt)

  return fields
}

/** Client-side checks, so the obvious mistakes never reach the server. */
export function validateDraft(draft: SearchDraft): string | null {
  if (!draft.name.trim()) return 'Ponle un nombre a la búsqueda.'
  if (draft.name.includes('[') || draft.name.includes(']')) {
    return 'El nombre no puede contener corchetes.'
  }
  if (listOrUndefined(draft.search_phrases) === undefined) {
    return 'Agrega al menos una frase de búsqueda.'
  }
  if (!Object.values(draft.platforms).some((platform) => platform.enabled)) {
    return 'Elige al menos una plataforma donde buscar.'
  }
  return null
}
