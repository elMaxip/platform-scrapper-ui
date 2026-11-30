// Qué cambió en Ajustes desde la última vez que se leyó el archivo, y cómo se
// escribe.
//
// Ajustes guardaba cada interruptor apenas se tocaba. Eso hacía que un clic
// equivocado ya estuviera en el archivo —y en el scraper— antes de poder
// arrepentirse, y que cambiar tres cosas fueran tres recargas del monitor. Ahora
// lo que se edita en la página es un borrador, y esto es la comparación que lo
// convierte en lo que dice la barra de guardado: cuántos cambios, cuáles (con
// su antes → después), en qué pestaña está cada uno y qué campo marcar.
//
// Las listas que se editan en un modal (usuarios, regiones, patrones,
// servicios de IA) no están acá: se guardan en su propio modal, que es donde
// se decide si lo escrito vale.

import type { AlertsDraft } from './alerts'
import { alertsContent, liveEditsContent, parallelMarketplacesContent, scheduleContent, updatesContent } from './configModel'
import type { ConfigModel, Rewrite } from './configModel'
import type { LiveEditsDraft } from './liveEdits'
import type { ReviewDraft } from './reviewSchedule'
import { defaultReview, validateReview } from './reviewSchedule'
import type { ScheduleDraft } from './schedule'
import { defaultSchedule, intervalText, validateSchedule } from './schedule'
import type { UpdatesDraft } from './updates'
import { validateUpdates } from './updates'

/** Todo lo que la página de Ajustes edita en línea. */
export interface SettingsDraft {
  schedule: ScheduleDraft
  updates: UpdatesDraft
  review: ReviewDraft
  liveEdits: LiveEditsDraft
  parallelMarketplaces: boolean
  alerts: AlertsDraft
}

/**
 * Una escritura al archivo. `updates` lleva también `review`, porque
 * `updatesContent` las escribe juntas: son un mismo formulario.
 */
export type SettingsPart = 'schedule' | 'updates' | 'liveEdits' | 'parallelMarketplaces' | 'alerts'

/** La pestaña en la que vive cada parte, para que un chip lleve a ella. */
export type SettingsTab = 'schedule' | 'alerts'

export interface SettingChange {
  /** `schedule.interval`, `alerts.notifyNew`…: qué campo marcar. */
  key: string
  part: SettingsPart
  tab: SettingsTab
  /** Lo que dice el chip: "Programación: intervalo 30m → 20m". */
  summary: string
  /** Lo que va bajo el campo: "Antes: 30m". */
  note: string
}

/**
 * El orden en que se escriben las partes. Fijo, para que dos guardados con los
 * mismos cambios hagan exactamente lo mismo, y con la programación primero: es
 * la única que toca otras secciones además de `[monitor]`.
 */
export const PART_ORDER: SettingsPart[] = [
  'schedule',
  'updates',
  'liveEdits',
  'parallelMarketplaces',
  'alerts',
]

/** Para decir qué alcanzó a guardarse cuando una escritura a medio camino falla. */
export const PART_LABELS: Record<SettingsPart, string> = {
  schedule: 'programación',
  updates: 'revisión de publicaciones',
  liveEdits: 'cambios con el scraper trabajando',
  parallelMarketplaces: 'rendimiento',
  alerts: 'avisos',
}

const TAB_OF: Record<SettingsPart, SettingsTab> = {
  schedule: 'schedule',
  updates: 'schedule',
  liveEdits: 'schedule',
  parallelMarketplaces: 'schedule',
  alerts: 'alerts',
}

/**
 * El borrador tal como lo dice el archivo.
 *
 * Sin programación escrita, la del monitor por defecto: es lo que el
 * formulario muestra, así que es contra lo que se compara lo que se escriba.
 */
export function settingsFromModel(
  model: Pick<ConfigModel, 'schedule' | 'updates' | 'review' | 'liveEdits' | 'parallelMarketplaces' | 'alerts'>,
): SettingsDraft {
  return {
    schedule: model.schedule ?? defaultSchedule(),
    updates: model.updates,
    review: model.review ?? defaultReview(),
    liveEdits: model.liveEdits,
    parallelMarketplaces: model.parallelMarketplaces,
    alerts: model.alerts,
  }
}

interface Intervals {
  mode: ScheduleDraft['mode']
  interval: string
  maxInterval: string
  start_at: string[]
}

/**
 * Los tres campos como se ven en pantalla. Se comparan así y no por el
 * borrador crudo: un intervalo fijo puede traer cualquier cosa en
 * `maxInterval` (el archivo escribe el mismo valor en las dos claves) y eso no
 * es un cambio, el formulario ni siquiera lo muestra.
 */
function visible(draft: Intervals) {
  return {
    interval: draft.mode === 'off' ? '' : draft.interval.trim(),
    maxInterval: draft.mode === 'random' ? draft.maxInterval.trim() : '',
    start_at: draft.start_at.map((entry) => entry.trim()).filter(Boolean).join(', '),
  }
}

const shown = (value: string) => (value ? value : 'vacío')
const interval = (value: string) => shown(intervalText(value))
const onOff = (on: boolean) => (on ? 'encendido' : 'apagado')

function intervalChanges(
  part: SettingsPart,
  prefix: string,
  section: string,
  labels: [string, string, string],
  before: Intervals,
  after: Intervals,
): SettingChange[] {
  const was = visible(before)
  const now = visible(after)
  const out: SettingChange[] = []
  const fields = [
    ['interval', labels[0], interval],
    ['maxInterval', labels[1], interval],
    ['start_at', labels[2], shown],
  ] as const
  for (const [field, label, say] of fields) {
    if (was[field] === now[field]) continue
    out.push({
      key: `${prefix}.${field}`,
      part,
      tab: TAB_OF[part],
      summary: `${section}: ${label} ${say(was[field])} → ${say(now[field])}`,
      note: `Antes: ${say(was[field])}`,
    })
  }
  return out
}

function change(
  part: SettingsPart,
  key: string,
  summary: string,
  note: string,
): SettingChange {
  return { key, part, tab: TAB_OF[part], summary, note }
}

const words = (value: number | null) =>
  value === null ? 'completa' : `${value} ${value === 1 ? 'palabra' : 'palabras'}`

/**
 * Cada diferencia entre lo que dice el archivo y lo que hay en la página, en
 * el orden en que la página hace las preguntas.
 */
export function settingsChanges(before: SettingsDraft, after: SettingsDraft): SettingChange[] {
  const out: SettingChange[] = [
    ...intervalChanges(
      'schedule',
      'schedule',
      'Programación',
      ['cada', 'máximo', 'a las'],
      before.schedule,
      after.schedule,
    ),
    ...intervalChanges(
      'updates',
      'review',
      'Revisión',
      ['cada', 'máximo', 'a las'],
      before.review,
      after.review,
    ),
  ]

  if (before.review.batch.trim() !== after.review.batch.trim()) {
    out.push(
      change(
        'updates',
        'review.batch',
        `Revisión: fichas por vez ${shown(before.review.batch.trim())} → ${shown(after.review.batch.trim())}`,
        `Antes: ${shown(before.review.batch.trim())}`,
      ),
    )
  }
  const recheck = [before.updates.recheckInterval.trim(), after.updates.recheckInterval.trim()]
  if (recheck[0] !== recheck[1]) {
    out.push(
      change(
        'updates',
        'updates.recheckInterval',
        `Revisión: no reabrir antes de ${interval(recheck[0])} → ${interval(recheck[1])}`,
        `Antes: ${interval(recheck[0])}`,
      ),
    )
  }
  if (before.updates.parallel !== after.updates.parallel) {
    out.push(
      change(
        'updates',
        'updates.parallel',
        `Revisión: en paralelo ${onOff(after.updates.parallel)}`,
        `Antes: ${onOff(before.updates.parallel)}`,
      ),
    )
  }

  if (before.liveEdits.applyWhileRunning !== after.liveEdits.applyWhileRunning) {
    const say = (on: boolean) => (on ? 'aplicar y continuar' : 'cortarla')
    out.push(
      change(
        'liveEdits',
        'liveEdits.applyWhileRunning',
        `Al modificar en ejecución: ${say(before.liveEdits.applyWhileRunning)} → ${say(after.liveEdits.applyWhileRunning)}`,
        `Antes: ${say(before.liveEdits.applyWhileRunning)}`,
      ),
    )
  }
  if (before.liveEdits.onDeleteRunning !== after.liveEdits.onDeleteRunning) {
    const say = (value: LiveEditsDraft['onDeleteRunning']) =>
      value === 'stop' ? 'terminarla' : 'dejar que termine'
    out.push(
      change(
        'liveEdits',
        'liveEdits.onDeleteRunning',
        `Al eliminar en ejecución: ${say(before.liveEdits.onDeleteRunning)} → ${say(after.liveEdits.onDeleteRunning)}`,
        `Antes: ${say(before.liveEdits.onDeleteRunning)}`,
      ),
    )
  }
  if (before.parallelMarketplaces !== after.parallelMarketplaces) {
    out.push(
      change(
        'parallelMarketplaces',
        'parallelMarketplaces',
        `Rendimiento: plataformas en paralelo ${onOff(after.parallelMarketplaces)}`,
        `Antes: ${onOff(before.parallelMarketplaces)}`,
      ),
    )
  }

  const reasons = [
    ['notifyNew', 'publicaciones nuevas'],
    ['notifyPriceDrop', 'bajadas de precio'],
    ['notifyTopListing', 'nuevo más barato'],
  ] as const
  for (const [field, label] of reasons) {
    if (before.alerts[field] === after.alerts[field]) continue
    out.push(
      change(
        'alerts',
        `alerts.${field}`,
        `Avisos: ${label} ${onOff(after.alerts[field])}`,
        `Antes: ${onOff(before.alerts[field])}`,
      ),
    )
  }
  if (before.alerts.immediate !== after.alerts.immediate) {
    const say = (now: boolean) => (now ? 'apenas se encuentra' : 'al final de la búsqueda')
    out.push(
      change(
        'alerts',
        'alerts.immediate',
        `Envío: ${say(before.alerts.immediate)} → ${say(after.alerts.immediate)}`,
        `Antes: ${say(before.alerts.immediate)}`,
      ),
    )
  }
  if (before.alerts.descriptionWords !== after.alerts.descriptionWords) {
    out.push(
      change(
        'alerts',
        'alerts.descriptionWords',
        `Envío: descripción ${words(before.alerts.descriptionWords)} → ${words(after.alerts.descriptionWords)}`,
        `Antes: ${words(before.alerts.descriptionWords)}`,
      ),
    )
  }
  return out
}

/** Las partes con algún cambio, en el orden en que se escriben. */
export function changedParts(changes: SettingChange[]): SettingsPart[] {
  const touched = new Set(changes.map((entry) => entry.part))
  return PART_ORDER.filter((part) => touched.has(part))
}

/**
 * El primer problema de lo que se va a escribir, o null.
 *
 * Solo de las partes que cambiaron: una programación que el archivo ya traía
 * rara no debería impedir guardar un interruptor de avisos.
 */
export function validateSettings(draft: SettingsDraft, parts: SettingsPart[]): string | null {
  for (const part of parts) {
    const problem =
      part === 'schedule'
        ? validateSchedule(draft.schedule)
        : part === 'updates'
          ? (validateUpdates(draft.updates) ?? validateReview(draft.review))
          : null
    if (problem) return problem
  }
  return null
}

/**
 * Una reescritura por parte, cada una sobre el modelo que le toque.
 *
 * Funciones y no textos: cada parte se empalma sobre los rangos de línea que
 * escaneó el servidor, y esos rangos cambian con cada escritura. Calcular las
 * cinco contra el mismo modelo dejaría la segunda pisando líneas que la
 * primera ya movió; quien las ejecuta les pasa el archivo releído.
 */
export function settingsSteps(
  draft: SettingsDraft,
  parts: SettingsPart[],
): Array<(model: ConfigModel) => Rewrite> {
  return parts.map((part) => {
    switch (part) {
      case 'schedule':
        return (model: ConfigModel) => scheduleContent(model, draft.schedule)
      case 'updates':
        return (model: ConfigModel) => updatesContent(model, draft.updates, draft.review)
      case 'liveEdits':
        return (model: ConfigModel) => liveEditsContent(model, draft.liveEdits)
      case 'parallelMarketplaces':
        return (model: ConfigModel) => parallelMarketplacesContent(model, draft.parallelMarketplaces)
      case 'alerts':
        return (model: ConfigModel) => alertsContent(model, draft.alerts)
    }
  })
}

/** Por clave de campo, para las marcas. */
export function settingsChangeIndex(changes: SettingChange[]): Map<string, SettingChange> {
  return new Map(changes.map((entry) => [entry.key, entry]))
}
