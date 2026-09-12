// The "Búsquedas" screen: the monitor's controls, one card per product, and
// the editor.
//
// There is no per-platform settings screen any more: a search carries
// everything it needs, and what is true for the whole system (the schedule,
// the platforms, the users, the AI services) lives in Ajustes.

import { useState } from 'react'
import type { ConfigState } from '../hooks/useConfig'
import type { Monitor } from '../hooks/useMonitor'
import { DEFAULT_INTERVAL, DEFAULT_MAX_INTERVAL, hasSchedule, scheduleSummary } from '../lib/schedule'
import type { SearchDraft } from '../lib/searchConfig'
import type { TrackerDraft } from '../lib/trackers'
import { trackerGroupNames, trackerSummary } from '../lib/trackers'
import { ConfirmDialog } from './ConfirmDialog'
import { MonitorNotices } from './MonitorBar'
import { SearchCard } from './SearchCard'
import { SearchForm } from './SearchForm'
import { TrackerForm } from './TrackerForm'
import { EmptyState, ErrorState, SkeletonGrid } from './ui'

interface SearchesViewProps {
  config: ConfigState
  monitor: Monitor
  /** Listings already stored for a given search name. */
  resultsCountFor: (name: string) => number
  onOpenResults: (name: string) => void
  onOpenSettings: () => void
}

export function SearchesView({
  config,
  monitor,
  resultsCountFor,
  onOpenResults,
  onOpenSettings,
}: SearchesViewProps) {
  /** The search being edited: its name, or null for a new one. */
  const [editing, setEditing] = useState<{ name: string | null } | null>(null)
  /** El seguimiento que se está editando o creando. Ver `lib/trackers.ts`. */
  const [tracking, setTracking] = useState<{ name: string | null } | null>(null)
  const [pendingUntrack, setPendingUntrack] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function submit(draft: SearchDraft) {
    if (!editing) return
    setSaving(true)
    setSaveError(null)
    const result = await config.saveItem(draft, editing.name)
    setSaving(false)
    if (result.ok) {
      setEditing(null)
      // Saved is not the same as in force: the monitor reloads on its own, but
      // between the two there is a window in which it is still searching with
      // the old settings. Saying "guardada" and pointing at the screen that
      // reports the reload is honest; "ya está aplicada" would not be.
      setNotice(
        `Búsqueda “${draft.name}” guardada. El scraper la toma en cuanto recargue la ` +
          `configuración; puedes seguirlo en Estado.`,
      )
    } else {
      setSaveError(result.error ?? 'No se pudo guardar.')
    }
  }

  async function submitTracker(draft: TrackerDraft) {
    if (!tracking) return
    setSaving(true)
    setSaveError(null)
    const result = await config.saveTracker(draft, tracking.name)
    setSaving(false)
    if (result.ok) {
      setTracking(null)
      setNotice(
        `Seguimiento “${draft.name}” guardado. El monitor lee la página en cuanto recargue ` +
          `la configuración y desde ahí la revisa como a cualquier otra publicación.`,
      )
    } else {
      setSaveError(result.error ?? 'No se pudo guardar.')
    }
  }

  async function confirmUntrack() {
    if (!pendingUntrack) return
    setSaving(true)
    const result = await config.deleteTracker(pendingUntrack)
    setSaving(false)
    setPendingUntrack(null)
    setNotice(
      result.ok
        ? `Se dejó de seguir “${pendingUntrack}”.`
        : result.error ?? 'No se pudo eliminar.',
    )
  }

  async function confirmDelete() {
    if (!pendingDelete) return
    setSaving(true)
    const result = await config.deleteItem(pendingDelete)
    setSaving(false)
    setPendingDelete(null)
    setNotice(
      result.ok
        ? `Búsqueda “${pendingDelete}” eliminada. El scraper deja de ejecutarla en cuanto ` +
            `recargue la configuración.`
        : (result.error ?? 'No se pudo eliminar.'),
    )
  }

  // The global schedule in words, computed before the editor branch: it is
  // what a search without one of its own runs on, so the form has to be able to
  // name it too.
  const schedule = config.schedule
    ? scheduleSummary(config.schedule)
    : `cada ${DEFAULT_INTERVAL} – ${DEFAULT_MAX_INTERVAL} (por defecto)`

  const ownCount = config.items.filter((group) =>
    hasSchedule(config.draftFor(group.name).schedule),
  ).length

  if (config.status === 'error' && config.error) {
    return <ErrorState error={config.error} onRetry={() => void config.reload()} />
  }
  if (config.status === 'loading') {
    return <SkeletonGrid count={3} />
  }

  if (editing) {
    return (
      <>
        <header className="page-head">
          <div className="page-head__text">
            <nav className="crumbs" aria-label="Ruta de navegación">
              <button type="button" className="crumbs__link link-btn" onClick={() => setEditing(null)}>
                Búsquedas
              </button>
              <span className="crumbs__sep" aria-hidden="true">/</span>
              <span className="crumbs__current">
                {editing.name ? `Editar “${editing.name}”` : 'Nueva búsqueda'}
              </span>
            </nav>
            <h2 className="page-head__title">
              {editing.name ? `Editar “${editing.name}”` : 'Nueva búsqueda'}
            </h2>
            <p className="page-head__sub">
              Un producto, en qué plataformas buscarlo y con qué filtros. Se guarda en el
              config.toml y el monitor lo toma en segundos.
            </p>
          </div>
        </header>
        <SearchForm
          initial={config.draftFor(editing.name)}
          marketplaces={config.marketplaces}
          users={config.users.map((user) => user.name)}
          ais={config.aiServices.map((service) => service.name)}
          regions={config.regions}
          pricePatternSets={config.pricePatternSets}
          globalSchedule={schedule}
          saving={saving}
          error={saveError}
          onSubmit={(draft) => void submit(draft)}
          onCancel={() => {
            setEditing(null)
            setSaveError(null)
          }}
          onOpenSettings={onOpenSettings}
        />
      </>
    )
  }

  if (tracking) {
    const existing = tracking.name
      ? config.trackers.find((entry) => entry.name === tracking.name) ?? null
      : null
    return (
      <>
        <header className="page-head">
          <div className="page-head__text">
            <nav className="crumbs" aria-label="Ruta de navegación">
              <button type="button" className="crumbs__link link-btn" onClick={() => setTracking(null)}>
                Búsquedas
              </button>
              <span className="crumbs__sep" aria-hidden="true">/</span>
              <span className="crumbs__current">
                {tracking.name ? `Editar “${tracking.name}”` : 'Nuevo seguimiento'}
              </span>
            </nav>
            <h2 className="page-head__title">
              {tracking.name ? `Editar “${tracking.name}”` : 'Nuevo seguimiento'}
            </h2>
            <p className="page-head__sub">
              Una página de producto, en cualquier tienda — también en una que el monitor no
              conoce. Se lee una vez al crearla y de ahí en adelante la revisa el mismo ciclo que
              revisa todo lo demás.
            </p>
          </div>
        </header>
        <TrackerForm
          initial={existing}
          taken={[
            ...config.items.map((group) => group.name),
            ...config.trackers.map((entry) => entry.name),
          ]}
          groups={trackerGroupNames(config.trackers)}
          users={config.users.map((user) => user.name)}
          saving={saving}
          error={saveError}
          onSubmit={(draft) => void submitTracker(draft)}
          onCancel={() => {
            setTracking(null)
            setSaveError(null)
          }}
        />
      </>
    )
  }

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <h2 className="page-head__title">Búsquedas</h2>
          <p className="page-head__sub">
            Qué se busca, dónde y con qué filtros. Cada búsqueda se guarda en el config.toml del
            monitor y se aplica en segundos.
          </p>
        </div>
        <div className="page-head__tools">
          {/* A la izquierda de "Nueva búsqueda", y secundario: seguir una
              página concreta es lo que se hace cuando una búsqueda no alcanza,
              no lo primero que alguien viene a hacer. */}
          <button type="button" className="btn" onClick={() => setTracking({ name: null })}>
            Nuevo seguimiento
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setEditing({ name: null })}
          >
            Nueva búsqueda
          </button>
        </div>
      </header>

      <MonitorNotices monitor={monitor} />

      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" className="notice__close" onClick={() => setNotice(null)}>
            Cerrar
          </button>
        </div>
      )}

      {config.legacy.needed && (
        <div className="notice notice--warn" role="status">
          <span>
            Hay ajustes de búsqueda guardados por plataforma, de la versión anterior. Mientras
            estén ahí, el mismo dato vive en dos lugares.
          </span>
          <button type="button" className="notice__close" onClick={onOpenSettings}>
            Revisar en Ajustes
          </button>
        </div>
      )}

      <section className="summary">
        <div className="platforms">
          <div className="platform-row">
            <span className="platform-row__fact">Programación</span>
            <span className="chip">{schedule}</span>
            {ownCount > 0 && (
              <span className="chip chip--muted">
                {ownCount === 1 ? '1 búsqueda tiene la suya' : `${ownCount} búsquedas tienen la suya`}
              </span>
            )}
            <span className="platform-row__note">Se cambia en Ajustes.</span>
          </div>
        </div>
      </section>

      {config.items.length === 0 ? (
        <EmptyState
          title="No hay búsquedas configuradas"
          message="Agrega un producto y elige en qué plataformas buscarlo."
          action={
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setEditing({ name: null })}
            >
              Nueva búsqueda
            </button>
          }
        />
      ) : (
        <div className="grid grid--wide">
          {config.items.map((group) => (
            <SearchCard
              key={group.name}
              draft={config.draftFor(group.name)}
              marketplaces={config.marketplaces}
              resultsCount={resultsCountFor(group.name)}
              onEdit={() => setEditing({ name: group.name })}
              onDelete={() => setPendingDelete(group.name)}
              onOpenResults={() => onOpenResults(group.name)}
            />
          ))}
        </div>
      )}

      {config.trackers.length > 0 && (
        <section className="panel">
          <h3 className="panel__title">Seguimientos</h3>
          <p className="panel__text">
            Páginas concretas que decidiste mirar, por dirección. No son búsquedas: no se programan
            y su página se lee una sola vez; después viven en la revisión como cualquier
            publicación guardada. Dos seguimientos con el mismo grupo se muestran juntos en
            Resultados.
          </p>
          <ul className="entity-list">
            {config.trackers.map((tracker) => {
              // Los resultados de un seguimiento agrupado están bajo el nombre
              // del grupo, no bajo el suyo: es la tarjeta que los tiene todos.
              const bucket = tracker.group.trim() || tracker.name
              return (
              <li className="entity-row" key={tracker.name}>
                <span className="entity-row__name">
                  {tracker.name}
                  {!tracker.enabled && <span className="badge badge--muted">pausado</span>}
                </span>
                <span className="entity-row__fact">{trackerSummary(tracker)}</span>
                <span className="entity-row__tools">
                  <button
                    type="button"
                    className="btn btn--small"
                    title={`${resultsCountFor(bucket)} publicaciones guardadas`}
                    onClick={() => onOpenResults(bucket)}
                  >
                    Ver
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() => setTracking({ name: tracker.name })}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn--small btn--danger-ghost"
                    onClick={() => setPendingUntrack(tracker.name)}
                  >
                    Dejar de seguir
                  </button>
                </span>
              </li>
              )
            })}
          </ul>
        </section>
      )}

      {pendingUntrack && (
        <ConfirmDialog
          title="Dejar de seguir"
          message={`Se quitará “${pendingUntrack}” de la configuración y el monitor dejará de revisar esa página. Lo ya guardado se mantiene en los resultados.`}
          confirmLabel="Dejar de seguir"
          busy={saving}
          onConfirm={() => void confirmUntrack()}
          onCancel={() => !saving && setPendingUntrack(null)}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Eliminar búsqueda"
          message={`Se quitará “${pendingDelete}” de la configuración y el monitor dejará de buscarlo en todas las plataformas. Las publicaciones ya encontradas se mantienen en los resultados.`}
          confirmLabel="Eliminar"
          busy={saving}
          onConfirm={() => void confirmDelete()}
          onCancel={() => !saving && setPendingDelete(null)}
        />
      )}
    </>
  )
}
