// The "Búsquedas" screen: the monitor's controls, one card per product, and
// the editor.
//
// There is no per-platform settings screen any more: a search carries
// everything it needs, and what is true for the whole system (the schedule,
// the platforms, the users, the AI services) lives in Ajustes.

import { useState } from 'react'
import type { ConfigState } from '../hooks/useConfig'
import type { Monitor } from '../hooks/useMonitor'
import { specOf } from '../lib/platforms'
import { DEFAULT_INTERVAL, DEFAULT_MAX_INTERVAL, scheduleSummary } from '../lib/schedule'
import type { SearchDraft } from '../lib/searchConfig'
import { ConfirmDialog } from './ConfirmDialog'
import { MonitorBar } from './MonitorBar'
import { SearchCard } from './SearchCard'
import { SearchForm } from './SearchForm'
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
          <h2 className="page-head__title">
            {editing.name ? `Editar “${editing.name}”` : 'Nueva búsqueda'}
          </h2>
          <p className="page-head__sub">
            Un producto, las plataformas donde buscarlo y qué preguntarle a cada una. Cuándo se
            ejecuta lo decide la programación general.
          </p>
        </header>
        <SearchForm
          initial={config.draftFor(editing.name)}
          marketplaces={config.marketplaces}
          users={config.users.map((user) => user.name)}
          ais={config.aiServices.map((service) => service.name)}
          regions={config.regions}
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

  const schedule = config.schedule
    ? scheduleSummary(config.schedule)
    : `cada ${DEFAULT_INTERVAL} – ${DEFAULT_MAX_INTERVAL} (por defecto)`

  return (
    <>
      <MonitorBar monitor={monitor} config={config} />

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
            <span className="platform-row__fact">Puede buscar en</span>
            {config.marketplaces.map((marketplace) => (
              <span className={`chip chip--source-${marketplace.kind}`} key={marketplace.name}>
                {specOf(marketplace.kind).label}
              </span>
            ))}
          </div>
          <div className="platform-row">
            <span className="platform-row__fact">Programación</span>
            <span className="chip">{schedule}</span>
          </div>
        </div>
        <div className="summary__actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setEditing({ name: null })}
          >
            Nueva búsqueda
          </button>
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
