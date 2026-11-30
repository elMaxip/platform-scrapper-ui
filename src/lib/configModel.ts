// The config file as this app understands it, and the text of every change.
//
// Pure functions: in goes the file the server sent (its text plus the scan of
// its sections), out comes either the model the screens render or the new text
// to PUT back. Nothing here fetches or holds state, which is what lets the
// rewrite rules be exercised against a real config file rather than only in a
// browser.
//
// The file has one section per thing:
//
//   [monitor]                     when to search — for the whole system
//   [marketplace.<name>]          a platform exists, and how to sign in to it
//   [item.<name>]                 a search: the product, and who to tell
//   [item.<name>.<marketplace>]   what that platform is asked, and whether it
//                                 runs at all
//   [user.<name>]                 someone to notify
//   [ai.<name>]                   a service that judges what was found
//
// Options a platform understands used to be writable in three of those at once
// (the marketplace's, the item's, and the item's platform block), which is what
// made the same setting show different values on different screens. They are
// read from all three — so an existing file still shows what it really does —
// and written to exactly one: the item's platform block.

import type { ConfigFile, ConfigSection } from '../api/config'
import type { AiServiceDraft } from './aiServices'
import { aiServiceFromSection } from './aiServices'
import type { MarketplaceInfo, PlatformKind } from './platforms'
import {
  BUILTIN_MARKETPLACES,
  platformDraftFromFields,
  platformIsEmpty,
  platformToFields,
  specOf,
} from './platforms'
import type { ReviewDraft } from './reviewSchedule'
import { reviewFromFields, reviewToFields } from './reviewSchedule'
import type { PricePatternSetDraft } from './pricePatternSets'
import { pricePatternSetFromSection, pricePatternSetToFields } from './pricePatternSets'
import type { RegionDraft } from './regions'
import { regionFromSection, regionToFields } from './regions'
import type { ScheduleDraft } from './schedule'
import type { LiveEditsDraft } from './liveEdits'
import { liveEditsFromFields, liveEditsToFields } from './liveEdits'
import type { AlertsDraft } from './alerts'
import { alertsFromFields, alertsToFields } from './alerts'
import { SCHEDULE_KEYS, scheduleFromFields, scheduleToFields } from './schedule'
import type { SearchDraft } from './searchConfig'
import { GLOBAL_KEYS, draftFromSection, platformOwnedFields, toSectionFields } from './searchConfig'
import type { LineEdit, TomlValue } from './toml'
import {
  appendSection,
  applyEdits,
  dropKeysEdit,
  renderSection,
  replaceKeysEdit,
  tomlKey,
} from './toml'
import { parseSectionBody, unquoteKey } from './tomlParse'
import type { UpdatesDraft } from './updates'
import { PARALLEL_MARKETPLACES_KEY, updatesFromFields, updatesToFields } from './updates'
import type { TrackerDraft } from './trackers'
import { trackerFromSection, trackerToFields } from './trackers'
import type { UserDraft } from './users'
import { userFromSection } from './users'

/** Everything one search is made of, across the platforms it runs on. */
export interface ItemGroup {
  name: string
  /** The item's own section, holding the product and the notifications. */
  main: ConfigSection | null
  /** `[item.<name>.<marketplace>]`, keyed by marketplace name. */
  platforms: Record<string, ConfigSection>
}

/** Settings still living where they no longer belong. */
export interface LegacyReport {
  /** `[marketplace.*]` sections carrying search options for every item. */
  marketplaces: string[]
  /** Sections still carrying a schedule of their own. */
  schedules: string[]
  /** Items pinned to one platform with the old `marketplace` key. */
  pinnedItems: string[]
  needed: boolean
}

export interface ConfigModel {
  file: ConfigFile | null
  sections: ConfigSection[]
  marketplaces: MarketplaceInfo[]
  marketplaceSections: ConfigSection[]
  monitorSection: ConfigSection | undefined
  items: ItemGroup[]
  users: UserDraft[]
  aiServices: AiServiceDraft[]
  notifications: string[]
  /**
   * The regions the user has saved, as `[region.*]` sections.
   *
   * Every region there is: the package used to ship a dozen and no longer
   * does, so this list is the whole of the region picker rather than the tail
   * of it. An empty list is the normal state of a fresh install.
   */
  regions: RegionDraft[]
  /**
   * Las listas de patrones de precios guardadas, como `[price_patterns.*]`.
   *
   * Hermanas de `regions` y por la misma razón: se escriben una vez, se eligen
   * por nombre desde cada búsqueda, y el monitor las resuelve a los patrones
   * reales antes de buscar. Ver `lib/pricePatternSets.ts`.
   */
  pricePatternSets: PricePatternSetDraft[]
  /**
   * Las páginas de producto que se están siguiendo, como `[track.*]`.
   *
   * Hermanas de `items`, no un tipo de ellas: una búsqueda tiene frases y
   * filtros por plataforma, un seguimiento tiene una dirección. Ver
   * `lib/trackers.ts`.
   */
  trackers: TrackerDraft[]
  /** The system-wide schedule, or null when the monitor uses its defaults. */
  schedule: ScheduleDraft | null
  /** How stored listings are re-checked, for the whole system. */
  updates: UpdatesDraft
  /** When a round of re-checks happens, or null when the monitor decides. */
  review: ReviewDraft | null
  /** Whether the platforms search at the same time rather than one after another. */
  parallelMarketplaces: boolean
  /** What editing or deleting the running search does to it. */
  liveEdits: LiveEditsDraft
  /**
   * When a notification goes out, and how much of the listing it carries.
   *
   * Not to be confused with `notifications` above, which is the list of
   * `[notification.*]` sections: that one is *who* can be told, this is *how*.
   */
  alerts: AlertsDraft
  legacy: LegacyReport
  /** Search-level options a `[marketplace.*]` section still hands down. */
  globalDefaults: Record<string, unknown>
  /** Platform-level options it hands down, by marketplace name. */
  platformDefaults: Record<string, Record<string, unknown>>
}

/** The new file text, or why the change cannot be made. */
export type Rewrite = { ok: true; content: string } | { ok: false; error: string }

/**
 * Keys a `[marketplace.*]` section may still keep: how to sign in to the
 * platform, and nothing else.
 *
 * The section is no longer what makes a platform exist — the platforms are
 * built in (`BUILTIN_MARKETPLACES`) — so everything else it used to carry
 * belongs somewhere the user can see it. `language` went into each search, and
 * `require_login` was retired outright.
 */
const MARKETPLACE_ACCOUNT_KEYS = new Set([
  'market_type',
  'username',
  'password',
  'login_wait_time',
  'enabled',
])

/**
 * Keys a `[marketplace.*]` section carries that no longer belong to a platform.
 *
 * `language` is a search's business now: two searches can legitimately read
 * pages in different languages. `require_login` no longer exists at all —
 * Mercado Libre is always searched, with or without a session.
 */
const MARKETPLACE_RETIRED_KEYS = ['language', 'require_login']

/**
 * Make the server's section list usable.
 *
 * The API scans headers with a line regex and joins them against a tomllib
 * parse by name, which a quoted header never matches. So `[item.'playstation
 * 5']` arrives with its quotes still in `suffix` and with no `fields` at all;
 * the name is unquoted here and the body is parsed from the raw text when the
 * server sent nothing.
 */
function normalizeSections(file: ConfigFile | null): ConfigSection[] {
  if (!file) return []
  return file.sections.map((section) => {
    const suffix = unquoteKey(section.suffix)
    const fields =
      Object.keys(section.fields ?? {}).length > 0
        ? section.fields
        : parseSectionBody(file.content, section.line_start, section.line_end)
    return {
      ...section,
      suffix,
      name: suffix ? `${section.prefix}.${suffix}` : section.prefix,
      fields,
    }
  })
}

function sectionsWithPrefix(sections: ConfigSection[], prefix: string): ConfigSection[] {
  return sections.filter((section) => section.prefix === prefix && section.suffix)
}

/** Which implementation a `[marketplace.*]` section asks for. */
function kindOf(section: ConfigSection): PlatformKind {
  const declared = String(section.fields?.market_type ?? section.suffix).toLowerCase()
  return declared === 'mercadolibre' ? 'mercadolibre' : 'facebook'
}

/**
 * Split an item section's suffix into the item and, when there is one, the
 * marketplace it belongs to.
 *
 * The tail is matched against the configured marketplace names rather than cut
 * at the last dot, because an item name may legitimately contain one.
 */
function splitItemSuffix(
  suffix: string,
  marketplaceNames: string[],
): { name: string; platform: string | null } {
  for (const marketplace of marketplaceNames) {
    if (suffix.endsWith(`.${marketplace}`)) {
      return {
        name: unquoteKey(suffix.slice(0, -(marketplace.length + 1))),
        platform: marketplace,
      }
    }
  }
  return { name: unquoteKey(suffix), platform: null }
}

function groupItems(sections: ConfigSection[], marketplaceNames: string[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>()
  for (const section of sectionsWithPrefix(sections, 'item')) {
    const { name, platform } = splitItemSuffix(section.suffix, marketplaceNames)
    const group = groups.get(name) ?? { name, main: null, platforms: {} }
    if (platform) group.platforms[platform] = { ...section, suffix: name }
    else group.main = { ...section, suffix: name }
    groups.set(name, group)
  }
  return [...groups.values()]
}

function globalDefaultsOf(marketplaceSections: ConfigSection[]): Record<string, unknown> {
  const defaults: Record<string, unknown> = {}
  // First section wins: the monitor resolves these per (item, marketplace)
  // pair, so two platforms could disagree — flattened here to one answer,
  // which is the point of the option being global from now on.
  for (const section of marketplaceSections) {
    for (const key of GLOBAL_KEYS) {
      if (defaults[key] === undefined && section.fields?.[key] !== undefined) {
        defaults[key] = section.fields[key]
      }
    }
  }
  return defaults
}

function legacyReport(
  marketplaceSections: ConfigSection[],
  items: ItemGroup[],
): LegacyReport {
  const marketplaces = marketplaceSections
    .filter((section) => {
      const owned = platformOwnedFields(section.fields)
      const globals = GLOBAL_KEYS.some((key) => section.fields?.[key] !== undefined)
      // A key that used to belong to the platform and now belongs to the
      // search (`language`) or nowhere at all (`require_login`) counts too:
      // while it sits there it is either a second copy of a per-search setting
      // or a switch the monitor no longer reads.
      const retired = MARKETPLACE_RETIRED_KEYS.some(
        (key) => section.fields?.[key] !== undefined,
      )
      return Object.keys(owned).length > 0 || globals || retired
    })
    .map((section) => section.suffix)

  // Only the platform sections. A schedule on an `[item.*]` is that search's
  // own and the form edits it in place; one on a `[marketplace.*]` still has
  // nowhere to be shown, because it belongs to every search that runs there and
  // to none of them in particular.
  const schedules = marketplaceSections
    .filter((section) => SCHEDULE_KEYS.some((key) => section.fields?.[key] !== undefined))
    .map((section) => section.name)

  const pinnedItems = items
    .filter((group) => group.main?.fields?.marketplace !== undefined)
    .map((group) => group.name)

  return {
    marketplaces,
    schedules,
    pinnedItems,
    needed: marketplaces.length > 0 || schedules.length > 0 || pinnedItems.length > 0,
  }
}

/** Everything the screens read, out of the file the server sent. */
export function readConfig(file: ConfigFile | null): ConfigModel {
  const sections = normalizeSections(file)
  const marketplaceSections = sectionsWithPrefix(sections, 'marketplace')
  // The platforms are the ones this program can search, always — a
  // `[marketplace.*]` section says how to sign in to one, not that it exists.
  // A section named after something else (`[marketplace.houston]`) still adds
  // a platform of its own, so a file written before this keeps working.
  const marketplaces: MarketplaceInfo[] = [
    ...BUILTIN_MARKETPLACES,
    ...marketplaceSections
      .filter(
        (section) =>
          !BUILTIN_MARKETPLACES.some((builtin) => builtin.name === section.suffix),
      )
      .map((section) => ({ name: section.suffix, kind: kindOf(section) })),
  ]
  const monitorSection = sections.find((section) => section.prefix === 'monitor')
  const items = groupItems(
    sections,
    marketplaces.map((marketplace) => marketplace.name),
  )

  return {
    file,
    sections,
    marketplaces,
    marketplaceSections,
    monitorSection,
    items,
    users: sectionsWithPrefix(sections, 'user').map(userFromSection),
    aiServices: sectionsWithPrefix(sections, 'ai').map(aiServiceFromSection),
    notifications: sectionsWithPrefix(sections, 'notification').map((section) => section.suffix),
    regions: sectionsWithPrefix(sections, 'region').map(regionFromSection),
    pricePatternSets: sectionsWithPrefix(sections, 'price_patterns').map(
      pricePatternSetFromSection,
    ),
    trackers: sectionsWithPrefix(sections, 'track').map(trackerFromSection),
    schedule: monitorSection ? scheduleFromFields(monitorSection.fields ?? {}) : null,
    updates: updatesFromFields(monitorSection?.fields ?? {}),
    review: reviewFromFields(monitorSection?.fields ?? {}),
    // Only an explicit `false` turns it off: an absent key is the monitor's
    // default, and the default is now on.
    parallelMarketplaces:
      monitorSection?.fields?.[PARALLEL_MARKETPLACES_KEY] !== false,
    liveEdits: liveEditsFromFields(monitorSection?.fields ?? {}),
    alerts: alertsFromFields(monitorSection?.fields ?? {}),
    legacy: legacyReport(marketplaceSections, items),
    globalDefaults: globalDefaultsOf(marketplaceSections),
    platformDefaults: Object.fromEntries(
      marketplaceSections.map((section) => [section.suffix, platformOwnedFields(section.fields)]),
    ),
  }
}

/**
 * One search as it actually runs.
 *
 * Its own settings on top of whatever it still inherits from a
 * `[marketplace.*]` section, so the form shows what the monitor does rather
 * than only what the item happens to spell out. `null` builds a new search,
 * which starts on Facebook and nowhere else.
 */
export function draftFor(model: ConfigModel, name: string | null): SearchDraft {
  const group = name === null ? undefined : model.items.find((item) => item.name === name)
  const main = group?.main ?? null

  const merged: ConfigSection = {
    name: `item.${name ?? ''}`,
    prefix: 'item',
    suffix: name ?? '',
    line_start: main?.line_start ?? 0,
    line_end: main?.line_end ?? 0,
    fields: { ...model.globalDefaults, ...(main?.fields ?? {}) },
  }
  const draft = draftFromSection(merged)
  draft.name = name ?? ''

  // Options a platform understands, written where they no longer belong.
  const inherited = platformOwnedFields(main?.fields)
  const pinnedTo = main?.fields?.marketplace ? String(main.fields.marketplace) : null

  for (const marketplace of model.marketplaces) {
    const section = group?.platforms[marketplace.name]
    const declared = section?.fields?.enabled
    const enabled =
      declared !== undefined
        ? declared !== false
        : pinnedTo
          ? pinnedTo === marketplace.name
          : specOf(marketplace.kind).optIn
            ? // Una tienda sin sección propia está apagada, tenga la búsqueda
              // la edad que tenga: el monitor no corre ahí sin que se lo pidan,
              // y mostrarla encendida sería mostrar algo que no pasa.
              false
            : // An existing search with nothing to say runs everywhere, which is
              // how the monitor has always read it; a brand new one starts on
              // Facebook alone.
              group
              ? true
              : marketplace.kind === 'facebook'

    draft.platforms[marketplace.name] = platformDraftFromFields(
      {
        ...model.platformDefaults[marketplace.name],
        ...inherited,
        ...(section?.fields ?? {}),
        enabled,
      },
      marketplace.kind,
    )
  }
  return draft
}

/**
 * The platforms at least one search will actually run on.
 *
 * Read from the drafts rather than the raw sections, for the same reason
 * `regionUsage` is: a platform a search runs on by saying nothing at all counts
 * exactly as much as one it names.
 */
export function platformsInUse(model: ConfigModel): MarketplaceInfo[] {
  const drafts = model.items.map((group) => draftFor(model, group.name))
  return model.marketplaces.filter((marketplace) =>
    drafts.some((draft) => draft.platforms[marketplace.name]?.enabled),
  )
}

/** The line edits that write one search, plus the sections to append. */
function itemEdits(
  model: ConfigModel,
  draft: SearchDraft,
  existing: ItemGroup | undefined,
): { edits: LineEdit[]; appended: string[][] } {
  const header = `item.${tomlKey(draft.name.trim())}`
  const edits: LineEdit[] = []
  const appended: string[][] = []

  const mainLines = renderSection(header, toSectionFields(draft))
  if (existing?.main) {
    edits.push({
      start: existing.main.line_start,
      end: existing.main.line_end,
      lines: [...mainLines, ''],
    })
  } else {
    appended.push(mainLines)
  }

  for (const marketplace of model.marketplaces) {
    const section = existing?.platforms[marketplace.name]
    const platformDraft = draft.platforms[marketplace.name]
    const fields = platformDraft ? platformToFields(platformDraft, marketplace.kind) : {}

    if (!platformDraft || platformIsEmpty(fields)) {
      // An enabled platform with nothing of its own: drop the section rather
      // than leave an empty header behind. Absent means "runs here with no
      // filters", which is exactly what it says.
      if (section) edits.push({ start: section.line_start, end: section.line_end, lines: [] })
      continue
    }

    const lines = renderSection(`${header}.${tomlKey(marketplace.name)}`, fields)
    if (section) {
      edits.push({ start: section.line_start, end: section.line_end, lines: [...lines, ''] })
    } else {
      appended.push(lines)
    }
  }

  return { edits, appended }
}

function withAppended(content: string, appended: string[][]): string {
  return appended.reduce((text, block) => appendSection(text, block), content)
}

const NOT_LOADED = { ok: false as const, error: 'La configuración todavía no está cargada.' }

export function itemContent(
  model: ConfigModel,
  draft: SearchDraft,
  originalName: string | null,
): Rewrite {
  if (!model.file) return NOT_LOADED
  const name = draft.name.trim()
  const existing = model.items.find((group) => group.name === (originalName ?? name))
  const collision = model.items.find((group) => group.name === name && group !== existing)
  if (collision) return { ok: false, error: `Ya existe una búsqueda llamada “${name}”.` }

  const { edits, appended } = itemEdits(model, draft, existing)
  return { ok: true, content: withAppended(applyEdits(model.file.content, edits), appended) }
}

export function removeItemContent(model: ConfigModel, name: string): Rewrite {
  if (!model.file) return NOT_LOADED
  const group = model.items.find((candidate) => candidate.name === name)
  if (!group) return { ok: false, error: `No se encontró la búsqueda “${name}”.` }

  const edits: LineEdit[] = [group.main, ...Object.values(group.platforms)]
    .filter((section): section is ConfigSection => section !== null)
    .map((section) => ({ start: section.line_start, end: section.line_end, lines: [] }))
  return { ok: true, content: applyEdits(model.file.content, edits) }
}

/**
 * Guardar un seguimiento: su sección entera, reemplazada o agregada.
 *
 * Más simple que guardar una búsqueda porque no hay nada por plataforma: un
 * seguimiento es una dirección y dos ajustes, todo en una sección.
 *
 * El nombre se comprueba contra las búsquedas **y** contra los otros
 * seguimientos, porque el monitor los rechaza juntos: los dos quedarían
 * etiquetados igual en el log, en los contadores y en el panel, y cualquiera de
 * los dos que se mirara después sería el equivocado.
 */
export function trackerContent(
  model: ConfigModel,
  draft: TrackerDraft,
  originalName: string | null,
): Rewrite {
  if (!model.file) return NOT_LOADED
  const name = draft.name.trim()
  const existing = model.sections.find(
    (section) => section.prefix === 'track' && unquoteKey(section.suffix) === (originalName ?? name),
  )
  const takenByTracker = model.trackers.some(
    (tracker) => tracker.name === name && tracker.name !== originalName,
  )
  const takenBySearch = model.items.some((item) => item.name === name)
  if (takenByTracker || takenBySearch) {
    return { ok: false, error: `Ya existe una búsqueda o un seguimiento llamado “${name}”.` }
  }

  const lines = renderSection(`track.${tomlKey(name)}`, trackerToFields(draft))
  if (existing) {
    const edits: LineEdit[] = [
      { start: existing.line_start, end: existing.line_end, lines: [...lines, ''] },
    ]
    return { ok: true, content: applyEdits(model.file.content, edits) }
  }
  return { ok: true, content: appendSection(model.file.content, lines) }
}

/** Dejar de seguir una página: se borra la sección y nada más. */
export function removeTrackerContent(model: ConfigModel, name: string): Rewrite {
  if (!model.file) return NOT_LOADED
  const section = model.sections.find(
    (candidate) => candidate.prefix === 'track' && unquoteKey(candidate.suffix) === name,
  )
  if (!section) return { ok: false, error: `No se encontró el seguimiento “${name}”.` }
  return {
    ok: true,
    content: applyEdits(model.file.content, [
      { start: section.line_start, end: section.line_end, lines: [] },
    ]),
  }
}

/**
 * `[monitor]` with everything it already had, plus `values` on top.
 *
 * The section holds several unrelated things — the schedule, how stored
 * listings are re-checked, the proxy settings no form here knows about — and
 * each form owns only its own keys. Anything not named in `values` is read back
 * out and written again untouched, including a key written by hand.
 */
function monitorLines(
  model: ConfigModel,
  values: Record<string, TomlValue | undefined>,
): string[] {
  const kept: Record<string, TomlValue | undefined> = {}
  for (const [key, value] of Object.entries(model.monitorSection?.fields ?? {})) {
    if (!(key in values)) kept[key] = value as TomlValue
  }
  return renderSection('monitor', { ...kept, ...values })
}

/** Replace `[monitor]`, or append it when the file has none. */
function monitorContent(
  model: ConfigModel,
  values: Record<string, TomlValue | undefined>,
  extraEdits: LineEdit[] = [],
): Rewrite {
  if (!model.file) return NOT_LOADED
  const lines = monitorLines(model, values)
  const edits: LineEdit[] = [...extraEdits]
  if (model.monitorSection) {
    edits.push({
      start: model.monitorSection.line_start,
      end: model.monitorSection.line_end,
      lines: [...lines, ''],
    })
  }
  let content = applyEdits(model.file.content, edits)
  if (!model.monitorSection) content = appendSection(content, lines)
  return { ok: true, content }
}

/**
 * How stored listings are re-checked, and when: one setting for the whole system.
 *
 * Both halves in one write, because they are one form: saving the schedule
 * without the batch size would leave the file describing a review that runs at
 * the right time and looks at the wrong number of listings.
 */
export function updatesContent(
  model: ConfigModel,
  draft: UpdatesDraft,
  review: ReviewDraft,
): Rewrite {
  return monitorContent(model, { ...updatesToFields(draft), ...reviewToFields(review) })
}

/** Whether the platforms search at the same time rather than one after another. */
export function parallelMarketplacesContent(model: ConfigModel, on: boolean): Rewrite {
  return monitorContent(model, { [PARALLEL_MARKETPLACES_KEY]: on })
}

/**
 * What happens to the search under way when you edit or delete it.
 *
 * Both keys in one write, because they are one form and one decision: what
 * "guardar" and "eliminar" mean while the scraper is in the middle of the very
 * search you are guardando or eliminando.
 */
export function liveEditsContent(model: ConfigModel, draft: LiveEditsDraft): Rewrite {
  return monitorContent(model, liveEditsToFields(draft))
}

/**
 * When a notification goes out, and how much of the listing it carries.
 *
 * Both keys in one write, because they are one form and one subject: what
 * arrives on somebody's phone. Saving the moment without the length would
 * leave a file that says avisos are immediate and says nothing about why the
 * message is a wall of text.
 */
export function alertsContent(
  model: ConfigModel,
  draft: AlertsDraft,
): Rewrite {
  return monitorContent(model, alertsToFields(draft))
}

/**
 * The global schedule — the one every search uses unless it says otherwise.
 *
 * The `[item.*]` sections are deliberately left alone: a search that carries
 * the three keys is overriding this one on purpose, and wiping those here would
 * make "guardar la programación global" quietly delete every override in the
 * file. The `[marketplace.*]` ones are still cleared, because a schedule there
 * belongs to no search in particular and only ever answered the same question
 * a second time.
 */
export function scheduleContent(model: ConfigModel, draft: ScheduleDraft): Rewrite {
  if (!model.file) return NOT_LOADED
  const edits: LineEdit[] = []
  for (const section of model.sections) {
    if (section.prefix !== 'marketplace') continue
    const edit = dropKeysEdit(model.file.content, section.line_start, section.line_end, [
      ...SCHEDULE_KEYS,
    ])
    if (edit) edits.push(edit)
  }

  return monitorContent(model, scheduleToFields(draft), edits)
}

/**
 * Which searches use a saved region, by search name.
 *
 * Read from the drafts rather than from the raw sections, so a region a search
 * inherits from its `[marketplace.*]` section counts too: the monitor resolves
 * it the same way, and a region deleted out from under an inherited reference
 * breaks the config just as thoroughly.
 */
export function regionUsage(model: ConfigModel, name: string): string[] {
  return model.items
    .filter((group) =>
      Object.values(draftFor(model, group.name).platforms).some((platform) =>
        platform.search_region.includes(name),
      ),
    )
    .map((group) => group.name)
}

/** Swap one region name for another inside every `search_region` that names it. */
function renameRegionEdits(model: ConfigModel, from: string, to: string): LineEdit[] {
  if (!model.file || from === to) return []
  const edits: LineEdit[] = []
  for (const section of model.sections) {
    if (section.prefix !== 'item' && section.prefix !== 'marketplace') continue
    const current = section.fields?.search_region
    const values = (
      Array.isArray(current) ? current.map(String) : current === undefined ? [] : [String(current)]
    )
    if (!values.includes(from)) continue
    const edit = replaceKeysEdit(model.file.content, section.line_start, section.line_end, {
      search_region: values.map((value) => (value === from ? to : value)),
    })
    if (edit) edits.push(edit)
  }
  return edits
}

/**
 * Write one saved region, carrying a rename through to the searches using it.
 *
 * The rename is the whole reason this is not just `namedSectionContent`: the
 * searches refer to a region by name, and the monitor refuses to load a config
 * whose search names a region that is not there. Renaming without this would
 * mean a save that succeeds and a scraper that stops.
 */
export function regionContent(
  model: ConfigModel,
  draft: RegionDraft,
  originalName: string | null,
): Rewrite {
  if (!model.file) return NOT_LOADED
  const name = draft.name.trim()
  // `originalName` is what makes this an edit rather than a new region, so it
  // decides what counts as a collision. Falling back to the new name here —
  // which is what the generic section writer does — would make "create a region
  // called centro" silently overwrite the existing centro instead of refusing.
  const existing =
    originalName === null ? undefined : model.regions.find((region) => region.name === originalName)
  const taken = model.regions.find((region) => region.name === name)
  if (taken && taken.name !== existing?.name) {
    return { ok: false, error: `Ya existe una región llamada “${name}”.` }
  }

  const section =
    originalName === null
      ? undefined
      : sectionsWithPrefix(model.sections, 'region').find(
          (candidate) => candidate.suffix === originalName,
        )
  const lines = renderSection(`region.${tomlKey(name)}`, regionToFields(draft))
  const edits: LineEdit[] = originalName ? renameRegionEdits(model, originalName, name) : []
  if (section) {
    edits.push({ start: section.line_start, end: section.line_end, lines: [...lines, ''] })
  }

  let content = applyEdits(model.file.content, edits)
  if (!section) content = appendSection(content, lines)
  return { ok: true, content }
}

/**
 * Qué búsquedas usan una lista de patrones guardada, por nombre de búsqueda.
 *
 * Igual que `regionUsage`, se lee de los drafts y no de las secciones crudas:
 * una plataforma hereda la referencia de su `[marketplace.*]` exactamente igual
 * que hereda una región, y el monitor la resuelve igual — así que una lista
 * borrada bajo una referencia heredada rompe el archivo con la misma fuerza.
 */
export function pricePatternSetUsage(model: ConfigModel, name: string): string[] {
  return model.items
    .filter((group) =>
      Object.values(draftFor(model, group.name).platforms).some((platform) =>
        platform.excluded_price_pattern_sets.includes(name),
      ),
    )
    .map((group) => group.name)
}

/**
 * Qué búsquedas usan un servicio de IA, por nombre de búsqueda.
 *
 * Para la fila de Ajustes: un servicio que nadie elige no evalúa nada, y sin
 * este número se ve igual que uno que puntúa todas las búsquedas.
 */
export function aiServiceUsage(model: ConfigModel, name: string): string[] {
  return model.items
    .filter((group) => draftFor(model, group.name).ai.includes(name))
    .map((group) => group.name)
}

/** Cambia un nombre por otro dentro de cada `excluded_price_pattern_sets`. */
function renamePricePatternSetEdits(
  model: ConfigModel,
  from: string,
  to: string,
): LineEdit[] {
  if (!model.file || from === to) return []
  const edits: LineEdit[] = []
  for (const section of model.sections) {
    if (section.prefix !== 'item' && section.prefix !== 'marketplace') continue
    const current = section.fields?.excluded_price_pattern_sets
    const values = Array.isArray(current)
      ? current.map(String)
      : current === undefined
        ? []
        : [String(current)]
    if (!values.includes(from)) continue
    const edit = replaceKeysEdit(model.file.content, section.line_start, section.line_end, {
      excluded_price_pattern_sets: values.map((value) => (value === from ? to : value)),
    })
    if (edit) edits.push(edit)
  }
  return edits
}

/**
 * Guardar una lista de patrones, arrastrando el renombre a quien la usa.
 *
 * El renombre es la única razón por la que esto no es `namedSectionContent`, y
 * es la misma razón que en las regiones: la búsqueda nombra la lista, y el
 * monitor **rechaza** un archivo cuya búsqueda apunta a una lista que no está.
 * Renombrar sin esto sería un guardado que funciona y un scraper que se detiene.
 */
export function pricePatternSetContent(
  model: ConfigModel,
  draft: PricePatternSetDraft,
  originalName: string | null,
): Rewrite {
  if (!model.file) return NOT_LOADED
  const name = draft.name.trim()
  // `originalName` es lo que distingue editar de crear, así que es lo que
  // decide qué cuenta como choque: caer en el nombre nuevo —que es lo que hace
  // el escritor genérico— convertiría "crear una lista llamada basura" en
  // sobrescribir la basura que ya existía.
  const existing =
    originalName === null
      ? undefined
      : model.pricePatternSets.find((set) => set.name === originalName)
  const taken = model.pricePatternSets.find((set) => set.name === name)
  if (taken && taken.name !== existing?.name) {
    return { ok: false, error: `Ya existe una lista de patrones llamada “${name}”.` }
  }

  const section =
    originalName === null
      ? undefined
      : sectionsWithPrefix(model.sections, 'price_patterns').find(
          (candidate) => candidate.suffix === originalName,
        )
  const lines = renderSection(
    `price_patterns.${tomlKey(name)}`,
    pricePatternSetToFields(draft),
  )
  const edits: LineEdit[] = originalName
    ? renamePricePatternSetEdits(model, originalName, name)
    : []
  if (section) {
    edits.push({ start: section.line_start, end: section.line_end, lines: [...lines, ''] })
  }

  let content = applyEdits(model.file.content, edits)
  if (!section) content = appendSection(content, lines)
  return { ok: true, content }
}

export function namedSectionContent(
  model: ConfigModel,
  prefix: string,
  name: string,
  fields: Record<string, TomlValue | undefined>,
  originalName: string | null,
): Rewrite {
  if (!model.file) return NOT_LOADED
  const siblings = sectionsWithPrefix(model.sections, prefix)
  const existing = siblings.find((section) => section.suffix === (originalName ?? name))
  const collision = siblings.find((section) => section.suffix === name && section !== existing)
  if (collision) return { ok: false, error: `Ya existe “${name}”.` }

  const lines = renderSection(`${prefix}.${tomlKey(name)}`, fields)
  const content = existing
    ? applyEdits(model.file.content, [
        { start: existing.line_start, end: existing.line_end, lines: [...lines, ''] },
      ])
    : appendSection(model.file.content, lines)
  return { ok: true, content }
}

export function removeSectionContent(
  model: ConfigModel,
  prefix: string,
  name: string,
): Rewrite {
  if (!model.file) return NOT_LOADED
  const section = sectionsWithPrefix(model.sections, prefix).find(
    (candidate) => candidate.suffix === name,
  )
  if (!section) return { ok: false, error: `No se encontró “${name}”.` }
  return {
    ok: true,
    content: applyEdits(model.file.content, [
      { start: section.line_start, end: section.line_end, lines: [] },
    ]),
  }
}

/**
 * Move every leftover default down into the searches, in one write.
 *
 * Each search is written out as it actually runs (what it inherited becomes
 * its own), the schedule — wherever it was written — becomes the system's, and
 * a `[marketplace.*]` section is reduced to how to sign in to the platform. A
 * section with nothing left to say is deleted: the platform does not need it
 * to exist, and an empty header is one more thing that looks like a setting.
 */
export function migrationContent(model: ConfigModel): Rewrite {
  if (!model.file) return NOT_LOADED

  const edits: LineEdit[] = []
  const appended: string[][] = []

  for (const group of model.items) {
    const result = itemEdits(model, draftFor(model, group.name), group)
    edits.push(...result.edits)
    appended.push(...result.appended)
  }

  for (const section of model.marketplaceSections) {
    const kept: Record<string, TomlValue | undefined> = {}
    for (const [key, value] of Object.entries(section.fields ?? {})) {
      // `market_type` on its own says nothing a section named after its
      // platform did not already say, so it does not count as content.
      if (MARKETPLACE_ACCOUNT_KEYS.has(key) && key !== 'market_type') {
        kept[key] = value as TomlValue
      }
    }
    // A section for a built-in platform with no credentials in it exists only
    // because an older version needed it to; one for a platform this monitor
    // does not otherwise know keeps its header, or the searches under it would
    // point at nothing.
    const isBuiltin = BUILTIN_MARKETPLACES.some((builtin) => builtin.name === section.suffix)
    if (Object.keys(kept).length === 0 && isBuiltin) {
      edits.push({ start: section.line_start, end: section.line_end, lines: [] })
      continue
    }
    if (!isBuiltin) kept.market_type = String(kindOf(section))
    edits.push({
      start: section.line_start,
      end: section.line_end,
      lines: [...renderSection(`marketplace.${tomlKey(section.suffix)}`, kept), ''],
    })
  }

  let pendingMonitor: string[] | null = null
  if (!model.schedule) {
    // A platform's schedule has no owner once the platform sections are gone,
    // so it becomes the global one. An item's is not looked at: it is that
    // search's own schedule and `itemEdits` above just wrote it back.
    const source = model.marketplaceSections.find((section) =>
      SCHEDULE_KEYS.some((key) => section.fields?.[key] !== undefined),
    )
    const found = source ? scheduleFromFields(source.fields ?? {}) : null
    if (found) {
      const lines = monitorLines(model, scheduleToFields(found))
      if (model.monitorSection) {
        edits.push({
          start: model.monitorSection.line_start,
          end: model.monitorSection.line_end,
          lines: [...lines, ''],
        })
      } else {
        pendingMonitor = lines
      }
    }
  }

  let content = withAppended(applyEdits(model.file.content, edits), appended)
  if (pendingMonitor) content = appendSection(content, pendingMonitor)
  return { ok: true, content }
}
