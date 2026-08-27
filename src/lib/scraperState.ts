// Lecturas puras del estado que informa el scraper.
//
// The screen renders these; nothing here fetches or holds state, which is what
// lets the awkward cases be exercised directly: a log buffer that overlaps with
// the snapshot it is merged into, a search deleted while it was running, a
// configuration the scraper has not reloaded yet.

import type { AppliedChange, ChangedPair, LogRecord, Phase, ScraperSearch } from '../api/scraper'

/** How many records the console keeps. The server's own buffer holds 2000. */
export const LOG_LIMIT = 600

/**
 * Append `incoming` to `existing`, dropping repeats and the oldest overflow.
 *
 * Two sources feed the console — a snapshot of the server's buffer and the
 * socket — and they overlap: a record can arrive on the socket while the
 * snapshot that also contains it is still in flight. The server stamps every
 * record with a monotonic `id`, which is what makes the de-duplication exact
 * rather than a guess from the timestamp and the text.
 *
 * The cap is here for the same reason the server has one: a tab left open for
 * a day would otherwise grow without limit.
 */
export function mergeRecords(
  existing: LogRecord[],
  incoming: LogRecord[],
  limit = LOG_LIMIT,
): LogRecord[] {
  if (incoming.length === 0) return existing
  const seen = new Set(existing.map((record) => record.id))
  const added = incoming.filter((record) => !seen.has(record.id))
  if (added.length === 0) return existing
  const merged = [...existing, ...added]
  merged.sort((a, b) => a.id - b.id)
  return merged.length > limit ? merged.slice(merged.length - limit) : merged
}

/** The class suffix for a record's level, so CSS can colour it. */
export function levelTone(record: LogRecord): 'error' | 'warn' | 'info' | 'debug' {
  if (record.levelno >= 40) return 'error'
  if (record.levelno >= 30) return 'warn'
  if (record.levelno >= 20) return 'info'
  return 'debug'
}

export interface SearchGroup {
  item: string
  /**
   * The platforms worth showing: the ones this search actually runs on.
   *
   * A platform switched off is not a platform this search uses, so listing it
   * greyed out described the monitor's menu rather than this search -- four
   * rows for a search configured to use one. The exception is a row that is
   * running anyway, which is either a search stopped mid-pass or one deleted
   * while under way: hiding that would claim the scraper had stopped doing
   * something it is still doing.
   */
  rows: ScraperSearch[]
  /** Every platform pair the scraper holds for this item, shown or not. */
  allRows: ScraperSearch[]
  /** True while any of its platforms is being searched right now. */
  running: boolean
  /** True when at least one platform will actually run it. */
  active: boolean
}

/**
 * The searches the scraper holds, grouped by product.
 *
 * A product is what the user configured; the rows under it are the platforms
 * it runs on, which is the level everything else is true at — the query, the
 * last run, the next one.
 *
 * Insertion order is kept rather than sorted: the server already returns the
 * pairs in a stable order, and re-sorting here would make a row jump when its
 * state changed.
 */
export function groupByItem(searches: ScraperSearch[]): SearchGroup[] {
  const groups = new Map<string, ScraperSearch[]>()
  for (const search of searches) {
    const rows = groups.get(search.item)
    if (rows) rows.push(search)
    else groups.set(search.item, [search])
  }
  return [...groups.entries()].map(([item, rows]) => ({
    item,
    rows: rows.filter((row) => row.enabled || row.running),
    allRows: rows,
    // Both are asked of every row, shown or not: a search whose platforms are
    // all switched off still has to say "Desactivada" rather than vanish from
    // the screen with no explanation.
    running: rows.some((row) => row.running),
    active: rows.some((row) => row.enabled),
  }))
}

/** What one platform row of a search is actually being asked for. */
export function queryOf(row: ScraperSearch): string {
  return row.search_phrases.length > 0 ? row.search_phrases.join(', ') : row.item
}

/**
 * The price band a platform row filters on, or null when it has none.
 *
 * A price is a string in the config, not a number: it may carry a currency
 * ("300 USD"), which is why it is passed through rather than formatted.
 */
export function priceBandOf(row: ScraperSearch): string | null {
  const min = row.options.min_price
  const max = row.options.max_price
  if (min == null && max == null) return null
  if (min != null && max != null) return `${String(min)} – ${String(max)}`
  return min != null ? `desde ${String(min)}` : `hasta ${String(max)}`
}

export const PHASE_LABEL: Record<Phase, { text: string; tone: string }> = {
  starting: { text: 'Iniciando', tone: 'idle' },
  waiting_for_config: { text: 'Esperando configuración', tone: 'warn' },
  waiting_for_credentials: { text: 'Esperando credenciales', tone: 'warn' },
  idle: { text: 'En espera', tone: 'ok' },
  searching: { text: 'Ejecutando', tone: 'ok' },
  updating: { text: 'Actualizando publicaciones', tone: 'ok' },
  pausing: { text: 'Pausando', tone: 'warn' },
  paused: { text: 'Pausado', tone: 'warn' },
  error: { text: 'Error', tone: 'bad' },
}

/**
 * A phase the server may have added since this app was built still renders.
 *
 * `runState` overrides the two held-back phases, because the loop has one word
 * for them and the user has two. `pause.py` keeps a single switch, so the phase
 * is "paused" after "Detener" as much as after "Pausar" — and a pill reading
 * "Pausado" beside a bar reading "Detenido" is the interface disagreeing with
 * itself about the button that was just pressed.
 */
export function phaseLabel(
  name: string,
  runState?: string,
): { text: string; tone: string } {
  if (runState === 'stopped' && (name === 'paused' || name === 'pausing')) {
    return { text: name === 'pausing' ? 'Deteniendo' : 'Detenido', tone: 'bad' }
  }
  return PHASE_LABEL[name as Phase] ?? { text: name, tone: 'idle' }
}

/**
 * The phase in a sentence.
 *
 * The monitor's own `detail` is written in English, like the rest of its logs,
 * and often carries only a name — the item being searched, the platforms being
 * re-checked. So the sentence is built here, where the language of the screen
 * is, and the server's text is passed through only where it says something
 * this app could not have known: the config loader's complaint.
 *
 * `rows` are the searches the scraper reported. Waiting for configuration means
 * two different things — nothing configured, or everything switched off — and
 * the rows tell them apart without anyone having to read the English prose.
 */
export function phaseSentence(
  phase: { name: string; detail: string },
  rows: ScraperSearch[] = [],
): string {
  const detail = phase.detail.trim()
  switch (phase.name) {
    case 'starting':
      return 'Arrancando.'
    case 'waiting_for_config':
      return rows.length > 0
        ? 'Hay búsquedas configuradas, pero todas están desactivadas (o lo está su plataforma).'
        : 'No hay ninguna búsqueda configurada, así que no hay nada que hacer.'
    case 'waiting_for_credentials':
      return 'Falta el usuario o la contraseña de la plataforma. El navegador no se abre hasta tenerlos.'
    case 'searching':
      return detail ? `Buscando “${detail}”.` : 'Buscando.'
    case 'updating':
      return detail
        ? `Revisando publicaciones ya guardadas en ${detail}.`
        : 'Revisando publicaciones ya guardadas.'
    case 'pausing':
      // Both stops cut the search off; only one of them takes the browsers, and
      // which one is in `scraping.cancel_mode` rather than here. This phase is
      // the moment between the request and the unwinding, so it says the part
      // that is true of both.
      return 'Cortando la búsqueda en curso.'
    case 'paused':
      return 'La búsqueda que estaba en curso se cortó y no se inicia ninguna nueva.'
    case 'idle':
      return 'Esperando a la próxima ejecución programada.'
    case 'error':
      // The loader's own message, which is the whole value of this state.
      return detail || 'Algo salió mal. Revisa el registro.'
    default:
      return detail
  }
}

/** How a finished run ended, in Spanish. */
export const OUTCOME_LABEL: Record<string, string> = {
  finished: 'terminó bien',
  cancelled: 'se canceló',
  failed: 'falló',
  // Not a failure, and worth wording as the deliberate act it was: the user
  // changed this search while it ran, so finishing it would have produced
  // results for settings they had already replaced.
  superseded: 'se detuvo porque cambiaste esa búsqueda',
  // Also not a failure, and a different act: somebody pressed the button that
  // says "esta ya, pasa a la siguiente". Saying "se canceló" for it would make
  // a control that worked look like a fault.
  stopped: 'la detuviste tú',
}

/** The distinct product names in a list of pairs, in order and without repeats. */
function itemsOf(pairs: ChangedPair[]): string[] {
  return [...new Set(pairs.map((pair) => pair.item))]
}

/** `a`, `b` y `c` — the Spanish list, not a comma-joined one. */
function listOf(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

function plural(names: string[], one: string, many: string): string {
  return `${names.length === 1 ? one : many} ${listOf(names.map((name) => `“${name}”`))}`
}

/** Why a search in progress could not be allowed to finish, in Spanish. */
export const INTERRUPTED_REASON: Record<string, string> = {
  removed: 'la eliminaste',
  disabled: 'la desactivaste',
  modified: 'la modificaste',
  marketplace: 'cambiaste los ajustes de su plataforma',
}

/**
 * What the scraper just took up, in a sentence the user can act on.
 *
 * The monitor reports the change as parts — which searches were added, removed,
 * edited — and writes its own log line in English. This is the same fact in the
 * language of the screen, and it is built here rather than sent by the server
 * for exactly that reason.
 *
 * Two things it must always convey, because they are what the user is actually
 * asking after pressing save: that the change is *in use now*, not merely
 * saved, and — when it cost a search in progress — that the search stopped on
 * purpose. A monitor that silently abandons what it was doing looks broken.
 */
export function appliedSentence(applied: AppliedChange): string {
  const { change, interrupted } = applied
  const parts: string[] = []

  const added = itemsOf(change.added)
  const removed = itemsOf(change.removed)
  const enabled = itemsOf(change.enabled)
  const disabled = itemsOf(change.disabled)
  const modified = itemsOf(change.modified)

  if (added.length > 0) parts.push(plural(added, 'se agregó la búsqueda', 'se agregaron las búsquedas'))
  if (removed.length > 0) parts.push(plural(removed, 'se eliminó la búsqueda', 'se eliminaron las búsquedas'))
  if (modified.length > 0) parts.push(plural(modified, 'se modificó la búsqueda', 'se modificaron las búsquedas'))
  if (enabled.length > 0) parts.push(plural(enabled, 'se activó la búsqueda', 'se activaron las búsquedas'))
  if (disabled.length > 0) parts.push(plural(disabled, 'se desactivó la búsqueda', 'se desactivaron las búsquedas'))
  if (change.marketplaces.length > 0) {
    parts.push(`cambiaron los ajustes de ${listOf(change.marketplaces)}`)
  }
  if (change.schedule) parts.push('cambió la frecuencia de búsqueda')
  // Only when nothing else can be named: on its own it is the honest answer
  // ("something changed"), alongside a list it is noise.
  if (parts.length === 0 && change.general) parts.push('cambiaron ajustes generales')

  const what = parts.length > 0 ? `${listOf(parts)}` : 'se aplicaron los cambios'
  const head = `Configuración aplicada: ${what}. El scraper ya la está usando.`

  // What became of the search that was *running*, which is the question behind
  // the question: the user did not save in the abstract, they saved while the
  // scraper was in the middle of something.
  //
  // `live` is the ordinary case now and says the search carried on. `deferred`
  // is the honest half of it — settings that went into the URL the search is
  // already paging through cannot reach that search, however much a tick would
  // please everyone, so they are named and dated instead of being claimed.
  if (applied.live) {
    const { item, deferred } = applied.live
    const carried = `${head} La búsqueda de “${item}” siguió corriendo con los valores nuevos.`
    if (deferred.length === 0) return carried
    return `${carried} ${listOf(deferred)} ${deferred.length === 1 ? 'ya estaba' : 'ya estaban'} en la consulta que está recorriendo, así que ${deferred.length === 1 ? 'rige' : 'rigen'} desde la próxima vez que se ejecute.`
  }

  if (!interrupted) return head
  return `${head} Se detuvo la búsqueda de “${interrupted.item}” que estaba en curso (${INTERRUPTED_REASON[interrupted.reason] ?? 'cambió'}) y se pasa a la siguiente.`
}
