// The "Búsquedas" screen: the monitor's notices, one card per search, and the
// editor.
//
// Only `[item.*]` lives here. The trackers (`[track.*]`) used to share the
// screen and have their own now (`TrackersView`): a tracker is not a search —
// it is not scheduled and it has no phrases — and listing it under "Búsquedas"
// made it read as one.
//
// There is no per-platform settings screen any more: a search carries
// everything it needs, and what is true for the whole system (the schedule,
// the platforms, the users, the AI services) lives in Ajustes.

import { useState } from 'react'
import type { ConfigState, SaveOutcome } from '../hooks/useConfig'
import type { Monitor } from '../hooks/useMonitor'
import { DEFAULT_INTERVAL, DEFAULT_MAX_INTERVAL, scheduleSummary } from '../lib/schedule'
import type { SearchDraft } from '../lib/searchConfig'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './icons'
import { MonitorNotices } from './MonitorBar'
import { SearchCard } from './SearchCard'
import { SearchForm } from './SearchForm'
import { EmptyState, ErrorState, SkeletonGrid } from './ui'

/** Lo que el formulario espera de un guardado: el rechazo, o null si salió. */
function failureOf(outcome: SaveOutcome): string | null {
  return outcome.ok ? null : (outcome.error ?? 'No se pudo guardar.')
}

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

  // The global schedule in words, computed before the editor branch: it is
  // what a search without one of its own runs on, so the form has to be able to
  // name it too — and so does every card that follows it.
  const schedule = config.schedule
    ? scheduleSummary(config.schedule)
    : `cada ${DEFAULT_INTERVAL} – ${DEFAULT_MAX_INTERVAL} (por defecto)`

  if (config.status === 'error' && config.error) {
    return <ErrorState error={config.error} onRetry={() => void config.reload()} />
  }
  if (config.status === 'loading') {
    return <SkeletonGrid count={3} />
  }

  if (editing) {
    // No crumbs of its own: the rail and App's crumb already say "Búsquedas",
    // and a second row of them under the first read as two screens deep.
    // "Cancelar" is the way back, as it always was.
    return (
      <>
        <header className="page-head">
          <div className="page-head__text">
            <h2 className="page-head__title">
              {editing.name ? `Editar “${editing.name}”` : 'Nueva búsqueda'}
            </h2>          </div>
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
          notifications={config.notifications}
          onCreateUser={async (draft) => failureOf(await config.saveUser(draft, null))}
          onCreateAiService={async (draft) => failureOf(await config.saveAiService(draft, null))}
          onCreatePricePatternSet={async (draft) =>
            failureOf(await config.savePricePatternSet(draft, null))
          }
        />
      </>
    )
  }

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <h2 className="page-head__title">Búsquedas</h2>
        </div>
        <div className="page-head__tools">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setEditing({ name: null })}
          >
            <Icon name="plus" size={16} />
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
        <div className="search-grid">
          {config.items.map((group) => (
            <SearchCard
              key={group.name}
              draft={config.draftFor(group.name)}
              marketplaces={config.marketplaces}
              globalSchedule={schedule}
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
