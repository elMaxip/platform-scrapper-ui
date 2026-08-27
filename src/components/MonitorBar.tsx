// Monitor state and its controls.
//
// The monitor is in exactly one of three states, and it says which — nothing
// here works it out from whether a search happens to be running:
//
//   DETENIDO  ── Iniciar ──▶ EJECUTANDO
//   EJECUTANDO ── Pausar ──▶ PAUSADO ── Reanudar ──▶ EJECUTANDO
//   EJECUTANDO ── Detener ─▶ DETENIDO
//
// Each state offers only the moves that exist from it, which is the whole
// point. Before, "Pausar" and "Detener" both left the same pair of buttons on
// screen — "Iniciar" *and* "Reanudar" — so the interface gave two answers to a
// question that has one, and neither of them said which of the two stops had
// actually happened.
//
// What the three levers really do to the scraper:
//
//   Iniciar  — release the stop and let the scraper work to its own schedule.
//              Only from DETENIDO. It does not mean "search everything now":
//              the monitor remembers when each search last ran, so the ones
//              that are ready go and the rest keep their timers. Overriding the
//              schedule is "Buscar ahora", which is a different button.
//   Pausar   — cut the running search off at the next checkpoint and start
//              nothing new. Orange, not red: the browsers, tabs and sessions
//              stay open, so resuming costs a search and not a sign-in.
//   Detener  — the same interruption, and then every browser is closed. Red,
//              because the open pages and the signed-in state go with it.
//   Reanudar — release the pause and go back to the schedule, without
//              searching right now.
//
// "Detener" stops the *scraping*, which is what the user means by it, and not
// the process: this page is served by the monitor itself, so a real kill switch
// would take the page down with it. The switch is persisted, so a stop survives
// a restart — which is exactly what someone who pressed it expects.
//
// Starting also asks one question first: whether the platforms about to be
// searched have any way of being signed in. That is a warning, never a
// blocker — see `lib/sessions.ts` for why it is worth saying every time.
//
// The bar also carries the one fact that is easy to get wrong by assuming: a
// change the user saved that the scraper has not read yet. It is shown here
// because this is the component on the screen where saving happens, and it is
// the monitor's answer -- a hash comparison it makes -- not a guess from the
// fact that this app just wrote the file.

import { useState } from 'react'
import type { SessionInfo } from '../api/config'
import { fetchSessions } from '../api/config'
import type { ConfigState } from '../hooks/useConfig'
import type { Monitor } from '../hooks/useMonitor'
import { platformsInUse } from '../lib/configModel'
import { formatRelative } from '../lib/format'
import { NOVNC_URL } from '../lib/novnc'
import { specOf } from '../lib/platforms'
import type { MarketplaceInfo, PlatformKind } from '../lib/platforms'
import { platformsWithoutSession, sessionWarning } from '../lib/sessions'
import { ConfirmDialog } from './ConfirmDialog'

const LABELS: Record<Monitor['state'], { text: string; tone: string }> = {
  running: { text: 'Activo', tone: 'ok' },
  paused: { text: 'En pausa', tone: 'warn' },
  down: { text: 'Apagado', tone: 'bad' },
  unknown: { text: 'Comprobando…', tone: 'idle' },
}

/**
 * The pill, which has to tell the two kinds of stop apart.
 *
 * Both are "paused" to the server — there is one switch — but they are not the
 * same thing to the user: one left the running search to finish, the other cut
 * it off and closed the browser. Showing "En pausa" after pressing "Detener"
 * would be the interface disagreeing with the button that produced the state.
 */
function stateLabel(monitor: Monitor): { text: string; tone: string } {
  if (monitor.state === 'down' || monitor.state === 'unknown') return LABELS[monitor.state]
  if (monitor.runState === 'stopped') return { text: 'Detenido', tone: 'bad' }
  if (monitor.runState === 'paused') return { text: 'En pausa', tone: 'warn' }
  return LABELS.running
}

/** What the monitor is doing, in one line under the pill. */
function hint(monitor: Monitor): string {
  const { state, scraping } = monitor

  if (state === 'down') {
    return 'No hay nadie respondiendo en el puerto del monitor. Ejecútalo con ai-marketplace-monitor --webui.'
  }
  if (monitor.runState === 'stopped') {
    return 'Detenido: se cortó la búsqueda en curso y se cerraron los navegadores. Vuelve con “Iniciar”. Se mantiene aunque reinicies el monitor.'
  }
  if (monitor.runState === 'paused') {
    return 'En pausa: se cortó la búsqueda en curso y no se inicia ninguna nueva. Los navegadores siguen abiertos. Vuelve con “Reanudar”. Se mantiene aunque reinicies el monitor.'
  }
  if (scraping.cancelling) {
    return scraping.cancel_mode === 'pause'
      ? 'Pausando: cortando la búsqueda en curso sin cerrar los navegadores…'
      : 'Deteniendo la búsqueda en curso y cerrando los navegadores…'
  }
  if (scraping.running) {
    // With platforms running in parallel there is more than one job under way,
    // and naming only the first would describe half of what is happening.
    const lanes = scraping.lanes ?? []
    if (lanes.length > 1) {
      return `${lanes.length} procesos en paralelo: ${lanes.map(laneLabel).join(' · ')}.`
    }
    const { item, marketplace, started_at } = lanes[0] ??
      scraping.current ?? {
        item: '',
        marketplace: '',
        started_at: '',
      }
    // The refresher reports itself under this name rather than as a product.
    if (marketplace === 'updates') {
      return `Revisando publicaciones ya guardadas${since(started_at)}.`
    }
    return item
      ? `Buscando “${item}”${since(started_at)}.`
      : `Búsqueda en curso${since(started_at)}.`
  }
  if (scraping.run_requested) {
    return 'Búsqueda pedida: el monitor la empieza en cuanto termine lo que está haciendo.'
  }
  return 'El monitor busca según el intervalo configurado en Ajustes.'
}

/** One running job in a few words, for the "several at once" line. */
function laneLabel(lane: { item: string; marketplace: string }): string {
  if (lane.marketplace === 'updates') return 'revisión de publicaciones'
  const platform = specOf(lane.marketplace as PlatformKind)?.chip ?? lane.marketplace
  return lane.item ? `${platform}: ${lane.item}` : platform
}

/** " (hace 2 minutos)", or nothing when the timestamp is unusable. */
function since(iso: string): string {
  const relative = formatRelative(Date.parse(iso))
  return relative ? ` (empezó ${relative})` : ''
}

/** "3 minutos" — a cooldown is always in the future, so no sign is needed. */
function remaining(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`
}

/**
 * A marketplace the monitor is deliberately not touching.
 *
 * This is the one state the user cannot infer from anywhere else: the monitor
 * looks perfectly healthy, the searches run, and one platform quietly returns
 * nothing. It says why, and what to do about it.
 */
function BlockedNotice({ name, block }: { name: string; block: Monitor['scraping']['blocked'][string] }) {
  const spec = specOf(name as PlatformKind)
  const label = spec?.label ?? name
  // El consejo no es el mismo para las dos clases de plataforma, y darlo
  // cambiado hace perder el rato: en una tienda no hay sesión que iniciar
  // —su catálogo es público— y `--login` no hace nada. Lo que hay es una
  // comprobación de humano que se resuelve una vez, a mano, en el navegador
  // del monitor; hecho eso, la autorización se guarda y se reutiliza.
  const isShop = Boolean(spec?.optIn)
  return (
    <p className="monitor__blocked">
      <strong>{label}</strong> nos {block.reason === '' ? 'rechazó' : `rechazó: ${block.reason}`}.
      No se le pedirán páginas por {remaining(block.seconds_left)}.
      {block.strikes > 1 && ` Van ${block.strikes} veces seguidas.`}{' '}
      {isShop ? (
        <>
          Es una comprobación de humano, no un problema de cuenta. Ábrela en{' '}
          <a className="link" href={NOVNC_URL} target="_blank" rel="noreferrer">
            el navegador del monitor
          </a>
          , resuélvela una vez, y la autorización queda guardada para las próximas búsquedas.
        </>
      ) : (
        <>
          Si se repite, inicia sesión una vez con <code>ai-marketplace-monitor --login</code> — y
          revisa que el monitor no esté corriendo con <code>--headless</code>, que provoca lo
          mismo desde la primera página.
        </>
      )}
    </p>
  )
}

interface MonitorBarProps {
  monitor: Monitor
  /** The configuration, for working out which platforms a run would touch. */
  config: ConfigState
}

export function MonitorBar({ monitor, config }: MonitorBarProps) {
  const { state, busy, runState, forcePaused, scraping } = monitor
  const label = stateLabel(monitor)
  const offline = state === 'down' || state === 'unknown'
  // Platforms about to be searched with no way of being signed in, once the
  // check has run. Held in state rather than polled, because it is asked at the
  // moment it matters — when the user presses "Iniciar" — and answered from the
  // session store as it is right then.
  const [unsigned, setUnsigned] = useState<MarketplaceInfo[] | null>(null)
  const [checking, setChecking] = useState(false)

  /** Ask about sessions, then start — warning first when there is one to give. */
  async function start() {
    setChecking(true)
    let sessions: Record<string, SessionInfo>
    try {
      sessions = await fetchSessions()
    } catch {
      // The warning is a courtesy; failing to fetch it is not a reason to
      // refuse the thing the user actually asked for.
      setChecking(false)
      void monitor.start()
      return
    }
    setChecking(false)
    const inUse = platformsInUse(config)
    const missing = platformsWithoutSession(inUse, sessions)
    if (missing.length === 0) {
      void monitor.start()
      return
    }
    // Said every time, not once: the state it describes can change between one
    // run and the next, and a warning that appears once is a warning nobody
    // sees on the day it matters.
    setUnsigned(missing)
  }

  return (
    <section className="monitor">
      <div className="monitor__state">
        <span className={`pill pill--${label.tone}`}>
          <span className="pill__dot" aria-hidden="true" />
          {label.text}
          {scraping.running && runState === 'running' && (
            <span className="pill__extra">
              {(scraping.lanes ?? []).length > 1
                ? `${(scraping.lanes ?? []).length} en paralelo`
                : 'buscando'}
            </span>
          )}
        </span>
        <p className="monitor__hint">{hint(monitor)}</p>
      </div>

      {/* One state, one set of moves. Nothing here asks whether a search is
          running: that is a different question, and answering this one with it
          is what put "Iniciar" next to "Reanudar". */}
      <div className="monitor__actions">
        {runState === 'stopped' && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || offline || checking}
            onClick={() => void start()}
            title="Activa el scraper: ejecuta las búsquedas que ya estén listas y respeta el intervalo de las demás"
          >
            {checking ? 'Comprobando…' : 'Iniciar'}
          </button>
        )}

        {/* Kept apart from "Iniciar" on purpose. Starting the scraper and
            overriding every interval the user configured are two different
            requests, and one button that did both meant there was no way to
            ask for the first. Refused, not queued, while a pass is running. */}
        {runState !== 'stopped' && !scraping.running && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy || offline || runState === 'paused'}
            onClick={() => void monitor.searchNow()}
            title="Busca todos los productos ahora mismo, sin esperar a sus intervalos"
          >
            Buscar ahora
          </button>
        )}

        {runState === 'paused' && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy || offline}
            onClick={() => void monitor.resume()}
            title="Sigue donde estaba: vuelve a la programación normal"
          >
            Reanudar
          </button>
        )}

        {runState === 'running' && (
          <>
            <button
              type="button"
              className="btn btn--warn"
              disabled={busy || offline}
              onClick={() => void monitor.pause()}
              title="Corta la búsqueda en curso ahora mismo, sin cerrar los navegadores"
            >
              Pausar
            </button>
            <button
              type="button"
              className="btn btn--danger"
              disabled={busy || offline}
              onClick={() => void monitor.pauseNow()}
              title="Corta la búsqueda en curso y cierra todos los navegadores"
            >
              Detener
            </button>
          </>
        )}
      </div>

      {/* Orange only while there really is a difference. The scraper takes a
          saved change up at its next checkpoint — mid-search, without cutting
          the search off — so this is a few seconds, not "until the current
          search ends". It turns green when the monitor confirms the change is
          in its running state, never merely because this app saved a file. */}
      {monitor.configSync === 'stale' && (
        <p className="monitor__hint monitor__hint--pending">
          El scraper todavía está usando la configuración anterior. La toma sola, en segundos,
          sin cortar la búsqueda en curso. Te avisamos acá cuando ya la esté usando.{' '}
          <a className="link" href="#/estado">
            Ver el estado
          </a>
          .
        </p>
      )}

      {monitor.configSync === 'current' && monitor.applied && (
        <p className="monitor__hint monitor__hint--ok">
          ✓ Configuración aplicada: el scraper ya está usando lo último que guardaste.
        </p>
      )}

      {Object.entries(scraping.blocked ?? {}).map(([name, block]) => (
        <BlockedNotice key={name} name={name} block={block} />
      ))}

      {/* Only while it has not landed: the flag is raised by the server and
          lowered by the scraping loop, which may be mid-page when asked. */}
      {scraping.cancelling && !forcePaused && (
        <p className="monitor__hint monitor__hint--busy">
          Esperando a que la búsqueda llegue a un punto seguro para cortarla.
          {scraping.cancel_mode === 'pause' && ' Los navegadores quedan abiertos.'}
        </p>
      )}

      {monitor.message && (
        <div className="notice monitor__notice" role="status">
          <span>{monitor.message}</span>
          <button type="button" className="notice__close" onClick={monitor.clearMessage}>
            Cerrar
          </button>
        </div>
      )}

      {/* A warning, not a gate: "Iniciar de todas formas" is the primary
          action, and the run goes ahead exactly as asked. */}
      {unsigned && (
        <ConfirmDialog
          title="Algunas plataformas no tienen sesión"
          message={sessionWarning(unsigned)}
          confirmLabel="Iniciar de todas formas"
          cancelLabel="Cancelar"
          tone="primary"
          onConfirm={() => {
            setUnsigned(null)
            void monitor.start()
          }}
          onCancel={() => setUnsigned(null)}
        />
      )}
    </section>
  )
}
