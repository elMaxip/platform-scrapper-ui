// "Estado del scraper": qué está haciendo el scraper, su registro y su equipo.
//
// Everything on this screen comes from the monitor's own report of itself.
// That is the constraint the whole screen is built around, because the
// interesting failure is precisely the one an inferring UI cannot show: the
// user changes a maximum price, this app happily renders the new number, and
// the scraper goes on searching with the old one until it reloads. So the one
// comparison that matters — saved versus loaded, by the monitor's own hashes —
// surfaces as a banner when they differ, and says nothing when they agree.
//
// La pantalla sigue el diseño «Estado»: tres pestañas, Actividad, Registro y
// Equipo, y en cada una solo lo que el diseño dibuja. Antes había una cuarta
// (la comparación completa y el visor del archivo) y párrafos que explicaban
// cada panel; se fueron porque la pregunta que trae a alguien acá es "¿qué
// está haciendo?", y cada frase de más empujaba la respuesta hacia abajo.

import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { SessionInfo } from '../api/config'
import { fetchSessions } from '../api/config'
import type { ConfigState } from '../hooks/useConfig'
import type { Logs } from '../hooks/useLogs'
import type { Monitor } from '../hooks/useMonitor'
import type { ScraperSearch, ScraperState } from '../api/scraper'
import type { ApiError } from '../api/client'
import { formatFuture, formatPast } from '../lib/format'
import { NOVNC_URL } from '../lib/novnc'
import type { SearchControls } from '../hooks/useSearchControls'
import { specOf } from '../lib/platforms'
import type { PlatformKind } from '../lib/platforms'
import { TRACKED_PLATFORM } from '../lib/trackers'
import { OUTCOME_LABEL, groupByItem, phaseLabel, priceBandOf, queryOf } from '../lib/scraperState'
import type { SearchGroup } from '../lib/scraperState'
import { formatCelsius, gpuMetric, levelOf, sampleAgeSentence } from '../lib/resources'
import type { Level } from '../lib/resources'
import {
  cpuTemperature,
  lastRunOf,
  machineShort,
  newCount,
  nowChip,
  reviewProgress,
  ringGeometry,
  ringsOf,
  sessionLabel,
} from '../lib/statusView'
import type { Ring } from '../lib/statusView'
import { describeBackend, describeUi } from '../lib/version'
import { Icon } from './icons'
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


/**
 * Una cifra: etiqueta chica gris arriba, valor abajo. El "Dato" del diseño.
 *
 * El tono va en el valor, nunca en la etiqueta: azul es "lo que viene después"
 * y sin tono es un número que no opina.
 */
function Stat({ label, value, tone }: { label: string; value: string; tone?: 'next' | 'dim' }) {
  return (
    <div className="stat">
      <span className="stat__label">{label}</span>
      <span className={`stat__value num${tone ? ` stat__value--${tone}` : ''}`}>{value}</span>
    </div>
  )
}

/**
 * La franja de Actividad: hay un cambio guardado que el scraper todavía no usa.
 *
 * Solo aparece cuando hay algo que decir — una franja amarilla siempre presente
 * dejaría de leerse el segundo día. Los dos IDs van al lado porque son la
 * prueba: el aviso no lo deduce esta app, lo dicen los hashes del monitor.
 */
function SyncBanner({ state }: { state: ScraperState }) {
  const { config, scraping } = state
  if (config.status !== 'stale') return null
  return (
    <div className="sync-banner" role="status">
      <span className="sync-banner__dot" aria-hidden="true" />
      <span className="sync-banner__text">
        <strong>Cambios guardados sin cargar.</strong>{' '}
        <span className="sync-banner__muted">
          {scraping.running ? 'Entran al terminar esta búsqueda.' : 'Los toma en segundos.'}
        </span>
      </span>
      <span className="sync-banner__ids mono">
        usa {shortVersion(config.loaded_version)}, guardado{' '}
        <span className="sync-banner__saved">{shortVersion(config.saved_version)}</span>
      </span>
    </div>
  )
}

/**
 * La insignia de la derecha de una fila: cuándo le toca a esa búsqueda. El tono `time` es una
 * hora a secas y se dibuja como texto, no como insignia.
 *
 * Una sola respuesta por fila, en este orden: corriendo, deteniéndose, elegida
 * como siguiente, desactivada, o su próximo turno.
 */
function whenBadge(
  group: SearchGroup,
  isNext: boolean,
  stopping: boolean,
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
  // Una hora programada no es una noticia: va en texto tenue, no en insignia.
  return { text: when, tone: 'time' }
}

/**
 * Una fila por búsqueda: el nombre con su última pasada, un chip por
 * plataforma y cuándo le toca.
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
function SearchRow({ group, controls }: { group: SearchGroup; controls: SearchControls }) {
  const isNext = controls.nextItem === group.item
  const stopping = controls.isStopping(group.item)
  const badge = whenBadge(group, isNext, stopping)
  const runnable = group.active && !group.running && !controls.busy
  const last = lastRunOf(group.rows)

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
      <span className="runline__main">
        <span className="runline__name">{group.item}</span>
        <span className="runline__sub">
          {last.at
            ? `Última: ${ago(last.at)}${last.found === null ? '' : `, ${newCount(last.found)}`}`
            : 'Todavía no se ha ejecutado'}
        </span>
      </span>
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
      <span className="runline__when">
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
            <Icon name="stop" size={12} />
            {badge.text}
          </button>
        ) : badge.tone === 'time' ? (
          <span className="runline__time num">{badge.text}</span>
        ) : (
          <span className={`badge badge--${badge.tone}`}>{badge.text}</span>
        )}
      </span>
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
  onOpenSearches,
}: {
  state: ScraperState
  controls: SearchControls
  onOpenSearches: () => void
}) {
  const groups = groupByItem(state.searches)
  const running = groups.filter((group) => group.running).length
  const count = `${groups.length} ${groups.length === 1 ? 'búsqueda' : 'búsquedas'}`

  return (
    <section className="panel panel--flush">
      <div className="flush-head">
        <div>
          {groups.length > 0 && (
            <span className="panel__over">
              {running > 0 ? `${count}, ${running} corriendo` : count}
            </span>
          )}
          <h3 className="panel__title">Búsquedas que el scraper está usando</h3>
        </div>
        {groups.length > 0 && (
          <span className="flush-head__hint">Clic: ejecutar ahora. Clic derecho: la siguiente.</span>
        )}
      </div>
      {groups.length === 0 ? (
        <div className="flush-body">
          <p className="panel__text">No hay ninguna búsqueda configurada.</p>
          <div className="panel__row">
            <button type="button" className="btn btn--primary" onClick={onOpenSearches}>
              <Icon name="plus" size={16} />
              Crear una búsqueda
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* La respuesta a un clic (ejecutar, detener, elegir la siguiente):
              sin ella un gesto sobre la fila no tendría eco. */}
          {controls.message && (
            <div className="flush-body flush-body--tight">
              <p className="notice" role="status">
                {controls.message}
                <button type="button" className="notice__close" onClick={controls.clearMessage}>
                  Cerrar
                </button>
              </p>
            </div>
          )}
          <div className="runlines">
            {groups.map((group) => (
              <SearchRow group={group} controls={controls} key={group.item} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

/**
 * La revisión de publicaciones guardadas: la barra del diseño y tres cifras.
 *
 * Es la única barra de progreso de la pantalla, y está acá y no en el panel de
 * la búsqueda a propósito: una búsqueda en Facebook o Mercado Libre no sabe
 * cuántas páginas tiene hasta llegar a la última, así que su barra tendría un
 * total inventado. Una ronda de revisión sí sabe su tamaño desde que arma la
 * cola, y el monitor lo informa en `updates.progress`. Sin ronda en curso la
 * pista queda vacía en vez de desaparecer, para que el panel no salte.
 */
function UpdatesPanel({ updates }: { updates: ScraperState['updates'] }) {
  const progress = reviewProgress(updates)
  const disabled = updates.enabled === false
  return (
    <section className="panel review">
      <h3 className="panel__title">Revisión de publicaciones</h3>
      <div className="review__track">
        <div
          className="hatch progress"
          role="progressbar"
          aria-label="Avance de la revisión"
          aria-valuemin={0}
          aria-valuemax={progress?.total ?? 0}
          aria-valuenow={progress?.done ?? 0}
        >
          {progress && <div className="progress__fill" style={{ width: `${progress.percent}%` }} />}
        </div>
        <div className="review__line">
          {progress ? (
            <>
              <span>
                <b>Ficha {progress.done}</b> de {progress.total}
              </span>
              {updates.started_at && <span>Empezó {ago(updates.started_at)}</span>}
            </>
          ) : (
            <span>{updates.running ? 'Revisando' : 'Sin revisión en curso'}</span>
          )}
        </div>
      </div>
      <div className="stats-row">
        <Stat label="Última revisión" value={ago(updates.last_run ?? updates.last?.at)} />
        <Stat
          label="Próxima"
          value={
            disabled
              ? 'Deshabilitada'
              : updates.running
                ? 'En curso'
                : capitalize(soon(updates.next_run))
          }
        />
        <Stat label="En cola" value={updates.pending === null ? '—' : String(updates.pending)} />
      </div>
    </section>
  )
}

/**
 * Qué está haciendo ahora: el panel destacado de Actividad.
 *
 * Se enciende (borde tibio y cuadrícula) solo mientras algo corre de verdad,
 * según las filas que el monitor marca `running`: un panel destacado sobre un
 * scraper parado anunciaría actividad que no hay. El botón del recorte detiene
 * la búsqueda en curso, y solo aparece cuando hay exactamente una — con dos en
 * paralelo no habría forma de saber cuál detiene; para eso están sus filas.
 *
 * El diseño dibuja además una barra de páginas y "nuevas en esta pasada": el
 * monitor no conoce el total de páginas de Facebook ni de Mercado Libre, así
 * que no están. La barra vive en la revisión, que sí sabe su tamaño.
 */
function NowPanel({
  state,
  controls,
  vncEnabled,
}: {
  state: ScraperState
  controls: SearchControls
  vncEnabled: boolean
}) {
  const last = state.scraping.last
  const groups = groupByItem(state.searches)
  const running = groups.filter((group) => group.running)
  const reviewing = state.updates.running
  const live = running.length > 0 || reviewing
  const single = running.length === 1 ? running[0] : null
  const chip = nowChip({
    searching: running.length > 0,
    reviewing,
    runState: state.run_state,
    phase: state.phase.name,
  })
  const started = running
    .flatMap((group) => group.rows.filter((row) => row.running))
    .map((row) => row.started_at)
    .filter((iso): iso is string => Boolean(iso))
    .sort()[0]
  // La elegida a mano manda; si no hay, la que el horario pone primero.
  const scheduled = state.searches
    .filter((row) => row.enabled && !row.running && row.next_run)
    .sort((a, b) => (a.next_run ?? '').localeCompare(b.next_run ?? ''))[0]
  const nextName = controls.nextItem ?? scheduled?.item ?? null

  const title =
    running.length > 0
      ? running
          .map(
            (group) =>
              `${group.item} en ${group.rows
                .filter((row) => row.running)
                .map((row) => platformLabel(row.marketplace, row.market_type))
                .join(' y ')}`,
          )
          .join(' · ')
      : reviewing
        ? 'Revisión de publicaciones'
        : 'Sin búsqueda en curso'
  const chipClass =
    chip.tone === 'live'
      ? 'chip chip--live chip--static'
      : chip.tone === 'warn'
        ? 'badge badge--warn'
        : chip.tone === 'bad'
          ? 'badge badge--rise'
          : 'chip chip--muted'

  return (
    <section className={`panel now${live ? ' panel--lit' : ''}`}>
      {single && !controls.isStopping(single.item) && (
        <div className="notch">
          <button
            type="button"
            className="icon-btn icon-btn--danger"
            aria-label="Detener esta búsqueda"
            title="Detener esta búsqueda y pasar a la siguiente. El scraper no cierra el navegador."
            disabled={controls.busy}
            onClick={() => void controls.stop(single.item)}
          >
            <Icon name="stop" />
          </button>
        </div>
      )}

      <div className={`now__head${single ? ' now__head--notched' : ''}`}>
        <div className="now__title">
          <span className={chipClass} title={phaseLabel(state.phase.name, state.run_state).text}>
            {chip.tone === 'live' && <span className="chip__dot" aria-hidden="true" />}
            {chip.text}
          </span>
          <h3 className="now__name">{title}</h3>
        </div>
        {vncEnabled && (
          <a
            className="btn btn--small"
            href={NOVNC_URL}
            target="_blank"
            rel="noreferrer"
            title="El navegador del scraper, en vivo y usable: para un CAPTCHA o un inicio de sesión."
          >
            <Icon name="external" size={14} />
            Ver el navegador
          </a>
        )}
      </div>

      {started && <span className="now__since">Empezó {ago(started)}</span>}

      <div className="stats-row">
        <Stat label="Siguiente búsqueda" value={nextName ?? '—'} tone={nextName ? 'next' : 'dim'} />
        <Stat
          label="Próxima revisión"
          value={
            reviewing
              ? 'En curso'
              : state.updates.enabled === false
                ? 'Deshabilitada'
                : capitalize(soon(state.updates.next_run))
          }
        />
        {last && (
          <Stat
            label="Última ejecución"
            value={capitalize(ago(last.finished_at))}
          />
        )}
      </div>
    </section>
  )
}

/**
 * Un anillo de porcentaje y su cifra al lado.
 *
 * Una lectura que no se pudo tomar deja el anillo solo con la pista: un arco en
 * cero diría "ocioso", que es otra cosa que "no se sabe".
 */
function RingMetric({ ring }: { ring: Ring }) {
  const level: Level = ring.available ? levelOf(ring.percent) : 'ok'
  const geometry = ring.available ? ringGeometry(ring.percent, 34) : null
  const center = geometry && ring.percent !== null ? `${Math.round(ring.percent)}%` : '—'
  return (
    <div className={`ring-metric${ring.available ? '' : ' ring-metric--off'}`}>
      <svg
        className={`ring ring--${level}`}
        width="88"
        height="88"
        viewBox="0 0 88 88"
        role="img"
        aria-label={`${ring.label}: ${geometry ? center : ring.value}`}
      >
        <circle className="ring__track" cx="44" cy="44" r="34" fill="none" strokeWidth="9" />
        {geometry && geometry.filled > 0 && (
          <circle
            className="ring__fill"
            cx="44"
            cy="44"
            r="34"
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${geometry.filled} ${geometry.circumference}`}
            transform="rotate(-90 44 44)"
          />
        )}
        <text className="ring__text" x="44" y="49" textAnchor="middle">
          {center}
        </text>
      </svg>
      <div className="ring-metric__text">
        <span className="ring-metric__label">{ring.label}</span>
        <span className={`ring-metric__value num${ring.available ? '' : ' ring-metric__value--dim'}`}>
          {ring.value}
        </span>
        {ring.hint && <span className="ring-metric__hint">{ring.hint}</span>}
      </div>
    </div>
  )
}

/** Una fila etiqueta gris / valor de las columnas de Equipo. */
function Kv({ label, children, dim }: { label: string; children: ReactNode; dim?: boolean }) {
  return (
    <div className="kv">
      <span className="kv__label">{label}</span>
      <span className={`kv__value${dim ? ' kv__value--dim' : ''}`}>{children}</span>
    </div>
  )
}

/**
 * Las sesiones guardadas, una fila por plataforma configurada.
 *
 * Se piden al montar la pestaña y no en cada pulso: cambian cuando alguien
 * importa una en Ajustes, no mientras el scraper trabaja. Si la petición falla
 * la columna no se dibuja — "Sin sesión" en todas sería afirmar algo que no se
 * sabe.
 */
function SessionsColumn({ marketplaces }: { marketplaces: ConfigState['marketplaces'] }) {
  const [sessions, setSessions] = useState<Record<string, SessionInfo> | null>(null)
  // Leído una vez: describe archivos guardados, no es un reloj.
  const [now] = useState(() => Date.now())

  useEffect(() => {
    const controller = new AbortController()
    fetchSessions(controller.signal)
      .then(setSessions)
      .catch(() => {
        // Sin respuesta no hay columna; ver arriba.
      })
    return () => controller.abort()
  }, [])

  if (!sessions || marketplaces.length === 0) return null
  return (
    <div className="machine__col">
      <h4 className="machine__col-title">Sesiones</h4>
      {marketplaces.map((marketplace) => {
        const label = sessionLabel(marketplace.kind, sessions[marketplace.name], now)
        return (
          <Kv label={specOf(marketplace.kind).label} dim={label.tone === 'dim'} key={marketplace.name}>
            {label.tone === 'dim' ? (
              label.text
            ) : (
              <span className={label.tone === 'ok' ? 'chip chip--ok' : 'badge badge--warn'}>
                {label.text}
              </span>
            )}
          </Kv>
        )
      })}
    </div>
  )
}

/**
 * El equipo donde corre el scraper: tres anillos y tres columnas cortas.
 *
 * Del equipo, no del navegador que está mirando esto: son dos máquinas
 * distintas en cuanto alguien abre la interfaz desde el teléfono. Los números
 * salen de un muestreo que el backend hace en su propio hilo, así que abrir
 * esta pestaña no mide nada — por eso el botón del recorte dice "volver a
 * leer" y no "medir".
 */
function MachinePanel({
  resources,
  monitor,
  marketplaces,
  onRefresh,
}: {
  resources: ScraperState['resources']
  monitor: Monitor
  marketplaces: ConfigState['marketplaces']
  onRefresh: () => void
}) {
  const ui = describeUi()
  const backend = describeBackend(monitor.version)
  const inventory = resources?.browsers
  const count = inventory?.count ?? 0
  // Los navegadores contados son solo los del scraper: los publican los hilos
  // que los tienen abiertos, no se deducen mirando la máquina.
  const lanes = (inventory?.detail ?? []).map((row) =>
    row.lane === 'updates'
      ? 'revisión'
      : row.lane === 'track-preview'
        ? 'vista previa de un seguimiento'
        : row.lane === 'main'
        ? 'búsqueda'
        : platformLabel(row.lane, null),
  )
  const over = resources
    ? [capitalize(sampleAgeSentence(resources)), machineShort(resources.machine)]
        .filter(Boolean)
        .join(', ')
    : ''
  const cpuHeat = cpuTemperature(resources?.temperatures)
  const gpu = gpuMetric(resources?.gpu)

  return (
    <section className="panel panel--wide machine">
      <div className="notch">
        <button
          type="button"
          className="icon-btn"
          aria-label="Volver a leer el estado"
          title="Vuelve a pedir el estado al monitor. La muestra la toma el monitor en su propio hilo."
          onClick={onRefresh}
        >
          <Icon name="refresh" />
        </button>
      </div>

      <div className="machine__head">
        {over && <span className="panel__over">{over}</span>}
        <h3 className="panel__title">Uso del equipo</h3>
      </div>

      <div className="rings">
        {ringsOf(resources).map((ring) => (
          <RingMetric ring={ring} key={ring.label} />
        ))}
      </div>

      <div className="machine__cols">
        <div className="machine__col">
          <h4 className="machine__col-title">Hardware</h4>
          <Kv label="Navegadores del scraper" dim={count === 0}>
            {count === 0 ? 'Ninguno abierto' : `${count}, ${lanes.join(' y ')}`}
          </Kv>
          {cpuHeat !== null && (
            <Kv label="Temperatura del procesador">
              <span className="num">{formatCelsius(cpuHeat)}</span>
            </Kv>
          )}
          <Kv label="GPU" dim={!gpu.available}>
            {gpu.available ? (
              [gpu.value, gpu.hint].filter(Boolean).join(' · ')
            ) : (
              <span title={gpu.hint}>No disponible</span>
            )}
          </Kv>
        </div>
        <SessionsColumn marketplaces={marketplaces} />
        {/* Dos números y ningún veredicto: la interfaz y el monitor son dos
            imágenes de dos repos con dos historias de tags, así que "difieren"
            no es por sí solo una falla. */}
        <div className="machine__col">
          <h4 className="machine__col-title">Versión</h4>
          <Kv label="Monitor">
            <span className="mono" title={backend.hint}>
              {backend.label}
            </span>
          </Kv>
          <Kv label="Interfaz">
            <span className="mono" title={ui.hint}>
              {ui.label}
            </span>
          </Kv>
        </div>
      </div>
    </section>
  )
}

type Tab = 'actividad' | 'registro' | 'equipo'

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
  // Local y no en la URL: es cómo se mira la pantalla, no un lugar al que se
  // llega con un enlace. Volver a Estado abre Actividad, que es la pregunta
  // por la que casi siempre se vuelve.
  const [tab, setTab] = useState<Tab>('actividad')

  if (status === 'error' && error) {
    return <ErrorState error={error} onRetry={() => void refresh()} />
  }
  if (status === 'loading' || !state) return <SkeletonGrid count={2} />

  const errorCount = logs.records.filter((record) => record.levelno >= 40).length
  const tabs: { id: Tab; label: string; extra?: ReactNode }[] = [
    { id: 'actividad', label: 'Actividad' },
    {
      id: 'registro',
      label: 'Registro',
      extra:
        errorCount > 0 ? (
          <span className="status-tabs__count">
            {errorCount === 1 ? '1 error' : `${errorCount} errores`}
          </span>
        ) : undefined,
    },
    { id: 'equipo', label: 'Equipo' },
  ]

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <h2 className="page-head__title">Estado</h2>
        </div>
        <div className="page-head__tools">
          <MonitorActions monitor={monitor} config={config} />
        </div>
      </header>

      {/* El aviso de "cambios sin cargar" lo da SyncBanner en Actividad, con
          los dos IDs al lado; repetirlo aquí arriba era decirlo dos veces. */}
      <MonitorNotices monitor={monitor} showPending={false} />

      <div className="segmented status-tabs" role="tablist" aria-label="Vistas de estado">
        {tabs.map((entry) => (
          <button
            type="button"
            role="tab"
            id={`estado-tab-${entry.id}`}
            aria-controls={`estado-panel-${entry.id}`}
            aria-selected={tab === entry.id}
            className={`segmented__item${tab === entry.id ? ' is-on' : ''}`}
            onClick={() => setTab(entry.id)}
            key={entry.id}
          >
            {entry.label}
            {entry.extra}
          </button>
        ))}
      </div>

      <div
        className="status-pane"
        role="tabpanel"
        id={`estado-panel-${tab}`}
        aria-labelledby={`estado-tab-${tab}`}
      >
        {tab === 'actividad' && (
          <>
            <SyncBanner state={state} />
            <NowPanel state={state} controls={controls} vncEnabled={monitor.vncEnabled} />
            <SearchesPanel state={state} controls={controls} onOpenSearches={onOpenSearches} />
            <UpdatesPanel updates={state.updates} />
          </>
        )}

        {tab === 'registro' && <LogConsole logs={logs} />}

        {tab === 'equipo' && (
          <MachinePanel
            resources={state.resources}
            monitor={monitor}
            marketplaces={config.marketplaces}
            onRefresh={() => void refresh()}
          />
        )}
      </div>
    </>
  )
}
