// A group opened up: every listing the scraper found for that search item.

import { useState } from 'react'
import { groupCsvUrl } from '../api/config'
import type { Group } from '../lib/groups'
import { UNGROUPED_ID, allListings, byPriceThenRecency } from '../lib/groups'
import type { Listing } from '../lib/normalize'
import { evaluatedByAi } from '../lib/rating'
import { foldText } from '../lib/normalize'
import { formatListingCount, formatPrice } from '../lib/format'
import type { TargetMap, TargetReading } from '../lib/targets'
import { readingsFor } from '../lib/targets'
import { Icon } from './icons'
import { ListingCard } from './ListingCard'
import { EmptyState, Stat } from './ui'

type SortKey = 'price' | 'recent' | 'oldest' | 'score' | 'drop' | 'rise'

const SORT_LABELS: Record<SortKey, string> = {
  price: 'Precio (menor a mayor)',
  recent: 'Vistas recientemente',
  oldest: 'Encontradas primero',
  score: 'Mejor evaluadas por la IA',
  drop: 'Bajaron de precio',
  rise: 'Subieron de precio',
}

function sortListings(listings: Listing[], key: SortKey): Listing[] {
  const copy = [...listings]
  switch (key) {
    case 'price':
      return copy.sort(byPriceThenRecency)
    case 'recent':
      return copy.sort((a, b) => b.lastSeenMs - a.lastSeenMs)
    case 'oldest':
      return copy.sort((a, b) => a.firstSeenMs - b.firstSeenMs)
    case 'score':
      return copy.sort(
        (a, b) => aiScore(b) - aiScore(a) || byPriceThenRecency(a, b),
      )
    case 'drop':
      // Biggest drop first; everything that did not move keeps its usual order
      // below, rather than disappearing.
      return copy.sort(
        (a, b) => (b.priceDropValue ?? -1) - (a.priceDropValue ?? -1) || byPriceThenRecency(a, b),
      )
    case 'rise':
      return copy.sort(
        (a, b) => (b.priceRiseValue ?? -1) - (a.priceRiseValue ?? -1) || byPriceThenRecency(a, b),
      )
  }
}

/**
 * One platform's target against its own cheapest valid listing.
 *
 * Against *its own*, not the group's: a target set for Mercado Libre says
 * nothing about a bargain found on Facebook, and comparing across the two would
 * report a gap the user never asked about.
 */
function TargetRow({ reading, currency }: { reading: TargetReading; currency: string }) {
  const { difference } = reading
  return (
    <div
      className={`target-row${
        difference === null ? '' : difference <= 0 ? ' target-row--under' : ' target-row--over'
      }`}
    >
      <span className={`chip chip--source-${reading.sourceId}`}>{reading.label}</span>
      <span className="target-row__figures">
        <span>
          Objetivo <strong>{formatPrice(reading.target, currency)}</strong>
        </span>
        <span>
          Mejor precio{' '}
          <strong>{reading.best === null ? '—' : formatPrice(reading.best, currency)}</strong>
        </span>
      </span>
      <span className="target-row__verdict">
        {difference === null
          ? 'Todavía no hay publicaciones válidas aquí'
          : difference === 0
            ? 'Justo en el objetivo'
            : `${formatPrice(Math.abs(difference), currency)} ${
                difference < 0 ? 'por debajo del objetivo' : 'por encima del objetivo'
              }`}
      </span>
    </div>
  )
}

interface GroupViewProps {
  group: Group
  /** Target prices per search and platform, read from the config. */
  targets: TargetMap
  query: string
  onOpenListing: (listing: Listing) => void
  onDeleteListing: (listing: Listing) => void
  onDeleteGroup: () => void
  onClearQuery: () => void
}

/**
 * The AI's score, for sorting; -1 when no AI looked at it. The monitor's
 * placeholder 5 for "not evaluated" would otherwise sort first (lib/rating.ts).
 */
function aiScore(listing: Listing): number {
  return evaluatedByAi(listing.rating) ? listing.rating.score : -1
}

export function GroupView({
  group,
  targets,
  query,
  onOpenListing,
  onDeleteListing,
  onDeleteGroup,
  onClearQuery,
}: GroupViewProps) {
  const [sort, setSort] = useState<SortKey>('price')
  const [source, setSource] = useState<string>('')
  // The listings this search's own filters threw out. Off by default — writing
  // "excluir: juego, mando" means don't show me those — but one click away,
  // because a filter that turns out to be too broad is only visible from its
  // casualties.
  const [showRejected, setShowRejected] = useState(false)

  const pool = showRejected ? allListings(group) : group.listings
  const needle = foldText(query)
  const bySource = source ? pool.filter((listing) => listing.source.id === source) : pool
  const filtered = needle
    ? bySource.filter((listing) => listing.searchText.includes(needle))
    : bySource
  const listings = sortListings(filtered, sort)
  // The badge follows the group, not the current sort or filter: it marks the
  // listing whose price the group card advertises.
  const cheapestKey = group.listings.find((listing) => listing.priceValue !== null)?.key
  const readings = readingsFor(group, targets)
  // The catch-all bucket is not a search: the server exports by item name and
  // there is no name to ask for.
  const exportable = group.id !== UNGROUPED_ID

  return (
    <>
      <section className="panel summary group-summary">
        <div className="summary__stats">
          <Stat
            label="Más barata"
            tone="accent"
            value={formatPrice(group.minPrice, group.currency)}
          />
          <Stat label="Promedio" value={formatPrice(group.avgPrice, group.currency)} />
          <Stat label="Máximo" value={formatPrice(group.maxPrice, group.currency)} />
          <Stat label="Publicaciones" value={String(group.count)} />
          {group.dropCount > 0 && (
            <Stat label="Bajaron de precio" tone="drop" value={String(group.dropCount)} />
          )}
          {group.rejectedCount > 0 && (
            <Stat
              label="Descartadas"
              tone="muted"
              value={String(group.rejectedCount)}
            />
          )}
        </div>
        <div className="summary__actions">
          {/* Only worth showing when the group actually spans platforms. */}
          {group.sources.length > 1 && (
            <div className="segmented" role="group" aria-label="Plataforma">
              <button
                type="button"
                className={`segmented__item${source ? '' : ' is-on'}`}
                aria-pressed={!source}
                onClick={() => setSource('')}
              >
                Todas
              </button>
              {group.sources.map((entry) => (
                <button
                  type="button"
                  key={entry.source.id}
                  className={`segmented__item${source === entry.source.id ? ' is-on' : ''}`}
                  aria-pressed={source === entry.source.id}
                  onClick={() => setSource(entry.source.id)}
                >
                  {entry.source.label} · {entry.count}
                </button>
              ))}
            </div>
          )}
          {group.rejectedCount > 0 && (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={showRejected}
                onChange={(event) => setShowRejected(event.target.checked)}
              />
              <span>
                {`Mostrar ${group.rejectedCount} descartada${
                  group.rejectedCount === 1 ? '' : 's'
                } por los filtros`}
              </span>
            </label>
          )}
          <label className="field">
            <span className="field__label">Ordenar por</span>
            <select
              className="select"
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
            >
              {Object.entries(SORT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
          {/* A plain link, not a fetch: the server streams the file with a
              Content-Disposition, so the browser's own download machinery
              handles it and the whole group is exported — the rows come from
              the store, not from what this page happens to have filtered. */}
          {exportable && (
            <a
              className="btn"
              href={groupCsvUrl(group.name)}
              download
              title={`Descargar las ${formatListingCount(group.count)} de este grupo en CSV`}
            >
              <Icon name="download" size={16} />
              Exportar CSV
            </a>
          )}
          <button type="button" className="btn btn--danger" onClick={onDeleteGroup}>
            <Icon name="trash" size={16} />
            Eliminar grupo
          </button>
        </div>
      </section>

      {readings.length > 0 && (
        <section className="panel panel--targets group-targets">
          <h2 className="panel__title">Tu objetivo, y dónde está el mercado</h2>
          <p className="panel__text">
            Se compara con la publicación válida más barata de cada plataforma. El objetivo se
            define en la búsqueda, dentro de cada plataforma.
          </p>
          <div className="target-rows">
            {readings.map((reading) => (
              <TargetRow key={reading.marketplace} reading={reading} currency={group.currency} />
            ))}
          </div>
        </section>
      )}

      {listings.length === 0 ? (
        <EmptyState
          title="Sin coincidencias"
          message={
            query
              ? `Ninguna publicación de este grupo coincide con “${query}”.`
              : group.count === 0 && group.rejectedCount > 0
                ? `Los filtros de esta búsqueda descartaron las ${group.rejectedCount}. Márcalas arriba para verlas, o revisa las palabras excluidas.`
                : 'Ninguna publicación de este grupo viene de ese marketplace.'
          }
          action={
            <button
              type="button"
              className="btn"
              onClick={() => {
                setSource('')
                onClearQuery()
              }}
            >
              Quitar filtros
            </button>
          }
        />
      ) : (
        <div className="grid">
          {listings.map((listing) => (
            <ListingCard
              key={listing.key}
              listing={listing}
              groupId={group.id}
              cheapest={listing.key === cheapestKey}
              onOpen={() => onOpenListing(listing)}
              onDelete={() => onDeleteListing(listing)}
            />
          ))}
        </div>
      )}
    </>
  )
}
