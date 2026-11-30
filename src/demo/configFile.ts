// The server's side of the config file, for the demo.
//
// `GET /api/config/file/primary` answers with the raw text plus a line scan of
// its sections, and the client splices its edits over the line ranges that scan
// reported. The scan therefore has to be the server's, line for line —
// `scan_sections` in `webui/config_api.py`: 0-based header line, exclusive end
// at the next header (or the line count), `splitlines()` semantics for a
// trailing newline. A scan that disagreed by one line would splice every save
// one line off, and the demo would corrupt its own file on the second edit.
//
// The one deliberate difference is `fields`: the server takes them from
// tomllib and misses quoted headers; here every section is parsed with the same
// reader the client falls back on, which is a superset of what the server says.

import type { ConfigSection } from '../api/config'
import { parseSectionBody, unquoteKey } from '../lib/tomlParse'

const HEADER = /^\s*\[([^\]\n]+)\]\s*$/

/** Python's `str.splitlines()` for \n files: no phantom line after the last \n. */
export function splitLines(content: string): string[] {
  const lines = content.split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  return lines
}

export function scanSections(content: string): ConfigSection[] {
  const lines = splitLines(content)
  const headers: Array<[number, string]> = []
  lines.forEach((line, index) => {
    const match = HEADER.exec(line)
    if (match) headers.push([index, match[1].trim()])
  })
  return headers.map(([start, name], index) => {
    const end = index + 1 < headers.length ? headers[index + 1][0] : lines.length
    const dot = name.indexOf('.')
    return {
      name,
      prefix: dot >= 0 ? name.slice(0, dot) : name,
      suffix: dot >= 0 ? name.slice(dot + 1) : '',
      line_start: start,
      line_end: end,
      fields: parseSectionBody(content, start, end),
    }
  })
}

/** `item."nintendo switch".facebook` → `['item', 'nintendo switch', 'facebook']`. */
export function splitDotted(name: string): string[] {
  const parts: string[] = []
  let current = ''
  let quote = ''
  for (const char of name) {
    if (quote) {
      current += char
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      current += char
      quote = char
    } else if (char === '.') {
      parts.push(unquoteKey(current))
      current = ''
    } else {
      current += char
    }
  }
  parts.push(unquoteKey(current))
  return parts
}

export type Fields = Record<string, unknown>

export interface ItemEntry {
  fields: Fields
  platforms: Map<string, Fields>
}

/** The file as the demo's scheduler reads it: what is searched, and where. */
export interface DemoConfig {
  monitor: Fields
  items: Map<string, ItemEntry>
  trackers: Map<string, Fields>
  regions: Set<string>
  users: Set<string>
  ai: Set<string>
  pricePatterns: Set<string>
  /** Every section's own text, for telling what a save changed. */
  sectionText: Map<string, string>
}

export function readDemoConfig(content: string): DemoConfig {
  const lines = splitLines(content)
  const config: DemoConfig = {
    monitor: {},
    items: new Map(),
    trackers: new Map(),
    regions: new Set(),
    users: new Set(),
    ai: new Set(),
    pricePatterns: new Set(),
    sectionText: new Map(),
  }
  for (const section of scanSections(content)) {
    const [prefix, name, sub] = splitDotted(section.name)
    config.sectionText.set(
      section.name,
      lines.slice(section.line_start + 1, section.line_end).join('\n').trim(),
    )
    if (prefix === 'monitor') config.monitor = section.fields
    else if (prefix === 'region' && name) config.regions.add(name)
    else if (prefix === 'user' && name) config.users.add(name)
    else if (prefix === 'ai' && name) config.ai.add(name)
    else if (prefix === 'price_patterns' && name) config.pricePatterns.add(name)
    else if (prefix === 'track' && name) config.trackers.set(name, section.fields)
    else if (prefix === 'item' && name) {
      const entry = config.items.get(name) ?? { fields: {}, platforms: new Map() }
      if (sub) entry.platforms.set(sub, section.fields)
      else entry.fields = section.fields
      config.items.set(name, entry)
    }
  }
  return config
}

/** Marketplaces run unless told not to; stores run only when asked. */
export const MARKETPLACES: readonly string[] = ['facebook', 'mercadolibre']
export const STORES: readonly string[] = ['lider', 'sodimac']
export const ALL_PLATFORMS: readonly string[] = [...MARKETPLACES, ...STORES]

/** Where one search actually runs, read the way `Marketplace.opt_in` reads it. */
export function platformsOf(entry: ItemEntry): string[] {
  if (entry.fields.enabled === false) return []
  return ALL_PLATFORMS.filter((platform) => {
    const own = entry.platforms.get(platform)
    if (own?.enabled === false) return false
    return MARKETPLACES.includes(platform) || own !== undefined
  })
}

export function asList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  return typeof value === 'string' && value ? [value] : []
}

/**
 * What the real loader would refuse, in the subset the demo can check.
 *
 * The real server runs the whole config loader; this checks the references —
 * the mistakes a visitor can actually make from the interface — so a rejected
 * save still comes back as a server message, the way it does in production.
 */
export function validateDemoConfig(content: string): string | null {
  const seen = new Set<string>()
  for (const section of scanSections(content)) {
    const key = splitDotted(section.name).join('|')
    if (seen.has(key)) return `Cannot declare section [${section.name}] twice.`
    seen.add(key)
  }
  const config = readDemoConfig(content)
  for (const [name, entry] of config.items) {
    for (const fields of [entry.fields, ...entry.platforms.values()]) {
      for (const region of asList(fields.search_region)) {
        if (!config.regions.has(region)) {
          return `Item "${name}": region "${region}" is not defined. Add a [region.${region}] section or remove it from search_region.`
        }
      }
      for (const user of asList(fields.notify)) {
        if (!config.users.has(user)) return `Item "${name}": user "${user}" is not defined.`
      }
      for (const service of asList(fields.ai)) {
        if (!config.ai.has(service)) return `Item "${name}": AI service "${service}" is not defined.`
      }
      for (const set of asList(fields.excluded_price_pattern_sets)) {
        if (!config.pricePatterns.has(set)) {
          return `Item "${name}": price pattern list "${set}" is not defined.`
        }
      }
    }
    if (asList(entry.fields.search_phrases).length === 0) {
      return `Item "${name}" has no search_phrases.`
    }
  }
  for (const [name, fields] of config.trackers) {
    const group = typeof fields.group === 'string' ? fields.group : ''
    if (group && (config.items.has(group) || (config.trackers.has(group) && group !== name))) {
      return `Tracker "${name}": group "${group}" has the same name as a search or a tracker.`
    }
    if (typeof fields.url !== 'string' || !fields.url) return `Tracker "${name}" has no url.`
  }
  return null
}
