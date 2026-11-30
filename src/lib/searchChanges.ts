// Qué cambió en una búsqueda desde que se abrió el editor.
//
// Es la comparación que alimenta las marcas de "Editar": el punto naranja en la
// etiqueta, el borde del campo, el "Antes: …" bajo él y los chips de la barra de
// guardado. Pura y contra el borrador inicial, no contra el archivo: lo que se
// quiere decir es "esto es lo que vas a escribir encima", y el borrador inicial
// es exactamente lo que el formulario leyó del archivo.
//
// Dos decisiones que no son obvias:
//
// - La programación se compara por lo que *significa*, no campo por campo. Un
//   intervalo fijo puede traer cualquier cosa en `maxInterval` (el archivo
//   escribe el mismo valor en las dos claves) y esa basura no es un cambio: el
//   formulario ni siquiera la muestra.
// - Un texto largo (la descripción para la IA, los prompts) no se cita en el
//   chip: "Antes: <tres párrafos>" no cabe en una barra y no se puede leer ahí.

import type { PlatformDraft } from './platforms'
import { emptyPlatformDraft } from './platforms'
import type { ScheduleDraft } from './schedule'
import { hasSchedule, scheduleSummary } from './schedule'
import type { SearchDraft } from './searchConfig'

export interface FieldChange {
  /** `name`, `keywords`, `schedule`, `platforms.<marketplace>.<key>`… */
  key: string
  /** Lo que dice el chip de la barra: "Facebook: precio máximo: 500000 → 480000". */
  summary: string
  /** Lo que va bajo el campo: "Antes: 500000", "Nuevas: a · Quitadas: b". */
  note: string
}

type ListKey = {
  [K in keyof SearchDraft]: SearchDraft[K] extends string[] ? K : never
}[keyof SearchDraft]
type TextKey = {
  [K in keyof SearchDraft]: SearchDraft[K] extends string ? K : never
}[keyof SearchDraft]
type PlatformListKey = {
  [K in keyof PlatformDraft]: PlatformDraft[K] extends string[] ? K : never
}[keyof PlatformDraft]
type PlatformTextKey = {
  [K in keyof PlatformDraft]: PlatformDraft[K] extends string ? K : never
}[keyof PlatformDraft]

const PRODUCT_LISTS: [ListKey, string][] = [['search_phrases', 'frases de búsqueda']]
const SEARCH_LISTS: [ListKey, string][] = [
  ['keywords', 'palabras obligatorias'],
  ['antikeywords', 'palabras excluidas'],
  ['keywords_title', 'obligatorias en el título'],
  ['antikeywords_title', 'excluidas en el título'],
  ['keywords_description', 'obligatorias en la descripción'],
  ['antikeywords_description', 'excluidas en la descripción'],
  ['exclude_sellers', 'vendedores excluidos'],
  ['notify', 'notificar a'],
  ['ai', 'servicios de IA'],
  ['rating', 'puntaje mínimo'],
]
/** Long texts: named in the chip, never quoted. */
const SEARCH_TEXTS: [TextKey, string][] = [
  ['description', 'descripción para la IA'],
  ['prompt', 'criterio de evaluación'],
  ['extra_prompt', 'instrucciones adicionales'],
  ['rating_prompt', 'escala de puntuación'],
]
const PLATFORM_TEXT: [PlatformTextKey, string][] = [
  ['min_price', 'precio mínimo'],
  ['max_price', 'precio máximo'],
  ['target_price', 'precio objetivo'],
  ['category', 'categoría'],
  ['sort_by', 'orden'],
  ['site', 'sitio'],
  ['language', 'idioma'],
  ['free_shipping', 'envío gratis'],
  ['shipping_origin', 'origen del envío'],
  ['max_pages', 'páginas'],
  ['max_pages_retail', 'páginas'],
]
const PLATFORM_LISTS: [PlatformListKey, string][] = [
  ['excluded_price_pattern_sets', 'listas de patrones'],
  ['excluded_price_patterns', 'patrones excluidos'],
  ['search_region', 'regiones'],
  ['seller_locations', 'ubicación del vendedor'],
  ['condition', 'estado del producto'],
  ['date_listed', 'publicadas hace'],
  ['delivery_method', 'forma de entrega'],
  ['availability', 'disponibilidad'],
]

const shown = (value: string) => (value.trim() ? value : 'vacío')

function textChange(
  key: string,
  label: string,
  before: string,
  after: string,
  long = false,
): FieldChange | null {
  if (before === after) return null
  return {
    key,
    summary: long ? `${label}: cambió` : `${label}: ${shown(before)} → ${shown(after)}`,
    note: long ? (before.trim() ? 'Cambió' : 'Antes: vacío') : `Antes: ${shown(before)}`,
  }
}

function listChange(key: string, label: string, before: string[], after: string[]) {
  if (JSON.stringify(before) === JSON.stringify(after)) return null
  const added = after.filter((value) => !before.includes(value))
  const removed = before.filter((value) => !after.includes(value))
  if (!added.length && !removed.length) {
    // Same entries in another order: the file changes, so it is a change, but
    // there is nothing to name. Order matters for the phase options
    // (date_listed, rating): the first value is the first search's.
    return { key, summary: `${label}: otro orden`, note: 'Cambió el orden' }
  }
  const quote = (values: string[]) => values.map((value) => `“${value}”`).join(', ')
  const parts = [
    added.length ? `+${quote(added)}` : '',
    removed.length ? `−${quote(removed)}` : '',
  ].filter(Boolean)
  const notes = [
    added.length ? `${added.length === 1 ? 'Nueva' : 'Nuevas'}: ${added.join(', ')}` : '',
    removed.length
      ? `${removed.length === 1 ? 'Quitada' : 'Quitadas'}: ${removed.join(', ')}`
      : '',
  ].filter(Boolean)
  return { key, summary: `${label}: ${parts.join(' ')}`, note: notes.join(' · ') }
}

/** The schedule as the monitor will read it, so leftovers do not count. */
function scheduleKey(draft: ScheduleDraft): string {
  if (!hasSchedule(draft)) return ''
  const times = draft.start_at.map((entry) => entry.trim()).filter(Boolean)
  const interval = draft.mode === 'off' ? '' : draft.interval.trim()
  const max = draft.mode === 'random' ? draft.maxInterval.trim() : ''
  return [draft.mode, interval, max, times.join(',')].join('|')
}

function scheduleChange(before: ScheduleDraft, after: ScheduleDraft): FieldChange | null {
  if (scheduleKey(before) === scheduleKey(after)) return null
  const was = hasSchedule(before) ? scheduleSummary(before) : 'seguía la general'
  return {
    key: 'schedule',
    summary: hasSchedule(after)
      ? `programación: ${scheduleSummary(after) || 'propia'}`
      : 'programación: vuelve a la general',
    note: `Antes: ${was}`,
  }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * Every difference between the draft the form opened with and the one in it
 * now, in the order the form asks the questions.
 *
 * `platformLabels` names each marketplace section ("facebook" → "Facebook"),
 * because the chip has to say on which platform a price changed.
 */
export function searchChanges(
  before: SearchDraft,
  after: SearchDraft,
  platformLabels: Record<string, string> = {},
): FieldChange[] {
  const changes: (FieldChange | null)[] = [textChange('name', 'nombre', before.name, after.name)]
  for (const [key, label] of PRODUCT_LISTS) {
    changes.push(listChange(key, label, before[key], after[key]))
  }

  const names = [...new Set([...Object.keys(before.platforms), ...Object.keys(after.platforms)])]
  for (const name of names) {
    const was = before.platforms[name] ?? emptyPlatformDraft(false)
    const now = after.platforms[name] ?? emptyPlatformDraft(false)
    const platform = platformLabels[name] ?? name
    const prefix = `platforms.${name}`
    const named = (change: FieldChange | null) =>
      change && { ...change, summary: `${platform}: ${change.summary}` }
    if (was.enabled !== now.enabled) {
      changes.push({
        key: `${prefix}.enabled`,
        summary: `${platform}: ${now.enabled ? 'encendida' : 'apagada'}`,
        note: `Antes: ${was.enabled ? 'encendida' : 'apagada'}`,
      })
    }
    // An off platform's fields are not on screen, and a chip naming a field
    // nobody can see would be a puzzle: the switch's own chip says enough.
    if (!now.enabled) continue
    for (const [key, label] of PLATFORM_TEXT) {
      changes.push(named(textChange(`${prefix}.${key}`, label, was[key], now[key])))
    }
    for (const [key, label] of PLATFORM_LISTS) {
      changes.push(named(listChange(`${prefix}.${key}`, label, was[key], now[key])))
    }
    if (JSON.stringify(was.cities) !== JSON.stringify(now.cities)) {
      const count = was.cities.length
      changes.push({
        key: `${prefix}.cities`,
        summary: `${platform}: ciudades`,
        note: `Antes: ${count} ${count === 1 ? 'ciudad' : 'ciudades'}`,
      })
    }
    if (was.in_stock_only !== now.in_stock_only) {
      changes.push({
        key: `${prefix}.in_stock_only`,
        summary: `${platform}: ${now.in_stock_only ? 'solo con stock' : 'también sin stock'}`,
        note: `Antes: ${was.in_stock_only ? 'encendido' : 'apagado'}`,
      })
    }
  }

  for (const [key, label] of SEARCH_LISTS) {
    changes.push(listChange(key, label, before[key], after[key]))
  }
  for (const [key, label] of SEARCH_TEXTS) {
    changes.push(textChange(key, label, before[key], after[key], true))
  }
  changes.push(scheduleChange(before.schedule, after.schedule))

  return changes
    .filter((change): change is FieldChange => change !== null)
    .map((change) => ({ ...change, summary: capitalize(change.summary) }))
}

/** Lookup by key, for the field marks. */
export function changeIndex(changes: FieldChange[]): Map<string, FieldChange> {
  return new Map(changes.map((change) => [change.key, change]))
}
