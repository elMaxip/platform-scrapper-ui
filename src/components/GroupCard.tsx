// One product group: the search item, summarized over its listings.

import type { Group } from '../lib/groups'
import { allListings } from '../lib/groups'
import { formatListingCount, formatPrice, formatRelative } from '../lib/format'
import type { TargetMap } from '../lib/targets'
import { headlineReading, readingsFor } from '../lib/targets'
import { SafeImage } from './SafeImage'
import { Badge, DeleteButton, Stat } from './ui'

interface GroupCardProps {
  group: Group
  /** Target prices per platform, from the config. Empty when none is set. */
  targets: TargetMap
  onOpen: () => void
  onDelete: () => void
}

export function GroupCard({ group, targets, onOpen, onDelete }: GroupCardProps) {
  const cover = group.cover
  // One line on a card: the platform where the market is closest to (or
  // furthest under) what you said you would pay. The full breakdown, platform
  // by platform, is inside the group.
  const headline = headlineReading(readingsFor(group, targets))

  return (
    <article className="card card--group">
      {/* The whole card is a link: an anchor stretched over it keeps keyboard
          focus, Enter, and middle-click-to-open working, which a div with an
          onClick would not. Controls that sit above it opt out with z-index. */}
      <a
        className="card__hit"
        href={`#/grupo/${encodeURIComponent(group.id)}`}
        onClick={(event) => {
          event.preventDefault()
          onOpen()
        }}
      >
        <span className="sr-only">{`Ver publicaciones de ${group.name}`}</span>
      </a>

      <div className="card__media">
        {/* The cover is the cheapest listing's photo, as its price tag says. */}
        <SafeImage src={cover?.image} alt={cover?.title ?? group.name} />
        <DeleteButton
          label={`Eliminar el grupo ${group.name} y sus ${allListings(group).length} publicaciones`}
          onClick={onDelete}
          className="icon-btn--overlay"
        />
        {/* Ámbar siempre: la etiqueta de un grupo es su mínimo, y el mínimo es
            lo que se vino a ver. */}
        {group.minPrice !== null && (
          <span className="card__price-tag card__price-tag--best">
            {formatPrice(group.minPrice, group.currency)}
          </span>
        )}
      </div>

      <div className="card__body">
        <h3 className="card__title" title={group.name}>{group.name}</h3>

        {/* The minimum is on the tag over the photo; the body says what the rest
            of the market asks, so the tag can be read as a bargain or not. */}
        <div className="card__stats">
          <Stat
            label="Promedio"
            tone={group.avgPrice === null ? 'muted' : 'default'}
            value={formatPrice(group.avgPrice, group.currency)}
          />
          <Stat
            label="Máximo"
            tone={group.maxPrice === null ? 'muted' : 'default'}
            value={formatPrice(group.maxPrice, group.currency)}
          />
        </div>

        {headline && (
          <p
            className={`target-line target-line--${
              (headline.difference as number) <= 0 ? 'under' : 'over'
            }`}
          >
            <strong>
              {(headline.difference as number) === 0
                ? `Justo en tu objetivo en ${headline.label}`
                : `${formatPrice(Math.abs(headline.difference as number), group.currency)} ${
                    (headline.difference as number) < 0 ? 'bajo' : 'sobre'
                  } tu objetivo en ${headline.label}`}
            </strong>
          </p>
        )}

        <div className="card__meta">
          <span className="chip">{formatListingCount(group.count)}</span>
          {/* Where the group's listings came from: one search, several
              marketplaces, so the split is worth showing on the card. */}
          {group.sources.map(({ source, count }) => (
            <span className={`chip chip--source-${source.id}`} key={source.id}>
              {source.label} · {count}
            </span>
          ))}
          {group.dropCount > 0 && (
            <Badge tone="drop">
              {group.dropCount === 1
                ? '↓ 1 bajó de precio'
                : `↓ ${group.dropCount} bajaron de precio`}
            </Badge>
          )}
          {group.riseCount > 0 && (
            <Badge tone="rise">
              {group.riseCount === 1
                ? '↑ 1 subió de precio'
                : `↑ ${group.riseCount} subieron de precio`}
            </Badge>
          )}
          {group.pricedCount < group.count && (
            <span className="chip chip--muted" title="Publicaciones sin precio publicado">
              {group.count - group.pricedCount} sin precio
            </span>
          )}
          {/* Said out loud rather than silently omitted: the numbers above are
              computed without these, and a filter written too broadly should be
              visible from here. */}
          {group.rejectedCount > 0 && (
            <span
              className="chip chip--muted"
              title="Descartadas por las palabras excluidas, el vendedor o la ubicación. No entran en los precios de arriba."
            >
              {group.rejectedCount} descartadas
            </span>
          )}
        </div>

        {group.lastSeenMs > 0 && (
          <span className="card__timestamp">Visto {formatRelative(group.lastSeenMs)}</span>
        )}
      </div>
    </article>
  )
}
