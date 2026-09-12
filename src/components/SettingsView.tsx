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
import { specOf } from '../lib/platforms'
import { hasSchedule } from '../lib/schedule'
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
        <div className="page-head__text">
          <h2 className="page-head__title">Ajustes</h2>
          <p className="page-head__sub">
            Lo que vale para todo el sistema. Lo que se busca y con qué filtros se define en
            cada búsqueda.
          </p>
        </div>
      </header>

      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice__close" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      )}

      {/* Dos columnas: a la izquierda lo que se configura (formularios), a la
          derecha lo que se guarda y se elige por nombre desde las búsquedas
          (regiones, listas de patrones, usuarios, servicios de IA). */}
      <div className="settings-grid">
      <div className="settings-grid__main">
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
          Cuándo busca el monitor. Vale para todas las búsquedas y todas las plataformas. Una
          búsqueda puede llevarle la contraria poniéndose la suya en su propio formulario;
          guardar esto no le cambia nada a las que ya la tienen.
          {ownSchedules.length > 0 && (
            <>
              {' '}
              No la usan: <strong>{ownSchedules.join(', ')}</strong> — para devolverlas a esta,
              vacía los tres campos en la búsqueda.
            </>
          )}
        </p>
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
          entra en segundos. Lo que se configura acá es lo único que no puede adivinar — qué
          hacer cuando lo que cambiaste es justamente la búsqueda que está corriendo. En ningún
          caso se detiene: siempre sigue con la que venga.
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
            hint="Activado, el scraper toma los valores nuevos y sigue con la misma búsqueda. Desactivado, corta esa búsqueda y pasa a la siguiente. Los filtros por publicación (palabras, vendedores, puntaje) valen desde la siguiente publicación; la ciudad, el rango de precio y las frases ya se gastaron armando la consulta y rigen desde la próxima vez."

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

          <Field label="Al eliminar una búsqueda en ejecución" wide>
            <div className="radio-group">
              {(
                [
                  ['stop', 'Terminar la búsqueda inmediatamente'],
                  ['finish', 'Permitir que termine normalmente y avise lo que encontró'],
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
          el historial de precios, las bajadas y la eliminación automática. En{' '}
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
          Cómo llegan las notificaciones a los usuarios de la derecha. Cada casilla es un motivo
          por el que puede salir un mensaje; en todos los casos solo se avisan publicaciones que
          pasaron todos los filtros de la búsqueda. Ahora mismo:{' '}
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
          <Field label="Qué avisar" wide>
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
                Publicaciones nuevas
                <small>
                  Lo que el monitor hizo siempre: cada publicación que pasa los filtros, una vez.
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
                Bajadas de precio
                <small>
                  La avisa la revisión, no la búsqueda: se compara con lo último que se te dijo de
                  esa publicación.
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
                Nueva más barata del grupo (top 1)
                <small>
                  Solo cuando el mínimo de la búsqueda entera baja. Apagado por defecto porque
                  manda mensajes que nadie pidió todavía.
                </small>
              </span>
            </label>
          </Field>

          {/* Dos opciones excluyentes y no una casilla: "apenas" y "al
              terminar" son las dos respuestas, y una casilla apagada no dice
              cuál de las dos es. */}
          <Field label="Cuándo sale el aviso" wide>
            <div className="radio-group">
              {(
                [
                  [true, 'Apenas se encuentra cada publicación'],
                  [false, 'Al terminar la búsqueda, todo junto en un mensaje'],
                ] as const
              ).map(([value, label]) => (
                <label className="radio" key={String(value)}>
                  <input
                    type="radio"
                    name="alerts-immediate"
                    checked={config.alerts.immediate === value}
                    disabled={saving}
                    onChange={() => {
                      void run(
                        () => config.saveAlerts({ ...config.alerts, immediate: value }),
                        value
                          ? 'Cada publicación válida se avisará apenas aparezca.'
                          : 'Los avisos volverán a salir juntos al terminar cada búsqueda.',
                      ).then(setAlertsError)
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </Field>

          <Field
            label="Palabras de descripción"
            hint="Cuántas palabras de la descripción lleva el mensaje. 0 es sin descripción."
          >
            <input
              // Uncontrolled, so what is typed is not fought over on every
              // keystroke — which means the field only picks up a new value
              // when it is remounted. The key is what remounts it after a save
              // or an edit made to the file from somewhere else.
              key={config.file?.mtime ?? 'alerts'}
              className="input"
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
        <h3 className="panel__title">Configuración general del scraper</h3>
        <p className="panel__text">
          Lo que vale para el scraper entero. El usuario y la contraseña de Facebook no se editan
          desde aquí: el servidor los entrega enmascarados y los conserva al guardar.
        </p>
        {platformError && (
          <div className="form-error" role="alert">
            {platformError}
          </div>
        )}

        <label className="checkbox checkbox--described">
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
          <span>
            Buscar en las plataformas en paralelo, cada una con su propio navegador
            <small>
              Activado por defecto. Que una plataforma se demore, falle o la canceles no retrasa
              a la otra. El costo es un navegador por plataforma, con su memoria: desactívalo si
              la máquina lo sufre — entonces la cola alterna entre plataformas en un solo
              navegador.
            </small>
          </span>
        </label>
      </section>

      </div>

      <div className="settings-grid__side">
      <section className="panel">
        <h3 className="panel__title">Regiones guardadas</h3>
        <p className="panel__text">
          Un conjunto de ciudades de Facebook con un nombre tuyo. Facebook busca por un id que
          sale de la URL, no por nombre; defínelo una vez acá y elígelo por nombre en cada
          búsqueda.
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
          Una lista de precios basura con nombre, reutilizable: la fila de nueves, el 123456, el 0
          que significa aviso. Se aplican antes que el mínimo, el máximo y el objetivo: un precio
          basura no es barato ni caro, es uno que no se sabe.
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

      {/* Incorporadas, no administrables: `PLATFORM_SPECS` refleja las clases
          de config del backend, así que acá no hay Editar ni Eliminar. */}
      <section className="panel">
        <h3 className="panel__title">Plataformas incorporadas</h3>
        <p className="panel__text">
          Vienen con el monitor: no se agregan ni se quitan. Cada búsqueda elige en cuáles corre
          y con qué filtros.
        </p>
        <ul className="entity-list">
          {config.marketplaces.map((marketplace) => {
            const spec = specOf(marketplace.kind)
            return (
              <li className="entity-row entity-row--stack" key={marketplace.name}>
                <span className="entity-row__name">{spec.label}</span>
                <span className="entity-row__fact">{spec.scope}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="panel">
        <h3 className="panel__title">Sesiones del navegador</h3>
        <p className="panel__text">
          El monitor navega con su propio perfil de Chromium. Si un sitio no te deja iniciar
          sesión ahí, trae la sesión desde tu navegador normal pegando sus cookies. Se cargan en
          cuanto termine lo que esté haciendo.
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
          Quién evalúa las publicaciones y les pone nota de 1 a 5. Cada búsqueda elige cuáles usar.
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

      </div>
      </div>

      {/* La versión ya no se muestra aquí: está en Estado → "Versión en
          ejecución", junto a la del backend. Media respuesta ("Interfaz
          v1.0.2", y del monitor nada) en la pantalla donde nadie va a
          comprobar un despliegue era peor que ninguna. */}
    </>
  )
}
