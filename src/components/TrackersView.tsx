// The "Seguimientos" screen: every `[track.*]`, by group, and its editor.
//
// It used to be a panel at the bottom of Búsquedas, and that was the problem:
// a tracker is not a search. It is not scheduled, it has no phrases and its
// page is read once, when it is created; after that it lives in the review
// cycle like any stored listing. Its own screen can say what a tracker *is*
// — a page someone is watching — with the page's photo, price and last read,
// which a line of config summary never could.
//
// The grouping comes from the config (`[track.<x>] group`), the description of
// each page from the listing the scraper stored for it (`lib/trackerList.ts`).

import { useState } from 'react'
import type { ConfigState } from '../hooks/useConfig'
import { routeToHash } from '../hooks/useRoute'
import { formatListingCount, formatPast, formatPrice } from '../lib/format'
import type { Listing } from '../lib/normalize'
import type { TrackerDraft } from '../lib/trackers'
import { trackerGroupNames } from '../lib/trackers'
import type { TrackerRow } from '../lib/trackerList'
import {
  priceChange,
  sectionOverline,
  stockAlertText,
  trackerGroupId,
  trackerSections,
  trackerSite,
} from '../lib/trackerList'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './icons'
import { SafeImage } from './SafeImage'
import { TrackerForm } from './TrackerForm'
import { EmptyState, ErrorState, SkeletonGrid } from './ui'

interface TrackersViewProps {
  config: ConfigState
  /** Every stored listing: the tracked ones describe each page. */
  listings: Listing[]
  /** Listings stored under a results group, by name. */
  resultsCountFor: (name: string) => number
  onOpenResults: (name: string) => void
}

/** One watched page: what it is, where, its stock alert, its price. */
function TrackerLine({
  row,
  busy,
  onEdit,
  onUntrack,
}: {
  row: TrackerRow
  busy: boolean
  onEdit: () => void
  onUntrack: () => void
}) {
  const { tracker, listing } = row
  const site = trackerSite(tracker.url)
  const read = listing ? `leída ${formatPast(listing.lastSeenMs)}` : 'todavía sin leer'
  const change = listing
    ? priceChange(listing, (value) => formatPrice(value, listing.priceCurrency))
    : null

  const body = (
    <>
      <span className="tracker-row__photo">
        <SafeImage src={listing?.image || undefined} alt="" />
      </span>
      <span className="tracker-row__what">
        <span className="tracker-row__title">
          <span className="tracker-row__title-text">{listing?.title || tracker.name}</span>
          {!tracker.enabled && <span className="badge badge--muted">pausado</span>}
        </span>
        <span className="tracker-row__sub">
          {site}, {read}
        </span>
      </span>
    </>
  )

  return (
    <li className="tracker-row">
      {/* Con publicación, la fila lleva a su ficha: es la página que alguien
          decidió mirar, y la ficha es donde se lee su historia. Sin ella
          todavía no hay adónde ir, y la fila no finge un enlace. */}
      {listing ? (
        <a
          className="tracker-row__main"
          href={routeToHash({
            view: 'listing',
            groupId: trackerGroupId(tracker),
            listingKey: listing.key,
          })}
        >
          {body}
        </a>
      ) : (
        <span className="tracker-row__main">{body}</span>
      )}

      {/* El stock actual no llega en las publicaciones (no está en
          `ListingRecord`), así que la columna dice lo único que sí se sabe: el
          aviso que tiene puesto este seguimiento. */}
      <span className="tracker-row__stock">
        <span className="tracker-row__stock-alert">{stockAlertText(tracker.min_stock)}</span>
        {tracker.notify.length > 0 && (
          <span className="tracker-row__sub">Avisa a {tracker.notify.join(', ')}</span>
        )}
      </span>

      <span className="tracker-row__price">
        {listing ? (
          <>
            <span className="num tracker-row__amount">
              {formatPrice(listing.priceValue, listing.priceCurrency)}
            </span>
            {change && (
              <span className={`num tracker-row__change tracker-row__change--${change.tone}`}>
                {change.text}
              </span>
            )}
          </>
        ) : (
          <span className="tracker-row__sub">Sin precio todavía</span>
        )}
      </span>

      <span className="tracker-row__tools">
        <button type="button" className="btn btn--small" disabled={busy} onClick={onEdit}>
          Editar
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--danger"
          aria-label={`Dejar de seguir ${tracker.name}`}
          title="Dejar de seguir"
          disabled={busy}
          onClick={onUntrack}
        >
          <Icon name="trash" size={17} />
        </button>
      </span>
    </li>
  )
}

export function TrackersView({ config, listings, resultsCountFor, onOpenResults }: TrackersViewProps) {
  /** El seguimiento que se está editando o creando. Ver `lib/trackers.ts`. */
  const [tracking, setTracking] = useState<{ name: string | null } | null>(null)
  const [pendingUntrack, setPendingUntrack] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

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
        : (result.error ?? 'No se pudo eliminar.'),
    )
  }

  if (config.status === 'error' && config.error) {
    return <ErrorState error={config.error} onRetry={() => void config.reload()} />
  }
  if (config.status === 'loading') {
    return <SkeletonGrid count={3} />
  }

  if (tracking) {
    const existing = tracking.name
      ? (config.trackers.find((entry) => entry.name === tracking.name) ?? null)
      : null
    return (
      <>
        <header className="page-head">
          <div className="page-head__text">
            <h2 className="page-head__title">
              {tracking.name ? `Editar “${tracking.name}”` : 'Nuevo seguimiento'}
            </h2>
          </div>
        </header>
        <TrackerForm
          initial={existing}
          taken={[
            ...config.items.map((group) => group.name),
            ...config.trackers.map((entry) => entry.name),
          ]}
          groups={trackerGroupNames(config.trackers)}
          trackers={config.trackers}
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

  const sections = trackerSections(config.trackers, listings)

  return (
    <>
      <header className="page-head">
        <div className="page-head__text">
          <h2 className="page-head__title">Seguimientos</h2>        </div>
        <div className="page-head__tools">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setTracking({ name: null })}
          >
            <Icon name="plus" size={16} />
            Nuevo seguimiento
          </button>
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

      {sections.length === 0 ? (
        <EmptyState
          title="No hay seguimientos"
          message="Pega la dirección de una página de producto, en cualquier tienda, y el monitor la revisa junto con todo lo demás."
          action={
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setTracking({ name: null })}
            >
              Nuevo seguimiento
            </button>
          }
        />
      ) : (
        <div className="tracker-sections">
          {sections.map((section) => {
            const group = section.group
            // Los resultados de un grupo están bajo su nombre: es la tarjeta de
            // Resultados que los tiene a todos juntos.
            const count = group ? resultsCountFor(group) : 0
            return (
              <section className="panel tracker-panel" key={group ?? ' sueltas'}>
                <header className="tracker-panel__head">
                  <div>
                    <span className="panel__over">{sectionOverline(section)}</span>
                    <h3 className="panel__title tracker-panel__title">
                      {group ?? 'Páginas sueltas'}
                    </h3>
                  </div>
                  {group && count > 0 && (
                    <button type="button" className="link-btn" onClick={() => onOpenResults(group)}>
                      Ver {formatListingCount(count)} en Resultados
                    </button>
                  )}
                </header>
                <ul className="tracker-panel__rows">
                  {section.rows.map((row) => (
                    <TrackerLine
                      key={row.tracker.name}
                      row={row}
                      busy={saving}
                      onEdit={() => setTracking({ name: row.tracker.name })}
                      onUntrack={() => setPendingUntrack(row.tracker.name)}
                    />
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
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
    </>
  )
}
