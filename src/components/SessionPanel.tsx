// Traer una sesión desde tu propio navegador.
//
// Mercado Libre does not reliably let a sign-in complete inside an automated
// browser: the form is accepted and the visitor is quietly returned to the
// front page with no session. Rather than fight that, this hands the monitor a
// session the user already has — their account, their machine, their cookies.
//
// The paste is deliberately forgiving about format, because the tools people
// actually have produce three different things: a cookie-manager export, a
// Playwright storageState, and the bare `Cookie:` line from devtools. The
// server sorts that out; this screen only has to explain where to find them.
//
// Nothing here can read a session back. The listing carries counts, domains and
// dates — a cookie value *is* the session, and a screen that could show one
// would be a way to take it.

import { useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import type { SessionInfo } from '../api/config'
import { clearSession, fetchSessions, importSession, reapplySession } from '../api/config'
import { formatRelative } from '../lib/format'
import { NOVNC_URL } from '../lib/novnc'
import type { PlatformKind } from '../lib/platforms'
import { specOf } from '../lib/platforms'
import { Icon } from './icons'

const EMPTY: SessionInfo = {
  saved: false,
  credentials: false,
  cookies: 0,
  domains: [],
  saved_at: null,
  expires_at: null,
  source: null,
  pending: false,
}

/** How to get the cookies out, per platform. */
function Instructions({ kind }: { kind: PlatformKind }) {
  const site = kind === 'mercadolibre' ? 'mercadolibre.cl' : 'facebook.com'
  return (
    <ol className="steps">
      <li>
        Abre <code>{site}</code> en tu navegador normal y confirma que tienes la sesión iniciada.
      </li>
      <li>
        Abre las herramientas de desarrollo (<kbd>F12</kbd>) → pestaña <strong>Network</strong> →
        recarga la página → haz clic en la primera petición → en <strong>Request Headers</strong>{' '}
        copia la línea que empieza con <code>Cookie:</code>.
      </li>
      <li>
        O bien usa una extensión de cookies (Cookie-Editor y similares) y exporta a JSON: eso
        también sirve, y conserva las fechas de expiración.
      </li>
      <li>Pega lo que copiaste aquí abajo.</li>
    </ol>
  )
}

/** The state of one session as a pill: the first thing anyone checks. */
function SessionState({ info, now }: { info: SessionInfo; now: number }) {
  if (!info.saved) return <span className="pill pill--idle">Sin sesión</span>
  const expiry = info.expires_at ? Date.parse(info.expires_at) : 0
  if (expiry > 0 && expiry < now) return <span className="pill pill--bad">Vencida</span>
  if (info.pending) return <span className="pill pill--warn">Por cargar</span>
  return <span className="pill pill--ok">Con sesión</span>
}

interface SessionPanelProps {
  /** The `[marketplace.*]` section names, in the order they are configured. */
  marketplaces: { name: string; kind: PlatformKind }[]
  /** Whether the scraper has a screen behind it worth offering a view of. */
  vncEnabled?: boolean
}

export function SessionPanel({ marketplaces, vncEnabled = false }: SessionPanelProps) {
  const [sessions, setSessions] = useState<Record<string, SessionInfo>>({})
  const [paste, setPaste] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    const controller = new AbortController()
    void fetchSessions(controller.signal)
      .then(setSessions)
      .catch(() => setSessions({}))
    return () => controller.abort()
  }, [])

  async function act(action: () => Promise<Record<string, SessionInfo>>, success: string) {
    setBusy(true)
    setError(null)
    try {
      setSessions(await action())
      setNotice(success)
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? // The server explains a bad paste in its own words; that message is
            // the useful one, not the status code.
            String((caught.payload as { detail?: string })?.detail ?? caught.message)
          : 'No se pudo guardar la sesión.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel set-session-panel">
      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice__close" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}


      <ul className="set-sessions">
        {marketplaces.map(({ name, kind }) => {
          const spec = specOf(kind)
          const info = sessions[name] ?? EMPTY
          const expanded = open === name
          const text = paste[name] ?? ''
          return (
            <li className="set-session" key={name}>
              <div className="set-session__head">
                <span className="set-session__name">{spec.label}</span>
                <SessionState info={info} now={now} />
              </div>

              {/* When, and nothing else: the pill already says whether they
                  are expired or still waiting to be loaded. */}
              {info.saved && info.saved_at && (
                <p className="form-field__hint set-session__when">
                  Cookies guardadas {formatRelative(Date.parse(info.saved_at))}
                </p>
              )}

              <div className="set-session__tools">
                  {info.saved && !info.pending && (
                    <button
                      type="button"
                      className="btn btn--small"
                      disabled={busy}
                      title="Vuelve a cargar en el navegador las cookies ya guardadas, sin pegarlas de nuevo"
                      onClick={() => {
                        void act(async () => {
                          await reapplySession(name)
                          return fetchSessions()
                        }, `Se volverá a cargar la sesión de ${spec.label} en el navegador.`)
                      }}
                    >
                      <Icon name="refresh" size={16} />
                      Recargar cookies guardadas
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--small"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : name)}
                  >
                    {expanded ? 'Listo' : 'Pegar cookies nuevas'}
                  </button>
                  {/* Only where the monitor actually has a browser to show:
                      it reports `vnc_enabled` when it runs with a virtual
                      screen behind it, in practice in a container. Pasting
                      cookies is the way in when a sign-in cannot be automated;
                      this is the way in when it can but needs a human for one
                      screen — a CAPTCHA, a code, a "was this you?". */}
                  {vncEnabled && (
                    <a className="btn btn--small" href={NOVNC_URL} target="_blank" rel="noreferrer">
                      <Icon name="external" size={16} />
                      Iniciar sesión en el navegador
                    </a>
                  )}
                  {info.saved && (
                    <button
                      type="button"
                      className="btn btn--small btn--danger-ghost"
                      disabled={busy}
                      onClick={() => {
                        void act(async () => {
                          await clearSession(name)
                          return fetchSessions()
                        }, `Sesión de ${spec.label} olvidada.`)
                      }}
                    >
                      <Icon name="trash" size={16} />
                      Olvidar
                    </button>
                  )}
              </div>

              {expanded && (
                <div className="platform-config">
                  <Instructions kind={kind} />
                  <textarea
                    className="input input--block textarea session__paste"
                    rows={5}
                    value={text}
                    spellCheck={false}
                    placeholder={'Cookie: ssid=...; _d2id=...\n\no el JSON exportado por la extensión'}
                    onChange={(event) => setPaste({ ...paste, [name]: event.target.value })}
                  />
                  <p className="form-field__hint">
                    Estas cookies equivalen a tu contraseña: quedan en{' '}
                    <code>~/.ai-marketplace-monitor/sessions</code>, solo se envían al monitor que
                    corre en tu máquina, y desde aquí no se pueden volver a leer. Las de otros
                    sitios se descartan.
                  </p>
                  <div className="form-actions form-actions--start">
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy || !text.trim()}
                      onClick={() => {
                        void act(async () => {
                          const result = await importSession(name, text)
                          setPaste({ ...paste, [name]: '' })
                          setOpen(null)
                          // Two reasons to discard a cookie and they are not
                          // the same thing: one is "esto no era de aquí" (a
                          // mistake worth noticing) and the other is "esto es
                          // de tu navegador, no tuyo" (working as intended).
                          // Reporting them as one number would make the second
                          // look like the first.
                          const aside = [
                            result.ignored > 0
                              ? `${result.ignored} de otros sitios`
                              : null,
                            result.dropped > 0
                              ? `${result.dropped} del control antibots del sitio`
                              : null,
                          ].filter(Boolean)
                          setNotice(
                            `${result.imported} cookies importadas a ${spec.label}` +
                              (aside.length > 0
                                ? `; se descartaron ${aside.join(' y ')}.`
                                : '.'),
                          )
                          return fetchSessions()
                        }, `Sesión de ${spec.label} importada.`)
                      }}
                    >
                      {busy ? 'Importando…' : 'Importar'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
