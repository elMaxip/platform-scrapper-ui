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
//              nothing new. The browsers, tabs and sessions stay open, so
//              resuming costs a search and not a sign-in. It is the primary
//              button of the running state because it is the move made from it.
//   Detener  — the same interruption, and then every browser is closed. A
//              ghost button, not a red one: the design spends its one strong
//              colour on the price, and the rail says which stop happened.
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
// Two pieces, not one bar: `MonitorActions` are the buttons, which go in the
// header of Estado, and `MonitorNotices` is what the monitor has to say — a
// change the user saved that it has not read yet, a platform that refused it.
// The notices are the monitor's answer (a hash comparison it makes), not a
// guess from the fact that this app just wrote the file, and they are shown on
// Búsquedas too because that is where saving happens.

import { useState } from 'react'
import type { SessionInfo } from '../api/config'
import { fetchSessions } from '../api/config'
import type { ConfigState } from '../hooks/useConfig'
import type { Monitor } from '../hooks/useMonitor'
import { platformsInUse } from '../lib/configModel'
import { NOVNC_URL } from '../lib/novnc'
import { specOf } from '../lib/platforms'
import type { MarketplaceInfo, PlatformKind } from '../lib/platforms'
import { platformsWithoutSession, sessionWarning } from '../lib/sessions'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './icons'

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

interface MonitorActionsProps {
  monitor: Monitor
  /** The configuration, for working out which platforms a run would touch. */
  config: ConfigState
}

/**
 * Los tres botones que mueven al scraper, sin la píldora: van en la cabecera
 * de Estado, y "¿está corriendo?" ya lo contesta el riel desde cualquier
 * pantalla, así que repetirlo al lado de los botones era decirlo dos veces.
 */
export function MonitorActions({ monitor, config }: MonitorActionsProps) {
  const { state, busy, runState, scraping } = monitor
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
    <>
      {/* One state, one set of moves. Nothing here asks whether a search is
          running: that is a different question, and answering this one with it
          is what put "Iniciar" next to "Reanudar". El primario es el movimiento
          principal del estado en que se está (Iniciar, Reanudar, o Buscar todo
          ahora mientras corre); Pausar es el secundario y Detener va en coral,
          como en el diseño, porque es el único que cierra los navegadores. */}
      {runState === 'stopped' && (
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy || offline || checking}
          onClick={() => void start()}
          title="Activa el scraper: ejecuta las búsquedas que ya estén listas y respeta el intervalo de las demás"
        >
          <Icon name="play" size={16} />
          {checking ? 'Comprobando…' : 'Iniciar'}
        </button>
      )}

      {/* Kept apart from "Iniciar" on purpose. Starting the scraper and
          overriding every interval the user configured are two different
          requests, and one button that did both meant there was no way to
          ask for the first. Refused, not queued, while a pass is running.
          Solo con el scraper activo: en pausa el monitor lo rechaza, y un
          botón deshabilitado al lado de "Reanudar" eran dos naranjas para una
          sola acción posible. */}
      {runState === 'running' && !scraping.running && (
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy || offline}
          onClick={() => void monitor.searchNow()}
          title="Busca todos los productos ahora mismo, sin esperar a sus intervalos"
        >
          <Icon name="play" size={16} />
          Buscar todo ahora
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
          <Icon name="play" size={16} />
          Reanudar
        </button>
      )}

      {runState === 'running' && (
        <>
          <button
            type="button"
            className="btn"
            disabled={busy || offline}
            onClick={() => void monitor.pause()}
            title="Corta la búsqueda en curso ahora mismo, sin cerrar los navegadores"
          >
            <Icon name="pause" size={16} />
            Pausar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy || offline}
            onClick={() => void monitor.pauseNow()}
            title="Corta la búsqueda en curso y cierra todos los navegadores"
          >
            <Icon name="stop" size={16} />
            Detener
          </button>
        </>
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
    </>
  )
}

/**
 * Lo que el monitor tiene que decir y no cabe en un botón: un cambio guardado
 * que todavía no usa, una plataforma que lo rechazó, un corte en camino.
 * Renderiza nada cuando no hay nada, que es lo normal.
 */
export function MonitorNotices({
  monitor,
  showPending = true,
}: {
  monitor: Monitor
  /**
   * Estado pasa `false`: allí el mismo aviso lo da su propia franja, con los
   * dos IDs al lado, y este enlazaría a la pantalla en la que ya se está.
   */
  showPending?: boolean
}) {
  const { forcePaused, scraping } = monitor
  const blocked = Object.entries(scraping.blocked ?? {})
  const pending = showPending && monitor.configSync === 'stale'
  const cancelling = scraping.cancelling && !forcePaused
  if (!pending && blocked.length === 0 && !cancelling && !monitor.message) return null

  return (
    <div className="monitor-notices">
      {/* Orange only while there really is a difference. The scraper takes a
          saved change up at its next checkpoint — mid-search, without cutting
          the search off — so this is a few seconds, not "until the current
          search ends". It turns green when the monitor confirms the change is
          in its running state, never merely because this app saved a file. */}
      {pending && (
        <p className="monitor__hint monitor__hint--pending">
          El scraper todavía está usando la configuración anterior. La toma sola, en segundos,
          sin cortar la búsqueda en curso. Te avisamos acá cuando ya la esté usando.{' '}
          <a className="link" href="#/estado">
            Ver el estado
          </a>
          .
        </p>
      )}

      {blocked.map(([name, block]) => (
        <BlockedNotice key={name} name={name} block={block} />
      ))}

      {/* Only while it has not landed: the flag is raised by the server and
          lowered by the scraping loop, which may be mid-page when asked. */}
      {cancelling && (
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
    </div>
  )
}
