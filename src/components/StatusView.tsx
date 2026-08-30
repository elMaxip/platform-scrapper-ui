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
import { MonitorBar } from './MonitorBar'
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
  return spec ? spec.label : name
}

/** Saved versus loaded: the one comparison the rest of the screen rests on. */
function ConfigSyncPanel({ state, onOpenSearches }: { state: ScraperState; onOpenSearches: () => void }) {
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
      <div className="facts facts--split">
        <div className="fact">
          <span className="fact__label">Archivo guardado</span>
          <span className="fact__value">
            <code>{shortVersion(config.saved_version)}</code>
          </span>
          <span className="fact__hint">
            {config.saved_at
              ? `guardada ${formatRelative(config.saved_at * 1000)}`
              : (config.error ?? 'no se pudo leer el archivo')}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Archivo que el scraper leyó</span>
          <span className="fact__value">
            <code>{shortVersion(config.loaded_version)}</code>
          </span>
          <span className="fact__hint">
            {config.loaded_at ? `cargada ${ago(config.loaded_at)}` : 'todavía no cargó ninguna'}
          </span>
        </div>
      </div>

      <p className={`sync sync--${config.status}`}>
        {unknown ? (
          <>
            <strong>Sin comparar todavía.</strong> El scraper aún no ha cargado ninguna
            configuración, así que no hay con qué compararla.
          </>
        ) : stale ? (
          <>
            <strong>El scraper todavía no ha aplicado los últimos cambios.</strong>{' '}
            {scraping.running
              ? 'Lo está mirando: toma los cambios sin cortar la búsqueda en curso, salvo que la hayas eliminado o desactivado.'
              : 'La recarga ocurre sola, en segundos.'}
          </>
        ) : (
          <>
            <strong>Scraper sincronizado: está usando la última configuración guardada.</strong>{' '}
            Lo que ves en Búsquedas y en Ajustes es exactamente lo que está corriendo.
          </>
        )}
      </p>

      {/* The honest half of "applied immediately". Some settings went into the
          URL the running search is already paging through, and no amount of
          reloading changes a request that has been made — so they are named,
          with when they will take effect, instead of being counted as in use. */}
      {deferred.length > 0 && (
        <p className="sync sync--stale">
          <strong>Falta que se apliquen algunos ajustes de la búsqueda en curso.</strong>{' '}
          {deferred.join(', ')} {deferred.length === 1 ? 'entró' : 'entraron'} en la
          consulta que el scraper ya está recorriendo, así que {deferred.length === 1 ? 'rige' : 'rigen'}{' '}
          desde la próxima vez que se ejecute “{config.applied?.live?.item}”. El resto ya está en uso.
        </p>
      )}

      {/* Which change landed, not just that the versions agree — they also
          agree on a monitor where nothing has ever been edited. This is the
          part the user who just pressed save is actually asking after. */}
      {config.applied && (
        <p className="sync sync--applied">
          <strong>Último cambio aplicado {ago(config.applied.at)}.</strong>{' '}
          {appliedSentence(config.applied)}
        </p>
      )}

      {stale && (
        <div className="form-actions form-actions--start">
          <button type="button" className="btn btn--small" onClick={onOpenSearches}>
            Ver las búsquedas guardadas
          </button>
        </div>
      )}
    </section>
  )
}

/**
 * Qué build está corriendo, en las dos mitades.
 *
 * On this screen and near the top of it, because the moment this is read is a
 * deployment: a tag was pushed, watchtower pulled something, and the only
 * question is whether the containers in front of you are the new ones. That is
 * not a settings question, and it was previously answerable only for the
 * interface — one line in the footer of Ajustes — while the backend's version
 * appeared nowhere at all.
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
        El tag de git con el que se construyó cada imagen. Es lo que hay que mirar después de
        publicar una versión nueva: cuando el servidor se actualiza solo, estos son los números
        que cambian. El monitor informa el suyo en cada consulta de estado, y también lo escribe
        en el registro al arrancar.
      </p>
      <div className="facts facts--split">
        <div className="fact">
          <span className="fact__label">Interfaz</span>
          <span className="fact__value">
            <code>{ui.label}</code>
          </span>
          <span className="fact__hint">{ui.hint}</span>
        </div>
        <div className="fact">
          <span className="fact__label">Backend (monitor)</span>
          <span className="fact__value">
            <code>{backend.label}</code>
          </span>
          <span className="fact__hint">{backend.hint}</span>
        </div>
      </div>
    </section>
  )
}

/**
 * La puerta a la pantalla del navegador del scraper.
 *
 * On the Estado screen and near the top of it, which is a deliberate move
 * rather than a duplicate: this used to be one word of link inside a paragraph
 * in Ajustes → Sesiones, three clicks from the screen the user is on when they
 * need it. And the moment they need it is not a settings moment — it is a
 * CAPTCHA, a verification code, a "was this you?" — which is to say a moment
 * when the scraper is visibly stuck on the screen that shows what it is doing.
 *
 * Only where there is something to open: `vnc_enabled` is the monitor saying it
 * runs with a screen of its own behind it, which in practice means in a
 * container. Outside one the browser is already on the desktop and a button
 * promising to show it would open a page that cannot connect to anything.
 */
function BrowserViewPanel() {
  return (
    <section className="panel panel--browser">
      <div className="panel__head">
        <h3 className="panel__title">Navegador del scraper</h3>
        <span className="pill pill--idle">
          <span className="pill__dot" aria-hidden="true" />
          pantalla virtual
        </span>
      </div>
      <p className="panel__text">
        El scraper corre con una pantalla propia dentro del contenedor, y puedes verla y usarla
        desde aquí. Se abre en una pestaña nueva mediante noVNC: vas a ver el mismo Chromium que
        está buscando, y puedes hacer clic y escribir en él. Sirve para resolver un CAPTCHA,
        escribir un código de verificación o terminar un inicio de sesión que el scraper no
        puede completar solo. Lo que hagas ahí queda en el perfil del navegador, así que la
        búsqueda siguiente ya entra con la sesión.
      </p>
      <div className="form-actions form-actions--start">
        <a className="btn btn--primary" href={NOVNC_URL} target="_blank" rel="noreferrer">
          Ver el navegador del scraper (noVNC)
        </a>
      </div>
    </section>
  )
}

/** One platform row inside a search: what it is asked, when, and how to end it. */
function SearchPlatformRow({
  row,
  controls,
}: {
  row: ScraperSearch
  controls: SearchControls
}) {
  const band = priceBandOf(row)
  const stopping = controls.isStopping(row.item, row.marketplace)

  return (
    <li className={`runrow${row.running ? ' runrow--live' : ''}`}>
      <div className="runrow__head">
        <span className={`chip chip--source-${row.market_type ?? row.marketplace}`}>
          {platformLabel(row.marketplace, row.market_type)}
        </span>
        {row.running && !stopping && <span className="badge badge--good">buscando ahora</span>}
        {/* Asked for, not done: the loop reads the request at its next safe
            point, which is seconds away and occasionally longer. Saying so is
            what stops the button being pressed a second time. */}
        {stopping && <span className="badge badge--warn">deteniéndose…</span>}
        {/* Deleted while it was running. The monitor stops it at its next safe
            point rather than letting it finish, so the row is about to go —
            hiding it now would claim the scraper had already stopped. */}
        {row.removed && <span className="badge badge--muted">eliminada — deteniéndose</span>}
        {!row.enabled && !row.removed && <span className="badge badge--muted">desactivada</span>}
      </div>
      <dl className="runrow__facts">
        <div>
          <dt>Consulta</dt>
          <dd>{queryOf(row)}</dd>
        </div>
        {band && (
          <div>
            <dt>Precio</dt>
            <dd>{band}</dd>
          </div>
        )}
        <div>
          <dt>Última ejecución</dt>
          <dd>
            {row.last_finished_at ? (
              <>
                {ago(row.last_finished_at)}
                {row.last_outcome && row.last_outcome !== 'finished' && (
                  <> · {OUTCOME_LABEL[row.last_outcome] ?? row.last_outcome}</>
                )}
                {typeof row.last_found === 'number' && (
                  <> · {row.last_found} nuevas</>
                )}
              </>
            ) : row.running ? (
              `empezó ${ago(row.started_at)}`
            ) : (
              'todavía no se ha ejecutado'
            )}
          </dd>
        </div>
        <div>
          <dt>Próxima ejecución</dt>
          <dd>
            {/* `due_now` is the monitor's own answer to "its slot has passed":
                the search is queued behind whatever is running, not late. The
                timestamp alone would render as "hace 8 minutos" under a label
                that says "próxima".

                `passed()` is the same question asked again here, and it is not
                a duplicate. `due_now` was decided when the state was read, and
                this screen re-reads on a timer: a slot ten seconds away when
                the answer was computed is a slot in the past by the time it is
                read, which is exactly the window in which "en cualquier
                momento" appeared. The monitor's answer is authoritative while
                it is fresh; this covers the seconds after it stops being. */}
            {row.running
              ? 'en curso'
              : row.due_now || passed(row.next_run)
                ? 'en cuanto le toque'
                : row.next_run
                  ? soon(row.next_run)
                  : row.enabled
                    ? 'sin programar'
                    : '—'}
          </dd>
        </div>
      </dl>

      {/* Only on the platform actually being searched. On any other row the
          button would have nothing to stop, and a control that does nothing is
          worse than no control. */}
      {row.running && (
        <div className="runrow__actions">
          <button
            type="button"
            className="btn btn--small"
            disabled={stopping || controls.busy}
            onClick={() => void controls.stop(row.item, row.marketplace)}
          >
            Detener búsqueda de esta plataforma
          </button>
          <span className="runrow__hint">
            Las demás plataformas de “{row.item}” siguen su curso.
          </span>
        </div>
      )}
    </li>
  )
}

/**
 * The review schedule in one sentence, from what the monitor resolved.
 *
 * Built from the monitor's own numbers rather than from the config file: what
 * decides the next round is the schedule the scraping thread loaded, and that
 * is behind the file for as long as it takes to reload. Saying it from the file
 * would be right most of the time and wrong exactly when it matters.
 */
function reviewScheduleSentence(schedule: ScraperState['updates']['schedule']): string {
  if (!schedule) return 'No informada por el monitor.'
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
    parts.push(`cada ${every(schedule.interval)} – ${every(schedule.max_interval)} (al azar)`)
  }
  if (schedule.start_at.length) parts.push(`a las ${schedule.start_at.join(', ')}`)
  parts.push(`${schedule.batch} publicaciones por vez`)
  return parts.join(' · ') + (schedule.default ? ' (valores por defecto del monitor)' : '')
}

/** What the scraper is set to re-check, when, and how that is going. */
function UpdatesPanel({ updates }: { updates: ScraperState['updates'] }) {
  const disabled = updates.enabled === false
  const state = disabled ? 'Deshabilitada' : updates.running ? 'Revisando ahora' : 'En espera'

  return (
    <section className="panel">
      <h3 className="panel__title">Revisión de publicaciones existentes</h3>
      <p className="panel__text">
        Además de buscar publicaciones nuevas, el scraper vuelve a abrir las que ya tiene
        guardadas para ver si cambió el precio, si se vendieron o si el enlace murió. Lo de
        aquí lo informa el monitor: es la programación que tiene cargada, no la del archivo.
      </p>

      <div className="facts">
        <div className="fact">
          <span className="fact__label">Estado</span>
          <span className="fact__value">{state}</span>
          <span className="fact__hint">
            {disabled
              ? 'No hay ninguna plataforma habilitada donde volver a leer las publicaciones.'
              : updates.parallel
                ? 'Corre en su propio navegador, en paralelo con la búsqueda.'
                : 'Comparte el navegador con la búsqueda: se turnan.'}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Próxima revisión</span>
          <span className="fact__value">
            {updates.running ? 'en curso' : soon(updates.next_run)}
          </span>
          <span className="fact__hint">
            {updates.running
              ? `empezó ${ago(updates.started_at)}`
              : updates.next_run
                ? formatDateTime(updates.next_run)
                : 'todavía no hay ninguna programada'}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Última revisión</span>
          <span className="fact__value">{ago(updates.last_run ?? updates.last?.at)}</span>
          <span className="fact__hint">
            {updates.last_run || updates.last
              ? formatDateTime(updates.last_run ?? updates.last?.at)
              : 'todavía no se ha hecho ninguna'}
          </span>
        </div>
        <div className="fact fact--wide">
          <span className="fact__label">Programación en uso</span>
          <span className="fact__value">{reviewScheduleSentence(updates.schedule)}</span>
          <span className="fact__hint">
            {updates.interval
              ? `no se vuelve a abrir una publicación antes de ${Math.round(updates.interval / 3600)} h desde la última vez que se miró`
              : 'se configura en Ajustes → Revisión de publicaciones guardadas'}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Plataformas</span>
          <span className="fact__value">
            {updates.marketplaces.length > 0 ? updates.marketplaces.join(', ') : '—'}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Publicaciones pendientes</span>
          <span className="fact__value">
            {updates.pending === null ? '—' : updates.pending}
          </span>
          <span className="fact__hint">
            {updates.pending === null
              ? 'todavía no se ha armado la cola'
              : 'esperando a que les toque una revisión'}
          </span>
        </div>
        <div className="fact">
          <span className="fact__label">Revisando ahora</span>
          <span className="fact__value">
            {updates.current
              ? `#${updates.current.listing_id}`
              : updates.running
                ? 'preparando…'
                : '—'}
          </span>
          {updates.current && (
            <span className="fact__hint">en {updates.current.marketplace}</span>
          )}
        </div>
      </div>

      {updates.last && (
        <p className="panel__text panel__text--dim">
          Última tanda {ago(updates.last.at)}: revisó {updates.last.checked}, actualizó{' '}
          {updates.last.updated}, eliminó {updates.last.removed}
          {updates.last.skipped > 0 && <>, saltó {updates.last.skipped}</>}.
        </p>
      )}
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
function ResourcesPanel({ resources }: { resources: ScraperState['resources'] }) {
  // Un monitor anterior a esto no manda la clave. No es un error ni un estado
  // que valga la pena dibujar: simplemente no hay panel.
  if (!resources) return null
  const metrics = metricsOf(resources)

  return (
    <section className="panel">
      <h3 className="panel__title">Recursos del equipo</h3>
      <p className="panel__text">
        Lo que está gastando la máquina donde corre el scraper — no este navegador. Se mide en
        segundo plano cada {Math.round(resources.interval)} s y esta pantalla lee la última
        muestra, así que mirarla no cuesta nada.{' '}
        <span className="panel__text--dim">{sampleAgeSentence(resources)}.</span>
      </p>

      {machineSentence(resources.machine) && (
        // De qué máquina hablan los números. Sin esto, alguien lee 7,7 GB en un
        // equipo de 16 y concluye que la métrica está rota — cuando lo que pasa
        // es que está midiendo bien otra máquina.
        <p className="notice notice--machine">{machineSentence(resources.machine)}</p>
      )}

      <div className="facts">
        {metrics.map((metric) => (
          <div className="fact" key={metric.label}>
            <span className="fact__label">{metric.label}</span>
            <span
              className={`fact__value${
                metric.available && levelOf(metric.percent) !== 'ok'
                  ? ` fact__value--${levelOf(metric.percent)}`
                  : ''
              }`}
            >
              {metric.value}
            </span>
            <span className="fact__hint">{metric.hint}</span>
            {metric.available && metric.percent !== null && (
              <span
                className={`meter meter--${levelOf(metric.percent)}`}
                role="img"
                aria-label={`${metric.label}: ${metric.value}`}
              >
                <span
                  className="meter__fill"
                  style={{ width: `${Math.min(100, Math.max(0, metric.percent))}%` }}
                />
              </span>
            )}
          </div>
        ))}
      </div>

      <TemperaturesBlock reading={resources.temperatures} />
      <DriveHealthBlock reading={resources.disk_health} />

      {resources.host && (
        <p className="panel__text panel__text--dim">
          {resources.host}
          {resources.platform ? ` · ${resources.platform}` : ''}
        </p>
      )}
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
      <p className="panel__text panel__text--dim">
        Temperaturas: {reading?.reason ?? 'no disponibles'}.
      </p>
    )
  }
  return (
    <>
      <h4 className="panel__subtitle">Temperaturas</h4>
      <div className="facts">
        {rows.map((row) => (
          <div className="fact" key={row.component}>
            <span className="fact__label">{row.component}</span>
            <span className={`fact__value fact__value--${temperatureLevel(row.sensors[0])}`}>
              {formatCelsius(row.hottest)}
            </span>
            <span className="fact__hint">
              {row.sensors
                .map((sensor) => `${sensor.label} ${formatCelsius(sensor.celsius)}`)
                .join(' · ')}
            </span>
          </div>
        ))}
      </div>
    </>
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
      <p className="panel__text panel__text--dim">
        Vida útil del almacenamiento: {reading?.reason ?? 'no disponible'}.
      </p>
    )
  }
  return (
    <>
      <h4 className="panel__subtitle">Vida útil del almacenamiento</h4>
      <div className="facts">
        {reading.drives.map((drive) => {
          const level = driveLevel(drive)
          return (
            <div className="fact" key={drive.device}>
              <span className="fact__label">{drive.model || drive.device}</span>
              <span className={`fact__value fact__value--${level}`}>
                {driveLifeSentence(drive)}
              </span>
              <span className="fact__hint">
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
              {drive.life_used !== null && (
                <span className={`meter meter--${level}`} role="img"
                  aria-label={`${drive.model}: ${driveLifeSentence(drive)}`}>
                  <span
                    className="meter__fill"
                    style={{ width: `${Math.min(100, Math.max(0, drive.life_used))}%` }}
                  />
                </span>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

/** Errors the monitor logged, taken from the log buffer already in memory. */
function RecentErrors({ logs }: { logs: Logs }) {
  const errors = logs.records.filter((record) => record.levelno >= 40).slice(-5).reverse()
  if (errors.length === 0) return null
  return (
    <section className="panel panel--alert">
      <h3 className="panel__title">Errores recientes</h3>
      <ul className="entity-list">
        {errors.map((record) => (
          <li className="entity-row" key={record.id}>
            <span className="entity-row__fact">{record.iso_time}</span>
            <span className="entity-row__name">{record.message}</span>
          </li>
        ))}
      </ul>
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

  const phase = phaseLabel(state.phase.name, state.run_state)
  const groups = groupByItem(state.searches)
  const last = state.scraping.last

  return (
    <>
      <header className="page-head">
        <h2 className="page-head__title">Estado del scraper</h2>
        <p className="page-head__sub">
          Qué está haciendo el scraper ahora mismo y con qué configuración. Todo lo de esta
          pantalla lo informa el propio monitor: no se deduce del archivo de configuración.
        </p>
      </header>

      <MonitorBar monitor={monitor} config={config} />

      <VersionsPanel monitor={monitor} />

      {monitor.vncEnabled && <BrowserViewPanel />}

      <section className="panel">
        <div className="panel__head">
          <h3 className="panel__title">Estado general</h3>
          <span className={`pill pill--${phase.tone}`}>
            <span className="pill__dot" aria-hidden="true" />
            {phase.text}
          </span>
        </div>
        <p className="panel__text">{phaseSentence(state.phase, state.searches)}</p>

        <div className="facts">
          <div className="fact">
            <span className="fact__label">En este estado desde</span>
            <span className="fact__value">{ago(state.phase.since)}</span>
            <span className="fact__hint">{formatDateTime(state.phase.since)}</span>
          </div>
          <div className="fact">
            <span className="fact__label">Última ejecución</span>
            <span className="fact__value">{ago(last?.finished_at)}</span>
            <span className="fact__hint">
              {last
                ? `${last.marketplace === 'updates' ? 'revisión de publicaciones' : last.item || 'búsqueda'} · ${OUTCOME_LABEL[last.outcome] ?? last.outcome}`
                : 'todavía no ha terminado ninguna'}
            </span>
          </div>
          <div className="fact">
            <span className="fact__label">Última configuración cargada</span>
            <span className="fact__value">{ago(state.config.loaded_at)}</span>
            <span className="fact__hint">
              {state.config.status === 'current'
                ? 'es la última guardada'
                : state.config.status === 'stale'
                  ? 'hay cambios guardados sin cargar'
                  : 'sin comparar'}
            </span>
          </div>
          <div className="fact">
            <span className="fact__label">Búsquedas activas</span>
            <span className="fact__value">{state.search_count}</span>
            <span className="fact__hint">
              {state.active_count > 0
                ? `${state.active_count} ejecutándose ahora`
                : 'ninguna ejecutándose ahora'}
            </span>
          </div>
        </div>
      </section>

      <ConfigSyncPanel state={state} onOpenSearches={onOpenSearches} />

      {(state.scraping.lanes ?? []).length > 1 && (
        <section className="panel">
          <h3 className="panel__title">Procesos en paralelo</h3>
          <p className="panel__text">
            El scraper está haciendo más de una cosa a la vez. Cada proceso tiene su propio
            navegador y su propio perfil — un perfil de Chromium lo usa un solo proceso a la vez,
            así que no pueden ser dos pestañas del mismo. Ninguno espera al otro: si uno falla o
            termina, el resto sigue.
          </p>
          <ul className="entity-list">
            {(state.scraping.lanes ?? []).map((lane) => (
              <li className="entity-row" key={lane.lane}>
                <span className="entity-row__name">
                  {lane.marketplace === 'updates'
                    ? 'Revisión de publicaciones guardadas'
                    : lane.item || 'Búsqueda'}
                </span>
                <span className="entity-row__fact">
                  {lane.marketplace === 'updates'
                    ? 'todas las plataformas'
                    : platformLabel(lane.marketplace, null)}
                </span>
                <span className="entity-row__fact">empezó {ago(lane.started_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h3 className="panel__title">Búsquedas que el scraper está usando</h3>
        {controls.message && (
          <p className="notice" role="status">
            {controls.message}
            <button type="button" className="notice__close" onClick={controls.clearMessage}>
              Cerrar
            </button>
          </p>
        )}
        {groups.length === 0 ? (
          <>
            <p className="panel__text">
              <strong>No hay ninguna búsqueda configurada.</strong> El scraper permanecerá
              inactivo hasta que agregues una. No es un error: es un estado normal, y mientras
              tanto no abre el navegador ni consume recursos.
            </p>
            <div className="form-actions form-actions--start">
              <button type="button" className="btn btn--primary" onClick={onOpenSearches}>
                Crear una búsqueda
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="panel__text">
              Estas son las búsquedas que el proceso tiene cargadas, no las que están guardadas
              en el archivo. Si acabas de crear o modificar una, aparece aquí cuando el scraper
              recargue la configuración.
            </p>
            <div className="runlist">
              {groups.map((group) => {
                const isNext = controls.nextItem === group.item
                const stopping = controls.isStopping(group.item)
                // What "ejecutar ahora" will have to do to get to this search,
                // which is the difference between the two things it can
                // honestly promise: start now, or end that one and start.
                const busyElsewhere = groups.some(
                  (other) => other.running && other.item !== group.item,
                )
                return (
                  <article
                    // The blue border stays put whether or not the pointer is
                    // anywhere near it: it is a standing fact about what the
                    // scraper will do next, not a hover affordance.
                    className={`runcard${isNext ? ' runcard--next' : ''}`}
                    key={group.item}
                  >
                    <header className="runcard__head">
                      <h4 className="runcard__title">{group.item}</h4>
                      {isNext && <span className="badge badge--next">siguiente</span>}
                      <span className="runcard__state">
                        {group.running ? 'Ejecutándose' : group.active ? 'Activa' : 'Desactivada'}
                      </span>
                    </header>
                    {group.rows.length === 0 ? (
                      // Every platform switched off. The card stays -- the
                      // search exists and can be switched back on -- but an
                      // empty list would read as "loading" rather than as an
                      // answer.
                      <p className="runcard__empty">
                        No se busca en ninguna plataforma.
                      </p>
                    ) : (
                      <ul className="runcard__rows">
                        {group.rows.map((row) => (
                          <SearchPlatformRow
                            row={row}
                            controls={controls}
                            key={`${row.item}:${row.marketplace}`}
                          />
                        ))}
                      </ul>
                    )}

                    {group.running ? (
                      <div className="runcard__actions">
                        <button
                          type="button"
                          className="btn btn--small"
                          disabled={stopping || controls.busy}
                          onClick={() => void controls.stop(group.item)}
                        >
                          Detener esta búsqueda y pasar a la siguiente
                        </button>
                        <span className="runcard__hint">
                          Termina como si hubiera acabado sola. El scraper sigue con la
                          siguiente búsqueda y no cierra el navegador.
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="runcard__actions">
                          <button
                            type="button"
                            className="btn btn--small btn--primary"
                            disabled={controls.busy || !group.active}
                            onClick={() => void controls.runNow(group.item)}
                          >
                            Ejecutar ahora
                          </button>
                          <span className="runcard__hint">
                            {!group.active
                              ? 'Está desactivada: actívala en Búsquedas para poder ejecutarla.'
                              : busyElsewhere
                                ? 'La búsqueda en curso termina como si hubiera acabado sola y esta empieza enseguida. No cierra el navegador ni detiene el scraper.'
                                : 'Empieza enseguida, sin esperar a su próximo turno.'}
                          </span>
                        </div>
                        <div className="runcard__actions">
                          <button
                            type="button"
                            className={`btn btn--small${isNext ? '' : ' btn--ghost'}`}
                            disabled={controls.busy || !group.active}
                            onClick={() =>
                              void controls.chooseNext(isNext ? null : group.item)
                            }
                          >
                            {isNext
                              ? 'Quitar como siguiente búsqueda'
                              : 'Establecer como siguiente búsqueda'}
                          </button>
                          <span className="runcard__hint">
                            {!group.active
                              ? 'Está desactivada: actívala en Búsquedas para poder ejecutarla.'
                              : isNext
                                ? 'Se ejecutará apenas termine la búsqueda en curso.'
                                : 'Espera su turno: no interrumpe lo que se está ejecutando ahora.'}
                          </span>
                        </div>
                      </>
                    )}
                  </article>
                )
              })}
            </div>
          </>
        )}
      </section>

      <UpdatesPanel updates={state.updates} />

      <ResourcesPanel resources={state.resources} />

      <RecentErrors logs={logs} />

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
