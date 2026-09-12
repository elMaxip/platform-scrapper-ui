// "Estado del scraper": qué está haciendo el scraper y con qué configuración.
//
// Everything on this screen comes from the monitor's own report of itself.
// That is the constraint the whole screen is built around, because the
// interesting failure is precisely the one an inferring UI cannot show: the
// user changes a maximum price, this app happily renders the new number, and
// the scraper goes on searching with the old one until it reloads.
//
// So three things are kept visibly apart:
//
//   Configuración guardada    what is on disk — what the user last saved.
//   Configuración cargada     what the scraping thread actually took up, with
//                             the version it was loaded under.
//   Estado runtime            what it is doing right now.
//
// The comparison is between two hashes of the config files, computed by the
// monitor: one of the files as they are now, one of the files as they were when
// it read them. Equal means the scraper has the change. Nothing softer than
// that is allowed to display a tick.
//
// La pantalla sigue el diseño de `design/scrapper.pen` (frame "Estado"): dos
// columnas —a la izquierda qué está haciendo, a la derecha con qué— y en cada
// panel un título, una frase y una fila de datos grandes en la condensada.

import type { ConfigState } from '../hooks/useConfig'
import type { Logs } from '../hooks/useLogs'
import type { Monitor } from '../hooks/useMonitor'
import type {
  DiskHealthReading,
  ScraperSearch,
  ScraperState,
  TemperatureReading,
} from '../api/scraper'
import type { ApiError } from '../api/client'
import { formatDateTime, formatFuture, formatPast, formatRelative } from '../lib/format'
import { NOVNC_URL } from '../lib/novnc'
import type { SearchControls } from '../hooks/useSearchControls'
import { specOf } from '../lib/platforms'
import type { PlatformKind } from '../lib/platforms'
import { hasSchedule } from '../lib/schedule'
import { TRACKED_PLATFORM } from '../lib/trackers'
import {
  OUTCOME_LABEL,
  appliedSentence,
  groupByItem,
  phaseLabel,
  phaseSentence,
  priceBandOf,
  queryOf,
} from '../lib/scraperState'
import type { SearchGroup } from '../lib/scraperState'
import {
  driveLevel,
  driveLifeSentence,
  formatCelsius,
  formatPowerOnHours,
  levelOf,
  machineSentence,
  metricsOf,
  sampleAgeSentence,
  temperatureLevel,
  temperatureRows,
} from '../lib/resources'
import { describeBackend, describeUi } from '../lib/version'
import { ConfigViewer } from './ConfigViewer'
import { LogConsole } from './LogConsole'
import { MonitorActions, MonitorNotices } from './MonitorBar'
import { ErrorState, SkeletonGrid } from './ui'

interface StatusViewProps {
  state: ScraperState | null
  status: 'loading' | 'ready' | 'error'
  error: ApiError | null
  refresh: () => Promise<void>
  monitor: Monitor
  logs: Logs
  config: ConfigState
  onOpenSearches: () => void
  /** The three buttons that steer the pass without stopping the scraper. */
  controls: SearchControls
}

// Two helpers, not one, and the split is the point.
//
// A label that has already committed to a direction must not be contradicted by
// the value under it: "Última ejecución: en 8 minutos" and "Próxima ejecución:
// hace 8 minutos" are both sentences that cannot be true, and both were on this
// screen. `ago` renders a moment that has happened and `soon` one still to come;
// each clamps to its own side. The causes are fixed in the monitor — offsets on
// the wire, and a `due_now` flag for a slot that has passed — and these are what
// makes a remaining discrepancy read as a clock being out rather than as
// nonsense.

/** A moment that has already happened, or an em dash when there is none. */
function ago(iso: string | null | undefined): string {
  return iso ? formatPast(iso) : '—'
}

/** A moment still to come, or an em dash when there is none. */
function soon(iso: string | null | undefined): string {
  return iso ? formatFuture(iso) : '—'
}

/** Whether a published moment has gone by since the state was last read. */
function passed(iso: string | null | undefined): boolean {
  if (!iso) return false
  const ms = Date.parse(iso)
  return Number.isFinite(ms) && ms <= Date.now()
}

/** "En 6 min" — a badge starts with a capital, a sentence does not. */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A hash is unreadable in full; its first characters identify it perfectly well. */
function shortVersion(version: string | null): string {
  return version ? version.slice(0, 12) : '—'
}

function platformLabel(name: string, kind: string | null): string {
  // Un seguimiento no es una plataforma incorporada y no debe serlo: aparecería
  // como algo sobre lo que se puede correr una búsqueda, que es justamente lo
  // que no es. Solo se ve aquí, como lo que está leyendo un carril la primera
  // (y única) vez que se lee la página de un seguimiento.
  if (name === TRACKED_PLATFORM) return 'Seguimiento'
  const spec = specOf((kind ?? name) as PlatformKind)
  return spec ? spec.chip : name
}

/** "una", "dos"… up to ten, so a sentence can count without a numeral. */
const COUNT_WORDS = [
  'ninguna',
  'una',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
]
function countWord(count: number): string {
  return COUNT_WORDS[count] ?? String(count)
}

/**
 * Un dato grande: etiqueta chica arriba, cifra en la condensada abajo.
 *
 * Es el componente "Dato" del diseño. El tono va en el valor, nunca en la
 * etiqueta: ámbar es "lo que viene", verde es "bajó" o "nuevo", y sin tono es
 * un número que no opina.
 */
function Dato({
  label,
  value,
  tone,
  hint,
  small,
}: {
  label: string
  value: string
  tone?: 'amber' | 'down' | 'up' | 'warn' | 'dim' | 'alert'
  hint?: string
  small?: boolean
}) {
  return (
    <div className={`dato${small ? ' dato--small' : ''}`}>
      <span className="dato__label">{label}</span>
      <span className={`dato__value num${tone ? ` dato__value--${tone}` : ''}`}>{value}</span>
      {hint && <span className="dato__hint">{hint}</span>}
    </div>
  )
}

/** Saved versus loaded: the one comparison the rest of the screen rests on. */
function ConfigSyncPanel({ state }: { state: ScraperState }) {
  const { config, scraping } = state
  const stale = config.status === 'stale'
  const unknown = config.status === 'unknown'
  // Settings the running search could not absorb. Green means the scraper has
  // confirmed the change is in its running state — never merely that the file
  // was saved — so a change that half landed says so rather than showing a tick.
  const deferred = config.applied?.live?.deferred ?? []

  return (
    <section className={`panel${stale ? ' panel--alert' : ''}`}>
      <h3 className="panel__title">Configuración en uso</h3>
      <p className="panel__text">
        Se comparan el ID del archivo guardado y el del que el scraper cargó.{' '}
        {unknown ? (
          'El scraper aún no ha cargado ninguna configuración, así que no hay con qué compararla.'
        ) : stale ? (
          <>
            Guardaste cambios{' '}
            {config.saved_at ? formatRelative(config.saved_at * 1000) : 'hace poco'}; el scraper
            todavía usa la versión anterior y{' '}
            {scraping.running
              ? 'toma la nueva sin cortar la búsqueda en curso, salvo que la hayas eliminado o desactivado.'
              : 'toma la nueva sola, en segundos.'}
          </>
        ) : (
          'Coinciden: lo que ves en Búsquedas y en Ajustes es exactamente lo que está corriendo.'
        )}
      </p>

      {/* El veredicto de la comparación de abajo, en dos palabras: los dos
          IDs coinciden o no. Sin comparar no hay veredicto, y no se finge. */}
      <div className="panel__row">
        {stale ? (
          <span className="badge badge--accent">Cambios sin cargar</span>
        ) : unknown ? (
          <span className="badge badge--muted">Sin comparar</span>
        ) : (
          <span className="badge badge--drop">Configuración sincronizada</span>
        )}
      </div>

      <div className="facts facts--split">
        <div className="fact">
          <span className="fact__label">Archivo guardado</span>
          <span className="fact__value fact__value--mono">
            {shortVersion(config.saved_version)}
          </span>
          <span className="fact__hint">
            {config.saved_at
              ? `guardada ${formatRelative(config.saved_at * 1000)}`
              : (config.error ?? 'no se pudo leer el archivo')}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Archivo que el scraper leyó</span>
          <span className="fact__value fact__value--mono">
            {shortVersion(config.loaded_version)}
          </span>
          <span className="fact__hint">
            {config.loaded_at ? `cargada ${ago(config.loaded_at)}` : 'todavía no cargó ninguna'}
          </span>
        </div>
      </div>

      {/* Which change landed, not just that the versions agree — they also
          agree on a monitor where nothing has ever been edited. This is the
          part the user who just pressed save is actually asking after. */}
      {config.applied && (
        <p className="panel__text panel__text--dim panel__text--after">
          Último cambio aplicado {ago(config.applied.at)}. {appliedSentence(config.applied)}
        </p>
      )}

      {/* The honest half of "applied immediately". Some settings went into the
          URL the running search is already paging through, and no amount of
          reloading changes a request that has been made — so they are named,
          with when they will take effect, instead of being counted as in use. */}
      {deferred.length > 0 && (
        <p className="sync sync--stale">
          <strong>Falta que se apliquen algunos ajustes de la búsqueda en curso.</strong>{' '}
          {deferred.join(', ')} {deferred.length === 1 ? 'entró' : 'entraron'} en la consulta que
          el scraper ya está recorriendo, así que {deferred.length === 1 ? 'rige' : 'rigen'} desde
          la próxima vez que se ejecute “{config.applied?.live?.item}”. El resto ya está en uso.
        </p>
      )}
    </section>
  )
}

/**
 * Qué build está corriendo, en las dos mitades.
 *
 * On this screen because the moment this is read is a deployment: a tag was
 * pushed, watchtower pulled something, and the only question is whether the
 * containers in front of you are the new ones.
 *
 * Two numbers and no verdict: the interface and the monitor are two images from
 * two repositories with two tag histories, so "they differ" is not by itself a
 * fault, and a warning that said otherwise would cry wolf on every release
 * where only one of them changed.
 */
function VersionsPanel({ monitor }: { monitor: Monitor }) {
  const ui = describeUi()
  const backend = describeBackend(monitor.version)

  return (
    <section className="panel">
      <h3 className="panel__title">Versión en ejecución</h3>
      <p className="panel__text">
        El tag de git de cada imagen. Después de publicar una versión, estos son los números que
        tienen que cambiar.
      </p>
      <div className="facts facts--split">
        <div className="fact">
          <span className="fact__label">Interfaz</span>
          <span className="fact__value fact__value--mono">{ui.label}</span>
          <span className="fact__hint">{ui.hint}</span>
        </div>
        <div className="fact">
          <span className="fact__label">Backend (monitor)</span>
          <span className="fact__value fact__value--mono">{backend.label}</span>
          <span className="fact__hint">{backend.hint}</span>
        </div>
      </div>
    </section>
  )
}

/**
 * La puerta a la pantalla del navegador del scraper.
 *
 * Only where there is something to open: `vnc_enabled` is the monitor saying it
 * runs with a screen of its own behind it, which in practice means in a
 * container. Outside one the browser is already on the desktop and a button
 * promising to show it would open a page that cannot connect to anything.
 *
 * The moment somebody needs it is not a settings moment — it is a CAPTCHA, a
 * verification code, a "was this you?" — which is why it lives on the screen
 * that shows what the scraper is doing.
 */
function BrowserViewPanel({ resources }: { resources: ScraperState['resources'] }) {
  const inventory = resources?.browsers
  const count = inventory?.count ?? 0
  // Los navegadores contados son solo los del scraper: los publican los hilos
  // que los tienen abiertos, no se deducen mirando la máquina.
  const lanes = (inventory?.detail ?? []).map((row) =>
    row.lane === 'updates'
      ? 'revisión'
      : row.lane === 'main'
        ? 'búsqueda'
        : platformLabel(row.lane, null),
  )
  return (
    <section className="panel">
      <h3 className="panel__title">Navegador del scraper</h3>
      <p className="panel__text">
        {count === 0
          ? 'Ningún navegador abierto ahora mismo; se abre al empezar la próxima búsqueda. '
          : `${capitalize(countWord(count))} ${count === 1 ? 'navegador abierto' : 'navegadores abiertos'} por los hilos del scraper: ${lanes.join(' y ')}. `}
        Se {count === 1 ? 'puede' : 'pueden'} ver en vivo y usar: sirve para resolver un CAPTCHA o
        terminar un inicio de sesión que el scraper no puede completar solo, y lo que hagas ahí
        queda en su perfil.
      </p>
      <div className="panel__row">
        <a className="btn" href={NOVNC_URL} target="_blank" rel="noreferrer">
          Ver el navegador
        </a>
      </div>
    </section>
  )
}

/**
 * La insignia de la derecha de una fila: cuándo le toca a esa búsqueda.
 *
 * Una sola respuesta por fila, en este orden: corriendo, deteniéndose, elegida
 * como siguiente, desactivada, o su próximo turno. El horario propio se lee del
 * archivo y no del scraper, porque el scraper no distingue una programación
 * heredada de una escrita — y lo que la insignia dice es de dónde sale la hora.
 */
function whenBadge(
  group: SearchGroup,
  isNext: boolean,
  stopping: boolean,
  own: boolean,
): { text: string; tone: string } {
  if (group.running && stopping) return { text: 'Deteniéndose…', tone: 'warn' }
  if (group.running) return { text: 'Corriendo ahora', tone: 'accent' }
  if (group.allRows.some((row) => row.removed)) {
    return { text: 'Eliminada — deteniéndose', tone: 'muted' }
  }
  if (isNext) return { text: 'Siguiente', tone: 'next' }
  if (!group.active) return { text: 'Desactivada', tone: 'muted' }
  const rows = group.rows.filter((row) => row.enabled)
  if (rows.some((row) => row.due_now || passed(row.next_run))) {
    return { text: 'En cuanto le toque', tone: 'next' }
  }
  const next = rows
    .map((row) => row.next_run)
    .filter((iso): iso is string => Boolean(iso))
    .sort()[0]
  if (!next) return { text: 'Sin programar', tone: 'muted' }
  const when = capitalize(soon(next))
  return { text: own ? `${when} · horario propio` : when, tone: 'next' }
}

/**
 * Una fila por búsqueda: el nombre, un chip por plataforma y cuándo le toca.
 *
 * Las tres acciones que antes eran botones ahora son gestos sobre la fila:
 *
 *   clic en la fila            → ejecutar ahora
 *   clic derecho en la fila    → establecer (o quitar) como siguiente búsqueda
 *   clic en un chip encendido  → detener la búsqueda en esa plataforma
 *   clic en "Corriendo ahora"  → detener esta búsqueda y pasar a la siguiente
 *
 * Un chip apagado no hace nada: no existe "empezar solo en esta plataforma"
 * en el monitor, y un control que no hace nada es peor que ninguno.
 */
function SearchRow({
  group,
  controls,
  own,
}: {
  group: SearchGroup
  controls: SearchControls
  own: boolean
}) {
  const isNext = controls.nextItem === group.item
  const stopping = controls.isStopping(group.item)
  const badge = whenBadge(group, isNext, stopping, own)
  const runnable = group.active && !group.running && !controls.busy

  function runNow() {
    if (runnable) void controls.runNow(group.item)
  }

  return (
    <div
      className={`runline${group.running ? ' runline--live' : ''}${isNext ? ' runline--next' : ''}${
        runnable ? ' runline--runnable' : ''
      }`}
      role="button"
      tabIndex={0}
      aria-label={`${group.item}: clic para ejecutar ahora, clic derecho para ponerla como siguiente`}
      title={
        !group.active
          ? 'Está desactivada: actívala en Búsquedas para poder ejecutarla.'
          : group.running
            ? 'Ya se está ejecutando. Clic derecho: ponerla como siguiente cuando termine.'
            : 'Clic: ejecutar ahora. Clic derecho: ' +
              (isNext
                ? 'quitarla como siguiente búsqueda.'
                : 'establecer como siguiente búsqueda.')
      }
      onClick={runNow}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          runNow()
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        if (controls.busy || !group.active) return
        void controls.chooseNext(isNext ? null : group.item)
      }}
    >
      <span className="runline__name">{group.item}</span>
      <span className="runline__platforms">
        {group.rows.length === 0 ? (
          // Every platform switched off. The row stays -- the search exists
          // and can be switched back on -- but an empty list would read as
          // "loading" rather than as an answer.
          <span className="runline__empty">No se busca en ninguna plataforma.</span>
        ) : (
          group.rows.map((row) => (
            <PlatformChip row={row} controls={controls} key={row.marketplace} />
          ))
        )}
      </span>
      {group.running && !stopping ? (
        <button
          type="button"
          className={`badge badge--${badge.tone} badge--action`}
          disabled={controls.busy}
          title="Detener esta búsqueda y pasar a la siguiente. Termina como si hubiera acabado sola; el scraper no cierra el navegador."
          onClick={(event) => {
            event.stopPropagation()
            void controls.stop(group.item)
          }}
        >
          {badge.text}
        </button>
      ) : (
        <span className={`badge badge--${badge.tone}`}>{badge.text}</span>
      )}
    </div>
  )
}

/**
 * Un chip por plataforma, encendido solo mientras el scraper busca ahí.
 *
 * Cada fila del monitor es una pareja (búsqueda, plataforma) con su propio
 * `running`, así que dos plataformas en paralelo encienden dos chips y una
 * sola, uno. El chip encendido es además el botón que la detiene.
 */
function PlatformChip({ row, controls }: { row: ScraperSearch; controls: SearchControls }) {
  const label = platformLabel(row.marketplace, row.market_type)
  const stopping = controls.isStopping(row.item, row.marketplace)
  const band = priceBandOf(row)
  const lastRun = row.last_finished_at
    ? `última ${ago(row.last_finished_at)}${
        row.last_outcome && row.last_outcome !== 'finished'
          ? ` (${OUTCOME_LABEL[row.last_outcome] ?? row.last_outcome})`
          : ''
      }${typeof row.last_found === 'number' ? `, ${row.last_found} nuevas` : ''}`
    : 'todavía no se ha ejecutado'
  const detail = [queryOf(row), band, lastRun].filter(Boolean).join(' · ')

  if (row.running) {
    return (
      <button
        type="button"
        className={`chip chip--live${stopping ? ' chip--stopping' : ''}`}
        disabled={stopping || controls.busy}
        title={
          stopping
            ? `Deteniendo en ${label}…`
            : `Buscando en ${label} · ${detail}. Clic: detener la búsqueda en esta plataforma; las demás siguen su curso.`
        }
        onClick={(event) => {
          event.stopPropagation()
          void controls.stop(row.item, row.marketplace)
        }}
      >
        <span className="chip__dot" aria-hidden="true" />
        {stopping ? `${label}…` : label}
      </button>
    )
  }
  return (
    <span className={`chip${row.enabled ? '' : ' chip--muted'}`} title={detail}>
      {label}
    </span>
  )
}

/** Las búsquedas que el proceso tiene cargadas, una fila por producto. */
function SearchesPanel({
  state,
  controls,
  config,
  onOpenSearches,
}: {
  state: ScraperState
  controls: SearchControls
  config: ConfigState
  onOpenSearches: () => void
}) {
  const groups = groupByItem(state.searches)
  const active = groups.filter((group) => group.active).length

  return (
    <section className="panel">
      <h3 className="panel__title">Búsquedas que el scraper está usando</h3>
      {groups.length === 0 ? (
        <>
          <p className="panel__text">
            <strong>No hay ninguna búsqueda configurada.</strong> El scraper permanecerá inactivo
            hasta que agregues una. No es un error: es un estado normal, y mientras tanto no abre
            el navegador ni consume recursos.
          </p>
          <div className="panel__row">
            <button type="button" className="btn btn--primary" onClick={onOpenSearches}>
              Crear una búsqueda
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="panel__text">
            {capitalize(countWord(active))} {active === 1 ? 'búsqueda activa' : 'búsquedas activas'}
            , las que el proceso tiene cargadas y no las del archivo. Cada una corre en todos los
            marketplaces salvo que diga lo contrario; las tiendas solo donde se encendieron. Una
            plataforma se enciende mientras el scraper está buscando ahí.
          </p>
          <p className="panel__text panel__text--dim">
            Clic en una fila: ejecutarla ahora. Clic derecho: ponerla como siguiente. Clic en una
            plataforma encendida: detener la búsqueda ahí.
          </p>
          {controls.message && (
            <p className="notice" role="status">
              {controls.message}
              <button type="button" className="notice__close" onClick={controls.clearMessage}>
                Cerrar
              </button>
            </p>
          )}
          <div className="runlines">
            {groups.map((group) => (
              <SearchRow
                group={group}
                controls={controls}
                own={hasSchedule(config.draftFor(group.item).schedule)}
                key={group.item}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/**
 * The review interval in words, from what the monitor resolved.
 *
 * Built from the monitor's own numbers rather than from the config file: what
 * decides the next round is the schedule the scraping thread loaded, and that
 * is behind the file for as long as it takes to reload. Saying it from the file
 * would be right most of the time and wrong exactly when it matters.
 */
function reviewCadence(schedule: ScraperState['updates']['schedule']): string {
  if (!schedule) return 'cuando el monitor lo decide'
  const every = (seconds: number | null): string => {
    if (!seconds) return ''
    if (seconds % 3600 === 0) return `${seconds / 3600} h`
    if (seconds % 60 === 0) return `${seconds / 60} min`
    return `${seconds} s`
  }
  const parts: string[] = []
  if (schedule.mode === 'fixed' || schedule.mode === 'default') {
    parts.push(`cada ${every(schedule.interval)}`)
  }
  if (schedule.mode === 'random') {
    parts.push(`cada ${every(schedule.interval)} a ${every(schedule.max_interval)}, al azar`)
  }
  if (schedule.start_at.length) parts.push(`a las ${schedule.start_at.join(', ')}`)
  parts.push(`${schedule.batch} ${schedule.batch === 1 ? 'ficha' : 'fichas'} por vez`)
  return parts.join(', ') + (schedule.default ? ' (valores por defecto del monitor)' : '')
}

/** What the scraper is set to re-check, when, and how that is going. */
function UpdatesPanel({ updates }: { updates: ScraperState['updates'] }) {
  const disabled = updates.enabled === false
  const state = disabled ? 'Deshabilitada' : updates.running ? 'Revisando ahora' : 'En espera'
  const last = updates.last

  return (
    <section className="panel">
      <h3 className="panel__title">Revisión de publicaciones existentes</h3>
      <p className="panel__text">
        Buscar y revisar son dos trabajos. La búsqueda solo mira lo nunca visto; el precio, el
        stock y las bajadas los lee la revisión, ficha por ficha,{' '}
        {reviewCadence(updates.schedule)}
        {updates.marketplaces.length > 0
          ? `, en ${updates.marketplaces.map((name) => platformLabel(name, null)).join(', ')}`
          : ''}
        .{' '}
        {disabled
          ? 'Ahora no hay ninguna plataforma habilitada donde volver a leer las publicaciones.'
          : updates.parallel
            ? 'Corre en su propio navegador, en paralelo con la búsqueda.'
            : 'Comparte el navegador con la búsqueda: se turnan.'}
      </p>

      <div className="datos">
        <Dato
          label="Estado"
          value={state}
          tone={disabled ? 'dim' : undefined}
          hint={
            updates.running
              ? updates.current
                ? `#${updates.current.listing_id} en ${updates.current.marketplace}`
                : `empezó ${ago(updates.started_at)}`
              : undefined
          }
        />
        <Dato
          label="Última revisión"
          value={ago(updates.last_run ?? last?.at)}
          hint={
            updates.last_run || last
              ? formatDateTime(updates.last_run ?? last?.at)
              : 'todavía no se ha hecho ninguna'
          }
        />
        <Dato
          label="Próxima"
          value={updates.running ? 'En curso' : capitalize(soon(updates.next_run))}
          tone="amber"
          hint={
            updates.running
              ? undefined
              : updates.next_run
                ? formatDateTime(updates.next_run)
                : 'todavía no hay ninguna programada'
          }
        />
        <Dato
          label="En cola"
          value={updates.pending === null ? '—' : String(updates.pending)}
          hint={
            updates.pending === null ? 'todavía no se ha armado la cola' : 'esperando su revisión'
          }
        />
        {last && (
          <Dato
            label="Actualizadas"
            value={String(last.updated)}
            tone={last.updated > 0 ? 'down' : undefined}
            hint={`en la última tanda: revisó ${last.checked}, eliminó ${last.removed}${
              last.skipped > 0 ? `, saltó ${last.skipped}` : ''
            }`}
          />
        )}
      </div>

      {updates.interval ? (
        <p className="panel__text panel__text--dim panel__text--after">
          No se vuelve a abrir una publicación antes de {Math.round(updates.interval / 3600)} h
          desde la última vez que se miró.
        </p>
      ) : null}
    </section>
  )
}

/**
 * Los recursos del equipo donde corre el scraper.
 *
 * Del equipo, no del navegador que está mirando esto: son dos máquinas
 * distintas en cuanto alguien abre la interfaz desde el teléfono, y la que
 * importa es la que tiene los Chromium abiertos.
 *
 * Los números salen de un muestreo que el backend hace en su propio hilo, así
 * que abrir esta pantalla no mide nada — se lee la última muestra. Y una
 * lectura que no se pudo tomar dice “No disponible” con su motivo: un 0% en una
 * GPU que no existe se lee como una GPU ociosa, que es peor que no poner nada.
 */
/**
 * Los recursos de la máquina que corre el scraper.
 *
 * Va a todo el ancho, debajo de las dos columnas, y no en la lateral: son seis
 * lecturas con barra más las temperaturas, el desgaste de los discos y el
 * nombre del equipo, y apiladas en 420 px hacían una columna de casi mil
 * píxeles al lado de tres paneles de doscientos — media pantalla vacía a la
 * izquierda. En una fila entera las lecturas van de a tres y los tres
 * detalles de abajo, uno por columna, ocupan lo que antes se sobraba.
 */
function ResourcesPanel({ resources }: { resources: ScraperState['resources'] }) {
  // Un monitor anterior a esto no manda la clave. No es un error ni un estado
  // que valga la pena dibujar: simplemente no hay panel.
  if (!resources) return null
  const metrics = metricsOf(resources)
  const machine = machineSentence(resources.machine)

  return (
    <section className="panel panel--wide">
      <h3 className="panel__title">Recursos del equipo</h3>
      <p className="panel__text">
        {capitalize(sampleAgeSentence(resources))}, de la máquina que corre el scraper y no de
        este navegador.{machine ? ` ${machine}` : ''}
      </p>

      <div className="meters meters--grid">
        {metrics.map((metric) => {
          const level = metric.available ? levelOf(metric.percent) : 'ok'
          return (
            <div className="meter-row" key={metric.label}>
              <div className="meter-row__head">
                <span className="meter-row__label">{metric.label}</span>
                <span
                  className={`meter-row__value num${
                    !metric.available
                      ? ' meter-row__value--dim'
                      : level !== 'ok'
                        ? ` meter-row__value--${level}`
                        : ''
                  }`}
                >
                  {metric.value}
                </span>
              </div>
              {metric.percent !== null || !metric.available ? (
                <span
                  className={`meter meter--${level}`}
                  role="img"
                  aria-label={`${metric.label}: ${metric.value}`}
                >
                  {metric.percent !== null && (
                    <span
                      className="meter__fill"
                      style={{ width: `${Math.min(100, Math.max(0, metric.percent))}%` }}
                    />
                  )}
                </span>
              ) : null}
              <span className="meter-row__hint">{metric.hint}</span>
            </div>
          )
        })}
      </div>

      <div className="resource-details">
        <div className="resource-details__cell">
          <span className="resource-details__title">Temperaturas</span>
          <TemperaturesBlock reading={resources.temperatures} />
        </div>
        <div className="resource-details__cell">
          <span className="resource-details__title">Vida útil del almacenamiento</span>
          <DriveHealthBlock reading={resources.disk_health} />
        </div>
        {resources.host && (
          <div className="resource-details__cell">
            <span className="resource-details__title">Equipo</span>
            <p className="panel__text panel__text--dim resource-details__text">
              {resources.host}
              {resources.platform ? ` · ${resources.platform}` : ''}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * Las temperaturas que el hardware quiso informar.
 *
 * Solo las que existen: hace falta que el kernel tenga cargados los módulos
 * (`coretemp`, `k10temp`, `nvme`…), y una máquina sin ellos no expone nada. Eso
 * es un hecho sobre esa máquina, no una falla, así que se dice y no se rellena.
 *
 * El color sale de los umbrales que informó el **driver**, nunca de números
 * elegidos acá: 85 °C es rutina en una GPU y una emergencia en un SSD, así que
 * un umbral inventado pintaría de rojo cosas que están bien. Sin umbral, sin
 * color.
 */
function TemperaturesBlock({ reading }: { reading: TemperatureReading | undefined }) {
  const rows = temperatureRows(reading)
  if (!rows.length) {
    return (
      <p className="panel__text panel__text--dim resource-details__text">
        Sin temperaturas: {reading?.reason ?? 'no disponibles'}.
      </p>
    )
  }
  return (
    <div className="datos datos--tight">
      {rows.map((row) => {
        const level = temperatureLevel(row.sensors[0])
        return (
          <Dato
            key={row.component}
            small
            label={row.component}
            value={formatCelsius(row.hottest)}
            tone={level === 'ok' ? undefined : level}
            hint={
              row.sensors.length > 1
                ? row.sensors
                    .map((sensor) => `${sensor.label} ${formatCelsius(sensor.celsius)}`)
                    .join(' · ')
                : undefined
            }
          />
        )
      })}
    </div>
  )
}

/**
 * El desgaste de los discos, cuando el contenedor puede preguntárselo.
 *
 * Casi siempre ausente, y a propósito: leer el log SMART necesita acceso crudo
 * al disco, que el compose deja comentado para que sea una decisión y no un
 * efecto secundario. El motivo se muestra tal cual porque dice exactamente qué
 * habría que hacer.
 */
function DriveHealthBlock({ reading }: { reading: DiskHealthReading | undefined }) {
  if (!reading?.available || !reading.drives?.length) {
    return (
      <p className="panel__text panel__text--dim resource-details__text">
        {capitalize(reading?.reason ?? 'no disponible')}.
      </p>
    )
  }
  return (
    <div className="meters">
      {reading.drives.map((drive) => {
        const level = driveLevel(drive)
        return (
          <div className="meter-row" key={drive.device}>
            <div className="meter-row__head">
              <span className="meter-row__label">{drive.model || drive.device}</span>
              <span
                className={`meter-row__value num${level !== 'ok' ? ` meter-row__value--${level}` : ''}`}
              >
                {driveLifeSentence(drive)}
              </span>
            </div>
            {drive.life_used !== null && (
              <span
                className={`meter meter--${level}`}
                role="img"
                aria-label={`${drive.model}: ${driveLifeSentence(drive)}`}
              >
                <span
                  className="meter__fill"
                  style={{ width: `${Math.min(100, Math.max(0, drive.life_used))}%` }}
                />
              </span>
            )}
            <span className="meter-row__hint">
              {[
                drive.passed === null
                  ? 'sin veredicto SMART'
                  : drive.passed
                    ? 'SMART correcto'
                    : 'SMART en fallo',
                drive.spare_available !== null
                  ? `repuesto ${Math.round(drive.spare_available)}%`
                  : '',
                formatPowerOnHours(drive.power_on_hours) !== '—'
                  ? `${formatPowerOnHours(drive.power_on_hours)} encendido`
                  : '',
                drive.celsius !== null ? formatCelsius(drive.celsius) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Lo que el scraper hace en paralelo, un proceso por carril. */
function LanesPanel({ lanes }: { lanes: NonNullable<ScraperState['scraping']['lanes']> }) {
  return (
    <section className="panel">
      <h3 className="panel__title">Procesos en paralelo</h3>
      <p className="panel__text">
        {capitalize(countWord(lanes.length))} cosas a la vez, cada una con su propio navegador y
        su propio perfil. Ninguna espera a la otra: si una falla o termina, el resto sigue.
      </p>
      <ul className="lanes">
        {lanes.map((lane) => (
          <li className="lane" key={lane.lane}>
            <span className="lane__name">
              {lane.marketplace === 'updates'
                ? 'Revisión de publicaciones guardadas'
                : lane.item || 'Búsqueda'}
            </span>
            <span className="lane__facts">
              <span>
                {lane.marketplace === 'updates'
                  ? 'todas las plataformas'
                  : platformLabel(lane.marketplace, null)}
              </span>
              <span className="lane__since">empezó {ago(lane.started_at)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Qué está haciendo ahora, en una frase y cuatro datos. */
function OverviewPanel({ state }: { state: ScraperState }) {
  const phase = phaseLabel(state.phase.name, state.run_state)
  const last = state.scraping.last
  // La próxima búsqueda programada: la más cercana entre las que van a correr.
  // Si ya está corriendo algo, eso es "ahora" y no hay que sumar.
  const waiting = state.searches.filter((row) => row.enabled && !row.running)
  const next = waiting
    .map((row) => row.next_run)
    .filter((iso): iso is string => Boolean(iso))
    .sort()[0]
  const due = waiting.some((row) => row.due_now || passed(row.next_run))

  return (
    <section className="panel">
      <h3 className="panel__title">Estado general</h3>
      <p className="panel__text">
        {phaseSentence(state.phase, state.searches)} En este estado desde{' '}
        {ago(state.phase.since)}
        {state.phase.since ? ` (${formatDateTime(state.phase.since)})` : ''}.
      </p>
      <div className="datos">
        <Dato
          label="Fase"
          value={phase.text}
          tone={phase.tone === 'bad' ? 'up' : phase.tone === 'warn' ? 'warn' : undefined}
        />
        <Dato
          label="Última ejecución"
          value={ago(last?.finished_at)}
          hint={
            last
              ? `${last.marketplace === 'updates' ? 'revisión de publicaciones' : last.item || 'búsqueda'} · ${OUTCOME_LABEL[last.outcome] ?? last.outcome}`
              : 'todavía no ha terminado ninguna'
          }
        />
        <Dato
          label="Próxima búsqueda"
          value={
            state.active_count > 0
              ? 'En curso'
              : due
                ? 'En cuanto toque'
                : next
                  ? capitalize(soon(next))
                  : '—'
          }
          tone="amber"
          hint={
            state.active_count > 0
              ? `${state.active_count} ejecutándose ahora`
              : next
                ? formatDateTime(next)
                : 'sin programar'
          }
        />
        <Dato
          label="Búsquedas activas"
          value={String(state.search_count)}
          hint={
            state.active_count > 0
              ? `${state.active_count} ejecutándose ahora`
              : 'ninguna ejecutándose ahora'
          }
        />
      </div>
    </section>
  )
}

export function StatusView({
  state,
  status,
  error,
  refresh,
  monitor,
  logs,
  config,
  onOpenSearches,
  controls,
}: StatusViewProps) {
  if (status === 'error' && error) {
    return <ErrorState error={error} onRetry={() => void refresh()} />
  }
  if (status === 'loading' || !state) return <SkeletonGrid count={2} />

  const lanes = state.scraping.lanes ?? []

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <h2 className="page-head__title">Estado del scraper</h2>
          <p className="page-head__sub">
            Lo que el monitor informa de sí mismo. Los recursos son de la máquina que corre el
            scraper, no de este navegador.
          </p>
        </div>
        <div className="page-head__tools">
          <MonitorActions monitor={monitor} config={config} />
        </div>
      </header>

      <MonitorNotices monitor={monitor} />

      {/* Dos columnas: a la izquierda qué está haciendo, a la derecha con qué
          (configuración, navegador, versión). Los recursos van debajo, a todo
          el ancho —son demasiadas lecturas para una columna de 420 px—, y el
          registro al final, también entero, porque una línea de log necesita
          el ancho completo; los errores recientes se abren desde él, bajo
          demanda, para que esta página no crezca con cada traza. */}
      <div className="status-grid">
        <div className="status-grid__main">
          <OverviewPanel state={state} />
          <SearchesPanel
            state={state}
            controls={controls}
            config={config}
            onOpenSearches={onOpenSearches}
          />
          <UpdatesPanel updates={state.updates} />
          {lanes.length > 1 && <LanesPanel lanes={lanes} />}
        </div>

        <div className="status-grid__side">
          <ConfigSyncPanel state={state} />
          {monitor.vncEnabled && <BrowserViewPanel resources={state.resources} />}
          <VersionsPanel monitor={monitor} />
        </div>
      </div>

      <ResourcesPanel resources={state.resources} />

      <LogConsole logs={logs} />

      <ConfigViewer
        saved={config.file?.content ?? null}
        savedPath={state.config.files[state.config.files.length - 1] ?? null}
        loaded={state.config.effective}
        stale={state.config.status === 'stale'}
      />
    </>
  )
}
