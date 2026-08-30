// "Ajustes": everything that is true for the whole system rather than for one
// search — when to scrape, how stored listings are re-checked, the regions to
// reuse, the browser sessions, who gets notified, and which AI services exist.
//
// Nothing here is a search filter, and nothing here decides *where* to search.
// The platforms are built into the program, so there is no list to maintain:
// what to look for, on which of them, and with what filters is asked once, in
// the search itself.

import { useState } from 'react'
import type { ConfigState } from '../hooks/useConfig'
import { alertsSummary } from '../lib/alerts'
import { DEFAULT_FACEBOOK_LANGUAGE, specOf } from '../lib/platforms'
import { reviewSummary } from '../lib/reviewSchedule'
import { DEFAULT_INTERVAL, DEFAULT_MAX_INTERVAL, hasSchedule, scheduleSummary } from '../lib/schedule'
import { updatesSummary } from '../lib/updates'
import { AiServicesPanel } from './AiServicesPanel'
import { PricePatternsPanel } from './PricePatternsPanel'
import { RegionsPanel } from './RegionsPanel'
import { Field } from './form'
import { ScheduleForm } from './ScheduleForm'
import { SessionPanel } from './SessionPanel'
import { UpdatesForm } from './UpdatesForm'
import { UsersPanel } from './UsersPanel'
import { ErrorState, SkeletonGrid } from './ui'

interface SettingsViewProps {
  config: ConfigState
  /** Whether to offer the live view of the scraper's browser. */
  vncEnabled?: boolean
}

export function SettingsView({ config, vncEnabled = false }: SettingsViewProps) {
  const [saving, setSaving] = useState(false)
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [updatesError, setUpdatesError] = useState<string | null>(null)
  const [platformError, setPlatformError] = useState<string | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [alertsError, setAlertsError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (config.status === 'error' && config.error) {
    return <ErrorState error={config.error} onRetry={() => void config.reload()} />
  }
  if (config.status === 'loading') return <SkeletonGrid count={2} />

  // Las búsquedas que no hacen caso a la programación de abajo. Sin esta lista
  // la pantalla afirmaría que lo de abajo es lo que corre, y para algunas no.
  const ownSchedules = config.items
    .map((group) => group.name)
    .filter((name) => hasSchedule(config.draftFor(name).schedule))

  /** Run one config write, turning its outcome into a message. */
  async function run(
    action: () => Promise<{ ok: boolean; error?: string }>,
    success: string,
  ): Promise<string | null> {
    setSaving(true)
    const result = await action()
    setSaving(false)
    if (result.ok) {
      setNotice(success)
      return null
    }
    return result.error ?? 'No se pudo guardar.'
  }

  return (
    <>
      <header className="page-head">
        <h2 className="page-head__title">Ajustes</h2>
        <p className="page-head__sub">
          Lo que vale para todo el sistema. Lo que se busca y con qué filtros se define en cada
          búsqueda.
        </p>
      </header>

      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice__close" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      )}

      {config.legacy.needed && (
        <section className="panel panel--warn">
          <h3 className="panel__title">Configuración antigua por plataforma</h3>
          <p className="panel__text">
            El archivo todavía tiene ajustes de búsqueda guardados fuera de las búsquedas
            {config.legacy.marketplaces.length > 0 && (
              <> (en {config.legacy.marketplaces.map((name) => `[marketplace.${name}]`).join(', ')})</>
            )}
            {config.legacy.schedules.length > 0 && (
              <>
                , y una programación en {config.legacy.schedules.length} sección(es) de plataforma
              </>
            )}
            . Mientras estén ahí, el mismo dato existe en dos lugares. Al moverlos, cada búsqueda
            queda escrita con lo que hoy realmente usa —lo que heredaba pasa a ser suyo— y la
            programación de una plataforma pasa a ser la general: no es de ninguna búsqueda en
            particular, así que no hay a cuál dársela. Las programaciones propias de las
            búsquedas no se tocan.
          </p>
          <div className="form-actions form-actions--start">
            <button
              type="button"
              className="btn btn--primary"
              disabled={saving}
              onClick={() => {
                void run(
                  () => config.migrateLegacy(),
                  'Listo: cada búsqueda quedó con su propia configuración y la programación es única.',
                ).then((failure) => failure && setNotice(failure))
              }}
            >
              Mover a las búsquedas
            </button>
          </div>
        </section>
      )}

      <section className="panel">
        <h3 className="panel__title">Programación del scraping</h3>
        <p className="panel__text">
          Cuándo busca el monitor. Vale para todas las búsquedas y todas las plataformas — en
          marcha ahora:{' '}
          <strong>
            {config.schedule
              ? scheduleSummary(config.schedule)
              : `cada ${DEFAULT_INTERVAL} – ${DEFAULT_MAX_INTERVAL} (al azar, por defecto)`}
          </strong>
          . Una búsqueda puede llevarle la contraria poniéndose la suya, en su propio formulario;
          guardar esto no le cambia nada a las que ya la tienen.
        </p>
        {ownSchedules.length > 0 && (
          <p className="panel__text">
            No la usan: <strong>{ownSchedules.join(', ')}</strong> — cada una corre con la
            programación que tiene escrita. Para devolverlas a esta, apaga las tres casillas en
            la búsqueda.
          </p>
        )}
        <ScheduleForm
          key={config.file?.mtime ?? 'schedule'}
          initial={config.schedule}
          saving={saving}
          error={scheduleError}
          onSubmit={(draft) => {
            void run(
              () => config.saveSchedule(draft),
              'Programación guardada. El monitor la recarga solo.',
            ).then(setScheduleError)
          }}
        />
      </section>

      {/* Two settings about one awkward moment: you save while the scraper is
          in the middle of the very search you saved. They are kept apart from
          the schedule above because they are not about *when* it searches —
          they are about what a save means to work already in progress. */}
      <section className="panel">
        <h3 className="panel__title">Cambios mientras el scraper está trabajando</h3>
        <p className="panel__text">
          El monitor lee el archivo mientras busca, no solo entre búsquedas: cualquier cambio
          entra en segundos y aparece de inmediato en <strong>Estado</strong>. Lo que se
          configura acá es lo único que el monitor no puede adivinar — qué hacer cuando lo que
          cambiaste es <em>justamente la búsqueda que está corriendo</em>. En ninguno de los dos
          casos se detiene el scraper: siempre sigue con la búsqueda que venga.
        </p>
        {liveError && (
          <div className="form-error" role="alert">
            {liveError}
          </div>
        )}

        <div className="form-grid">
          <Field
            label="Al modificar una búsqueda en ejecución"
            wide
            hint={
              <>
                Activado, el scraper toma los valores nuevos y <strong>sigue con la misma
                búsqueda</strong>: bajar un precio máximo no es una orden de abandonar una
                página ya cargada. Desactivado, corta esa búsqueda y pasa a la siguiente, que es
                lo que hacía siempre.{' '}
                <strong>Ojo con lo que no alcanza a cambiar:</strong> los filtros que se leen
                publicación por publicación (palabras clave, vendedores, ubicación permitida,
                puntaje mínimo, prompts) valen desde la siguiente publicación; la ciudad, el
                rango de precio y las frases de búsqueda ya se gastaron armando la consulta que
                está recorriendo, así que rigen desde la próxima vez. El scraper dice cuáles
                fueron cuáles en <strong>Estado → Configuración en uso</strong>.
              </>
            }
          >
            <label className="checkbox">
              <input
                type="checkbox"
                checked={config.liveEdits.applyWhileRunning}
                disabled={saving}
                onChange={(event) => {
                  const on = event.target.checked
                  void run(
                    () =>
                      config.saveLiveEdits({ ...config.liveEdits, applyWhileRunning: on }),
                    on
                      ? 'Los cambios se aplicarán sobre la búsqueda en curso sin cortarla.'
                      : 'Modificar la búsqueda en curso la cortará y el scraper pasará a la siguiente.',
                  ).then(setLiveError)
                }}
              />
              <span>Aplicar los cambios inmediatamente y continuar la búsqueda</span>
            </label>
          </Field>

          <Field
            label="Al eliminar una búsqueda en ejecución"
            wide
            hint={
              <>
                Eliminar algo normalmente significa ahora, y ese es el valor por defecto. La otra
                opción existe para una búsqueda que está por terminar: alcanza a notificar lo que
                encontró y recién después desaparece. En los dos casos el scraper continúa con la
                siguiente búsqueda.
              </>
            }
          >
            <div className="radio-group">
              {(
                [
                  ['stop', 'Terminar la búsqueda inmediatamente'],
                  ['finish', 'Permitir que termine normalmente'],
                ] as const
              ).map(([value, label]) => (
                <label className="radio" key={value}>
                  <input
                    type="radio"
                    name="on-delete-running"
                    value={value}
                    checked={config.liveEdits.onDeleteRunning === value}
                    disabled={saving}
                    onChange={() => {
                      void run(
                        () =>
                          config.saveLiveEdits({
                            ...config.liveEdits,
                            onDeleteRunning: value,
                          }),
                        value === 'stop'
                          ? 'Eliminar una búsqueda en ejecución la cortará de inmediato.'
                          : 'Una búsqueda eliminada mientras corre podrá terminar antes de desaparecer.',
                      ).then(setLiveError)
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </Field>
        </div>
      </section>

      <section className="panel">
        <h3 className="panel__title">Revisión de publicaciones guardadas</h3>
        <p className="panel__text">
          Además de buscar publicaciones nuevas, el monitor vuelve a abrir las que ya tiene para
          ver si cambió el precio, si se vendieron o si el enlace murió. Es lo que mantiene vivos
          el historial de precios y la eliminación automática. Ahora mismo:{' '}
          <strong>{reviewSummary(config.review)}</strong> ·{' '}
          <strong>{updatesSummary(config.updates)}</strong>. En{' '}
          <a className="link" href="#/estado">
            Estado
          </a>{' '}
          se ve cuándo fue la última y cuándo toca la próxima.
        </p>
        <UpdatesForm
          key={config.file?.mtime ?? 'updates'}
          initial={config.updates}
          initialReview={config.review}
          saving={saving}
          error={updatesError}
          onSubmit={(draft, review) => {
            void run(
              () => config.saveUpdates(draft, review),
              'Guardado. El monitor recarga la configuración solo.',
            ).then(setUpdatesError)
          }}
        />
      </section>

      {/* Avisos: las dos preguntas que la gente hace de verdad sobre las
          notificaciones — cuándo me entero, y por qué el mensaje es tan largo.
          Van juntas y aparte de la programación porque ninguna cambia cuándo
          busca el scraper, solo qué llega al teléfono. */}
      <section className="panel">
        <h3 className="panel__title">Avisos</h3>
        <p className="panel__text">
          Cómo llegan las notificaciones a los usuarios configurados más abajo. Ahora mismo:{' '}
          <strong>{alertsSummary(config.alerts)}</strong>.
        </p>
        {alertsError && (
          <div className="form-error" role="alert">
            {alertsError}
          </div>
        )}

        {/* Qué se avisa, antes de cuándo y cuánto. El orden importa: las dos
            preguntas de abajo describen un mensaje que solo existe si alguna
            de estas tres está encendida. */}
        <div className="form-grid">
          <Field
            label="Qué avisar"
            wide
            hint={
              <>
                Cada casilla es un <strong>motivo</strong> por el que puede salir un mensaje. En
                todos los casos vale la misma regla: solo se avisan publicaciones que pasaron
                todos los filtros activos de la búsqueda.
              </>
            }
          >
            <label className="checkbox checkbox--described">
              <input
                type="checkbox"
                checked={config.alerts.notifyNew}
                disabled={saving}
                onChange={(event) => {
                  const on = event.target.checked
                  void run(
                    () => config.saveAlerts({ ...config.alerts, notifyNew: on }),
                    on
                      ? 'Se avisarán las publicaciones nuevas.'
                      : 'Ya no se avisarán las publicaciones nuevas.',
                  ).then(setAlertsError)
                }}
              />
              <span>
                Enviar todas las publicaciones nuevas
                <small>
                  Una publicación que no existía antes en la caché. Se avisa una sola vez: una vez
                  avisada como nueva, no vuelve a serlo. Es lo que el monitor hizo siempre.
                </small>
              </span>
            </label>
            <label className="checkbox checkbox--described">
              <input
                type="checkbox"
                checked={config.alerts.notifyPriceDrop}
                disabled={saving}
                onChange={(event) => {
                  const on = event.target.checked
                  void run(
                    () => config.saveAlerts({ ...config.alerts, notifyPriceDrop: on }),
                    on
                      ? 'Se avisará cuando una publicación ya conocida baje de precio.'
                      : 'Ya no se avisarán las bajadas de precio.',
                  ).then(setAlertsError)
                }}
              />
              <span>
                Avisar cuando una publicación conocida baje de precio
                <small>
                  Se compara contra el precio que tenía la última vez que te avisamos de ella, no
                  contra el tachado del vendedor. El mensaje lleva el precio anterior, el nuevo, la
                  diferencia y el porcentaje.
                </small>
              </span>
            </label>
            <label className="checkbox checkbox--described">
              <input
                type="checkbox"
                checked={config.alerts.notifyTopListing}
                disabled={saving}
                onChange={(event) => {
                  const on = event.target.checked
                  void run(
                    () => config.saveAlerts({ ...config.alerts, notifyTopListing: on }),
                    on
                      ? 'Se avisará cada vez que aparezca un nuevo precio más bajo.'
                      : 'Ya no se avisará el top 1.',
                  ).then(setAlertsError)
                }}
              />
              <span>
                Avisarme cuando aparezca el precio más bajo (top 1)
                <small>
                  Es el único aviso que no habla de <em>una</em> publicación sino de la búsqueda
                  entera: “lo más barato que hay ahora son $359.990”. Se revisa al terminar cada
                  búsqueda y cada ciclo de revisión, y solo sale cuando el número{' '}
                  <strong>baja</strong> — otra publicación al mismo precio no es noticia. Viene
                  apagado porque es comportamiento nuevo.
                </small>
              </span>
            </label>
          </Field>

          <Field
            label="Notificaciones inmediatas"
            wide
            hint={
              <>
                Desactivado (por defecto), el scraper termina de revisar la plataforma y recién
                ahí manda <strong>un solo aviso</strong> con todo lo que encontró. Activado,
                cada publicación que pasa los filtros y queda validada se avisa{' '}
                <strong>en el momento</strong>, sin esperar al resto de la búsqueda.
                <br />
                Sirve cuando una plataforma tarda media hora en recorrerse y lo bueno se vende
                en diez: la publicación que valía la pena apareció en el minuto dos.{' '}
                <strong>El costo es el mensaje:</strong> una búsqueda que encuentra seis
                publicaciones pasa de mandar un aviso a mandar seis. El envío nunca frena el
                scraping —sale por su propia vía— así que activarlo no hace la búsqueda más
                lenta. Vale para todos los servicios configurados (Telegram, correo, Pushbullet,
                ntfy, Pushover).
              </>
            }
          >
            <label className="checkbox">
              <input
                type="checkbox"
                checked={config.alerts.immediate}
                disabled={saving}
                onChange={(event) => {
                  const on = event.target.checked
                  void run(
                    () =>
                      config.saveAlerts({ ...config.alerts, immediate: on }),
                    on
                      ? 'Cada publicación válida se avisará apenas aparezca.'
                      : 'Los avisos volverán a salir juntos al terminar cada búsqueda.',
                  ).then(setAlertsError)
                }}
              />
              <span>Avisar apenas se encuentre una publicación válida</span>
            </label>
          </Field>

          <Field
            label="Máximo de palabras de descripción"
            hint={
              <>
                Cuántas palabras del texto que escribió el vendedor se muestran en el aviso.{' '}
                <strong>Las descripciones más largas se cortan</strong> y el mensaje lo indica
                con “...”. La publicación guardada no se toca: el texto completo se sigue viendo
                en la ficha, en la exportación y lo sigue leyendo la IA — el límite es solo para
                el aviso.
                <br />
                <strong>Se cuentan palabras y no líneas a propósito:</strong> una línea no es
                una propiedad del texto sino de la pantalla que lo muestra, así que “5 líneas”
                son cinco cortas en un computador y quince arrastradas en el teléfono. Y un
                vendedor que escribe todo de corrido, sin apretar Enter, tiene una descripción
                de <em>una</em> línea — un límite por líneas no la tocaba y el mensaje llegaba
                enorme igual. Las palabras se cuentan igual en todas partes.
                <br />
                Existe porque hay vendedores (sobre todo en Mercado Libre) que pegan el
                catálogo entero en la descripción, y eso deja el precio enterrado en medio de
                una pared de texto. Peor: <strong>algunos servicios tienen su propio límite</strong>{' '}
                —Telegram rechaza cualquier mensaje de más de 4096 caracteres y no entrega nada—
                así que un aviso demasiado largo no llega cortado, no llega. Con 0 no se corta
                nada; el mensaje igual se ajusta al límite del servicio antes de enviarse.
              </>
            }
          >
            <input
              // Uncontrolled, so what is typed is not fought over on every
              // keystroke — which means the field only picks up a new value
              // when it is remounted. The key is what remounts it after a save
              // or an edit made to the file from somewhere else.
              key={config.file?.mtime ?? 'alerts'}
              type="number"
              min={0}
              max={200}
              step={1}
              defaultValue={config.alerts.descriptionWords ?? 0}
              disabled={saving}
              onBlur={(event) => {
                const raw = Number.parseInt(event.target.value, 10)
                const words = Number.isFinite(raw) && raw > 0 ? raw : null
                if (words === config.alerts.descriptionWords) return
                void run(
                  () =>
                    config.saveAlerts({
                      ...config.alerts,
                      descriptionWords: words,
                    }),
                  words === null
                    ? 'Los avisos llevarán la descripción completa.'
                    : `Los avisos mostrarán hasta ${words} ${
                        words === 1 ? 'palabra' : 'palabras'
                      } de descripción.`,
                ).then(setAlertsError)
              }}
            />
          </Field>
        </div>
      </section>

      <section className="panel">
        <h3 className="panel__title">Regiones guardadas</h3>
        <p className="panel__text">
          Un conjunto de ciudades de Facebook con un nombre tuyo. Facebook no busca por nombre de
          ciudad sino por un id que sale de la URL de Marketplace, y repetir ese id en cada
          búsqueda es la forma más fácil de terminar buscando en el lugar equivocado sin
          enterarte. Defínelo una vez acá y eliégelo por nombre al crear cada búsqueda.
        </p>
        <RegionsPanel
          regions={config.regions}
          saving={saving}
          usageOf={config.regionUsage}
          onSave={(draft, originalName) =>
            run(
              () => config.saveRegion(draft, originalName),
              originalName && originalName !== draft.name.trim()
                ? `Región renombrada a “${draft.name.trim()}”. Las búsquedas que la usaban quedaron apuntando al nombre nuevo.`
                : `Región “${draft.name.trim()}” guardada.`,
            )
          }
          onDelete={(name) =>
            run(() => config.deleteRegion(name), `Región “${name}” eliminada.`)
          }
        />
      </section>

      <section className="panel">
        <h3 className="panel__title">Patrones de precios guardados</h3>
        <p className="panel__text">
          Una lista de patrones de precios excluidos con un nombre tuyo. Los precios basura no son
          de una búsqueda sino del mercado —la fila de nueves que alguien tecleó para pasar un
          campo obligatorio, el 123456 de quien caminó por el teclado, el 0 que significa que la
          publicación es en realidad un aviso— así que las mismas reglas sirven en todas. Defínelas
          una vez acá y eliége la lista en cada plataforma de cada búsqueda. Se aplican antes que
          el mínimo, el máximo y el precio objetivo: un precio basura no es una publicación barata
          ni una cara, es una cuyo precio no se sabe.
        </p>
        <PricePatternsPanel
          sets={config.pricePatternSets}
          saving={saving}
          usageOf={config.pricePatternSetUsage}
          onSave={(draft, originalName) =>
            run(
              () => config.savePricePatternSet(draft, originalName),
              originalName && originalName !== draft.name.trim()
                ? `Lista renombrada a “${draft.name.trim()}”. Las búsquedas que la usaban quedaron apuntando al nombre nuevo.`
                : `Lista “${draft.name.trim()}” guardada.`,
            )
          }
          onDelete={(name) =>
            run(() => config.deletePricePatternSet(name), `Lista “${name}” eliminada.`)
          }
        />
      </section>

      <section className="panel">
        <h3 className="panel__title">Configuración general del scraper</h3>
        <p className="panel__text">
          Las plataformas donde puede buscar el monitor —{' '}
          {config.marketplaces.map((marketplace) => specOf(marketplace.kind).label).join(' y ')} —
          vienen incluidas: no hay que agregarlas. Cada búsqueda elige en cuáles corre y con qué
          filtros, en su propia configuración.
        </p>
        {platformError && (
          <div className="form-error" role="alert">
            {platformError}
          </div>
        )}

        <div className="form-grid">
          <Field
            label="Buscar en las plataformas en paralelo"
            wide
            hint={
              <>
                <strong>Activado por defecto.</strong> Cada plataforma arranca su propio
                navegador y su propio proceso, y avanzan al mismo tiempo, cada una con su
                propio ciclo: que una se demore, la canceles o falle no retrasa a la otra.
                {' '}
                Desactivado, el monitor recorre una cola única y termina todas las búsquedas de
                una plataforma antes de empezar con la siguiente — y una pasada de Facebook
                sobre unos pocos productos se lleva casi una hora. El costo de tenerlo activado
                es un navegador por plataforma, con la memoria y el tráfico que eso implica:
                desactívalo si la máquina lo sufre. Ojo: aunque esté desactivado, la cola
                alterna entre plataformas en vez de agotar una primero.
              </>
            }
          >
            <label className="checkbox">
              <input
                type="checkbox"
                checked={config.parallelMarketplaces}
                onChange={(event) => {
                  const on = event.target.checked
                  void run(
                    () => config.saveParallelMarketplaces(on),
                    on
                      ? 'Las plataformas buscarán en paralelo, cada una con su navegador.'
                      : 'Las plataformas volverán a buscar por turnos, en un solo navegador.',
                  ).then(setPlatformError)
                }}
              />
              <span>Cada plataforma con su propio navegador, al mismo tiempo</span>
            </label>
          </Field>
        </div>

        <ul className="entity-list">
          {config.marketplaces.map((marketplace) => {
            const spec = specOf(marketplace.kind)
            return (
              <li className="entity-row" key={marketplace.name}>
                <div className="entity-row__line">
                  <span className={`chip chip--source-${marketplace.kind}`}>{spec.short}</span>
                  <span className="entity-row__name">{spec.label}</span>
                  <span className="entity-row__fact">{spec.scope}</span>
                </div>
              </li>
            )
          })}
        </ul>

        <p className="form-field__hint">
          El idioma con el que se leen las páginas de Facebook se configura dentro de cada
          búsqueda (por defecto <code>{DEFAULT_FACEBOOK_LANGUAGE}</code>), porque no tiene por
          qué ser el mismo en todas. El usuario y la contraseña de Facebook no se editan desde
          aquí: el servidor los entrega enmascarados y los conserva al guardar.
        </p>
      </section>

      <section className="panel">
        <h3 className="panel__title">Sesiones del navegador</h3>
        <p className="panel__text">
          El monitor navega con su propio perfil de Chromium. Si un sitio no te deja iniciar
          sesión ahí —Mercado Libre acepta el formulario y te devuelve a la portada sin sesión—,
          trae la sesión desde tu navegador normal pegando sus cookies. Se guardan en el monitor y
          se cargan en el navegador en cuanto termine lo que esté haciendo.
        </p>
        <SessionPanel marketplaces={config.marketplaces} vncEnabled={vncEnabled} />
      </section>

      <section className="panel">
        <h3 className="panel__title">Usuarios</h3>
        <p className="panel__text">
          A quién se le avisa cuando aparece algo. Una búsqueda puede notificar a varios.
        </p>
        <UsersPanel
          users={config.users}
          notifications={config.notifications}
          saving={saving}
          onSave={(draft, original) =>
            run(
              () => config.saveUser(draft, original),
              `Usuario “${draft.name}” guardado.`,
            )
          }
          onDelete={(name) => run(() => config.deleteUser(name), `Usuario “${name}” eliminado.`)}
        />
      </section>

      <section className="panel">
        <h3 className="panel__title">Servicios de IA</h3>
        <p className="panel__text">
          Quién evalúa las publicaciones encontradas y les pone nota de 1 a 5. Cada búsqueda elige
          cuáles usar.
        </p>
        <AiServicesPanel
          services={config.aiServices}
          saving={saving}
          onSave={(draft, original) =>
            run(
              () => config.saveAiService(draft, original),
              `Servicio “${draft.name}” guardado.`,
            )
          }
          onDelete={(name) =>
            run(() => config.deleteAiService(name), `Servicio “${name}” eliminado.`)
          }
        />
      </section>

      {/* La versión ya no se muestra aquí: está en Estado → "Versión en
          ejecución", junto a la del backend. Media respuesta ("Interfaz
          v1.0.2", y del monitor nada) en la pantalla donde nadie va a
          comprobar un despliegue era peor que ninguna. */}
    </>
  )
}
