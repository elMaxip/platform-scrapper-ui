// One configured search, summarized — including where it runs and what each
// platform was told that the others were not.

import { formatListingCount } from '../lib/format'
import type { MarketplaceInfo } from '../lib/platforms'
import { platformSummary, specOf } from '../lib/platforms'
import { hasSchedule, scheduleSummary } from '../lib/schedule'
import type { SearchDraft } from '../lib/searchConfig'
import { Badge } from './ui'

interface SearchCardProps {
  draft: SearchDraft
  /** Every configured marketplace, in file order. */
  marketplaces: MarketplaceInfo[]
  /** How many listings this search has produced, when there are any. */
  resultsCount: number
  onEdit: () => void
  onDelete: () => void
  onOpenResults: () => void
}

export function SearchCard({
  draft,
  marketplaces,
  resultsCount,
  onEdit,
  onDelete,
  onOpenResults,
}: SearchCardProps) {
  const running = marketplaces.filter((marketplace) => draft.platforms[marketplace.name]?.enabled)

  return (
    <article className="card card--search">
      <div className="card__body">
        <header className="search-card__head">
          <h3 className="card__title">{draft.name}</h3>
          <div className="search-card__tools">
            <button type="button" className="btn btn--small" onClick={onEdit}>
              Editar
            </button>
            <button type="button" className="btn btn--small btn--danger-ghost" onClick={onDelete}>
              Eliminar
            </button>
          </div>
        </header>

        {draft.search_phrases.length > 0 && (
          <div className="card__meta">
            {draft.search_phrases.map((phrase) => (
              <span className="chip" key={phrase}>
                {phrase}
              </span>
            ))}
          </div>
        )}

        {/* One search, several platforms: say which ones, and what each one
            was asked. */}
        <dl className="card__facts">
          {running.length === 0 ? (
            <div>
              <dt>Plataformas</dt>
              <dd>Ninguna: esta búsqueda no se ejecuta.</dd>
            </div>
          ) : (
            running.map((marketplace) => {
              const platform = draft.platforms[marketplace.name]
              const spec = specOf(marketplace.kind)
              return (
                <div key={marketplace.name}>
                  <dt>
                    <span className={`chip chip--source-${marketplace.kind}`}>{spec.short}</span>{' '}
                    {spec.label}
                  </dt>
                  <dd>{platformSummary(platform, marketplace.kind) || 'Sin filtros propios'}</dd>
                </div>
              )
            })
          )}
          {draft.notify.length > 0 && (
            <div>
              <dt>Notifica a</dt>
              <dd>{draft.notify.join(', ')}</dd>
            </div>
          )}
          {/* Solo cuando es propia. Repetir la general en cada tarjeta la
              convertiría en ruido y, peor, en algo que hay que mantener
              sincronizado a ojo con Ajustes. */}
          {hasSchedule(draft.schedule) && (
            <div>
              <dt>Programación propia</dt>
              <dd>{scheduleSummary(draft.schedule)}</dd>
            </div>
          )}
          {draft.ai.length > 0 && (
            <div>
              <dt>Evalúa con</dt>
              <dd>
                {draft.ai.join(', ')}
                {draft.rating.length > 0 && ` · desde ${draft.rating[0]}`}
              </dd>
            </div>
          )}
        </dl>

        {draft.antikeywords.length > 0 && (
          <div className="card__meta">
            {draft.antikeywords.map((word) => (
              <Badge key={word} tone="muted">
                ✕ {word}
              </Badge>
            ))}
          </div>
        )}

        <div className="card__meta search-card__footer">
          {resultsCount > 0 ? (
            <button type="button" className="link-btn" onClick={onOpenResults}>
              Ver {formatListingCount(resultsCount)}
            </button>
          ) : (
            <span className="card__timestamp">Sin resultados guardados</span>
          )}
        </div>
      </div>
    </article>
  )
}
