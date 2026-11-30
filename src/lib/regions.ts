// Regiones guardadas: un conjunto de ciudades con nombre, reutilizable.
//
// A Facebook search is anchored to a city, and a city on Facebook is an opaque
// id out of the Marketplace URL — `106647439372422`, not "Viña del Mar". Typing
// that id into every new search is the kind of thing nobody gets right twice,
// and getting it wrong produces a search that runs perfectly and finds nothing
// in the wrong place.
//
// So a region is that list of cities, saved once under a name the user chooses,
// and picked by name afterwards. It is exactly the `[region.*]` section the
// monitor already understood — `expand_regions` in config.py replaces a
// search's `search_region` with the region's cities before the search runs —
// so nothing new had to be taught to the scraper.
//
// The package used to ship a dozen of these (usa, can, aus, …) and the picker
// listed all of them. They are gone: a built-in region is only useful to
// somebody living in a country whoever wrote it happened to think of — there
// was never a Chilean one — and having both mechanisms meant the picker was
// mostly full of places the user would never search.
//
// The four arrays are parallel and the monitor's loader insists they line up
// (`RegionConfig.handle_radius`, `handle_city_name`, `handle_currency`), which
// is why they are edited as rows here and split back into columns on save.

import type { ConfigSection } from '../api/config'
import type { CityRow } from './searchConfig'
import type { TomlValue } from './toml'

export interface RegionDraft {
  /** The `[region.<name>]` key. What the search refers to it by. */
  name: string
  /** A longer label, for the user's own benefit. Optional. */
  full_name: string
  cities: CityRow[]
}

export function emptyRegion(): RegionDraft {
  return { name: '', full_name: '', cities: [] }
}

function asStringList(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry))
  return [String(value)]
}

/** Read one `[region.*]` section into the shape the form edits. */
export function regionFromSection(section: ConfigSection): RegionDraft {
  const fields = section.fields ?? {}
  const cities = asStringList(fields.search_city)
  const names = asStringList(fields.city_name)
  // The monitor accepts a single radius or currency standing for every city;
  // spread it here so the rows show what is actually in force rather than one
  // filled row and the rest blank.
  const radii = asStringList(fields.radius)
  const currencies = asStringList(fields.currency)
  const spread = (values: string[], index: number): string =>
    values.length === 1 ? values[0] : (values[index] ?? '')

  return {
    name: section.suffix,
    full_name: String(fields.full_name ?? ''),
    cities: cities.map((city, index) => ({
      search_city: city,
      city_name: names.length === 1 && cities.length > 1 ? '' : (names[index] ?? ''),
      radius: spread(radii, index),
      currency: spread(currencies, index),
    })),
  }
}

/**
 * The section's key/value pairs.
 *
 * `city_name`, `radius` and `currency` are either absent or exactly as long as
 * `search_city` — the loader rejects anything in between — so a half-filled
 * column is dropped rather than written short.
 */
export function regionToFields(draft: RegionDraft): Record<string, TomlValue | undefined> {
  const cities = draft.cities.filter((row) => row.search_city.trim())
  const names = cities.map((row) => row.city_name.trim())
  const radii = cities.map((row) => row.radius.trim())
  const currencies = cities.map((row) => row.currency.trim())

  return {
    full_name: draft.full_name.trim() || undefined,
    search_city: cities.length ? cities.map((row) => row.search_city.trim()) : undefined,
    city_name: names.length && names.every(Boolean) ? names : undefined,
    radius: radii.length && radii.every(Boolean) ? radii.map(Number) : undefined,
    currency: currencies.length && currencies.every(Boolean) ? currencies : undefined,
  }
}

const NAME = /^[A-Za-z0-9 _-]+$/
const CITY = /^[a-z0-9_-]+$/
const NUMERIC = /^\d+$/

export function validateRegion(draft: RegionDraft): string | null {
  const name = draft.name.trim()
  if (!name) return 'Ponle un nombre a la región.'
  if (!NAME.test(name)) {
    return 'El nombre solo puede tener letras sin acento, números, espacios, guiones y guiones bajos.'
  }

  const cities = draft.cities.filter((row) => row.search_city.trim())
  if (!cities.length) return 'Agrega al menos una ciudad.'

  for (const row of cities) {
    if (!CITY.test(row.search_city.trim())) {
      return `La ciudad “${row.search_city}” no tiene el formato correcto: solo minúsculas, números, guiones y guiones bajos (por ejemplo “sanfrancisco”, o el id numérico que aparece en la URL de Marketplace).`
    }
    if (row.radius.trim() && !NUMERIC.test(row.radius.trim())) {
      return 'El radio debe ser un número entero.'
    }
  }

  const radii = cities.map((row) => row.radius.trim())
  if (radii.some(Boolean) && !radii.every(Boolean)) {
    return 'Si defines un radio, tiene que estar en todas las ciudades: el monitor exige una lista del mismo largo.'
  }
  const moneys = cities.map((row) => row.currency.trim())
  if (moneys.some(Boolean) && !moneys.every(Boolean)) {
    return 'Si defines una moneda, tiene que estar en todas las ciudades.'
  }
  const labels = cities.map((row) => row.city_name.trim())
  if (labels.some(Boolean) && !labels.every(Boolean)) {
    return 'Si le pones etiqueta a una ciudad, tiene que estar en todas.'
  }
  return null
}

/** What a region holds, in one line, for its row in the list. */
export function regionSummary(draft: RegionDraft): string {
  if (!draft.cities.length) return 'sin ciudades'
  const names = draft.cities.map((row) => row.city_name || row.search_city)
  // Four and then a count: the row is one line, and a region of twelve cities
  // would otherwise push its usage off the right edge.
  const shown = names.slice(0, 4).join(', ')
  return names.length > 4 ? `${shown} y ${names.length - 4} más` : shown
}
